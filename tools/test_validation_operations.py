"""Release audit regressions: ownership, lifecycle, install and live output."""

import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import validation_runtime as runtime
import validation_output
import validation_checks
import validation_fixtures

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("operations_push_cli", ROOT / "skills/push-cli/scripts/push_cli.py")
push = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = push
spec.loader.exec_module(push)


class OperationsTests(unittest.TestCase):
    def test_wsl_source_git_args_reads_linux_checkout_settings(self):
        selected = runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/home/fixture/worktree")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)

            def capture(command):
                if command[-1] == "core.autocrlf":
                    return "false"
                if command[-1] == "core.eol":
                    return "lf"
                self.fail(f"unexpected command: {command}")

            with runtime.wsl_source_git_args(selected, root, capture=capture) as args:
                self.assertIn("SUB2API_VALIDATION_SOURCE_GIT_ROOT=/home/fixture/worktree", args)
                self.assertIn("SUB2API_VALIDATION_SOURCE_AUTOCRLF=false", args)
                self.assertIn("SUB2API_VALIDATION_SOURCE_EOL=lf", args)

    def test_wsl_checkout_verification_requires_matching_clean_standalone_clone(self):
        selected = runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/home/fixture/repo")
        root = Path("/host/repo")
        replies = {
            "host-head": "a" * 40,
            "host-branch": "fix/general-bugfixes",
            "host-remote": "https://github.com/LuckyKuang/sub2api-plus.git",
            "wsl-head": "a" * 40,
            "wsl-branch": "fix/general-bugfixes",
            "top": "/home/fixture/repo",
            "git-dir": ".git",
            "status": "",
            "wsl-remote": "https://github.com/LuckyKuang/sub2api-plus.git",
        }

        def capture(command):
            if command[:3] == ["git", "-C", str(root)]:
                if command[-2:] == ["rev-parse", "HEAD"]:
                    return replies["host-head"]
                if command[-2:] == ["branch", "--show-current"]:
                    return replies["host-branch"]
                if command[-3:] == ["remote", "get-url", "origin"]:
                    return replies["host-remote"]
            if command[:3] == ["wsl", "--exec", "git"]:
                if command[-2:] == ["rev-parse", "HEAD"]:
                    return replies["wsl-head"]
                if command[-2:] == ["branch", "--show-current"]:
                    return replies["wsl-branch"]
                if command[-2:] == ["rev-parse", "--show-toplevel"]:
                    return replies["top"]
                if command[-2:] == ["rev-parse", "--git-dir"]:
                    return replies["git-dir"]
                if command[-3:] == ["status", "--porcelain=v1", "--untracked-files=all"]:
                    return replies["status"]
                if command[-3:] == ["remote", "get-url", "origin"]:
                    return replies["wsl-remote"]
            self.fail(f"unexpected command: {command}")

        runtime.verify_wsl_checkout(selected, root=root, capture=capture)
        replies["wsl-head"] = "b" * 40
        with self.assertRaisesRegex(runtime.ValidationRuntimeError, "branch/HEAD"):
            runtime.verify_wsl_checkout(selected, root=root, capture=capture)
        replies["wsl-head"] = "a" * 40
        replies["status"] = " M changed.go"
        with self.assertRaisesRegex(runtime.ValidationRuntimeError, "clean"):
            runtime.verify_wsl_checkout(selected, root=root, capture=capture)

    def test_wsl_checkout_base_must_exist_before_validation(self):
        selected = runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/home/fixture/repo")
        commands = []

        def capture(command):
            commands.append(command)
            return ""

        runtime.verify_wsl_checkout_base(selected, "a" * 40, capture=capture)
        self.assertEqual([
            "wsl", "--exec", "git", "-C", "/home/fixture/repo", "cat-file", "-e", "a" * 40 + "^{commit}",
        ], commands[0])

    def test_wsl_integration_owns_services_and_restores_environment_on_validation_failure(self):
        selected = runtime.Runtime("wsl2-docker", ("fake-wsl",), "/home/fixture/repo")
        with (
            mock.patch.dict(os.environ, {"WSLENV": "OTHER/u"}, clear=True),
            mock.patch.object(validation_fixtures.secrets, "token_hex", return_value="0123456789abcdef"),
            mock.patch.object(validation_fixtures.secrets, "token_urlsafe", return_value="test-only-password"),
            mock.patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 0, b"")) as docker,
        ):
            with self.assertRaisesRegex(RuntimeError, "validation failed"):
                with validation_fixtures.wsl_integration_fixtures(selected, root=ROOT, needed=True):
                    self.assertIn("/sub2api_fixture?", os.environ["SUB2API_TEST_POSTGRES_DSN"])
                    self.assertIn("/prompt_audit_fixture?", os.environ["PROMPT_AUDIT_TEST_POSTGRES_DSN"])
                    self.assertEqual("redis:6379", os.environ["SUB2API_TEST_REDIS_ADDR"])
                    self.assertEqual("prompt-redis:6379", os.environ["PROMPT_AUDIT_TEST_REDIS_ADDR"])
                    self.assertIn("PROMPT_AUDIT_TEST_POSTGRES_DSN", os.environ["WSLENV"].split(":"))
                    raise RuntimeError("validation failed")
            self.assertEqual({"WSLENV": "OTHER/u"}, dict(os.environ))

        commands = [call.args[0][2:] for call in docker.call_args_list]
        network = "sub2api-validation-fixture-0123456789abcdef"
        label = f"sub2api-validation-fixture={network}"
        self.assertEqual(["network", "create", "--label", label, network], commands[0])
        self.assertEqual([
            ["rm", "-f", "-v", network + "-prompt-redis"],
            ["rm", "-f", "-v", network + "-redis"],
            ["rm", "-f", "-v", network + "-postgres"],
            ["network", "rm", network],
        ], commands[-4:])
        self.assertNotIn("test-only-password", str(commands))
        self.assertEqual(3, sum(command[0] == "create" for command in commands))
        for command in commands:
            self.assertNotIn("--publish", command)
            # A killed launcher leaves these behind; only the label reclaims them.
            if command[0] == "create" or command[:2] == ["network", "create"]:
                self.assertIn(label, command)

    def test_wsl_fixtures_preserve_external_configuration_and_skip_unneeded_services(self):
        selected = runtime.Runtime("wsl2-docker")
        with mock.patch.object(subprocess, "run") as docker:
            for environment, needed in (({}, False), ({"SUB2API_TEST_POSTGRES_DSN": "fixture"}, True),
                                        ({"SUB2API_VALIDATION_WSL_NETWORK": "host"}, True)):
                with self.subTest(environment=environment, needed=needed), mock.patch.dict(os.environ, environment, clear=True):
                    with validation_fixtures.wsl_integration_fixtures(selected, root=ROOT, needed=needed):
                        self.assertEqual(environment, dict(os.environ))
        docker.assert_not_called()

    def test_cleanup_reclaims_labelled_fixtures_left_by_a_hard_kill(self):
        # A killed launcher runs no ExitStack callback and the fixture containers
        # carry no --rm, so only the label sweep can reclaim them.
        log = []
        replies = {
            "container": "fixture-pg\nfixture-redis\n",
            "network": "sub2api-validation-fixture-abc12345\n",
        }
        def capture(command):
            log.append(list(command))
            return replies.get(command[1], "")
        steps = []
        with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_DOCKER_NETWORK": ""}):
            runtime.sweep_orphan_fixtures(
                ["docker"], capture=capture,
                run_step=lambda name, command: (log.append(list(command)), steps.append(list(command))),
            )
        self.assertEqual([
            ["docker", "container", "rm", "-f", "-v", "fixture-pg"],
            ["docker", "container", "rm", "-f", "-v", "fixture-redis"],
        ], steps)
        self.assertEqual(["docker", "network", "rm", "sub2api-validation-fixture-abc12345"], log[-1])
        for command in log:
            if "ls" in command:
                self.assertIn("label=sub2api-validation-fixture", command)

    def test_sweep_never_reclaims_the_fixture_network_of_the_run_being_cleaned_up(self):
        # launch_in_validation runs cleanup before the fixture context exits, so
        # the live network still carries its label. Reclaiming it would delete
        # the services under the run that is using them.
        active = "sub2api-validation-fixture-live0001"
        stale = "sub2api-validation-fixture-stale0009"
        log = []
        replies = {"container": f"{active}-postgres\n{active}-redis\n{stale}-redis\n",
                   "network": f"{active}\n{stale}\n"}
        def capture(command):
            log.append(list(command))
            return replies.get(command[1], "")
        steps = []
        with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_DOCKER_NETWORK": active}):
            runtime.sweep_orphan_fixtures(
                ["docker"], capture=capture,
                run_step=lambda name, command: steps.append(list(command)),
            )
        self.assertEqual([["docker", "container", "rm", "-f", "-v", f"{stale}-redis"]], steps)
        self.assertEqual(["docker", "network", "rm", stale], log[-1])
        self.assertNotIn(f"{active}", " ".join(" ".join(entry) for entry in log if "rm" in entry))

    def test_cleanup_never_sweeps_fixtures_while_another_validation_runs(self):
        selected = runtime.Runtime("wsl2-docker")
        with mock.patch.object(runtime, "sweep_orphan_fixtures") as sweep:
            runtime.cleanup_validation_runtime(
                selected, image="sub2api-validation:" + "a" * 16, cache_generation="a" * 16,
                capture=mock.Mock(return_value="running-container\n"), run_step=mock.Mock(),
            )
        sweep.assert_not_called()

    def test_fixture_label_cannot_shadow_the_active_run_guard(self):
        # Sharing the validation label would let one crashed fixture set defer
        # cleanup permanently: the guard treats any labelled container as a run.
        self.assertNotEqual(runtime.FIXTURE_LABEL_KEY, runtime.VALIDATION_LABEL_KEY)
        self.assertTrue(runtime.FIXTURE_LABEL_KEY.startswith(runtime.VALIDATION_LABEL_KEY + "-"))

    def test_manual_clean_reclaims_fixtures_too(self):
        # Manual clean owns every project container, so it must also reclaim the
        # disposable fixtures that no --rm or ExitStack callback ever removes.
        selected = runtime.Runtime("docker")
        with mock.patch.object(runtime, "sweep_orphan_fixtures") as sweep:
            runtime.purge_validation_resources(
                selected, root=ROOT,
                capture=mock.Mock(return_value=""), run_step=mock.Mock(),
            )
        sweep.assert_called_once()

    def test_cleanup_retains_current_vue_and_candidate_generations_only(self):
        # Both mounts survive cleanup; stale candidate and Vue generations must
        # not survive and cannot be mistaken for current dependency identity.
        with tempfile.TemporaryDirectory() as directory:
            cache_root = Path(directory) / ".cache" / "sub2api-validation"
            for generation in ("a" * 16, "b" * 16, "c" * 16):
                (cache_root / generation).mkdir(parents=True)
            with mock.patch.object(runtime, "host_cache_root", return_value=cache_root), \
                 mock.patch.object(runtime, "prune_validation_build_cache"), \
                 mock.patch.object(runtime, "sweep_orphan_fixtures"):
                runtime.cleanup_validation_runtime(
                    runtime.Runtime("docker"),
                    image="sub2api-validation:" + "d" * 16,
                    cache_generation="a" * 16,
                    frontend_react_generation="b" * 16,
                    capture=mock.Mock(return_value=""),
                    run_step=lambda name, command: None,
                )
            self.assertEqual({"a" * 16, "b" * 16},
                             {path.name for path in cache_root.iterdir()})

    def test_unicode_progress_survives_a_windows_legacy_console(self):
        raw = io.BytesIO()
        console = io.TextIOWrapper(raw, encoding="gbk")
        with mock.patch.object(sys, "stdout", console), mock.patch.object(sys, "stderr", console):
            validation_output.configure_console()
            print("progress\u2009→ 中文", flush=True)
        self.assertEqual("progress\u2009→ 中文\n", raw.getvalue().decode("utf-8"))
        console.detach()

    def test_wsl_dependency_mounts_use_persistent_linux_storage(self):
        # /tmp disappeared between real helper invocations on the workstation;
        # a later container could no longer find the installed vitest binary.
        selected = runtime.Runtime("wsl2-docker", ("fake-wsl",), "/home/fixture/source")
        commands = []
        def capture(command):
            commands.append(command)
            return "/home/fixture" if command[-2:] == ["printenv", "HOME"] else ""
        mounts = runtime.cache_mounts(selected, root=ROOT, generation="a" * 16,
                                      frontend_react_generation="b" * 16, capture=capture)
        self.assertEqual(4, len(mounts))
        self.assertIn(("/home/fixture/.cache/sub2api-validation/" + "a" * 16 + "/frontend-node-modules",
                       "/home/fixture/source/frontend/node_modules"), mounts)
        self.assertIn(("/home/fixture/.cache/sub2api-validation/" + "b" * 16 + "/frontend-react-node-modules",
                       "/home/fixture/source/frontend-react/node_modules"), mounts)
        candidate_mkdir = [command for command in commands
                           if "mkdir" in command and any("frontend-react-node-modules" in str(item)
                                                         for item in command)]
        self.assertEqual(1, len(candidate_mkdir))
        self.assertIn("/home/fixture/.cache/sub2api-validation/" + "b" * 16
                      + "/frontend-react-node-modules", candidate_mkdir[0])

    def test_package_store_cannot_fall_back_to_the_windows_source_disk(self):
        command = runtime.validation_run_command(
            runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/home/fixture/source"), ["pnpm", "store", "path"],
            root=ROOT, image="fixture", user=None, caches=[], cache_generation="a" * 16,
        )
        self.assertIn("npm_config_store_dir=/tmp/sub2api-home/pnpm/store", command)

    def test_current_image_references_preserve_build_cache_metadata(self):
        # Pruning a shared record frees only metadata and forces future builds
        # to repeat downloads. Stale private validation records remain owned.
        shared, stale = "s" * 25, "t" * 25
        records = [{"ID": shared, "Description": "RUN marker >/etc/sub2api-validation", "Shared": True},
                   {"ID": stale, "Description": "RUN old marker >/etc/sub2api-validation", "Shared": False}]
        self.assertEqual([stale], runtime.validation_build_cache_ids(records))

    def test_frozen_install_really_rebuilds_an_incompatible_symlinked_modules_directory(self):
        # pnpm can exit zero at a prompt with closed stdin, leaving the old
        # dependency layout intact. Use a local package, with no network.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dependency, source, target = (root / name for name in ("dependency", "source", "target"))
            for path in (dependency, source, target):
                path.mkdir()
            (dependency / "package.json").write_text(json.dumps({"name": "fixture-dependency", "version": "1.0.0"}))
            (dependency / "index.js").write_text("module.exports = 42\n")
            package = {"name": "install-fixture", "dependencies": {"fixture-dependency": "file:../dependency"}}
            (source / "package.json").write_text(json.dumps(package))
            old_store, new_store = root / "old-store", root / "new-store"
            environment = dict(os.environ)
            environment.pop("CI", None)
            setup = subprocess.run(["pnpm", "--dir", str(source), "install", "--offline", "--ignore-scripts",
                                    "--store-dir", str(old_store)], env=environment, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
            self.assertEqual(0, setup.returncode, setup.stdout.decode())
            self.assertIn(str(old_store), (source / "node_modules/.modules.yaml").read_text())
            for name in ("package.json", "pnpm-lock.yaml"):
                (target / name).write_bytes((source / name).read_bytes())
            (target / "node_modules").symlink_to(source / "node_modules", target_is_directory=True)
            command = validation_checks.frontend_install_command()
            command[command.index("--dir") + 1] = str(target)
            command.extend(["--offline", "--ignore-scripts", "--store-dir", str(new_store)])
            result = subprocess.run(command, env=environment, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
            self.assertEqual(0, result.returncode, result.stdout.decode())
            self.assertIn(str(new_store), (target / "node_modules/.modules.yaml").read_text(),
                          "zero exit left the old layout intact instead of completing installation")
            self.assertEqual(b"42", subprocess.check_output(["node", "-p", "require('fixture-dependency')"], cwd=target).strip())
            package["dependencies"]["unexpected-dependency"] = "1.0.0"
            (target / "package.json").write_text(json.dumps(package))
            rejected = subprocess.run(command, env=environment, stdin=subprocess.DEVNULL,
                                      stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
            self.assertNotEqual(0, rejected.returncode, "frozen install accepted a changed dependency manifest")
    def test_utf16_wsl_output_is_decoded_before_token_parsing(self):
        value = "名称 状态 版本\r\n* Ubuntu Running 2\r\n"
        self.assertEqual(value, runtime.decode_output(value.encode("utf-16-le")))
        self.assertEqual(value, runtime.decode_output(value.encode("utf-16")))
        self.assertEqual("中文", runtime.decode_output("中文".encode()))

    def test_build_proxy_values_never_enter_arguments(self):
        with mock.patch.dict(os.environ, {"HTTPS_PROXY": "http://user:private@proxy.invalid:3128",
                                         "SUB2API_VALIDATION_WSL_NETWORK": "host"}, clear=True):
            command = runtime.image_build_command(runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/repo"),
                                                  ROOT, "sub2api-validation:fixture")
        self.assertIn("HTTPS_PROXY", command)
        self.assertNotIn("private", " ".join(command))
        self.assertEqual("host", command[command.index("--network") + 1])

    def test_loopback_proxy_is_withheld_from_a_project_network_run(self):
        # A workstation proxy bound to 127.0.0.1 is unreachable from a container
        # on a project-owned network: `pnpm audit` then fails with ECONNREFUSED
        # and reports an audit error instead of a reachable registry.
        selected = runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/repo")
        with mock.patch.dict(os.environ, {"HTTPS_PROXY": "http://127.0.0.1:11676",
                                         "NO_PROXY": "localhost",
                                         "SUB2API_VALIDATION_DOCKER_NETWORK": "fixture-net"}, clear=True):
            command = runtime.validation_run_command(
                selected, ["pnpm", "audit"], root=ROOT, image="fixture", user=None,
                caches=[], cache_generation="a" * 16)
            dropped = runtime.dropped_loopback_proxy_env_names(selected)
        self.assertNotIn("HTTPS_PROXY", command)
        self.assertNotIn("https_proxy", command)
        self.assertIn("NO_PROXY", command, "a bypass list is not an endpoint and stays forwarded")
        # Windows resolves environment names case-insensitively, so assert the
        # forwarded set rather than one platform-specific spelling order.
        self.assertIn("HTTPS_PROXY", dropped)
        self.assertEqual("fixture-net", command[command.index("--network") + 1])

    def test_host_network_run_keeps_a_loopback_proxy(self):
        selected = runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/repo")
        with mock.patch.dict(os.environ, {"HTTPS_PROXY": "http://127.0.0.1:11676",
                                         "SUB2API_VALIDATION_WSL_NETWORK": "host"}, clear=True):
            command = runtime.validation_run_command(
                selected, ["pnpm", "audit"], root=ROOT, image="fixture", user=None,
                caches=[], cache_generation="a" * 16)
            dropped = runtime.dropped_loopback_proxy_env_names(selected)
        self.assertIn("HTTPS_PROXY", command)
        self.assertEqual((), dropped)

    def test_reachable_proxy_survives_a_project_network_run(self):
        # A corporate proxy on a routable address must still reach the container.
        selected = runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/repo")
        with mock.patch.dict(os.environ, {"HTTPS_PROXY": "http://proxy.invalid:3128",
                                         "SUB2API_VALIDATION_DOCKER_NETWORK": "fixture-net"}, clear=True):
            command = runtime.validation_run_command(
                selected, ["pnpm", "audit"], root=ROOT, image="fixture", user=None,
                caches=[], cache_generation="a" * 16)
        self.assertIn("HTTPS_PROXY", command)

    def test_withheld_proxy_diagnostic_excludes_credentials(self):
        selected = runtime.Runtime("wsl2-docker", ("wsl", "--exec"), "/repo")
        with mock.patch.dict(os.environ, {"HTTP_PROXY": "http://user:secret@localhost:3128",
                                         "http_proxy": "http://user:secret@[::1]:3128"}, clear=True):
            dropped = runtime.dropped_loopback_proxy_env_names(selected)
        self.assertEqual(("HTTP_PROXY", "http_proxy"), dropped)
        self.assertNotIn("secret", " ".join(dropped))

    @staticmethod
    def _proc_fd_targets():
        targets = []
        for entry in os.listdir("/proc/self/fd"):
            try:
                targets.append((int(entry), os.readlink(f"/proc/self/fd/{entry}")))
            except (OSError, ValueError):
                continue
        return targets

    def _report_descriptors(self, path):
        expected = os.path.abspath(os.fspath(path))
        directory = os.path.dirname(expected)
        lease = f"{expected}.lock"
        descriptors = []
        for descriptor, target in self._proc_fd_targets():
            suffix = " (deleted)"
            if target.endswith(suffix):
                target = target[:-len(suffix)]
            if os.path.dirname(target) == directory and target != lease:
                descriptors.append(descriptor)
        return descriptors

    def test_failed_run_keeps_a_content_free_durable_summary(self):
        import json
        with tempfile.TemporaryDirectory() as directory:
            with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory,
                                             "HTTPS_PROXY": "http://user:private@proxy.invalid"}):
                with self.assertRaisesRegex(RuntimeError, "fixture failure"):
                    with validation_output.report_scope(ROOT, base="HEAD"):
                        validation_output.ACTIVE_REPORT.step("Frontend tests", "frontend", 1.5, 7, 0.2)
                        raise RuntimeError("fixture failure")
            paths = list(Path(directory).glob("*.json"))
            self.assertEqual(1, len(paths))
            report = json.loads(paths[0].read_text())
            self.assertEqual("failed", report["status"])
            self.assertEqual(7, report["steps"][0]["returncode"])
            self.assertEqual(0.2, report["steps"][0]["queued_seconds"])
            self.assertNotIn("private", paths[0].read_text())
            self.assertNotIn("stdout", report)
            self.assertFalse(list(Path(directory).glob("*.tmp")))

    def test_an_active_report_is_not_recovered_by_a_later_run(self):
        with tempfile.TemporaryDirectory() as directory:
            active = validation_output.Report(directory, {"profile": "full"})
            try:
                self.assertTrue(active.lease_path.is_file())
                with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory}):
                    with validation_output.report_scope(ROOT, base="HEAD"):
                        pass
                report = json.loads(active.path.read_text())
                self.assertEqual("running", report["status"])
            finally:
                active.finish("success")
            self.assertEqual("success", json.loads(active.path.read_text())["status"])
            self.assertFalse(list(Path(directory).glob("*.lock")))

    def test_reports_use_unique_random_ids_when_the_clock_matches(self):
        class FixedDateTime(validation_output.datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2026, 12, 19, 8, 0, 0, 123456, tzinfo=tz)

        with tempfile.TemporaryDirectory() as directory:
            with mock.patch.object(validation_output, "datetime", FixedDateTime):
                first = validation_output.Report(directory, {"profile": "full"})
                try:
                    second = validation_output.Report(directory, {"profile": "full"})
                    try:
                        self.assertNotEqual(first.path, second.path)
                        self.assertNotEqual(
                            first.data["report_id"], second.data["report_id"]
                        )
                        self.assertIn(first.data["report_id"], first.path.name)
                        self.assertIn(second.data["report_id"], second.path.name)
                        self.assertEqual(32, len(first.data["report_id"]))
                    finally:
                        second.finish("success")
                finally:
                    first.finish("success")

    def test_reports_are_private_from_creation_and_ignore_fixed_temp_symlinks(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            victim = root / "victim.txt"
            victim.write_text("preserve")
            previous_umask = os.umask(0)
            active = None
            try:
                active = validation_output.Report(directory, {"profile": "full"})
                self.assertEqual(0o600, stat.S_IMODE(os.lstat(active.path).st_mode))
                self.assertEqual(0o600, stat.S_IMODE(os.lstat(active.lease_path).st_mode))
                fixed_temp = Path(str(active.path) + ".tmp")
                fixed_temp.symlink_to(victim)
                active.step("Step", "lane", 1.0, 0)
                self.assertEqual("preserve", victim.read_text())
                self.assertTrue(fixed_temp.is_symlink())
                self.assertTrue(stat.S_ISREG(os.lstat(active.path).st_mode))
                self.assertEqual(0o600, stat.S_IMODE(os.lstat(active.path).st_mode))
            finally:
                if active is not None:
                    active.finish("success")
                os.umask(previous_umask)

    def test_report_updates_refuse_a_replaced_symlink(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            victim = root / "victim.txt"
            victim.write_text("preserve")
            active = validation_output.Report(directory, {"profile": "full"})
            try:
                active.path.unlink()
                active.path.symlink_to(victim)
                with self.assertRaises(RuntimeError):
                    active.step("Step", "lane", 1.0, 0)
                self.assertEqual("preserve", victim.read_text())
                self.assertTrue(active.path.is_symlink())
            finally:
                active.release_lease()

    @unittest.skipUnless(Path("/proc/self/fd").is_dir(), "requires procfs descriptor inspection")
    def test_report_update_accepts_consistent_inode_remapping_over_a_long_gap(self):
        # Success: a published report whose dev/inode is remapped consistently
        # for the path and held descriptor still admits the next atomic save.
        # Failure: comparing the path against a closed descriptor's cached
        # pre-gap stat rejects the identical file, which is the regression here.
        # Boundary: the new temporary inode is never remapped and is verified
        # against the path after replacement.
        # Side effects: the step persists, one descriptor tracks the current
        # generation, and finish removes it without leaving temporary files.
        with tempfile.TemporaryDirectory() as directory:
            active = validation_output.Report(directory, {"profile": "full"})
            finished = False
            try:
                original = os.lstat(active.path)
                offset = 1_000_003
                real_stat = os.stat
                real_lstat = os.lstat
                real_fstat = os.fstat

                def remap(info):
                    if info.st_dev != original.st_dev or info.st_ino != original.st_ino:
                        return info
                    fields = list(info)
                    fields[stat.ST_INO] = info.st_ino + offset
                    return type(info)(fields)

                def stat_remapped(path, *args, **kwargs):
                    return remap(real_stat(path, *args, **kwargs))

                def lstat_remapped(path, *args, **kwargs):
                    return remap(real_lstat(path, *args, **kwargs))

                def fstat_remapped(descriptor, *args, **kwargs):
                    return remap(real_fstat(descriptor, *args, **kwargs))

                with mock.patch.object(os, "stat", stat_remapped), \
                        mock.patch.object(os, "lstat", lstat_remapped), \
                        mock.patch.object(os, "fstat", fstat_remapped):
                    active.step("Long validation", "backend", 825.0, 0)

                descriptors = self._report_descriptors(active.path)
                self.assertEqual(1, len(descriptors))
                self.assertTrue(os.path.samestat(
                    os.fstat(descriptors[0]), os.lstat(active.path)
                ))
                active.finish("success")
                finished = True
                report = json.loads(active.path.read_text())
                self.assertEqual("success", report["status"])
                self.assertEqual(
                    ["Long validation"], [step["name"] for step in report["steps"]]
                )
                self.assertEqual([], self._report_descriptors(active.path))
                self.assertEqual(
                    [], [entry for entry in Path(directory).iterdir()
                         if entry.name.endswith(".tmp")]
                )
                self.assertFalse(active.lease_path.exists())
            finally:
                if not finished and active.lease is not None:
                    try:
                        active.finish("failed")
                    except (OSError, RuntimeError):
                        pass

    @unittest.skipUnless(Path("/proc/self/fd").is_dir(), "requires procfs descriptor inspection")
    def test_report_retains_one_descriptor_per_generation_and_closes_it_on_finish(self):
        # Success: each atomic step leaves exactly one live descriptor whose
        # identity matches the published report, and finish closes it.
        # Failure: retaining an old generation or an unpublished temporary
        # descriptor increases the count and fails the per-step check.
        # Boundary: the initial descriptor may still reference the unlinked
        # temporary alias of the same report inode.
        # Side effects: finished status persists and the lease is removed.
        with tempfile.TemporaryDirectory() as directory:
            active = validation_output.Report(directory, {"profile": "full"})
            finished = False
            try:
                for index in range(4):
                    active.step(f"Step {index}", "backend", index + 1.0, 0)
                    descriptors = self._report_descriptors(active.path)
                    self.assertEqual(1, len(descriptors))
                    self.assertTrue(os.path.samestat(
                        os.fstat(descriptors[0]), os.lstat(active.path)
                    ))
                active.finish("success")
                finished = True
                self.assertEqual([], self._report_descriptors(active.path))
                report = json.loads(active.path.read_text())
                self.assertEqual("success", report["status"])
                self.assertEqual(4, len(report["steps"]))
                self.assertFalse(active.lease_path.exists())
                self.assertEqual(
                    [], [entry for entry in Path(directory).iterdir()
                         if entry.name.endswith(".tmp")]
                )
            finally:
                if not finished and active.lease is not None:
                    try:
                        active.finish("failed")
                    except (OSError, RuntimeError):
                        pass

    @unittest.skipUnless(Path("/proc/self/fd").is_dir(), "requires procfs descriptor inspection")
    def test_report_refuses_same_content_replacement_during_step_and_finish(self):
        # Success: the replacement remains byte-for-byte unchanged through both
        # update paths while the original report descriptor is still pinned.
        # Failure: overwriting the replacement or deleting the recovery sidecar
        # fails, including when finish is the first operation after replacement.
        # Boundary: the replacement has the same bytes and mode but a different
        # dev/inode while coexisting with the original file.
        # Side effects: no temporary file or report descriptor remains after
        # finish refuses the update, and the sidecar stays for recovery.
        for operation in ("step", "finish"):
            with self.subTest(operation=operation), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                active = validation_output.Report(directory, {"profile": "full"})
                try:
                    payload = active.path.read_bytes()
                    original = os.lstat(active.path)
                    lease = active.lease_path.read_bytes()
                    replacement = root / "replacement"
                    replacement.write_bytes(payload)
                    replacement.chmod(0o600)
                    replacement_stat = os.lstat(replacement)
                    self.assertFalse(os.path.samestat(original, replacement_stat))
                    os.replace(replacement, active.path)
                    self.assertEqual(1, len(self._report_descriptors(active.path)))

                    with self.assertRaises(RuntimeError):
                        if operation == "step":
                            active.step("Replaced", "backend", 1.0, 0)
                        else:
                            active.finish("failed")

                    if operation == "step":
                        try:
                            active.finish("failed")
                        except (OSError, RuntimeError):
                            pass

                    self.assertEqual(payload, active.path.read_bytes())
                    self.assertTrue(os.path.samestat(
                        replacement_stat, os.lstat(active.path)
                    ))
                    self.assertEqual(0o600, stat.S_IMODE(os.lstat(active.path).st_mode))
                    self.assertEqual(lease, active.lease_path.read_bytes())
                    self.assertEqual([], self._report_descriptors(active.path))
                    self.assertEqual(
                        [], [entry for entry in root.iterdir()
                             if entry.name.endswith(".tmp")]
                    )
                finally:
                    if active.lease is not None:
                        try:
                            active.finish("failed")
                        except (OSError, RuntimeError):
                            pass

    @unittest.skipUnless(Path("/proc/self/fd").is_dir(), "requires procfs descriptor inspection")
    def test_report_save_failure_cleans_temporary_descriptor_and_allows_retry(self):
        # Success: after atomic replacement raises, the last published report
        # and its live descriptor remain intact and a later save succeeds.
        # Failure: an unclosed temporary descriptor or leftover temp file fails.
        # Boundary: the failed update is retried in the same Report instance.
        # Side effects: disk content is unchanged before retry, the retried step
        # persists, and finish removes the descriptor and recovery sidecar.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            active = validation_output.Report(directory, {"profile": "full"})
            finished = False
            try:
                before = active.path.read_bytes()
                before_stat = os.lstat(active.path)
                with mock.patch.object(
                    validation_output.os, "replace",
                    side_effect=OSError("fixture replace failure"),
                ):
                    with self.assertRaisesRegex(OSError, "fixture replace failure"):
                        active.step("Failed write", "backend", 1.0, 0)

                self.assertEqual(before, active.path.read_bytes())
                self.assertTrue(os.path.samestat(before_stat, os.lstat(active.path)))
                descriptors = self._report_descriptors(active.path)
                self.assertEqual(1, len(descriptors))
                self.assertTrue(os.path.samestat(
                    os.fstat(descriptors[0]), os.lstat(active.path)
                ))
                self.assertEqual(
                    [], [entry for entry in root.iterdir()
                         if entry.name.endswith(".tmp")]
                )

                active.step("Retried write", "backend", 2.0, 0)
                self.assertEqual(1, len(self._report_descriptors(active.path)))
                active.finish("success")
                finished = True
                report = json.loads(active.path.read_text())
                self.assertEqual("success", report["status"])
                self.assertIn("Retried write", [step["name"] for step in report["steps"]])
                self.assertEqual([], self._report_descriptors(active.path))
                self.assertEqual(
                    [], [entry for entry in root.iterdir()
                         if entry.name.endswith(".tmp")]
                )
                self.assertFalse(active.lease_path.exists())
            finally:
                if not finished and active.lease is not None:
                    try:
                        active.finish("failed")
                    except (OSError, RuntimeError):
                        pass

    def test_report_scope_restores_previous_report_when_finish_fails(self):
        # Success: the inner report is finalized before its simulated finish
        # exception propagates out of the scope.
        # Failure: leaving ACTIVE_REPORT pointed at the completed inner report
        # after finish raises breaks the previous report context.
        # Boundary: an outer running report already holds its advisory lock, so
        # inner recovery must leave it untouched.
        # Side effects: the inner lease is removed, the outer report remains
        # running, and the outer report can still finish normally afterwards.
        with tempfile.TemporaryDirectory() as directory:
            previous = validation_output.Report(directory, {"profile": "previous"})
            original_finish = validation_output.Report.finish
            finished_statuses = []

            def finish_then_fail(report, status):
                original_finish(report, status)
                finished_statuses.append(status)
                raise RuntimeError("fixture finish failure")

            try:
                with mock.patch.dict(
                    os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory}
                ), mock.patch.object(
                    validation_output, "ACTIVE_REPORT", previous
                ), mock.patch.object(
                    validation_output.Report, "finish", finish_then_fail
                ):
                    with self.assertRaisesRegex(RuntimeError, "fixture finish failure"):
                        with validation_output.report_scope(ROOT, base="HEAD"):
                            inner = validation_output.ACTIVE_REPORT
                            self.assertIsNot(previous, inner)
                    self.assertIs(previous, validation_output.ACTIVE_REPORT)
                    self.assertEqual(["success"], finished_statuses)
                    self.assertEqual(
                        "running", json.loads(previous.path.read_text())["status"]
                    )
                    self.assertEqual(
                        "success", json.loads(inner.path.read_text())["status"]
                    )
                    self.assertFalse(Path(str(inner.path) + ".lock").exists())
                self.assertEqual(
                    "running", json.loads(previous.path.read_text())["status"]
                )
            finally:
                previous.finish("success")
            self.assertEqual("success", json.loads(previous.path.read_text())["status"])
            self.assertFalse(previous.lease_path.exists())

    @unittest.skipUnless(Path("/proc/self/fd").is_dir(), "requires procfs descriptor inspection")
    def test_abandoned_report_recovery_is_not_blocked_by_an_open_reader(self):
        # Success: an unlocked owned running report is recovered even while
        # another descriptor keeps the pre-recovery inode readable.
        # Failure: treating an open report descriptor as a live owner would skip
        # recovery and leave the stale running summary and sidecar behind.
        # Boundary: the existing reader continues to see the old bytes after the
        # report path is atomically replaced with the interrupted summary.
        # Side effects: the recovered summary and lease removal persist, and no
        # recovery descriptor remains after the external reader closes.
        with tempfile.TemporaryDirectory() as directory:
            environment = dict(os.environ, SUB2API_VALIDATION_REPORT_DIR=directory)
            child = subprocess.run([
                sys.executable, "-c",
                "import os; from tools import validation_output as output; "
                "scope=output.report_scope('.', base='HEAD'); scope.__enter__(); os._exit(73)",
            ], cwd=ROOT, env=environment)
            self.assertEqual(73, child.returncode)
            report_path, = Path(directory).glob("*.json")
            running_bytes = report_path.read_bytes()
            with report_path.open("rb") as reader:
                with mock.patch.dict(
                    os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory}
                ):
                    with validation_output.report_scope(ROOT, base="HEAD"):
                        pass
                report = json.loads(report_path.read_text())
                self.assertEqual("interrupted", report["status"])
                self.assertEqual("owner-exited-without-summary", report["termination"])
                self.assertFalse(Path(str(report_path) + ".lock").exists())
                self.assertEqual(running_bytes, reader.read())
            self.assertEqual([], self._report_descriptors(report_path))

    def test_recovery_ignores_unrelated_reports_locks_and_symlinks(self):
        def report(report_id):
            return {
                "schema": 1,
                "report_id": report_id,
                "status": "running",
                "metadata": {},
                "steps": [],
            }

        def lock_message(report_id):
            return b"sub2api-validation-report-v1\n" + report_id.encode() + b"\n"

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            unrelated = root / "foreign.json"
            unrelated_data = json.dumps(report("f" * 32))
            unrelated.write_text(unrelated_data)
            unrelated_lock = root / "foreign.json.lock"
            unrelated_lock.write_text("foreign")

            bad_id = "a" * 32
            bad_name = f"20261219T000000.000000Z-{bad_id}.json"
            bad_report = root / bad_name
            bad_report.write_text(json.dumps(report(bad_id)))
            bad_lock = root / f"{bad_name}.lock"
            bad_lock.write_text("not an owned lease")

            link_id = "b" * 32
            link_name = f"20261219T000000.000000Z-{link_id}.json"
            external = root / "external.json"
            external_data = json.dumps(report(link_id))
            external.write_text(external_data)
            linked_report = root / link_name
            linked_report.symlink_to(external)
            linked_lock = root / f"{link_name}.lock"
            linked_lock.write_bytes(lock_message(link_id))

            lock_id = "c" * 32
            lock_name = f"20261219T000000.000000Z-{lock_id}.json"
            locked_report = root / lock_name
            locked_report.write_text(json.dumps(report(lock_id)))
            target_lock = root / "target.lock"
            target_lock.write_bytes(lock_message(lock_id))
            target_lock.chmod(0o640)
            symlink_lock = root / f"{lock_name}.lock"
            symlink_lock.symlink_to(target_lock)

            orphan_id = "d" * 32
            orphan_name = f"20261219T000000.000000Z-{orphan_id}.json"
            foreign_orphan = root / f"{orphan_name}.lock"
            foreign_orphan.write_text("foreign")
            owned_orphan = root / f"20261219T000000.000000Z-{'e' * 32}.json.lock"
            owned_orphan.write_bytes(lock_message("e" * 32))

            with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory}):
                with validation_output.report_scope(ROOT, base="HEAD"):
                    pass

            self.assertEqual(unrelated_data, unrelated.read_text())
            self.assertEqual("foreign", unrelated_lock.read_text())
            self.assertEqual("running", json.loads(bad_report.read_text())["status"])
            self.assertEqual("not an owned lease", bad_lock.read_text())
            self.assertTrue(linked_report.is_symlink())
            self.assertEqual(external_data, external.read_text())
            self.assertEqual(lock_message(link_id), linked_lock.read_bytes())
            self.assertTrue(symlink_lock.is_symlink())
            self.assertEqual(lock_message(lock_id), target_lock.read_bytes())
            self.assertEqual(0o640, stat.S_IMODE(os.lstat(target_lock).st_mode))
            self.assertEqual("running", json.loads(locked_report.read_text())["status"])
            self.assertEqual("foreign", foreign_orphan.read_text())
            self.assertFalse(owned_orphan.exists())

    def test_finish_does_not_remove_a_lock_replaced_by_another_owner(self):
        with tempfile.TemporaryDirectory() as directory:
            active = validation_output.Report(directory, {"profile": "full"})
            active.lease_path.unlink()
            replacement = os.open(
                active.lease_path,
                os.O_WRONLY | os.O_CREAT | os.O_EXCL,
                0o600,
            )
            try:
                os.write(replacement, b"another owner\n")
            finally:
                os.close(replacement)
            active.finish("success")
            self.assertEqual(b"another owner\n", active.lease_path.read_bytes())
            self.assertEqual("success", json.loads(active.path.read_text())["status"])

    def test_an_abruptly_stopped_validation_is_marked_interrupted_before_the_next_run(self):
        with tempfile.TemporaryDirectory() as directory:
            environment = dict(os.environ, SUB2API_VALIDATION_REPORT_DIR=directory)
            child = subprocess.run([
                sys.executable, "-c",
                "import os; from tools import validation_output as output; "
                "scope=output.report_scope('.', base='HEAD'); scope.__enter__(); os._exit(73)",
            ], cwd=ROOT, env=environment)
            self.assertEqual(73, child.returncode)
            paths = list(Path(directory).glob("*.json"))
            self.assertEqual(1, len(paths))
            self.assertEqual("running", json.loads(paths[0].read_text())["status"])
            with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory}):
                with validation_output.report_scope(ROOT, base="HEAD"):
                    pass
            report = json.loads(paths[0].read_text())
            self.assertEqual("interrupted", report["status"])
            self.assertEqual("owner-exited-without-summary", report["termination"])
            self.assertNotIn("seconds", report)
            self.assertFalse(list(Path(directory).glob("*.lock")))

    def test_an_abruptly_stopped_ci_report_with_a_null_lane_is_recovered(self):
        with tempfile.TemporaryDirectory() as directory:
            environment = dict(os.environ, SUB2API_VALIDATION_REPORT_DIR=directory)
            child = subprocess.run([
                sys.executable, "-c",
                "import os; from tools import validation_output as output; "
                "report=output.Report(os.environ['SUB2API_VALIDATION_REPORT_DIR'], "
                "{'profile':'full'}); "
                "report.step('CI step', None, 0.25, 0); os._exit(73)",
            ], cwd=ROOT, env=environment)
            self.assertEqual(73, child.returncode)
            report_path, = Path(directory).glob("*.json")
            running = json.loads(report_path.read_text())
            self.assertEqual("running", running["status"])
            self.assertIsNone(running["steps"][0]["lane"])
            with mock.patch.dict(
                os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory}
            ):
                with validation_output.report_scope(ROOT, base="HEAD"):
                    pass
            report = json.loads(report_path.read_text())
            self.assertEqual("interrupted", report["status"])
            self.assertEqual("owner-exited-without-summary", report["termination"])
            self.assertEqual(running["steps"], report["steps"])
            self.assertNotIn("seconds", report)
            self.assertFalse(Path(str(report_path) + ".lock").exists())

    def test_malformed_reports_are_preserved_during_recovery(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "foreign.json"
            content = "{not a validation summary\n"
            path.write_text(content)
            with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_REPORT_DIR": directory}):
                with validation_output.report_scope(ROOT, base="HEAD"):
                    pass
            self.assertEqual(content, path.read_text())

    def test_malformed_owned_report_pairs_are_preserved_during_recovery(self):
        report_id = "a" * 32
        report_name = f"20261219T000000.000000Z-{report_id}.json"
        lease = b"sub2api-validation-report-v1\n" + report_id.encode() + b"\n"
        base = {
            "schema": 1,
            "report_id": report_id,
            "status": "running",
            "metadata": {"profile": "full"},
            "steps": [],
        }
        cases = [
            ("malformed-json", b'{"schema": 1,'),
            ("missing-metadata", json.dumps({k: v for k, v in base.items() if k != "metadata"}).encode()),
            ("broken-metadata", json.dumps({**base, "metadata": []}).encode()),
            ("missing-steps", json.dumps({k: v for k, v in base.items() if k != "steps"}).encode()),
            ("broken-steps", json.dumps({**base, "steps": "not a list"}).encode()),
            ("broken-step", json.dumps({**base, "steps": [{"name": "incomplete"}]}).encode()),
            ("missing-lane", json.dumps({**base, "steps": [{
                "name": "step", "seconds": 0, "queued_seconds": 0, "returncode": 0,
            }]}).encode()),
            ("invalid-lane", json.dumps({**base, "steps": [{
                "name": "step", "lane": ["frontend"], "seconds": 0,
                "queued_seconds": 0, "returncode": 0,
            }]}).encode()),
            ("non-finite-nested-metadata",
             json.dumps({**base, "metadata": {"nested": {"ratio": 0}}})
             .replace('"ratio": 0', '"ratio": 1e500').encode()),
            ("invalid-duration", json.dumps({**base, "steps": [{
                "name": "step", "lane": "frontend", "seconds": -1,
                "queued_seconds": 0, "returncode": 0,
            }]}).encode()),
            ("invalid-status", json.dumps({**base, "status": "unknown"}).encode()),
            ("unhashable-status", json.dumps({**base, "status": ["running"]}).encode()),
        ]
        for name, content in cases:
            with self.subTest(name), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                report_path = root / report_name
                lease_path = root / f"{report_name}.lock"
                report_path.write_bytes(content)
                lease_path.write_bytes(lease)
                lease_path.chmod(0o600)
                active = validation_output.Report(directory, {"profile": "full"})
                try:
                    self.assertEqual(content, report_path.read_bytes())
                    self.assertEqual(lease, lease_path.read_bytes())
                    self.assertEqual(0o600, stat.S_IMODE(os.lstat(lease_path).st_mode))
                finally:
                    active.finish("success")

    @unittest.skipUnless(hasattr(os, "mkfifo"), "requires FIFO support")
    def test_non_regular_report_does_not_block_recovery(self):
        report_id = "b" * 32
        report_name = f"20261219T000000.000000Z-{report_id}.json"
        lease = b"sub2api-validation-report-v1\n" + report_id.encode() + b"\n"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            report_path = root / report_name
            lease_path = root / f"{report_name}.lock"
            os.mkfifo(report_path)
            lease_path.write_bytes(lease)
            lease_path.chmod(0o600)
            child = subprocess.run([
                sys.executable, "-c",
                "import os; from tools import validation_output as output; "
                "report=output.Report(os.environ['SUB2API_VALIDATION_REPORT_DIR'], {'profile':'full'}); "
                "report.finish('success')",
            ], cwd=ROOT, env=dict(os.environ, SUB2API_VALIDATION_REPORT_DIR=directory),
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=5)
            self.assertEqual(0, child.returncode, child.stderr.decode("utf-8", "replace"))
            self.assertTrue(stat.S_ISFIFO(os.lstat(report_path).st_mode))
            self.assertEqual(lease, lease_path.read_bytes())

    @unittest.skipUnless(hasattr(os, "mkfifo"), "requires FIFO support")
    def test_report_open_remains_nonblocking_after_a_file_type_race(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            regular = root / "regular"
            regular.write_bytes(b"")
            fifo = root / "fifo"
            os.mkfifo(fifo)
            # Simulate the checked file being replaced by a FIFO before open.
            probe = """\
import os, sys
from pathlib import Path
from unittest import mock
from tools import validation_output as output
with mock.patch.object(output, '_lstat_regular', return_value=os.stat(sys.argv[1])):
    assert output._read_regular_file(Path(sys.argv[2])) is None
"""
            child = subprocess.run([
                sys.executable, "-c", probe, str(regular), str(fifo),
            ], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=5)
            self.assertEqual(0, child.returncode, child.stderr.decode("utf-8", "replace"))
            self.assertTrue(stat.S_ISFIFO(os.lstat(fifo).st_mode))

    def test_production_build_forces_fresh_compiler_state(self):
        # The release audit reproduced an OOM hidden by an incremental build.
        # Dependency caches may survive; the production compiler must run again.
        import json
        package = json.loads((ROOT / "frontend/package.json").read_text())
        self.assertIn("vue-tsc -b --force", package["scripts"]["build"])

    def test_pnpm_allows_only_required_dependency_build_scripts(self):
        # pnpm 10 blocks dependency lifecycle scripts unless explicitly allowed.
        package = json.loads((ROOT / "frontend/package.json").read_text())
        self.assertCountEqual(
            ["esbuild", "vue-demi"],
            package["pnpm"]["onlyBuiltDependencies"],
        )

    def test_changed_pr_inputs_cannot_publish_verified_proof(self):
        import json
        proof = push.ValidationProof("a" * 40, "b" * 40)
        valid = {"state": "open", "head": {"sha": proof.head},
                 "base": {"sha": proof.base}, "body": push.validation_marker(proof)}
        for changed in ({"head": {"sha": "c" * 40}}, {"base": {"sha": "d" * 40}},
                        {"body": "missing"}, {"body": valid["body"] * 2},
                        {"state": "closed", "merged": False}):
            with self.subTest(changed=changed), mock.patch.object(
                push, "capture", return_value=json.dumps({**valid, **changed})
            ):
                with self.assertRaises(push.PushCliError):
                    push.verify_pull_request_proof("LuckyKuang/sub2api-plus",
                                                  "https://github.com/LuckyKuang/sub2api-plus/pull/22", proof)

    def test_owned_session_ends_on_success_failure_and_interrupt(self):
        # A foreground stdin lease has an owner and closes through every exit.
        original = subprocess.Popen
        for error in (None, RuntimeError("failure"), KeyboardInterrupt()):
            processes = []
            def start(*args, **kwargs):
                process = original(*args, **kwargs)
                processes.append(process)
                return process
            try:
                with mock.patch.object(runtime.subprocess, "Popen", side_effect=start):
                    with runtime.runtime_session(runtime.Runtime("wsl2-docker")):
                        if error:
                            raise error
            except (RuntimeError, KeyboardInterrupt):
                pass
            self.assertEqual(1, len(processes))
            self.assertIsNotNone(processes[0].poll(), "session process leaked")
            self.assertTrue(processes[0].stdin.closed)

    def test_cache_ownership_never_comes_from_age_size_or_generic_workdir(self):
        base, apt, tools, browser, final, other, compose = (character * 25 for character in "abcdefg")
        records = [
            {"ID": base, "Description": "pulled from debian", "Parents": []},
            {"ID": apt, "Description": "RUN apt install", "Parents": [base]},
            {"ID": tools, "Description": "RUN printf marker >/etc/sub2api-validation", "Parents": [apt]},
            {"ID": browser, "Description": "RUN install /opt/sub2api-playwright", "Parents": [tools]},
            {"ID": compose, "Description": "RUN curl https://github.com/docker/compose/releases/download/v5.6.0/parser", "Parents": [browser]},
            {"ID": final, "Description": "[7/7] WORKDIR /workspace", "Parents": [compose]},
            {"ID": other, "Description": "RUN unrelated application", "Parents": [tools]},
            {"ID": "z" * 25, "Description": "WORKDIR /workspace", "Parents": []},
        ]
        self.assertEqual(sorted([apt, tools, browser, compose, final]), runtime.validation_build_cache_ids(records))
        self.assertEqual([], runtime.validation_build_cache_ids(records[-2:]))

    def test_download_failure_aborts_actual_validation_image_install_step(self):
        # A failed curl on the left of `curl | sh` used to be hidden by sh's
        # successful exit. Exercise the Dockerfile's real shell block offline.
        text = (ROOT / "deploy/Dockerfile.validation").read_text()
        script = "set -eu; " + text.split("RUN set -eu; \\\n", 1)[1].split("# Playwright", 1)[0]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            marker = root / "installed-marker"
            script = script.replace("/etc/sub2api-validation", str(marker))
            for name in ("tar", "ln", "corepack", "go", "python3", "rm", "mkdir", "chmod", "sh"):
                executable = root / name
                executable.write_text("#!/bin/sh\nexit 0\n")
                executable.chmod(0o755)
            curl = root / "curl"
            curl.write_text('''#!/bin/sh
case "$*" in
  *golangci-lint*) exit 35 ;;
  *) exit 0 ;;
esac
''')
            curl.chmod(0o755)
            environment = dict(os.environ, PATH=str(root), TARGETARCH="amd64",
                               **runtime.declared_validation_pins(ROOT))
            original = ('set -eu; curl -sSfL https://raw.githubusercontent.com/golangci/golangci-lint/HEAD/install.sh '
                        '| sh -s -- -b /usr/local/bin "v${GOLANGCI_LINT_VERSION}"; '
                        f"printf complete >{marker}")
            control = subprocess.run(["/bin/sh", "-c", original], env=environment,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(0, control.returncode, "original pipeline no longer reproduces the masked failure")
            self.assertTrue(marker.exists())
            marker.unlink()
            result = subprocess.run(["/bin/sh", "-c", script], env=dict(os.environ, PATH=str(root), TARGETARCH="amd64",
                                                                       **runtime.declared_validation_pins(ROOT)),
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(35, result.returncode, "failed tool download was not the terminating error")
            self.assertFalse(marker.exists(), "install completion marker survived failed download")

    def test_step_output_is_visible_before_child_finishes(self):
        # The child needs acknowledgement of its first line to finish. Capturing
        # until process exit necessarily times out and detects the original bug.
        with tempfile.TemporaryDirectory() as directory:
            acknowledgement = Path(directory) / "ack"
            script = ("import pathlib,time,sys; print('progress-ready',flush=True); "
                      "p=pathlib.Path(sys.argv[1]); end=time.monotonic()+2; "
                      "exec('while not p.exists() and time.monotonic()<end: time.sleep(.01)'); "
                      "sys.exit(0 if p.exists() else 7)")
            def observe(*args, **kwargs):
                if any("progress-ready" == str(item).strip() for item in args):
                    acknowledgement.touch()
            with mock.patch("builtins.print", side_effect=observe):
                push.run_step("Streaming fixture", [sys.executable, "-c", script, str(acknowledgement)],
                              cwd=ROOT, lane="fixture", capture_output=True)
            self.assertTrue(acknowledgement.exists())


if __name__ == "__main__":
    unittest.main()
