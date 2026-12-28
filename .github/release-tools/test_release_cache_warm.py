"""Regression tests for trusted default-branch cache warming."""

from __future__ import annotations

import contextlib
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import yaml

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
if str(ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT / "tools"))

import release_cache_warm as warm
import validation_checks

WORKFLOW_PATH = ROOT / ".github/workflows/cache-warm.yml"
PREPARE_ACTION_PATH = ROOT / ".github/actions/prepare-validation/action.yml"
DEFAULT_BRANCH_GUARD = (
    "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)"
)


class CacheWarmTests(unittest.TestCase):
    def test_architecture_selects_only_matching_release_targets(self) -> None:
        for machine in ("x86_64", "amd64"):
            self.assertEqual(warm.architecture(machine), "amd64")
        for machine in ("aarch64", "arm64"):
            self.assertEqual(warm.architecture(machine), "arm64")
        with self.assertRaisesRegex(ValueError, "unsupported"):
            warm.architecture("mips64")
        self.assertEqual(
            {(target["goos"], target["goarch"])
             for target in warm.binary_targets("x86_64")},
            {("darwin", "amd64"), ("linux", "amd64"), ("windows", "amd64")},
        )
        self.assertEqual(
            {(target["goos"], target["goarch"])
             for target in warm.binary_targets("arm64")},
            {("darwin", "arm64"), ("linux", "arm64")},
        )
        self.assertEqual(
            warm.binary_targets("x86_64", goos="darwin", goarch="amd64"),
            [{"goos": "darwin", "goarch": "amd64"}],
        )
        with self.assertRaisesRegex(ValueError, "both goos and goarch"):
            warm.binary_targets("x86_64", goos="linux")
        with self.assertRaisesRegex(ValueError, "does not match runner architecture"):
            warm.binary_targets("x86_64", goos="linux", goarch="arm64")
        with self.assertRaisesRegex(ValueError, "unsupported release cache-warm target"):
            warm.binary_targets("x86_64", goos="plan9", goarch="amd64")

    def test_frontend_warm_reuses_the_frozen_validation_install_command(self) -> None:
        with mock.patch.object(warm, "run") as run:
            warm.warm_frontend()
        run.assert_called_once_with(validation_checks.frontend_install_command('frontend-react'))

    def test_binary_warm_compiles_selected_targets_and_removes_placeholder(self) -> None:
        targets = [
            {"goos": "linux", "goarch": "amd64"},
            {"goos": "windows", "goarch": "amd64"},
        ]
        observed: list[tuple[list[str], dict[str, str], Path]] = []
        output_parents: list[Path] = []

        def record(command: list[str], *, env: dict[str, str] | None = None) -> None:
            assert env is not None
            placeholder = root / "backend/internal/web/dist/cache-warm.html"
            self.assertTrue(placeholder.is_file(), "Go build must see an embeddable file")
            self.assertEqual(placeholder.read_text(encoding="utf-8"), "cache warm only\n")
            self.assertEqual(command[:5], ["go", "-C", "backend", "build", "-tags=embed"])
            self.assertEqual(command[5], "-o")
            output = Path(command[6])
            self.assertEqual(
                output.name,
                f"{env['GOOS']}-{env['GOARCH']}-sub2api",
            )
            output_parents.append(output.parent)
            observed.append((command, env, output))

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "backend/internal/web").mkdir(parents=True)
            dist = root / "backend/internal/web/dist"
            with mock.patch.object(warm, "ROOT", root), \
                 mock.patch.object(warm, "binary_targets", return_value=targets), \
                 mock.patch.object(warm, "run", side_effect=record):
                warm.warm_binary("x86_64")
            self.assertFalse(dist.exists())
            self.assertEqual(len(observed), 2)
            for (command, env, output), target in zip(observed, targets):
                self.assertEqual(command[-1], "./cmd/server")
                self.assertNotIn("-trimpath", command)
                self.assertEqual(env["CGO_ENABLED"], "0")
                self.assertEqual(env["GOOS"], target["goos"])
                self.assertEqual(env["GOARCH"], target["goarch"])
                self.assertNotEqual(output.parent, root)
            for parent in output_parents:
                self.assertFalse(parent.exists())

    def test_binary_warm_cleans_placeholder_when_compilation_fails(self) -> None:
        targets = [{"goos": "linux", "goarch": "amd64"}]
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "backend/internal/web").mkdir(parents=True)
            dist = root / "backend/internal/web/dist"

            def fail_compile(command: list[str], *, env: dict[str, str] | None = None) -> None:
                del command, env
                self.assertTrue((dist / "cache-warm.html").is_file())
                raise RuntimeError("compile failed")

            with mock.patch.object(warm, "ROOT", root), \
                 mock.patch.object(warm, "binary_targets", return_value=targets), \
                 mock.patch.object(warm, "run", side_effect=fail_compile):
                with self.assertRaisesRegex(RuntimeError, "compile failed"):
                    warm.warm_binary("x86_64")
            self.assertFalse(dist.exists())

    def test_binary_warm_preserves_existing_nonempty_dist(self) -> None:
        targets = [{"goos": "linux", "goarch": "amd64"}]
        for fail in (False, True):
            with self.subTest(fail=fail), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                dist = root / "backend/internal/web/dist"
                dist.mkdir(parents=True)
                existing = {
                    "cache-warm.html": "verified placeholder-like asset\n",
                    "index.html": "verified frontend\n",
                }
                for name, content in existing.items():
                    (dist / name).write_text(content, encoding="utf-8")
                side_effect = RuntimeError("compile failed") if fail else None
                with mock.patch.object(warm, "ROOT", root), \
                     mock.patch.object(warm, "binary_targets", return_value=targets), \
                     mock.patch.object(warm, "run", side_effect=side_effect):
                    if fail:
                        with self.assertRaisesRegex(RuntimeError, "compile failed"):
                            warm.warm_binary("x86_64")
                    else:
                        warm.warm_binary("x86_64")
                self.assertEqual(
                    {path.name: path.read_text(encoding="utf-8")
                     for path in dist.iterdir()},
                    existing,
                )

    def test_binary_warm_leaves_an_existing_empty_dist_empty(self) -> None:
        targets = [{"goos": "linux", "goarch": "amd64"}]
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            dist = root / "backend/internal/web/dist"
            dist.mkdir(parents=True)

            def record(command: list[str], *, env: dict[str, str] | None = None) -> None:
                del command, env
                self.assertTrue((dist / "cache-warm.html").is_file())

            with mock.patch.object(warm, "ROOT", root), \
                 mock.patch.object(warm, "binary_targets", return_value=targets), \
                 mock.patch.object(warm, "run", side_effect=record):
                warm.warm_binary("x86_64")
            self.assertTrue(dist.is_dir())
            self.assertEqual(list(dist.iterdir()), [])

    def test_cli_requires_the_pinned_validation_container(self) -> None:
        with mock.patch.object(
            warm.validation_runtime,
            "require_in_validation",
            side_effect=RuntimeError("container required"),
        ) as guard, \
             mock.patch.object(sys, "argv", ["release_cache_warm.py", "frontend"]):
            with self.assertRaisesRegex(RuntimeError, "container required"):
                warm.main()
        guard.assert_called_once_with(tool="release cache warm")

    def test_cli_rejects_the_removed_package_kind(self) -> None:
        with mock.patch.object(sys, "argv", ["release_cache_warm.py", "package"]), \
             contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as raised:
                warm.main()
        self.assertEqual(raised.exception.code, 2)

    def test_cli_forwards_binary_target_arguments(self) -> None:
        with mock.patch.object(warm.validation_runtime, "require_in_validation"), \
             mock.patch.object(warm, "warm_binary") as binary, \
             mock.patch.object(
                 sys,
                 "argv",
                 ["release_cache_warm.py", "binary", "--goos", "linux", "--goarch", "amd64"],
             ):
            self.assertEqual(warm.main(), 0)
        binary.assert_called_once_with(goos="linux", goarch="amd64")


class DependencyCachePolicyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        action = yaml.safe_load(PREPARE_ACTION_PATH.read_text(encoding="utf-8"))
        steps = action["runs"]["steps"]
        cls.policy_step = next(step for step in steps if step.get("id") == "cache-policy")
        cls.restore_step = next(
            step for step in steps if step.get("id") == "dependency-cache"
        )

    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.temporary = Path(temporary.name)
        self.repo = self.temporary / "repo"
        self.repo.mkdir()
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        subprocess.run(
            ["git", "-C", str(self.repo), "config", "user.email", "cache-warm@example.invalid"],
            check=True,
        )
        subprocess.run(
            ["git", "-C", str(self.repo), "config", "user.name", "Cache Warm Tests"],
            check=True,
        )
        (self.repo / "source.txt").write_text("fixture\n", encoding="utf-8")
        subprocess.run(["git", "-C", str(self.repo), "add", "source.txt"], check=True)
        subprocess.run(
            [
                "git",
                "-C",
                str(self.repo),
                "-c",
                "commit.gpgsign=false",
                "commit",
                "--no-verify",
                "-qm",
                "cache policy fixture",
            ],
            check=True,
        )
        self.head = subprocess.check_output(
            ["git", "-C", str(self.repo), "rev-parse", "HEAD"],
            text=True,
        ).strip()

    def run_policy(
        self,
        *,
        ref: str,
        default_branch: str,
        workflow_sha: str,
        requested: str = "true",
    ) -> str:
        output = self.temporary / f"github-output-{len(list(self.temporary.glob('github-output-*')))}"
        env = dict(
            os.environ,
            GITHUB_OUTPUT=str(output),
            GITHUB_WORKSPACE=str(self.repo),
            REQUESTED_DEPENDENCY_CACHE=requested,
            CURRENT_REF=ref,
            DEFAULT_BRANCH=default_branch,
            WORKFLOW_SHA=workflow_sha,
        )
        result = subprocess.run(
            ["/bin/bash", "-euo", "pipefail", "-c", self.policy_step["run"]],
            cwd=self.repo,
            env=env,
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        lines = output.read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(lines), 1)
        key, value = lines[0].split("=", 1)
        self.assertEqual(key, "dependency_cache")
        return value

    def test_default_branch_same_commit_allows_dependency_cache(self) -> None:
        branch = "trunk-release"
        self.assertEqual(
            self.run_policy(
                ref=f"refs/heads/{branch}",
                default_branch=branch,
                workflow_sha=self.head,
            ),
            "true",
        )

    def test_default_branch_different_checkout_disables_dependency_cache(self) -> None:
        self.assertEqual(
            self.run_policy(
                ref="refs/heads/trunk-release",
                default_branch="trunk-release",
                workflow_sha="0" * 40,
            ),
            "false",
        )

    def test_non_default_refs_allow_dependency_cache(self) -> None:
        for ref in ("refs/heads/feature/cache", "refs/pull/42/merge", "refs/tags/v0.2.30+custom.001"):
            with self.subTest(ref=ref):
                self.assertEqual(
                    self.run_policy(
                        ref=ref,
                        default_branch="trunk-release",
                        workflow_sha="0" * 40,
                    ),
                    "true",
                )

    def test_requested_false_disables_dependency_cache(self) -> None:
        self.assertEqual(
            self.run_policy(
                ref="refs/heads/trunk-release",
                default_branch="trunk-release",
                workflow_sha=self.head,
                requested="false",
            ),
            "false",
        )

    def test_restore_step_uses_the_resolved_policy(self) -> None:
        self.assertEqual(
            self.restore_step["if"],
            "steps.cache-policy.outputs.dependency_cache == 'true'",
        )


class CacheWarmWorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.raw = WORKFLOW_PATH.read_text(encoding="utf-8")
        cls.workflow = yaml.safe_load(cls.raw)

    def test_workflow_is_manual_default_branch_only_and_read_only(self) -> None:
        triggers = self.workflow[True]
        self.assertEqual(set(triggers), {"workflow_dispatch"})
        self.assertNotIn("schedule", triggers)
        self.assertNotIn("push", triggers)
        self.assertNotIn("pull_request", triggers)
        self.assertEqual(
            self.workflow["permissions"],
            {"actions": "read", "contents": "read"},
        )
        self.assertEqual(set(self.workflow["jobs"]), {"prepare-image", "warm"})
        for name in ("prepare-image", "warm"):
            job = self.workflow["jobs"][name]
            self.assertEqual(job["if"], DEFAULT_BRANCH_GUARD)
            self.assertNotIn("environment", job)
            self.assertNotIn("permissions", job)
        self.assertNotIn("${{ inputs.", self.raw)
        for forbidden in (
            "actions/upload-artifact",
            "actions/download-artifact",
            "secrets.",
            "GITHUB_TOKEN",
            "GH_TOKEN",
            "github.token",
            "docker push",
            "docker login",
            "release_cli.py publish",
        ):
            self.assertNotIn(forbidden, self.raw)

    def test_checkouts_pin_the_triggered_commit_without_credentials(self) -> None:
        checkouts: list[dict] = []
        for job in self.workflow["jobs"].values():
            for step in job["steps"]:
                if step.get("uses", "").startswith("actions/checkout@"):
                    checkouts.append(step)
                    self.assertEqual(step["with"]["ref"], "${{ github.sha }}")
                    self.assertEqual(step["with"]["fetch-depth"], 1)
                    self.assertIs(step["with"]["persist-credentials"], False)
        self.assertEqual(len(checkouts), 2)

    def test_workflow_prepares_images_then_warms_only_release_dependency_lanes(self) -> None:
        prepare = self.workflow["jobs"]["prepare-image"]
        warm = self.workflow["jobs"]["warm"]
        images = prepare["strategy"]["matrix"]["include"]
        self.assertEqual(
            {(entry["arch"], entry["runner"]) for entry in images},
            {("amd64", "ubuntu-24.04"), ("arm64", "ubuntu-24.04-arm")},
        )
        image_step = next(
            step for step in prepare["steps"]
            if step.get("uses", "").endswith("/actions/prepare-validation")
        )
        self.assertEqual(
            image_step["with"],
            {
                "lane": "cache-warm-image-${{ matrix.arch }}",
                "dependency_cache": "false",
            },
        )
        self.assertEqual(warm["needs"], "prepare-image")
        entries = warm["strategy"]["matrix"]["include"]
        expected = {
            ("frontend", None, None, "frontend", "ubuntu-24.04"),
            ("binary", "linux", "amd64", "release-linux-amd64", "ubuntu-24.04"),
            ("binary", "windows", "amd64", "release-windows-amd64", "ubuntu-24.04"),
            ("binary", "darwin", "amd64", "release-darwin-amd64", "ubuntu-24.04"),
            ("binary", "linux", "arm64", "release-linux-arm64", "ubuntu-24.04-arm"),
            ("binary", "darwin", "arm64", "release-darwin-arm64", "ubuntu-24.04-arm"),
        }
        self.assertEqual(
            {
                (
                    entry["kind"],
                    entry.get("goos"),
                    entry.get("goarch"),
                    entry["lane"],
                    entry["runner"],
                )
                for entry in entries
            },
            expected,
        )
        self.assertEqual(len(entries), len(expected))
        self.assertFalse(any(entry["lane"] == "release-package" for entry in entries))

        prepare_step = next(
            step for step in warm["steps"] if step.get("id") == "prepare"
        )
        self.assertTrue(
            prepare_step["uses"].endswith("/actions/prepare-validation")
        )
        self.assertEqual(prepare_step["with"], {"lane": "${{ matrix.lane }}"})
        warm_step = next(
            step for step in warm["steps"]
            if step.get("name") == "Populate missing release dependency cache"
        )
        self.assertEqual(
            warm_step["if"],
            "steps.prepare.outputs.dependency_cache_hit != 'true'",
        )
        self.assertEqual(
            warm_step["env"],
            {
                "CACHE_KIND": "${{ matrix.kind }}",
                "TARGET_GOOS": "${{ matrix.goos }}",
                "TARGET_GOARCH": "${{ matrix.goarch }}",
            },
        )
        self.assertIn("python3 tools/ci_validation.py exec --", warm_step["run"])
        self.assertIn(".github/release-tools/release_cache_warm.py", warm_step["run"])
        self.assertIn('if [ "$CACHE_KIND" = binary ]', warm_step["run"])
        self.assertIn(
            'args+=(--goos "$TARGET_GOOS" --goarch "$TARGET_GOARCH")',
            warm_step["run"],
        )


if __name__ == "__main__":
    unittest.main()
