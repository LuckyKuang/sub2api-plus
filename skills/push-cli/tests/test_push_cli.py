from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "push_cli.py"
SPEC = importlib.util.spec_from_file_location("push_cli_under_test", SCRIPT)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"unable to load {SCRIPT}")
push_cli = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = push_cli
SPEC.loader.exec_module(push_cli)


class ProbeRuntimeTest(unittest.TestCase):
    # Requirement: macOS validation uses Colima exclusively, with a checked
    # context/socket; environment-selected daemons/builders cannot redirect it.
    def macos_probe(self, optional, *, environment=None, which=None):
        with (
            mock.patch.object(push_cli.platform, "system", return_value="Darwin"),
            mock.patch.object(push_cli.shutil, "which", side_effect=which or (lambda name: f"/bin/{name}")),
            mock.patch.dict(os.environ, environment or {}, clear=True),
            mock.patch.object(push_cli, "optional_capture", side_effect=optional),
            mock.patch.object(push_cli, "probe_docker") as fallback,
        ):
            result = push_cli.probe_runtime()
        fallback.assert_not_called()
        return result

    def colima_commands(self, *, profile="default", status=None, endpoint=None, fail=None):
        context = "colima" if profile == "default" else "colima-quality"
        socket = "unix:///fixture/colima/docker.sock"
        replies = {
            ("colima", "--profile", profile, "status", "--json"): json.dumps(status if status is not None else {
                "runtime": "docker", "docker_socket": socket, "cpu": 4, "memory": 8589934592,
            }),
            ("docker", "--context", context, "context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"): endpoint or socket,
            ("docker", "--context", context, "info"): "ready",
            ("docker", "--context", context, "compose", "version"): "Docker Compose version v2.40.0",
            ("docker", "--context", context, "buildx", "inspect", context):
                f"Name: {context}\nDriver: docker\n\nNodes:\nName: {context}\nEndpoint: {context}\nStatus: running\n",
        }
        calls = []
        def optional(command, **_):
            calls.append(list(command))
            key = tuple(command)
            self.assertIn(key, replies, "unexpected or unscoped runtime call")
            return (False, "private diagnostic") if key == fail else (True, replies[key])
        return optional, calls

    def test_macos_uses_verified_colima_despite_foreign_environment_defaults(self) -> None:
        optional, calls = self.colima_commands()
        runtime = self.macos_probe(optional, environment={
            "DOCKER_HOST": "tcp://foreign.invalid:2375", "DOCKER_CONTEXT": "desktop-linux",
            "BUILDX_BUILDER": "remote-builder",
        })
        self.assertEqual("colima-docker", runtime.name)
        self.assertEqual("colima", runtime.docker_context)
        self.assertEqual(["docker", "--context", "colima"], push_cli.validation_runtime.engine_command(runtime))
        self.assertEqual(5, len(calls))

    def test_named_colima_profile_has_its_own_verified_context(self) -> None:
        optional, calls = self.colima_commands(profile="quality")
        runtime = self.macos_probe(optional, environment={"SUB2API_COLIMA_PROFILE": "quality"})
        self.assertEqual("colima-quality", runtime.docker_context)
        self.assertEqual(["colima", "--profile", "quality", "status", "--json"], calls[0])

    def test_absent_colima_or_docker_cannot_fall_back_to_apple_or_desktop(self) -> None:
        for missing in ("colima", "docker"):
            optional = mock.Mock()
            with self.subTest(missing=missing), self.assertRaisesRegex(push_cli.PushCliError, "requires Colima"):
                self.macos_probe(optional, which=lambda name: None if name == missing else f"/bin/{name}")
            optional.assert_not_called()

    def test_stopped_colima_and_unusable_docker_or_compose_are_hard_failures(self) -> None:
        for failed in (
            ("colima", "--profile", "default", "status", "--json"),
            ("docker", "--context", "colima", "info"),
            ("docker", "--context", "colima", "compose", "version"),
            ("docker", "--context", "colima", "buildx", "inspect", "colima"),
        ):
            optional, calls = self.colima_commands(fail=failed)
            with self.subTest(command=failed), self.assertRaises(push_cli.PushCliError) as caught:
                self.macos_probe(optional)
            self.assertNotIn("private diagnostic", str(caught.exception))
            self.assertEqual(list(failed), calls[-1])

    def test_foreign_or_unready_builder_is_rejected_before_build_or_cleanup(self) -> None:
        for builder in (
            "Driver: remote\nEndpoint: tcp://foreign:1234\nStatus: running\n",
            "Driver: docker\nEndpoint: foreign-context\nStatus: running\n",
            "Driver: docker\nEndpoint: colima\nStatus: stopped\n",
            "Driver: docker\nEndpoint: colima\nStatus: running\nEndpoint: other\nStatus: running\n",
            "invalid status",
        ):
            optional, calls = self.colima_commands()
            def inspect(command):
                if command[-3:] == ["buildx", "inspect", "colima"]:
                    return True, builder
                return optional(command)
            with self.subTest(builder=builder), self.assertRaisesRegex(push_cli.PushCliError, "Colima Buildx"):
                self.macos_probe(inspect)

    def test_colima_rejects_wrong_runtime_missing_capacity_and_invalid_status(self) -> None:
        valid = {"runtime": "docker", "docker_socket": "unix:///fixture/colima/docker.sock", "cpu": 4, "memory": 8589934592}
        for status in ({}, [], {**valid, "runtime": "containerd"}, {**valid, "cpu": 3},
                       {**valid, "memory": 8589934591}, {**valid, "docker_socket": "tcp://foreign:2375"}):
            optional, calls = self.colima_commands(status=status)
            with self.subTest(status=status), self.assertRaises(push_cli.PushCliError):
                self.macos_probe(optional)
            self.assertEqual(1, len(calls))
        with self.assertRaises(push_cli.PushCliError):
            self.macos_probe(lambda command: (True, "not-json"))

    def test_foreign_context_socket_is_rejected_before_contacting_daemon(self) -> None:
        optional, calls = self.colima_commands(endpoint="unix:///var/run/docker.sock")
        with self.assertRaisesRegex(push_cli.PushCliError, "foreign Docker endpoint"):
            self.macos_probe(optional)
        self.assertEqual(2, len(calls))

    def test_invalid_profile_is_rejected_before_any_runtime_call(self) -> None:
        for profile in ("../default", "--host", "quality\nother"):
            optional = mock.Mock()
            with self.subTest(profile=profile), self.assertRaisesRegex(push_cli.PushCliError, "invalid.*COLIMA_PROFILE"):
                self.macos_probe(optional, environment={"SUB2API_COLIMA_PROFILE": profile})
            optional.assert_not_called()

    def test_windows_requires_wsl2_before_any_docker_probe(self) -> None:
        with (
            mock.patch.dict(os.environ, {push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/home/fixture/repo"}),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(push_cli.shutil, "which", return_value=None),
            mock.patch.object(push_cli, "probe_docker") as probe_docker,
        ):
            with self.assertRaisesRegex(push_cli.PushCliError, "requires wsl.exe"):
                push_cli.probe_runtime()

        probe_docker.assert_not_called()

    def test_windows_requires_linux_checkout_before_any_docker_probe(self) -> None:
        with (
            mock.patch.dict(os.environ, {}, clear=True),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(push_cli, "probe_docker") as probe_docker,
        ):
            with self.assertRaisesRegex(push_cli.PushCliError, "independent checkout"):
                push_cli.probe_runtime()
        probe_docker.assert_not_called()

    def test_windows_rejects_windows_mount_checkout(self) -> None:
        with (
            mock.patch.dict(os.environ, {
                push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/mnt/c/DevTools/sub2api-plus",
            }),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(push_cli, "probe_docker") as probe_docker,
        ):
            with self.assertRaisesRegex(push_cli.PushCliError, "/mnt/.*forbidden"):
                push_cli.probe_runtime()
        probe_docker.assert_not_called()

    def test_windows_starts_a_supported_stopped_distribution(self) -> None:
        # An idle WSL shutdown must not require a user-owned keepalive process.
        wsl = "C:/Windows/System32/wsl.exe"
        def captured(command, **kwargs):
            if command == [wsl, "-l", "-v"]:
                return "NAME STATE VERSION\nUbuntu Stopped 2\nFedora Running 2"
            self.fail(f"unexpected command: {command}")
        with (
            mock.patch.dict(os.environ, {push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/home/fixture/repo"}),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(push_cli.shutil, "which", return_value=wsl),
            mock.patch.object(push_cli, "capture", side_effect=captured),
            mock.patch.object(push_cli, "probe_docker", return_value=(True, "Docker Compose")) as probe,
            mock.patch.object(push_cli.validation_runtime, "verify_wsl_checkout") as verify,
        ):
            runtime = push_cli.probe_runtime()
        self.assertEqual("wsl2-docker", runtime.name)
        self.assertEqual("/home/fixture/repo", runtime.compose_root)
        probe.assert_called_once_with((wsl, "-d", "Ubuntu", "--exec"))
        verify.assert_called_once()

    def test_windows_uses_docker_inside_running_wsl2_linux(self) -> None:
        wsl = "C:/Windows/System32/wsl.exe"
        windows_root = Path(r"C:\DevTools\code\github\sub2api-plus")

        def captured(command: list[str], **_: object) -> str:
            if command == [wsl, "-l", "-v"]:
                return "NAME STATE VERSION\nUbuntu-24.04 Running 2"
            self.fail(f"unexpected command: {command}")

        with (
            mock.patch.dict(os.environ, {
                push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/home/fixture/sub2api-plus-validation",
            }),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(
                push_cli.shutil,
                "which",
                side_effect=lambda command: wsl if command == "wsl.exe" else None,
            ),
            mock.patch.object(push_cli, "ROOT", windows_root),
            mock.patch.object(push_cli, "capture", side_effect=captured),
            mock.patch.object(
                push_cli,
                "probe_docker",
                return_value=(True, "Docker Compose version v2.40.0"),
            ) as probe_docker,
            mock.patch.object(push_cli.validation_runtime, "verify_wsl_checkout") as verify,
        ):
            runtime = push_cli.probe_runtime()

        prefix = (wsl, "-d", "Ubuntu-24.04", "--exec")
        self.assertEqual("wsl2-docker", runtime.name)
        self.assertEqual(prefix, runtime.prefix)
        self.assertEqual("/home/fixture/sub2api-plus-validation", runtime.compose_root)
        probe_docker.assert_called_once_with(prefix)
        verify.assert_called_once()

    def test_windows_never_falls_back_to_host_docker(self) -> None:
        wsl = "C:/Windows/System32/wsl.exe"
        with (
            mock.patch.dict(os.environ, {push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/home/fixture/repo"}),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(
                push_cli.shutil,
                "which",
                side_effect=lambda command: wsl if command == "wsl.exe" else None,
            ),
            mock.patch.object(
                push_cli,
                "capture",
                return_value="NAME STATE VERSION\nUbuntu Running 2",
            ),
            mock.patch.object(
                push_cli,
                "probe_docker",
                return_value=(False, "docker is unavailable"),
            ) as probe_docker,
        ):
            with self.assertRaisesRegex(
                push_cli.PushCliError,
                "Docker and Docker Compose are not usable inside it",
            ):
                push_cli.probe_runtime()

        probe_docker.assert_called_once_with((wsl, "-d", "Ubuntu", "--exec"))

    def test_windows_rejects_non_debian_ubuntu_distributions(self) -> None:
        wsl = "C:/Windows/System32/wsl.exe"
        with (
            mock.patch.dict(os.environ, {push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/home/fixture/repo"}),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(
                push_cli.shutil,
                "which",
                side_effect=lambda command: wsl if command == "wsl.exe" else None,
            ),
            mock.patch.object(
                push_cli,
                "capture",
                return_value=(
                    "NAME STATE VERSION\n"
                    "FedoraLinux-42 Running 2\n"
                    "docker-desktop Running 2"
                ),
            ),
            mock.patch.object(push_cli, "probe_docker") as probe_docker,
        ):
            with self.assertRaisesRegex(
                push_cli.PushCliError,
                "requires a WSL2 Debian or Ubuntu",
            ):
                push_cli.probe_runtime()

        probe_docker.assert_not_called()

    def test_windows_ignores_running_fedora_when_ubuntu_is_available(self) -> None:
        wsl = "C:/Windows/System32/wsl.exe"

        def captured(command: list[str], **_: object) -> str:
            if command == [wsl, "-l", "-v"]:
                return (
                    "NAME STATE VERSION\n"
                    "FedoraLinux-42 Running 2\n"
                    "Debian Running 2"
                )
            self.fail(f"unexpected command: {command}")

        with (
            mock.patch.dict(os.environ, {push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/home/fixture/repo"}),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(
                push_cli.shutil,
                "which",
                side_effect=lambda command: wsl if command == "wsl.exe" else None,
            ),
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "capture", side_effect=captured),
            mock.patch.object(
                push_cli,
                "probe_docker",
                return_value=(True, "Docker Compose version v2.40.0"),
            ) as probe_docker,
            mock.patch.object(push_cli.validation_runtime, "verify_wsl_checkout"),
        ):
            runtime = push_cli.probe_runtime()

        probe_docker.assert_called_once_with((wsl, "-d", "Debian", "--exec"))
        self.assertEqual("wsl2-docker", runtime.name)
        self.assertEqual("/home/fixture/repo", runtime.compose_root)

    def test_windows_parses_utf16_default_marker_and_ignores_other_distros(self) -> None:
        wsl = "C:/Windows/System32/wsl.exe"
        listing = (
            "\ufeff  N\x00A\x00M\x00E\x00 \x00S\x00T\x00A\x00T\x00E\x00 \x00V\x00E\x00R\x00S\x00I\x00O\x00N\x00\n"
            "* Ubuntu-24.04 (Default)           Running         2\n"
            "  FedoraLinux-42                   Running         2\n"
        )

        def captured(command: list[str], **_: object) -> str:
            if command == [wsl, "-l", "-v"]:
                return listing
            self.fail(f"unexpected command: {command}")

        with (
            mock.patch.dict(os.environ, {push_cli.validation_runtime.WSL_CHECKOUT_ENV: "/home/fixture/repo"}),
            mock.patch.object(push_cli.platform, "system", return_value="Windows"),
            mock.patch.object(
                push_cli.shutil,
                "which",
                side_effect=lambda command: wsl if command == "wsl.exe" else None,
            ),
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "capture", side_effect=captured),
            mock.patch.object(
                push_cli,
                "probe_docker",
                return_value=(True, "Docker Compose version v2.40.0"),
            ) as probe_docker,
            mock.patch.object(push_cli.validation_runtime, "verify_wsl_checkout"),
        ):
            runtime = push_cli.probe_runtime()

        probe_docker.assert_called_once_with((wsl, "-d", "Ubuntu-24.04", "--exec"))
        self.assertEqual("wsl2-docker", runtime.name)
        self.assertEqual("/home/fixture/repo", runtime.compose_root)


class DebianUbuntuNameTest(unittest.TestCase):
    def test_accepts_debian_and_ubuntu_family_names(self) -> None:
        for name in (
            "Debian",
            "debian",
            "Ubuntu",
            "Ubuntu-24.04",
            "ubuntu-22.04",
            "Ubuntu-24.04 (Default)",
        ):
            self.assertTrue(push_cli.is_debian_or_ubuntu_wsl(name), name)

    def test_rejects_other_wsl_names(self) -> None:
        for name in ("FedoraLinux-42", "openSUSE-Tumbleweed", "docker-desktop", "kali-linux"):
            self.assertFalse(push_cli.is_debian_or_ubuntu_wsl(name), name)

    def test_parse_strips_nul_bytes_and_default_marker(self) -> None:
        parsed = push_cli.parse_wsl_distributions(
            "* Ubuntu-24.04 (Default)\x00           Running         2\n"
            "  Debian                 Stopped         2\n"
        )
        self.assertEqual(
            [("Ubuntu-24.04", "Running"), ("Debian", "Stopped")],
            parsed,
        )


class FrontendSecurityCheckTest(unittest.TestCase):
    def test_vulnerability_exit_runs_exception_checker_with_audit_json(self) -> None:
        audit = {
            "advisories": {
                "1": {
                    "module_name": "xlsx",
                    "severity": "high",
                    "github_advisory_id": "GHSA-example",
                }
            }
        }
        audit_result = subprocess.CompletedProcess(
            ["pnpm", "audit"],
            1,
            stdout=push_cli.json.dumps(audit),
            stderr="node deprecation warning",
        )
        audit_path: Path | None = None

        def verify_exception_check(
            name: str,
            command: list[str],
            cwd: Path,
        ) -> None:
            nonlocal audit_path
            self.assertEqual("Frontend audit exceptions", name)
            self.assertEqual(Path.cwd(), cwd)
            self.assertEqual("--audit", command[2])
            audit_path = Path(command[3])
            with audit_path.open(encoding="utf-8") as handle:
                self.assertEqual(audit, push_cli.json.load(handle))
            self.assertEqual(
                ["--exceptions", ".github/audit-exceptions.yml"],
                command[4:],
            )

        with (
            mock.patch.object(push_cli, "ROOT", Path.cwd()),
            mock.patch.object(push_cli, "run_command", return_value=audit_result) as run_command,
            mock.patch.object(push_cli, "run_step", side_effect=verify_exception_check),
        ):
            push_cli.run_frontend_security_check()

        run_command.assert_called_once_with(
            ["pnpm", "audit", "--prod", "--audit-level=high", "--json"],
            cwd=Path.cwd() / "frontend",
            capture=True,
            merge_stderr=False,
        )
        self.assertIsNotNone(audit_path)
        self.assertFalse(audit_path.exists())

    def test_candidate_audit_uses_its_own_tree_and_exception_policy(self) -> None:
        audit = {"advisories": {}, "vulnerabilities": {}}
        result = subprocess.CompletedProcess([], 0, stdout=json.dumps(audit))
        with (
            mock.patch.object(push_cli, "run_command", return_value=result) as run_command,
            mock.patch.object(push_cli, "run_step") as run_step,
        ):
            push_cli.run_frontend_security_check(tree="frontend-react")
        self.assertEqual(Path.cwd() / "frontend-react", run_command.call_args.kwargs["cwd"])
        command = run_step.call_args.args[1]
        self.assertEqual(["--exceptions", ".github/frontend-react-audit-exceptions.yml"], command[-2:])

    def test_invalid_audit_json_is_a_hard_failure(self) -> None:
        audit_result = subprocess.CompletedProcess(
            ["pnpm", "audit"],
            1,
            stdout="registry unavailable",
        )
        with mock.patch.object(push_cli, "run_command", return_value=audit_result):
            with self.assertRaisesRegex(push_cli.PushCliError, "invalid JSON"):
                push_cli.run_frontend_security_check()

    def test_audit_error_payload_is_a_hard_failure(self) -> None:
        audit_result = subprocess.CompletedProcess(
            ["pnpm", "audit"],
            1,
            stdout='{"error":{"code":"ERR_PNPM_AUDIT_BAD_RESPONSE"}}',
        )
        with mock.patch.object(push_cli, "run_command", return_value=audit_result):
            with self.assertRaisesRegex(push_cli.PushCliError, "audit error"):
                push_cli.run_frontend_security_check()


class LocalChecksTest(unittest.TestCase):
    # AGENTS.md Verification. Every full run must finish each command before
    # starting the next, including light frontend work and the final audit.
    # A failure stops subsequent effects. Focused work keeps its selected scope.
    def test_full_runs_in_inventory_order_and_stops_at_first_failure(self) -> None:
        inventory = [
            ("Backend unit tests", "backend-tests"),
            ("Backend integration tests", "backend-tests"),
            ("Seven-provider required unit regressions", "backend-tests"),
            ("Seven-provider required integration regressions", "backend-tests"),
            ("Backend lint", "backend-lint-policy"),
            ("Frontend frozen install", "frontend"),
            ("Frontend production build", "frontend"),
            ("Release policy tests", "backend-lint-policy"),
        ]
        steps = [push_cli.validation_checks.ValidationStep(name, ["fixture"], Path("/repo"), lane)
                 for name, lane in inventory]
        for runtime in ("colima-docker", "wsl2-docker", "docker"):
            for failed in (None, "Backend integration tests", "Release policy tests"):
                with self.subTest(runtime=runtime, failed=failed):
                    events = []
                    def execute(name, *args, **kwargs):
                        events.append(("start", name))
                        if name == failed:
                            raise push_cli.PushCliError("fixture failure")
                        # Allow an erroneously concurrent lane to start.
                        if name == "Backend unit tests":
                            time.sleep(0.02)
                        events.append(("end", name))

                    with (
                        mock.patch.object(push_cli, "run_command", return_value=subprocess.CompletedProcess([], 1, "")),
                        mock.patch.object(push_cli.validation_checks, "full_steps", return_value=steps),
                        mock.patch.object(push_cli, "run_step", side_effect=execute),
                        mock.patch.object(push_cli, "run_frontend_security_check",
                                          side_effect=lambda **kw: execute("audit")),
                    ):
                        def run():
                            push_cli.run_local_checks("origin", "feature", push_cli.Runtime(runtime))
                        if failed:
                            with self.assertRaisesRegex(push_cli.PushCliError, "fixture failure"):
                                run()
                        else:
                            run()
                    expected = []
                    for name, _ in inventory:
                        expected.append(("start", name))
                        if name == failed:
                            break
                        expected.append(("end", name))
                    else:
                        expected.extend([("start", "audit"), ("end", "audit")])
                    self.assertEqual(expected, events)

    def test_unresolved_or_finalization_profile_cannot_start_application_matrix(self) -> None:
        # Only resolved full and focused profiles own application checks.
        # Reject auto and metadata-only finalization before any command or audit.
        for profile in (push_cli.AUTO_PROFILE, push_cli.FINALIZATION_PROFILE):
            with (
                self.subTest(profile=profile),
                mock.patch.object(push_cli, "run_command") as command,
                mock.patch.object(push_cli, "run_step") as step,
                mock.patch.object(push_cli, "run_frontend_security_check") as audit,
            ):
                with self.assertRaisesRegex(push_cli.PushCliError, "resolved"):
                    push_cli.run_local_checks("origin", "feature", push_cli.Runtime("docker"),
                                              profile=profile)
                command.assert_not_called()
                step.assert_not_called()
                audit.assert_not_called()

    def test_focused_local_checks_use_scope_and_skip_unselected_frontend_audit(self) -> None:
        scope = {"paths": ["docs/guide.md"], "go_packages": [], "frontend_files": [],
                 "frontend_full": False, "lanes": ["repository-policy"]}
        steps = [push_cli.validation_checks.ValidationStep(
            "Validation scope regressions", ["python3", "scope.py"], Path("/repo"),
            "backend-lint-policy",
        )]
        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command", return_value=subprocess.CompletedProcess([], 1, "")),
            mock.patch.object(push_cli.validation_checks, "focused_steps", return_value=steps) as focused,
            mock.patch.object(push_cli.validation_checks, "full_steps") as full,
            mock.patch.object(push_cli, "run_step") as run_step,
            mock.patch.object(push_cli, "run_frontend_security_check") as audit,
        ):
            push_cli.run_local_checks(
                "origin", "feature", push_cli.Runtime("docker"),
                profile=push_cli.FOCUSED_PROFILE, scope=scope,
            )
        focused.assert_called_once()
        full.assert_not_called()
        run_step.assert_called_once()
        audit.assert_not_called()

    def test_full_inventory_runs_provider_gates_before_frontend_work(self) -> None:
        # The real full inventory must retain both provider gates and their
        # ordering even when the caller does not request --serial.
        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command", return_value=subprocess.CompletedProcess([], 1, "")),
            mock.patch.object(push_cli, "run_step") as run_step,
            mock.patch.object(push_cli, "run_frontend_security_check"),
        ):
            push_cli.run_local_checks("origin", "feature", push_cli.Runtime("docker"))
        names = [call.args[0] for call in run_step.call_args_list]
        required = [
            "Backend unit tests", "Backend integration tests",
            "Seven-provider required unit regressions",
            "Seven-provider required integration regressions",
            "Backend lint", "Frontend frozen install", "Frontend production build",
        ]
        self.assertEqual(required, [name for name in names if name in required])

    def test_full_policy_failure_stops_before_costly_work_and_audit(self) -> None:
        executed: list[str] = []

        def execute(name, *args, **kwargs):
            executed.append(name)
            if name == "Release policy tests":
                raise push_cli.PushCliError("policy failure")

        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command",
                              return_value=subprocess.CompletedProcess([], 1, "")),
            mock.patch.object(push_cli, "run_step", side_effect=execute),
            mock.patch.object(push_cli, "run_frontend_security_check") as audit,
        ):
            with self.assertRaisesRegex(push_cli.PushCliError, "policy failure"):
                push_cli.run_local_checks(
                    "origin", "feature", push_cli.Runtime("docker"),
                )
        self.assertEqual("Release policy tests", executed[-1])
        for name in (
            "Backend unit tests", "Backend integration tests", "Backend lint",
            "Frontend frozen install", "Frontend tests", "Frontend production build",
        ):
            self.assertNotIn(name, executed)
        audit.assert_not_called()

    def run_mixed_focused_checks(self):
        # Focused checks still allow light work to overlap within the VM budget.
        push_cli.run_local_checks(
            "origin", "feature", push_cli.Runtime("docker"),
            profile=push_cli.FOCUSED_PROFILE,
            scope={"paths": ["backend/a.go", "frontend/src/a.ts"],
                   "go_packages": ["./internal/a"], "frontend_files": ["src/a.ts"],
                   "frontend_full": True, "lanes": ["test-unit", "test-integration",
                                                    "golangci-lint", "frontend"]},
        )
    def test_candidate_focused_local_checks_skip_vue_audit(self) -> None:
        scope = {"paths": ["frontend-react/src/view.tsx"], "go_packages": [],
                 "frontend_files": [], "frontend_full": False,
                 "frontend_react_files": ["src/view.tsx"], "frontend_react_full": False,
                 "lanes": ["frontend", "frontend-security", "repository-policy"]}
        with (
            mock.patch.object(push_cli, "run_command", return_value=subprocess.CompletedProcess([], 1, "")),
            mock.patch.object(push_cli, "run_step"),
            mock.patch.object(push_cli, "run_frontend_security_check") as audit,
        ):
            push_cli.run_local_checks(
                "origin", "feature", push_cli.Runtime("docker"),
                profile=push_cli.FOCUSED_PROFILE, scope=scope, serial=True,
            )
        audit.assert_called_once_with(tree="frontend-react")

    def test_required_provider_go_commands_do_not_overlap_frontend_build(self):
        for provider_step in ("Seven-provider required unit regressions",
                              "Seven-provider required integration regressions"):
            with self.subTest(provider_step=provider_step):
                frontend_started = threading.Event()
                go_started = threading.Event()
                go_active = threading.Event()
                steps = [
                    push_cli.validation_checks.ValidationStep(
                        provider_step, ["python3", "gate.py"], Path("/repo"), "backend-tests"),
                    push_cli.validation_checks.ValidationStep(
                        "Frontend frozen install", ["pnpm", "install"], Path("/repo"), "frontend"),
                    push_cli.validation_checks.ValidationStep(
                        "Frontend production build", ["pnpm", "build"], Path("/repo"), "frontend"),
                ]

                def step(name, *args, **kwargs):
                    if name == "Frontend frozen install":
                        frontend_started.set()
                        self.assertTrue(go_started.wait(3))
                    elif name == provider_step:
                        self.assertTrue(frontend_started.wait(3))
                        go_active.set()
                        go_started.set()
                        time.sleep(0.05)
                        go_active.clear()
                    elif name == "Frontend production build":
                        self.assertFalse(go_active.is_set(), "provider Go gate and frontend build must share the memory slot")

                with (
                    mock.patch.object(push_cli, "ROOT", Path("/repo")),
                    mock.patch.object(push_cli, "run_command", return_value=subprocess.CompletedProcess([], 1, "")),
                    mock.patch.object(push_cli.validation_checks, "full_steps", return_value=steps),
                    mock.patch.object(push_cli, "run_step", side_effect=step),
                    mock.patch.object(push_cli, "run_frontend_security_check"),
                ):
                    push_cli.run_local_checks("origin", "feature", push_cli.Runtime("docker"))

    def test_cold_go_compilation_and_frontend_build_do_not_share_the_memory_budget(self):
        # Observed cold compilation plus frontend production build exhausted the
        # required 8-GiB VM. Frontend install/tests may overlap; heavy builds may not.
        frontend_started = threading.Event()
        go_started = threading.Event()
        go_active = threading.Event()
        def step(name, *args, **kwargs):
            if name == 'Frontend frozen install':
                frontend_started.set()
                self.assertTrue(go_started.wait(3))
            if name == 'Backend unit tests':
                self.assertTrue(frontend_started.wait(3))
                go_active.set()
                go_started.set()
                time.sleep(0.05)
                go_active.clear()
            if name == 'Frontend production build':
                self.assertTrue(go_started.wait(3))
                self.assertFalse(go_active.is_set(), 'frontend build must wait for Go compilation')
        with (
            mock.patch.object(push_cli, 'ROOT', Path('/repo')),
            mock.patch.object(push_cli, 'run_command', return_value=subprocess.CompletedProcess([], 1, '')),
            mock.patch.object(push_cli, 'run_step', side_effect=step),
            mock.patch.object(push_cli, 'run_frontend_security_check'),
        ):
            self.run_mixed_focused_checks()

    def test_focused_go_lint_waits_for_tests_while_frontend_can_overlap(self) -> None:
        # The prescribed 8-GiB runtime cannot sustain two Go analysis heaps
        # together. Keep all checks and allow the lighter frontend in parallel.
        frontend_started = threading.Event()
        backend_tests_done = threading.Event()
        def step(name, *args, **kwargs):
            if name == "Frontend frozen install":
                frontend_started.set()
            if name == "Backend unit tests":
                self.assertTrue(frontend_started.wait(3), "frontend must be able to run concurrently")
            if name == "Backend integration tests":
                backend_tests_done.set()
            if name == "Backend lint":
                self.assertTrue(backend_tests_done.is_set(), "Go lint must wait for both Go suites")
        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command", return_value=subprocess.CompletedProcess([], 1, "")),
            mock.patch.object(push_cli, "run_step", side_effect=step),
            mock.patch.object(push_cli, "run_frontend_security_check"),
        ):
            self.run_mixed_focused_checks()

    def test_static_checks_still_run_for_colima_runtime(self) -> None:
        git_miss = subprocess.CompletedProcess(["git"], 1, "")
        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command", return_value=git_miss),
            mock.patch.object(push_cli, "run_step") as run_step,
            mock.patch.object(push_cli, "run_frontend_security_check") as audit_check,
        ):
            runtime = push_cli.Runtime("colima-docker", docker_context="colima")
            push_cli.run_local_checks("origin", "feature", runtime)

        names = [call.args[0] for call in run_step.call_args_list]
        self.assertIn("Docker deployment helper syntax", names)
        self.assertIn("Compress CLI self-tests", names)
        compress_test = next(
            call
            for call in run_step.call_args_list
            if call.args[0] == "Compress CLI self-tests"
        )
        self.assertEqual(
            [sys.executable, "skills/compress-cli/tests/test_compress_cli.py"],
            compress_test.args[1],
        )
        self.assertIn("Push CLI self-tests", names)
        self.assertIn("Release CLI self-tests", names)
        self.assertIn("Backend unit tests", names)
        self.assertIn("Go test build tags", names)
        self.assertIn("Frontend production build", names)
        self.assertIn("Docker Compose security", names)
        self.assertIn("Docker runtime resources", names)
        audit_check.assert_has_calls([
            mock.call(lane="frontend", tree="frontend"),
            mock.call(lane="frontend", tree="frontend-react"),
        ])
        self.assertEqual(2, audit_check.call_count)

    def test_docker_runtime_checks_deployment_helper_syntax(self) -> None:
        git_miss = subprocess.CompletedProcess(["git"], 1, "")
        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command", return_value=git_miss),
            mock.patch.object(push_cli, "run_step") as run_step,
            mock.patch.object(push_cli, "run_frontend_security_check"),
        ):
            push_cli.run_local_checks("origin", "feature", push_cli.Runtime("docker"))

        names = [call.args[0] for call in run_step.call_args_list]
        self.assertIn("Docker deployment helper syntax", names)

    def test_focused_parallel_frontend_tests_respect_validation_container_cpu_budget(self) -> None:
        git_miss = subprocess.CompletedProcess(["git"], 1, "")
        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command", return_value=git_miss),
            mock.patch.object(push_cli, "run_step") as run_step,
            mock.patch.object(push_cli, "run_frontend_security_check"),
        ):
            self.run_mixed_focused_checks()

        frontend_test = next(
            call for call in run_step.call_args_list if call.args[0] == "Frontend tests"
        )
        self.assertEqual(
            [
                "pnpm",
                "--dir",
                "frontend",
                "run",
                "test:coverage",
                "--maxWorkers=2",
            ],
            frontend_test.args[1],
        )

    def test_serial_frontend_tests_use_the_full_container_cpu_budget(self) -> None:
        git_miss = subprocess.CompletedProcess(["git"], 1, "")
        with (
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "run_command", return_value=git_miss),
            mock.patch.object(push_cli, "run_step") as run_step,
            mock.patch.object(push_cli, "run_frontend_security_check"),
        ):
            push_cli.run_local_checks(
                "origin",
                "feature",
                push_cli.Runtime("docker"),
                serial=True,
            )

        frontend_test = next(
            call for call in run_step.call_args_list if call.args[0] == "Frontend tests"
        )
        self.assertEqual(
            [
                "pnpm",
                "--dir",
                "frontend",
                "run",
                "test:coverage",
                "--maxWorkers=4",
            ],
            frontend_test.args[1],
        )


class DeclaredToolchainsTest(unittest.TestCase):
    def test_reads_repository_pins(self) -> None:
        declared = push_cli.declared_toolchains()
        self.assertRegex(declared.go, r"^\d+\.\d+\.\d+$")
        self.assertRegex(declared.pnpm, r"^\d+\.\d+\.\d+$")
        self.assertGreaterEqual(declared.node_major_minimum, 20)
        self.assertRegex(declared.golangci_lint, r"^\d+\.\d+\.\d+$")

    def test_validation_node_uses_node_24_lts_and_matches_image_default(self) -> None:
        # The validation runtime must support the declared frontend engine and
        # use the selected Node 24 LTS line for both managed and direct builds.
        pinned = push_cli.validation_runtime.declared_validation_pins(push_cli.ROOT)["NODE_VERSION"]
        self.assertRegex(pinned, r"^24\.\d+\.\d+$")
        self.assertGreaterEqual(
            int(pinned.split(".")[0]),
            push_cli.declared_toolchains().node_major_minimum,
        )
        dockerfile = (push_cli.ROOT / "deploy/Dockerfile.validation").read_text()
        self.assertEqual(
            [f"ARG NODE_VERSION={pinned}"],
            [line for line in dockerfile.splitlines() if line.startswith("ARG NODE_VERSION=")],
        )

    def test_pnpm_pin_matches_validation_and_container_builds(self) -> None:
        declared = push_cli.declared_toolchains().pnpm
        package = json.loads(
            (push_cli.ROOT / "frontend/package.json").read_text(encoding="utf-8")
        )
        self.assertEqual(f"pnpm@{declared}", package["packageManager"])
        dockerfile = (push_cli.ROOT / "deploy/Dockerfile.validation").read_text(encoding="utf-8")
        self.assertEqual(
            [f"ARG PNPM_VERSION={declared}"],
            [line for line in dockerfile.splitlines() if line.startswith("ARG PNPM_VERSION=")],
        )
        for relative in ("Dockerfile", "deploy/Dockerfile"):
            content = (push_cli.ROOT / relative).read_text(encoding="utf-8")
            self.assertIn(f"corepack prepare pnpm@{declared} --activate", content)

    def test_container_frontend_installs_local_archives_before_dependencies(self) -> None:
        for relative in ("Dockerfile", "deploy/Dockerfile"):
            with self.subTest(dockerfile=relative):
                content = (push_cli.ROOT / relative).read_text(encoding="utf-8")
                stage = content.split(" AS frontend-builder", 1)[1].split("\nFROM ", 1)[0]
                copy = stage.index("COPY frontend/third-party/ ./third-party/")
                install = stage.index("pnpm install --frozen-lockfile")
                self.assertLess(copy, install)

    def test_frontend_production_build_keeps_dev_checker_and_forced_typecheck(self) -> None:
        package = json.loads(
            (push_cli.ROOT / "frontend/package.json").read_text(encoding="utf-8")
        )
        self.assertIn("vite-plugin-checker", package["devDependencies"])
        self.assertNotIn("vite-plugin-checker", package["dependencies"])
        commands = [part.strip() for part in package["scripts"]["build"].split("&&")]
        self.assertIn("vue-tsc -b --force", commands)
        self.assertIn("vite build", commands)
        self.assertLess(
            commands.index("vue-tsc -b --force"),
            commands.index("vite build"),
        )
        config = (push_cli.ROOT / "frontend/vite.config.ts").read_text(encoding="utf-8")
        config_without_comments = re.sub(r"//[^\n]*", "", config)
        self.assertRegex(
            config_without_comments,
            r"checker\(\s*\{\s*vueTsc:\s*true,\s*enableBuild:\s*false\s*\}\s*\)",
        )


class BranchAndProofTest(unittest.TestCase):
    def test_default_branch_is_never_pushable(self) -> None:
        with self.assertRaisesRegex(push_cli.PushCliError, "default branch"):
            push_cli.require_working_branch("main", "main")

    def test_validation_marker_replaces_stale_marker(self) -> None:
        old = push_cli.ValidationProof("a" * 40, "b" * 40)
        new = push_cli.ValidationProof("c" * 40, "d" * 40)
        body = push_cli.with_validation_marker("Summary", old)
        updated = push_cli.with_validation_marker(body, new)
        self.assertEqual(1, len(push_cli.VALIDATION_MARKER_RE.findall(updated)))
        self.assertIn('"base":"' + "c" * 40 + '"', updated)
        self.assertIn('"profile":"full"', updated)
        self.assertNotIn('"base":"' + "a" * 40 + '"', updated)

    def test_focused_marker_binds_the_scope_digest(self) -> None:
        proof = push_cli.ValidationProof(
            "a" * 40, "b" * 40, profile=push_cli.FOCUSED_PROFILE,
            scope_digest="c" * 64,
        )
        marker = push_cli.validation_marker(proof)
        self.assertIn('"profile":"focused"', marker)
        self.assertIn('"scope":"' + "c" * 64 + '"', marker)
        with self.assertRaisesRegex(push_cli.PushCliError, "scope digest"):
            push_cli.validation_marker(push_cli.ValidationProof(
                "a" * 40, "b" * 40, profile=push_cli.FOCUSED_PROFILE,
            ))

    def test_finalization_marker_binds_the_published_tag(self) -> None:
        proof = push_cli.ValidationProof(
            "a" * 40,
            "b" * 40,
            profile=push_cli.FINALIZATION_PROFILE,
            tag="v1.2.3+custom.009",
        )
        marker = push_cli.validation_marker(proof)
        self.assertIn('"profile":"release-finalization"', marker)
        self.assertIn('"tag":"v1.2.3+custom.009"', marker)

    def test_classify_scope_binds_focused_proof_and_accepts_full_upgrade(self) -> None:
        base, head = "a" * 40, "b" * 40
        scope = push_cli.validation_scope.ValidationScope(
            push_cli.FOCUSED_PROFILE, base, head, "feature", ("docs/guide.md",),
            ("repository-policy",), (), (), False, ("docs",),
        )
        with mock.patch.object(
            push_cli.release_validation, "run",
            return_value=subprocess.CompletedProcess([], 0, "runtime log\n" + push_cli.json.dumps(scope.to_dict())),
        ):
            proof, selected = push_cli.classify_scope(
                push_cli.ValidationProof(base, head), "feature",
            )
        self.assertEqual(push_cli.FOCUSED_PROFILE, proof.profile)
        self.assertEqual(scope.digest(), proof.scope_digest)
        self.assertEqual(scope.to_dict(), selected)

        full = push_cli.validation_scope.ValidationScope(
            push_cli.FULL_PROFILE, base, head, "feature", ("backend/internal/service/gateway.go",),
            push_cli.validation_scope.ALL_LANES, ("./...",), (), True, ("high risk",),
        )
        with mock.patch.object(
            push_cli.release_validation, "run",
            return_value=subprocess.CompletedProcess([], 0, push_cli.json.dumps(full.to_dict())),
        ):
            proof, selected = push_cli.classify_scope(
                push_cli.ValidationProof(base, head), "feature",
            )
        self.assertEqual(push_cli.FULL_PROFILE, proof.profile)
        self.assertIsNone(proof.scope_digest)
        self.assertIsNone(selected)

    def test_latest_base_rejects_stale_branch(self) -> None:
        stale = subprocess.CompletedProcess([], 1, "")
        with (
            mock.patch.object(push_cli, "fetch_default_branch", return_value="a" * 40),
            mock.patch.object(push_cli, "pushed_sha", return_value="b" * 40),
            mock.patch.object(push_cli, "run_command", return_value=stale),
        ):
            with self.assertRaisesRegex(push_cli.PushCliError, "does not contain"):
                push_cli.require_latest_base("origin", "main")


class PullRequestQueryTest(unittest.TestCase):
    def test_hydrates_base_oid_without_pr_list_base_ref_oid(self) -> None:
        base_oid = "a" * 40
        listing = json.dumps(
            [
                {
                    "number": 22,
                    "url": "https://github.com/LuckyKuang/sub2api-plus/pull/22",
                    "isDraft": False,
                    "headRefOid": "b" * 40,
                    "body": "Summary",
                }
            ]
        )
        with mock.patch.object(
            push_cli,
            "capture",
            side_effect=[listing, base_oid],
        ) as capture:
            prs = push_cli.open_pull_requests(
                "LuckyKuang/sub2api-plus",
                "feature",
                "main",
            )

        self.assertEqual(base_oid, prs[0]["baseRefOid"])
        list_command = capture.call_args_list[0].args[0]
        self.assertIn("number,url,isDraft,headRefOid,body", list_command)
        self.assertNotIn("baseRefOid", list_command)
        self.assertEqual(
            [
                "gh",
                "api",
                "repos/LuckyKuang/sub2api-plus/pulls/22",
                "--jq",
                ".base.sha",
            ],
            capture.call_args_list[1].args[0],
        )


class PullRequestUpdateTest(unittest.TestCase):
    # A branch push can precede GitHub's PR head update. Only the same open
    # PR on the validated base may catch up. Bound stale reads and reject
    # replacement, disappearance, duplicates or base drift without writing.
    def test_waits_for_exact_pr_head_before_updating_latest_body(self) -> None:
        proof = push_cli.ValidationProof("a" * 40, "b" * 40)
        old = {"number": 22, "baseRefOid": proof.base, "headRefOid": "c" * 40,
               "body": "Original", "url": "https://github.com/LuckyKuang/sub2api-plus/pull/22"}
        fresh = {**old, "headRefOid": proof.head, "body": "Updated by reviewer"}
        with (
            mock.patch.object(push_cli, "open_pull_requests", side_effect=[[old], [fresh]]) as read,
            mock.patch.object(push_cli.time, "sleep") as pause,
            mock.patch.object(push_cli, "verify_pull_request_proof") as verify,
            mock.patch.object(push_cli, "run_step") as write,
        ):
            def check_update(name, command):
                self.assertEqual(read.call_count, 2)
                body = json.loads(Path(command[-1]).read_text())["body"]
                self.assertIn("Updated by reviewer", body)
                self.assertIn(proof.head, body)
                self.assertIn(proof.base, body)
            write.side_effect = check_update
            push_cli.create_or_update_pull_request("LuckyKuang/sub2api-plus", "feature", "main",
                                                  proof, title=None, body_file=None)
            write.assert_called_once()
            pause.assert_called_once()
            verify.assert_called_once_with("LuckyKuang/sub2api-plus", fresh["url"], proof)

    def test_stale_pr_recheck_fails_closed(self) -> None:
        proof = push_cli.ValidationProof("a" * 40, "b" * 40)
        old = {"number": 22, "baseRefOid": proof.base, "headRefOid": "c" * 40}
        fresh = {**old, "headRefOid": proof.head}
        for scenario, second in (
            ("disappeared", []), ("duplicate", [old, fresh]),
            ("replaced", [{**fresh, "number": 23}]),
            ("base moved", [{**fresh, "baseRefOid": "d" * 40}]),
            ("head stayed stale", [old]),
        ):
            with (
                self.subTest(scenario=scenario),
                mock.patch.object(push_cli, "open_pull_requests", side_effect=[[old]] + [second] * 6) as read,
                mock.patch.object(push_cli.time, "sleep"),
                mock.patch.object(push_cli, "run_step") as write,
                mock.patch.object(push_cli, "capture") as create,
            ):
                with self.assertRaises(push_cli.PushCliError):
                    push_cli.create_or_update_pull_request("LuckyKuang/sub2api-plus", "feature",
                                                          "main", proof, title=None, body_file=None)
                self.assertEqual(read.call_count, 6 if second == [old] else 2)
                write.assert_not_called()
                create.assert_not_called()

    def test_updates_validation_marker_through_rest_api(self) -> None:
        repository = "LuckyKuang/sub2api-plus"
        proof = push_cli.ValidationProof("a" * 40, "b" * 40)
        stale_proof = push_cli.ValidationProof("c" * 40, "d" * 40)
        existing_body = push_cli.with_validation_marker("Summary", stale_proof)
        pull_request = {
            "number": 22,
            "url": "https://github.com/LuckyKuang/sub2api-plus/pull/22",
            "headRefOid": proof.head,
            "baseRefOid": proof.base,
            "body": existing_body,
        }
        written = {}
        def write_marker(name, command):
            written.update(json.loads(Path(command[-1]).read_text()))
        def read_marker(command, **kwargs):
            return json.dumps({"state": "open", "head": {"sha": proof.head},
                               "base": {"sha": proof.base}, **written})
        with (
            mock.patch.object(
                push_cli,
                "open_pull_requests",
                return_value=[pull_request],
            ),
            mock.patch.object(push_cli, "run_step", side_effect=write_marker) as run_step,
            mock.patch.object(push_cli, "capture", side_effect=read_marker),
        ):
            url = push_cli.create_or_update_pull_request(
                repository,
                "feature",
                "main",
                proof,
                title=None,
                body_file=None,
            )

        self.assertEqual(pull_request["url"], url)
        run_step.assert_called_once()
        command = run_step.call_args.args[1]
        expected_body = push_cli.with_validation_marker(existing_body, proof)
        self.assertEqual(["gh", "api", "--method", "PATCH",
                          "repos/LuckyKuang/sub2api-plus/pulls/22", "--silent", "--input"], command[:-1])
        self.assertFalse(Path(command[-1]).exists(), "temporary PR payload leaked")
        self.assertEqual(expected_body, written["body"])
        updated_body = written["body"]
        self.assertEqual(1, len(push_cli.VALIDATION_MARKER_RE.findall(updated_body)))
        self.assertIn('"base":"' + proof.base + '"', updated_body)
        self.assertIn('"head":"' + proof.head + '"', updated_body)
        self.assertNotIn("pr", command)
        self.assertNotIn("edit", command)


class ValidationGenerationTest(unittest.TestCase):
    def test_compose_pin_changes_invalidate_the_image_and_dependency_generations(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.create_inputs(root)
            image = push_cli.validation_runtime.validation_image_digest(root)
            cache = push_cli.validation_runtime.validation_cache_digest(root)
            pins = root / ".tool-versions"
            pins.write_text(pins.read_text().replace("docker-compose 5.6.0", "docker-compose 5.6.1"))
            self.assertNotEqual(image, push_cli.validation_runtime.validation_image_digest(root))
            self.assertNotEqual(cache, push_cli.validation_runtime.validation_cache_digest(root))

    @staticmethod
    def create_inputs(root: Path) -> None:
        (root / "deploy").mkdir(parents=True)
        (root / "backend").mkdir()
        (root / "frontend").mkdir()
        (root / "frontend-react").mkdir()
        (root / "deploy" / "Dockerfile.validation").write_text(
            "FROM debian:bookworm-slim\n", encoding="utf-8"
        )
        (root / "backend" / "go.mod").write_text(
            "module example.test/sub2api\n\ngo 1.27.0\n", encoding="utf-8"
        )
        (root / "backend" / "go.sum").write_text("module-checksum\n", encoding="utf-8")
        (root / "frontend" / "package.json").write_text(
            json.dumps({"packageManager": "pnpm@10.34.10"}), encoding="utf-8"
        )
        (root / "frontend" / "pnpm-lock.yaml").write_text(
            "lockfileVersion: '9.0'\n", encoding="utf-8"
        )
        for tree in ("frontend", "frontend-react"):
            (root / tree / "package.json").write_text(
                json.dumps({"packageManager": "pnpm@10.34.10", "engines": {"node": ">=22"},
                            "devDependencies": {"@playwright/test": "1.64.1"}}), encoding="utf-8"
            )
            (root / tree / "pnpm-lock.yaml").write_text(
                "lockfileVersion: '9.0'\n", encoding="utf-8"
            )
        (root / ".tool-versions").write_text(
            "golangci-lint 2.13.1\ngoreleaser 2.17.1\ngovulncheck 1.6.0\ndocker-compose 5.6.0\n", encoding="utf-8"
        )
        (root / ".github/release-tools").mkdir(parents=True)
        (root / ".github/release-tools/requirements-release.txt").write_text("PyYAML==6.0.3\n")

    def test_image_generation_includes_resolved_node_pin(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self.create_inputs(root)
            original = push_cli.validation_runtime.validation_image_digest(root)
            major, minor, patch = push_cli.validation_runtime.NODE_VERSION.split(".")
            next_patch = f"{major}.{minor}.{int(patch) + 1}"
            with mock.patch.object(push_cli.validation_runtime, "NODE_VERSION", next_patch):
                changed = push_cli.validation_runtime.validation_image_digest(root)

        self.assertNotEqual(original, changed)

    def test_lockfile_change_rotates_cache_without_rebuilding_toolchain_image(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self.create_inputs(root)
            image_before = push_cli.validation_runtime.validation_image_digest(root)
            cache_before = push_cli.validation_runtime.validation_cache_digest(root)
            (root / "frontend" / "pnpm-lock.yaml").write_text(
                "lockfileVersion: '9.0'\npackages: {}\n", encoding="utf-8"
            )
            image_after = push_cli.validation_runtime.validation_image_digest(root)
            cache_after = push_cli.validation_runtime.validation_cache_digest(root)

        self.assertEqual(image_before, image_after)
        self.assertNotEqual(cache_before, cache_after)

    def test_historical_vue_only_inputs_keep_finalization_toolchain_working(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.create_inputs(root)
            before = push_cli.validation_runtime.validation_cache_digest(root)
            candidate_before = push_cli.validation_runtime.frontend_react_cache_digest(root)
            (root / "frontend-react/package.json").unlink()
            (root / "frontend-react/pnpm-lock.yaml").unlink()
            self.assertEqual(before, push_cli.validation_runtime.validation_cache_digest(root))
            self.assertIsNone(push_cli.validation_runtime.frontend_react_cache_digest(root))
            self.assertIsNotNone(candidate_before)
            pins = push_cli.validation_runtime.declared_validation_pins(root)
            self.assertEqual("9.15.9", pins["PNPM_VERSION"])
            self.assertEqual("1.64.1", pins["PLAYWRIGHT_VERSION"])
            home = Path(directory) / "home"
            with mock.patch.object(push_cli.validation_runtime.Path, "home", return_value=home):
                mounts = push_cli.validation_runtime.cache_mounts(
                    push_cli.Runtime("docker"), root=root, capture=mock.Mock(), generation="a" * 16,
                )
            self.assertFalse(any("frontend-react" in target for _, target in mounts))

    def test_candidate_lock_rotates_only_dependency_generation(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.create_inputs(root)
            image = push_cli.validation_runtime.validation_image_digest(root)
            before = push_cli.validation_runtime.validation_cache_digest(root)
            candidate_before = push_cli.validation_runtime.frontend_react_cache_digest(root)
            (root / "frontend-react/pnpm-lock.yaml").write_text("lockfileVersion: '9.0'\npackages: {}\n")
            self.assertEqual(image, push_cli.validation_runtime.validation_image_digest(root))
            self.assertEqual(before, push_cli.validation_runtime.validation_cache_digest(root))
            self.assertNotEqual(candidate_before, push_cli.validation_runtime.frontend_react_cache_digest(root))

    def test_host_cache_mounts_are_partitioned_by_frozen_generation(self) -> None:
        runtime = push_cli.Runtime("docker")
        with tempfile.TemporaryDirectory() as temp_dir:
            home = Path(temp_dir)
            source = home / "source"
            (source / "frontend-react").mkdir(parents=True)
            (source / "frontend-react/package.json").write_text("{}")
            with mock.patch.object(push_cli.validation_runtime.Path, "home", return_value=home):
                mounts = push_cli.validation_runtime.cache_mounts(
                    runtime,
                    root=source,
                    capture=mock.Mock(),
                    generation="aaaaaaaaaaaaaaaa",
                    frontend_react_generation="bbbbbbbbbbbbbbbb",
                )

            generation_root = home / ".cache" / "sub2api-validation" / "aaaaaaaaaaaaaaaa"
            candidate_generation_root = home / ".cache" / "sub2api-validation" / "bbbbbbbbbbbbbbbb"
            self.assertEqual(
                [
                    (str(generation_root / "go"), "/tmp/sub2api-home/go"),
                    (str(generation_root / "pnpm"), "/tmp/sub2api-home/pnpm"),
                    (str(generation_root / "frontend-node-modules"), str(source / "frontend/node_modules")),
                    (str(candidate_generation_root / "frontend-react-node-modules"), str(source / "frontend-react/node_modules")),
                ],
                mounts,
            )
            self.assertTrue((generation_root / "frontend-node-modules").is_dir())
            self.assertTrue((candidate_generation_root / "frontend-react-node-modules").is_dir())
            self.assertFalse((generation_root / "frontend-react-node-modules").exists())


class ValidationLaunchTest(unittest.TestCase):
    def test_colima_profiles_do_not_share_cache_cleanup_ownership(self) -> None:
        runtime = push_cli.validation_runtime
        selected = push_cli.Runtime("colima-docker", docker_context="colima-quality")
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(
            runtime.Path, "home", return_value=Path(directory)
        ):
            default = Path(directory) / ".cache/sub2api-validation"
            peer = Path(directory) / ".cache/sub2api-validation-colima-peer"
            cache = Path(directory) / ".cache/sub2api-validation-colima-quality"
            for root in (default, peer, cache):
                (root / ("b" * 16)).mkdir(parents=True)
            mounts = runtime.cache_mounts(selected, root=Path("/repo"), capture=mock.Mock(), generation="a" * 16)
            self.assertEqual(str(cache / ("a" * 16) / "go"), mounts[0][0])
            runtime.cleanup_validation_runtime(
                selected, image="sub2api-validation:" + "a" * 16, cache_generation="a" * 16,
                capture=mock.Mock(return_value=""), run_step=mock.Mock(),
            )
            self.assertFalse((cache / ("b" * 16)).exists())
            self.assertTrue((cache / ("a" * 16)).is_dir())
            runtime.purge_validation_resources(selected, root=Path("/repo"),
                                               capture=mock.Mock(return_value=""), run_step=mock.Mock())
            self.assertFalse(cache.exists())
            self.assertTrue((default / ("b" * 16)).is_dir())
            self.assertTrue((peer / ("b" * 16)).is_dir())

    def test_docker_network_selection_is_explicit_and_rejects_conflicts(self) -> None:
        for name in ("colima-docker", "docker", "wsl2-docker"):
            with mock.patch.dict(os.environ, {}, clear=True):
                self.assertEqual([], push_cli.validation_runtime.validation_network_args(push_cli.Runtime(name)))
            with mock.patch.dict(os.environ, {"SUB2API_VALIDATION_DOCKER_NETWORK": "sub2api-test"}, clear=True):
                self.assertEqual(["--network", "sub2api-test"],
                    push_cli.validation_runtime.validation_network_args(push_cli.Runtime(name)))
        for values in ({"SUB2API_VALIDATION_DOCKER_NETWORK": "--host"},
                       {"SUB2API_VALIDATION_DOCKER_NETWORK": "host"},
                       {"SUB2API_VALIDATION_DOCKER_NETWORK": "none"},
                       {"SUB2API_VALIDATION_DOCKER_NETWORK": "bridge"},
                       {"SUB2API_VALIDATION_DOCKER_NETWORK": "sub2api-test", "SUB2API_VALIDATION_WSL_NETWORK": "host"}):
            with mock.patch.dict(os.environ, values, clear=True), self.assertRaises(push_cli.validation_runtime.ValidationRuntimeError):
                push_cli.validation_runtime.validation_network_args(push_cli.Runtime("wsl2-docker"))

    def test_colima_build_and_cache_cleanup_pin_the_context_builder(self) -> None:
        runtime = push_cli.Runtime("colima-docker", docker_context="colima")
        with mock.patch.dict(os.environ, {"DOCKER_CONTEXT": "desktop-linux", "BUILDX_BUILDER": "foreign", "BUILDKIT_HOST": "tcp://foreign:1234"}):
            command = push_cli.validation_runtime.image_build_command(runtime, SCRIPT.resolve().parents[3], "fixture")
            self.assertEqual(["docker", "--context", "colima", "build"], command[:4])
            self.assertEqual("colima", command[command.index("--builder") + 1])
            record = json.dumps({"ID": "a" * 25, "Description": "RUN marker >/etc/sub2api-validation"})
            capture = mock.Mock(return_value=record)
            run = mock.Mock()
            push_cli.validation_runtime.prune_validation_build_cache(runtime, capture=capture, run_step=run)
            capture.assert_called_once_with(["docker", "--context", "colima", "buildx", "du", "--builder", "colima", "--format=json"])
            deletion = run.call_args.args[1]
            self.assertEqual(["docker", "--context", "colima", "buildx", "prune", "--builder", "colima"], deletion[:7])
            self.assertNotIn("foreign", " ".join(command + deletion))

    def test_unsupported_runtime_and_unscoped_colima_are_rejected(self) -> None:
        for runtime in (push_cli.Runtime("apple-containers"), push_cli.Runtime("colima-docker")):
            with self.subTest(runtime=runtime.name), self.assertRaises(push_cli.validation_runtime.ValidationRuntimeError):
                push_cli.validation_runtime.engine_command(runtime)

    def test_external_integration_configuration_is_forwarded_without_secret_values(self) -> None:
        with mock.patch.dict(push_cli.validation_runtime.os.environ,
                             {"SUB2API_TEST_POSTGRES_DSN": "postgres://private-value",
                              "SUB2API_TEST_REDIS_ADDR": "isolated-redis:6379",
                              "SUB2API_TEST_REDIS_PASSWORD": "private-password",
                              "SUB2API_TEST_REDIS_USERNAME": "validation",
                              "SUB2API_TEST_REDIS_DB": "15",
                              "PROMPT_AUDIT_TEST_POSTGRES_DSN": "postgres://private-audit-value",
                              "PROMPT_AUDIT_TEST_REDIS_ADDR": "isolated-redis:6379",
                              "PROMPT_AUDIT_TEST_REDIS_DB": "14"}, clear=True):
            command = push_cli.validation_runtime.validation_run_command(
                push_cli.Runtime("docker"), ["python3", "check.py"],
                root=Path("/unused"), image="sub2api-validation:1111111111111111",
                user=None, caches=[], cache_generation="aaaaaaaaaaaaaaaa",
            )
        for name in push_cli.validation_runtime.INTEGRATION_ENV_NAMES:
            index = command.index(name)
            self.assertEqual("--env", command[index - 1])
        self.assertNotIn("postgres://private-value", command)
        self.assertNotIn("private-password", command)
        self.assertNotIn("postgres://private-audit-value", command)

    def test_wsl_host_network_is_explicit_and_never_changes_other_runtimes(self) -> None:
        with mock.patch.dict(push_cli.validation_runtime.os.environ, {}, clear=True):
            self.assertEqual([], push_cli.validation_runtime.validation_network_args(
                push_cli.Runtime("wsl2-docker")
            ))
        with mock.patch.dict(push_cli.validation_runtime.os.environ,
                             {"SUB2API_VALIDATION_WSL_NETWORK": "host"}, clear=True):
            self.assertEqual(["--network", "host"],
                             push_cli.validation_runtime.validation_network_args(
                                 push_cli.Runtime("wsl2-docker")
                             ))
            for name in ("docker", "colima-docker"):
                with self.assertRaises(push_cli.validation_runtime.ValidationRuntimeError):
                    push_cli.validation_runtime.validation_network_args(push_cli.Runtime(name))
        with mock.patch.dict(push_cli.validation_runtime.os.environ,
                             {"SUB2API_VALIDATION_WSL_NETWORK": "bridge"}, clear=True):
            with self.assertRaises(push_cli.validation_runtime.ValidationRuntimeError):
                push_cli.validation_runtime.validation_network_args(push_cli.Runtime("wsl2-docker"))

    def test_linked_worktree_mounts_shared_metadata_at_its_relative_wsl_path(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            parent = Path(temp_dir)
            common = parent / ".git"
            git_dir = common / "worktrees" / "candidate"
            git_dir.mkdir(parents=True)
            worktree = parent / "tmp" / "candidate"
            worktree.mkdir(parents=True)
            (worktree / ".git").write_text(
                "gitdir: ../../.git/worktrees/candidate\n", encoding="utf-8"
            )
            (git_dir / "commondir").write_text("../..\n", encoding="utf-8")
            runtime = push_cli.Runtime(
                "wsl2-docker", ("wsl", "-d", "Debian", "--exec"),
                "/home/fixture/project/tmp/candidate",
            )
            with self.assertRaisesRegex(
                push_cli.validation_runtime.ValidationRuntimeError, "independent clone"
            ):
                push_cli.validation_runtime.worktree_git_mount(runtime, worktree)
            native_mount = push_cli.validation_runtime.worktree_git_mount(
                push_cli.Runtime("docker"), worktree
            )
            self.assertEqual(["--volume", f"{common}:{common}"], native_mount)
            (worktree / ".git").unlink()
            (worktree / ".git").mkdir()
            self.assertEqual(
                [], push_cli.validation_runtime.worktree_git_mount(runtime, worktree)
            )

    def test_macos_launch_uses_explicit_colima_context(self) -> None:
        runtime = push_cli.Runtime("colima-docker", docker_context="colima")
        with (
            mock.patch.dict(os.environ, {"GOMEMLIMIT": "off", "NODE_OPTIONS": "--max-old-space-size=256"}),
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "SCRIPT", Path("/repo/skills/push-cli/scripts/push_cli.py")),
            mock.patch.object(
                push_cli.validation_runtime,
                "runtime_user",
                return_value="501:20",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "cache_mounts",
                return_value=[("/cache/go", "/tmp/sub2api-home/go")],
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_image_ref",
                return_value="sub2api-validation:1111111111111111",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_cache_digest",
                return_value="aaaaaaaaaaaaaaaa",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "in_validation_container",
                return_value=False,
            ),
            mock.patch.object(push_cli.validation_runtime, "cleanup_validation_runtime") as cleanup,
            mock.patch.object(push_cli, "run_step") as run_step,
        ):
            push_cli.launch_in_validation(runtime, "origin", serial=True)

        name, command = run_step.call_args.args
        self.assertEqual("In-container validation", name)
        self.assertEqual(["docker", "--context", "colima", "run"], command[:4])
        self.assertIn("run", command)
        self.assertIn("--memory", command)
        self.assertIn("8G", command)
        self.assertIn("GOMEMLIMIT=6GiB", command)
        self.assertNotIn("GOMEMLIMIT=off", command)
        self.assertNotIn("GOMEMLIMIT", command)
        # CI production builds exceed the host-dependent 2-GiB default. Keep
        # the documented 4-GiB Node budget inside the 8-GiB container.
        self.assertIn("NODE_OPTIONS=--max-old-space-size=4096", command)
        self.assertNotIn("NODE_OPTIONS=--max-old-space-size=256", command)
        self.assertNotIn("NODE_OPTIONS", command)
        self.assertIn(
            "/repo:/repo",
            command,
        )
        self.assertNotIn("container", command)
        self.assertNotIn("go", command)
        self.assertNotIn("pnpm", command)
        self.assertIn("--in-validation", command)
        self.assertIn("--serial", command)
        cleanup.assert_called_once()

    def test_windows_launch_uses_wsl_docker_run(self) -> None:
        wsl = "C:/Windows/System32/wsl.exe"
        runtime = push_cli.Runtime(
            "wsl2-docker",
            (wsl, "-d", "Ubuntu-24.04", "--exec"),
            "/home/fixture/repo",
        )
        with (
            mock.patch.dict(os.environ, {"GOMEMLIMIT": "off", "NODE_OPTIONS": "--max-old-space-size=256"}),
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "SCRIPT", Path("/repo/skills/push-cli/scripts/push_cli.py")),
            mock.patch.object(push_cli, "capture", side_effect=["true", "native"]),
            mock.patch.object(push_cli.validation_fixtures, "wsl_integration_fixtures") as fixtures,
            mock.patch.object(
                push_cli.validation_runtime,
                "runtime_user",
                return_value="1000:1000",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "cache_mounts",
                return_value=[("/tmp/cache/go", "/tmp/sub2api-home/go")],
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_image_ref",
                return_value="sub2api-validation:1111111111111111",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_cache_digest",
                return_value="aaaaaaaaaaaaaaaa",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "in_validation_container",
                return_value=False,
            ),
            mock.patch.object(push_cli.validation_runtime, "cleanup_validation_runtime") as cleanup,
            mock.patch.object(push_cli, "run_step") as run_step,
        ):
            push_cli.launch_in_validation(runtime, "origin")

        command = run_step.call_args.args[1]
        self.assertEqual(
            [wsl, "-d", "Ubuntu-24.04", "--exec", "docker", "run", "--rm", "--cpus", "4", "--memory", "8G"],
            command[:11],
        )
        self.assertIn("/home/fixture/repo:/home/fixture/repo", command)
        self.assertIn("SUB2API_VALIDATION_SOURCE_AUTOCRLF=true", command)
        fixtures.assert_called_once_with(runtime, root=Path("/repo"), needed=True)
        self.assertIn("GOMEMLIMIT=6GiB", command)
        self.assertNotIn("GOMEMLIMIT=off", command)
        self.assertNotIn("GOMEMLIMIT", command)
        self.assertIn("NODE_OPTIONS=--max-old-space-size=4096", command)
        self.assertNotIn("NODE_OPTIONS=--max-old-space-size=256", command)
        self.assertNotIn("NODE_OPTIONS", command)
        self.assertNotIn("go", command)
        cleanup.assert_called_once()

    def test_linux_launch_uses_docker_run(self) -> None:
        runtime = push_cli.Runtime("docker")
        with (
            mock.patch.dict(os.environ, {"GOMEMLIMIT": "off", "NODE_OPTIONS": "--max-old-space-size=256"}),
            mock.patch.object(push_cli, "ROOT", Path("/repo")),
            mock.patch.object(push_cli, "SCRIPT", Path("/repo/skills/push-cli/scripts/push_cli.py")),
            mock.patch.object(
                push_cli.validation_runtime,
                "runtime_user",
                return_value="1000:1000",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "cache_mounts",
                return_value=[("/cache/go", "/tmp/sub2api-home/go")],
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_image_ref",
                return_value="sub2api-validation:1111111111111111",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_cache_digest",
                return_value="aaaaaaaaaaaaaaaa",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "in_validation_container",
                return_value=False,
            ),
            mock.patch.object(push_cli.validation_runtime, "cleanup_validation_runtime") as cleanup,
            mock.patch.object(push_cli, "run_step") as run_step,
        ):
            push_cli.launch_in_validation(runtime, "origin")

        command = run_step.call_args.args[1]
        self.assertEqual(["docker", "run", "--rm", "--cpus", "4", "--memory", "8G"], command[:7])
        self.assertIn("GOMEMLIMIT=6GiB", command)
        self.assertNotIn("GOMEMLIMIT=off", command)
        self.assertNotIn("GOMEMLIMIT", command)
        self.assertIn("NODE_OPTIONS=--max-old-space-size=4096", command)
        self.assertNotIn("NODE_OPTIONS=--max-old-space-size=256", command)
        self.assertNotIn("NODE_OPTIONS", command)
        self.assertNotIn("go", command)
        self.assertNotIn("pnpm", command)
        cleanup.assert_called_once()

    def test_cleanup_failure_does_not_hide_validation_failure(self) -> None:
        runtime = push_cli.Runtime("colima-docker", docker_context="colima")
        with (
            mock.patch.object(
                push_cli.validation_runtime,
                "runtime_user",
                return_value="501:20",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "cache_mounts",
                return_value=[],
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_image_ref",
                return_value="sub2api-validation:1111111111111111",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "validation_cache_digest",
                return_value="aaaaaaaaaaaaaaaa",
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "in_validation_container",
                return_value=False,
            ),
            mock.patch.object(
                push_cli.validation_runtime,
                "cleanup_validation_runtime",
                side_effect=RuntimeError("cleanup failed"),
            ) as cleanup,
        ):
            with self.assertRaisesRegex(RuntimeError, "validation failed"):
                push_cli.validation_runtime.launch_in_validation(
                    runtime,
                    ["true"],
                    root=Path("/repo"),
                    capture=mock.Mock(),
                    run_step=mock.Mock(side_effect=RuntimeError("validation failed")),
                )

        cleanup.assert_called_once_with(
            runtime,
            image="sub2api-validation:1111111111111111",
            cache_generation="aaaaaaaaaaaaaaaa",
            frontend_react_generation=None,
            capture=mock.ANY,
            run_step=mock.ANY,
        )


class ValidationCleanupTest(unittest.TestCase):
    def test_full_wsl_clean_removes_home_cache_as_well_as_legacy_tmp_cache(self) -> None:
        # Manual full clean promises every validation cache generation. The
        # persistent home generation and historical temporary root are owned.
        with tempfile.TemporaryDirectory() as directory:
            fixture = Path(directory)
            legacy = fixture / "home/.cache/sub2api-validation/aaaaaaaaaaaaaaaa"
            legacy.mkdir(parents=True)
            (legacy / "dependency").write_text("cached")

            def captured(command):
                if command[-2:] == ["printenv", "HOME"]:
                    return str(fixture / "home")
                if "image" in command:
                    return "REPOSITORY TAG\n"
                return ""

            def execute(name, command):
                if "rm" in command and str(fixture) in command[-1]:
                    push_cli.validation_runtime.remove_validation_cache(Path(command[-1]))

            push_cli.validation_runtime.purge_validation_resources(
                push_cli.Runtime("wsl2-docker", ("fake-wsl",)),
                root=fixture, capture=captured, run_step=execute,
            )
            self.assertFalse(legacy.exists(), "legacy dependency data survived full clean")

    def test_manual_clean_releases_project_container_before_its_image(self) -> None:
        # Docker rejects removing an image referenced by the project container.
        # Model that real boundary, including its externally visible outcome.
        containers = {"abc123"}
        images = {"sub2api-validation:aaaaaaaaaaaaaaaa"}

        def captured(command):
            if "image" in command:
                return "REPOSITORY TAG\nsub2api-validation aaaaaaaaaaaaaaaa\n"
            if "container" in command:
                return "abc123" if containers else ""
            return ""

        def execute(name, command):
            if command[:3] == ["docker", "container", "rm"]:
                containers.discard(command[-1])
            elif command[:3] == ["docker", "image", "rm"]:
                if containers:
                    raise push_cli.PushCliError("image is referenced by project container")
                images.discard(command[-1])

        with tempfile.TemporaryDirectory() as directory, mock.patch.object(
            push_cli.validation_runtime, "home_directory", return_value=Path(directory)
        ):
            push_cli.validation_runtime.purge_validation_resources(
                push_cli.Runtime("docker"), root=Path(directory),
                capture=captured, run_step=execute,
            )
        self.assertEqual(set(), containers)
        self.assertEqual(set(), images)

    def test_manual_clean_handles_auto_removed_containers(self) -> None:
        runtime = push_cli.Runtime("colima-docker", docker_context="colima")
        # The fixture sweep runs first and finds nothing; then the validation
        # container listing, its auto-removed check, the image list and the
        # build-cache query follow in that order.
        capture = mock.Mock(side_effect=["", "", "abc123", "", "NAME TAG\n", ""])
        run = mock.Mock()
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(
            push_cli.validation_runtime.Path, "home", return_value=Path(directory)
        ):
            push_cli.validation_runtime.purge_validation_resources(runtime, root=push_cli.ROOT, capture=capture, run_step=run)
        self.assertEqual([mock.call("Stop validation container", ["docker", "--context", "colima", "container", "stop", "abc123"])], run.call_args_list)

    def test_cleanup_removes_read_only_go_modules_without_touching_other_trees(self) -> None:
        runtime = push_cli.Runtime("colima-docker", docker_context="colima")
        with tempfile.TemporaryDirectory() as temp_dir:
            home = Path(temp_dir)
            cache = home / ".cache" / "sub2api-validation"
            current = cache / "aaaaaaaaaaaaaaaa" / "go/pkg/mod/example@v1"
            stale = cache / "bbbbbbbbbbbbbbbb" / "go/pkg/mod/example@v0"
            unrelated = home / "unrelated"
            for directory in (current, stale, unrelated):
                directory.mkdir(parents=True)
                (directory / "module.go").write_text("package fixture\n")
                (directory / "module.go").chmod(0o444)
                directory.chmod(0o555)
            (stale.parent / "external").symlink_to(unrelated, target_is_directory=True)
            try:
                with mock.patch.object(push_cli.validation_runtime.Path, "home", return_value=home):
                    push_cli.validation_runtime.cleanup_validation_runtime(
                        runtime,
                        image="sub2api-validation:1111111111111111",
                        cache_generation="aaaaaaaaaaaaaaaa",
                        capture=lambda command: "NAME TAG DIGEST\n" if "image" in command else "",
                        run_step=lambda name, command: self.fail("no image deletion expected"),
                    )
                self.assertFalse((cache / "bbbbbbbbbbbbbbbb").exists())
                for directory in (current, unrelated):
                    self.assertEqual(0o555, directory.stat().st_mode & 0o777)
                    self.assertEqual("package fixture\n", (directory / "module.go").read_text())
            finally:
                # TemporaryDirectory cleanup must also work as a non-root user.
                for directory in (current, stale, unrelated):
                    if directory.exists():
                        directory.chmod(0o755)

    def test_colima_cleanup_retains_current_generation_and_deletes_stale_resources(self) -> None:
        runtime = push_cli.Runtime("colima-docker", docker_context="colima")
        commands: list[tuple[str, list[str]]] = []
        with tempfile.TemporaryDirectory() as temp_dir:
            home = Path(temp_dir)
            cache = home / ".cache" / "sub2api-validation"
            current_cache = cache / "aaaaaaaaaaaaaaaa"
            stale_cache = cache / "bbbbbbbbbbbbbbbb"
            legacy_cache = cache / "go"
            current_cache.mkdir(parents=True)
            stale_cache.mkdir()
            legacy_cache.mkdir()
            with mock.patch.object(push_cli.validation_runtime.Path, "home", return_value=home):
                push_cli.validation_runtime.cleanup_validation_runtime(
                    runtime,
                    image="sub2api-validation:1111111111111111",
                    cache_generation="aaaaaaaaaaaaaaaa",
                    capture=lambda command: (
                        "NAME TAG DIGEST\n"
                        "sub2api-validation 1111111111111111 current\n"
                        "sub2api-validation 2222222222222222 stale\n"
                        "postgres 18-alpine unrelated\n"
                    ) if "image" in command else "",
                    run_step=lambda name, command: commands.append((name, list(command))),
                )

            self.assertTrue(current_cache.exists())
            self.assertFalse(stale_cache.exists())
            self.assertFalse(legacy_cache.exists())

        self.assertEqual(
            [
                (
                    "Remove stale validation image",
                    ["docker", "--context", "colima", "image", "rm", "sub2api-validation:2222222222222222"],
                )
            ],
            commands,
        )

    def test_linux_cleanup_retains_current_generation_when_no_stale_resources_exist(self) -> None:
        runtime = push_cli.Runtime("docker")
        commands: list[tuple[str, list[str]]] = []
        with tempfile.TemporaryDirectory() as temp_dir:
            home = Path(temp_dir)
            with mock.patch.object(push_cli.validation_runtime.Path, "home", return_value=home):
                push_cli.validation_runtime.cleanup_validation_runtime(
                    runtime,
                    image="sub2api-validation:1111111111111111",
                    cache_generation="aaaaaaaaaaaaaaaa",
                    capture=lambda command: (
                        "REPOSITORY TAG IMAGE ID\nsub2api-validation 1111111111111111 current\n"
                        if command[:2] == ["docker", "image"]
                        else ""
                    ),
                    run_step=lambda name, command: commands.append((name, list(command))),
                )

        self.assertEqual([], commands)

    def test_wsl_cleanup_deletes_only_stale_project_generations(self) -> None:
        prefix = ("wsl.exe", "-d", "Ubuntu-24.04", "--exec")
        runtime = push_cli.Runtime("wsl2-docker", prefix, "/home/fixture/repo")
        commands: list[tuple[str, list[str]]] = []

        def capture(command: list[str]) -> str:
            if command == [*prefix, "printenv", "HOME"]:
                return "/home/fixture"
            if command == [*prefix, "docker", "image", "list", "--format", "table {{.Repository}}\t{{.Tag}}"]:
                return (
                    "REPOSITORY TAG IMAGE ID\n"
                    "sub2api-validation 1111111111111111 current\n"
                    "sub2api-validation 2222222222222222 stale\n"
                )
            if command[: len(prefix) + 1] == [*prefix, "find"]:
                self.assertIn(
                    ("Initialize validation cache root", [*prefix, "mkdir", "-p", "/home/fixture/.cache/sub2api-validation"]),
                    commands,
                )
                self.assertNotIn("-printf", command)
                self.assertTrue(all("\n" not in arg for arg in command))
                return (
                    "/home/fixture/.cache/sub2api-validation/aaaaaaaaaaaaaaaa\n"
                    "/home/fixture/.cache/sub2api-validation/bbbbbbbbbbbbbbbb\n"
                    "/home/fixture/.cache/sub2api-validation/go\n"
                    "/tmp/unrelated/bbbbbbbbbbbbbbbb\n"
                    "/home/fixture/.cache/sub2api-validation/../../bbbbbbbbbbbbbbbb\n"
                )
            if command[: len(prefix) + 2] == [*prefix, "docker", "container"]:
                return ""
            if command[: len(prefix) + 2] == [*prefix, "docker", "network"]:
                # Fixture sweep: no labelled fixtures exist in this generation.
                self.assertEqual("label=sub2api-validation-fixture", command[-1])
                return ""
            if command == [*prefix, "docker", "buildx", "du", "--format=json"]:
                return ""
            self.fail(f"unexpected command: {command}")

        push_cli.validation_runtime.cleanup_validation_runtime(
            runtime,
            image="sub2api-validation:1111111111111111",
            cache_generation="aaaaaaaaaaaaaaaa",
            capture=capture,
            run_step=lambda name, command: commands.append((name, list(command))),
        )

        self.assertEqual(
            [
                (
                    "Remove stale validation image",
                    [*prefix, "docker", "image", "rm", "sub2api-validation:2222222222222222"],
                ),
                (
                    "Initialize validation cache root",
                    [*prefix, "mkdir", "-p", "/home/fixture/.cache/sub2api-validation"],
                ),
                (
                    "Remove stale validation cache",
                    [*prefix, "rm", "-rf", "/home/fixture/.cache/sub2api-validation/bbbbbbbbbbbbbbbb"],
                ),
                (
                    "Remove stale validation cache",
                    [*prefix, "rm", "-rf", "/home/fixture/.cache/sub2api-validation/go"],
                ),
                ("Remove legacy temporary validation cache", [*prefix, "rm", "-rf", "/tmp/sub2api-validation-cache"]),
            ],
            commands,
        )

    def test_docker_cleanup_removes_only_stopped_validation_containers(self) -> None:
        runtime = push_cli.Runtime("docker")
        commands: list[tuple[str, list[str]]] = []
        stopped = {"exited": "cexited123", "created": "ccreated456"}

        def capture(command: list[str]) -> str:
            if command[:2] == ["docker", "image"]:
                return "REPOSITORY TAG IMAGE ID\n"
            for token in command:
                if token.startswith("status="):
                    return stopped.get(token.split("=", 1)[1], "")
            return ""

        with tempfile.TemporaryDirectory() as temp_dir:
            with mock.patch.object(
                push_cli.validation_runtime.Path, "home", return_value=Path(temp_dir)
            ):
                push_cli.validation_runtime.cleanup_validation_runtime(
                    runtime,
                    image="sub2api-validation:aaaaaaaaaaaaaaaa",
                    cache_generation="aaaaaaaaaaaaaaaa",
                    capture=capture,
                    run_step=lambda name, command: commands.append((name, list(command))),
                )

        self.assertEqual(
            [
                (
                    "Remove orphan validation container",
                    ["docker", "container", "rm", "cexited123"],
                ),
                (
                    "Remove orphan validation container",
                    ["docker", "container", "rm", "ccreated456"],
                ),
            ],
            commands,
        )


    def test_cleanup_defers_all_deletion_while_validation_is_running(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            stale = home / ".cache/sub2api-validation/bbbbbbbbbbbbbbbb"
            stale.mkdir(parents=True)
            (stale / "dependency").write_text("in use")

            def capture(command):
                self.assertIn("status=running", command)
                self.assertIn("label=sub2api-validation", command)
                return "active123\n"

            with mock.patch.object(push_cli.validation_runtime, "home_directory", return_value=home):
                push_cli.validation_runtime.cleanup_validation_runtime(
                    push_cli.Runtime("docker"), image="sub2api-validation:aaaaaaaaaaaaaaaa",
                    cache_generation="aaaaaaaaaaaaaaaa", capture=capture,
                    run_step=lambda *args: self.fail("active validation resources must survive"),
                )
            self.assertEqual("in use", (stale / "dependency").read_text())


class MainFlowTest(unittest.TestCase):
    def test_finalization_container_failure_stops_before_release_verification(self) -> None:
        proof = push_cli.ValidationProof(
            "a" * 40, "b" * 40, push_cli.FINALIZATION_PROFILE, "v1.2.3+custom.009"
        )
        with (
            mock.patch.object(push_cli.release_validation, "run", return_value=subprocess.CompletedProcess([], 1, "container unavailable")) as check,
            mock.patch.object(push_cli, "run_step") as step,
        ):
            with self.assertRaisesRegex(push_cli.PushCliError, "container validation failed"):
                push_cli.run_release_finalization_checks(proof, "release/finalize-1.2.3-custom.009", "origin")
        check.assert_called_once()
        step.assert_not_called()

    @staticmethod
    def args(
        action: str,
        *,
        in_validation: bool = False,
        profile: str = push_cli.FULL_PROFILE,
        tag: str | None = None,
        serial: bool = False,
        want_yes: bool = False,
    ) -> argparse.Namespace:
        return argparse.Namespace(
            action=action,
            in_validation=in_validation,
            remote="origin",
            repo_root=Path("/repo"),
            base_ref=None,
            title=None,
            body_file=None,
            profile=profile,
            tag=tag,
            serial=serial,
            yes=want_yes,
            wsl_checkout=None,
        )

    def test_check_rejects_dirty_worktree_before_runtime_start(self) -> None:
        order: list[str] = []

        def record(name: str):
            def _inner(*_args: object, **_kwargs: object) -> object:
                order.append(name)
                if name == "github_gate":
                    return "LuckyKuang/sub2api-plus"
                if name == "current_branch":
                    return "feature/new-features-and-fixes"
                if name == "repository_default_branch":
                    return "main"
                if name == "probe_runtime":
                    return push_cli.Runtime("colima-docker", docker_context="colima")
                if name == "require_clean_worktree":
                    raise push_cli.PushCliError("worktree is not clean")
                return None

            return _inner

        args = self.args("check")
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate", side_effect=record("github_gate")),
            mock.patch.object(push_cli, "current_branch", side_effect=record("current_branch")),
            mock.patch.object(
                push_cli,
                "repository_default_branch",
                side_effect=record("repository_default_branch"),
            ),
            mock.patch.object(push_cli, "probe_runtime", side_effect=record("probe_runtime")),
            mock.patch.object(
                push_cli,
                "ensure_validation_image",
                side_effect=record("ensure_validation_image"),
            ),
            mock.patch.object(
                push_cli,
                "require_clean_worktree",
                side_effect=record("require_clean_worktree"),
            ),
            mock.patch.object(push_cli, "launch_in_validation") as launch,
            mock.patch.object(push_cli, "run_local_checks") as local_checks,
        ):
            self.assertEqual(1, push_cli.main())

        self.assertEqual(
            [
                "github_gate",
                "repository_default_branch",
                "current_branch",
                "require_clean_worktree",
            ],
            order,
        )
        launch.assert_not_called()
        local_checks.assert_not_called()

    def test_ensure_skips_worktree_and_local_checks(self) -> None:
        args = self.args("ensure")
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate", return_value="LuckyKuang/sub2api-plus"),
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(push_cli, "current_branch", return_value="feature"),
            mock.patch.object(
                push_cli,
                "probe_runtime",
                return_value=push_cli.Runtime("colima-docker", docker_context="colima"),
            ) as probe,
            mock.patch.object(push_cli, "ensure_validation_image") as ensure_image,
            mock.patch.object(push_cli.validation_runtime, "cleanup_validation_runtime"),
            mock.patch.object(push_cli, "require_clean_worktree") as clean,
            mock.patch.object(push_cli, "launch_in_validation") as launch,
            mock.patch.object(push_cli, "run_local_checks") as local_checks,
            mock.patch.object(push_cli, "check_toolchains") as check,
        ):
            self.assertEqual(0, push_cli.main())

        probe.assert_called_once_with(None)
        ensure_image.assert_called_once()
        check.assert_not_called()
        clean.assert_not_called()
        launch.assert_not_called()
        local_checks.assert_not_called()

    def test_clean_requires_explicit_yes(self) -> None:
        args = self.args("clean")
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate") as gate,
            mock.patch.object(
                push_cli.validation_runtime, "purge_validation_resources"
            ) as purge,
        ):
            self.assertEqual(1, push_cli.main())

        gate.assert_not_called()
        purge.assert_not_called()

    def test_clean_purges_local_validation_resources(self) -> None:
        args = self.args("clean", want_yes=True)
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate") as gate,
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(
                push_cli, "probe_runtime", return_value=push_cli.Runtime("docker")
            ),
            mock.patch.object(
                push_cli.validation_runtime, "purge_validation_resources"
            ) as purge,
        ):
            self.assertEqual(0, push_cli.main())

        gate.assert_called_once_with("origin")
        purge.assert_called_once()

    def test_clean_auth_failure_must_precede_any_deletion(self) -> None:
        # SKILL.md: every action requires the authenticated repository gate.
        with (
            mock.patch.object(push_cli, "parse_args", return_value=self.args("clean", want_yes=True)),
            mock.patch.object(push_cli, "github_gate", side_effect=push_cli.PushCliError("not authenticated")),
            mock.patch.object(push_cli, "probe_runtime", return_value=push_cli.Runtime("docker")),
            mock.patch.object(push_cli.validation_runtime, "purge_validation_resources") as purge,
        ):
            self.assertEqual(1, push_cli.main())
        purge.assert_not_called()

    def test_host_check_launches_container_instead_of_host_matrix(self) -> None:
        runtime = push_cli.Runtime("docker")
        args = self.args("check")
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate", return_value="LuckyKuang/sub2api-plus"),
            mock.patch.object(push_cli, "current_branch", return_value="feature"),
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(push_cli, "probe_runtime", return_value=runtime),
            mock.patch.object(push_cli, "ensure_validation_image"),
            mock.patch.object(push_cli, "require_clean_worktree"),
            mock.patch.object(push_cli, "launch_in_validation") as launch,
            mock.patch.object(push_cli.validation_runtime, "cleanup_validation_runtime"),
            mock.patch.object(push_cli, "ensure_clean_after_checks"),
            mock.patch.object(push_cli, "run_local_checks") as local_checks,
            mock.patch.object(push_cli, "check_toolchains") as check,
            mock.patch.object(push_cli, "capture", return_value="a" * 40),
        ):
            self.assertEqual(0, push_cli.main())

        launch.assert_called_once_with(
            runtime,
            "origin",
            base_ref="a" * 40,
            serial=True,
            exact_head="a" * 40,
            exact_base="a" * 40,
            source_mode="linux",
            profile="full",
            scope=None,
        )
        local_checks.assert_not_called()
        check.assert_not_called()

    def test_in_validation_flag_is_rejected_on_darwin_host(self) -> None:
        args = self.args("check", in_validation=True)
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(
                push_cli.validation_runtime,
                "host_os_forbids_in_validation",
                return_value=True,
            ),
            mock.patch.object(push_cli, "run_local_checks") as local_checks,
        ):
            self.assertEqual(1, push_cli.main())
        local_checks.assert_not_called()

    def test_fast_push_never_probes_runtime_or_waits_for_actions(self) -> None:
        args = self.args("push")
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate", return_value="LuckyKuang/sub2api-plus"),
            mock.patch.object(push_cli, "current_branch", return_value="feature"),
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(push_cli, "require_working_branch"),
            mock.patch.object(push_cli, "require_no_git_operation"),
            mock.patch.object(push_cli, "require_clean_worktree"),
            mock.patch.object(push_cli, "push_branch") as push,
            mock.patch.object(push_cli, "probe_runtime") as probe,
            mock.patch.object(push_cli, "watch_actions") as watch,
        ):
            self.assertEqual(0, push_cli.main())

        push.assert_called_once_with("origin", "feature")
        probe.assert_not_called()
        watch.assert_not_called()

    def test_main_push_stops_before_runtime_or_git_mutation(self) -> None:
        args = self.args("push")
        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate", return_value="LuckyKuang/sub2api-plus"),
            mock.patch.object(push_cli, "current_branch", return_value="main"),
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(push_cli, "push_branch") as push,
            mock.patch.object(push_cli, "probe_runtime") as probe,
        ):
            self.assertEqual(1, push_cli.main())

        push.assert_not_called()
        probe.assert_not_called()

    def test_submit_pr_runs_validation_before_push_and_pr_creation(self) -> None:
        # An automatic upgrade to full has the same serial boundary as explicit full.
        args = self.args("submit-pr", profile=push_cli.AUTO_PROFILE)
        runtime = push_cli.Runtime("colima-docker", docker_context="colima")
        proof = push_cli.ValidationProof("a" * 40, "b" * 40)
        order: list[str] = []

        def record(name: str):
            def _inner(*_args: object, **_kwargs: object) -> None:
                order.append(name)
            return _inner

        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate", return_value="LuckyKuang/sub2api-plus"),
            mock.patch.object(push_cli, "current_branch", return_value="feature"),
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(push_cli, "require_working_branch"),
            mock.patch.object(push_cli, "require_no_git_operation"),
            mock.patch.object(push_cli, "require_clean_worktree"),
            mock.patch.object(push_cli, "probe_runtime", return_value=runtime),
            mock.patch.object(push_cli, "ensure_validation_image"),
            mock.patch.object(push_cli, "require_latest_base", return_value=proof),
            mock.patch.object(push_cli, "classify_scope", return_value=(proof, None)),
            mock.patch.object(push_cli, "launch_in_validation", side_effect=record("validate")) as launch,
            mock.patch.object(push_cli, "ensure_clean_after_checks"),
            mock.patch.object(push_cli, "require_unchanged_proof", side_effect=record("recheck")),
            mock.patch.object(push_cli, "push_branch", side_effect=record("push")),
            mock.patch.object(push_cli, "publish_validation_status", side_effect=record("status")),
            mock.patch.object(push_cli, "create_or_update_pull_request", side_effect=record("pr")),
            mock.patch.object(push_cli.validation_runtime, "cleanup_validation_runtime"),
        ):
            self.assertEqual(0, push_cli.main())

        self.assertEqual("full", launch.call_args.kwargs["profile"])
        self.assertTrue(launch.call_args.kwargs["serial"])
        # A required success status can immediately trigger GitHub auto-merge.
        # The exact PR marker must already exist when that boundary opens.
        self.assertEqual(["validate", "recheck", "push", "pr", "status"], order)

    def test_pr_write_or_readback_failure_cannot_publish_success(self) -> None:
        # Full main-flow boundary: even after a valid exact push, an unverified
        # marker must leave the required success status unavailable.
        for failure in ("marker write failed", "proof changed on readback"):
            proof = push_cli.ValidationProof("a" * 40, "b" * 40)
            with (
                self.subTest(failure=failure),
                mock.patch.object(push_cli, "parse_args", return_value=self.args("submit-pr")),
                mock.patch.object(push_cli, "github_gate", return_value="LuckyKuang/sub2api-plus"),
                mock.patch.object(push_cli, "current_branch", return_value="fix/test"),
                mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
                mock.patch.object(push_cli, "require_working_branch"),
                mock.patch.object(push_cli, "require_no_git_operation"),
                mock.patch.object(push_cli, "require_clean_worktree"),
                mock.patch.object(push_cli, "probe_runtime", return_value=push_cli.Runtime("docker")),
                mock.patch.object(push_cli, "ensure_validation_image"),
                mock.patch.object(push_cli, "require_latest_base", return_value=proof),
                mock.patch.object(push_cli, "launch_in_validation"),
                mock.patch.object(push_cli, "ensure_clean_after_checks"),
                mock.patch.object(push_cli, "require_unchanged_proof"),
                mock.patch.object(push_cli, "push_branch") as pushed,
                mock.patch.object(push_cli, "publish_validation_status") as success,
                mock.patch.object(push_cli, "create_or_update_pull_request", side_effect=push_cli.PushCliError(failure)),
                mock.patch.object(push_cli.validation_runtime, "cleanup_validation_runtime"),
            ):
                self.assertEqual(1, push_cli.main())
            pushed.assert_called_once_with("origin", "fix/test")
            success.assert_not_called()

    def test_finalization_submit_pr_runs_focused_checks_without_runtime(self) -> None:
        tag = "v1.2.3+custom.009"
        args = self.args(
            "submit-pr",
            profile=push_cli.FINALIZATION_PROFILE,
            tag=tag,
        )
        proof = push_cli.ValidationProof(
            "a" * 40,
            "b" * 40,
            profile=push_cli.FINALIZATION_PROFILE,
            tag=tag,
        )
        order: list[str] = []

        def record(name: str):
            def _inner(*_args: object, **_kwargs: object) -> None:
                order.append(name)

            return _inner

        with (
            mock.patch.object(push_cli, "parse_args", return_value=args),
            mock.patch.object(push_cli, "github_gate", return_value="LuckyKuang/sub2api-plus"),
            mock.patch.object(push_cli, "current_branch", return_value="release/finalize-1.2.3-custom.009"),
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(push_cli, "require_working_branch"),
            mock.patch.object(push_cli, "require_no_git_operation"),
            mock.patch.object(push_cli, "require_clean_worktree"),
            mock.patch.object(push_cli, "require_latest_base", return_value=proof),
            mock.patch.object(
                push_cli,
                "run_release_finalization_checks",
                side_effect=record("validate"),
            ),
            mock.patch.object(push_cli, "ensure_clean_after_checks"),
            mock.patch.object(push_cli, "require_unchanged_proof", side_effect=record("recheck")),
            mock.patch.object(push_cli, "push_branch", side_effect=record("push")),
            mock.patch.object(push_cli, "publish_validation_status", side_effect=record("status")),
            mock.patch.object(push_cli, "create_or_update_pull_request", side_effect=record("pr")),
            mock.patch.object(push_cli, "probe_runtime") as probe,
            mock.patch.object(push_cli, "ensure_validation_image") as image,
            mock.patch.object(push_cli, "launch_in_validation") as launch,
        ):
            self.assertEqual(0, push_cli.main())

        self.assertEqual(["validate", "recheck", "push", "pr", "status"], order)
        probe.assert_not_called()
        image.assert_not_called()
        launch.assert_not_called()


class WatchActionsTest(unittest.TestCase):
    def test_watch_uses_pull_request_runs_when_a_pr_exists(self) -> None:
        run = {
            "databaseId": 99,
            "headSha": "abc",
            "headBranch": "feature",
            "workflowName": "CI",
            "url": "https://example.invalid/run",
        }
        with (
            mock.patch.object(push_cli, "pushed_sha", return_value="abc"),
            mock.patch.object(push_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(push_cli, "actions_watch_event", return_value="pull_request") as event,
            mock.patch.object(push_cli, "find_actions_runs", return_value=[run]) as find,
            mock.patch.object(
                push_cli,
                "run_command",
                return_value=subprocess.CompletedProcess(["gh"], 0, ""),
            ) as run_command,
        ):
            push_cli.watch_actions("LuckyKuang/sub2api-plus", "feature")

        event.assert_called_once_with("LuckyKuang/sub2api-plus", "feature", "main")
        find.assert_called_once_with(
            "LuckyKuang/sub2api-plus",
            "feature",
            "abc",
            "pull_request",
        )
        run_command.assert_called_once()

    def test_watch_event_is_push_when_no_pull_request_exists(self) -> None:
        with mock.patch.object(push_cli, "capture", return_value="[]"):
            self.assertEqual(
                "push",
                push_cli.actions_watch_event(
                    "LuckyKuang/sub2api-plus",
                    "feature",
                    "main",
                ),
            )

    def test_watch_event_is_pull_request_when_an_open_pr_exists(self) -> None:
        with mock.patch.object(push_cli, "capture", return_value='[{"number": 12}]'):
            self.assertEqual(
                "pull_request",
                push_cli.actions_watch_event(
                    "LuckyKuang/sub2api-plus",
                    "feature",
                    "main",
                ),
            )


if __name__ == "__main__":
    unittest.main()
