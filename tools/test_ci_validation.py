#!/usr/bin/env python3
"""Requirements: docs/CI_VALIDATION.md coverage, container boundary and profiles."""

from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import yaml

import ci_validation
import validation_checks
import validation_runtime


ROOT = Path(__file__).resolve().parents[1]
BASE = "a" * 40


class WindowsIntegrationEnvironmentTests(unittest.TestCase):
    def test_credentials_are_rejected_before_probing_or_launching_a_container(self) -> None:
        # Success: existing public release metadata stays allowlisted.
        # Failure/boundary: both GitHub token names, stores and arbitrary names
        # are rejected even when unset. No runtime or container side effects.
        self.assertIn('GITHUB_REPOSITORY', ci_validation.RELEASE_ENV_NAMES)
        for name in ('GH_TOKEN', 'GITHUB_TOKEN', 'GH_CONFIG_DIR', 'DOCKER_CONFIG', 'UNKNOWN'):
            with self.subTest(name=name), mock.patch.object(ci_validation, 'selected_runtime') as probe:
                with self.assertRaisesRegex(ValueError, 'unsupported release environment'):
                    ci_validation.launch(['true'], env_names=[name])
                probe.assert_not_called()

    def test_host_lane_launches_the_entrypoint_from_the_mounted_repository(self) -> None:
        # A Windows absolute __file__ is not a path in the Linux container.
        # The launcher sets cwd to the mounted repository on every platform.
        with mock.patch.object(ci_validation, "__file__", r"C:\source with spaces\tools\ci_validation.py"), \
             mock.patch.object(sys, "argv", ["ci_validation.py", "lane", "--lane", "repository-policy", "--base", BASE]), \
             mock.patch.object(ci_validation, "launch") as launch, \
             mock.patch.object(ci_validation, "run_lane") as run_lane:
            self.assertEqual(0, ci_validation.main())
        launch.assert_called_once_with(
            ["python3", "tools/ci_validation.py", "lane", "--inside", "--lane", "repository-policy", "--base", BASE, "--profile", "full"],
            integration=False,
        )
        run_lane.assert_not_called()

    def test_wsl_exports_configured_names_without_values_or_duplicate_entries(self) -> None:
        # CONTRIBUTING: --env NAME must reach Docker inside WSL, including
        # isolated external DSNs; credential values never enter command text.
        with mock.patch.dict(os.environ, {
            "WSLENV": "EXISTING/p:HTTPS_PROXY/u",
            "HTTPS_PROXY": "http://private-proxy.invalid",
            "SUB2API_TEST_POSTGRES_DSN": "postgres://private-fixture",
            "SUB2API_TEST_REDIS_DB": "1",
        }, clear=True):
            validation_runtime.configure_wsl_environment()
            self.assertEqual("EXISTING/p:HTTPS_PROXY/u:SUB2API_TEST_POSTGRES_DSN:SUB2API_TEST_REDIS_DB", os.environ["WSLENV"])
            self.assertNotIn("private", os.environ["WSLENV"])
            validation_runtime.configure_wsl_environment()
            self.assertEqual(1, os.environ["WSLENV"].split(":").count("SUB2API_TEST_REDIS_DB"))

    def test_unconfigured_variables_do_not_create_an_export(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            validation_runtime.configure_wsl_environment()
            self.assertNotIn("WSLENV", os.environ)


class FullCoverageTests(unittest.TestCase):
    def commands(self, lane: str) -> list[tuple[str, ...]]:
        return [tuple(step.command) for step in validation_checks.ci_steps(
            ROOT, lane, python="python3", base=BASE,
        )]

    def test_remote_cache_paths_match_both_local_generations_without_cross_restore(self) -> None:
        # Each package's modules must restore into the exact generation mounted
        # locally. Historical Vue-only trees must never cache the whole cache root.
        action = yaml.safe_load((ROOT / ".github/actions/prepare-validation/action.yml").read_text())
        caches = [step for step in action["runs"]["steps"]
                  if step.get("uses", "").startswith("actions/cache@")
                  and step.get("id") != "image-cache"]
        self.assertEqual(2, len(caches))
        vue, candidate = caches
        self.assertIn("cache_generation }}", vue["with"]["path"])
        self.assertNotIn("frontend_react_cache_generation", vue["with"]["path"])
        self.assertIn("frontend_react_cache_generation }}", candidate["with"]["path"])
        self.assertEqual("steps.cache-policy.outputs.dependency_cache == 'true' && steps.identity.outputs.frontend_react_cache_generation != ''",
                         candidate["if"])
        for cache, marker in ((vue, "-vue-"), (candidate, "-react-")):
            self.assertIn("frontend_react_cache_generation }}", cache["with"]["key"])
            self.assertIn(marker + "${{ github.sha }}", cache["with"]["key"])
            self.assertTrue(cache["with"]["restore-keys"].rstrip().endswith(marker))

    def test_macos_deployment_sources_and_skills_follow_colima(self) -> None:
        # User requirement: all future macOS validation and deployment uses Colima.
        for retired in ("deploy/apple-container.sh", "deploy/APPLE_CONTAINER.md",
                        "deploy/tests/apple-container-test.sh", "skills/deploy-cli/references/apple-containers.md"):
            self.assertFalse((ROOT / retired).exists(), retired)
        for name in ("README.md", "README_CN.md", "README_JA.md", "docs/README.md"):
            self.assertIn("deploy/COLIMA.md", (ROOT / name).read_text())
        for name in ("deploy/COLIMA.md", "skills/deploy-cli/references/colima.md"):
            self.assertTrue((ROOT / name).is_file())
        self.assertNotIn("APPLE_CONTAINER_", (ROOT / "deploy/.env.example").read_text())
        self.assertIn("Colima Docker", (ROOT / "AGENTS.md").read_text())
        self.assertIn("Colima Docker", (ROOT / "skills/deploy-cli/SKILL.md").read_text())

    def test_full_frontend_coverage_includes_test_suite_and_production_build(self) -> None:
        # Requirement: replacing local full must preserve full tests and build.
        self.assertEqual(self.commands("frontend")[:6], [
            ("pnpm", "--dir", "frontend", "install", "--frozen-lockfile", "--config.confirmModulesPurge=false"),
            ("pnpm", "--dir", "frontend", "run", "lint:check"),
            ("pnpm", "--dir", "frontend", "run", "typecheck"),
            ("pnpm", "--dir", "frontend", "run", "test:coverage", "--maxWorkers=2"),
            ("python3", "tools/check_seven_provider_frontend.py"),
            ("pnpm", "--dir", "frontend", "run", "build"),
        ])
        self.assertFalse(any("test-frontend-critical" in command for command in self.commands("frontend")))

    def test_react_candidate_coverage_is_independent_and_preserves_vue(self) -> None:
        commands = self.commands("frontend")
        self.assertEqual(commands[:6], [
            ("pnpm", "--dir", "frontend", "install", "--frozen-lockfile", "--config.confirmModulesPurge=false"),
            ("pnpm", "--dir", "frontend", "run", "lint:check"),
            ("pnpm", "--dir", "frontend", "run", "typecheck"),
            ("pnpm", "--dir", "frontend", "run", "test:coverage", "--maxWorkers=2"),
            ("python3", "tools/check_seven_provider_frontend.py"),
            ("pnpm", "--dir", "frontend", "run", "build"),
        ])
        self.assertEqual(commands[6:], [
            ("pnpm", "--dir", "frontend-react", "install", "--frozen-lockfile", "--config.confirmModulesPurge=false"),
            ("pnpm", "--dir", "frontend-react", "run", "lint:check"),
            ("pnpm", "--dir", "frontend-react", "run", "typecheck"),
            ("pnpm", "--dir", "frontend-react", "run", "test:coverage", "--maxWorkers=2"),
            ("node", "frontend-react/scripts/runUnitParity.mjs"),
            ("pnpm", "--dir", "frontend-react", "run", "check:i18n"),
            ("pnpm", "--dir", "frontend-react", "run", "build"),
            ("pnpm", "--dir", "frontend-react", "run", "test:e2e"),
            ("pnpm", "--dir", "frontend-react", "run", "test:layout"),
        ])
        policy = self.commands("repository-policy")
        self.assertIn(("python3", "-m", "unittest", "discover", "-s", "tools/frontend-migrate/tests",
                       "-t", "tools/frontend-migrate", "-v"), policy)
        self.assertTrue(any(command[0] == "python3" and command[1] == "-c"
                            and "require_frontend_contract" in command[2] for command in policy))

    def test_candidate_contract_rejects_missing_lock_scripts_and_mismatched_tools(self) -> None:
        # Success requires every candidate gate; each missing input and mismatched
        # shared tool must fail without launching pnpm or reading another tree.
        package = {"packageManager": "pnpm@9.15.9", "scripts": {
            name: "fixture" for name in validation_checks.REACT_FRONTEND_SCRIPTS
        }, "devDependencies": {"@playwright/test": "1.64.1", "vitest": "^4.1.12", "@vitest/coverage-v8": "^4.1.12"}}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for tree in validation_checks.FRONTEND_TREES:
                (root / tree).mkdir()
                (root / tree / "pnpm-lock.yaml").write_text("lockfileVersion: '9.0'\n")
                (root / tree / "package.json").write_text(json.dumps(package))
            self.assertEqual([], validation_checks.frontend_contract_errors(root))
            for script in validation_checks.REACT_FRONTEND_SCRIPTS:
                changed = json.loads(json.dumps(package))
                del changed["scripts"][script]
                (root / "frontend-react/package.json").write_text(json.dumps(changed))
                with self.subTest(missing_script=script):
                    self.assertTrue(any(script in error for error in
                                        validation_checks.frontend_contract_errors(root)))
            (root / "frontend-react/package.json").write_text(json.dumps(package))
            (root / "frontend-react/pnpm-lock.yaml").unlink()
            self.assertTrue(any("frontend-react/pnpm-lock.yaml" in error for error in
                                validation_checks.frontend_contract_errors(root)))
            (root / "frontend-react/pnpm-lock.yaml").write_text("lockfileVersion: '9.0'\n")
            changed = {**package, "packageManager": "pnpm@9.15.8"}
            (root / "frontend-react/package.json").write_text(json.dumps(changed))
            self.assertTrue(any("same pinned pnpm" in error for error in
                                validation_checks.frontend_contract_errors(root)))
            changed = json.loads(json.dumps(package))
            changed["devDependencies"]["@vitest/coverage-v8"] = "^4.1.11"
            (root / "frontend-react/package.json").write_text(json.dumps(changed))
            self.assertTrue(any("pins must match" in error for error in
                                validation_checks.frontend_contract_errors(root)))

    def test_local_full_commands_all_have_ci_ownership(self) -> None:
        expected = {tuple(step.command) for step in validation_checks.full_steps(
            ROOT, python="python3", migration_base=BASE,
        )}
        actual = [command for lane in validation_checks.CI_STEP_NAMES
                  for command in self.commands(lane)]
        self.assertEqual(expected, set(actual))
        self.assertEqual(len(actual), len(set(actual)), "duplicate full-profile CI ownership")

    def test_compose_parser_runs_in_the_shared_local_and_ci_container_gate(self) -> None:
        command = ("sh", "deploy/tests/docker-compose-config-test.sh")
        self.assertIn(command, self.commands("deployment-config"))
        self.assertIn(command, [tuple(step.command) for step in validation_checks.full_steps(
            ROOT, python="python3", migration_base=BASE,
        )])

    def test_pinned_compose_parses_without_a_daemon_and_rejects_invalid_configuration(self) -> None:
        # The configuration gate must not require a host/VM socket or accept
        # invalid Compose just because no deployment is started.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".env").write_text("")
            compose = root / "compose.yml"
            environment = dict(os.environ, DOCKER_HOST="unix:///absent/docker.sock",
                               DOCKER_CONTEXT="absent-context")
            for content, succeeds in (("services:\n  web:\n    image: example.invalid/app:test\n", True),
                                      ("services:\n  web:\n    unsupported_field: true\n", False)):
                compose.write_text(content)
                result = subprocess.run([
                    "docker-compose", "--env-file", str(root / ".env"), "-f", str(compose), "config", "--quiet",
                ], env=environment, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                self.assertEqual(succeeds, result.returncode == 0, result.stdout.decode())

    def test_full_backend_preserves_tidy_unit_integration_and_lint(self) -> None:
        self.assertEqual(self.commands("test-unit"),
                         [("go", "mod", "tidy", "-diff"), ("go", "test", "-tags=unit", "./..."),
                          ("python3", "tools/check_seven_provider_coverage.py", "--profile", "unit")])
        self.assertEqual(self.commands("test-integration"),
                         [("go", "test", "-count=1", "-tags=integration", "./..."),
                          ("python3", "tools/check_seven_provider_coverage.py", "--profile", "integration")])
        self.assertEqual(self.commands("golangci-lint"), [("golangci-lint", "run", "./...")])

    def test_full_inventory_runs_policy_gates_before_costly_work(self) -> None:
        # Requirement: inexpensive policy and deployment gates must fail before
        # costly Go or frontend work without dropping any full-matrix step.
        steps = validation_checks.full_steps(ROOT, python="python3", migration_base=BASE)
        names = [step.name for step in steps]
        self.assertEqual(len(names), len(set(names)))
        first_go_step = names.index("Backend unit tests")
        policy_names = [
            step.name for step in steps
            if step.lane == "backend-lint-policy" and step.name != "Backend lint"
        ]
        for required in (
            "Release policy tests", "Release metadata sources", "Release packaging tests",
            "Migration policy", "CI validation regressions", "Linux installer syntax",
        ):
            self.assertIn(required, policy_names)
        self.assertTrue(policy_names)
        for name in policy_names:
            self.assertLess(names.index(name), first_go_step, name)
        self.assertLess(names.index("Go module tidiness"), names.index("Backend unit tests"))
        self.assertLess(names.index("Backend integration tests"), names.index("Backend lint"))
        self.assertLess(names.index("Backend lint"), names.index("Frontend frozen install"))

    def test_binary_install_resource_behavior_is_required_before_promotion(self) -> None:
        expected = ("bash", "deploy/tests/install-runtime-resources-test.sh")
        local = {tuple(step.command) for step in validation_checks.full_steps(ROOT, python="python3")}
        self.assertIn(expected, local)
        self.assertIn(expected, self.commands("deployment-config"))

    def test_admin_export_contract_regressions_are_required_before_promotion(self) -> None:
        command = ("node", "--test", "skills/sub2api-admin/tests/test_sub2api_admin.cjs")
        self.assertIn(command, self.commands("repository-policy"))
        self.assertIn(command, [tuple(step.command) for step in validation_checks.full_steps(
            ROOT, python="python3", migration_base=BASE,
        )])

    def test_integration_entrypoints_execute_fresh_service_setup_and_business_tests(self) -> None:
        # TestMain setup and external PostgreSQL/Redis state are not a reusable
        # test-result proof. Require fresh execution in both promotion gates and
        # the maintained developer entrypoint; compilation caches may be reused.
        expected = ("go", "test", "-count=1", "-tags=integration", "./...")
        local = next(step for step in validation_checks.full_steps(ROOT, python="python3")
                     if step.name == "Backend integration tests")
        self.assertEqual(tuple(local.command), expected)
        self.assertIn(expected, self.commands("test-integration"))
        makefile = (ROOT / "backend/Makefile").read_text()
        self.assertIn("test-integration:\n\tgo test -count=1 -tags=integration ./...\n", makefile)
        self.assertIn("\ngo test -count=1 -tags=integration ./...\n", (ROOT / "CONTRIBUTING.md").read_text())

    def test_seven_provider_gate_parser_is_a_required_policy_check(self) -> None:
        self.assertIn(("python3", "tools/test_seven_provider_coverage.py"),
                      self.commands("repository-policy"))
        self.assertIn(("python3", "tools/test_run_seven_provider_browser.py"),
                      self.commands("repository-policy"))
        self.assertIn(("python3", "tools/test_seven_provider_frontend.py"),
                      self.commands("repository-policy"))

    def test_ci_contains_previously_local_only_and_ci_only_policies(self) -> None:
        actual = {command for lane in validation_checks.CI_STEP_NAMES
                  for command in self.commands(lane)}
        for command in [
            ("bash", "-n", "deploy/install.sh"),
            ("sh", "deploy/tests/docker-compose-gateway-env-test.sh"),
            ("python3", "tools/test_test_build_tags.py"),
            ("python3", "tools/test_ci_validation.py"),
            ("python3", "tools/check_new_migrations.py", "--base", BASE),
        ]:
            self.assertIn(command, actual)

    def test_redis_health_regressions_are_required_deployment_checks(self) -> None:
        # Readiness/auth regressions must execute in both the local full gate
        # and CI, rather than remaining an optional operator check.
        command = ("python3", "deploy/tests/test_redis_health.py")
        self.assertIn(command, self.commands("deployment-config"))
        self.assertIn(command, [tuple(step.command) for step in validation_checks.full_steps(
            ROOT, python="python3", migration_base=BASE,
        )])


class ContainerAndProfileTests(unittest.TestCase):
    def test_focused_lane_requires_exact_scope_and_rejects_unselected_lane(self) -> None:
        scope = {
            "schema": 2, "profile": "focused", "base": BASE, "head": "b" * 40,
            "branch": "feature", "paths": ["docs/guide.md"],
            "lanes": ["repository-policy"], "go_packages": [],
            "frontend_files": [], "frontend_full": False,
            "frontend_react_files": [], "frontend_react_full": False,
            "reasons": ["docs"], "tag": None, "scope_digest": "",
        }
        import validation_scope
        scope["scope_digest"] = validation_scope.ValidationScope(
            "focused", BASE, "b" * 40, "feature", ("docs/guide.md",),
            ("repository-policy",), (), (), False, ("docs",),
        ).digest()
        with mock.patch.object(validation_runtime, "require_in_validation"), \
             mock.patch.object(ci_validation, "capture", return_value="b" * 40), \
             mock.patch.object(ci_validation, "execute") as execute:
            with self.assertRaisesRegex(ValueError, "outside the focused"):
                ci_validation.run_lane("frontend", base=BASE, profile="focused", scope=scope)
        execute.assert_not_called()
        with mock.patch.object(validation_runtime, "require_in_validation"), \
             mock.patch.object(ci_validation, "capture", return_value="c" * 40), \
             mock.patch.object(ci_validation, "execute") as execute:
            with self.assertRaisesRegex(ValueError, "checkout HEAD"):
                ci_validation.run_lane("repository-policy", base=BASE, profile="focused", scope=scope)
        execute.assert_not_called()

    def test_focused_ci_summary_records_the_scope_digest(self) -> None:
        import validation_scope
        scope = validation_scope.ValidationScope(
            "focused", BASE, "b" * 40, "feature", ("docs/guide.md",),
            ("repository-policy",), (), (), False, ("docs",),
        ).to_dict()
        expected_go = "go" + validation_runtime.declared_validation_pins(ROOT)["GO_VERSION"]
        with (
            mock.patch.dict(os.environ, {"VALIDATION_SCOPE": json.dumps(scope)}),
            mock.patch.object(sys, "argv", [
                "ci_validation.py", "lane", "--inside", "--lane", "repository-policy",
                "--base", BASE, "--profile", "focused",
            ]),
            mock.patch.object(validation_runtime, "require_in_validation"),
            mock.patch.object(ci_validation, "capture", side_effect=[expected_go, "b" * 40]),
            mock.patch.object(ci_validation.validation_output, "report_scope") as report,
            mock.patch.object(ci_validation, "run_lane") as run_lane,
        ):
            self.assertEqual(0, ci_validation.main())
        report.assert_called_once_with(
            ROOT, base=BASE, profile="focused", scope_digest=scope["scope_digest"],
        )
        run_lane.assert_called_once_with(
            "repository-policy", base=BASE, tag=None, profile="focused", scope=scope,
        )

    def test_focused_frontend_uses_related_tests_and_full_mode_uses_full_suite(self) -> None:
        scope = {"paths": ["frontend/src/view.ts"], "go_packages": [],
                 "frontend_files": ["src/view.ts"], "frontend_full": False,
                 "lanes": ["frontend"]}
        commands = [tuple(step.command) for step in validation_checks.ci_steps(
            ROOT, "frontend", python="python3", base=BASE, profile="focused", scope=scope,
        )]
        self.assertIn((
            "pnpm", "--dir", "frontend", "exec", "vitest", "related", "--run",
            "--passWithNoTests", "--maxWorkers=2", "src/view.ts",
        ), commands)
        scope["frontend_full"] = True
        commands = [tuple(step.command) for step in validation_checks.ci_steps(
            ROOT, "frontend", python="python3", base=BASE, profile="focused", scope=scope,
        )]
        self.assertIn(("pnpm", "--dir", "frontend", "run", "test:coverage", "--maxWorkers=2"), commands)

    def test_focused_candidate_runs_only_candidate_frontend_gates(self) -> None:
        scope = {"paths": ["frontend-react/src/view.tsx"], "go_packages": [],
                 "frontend_files": [], "frontend_full": False,
                 "frontend_react_files": ["src/view.tsx"], "frontend_react_full": False,
                 "lanes": ["frontend", "frontend-security", "repository-policy"]}
        commands = [tuple(step.command) for step in validation_checks.ci_steps(
            ROOT, "frontend", python="python3", base=BASE, profile="focused", scope=scope,
        )]
        self.assertIn((
            "pnpm", "--dir", "frontend-react", "exec", "vitest", "related", "--run",
            "--passWithNoTests", "--maxWorkers=2", "src/view.tsx",
        ), commands)
        self.assertFalse(any("--dir" in command and "frontend" in command for command in commands))
        scope["frontend_react_full"] = True
        commands = [tuple(step.command) for step in validation_checks.ci_steps(
            ROOT, "frontend", python="python3", base=BASE, profile="focused", scope=scope,
        )]
        self.assertIn(("pnpm", "--dir", "frontend-react", "run", "test:coverage", "--maxWorkers=2"), commands)
        for script in ("test:e2e", "test:layout"):
            self.assertIn(("pnpm", "--dir", "frontend-react", "run", script), commands)

    def test_no_host_execution_even_with_an_environment_flag(self) -> None:
        with mock.patch.dict(os.environ, {"SUB2API_IN_VALIDATION": "1"}), \
             mock.patch.object(validation_runtime, "in_validation_container", return_value=False), \
             mock.patch.object(ci_validation, "execute") as execute:
            with self.assertRaises(validation_runtime.ValidationRuntimeError):
                ci_validation.run_lane("frontend", base=BASE)
        execute.assert_not_called()

    def test_lane_failure_stops_remaining_checks(self) -> None:
        with mock.patch.object(validation_runtime, "require_in_validation"), \
             mock.patch.object(ci_validation, "execute", side_effect=RuntimeError("failed")) as execute:
            with self.assertRaisesRegex(RuntimeError, "failed"):
                ci_validation.run_lane("frontend", base=BASE)
        self.assertEqual(execute.call_count, 1)

    def test_invalid_base_stops_before_checks(self) -> None:
        with mock.patch.object(validation_runtime, "require_in_validation"), \
             mock.patch.object(ci_validation, "execute") as execute:
            with self.assertRaisesRegex(ValueError, "exact base SHA"):
                ci_validation.run_lane("frontend", base="main")
        execute.assert_not_called()

    def test_security_lane_installs_and_audits_both_frontend_trees(self) -> None:
        audit_module = mock.Mock()
        with (
            mock.patch.object(validation_runtime, "require_in_validation"),
            mock.patch.object(validation_checks, "require_frontend_contract") as contract,
            mock.patch.object(ci_validation, "execute") as execute,
            mock.patch.dict(sys.modules, {"push_cli": audit_module}),
        ):
            ci_validation.run_lane("frontend-security", base=BASE)
        contract.assert_called_once_with(ROOT)
        self.assertEqual(["frontend", "frontend-react"],
                         [call.kwargs["tree"] for call in audit_module.run_frontend_security_check.call_args_list])
        self.assertEqual(2, execute.call_count)
        self.assertIn("frontend-react", execute.call_args_list[1].args[1])

    def test_candidate_focused_security_audits_only_candidate(self) -> None:
        import validation_scope
        scope = validation_scope.ValidationScope(
            "focused", BASE, "b" * 40, "feature", ("frontend-react/src/view.tsx",),
            ("frontend-security",), (), (), False, ("candidate",),
            frontend_react_files=("src/view.tsx",),
        ).to_dict()
        audit_module = mock.Mock()
        with (
            mock.patch.object(validation_runtime, "require_in_validation"),
            mock.patch.object(ci_validation, "capture", return_value="b" * 40),
            mock.patch.object(validation_checks, "require_frontend_contract"),
            mock.patch.object(ci_validation, "execute"),
            mock.patch.dict(sys.modules, {"push_cli": audit_module}),
        ):
            ci_validation.run_lane("frontend-security", base=BASE, profile="focused", scope=scope)
        audit_module.run_frontend_security_check.assert_called_once_with(tree="frontend-react")

    def test_finalization_runs_only_its_metadata_gate(self) -> None:
        with mock.patch.object(validation_runtime, "require_in_validation"), \
             mock.patch.object(ci_validation, "execute") as execute:
            ci_validation.run_lane("finalization", base=BASE, tag="v1.2.3+custom.009")
        self.assertEqual(execute.call_count, 1)
        self.assertEqual(execute.call_args.args[1], [
            sys.executable, "tools/check_release.py", "--tag", "v1.2.3+custom.009",
            "--require-status", "published", "--mapping-only",
        ])

    def test_finalization_requires_published_tag_input(self) -> None:
        with mock.patch.object(validation_runtime, "require_in_validation"), \
             mock.patch.object(ci_validation, "execute") as execute:
            with self.assertRaisesRegex(ValueError, "published tag"):
                ci_validation.run_lane("finalization", base=BASE)
        execute.assert_not_called()

    def test_goreleaser_validation_derives_oci_tag_from_embedded_version(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            version = root / "backend/cmd/server/VERSION"
            version.parent.mkdir(parents=True)
            version.write_text("1.2.3+custom.009\n")
            with mock.patch.object(ci_validation, "ROOT", root), \
                 mock.patch.object(validation_runtime, "require_in_validation"), \
                 mock.patch.object(ci_validation.subprocess, "run") as run:
                ci_validation.run_lane("goreleaser-config", base=BASE)
        self.assertEqual(run.call_args.args[0], ["goreleaser", "check"])
        env = run.call_args.kwargs["env"]
        self.assertEqual(env["DOCKER_TAG_VERSION"], "v1.2.3-custom.009")
        self.assertNotIn("DOCKERHUB_USERNAME", env)

    def test_release_specific_migration_base_remains_supported(self) -> None:
        with mock.patch.object(validation_runtime, "require_in_validation"), \
             mock.patch.object(ci_validation, "execute") as execute:
            ci_validation.run_lane("repository-policy", base=BASE, tag="v1.2.3+custom.009")
        commands = [call.args[1] for call in execute.call_args_list]
        self.assertIn([sys.executable, "tools/check_new_migrations.py",
                       "--target-release", "v1.2.3+custom.009"], commands)

    def test_generic_launch_uses_managed_container_cleanup(self) -> None:
        selected = validation_runtime.Runtime("colima-docker", docker_context="colima")
        with mock.patch.object(ci_validation, "selected_runtime", return_value=selected), \
             mock.patch.object(validation_runtime, "ensure_validation_image", return_value="image") as ensure, \
             mock.patch.object(validation_runtime, "launch_in_validation") as launch:
            ci_validation.launch(["python3", "tools/check_release.py"])
        self.assertFalse(ensure.call_args.kwargs["allow_build"])
        self.assertEqual(launch.call_args.args, (selected, ["python3", "tools/check_release.py"]))

    def test_docker_socket_is_not_enabled_outside_isolated_linux_ci(self) -> None:
        selected = validation_runtime.Runtime("colima-docker", docker_context="colima")
        def launch(_runtime, _argv, **kwargs):
            kwargs["run_step"]("In-container validation", ["docker", "--context", "colima", "run", "image"])
        with mock.patch.object(ci_validation, "selected_runtime", return_value=selected), \
             mock.patch.object(validation_runtime, "ensure_validation_image", return_value="image"), \
             mock.patch.object(validation_runtime, "launch_in_validation", side_effect=launch), \
             mock.patch.object(ci_validation, "execute") as execute:
            with self.assertRaisesRegex(RuntimeError, "isolated GitHub Linux job"):
                ci_validation.launch(["go", "test"], integration=True)
        execute.assert_not_called()


class WorkflowCoverageTests(unittest.TestCase):
    def test_required_test_context_includes_both_architectures(self) -> None:
        workflow = (ROOT / ".github/workflows/backend-ci.yml").read_text()
        self.assertIn("runner: [ubuntu-24.04, ubuntu-24.04-arm]", workflow)
        self.assertIn("fail-fast: false", workflow)
        self.assertIn("needs: [repository-policy, test-unit, test-integration]", workflow)
        self.assertIn('test "$UNIT_RESULT" = success', workflow)
        self.assertIn('test "$INTEGRATION_RESULT" = success', workflow)

    def test_main_push_does_not_trigger_full_ci_or_security_matrix(self) -> None:
        for name in ("backend-ci.yml", "security-scan.yml"):
            workflow = (ROOT / ".github/workflows" / name).read_text()
            triggers = yaml.safe_load(workflow)[True]
            self.assertNotIn("push", triggers)
            self.assertIn("pull_request", triggers)
        security = yaml.safe_load((ROOT / ".github/workflows/security-scan.yml").read_text())
        self.assertIn("schedule", security[True])

    def test_focused_jobs_preserve_required_names_and_finalization_still_skips(self) -> None:
        # Ordinary PRs run selected lanes; unselected required jobs succeed with
        # an explicit no-op. Only verified finalization skips full-suite jobs.
        for filename, owner, lanes in [
            ("backend-ci.yml", "repository-policy",
             ("deployment-config", "test-unit", "test-integration",
              "frontend", "golangci-lint", "goreleaser-config")),
            ("security-scan.yml", "backend-security", ("frontend-security",)),
        ]:
            workflow = (ROOT / ".github/workflows" / filename).read_text()
            jobs = yaml.safe_load(workflow)["jobs"]
            self.assertIn("contents: read", workflow)
            self.assertNotIn("contents: write", workflow)
            self.assertNotIn("statuses: write", workflow)
            self.assertNotIn("checks: write", workflow)
            classifiers = [
                (job, step)
                for job, definition in jobs.items()
                for step in definition.get("steps", [])
                if step.get("uses") == "./.github/actions/classify-release-finalization"
            ]
            self.assertEqual([job for job, _ in classifiers], [owner])
            self.assertEqual(jobs[owner]["outputs"]["profile"], "${{ steps.validation-profile.outputs.profile }}")
            self.assertIn("scope", jobs[owner]["outputs"])
            for lane in lanes:
                with self.subTest(workflow=filename, lane=lane):
                    self.assertEqual(jobs[lane]["needs"], owner)
                    self.assertEqual(
                        jobs[lane]["if"],
                        f"needs.{owner}.outputs.profile == 'full' || needs.{owner}.outputs.profile == 'focused'",
                    )
                    steps = jobs[lane]["steps"]
                    checkout = next(i for i, step in enumerate(steps)
                                    if step.get("uses", "").startswith("actions/checkout@"))
                    action = next(i for i, step in enumerate(steps)
                                  if step.get("uses") == "./.github/actions/run-validation-lane")
                    self.assertLess(checkout, action)
                    self.assertIs(steps[checkout]["with"]["persist-credentials"], False)
        action = (ROOT / ".github/actions/run-validation-lane/action.yml").read_text()
        self.assertIn("outside the focused scope", action)
        self.assertIn("--profile \"$VALIDATION_PROFILE\"", action)
        for step in yaml.safe_load(action)["runs"]["steps"]:
            if "run" in step:
                self.assertEqual(step["shell"], "bash")

    def test_selected_lane_jobs_prepare_directly_only_when_selected(self) -> None:
        # Success: each of the seven lane jobs checks out the verified source,
        # prepares the exact literal cache lane directly, and then invokes the
        # selected-lane action without an intervening step.
        # Failure: missing or duplicate preparation, a different lane or owner,
        # an unconditional condition, or an ignored preparation failure can
        # restore another path or proceed against stale source.
        # Boundary: full runs prepare, focused runs prepare only an included
        # lane, and an excluded no-op lane never prepares dependencies.
        # Side effects: preparation is a direct job step before validation, and
        # run-validation-lane itself performs no nested preparation.
        cases = [
            ('backend-ci.yml', 'repository-policy', 'deployment-config',
             '${{ github.event.pull_request.head.sha }}'),
            ('backend-ci.yml', 'repository-policy', 'test-unit',
             '${{ github.event.pull_request.head.sha }}'),
            ('backend-ci.yml', 'repository-policy', 'test-integration',
             '${{ github.event.pull_request.head.sha }}'),
            ('backend-ci.yml', 'repository-policy', 'frontend',
             '${{ github.event.pull_request.head.sha }}'),
            ('backend-ci.yml', 'repository-policy', 'golangci-lint',
             '${{ github.event.pull_request.head.sha }}'),
            ('backend-ci.yml', 'repository-policy', 'goreleaser-config',
             '${{ github.event.pull_request.head.sha }}'),
            ('security-scan.yml', 'backend-security', 'frontend-security',
             '${{ github.event.pull_request.head.sha || github.sha }}'),
        ]
        self.assertEqual(7, len(cases))
        for filename, owner, lane, checkout_ref in cases:
            with self.subTest(workflow=filename, lane=lane):
                jobs = yaml.safe_load(
                    (ROOT / '.github/workflows' / filename).read_text()
                )['jobs']
                steps = jobs[lane]['steps']
                checkouts = [
                    index for index, step in enumerate(steps)
                    if step.get('uses', '').startswith('actions/checkout@')
                ]
                prepared = [
                    index for index, step in enumerate(steps)
                    if step.get('uses') == './.github/actions/prepare-validation'
                ]
                runners = [
                    index for index, step in enumerate(steps)
                    if step.get('uses') == './.github/actions/run-validation-lane'
                ]
                self.assertEqual(1, len(checkouts))
                self.assertEqual(1, len(prepared))
                self.assertEqual(1, len(runners))
                checkout = checkouts[0]
                preparation = prepared[0]
                runner = runners[0]
                self.assertEqual(steps[checkout]['with']['ref'], checkout_ref)
                self.assertEqual(preparation, checkout + 1)
                self.assertEqual(runner, preparation + 1)
                prepare_step = steps[preparation]
                self.assertEqual(prepare_step['with'], {'lane': lane})
                self.assertEqual(
                    prepare_step['if'],
                    f"needs.{owner}.outputs.profile == 'full' || "
                    f"contains(fromJSON(needs.{owner}.outputs.scope).lanes, '{lane}')",
                )
                self.assertFalse(prepare_step.get('continue-on-error', False))
                self.assertEqual(steps[runner]['with']['lane'], lane)

        action = yaml.safe_load(
            (ROOT / '.github/actions/run-validation-lane/action.yml').read_text()
        )
        self.assertFalse(any(
            'prepare-validation' in step.get('uses', '')
            for step in action['runs']['steps']
        ))

    def test_required_test_gate_rejects_failures_and_unverified_skips(self) -> None:
        # Execute the actual Actions guard, using expected outcomes derived from
        # the full/finalization contracts rather than from its implementation.
        jobs = yaml.safe_load((ROOT / ".github/workflows/backend-ci.yml").read_text())["jobs"]
        script = jobs["test"]["steps"][0]["run"]
        cases = [
            ("full", "success", "success", "success", True),
            ("focused", "success", "success", "success", True),
            ("release-finalization", "success", "skipped", "skipped", True),
            ("", "success", "skipped", "skipped", False),
            ("unknown", "success", "success", "success", False),
        ]
        for result in ("failure", "cancelled", "skipped", ""):
            cases.extend([
                ("full", "success", result, "success", False),
                ("full", "success", "success", result, False),
                ("focused", "success", result, "success", False),
                ("focused", "success", "success", result, False),
                ("release-finalization", result, "skipped", "skipped", False),
            ])
        for result in ("failure", "cancelled", "success", ""):
            cases.extend([
                ("release-finalization", "success", result, "skipped", False),
                ("release-finalization", "success", "skipped", result, False),
            ])
        for profile, policy, unit, integration, accepted in cases:
            with self.subTest(profile=profile, policy=policy, unit=unit, integration=integration):
                env = dict(os.environ, VALIDATION_PROFILE=profile, POLICY_RESULT=policy,
                           UNIT_RESULT=unit, INTEGRATION_RESULT=integration)
                result = subprocess.run(["bash", "-c", script], env=env, capture_output=True)
                self.assertEqual(result.returncode == 0, accepted)

    def test_classification_itself_runs_in_container(self) -> None:
        action = (ROOT / ".github/actions/classify-release-finalization/action.yml").read_text()
        self.assertIn("tools/ci_validation.py exec -- python3 tools/validation_scope.py", action)
        self.assertIn('trap \'rm -f "$result_file"\' EXIT', action)
        self.assertIn('cat "$result_file" >> "$GITHUB_OUTPUT"', action)

    def test_image_and_dependency_caches_use_exact_identities(self) -> None:
        action = (ROOT / ".github/actions/prepare-validation/action.yml").read_text()
        restore = next(
            step for step in yaml.safe_load(action)["runs"]["steps"]
            if step.get("name") == "Restore current dependency generation"
        )
        self.assertEqual(
            restore["with"]["path"],
            "~/.cache/sub2api-validation/${{ steps.identity.outputs.cache_generation }}",
        )
        self.assertIn("steps.identity.outputs.image_generation", action)
        self.assertIn("steps.identity.outputs.frontend_react_cache_generation", action)
        self.assertIn("steps.identity.outputs.cache_generation", action)
        generation = (
            "validation-deps-${{ runner.os }}-${{ runner.arch }}-${{ inputs.lane }}-"
            "${{ steps.identity.outputs.cache_generation }}-"
            "${{ steps.identity.outputs.frontend_react_cache_generation }}-"
        )
        self.assertIn(generation + "vue-${{ github.sha }}", action)
        self.assertIn(generation + "react-${{ github.sha }}", action)
        self.assertIn(f"restore-keys: |\n          {generation}vue-", action)
        self.assertIn(f"restore-keys: |\n          {generation}react-", action)
        self.assertIn("runner.arch", action.lower())
        self.assertNotIn("ghcr.io/", action)
        self.assertNotIn("docker push", action)
        self.assertIn("default: tools/ci_validation.py", action)
        self.assertIn("github.event.repository.default_branch", action)
        self.assertIn('git -C "$GITHUB_WORKSPACE" rev-parse HEAD', action)
        self.assertIn("if: steps.cache-policy.outputs.dependency_cache == 'true'", action)
        self.assertNotIn("if: inputs.dependency_cache == 'true'", action)
        self.assertIn('python3 "$VALIDATION_LAUNCHER" ensure', action)


if __name__ == "__main__":
    unittest.main()
