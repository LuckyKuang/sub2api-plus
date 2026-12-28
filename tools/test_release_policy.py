#!/usr/bin/env python3
"""Regression tests for release-policy helpers."""

from __future__ import annotations

import os
from contextlib import redirect_stderr, redirect_stdout
from dataclasses import dataclass
import io
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml
from yaml.nodes import MappingNode, Node, ScalarNode, SequenceNode

import check_release
import check_new_migrations
import check_published_release
import release_docs
import release_finalization
import release_preflight
import release_validation
import validation_runtime
import workflow_provenance
import update_release_docs


ROOT = Path(__file__).resolve().parents[1]
TAG = "v1.2.3+custom.009"
OFFICIAL_TAG = "v1.2.3"
OFFICIAL_COMMIT = "a" * 40


def valid_notes() -> str:
    return f"""Sub2API Plus {TAG}

## Highlights

One useful change.

## Compatibility and migration

No migration is required.

## Known issues

No known release blockers.

## Upstream baseline

Official release: {OFFICIAL_TAG}
Official commit: {OFFICIAL_COMMIT}
"""


class ReleaseDocumentNewlineTests(unittest.TestCase):
    def test_generated_environment_uses_lf_on_windows(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            template = root / "deploy/.env.example"
            template.parent.mkdir()
            template.write_bytes(b"# old version\nADMIN_EMAIL=\n")
            expected = "# new version\nADMIN_EMAIL=\nADMIN_PASSWORD=\n"
            original_open = Path.open

            def windows_open(path, mode="r", *args, **kwargs):
                if "w" in mode and "b" not in mode and kwargs.get("newline") is None:
                    kwargs["newline"] = "\r\n"
                return original_open(path, mode, *args, **kwargs)

            with (
                mock.patch.object(update_release_docs, "ROOT", root),
                mock.patch.object(sys, "argv", ["update_release_docs.py"]),
                mock.patch.object(release_docs, "generate_release_doc_updates", return_value=(TAG, "v1.2.3+custom.008", {template: expected})),
                mock.patch.object(Path, "open", windows_open),
            ):
                self.assertEqual(update_release_docs.main(), 0)
            self.assertEqual(template.read_bytes(), expected.encode("utf-8"))

    def test_current_crlf_template_is_reported_and_repaired(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            template = root / "deploy/.env.example"
            template.parent.mkdir()
            expected = "ADMIN_EMAIL=\nADMIN_PASSWORD=\n"
            original = expected.replace("\n", "\r\n").encode("utf-8")
            template.write_bytes(original)
            with (
                mock.patch.object(update_release_docs, "ROOT", root),
                mock.patch.object(release_docs, "generate_release_doc_updates", return_value=(TAG, "v1.2.3+custom.008", {template: expected})),
            ):
                with mock.patch.object(sys, "argv", ["update_release_docs.py", "--check"]):
                    self.assertEqual(update_release_docs.main(), 1)
                self.assertEqual(template.read_bytes(), original)
                with mock.patch.object(sys, "argv", ["update_release_docs.py"]):
                    self.assertEqual(update_release_docs.main(), 0)
                self.assertEqual(template.read_bytes(), expected.encode("utf-8"))


class ReleaseNotesTests(unittest.TestCase):
    def validate(self, notes: str) -> list[str]:
        errors: list[str] = []
        check_release.validate_notes(
            notes,
            TAG,
            OFFICIAL_TAG,
            OFFICIAL_COMMIT,
            errors,
            require_subject=True,
        )
        return errors

    def test_valid_notes_pass(self) -> None:
        self.assertEqual(self.validate(valid_notes()), [])

    def test_wrong_subject_fails(self) -> None:
        notes = valid_notes().replace(
            f"Sub2API Plus {TAG}",
            "Sub2API Plus wrong-version",
            1,
        )
        self.assertTrue(
            any("first non-empty release-notes line" in error for error in self.validate(notes))
        )

    def test_duplicate_required_heading_fails(self) -> None:
        notes = valid_notes() + "\n## Highlights\n\nDuplicated.\n"
        self.assertTrue(
            any("duplicate '## Highlights'" in error for error in self.validate(notes))
        )

    def test_upstream_identifiers_must_be_in_upstream_section(self) -> None:
        notes = valid_notes().replace(
            f"Official release: {OFFICIAL_TAG}\nOfficial commit: {OFFICIAL_COMMIT}",
            "Baseline recorded below.",
        )
        notes = notes.replace(
            "## Upstream baseline",
            f"Official release: {OFFICIAL_TAG}\n"
            f"Official commit: {OFFICIAL_COMMIT}\n\n"
            "## Upstream baseline",
            1,
        )
        errors = self.validate(notes)
        self.assertTrue(any("does not name official release" in error for error in errors))
        self.assertTrue(any("does not name official commit" in error for error in errors))


class ReleaseContainerTests(unittest.TestCase):
    command = [sys.executable, "tools/check_release.py", "--tag", TAG]

    def test_validation_container_forwards_proxy_names_without_values(self) -> None:
        runtime = validation_runtime.Runtime("docker", (), None)
        with tempfile.TemporaryDirectory() as directory, mock.patch.dict(
            os.environ,
            {
                "HTTP_PROXY": "http://proxy-user:proxy-secret@example.invalid:8080",
                "https_proxy": "http://lowercase.example.invalid:8080",
                "HTTPS_PROXY": "",
                "NO_PROXY": "",
                "http_proxy": "",
                "no_proxy": "",
            },
            clear=True,
        ), mock.patch.object(Path, "home", return_value=Path(directory)):
            # The launcher owns all cache preparation; the command builder
            # consumes these mounts without creating hidden dependency overlays.
            generation = "a" * 16
            candidate_generation = "b" * 16
            caches = validation_runtime.cache_mounts(
                runtime, root=ROOT, generation=generation,
                frontend_react_generation=candidate_generation,
                capture=mock.Mock(side_effect=AssertionError("Linux cache preparation must not run host commands")),
            )
            argv = validation_runtime.validation_run_command(
                runtime,
                self.command,
                root=ROOT,
                image="sub2api-validation:test",
                user=None,
                caches=caches,
                cache_generation=generation,
            )
        self.assertIn("HTTP_PROXY", argv)
        self.assertIn("https_proxy", argv)
        self.assertNotIn("HTTPS_PROXY", argv)
        self.assertNotIn("proxy-secret", " ".join(argv))
        self.assertIn(
            f"{directory}/.cache/sub2api-validation/",
            " ".join(argv),
        )
        cache_root = f"{directory}/.cache/sub2api-validation/{generation}"
        for source, target in ((f"{cache_root}/go", f"{validation_runtime.CONTAINER_HOME}/go"),
                               (f"{cache_root}/pnpm", f"{validation_runtime.CONTAINER_HOME}/pnpm"),
                               (f"{cache_root}/frontend-node-modules", f"{ROOT}/frontend/node_modules")):
            self.assertIn(f"{source}:{target}", argv)
        self.assertIn(
            f"{directory}/.cache/sub2api-validation/{candidate_generation}/frontend-react-node-modules:{ROOT}/frontend-react/node_modules",
            argv,
        )
        self.assertIn(f"GOCACHE={validation_runtime.CONTAINER_HOME}/go/cache", argv)
        self.assertIn(f"npm_config_store_dir={validation_runtime.CONTAINER_HOME}/pnpm/store", argv)

    def test_home_lookup_failure_returns_the_container_home_without_writing(self) -> None:
        # A fallback-path assertion must not create caches in the real image
        # home, whose package-manager files can belong to a different UID.
        with mock.patch.object(Path, "home", side_effect=RuntimeError), \
             mock.patch.object(Path, "mkdir", side_effect=AssertionError("home lookup must not write")):
            self.assertEqual(Path(validation_runtime.CONTAINER_HOME), validation_runtime.home_directory())

    def test_unavailable_runtime_never_runs_check_on_host(self) -> None:
        with (
            mock.patch.dict(os.environ, {validation_runtime.IN_VALIDATION_ENV: ""}),
            mock.patch.object(validation_runtime, "in_validation_container", return_value=False),
            mock.patch.object(validation_runtime, "probe_runtime", side_effect=validation_runtime.ValidationRuntimeError("WSL2 Docker unavailable")),
            mock.patch.object(release_validation, "execute") as execute,
        ):
            result = release_validation.run(self.command, root=ROOT)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("WSL2 Docker unavailable", result.stdout)
        execute.assert_not_called()

    def test_flag_without_container_marker_is_rejected(self) -> None:
        with (
            mock.patch.dict(os.environ, {validation_runtime.IN_VALIDATION_ENV: "1"}),
            mock.patch.object(validation_runtime, "in_validation_container", return_value=False),
            mock.patch.object(release_validation, "execute") as execute,
        ):
            result = release_validation.run(self.command, root=ROOT)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("marker", result.stdout)
        execute.assert_not_called()

    def test_existing_container_runs_check_without_nested_runtime(self) -> None:
        completed = subprocess.CompletedProcess(self.command, 3, "metadata rejected")
        with (
            mock.patch.object(validation_runtime, "in_validation_container", return_value=True),
            mock.patch.object(validation_runtime, "require_in_validation") as guard,
            mock.patch.object(validation_runtime, "probe_runtime") as probe,
            mock.patch.object(release_validation, "execute", return_value=completed) as execute,
        ):
            result = release_validation.run(self.command, root=ROOT)
        self.assertEqual(result.returncode, 3)
        guard.assert_called_once_with(tool="release validation")
        execute.assert_called_once_with(self.command, root=ROOT)
        probe.assert_not_called()

    def test_container_failure_preserves_status_and_cleans_runtime(self) -> None:
        selected = validation_runtime.Runtime("wsl2-docker", ("wsl.exe", "-d", "Debian", "--"), "/home/fixture/repo")
        results = [
            subprocess.CompletedProcess([], 0, "false\n"),
            subprocess.CompletedProcess([], 0, "lf\n"),
            subprocess.CompletedProcess([], 7, "bad metadata"),
        ]
        with (
            mock.patch.dict(os.environ, {validation_runtime.IN_VALIDATION_ENV: ""}),
            mock.patch.object(validation_runtime, "in_validation_container", return_value=False),
            mock.patch.object(validation_runtime, "probe_runtime", return_value=selected),
            mock.patch.object(validation_runtime, "ensure_validation_image"),
            mock.patch.object(validation_runtime, "runtime_user", return_value="1000:1000"),
            mock.patch.object(validation_runtime, "cache_mounts", return_value=[]),
            mock.patch.object(validation_runtime, "cleanup_validation_runtime") as cleanup,
            mock.patch.object(release_validation, "execute", side_effect=results) as execute,
        ):
            result = release_validation.run(self.command, root=ROOT)
        self.assertEqual(result.returncode, 7)
        self.assertIn("bad metadata", result.stdout)
        cleanup.assert_called_once()
        argv = execute.call_args.args[0]
        self.assertEqual(argv[:6], ["wsl.exe", "-d", "Debian", "--", "docker", "run"])
        self.assertIn("--rm", argv)
        self.assertIn("PYTHONDONTWRITEBYTECODE=1", argv)
        self.assertIn("SUB2API_VALIDATION_SOURCE_AUTOCRLF=false", argv)
        self.assertIn("SUB2API_VALIDATION_SOURCE_EOL=lf", argv)
        self.assertEqual(argv[-4:], ["python3", "/home/fixture/repo/tools/check_release.py", "--tag", TAG])

    def test_external_notes_are_staged_and_removed_even_on_failure(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "repo with spaces"
            root.mkdir()
            staging_root = root / "temp"
            staging_root.mkdir()
            sentinel = staging_root / "keep.txt"
            sentinel.write_text("keep", encoding="utf-8")
            notes = Path(temp) / "external notes.md"
            content = valid_notes()
            notes.write_text(content, encoding="utf-8")
            selected = validation_runtime.Runtime("wsl2-docker", (), "/home/fixture/repo with spaces")
            staged: list[Path] = []

            def launch(runtime, argv, **kwargs):
                argument = argv[argv.index("--notes-file") + 1]
                relative = argument.removeprefix("/home/fixture/repo with spaces/")
                stage = root / relative
                self.assertEqual(stage.read_text(encoding="utf-8"), content)
                self.assertNotEqual(stage, notes)
                staged.append(stage)
                raise subprocess.CalledProcessError(4, ["docker", "run"], "rejected")

            with (
                mock.patch.dict(os.environ, {validation_runtime.IN_VALIDATION_ENV: ""}),
                mock.patch.object(validation_runtime, "in_validation_container", return_value=False),
                mock.patch.object(validation_runtime, "probe_runtime", return_value=selected),
                mock.patch.object(validation_runtime, "ensure_validation_image"),
                mock.patch.object(validation_runtime, "launch_in_validation", side_effect=launch),
            ):
                result = release_validation.run([*self.command, "--notes-file", str(notes)], root=root)
            self.assertEqual(result.returncode, 4)
            self.assertTrue(staged)
            self.assertFalse(staged[0].exists())
            self.assertTrue(staging_root.is_dir())
            self.assertEqual(sentinel.read_text(encoding="utf-8"), "keep")
            self.assertEqual(list(staging_root.iterdir()), [sentinel])
            self.assertEqual(notes.read_text(encoding="utf-8"), content)

    def test_runner_cannot_launch_publication_commands(self) -> None:
        with mock.patch.object(release_validation, "execute") as execute:
            result = release_validation.run(
                [sys.executable, "skills/release-cli/scripts/release_cli.py", "publish", "--tag", TAG],
                root=ROOT,
            )
        self.assertNotEqual(result.returncode, 0)
        execute.assert_not_called()

    def test_metadata_failure_prevents_local_tag_creation(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            notes = Path(temp) / "notes.md"
            notes.write_text(valid_notes(), encoding="utf-8")
            with (
                mock.patch.object(sys, "argv", ["release_preflight.py", "--tag", TAG, "--notes-file", str(notes), "--create-tag"]),
                mock.patch.object(release_preflight, "ensure_clean"),
                mock.patch.object(release_preflight, "ensure_tag_absent"),
                mock.patch.object(release_preflight, "git_output", side_effect=["a" * 40, "b" * 40, "b" * 40]),
                mock.patch.object(release_validation, "run", return_value=subprocess.CompletedProcess([], 1, "metadata rejected")) as check,
                mock.patch.object(release_preflight, "run") as mutate,
            ):
                self.assertEqual(release_preflight.main(), 1)
        check.assert_called_once()
        mutate.assert_not_called()

    def test_successful_preflight_verifies_tag_against_release_notes(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            notes_file = Path(temp) / "notes.md"
            notes = valid_notes()
            notes_file.write_bytes(notes.replace("\n", "\r\n").encode("utf-8"))
            commit = "a" * 40
            tree = "b" * 40
            with (
                mock.patch.object(
                    sys,
                    "argv",
                    [
                        "release_preflight.py",
                        "--tag",
                        TAG,
                        "--notes-file",
                        str(notes_file),
                        "--create-tag",
                    ],
                ),
                mock.patch.object(release_preflight, "ensure_clean"),
                mock.patch.object(release_preflight, "ensure_tag_absent"),
                mock.patch.object(
                    release_preflight,
                    "git_output",
                    side_effect=[commit, tree, tree, tree],
                ),
                mock.patch.object(release_preflight, "run_metadata_check"),
                mock.patch.object(
                    release_preflight,
                    "run",
                    return_value=subprocess.CompletedProcess([], 0, ""),
                ) as create_tag,
                mock.patch.object(release_preflight, "verify_created_tag") as verify,
            ):
                self.assertEqual(release_preflight.main(), 0)

        create_tag.assert_called_once_with(
            release_preflight.tag_creation_command(TAG, commit, notes),
            capture=True,
        )
        verify.assert_called_once_with(
            TAG,
            commit,
            f"Sub2API Plus {TAG}",
            notes,
        )


class ReleaseBaselineTests(unittest.TestCase):
    def test_finalization_regenerates_exact_tree_and_removes_temporary_worktree(self) -> None:
        current_tag = "v" + ROOT.joinpath("backend/cmd/server/VERSION").read_text().strip()
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            paths = [rule.path for rule in release_docs.DOCUMENT_RULES]
            paths.extend([
                "backend/cmd/server/VERSION", "UPSTREAM.md",
                "tools/update_release_docs.py", "tools/release_docs.py",
            ])
            for relative in paths:
                target = root / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(ROOT.joinpath(relative).read_text(encoding="utf-8"), encoding="utf-8")
            upstream = root / "UPSTREAM.md"
            original = upstream.read_text(encoding="utf-8")
            planned = re.sub(
                rf"^(\|\s*`{re.escape(current_tag)}`.*\|\s*)published(\s*\|)$",
                r"\1planned\2", original, flags=re.MULTILINE,
            )
            upstream.write_text(planned, encoding="utf-8")

            def git(*args):
                return subprocess.check_output(
                    ["git", "-C", str(root), *args], text=True, stderr=subprocess.STDOUT
                ).strip()

            git("init", "--quiet")
            git("config", "user.email", "fixture@example.invalid")
            git("config", "user.name", "Release fixture")
            git("config", "commit.gpgsign", "false")
            git("add", ".")
            git("commit", "--quiet", "-m", "base fixture")
            base = git("rev-parse", "HEAD")
            upstream.write_text(release_finalization.replace_planned_mapping(planned, current_tag), encoding="utf-8")
            git("add", "UPSTREAM.md")
            git("commit", "--quiet", "-m", "finalization fixture")
            head = git("rev-parse", "HEAD")
            result = release_finalization.validate_finalization(
                root, base=base, head=head, expected_tag=current_tag,
                branch=release_finalization.finalization_branch(current_tag),
            )
            self.assertEqual(result.paths, frozenset({"UPSTREAM.md"}))
            self.assertEqual(git("status", "--porcelain"), "")
            self.assertEqual(git("worktree", "list", "--porcelain").count("worktree "), 1)
            root.joinpath("unexpected.txt").write_text("unrelated change")
            git("add", "unexpected.txt")
            git("commit", "--quiet", "-m", "unrelated change")
            with self.assertRaisesRegex(release_finalization.ReleaseFinalizationError, "not the deterministic"):
                release_finalization.validate_finalization(root, base=base, head=git("rev-parse", "HEAD"))
            self.assertEqual(git("worktree", "list", "--porcelain").count("worktree "), 1)

    def test_required_status_is_exact(self) -> None:
        errors: list[str] = []
        check_release.validate_required_status(TAG, "published", "planned", errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("expected 'planned'", errors[0])

    def test_mapping_only_accepts_published_noncurrent_tag(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            root.joinpath("UPSTREAM.md").write_text(
                "| Custom Release | Official Release | Official Commit | Status |\n"
                "| --- | --- | --- | --- |\n"
                f"| `{TAG}` | `{OFFICIAL_TAG}` | `{OFFICIAL_COMMIT}` | published |\n",
                encoding="utf-8",
            )
            argv = [
                "check_release.py",
                "--tag",
                TAG,
                "--require-status",
                "published",
                "--mapping-only",
            ]
            with (
                mock.patch.object(check_release, "ROOT", root),
                mock.patch.object(sys, "argv", argv),
            ):
                self.assertEqual(check_release.main(), 0)


class MigrationBaselineTests(unittest.TestCase):
    def test_release_base_uses_previous_eligible_tag(self) -> None:
        tags = [
            "v1.2.3+custom.004",
            "v1.2.3+custom.005",
            "v1.2.3+custom.006",
        ]
        statuses = {
            "v1.2.3+custom.004": "published",
            "v1.2.3+custom.005": "historical",
            "v1.2.3+custom.006": "planned",
            TAG: "planned",
        }
        self.assertEqual(
            check_new_migrations.resolve_release_base(
                TAG,
                tags=tags,
                statuses=statuses,
            ),
            "v1.2.3+custom.005",
        )

    def test_release_base_is_required(self) -> None:
        with self.assertRaisesRegex(ValueError, "no earlier published or historical"):
            check_new_migrations.resolve_release_base(
                TAG,
                tags=[TAG],
                statuses={TAG: "planned"},
            )


class MigrationHistoricalMergeTests(unittest.TestCase):
    # Requirement: retain deployed SQL byte-for-byte across a divergent merge,
    # while every genuinely new migration remains unique and increasing.
    historical = (
        "287_channel_monitor_stream_probe.sql",
        "288_openai_session_routes.sql",
    )
    gemini_historical = (
        "287_gemini_cached_contents.sql",
        "288_gemini_cached_contents_channel_usage.sql",
        "289_gemini_cached_contents_mutation_lease.sql",
    )
    agent_historical = (
        "290_codex_native_identity_and_manual_versions.sql",
        "291_pin_grok_native_agent.sql",
        "292_deepseek_harness_anonymous_user.sql",
        "293_zcode_project_tokens_memory_only.sql",
        "294_outbound_identity_ids.sql",
    )
    visibility_historical = "295_channel_monitor_v2_model_visibility.sql"
    image_groups_historical = "295_enable_gemini_image_generation_groups.sql"

    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.migrations = self.root / "backend/migrations"
        self.migrations.mkdir(parents=True)
        self.git("init", "-q")
        self.git("config", "user.name", "migration-policy-test")
        self.git("config", "user.email", "migration-policy-test@example.invalid")
        self.git("config", "core.autocrlf", "false")
        self.write("289_existing.sql")
        self.commit()
        self.base = self.git("rev-parse", "HEAD").strip()

    def git(self, *args: str) -> str:
        return subprocess.check_output(["git", *args], cwd=self.root, text=True)

    def write(self, name: str, content: bytes = b"SELECT 1;\n") -> None:
        (self.migrations / name).write_bytes(content)

    def commit(self) -> None:
        self.git("add", "-A")
        self.git("commit", "-qm", "migration policy fixture")

    def check(self) -> tuple[int, str]:
        output = io.StringIO()
        with (
            mock.patch.object(check_new_migrations, "ROOT", self.root),
            mock.patch.object(check_new_migrations, "MIGRATIONS", self.migrations),
            mock.patch.object(sys, "argv", ["check_new_migrations.py", "--base", self.base]),
            redirect_stdout(output),
            redirect_stderr(output),
        ):
            return check_new_migrations.main(), output.getvalue()

    def test_exact_historical_paths_and_content_with_new_migration_pass(self) -> None:
        for name in self.historical:
            self.write(name, (ROOT / "backend/migrations" / name).read_bytes())
        self.write("290_new.sql")
        self.commit()
        code, output = self.check()
        self.assertEqual(code, 0, output)
        self.assertIn("1 new SQL file(s), 2 unchanged historical file(s)", output)

    def test_changed_historical_content_fails(self) -> None:
        for name in (*self.historical, *self.gemini_historical,
                     *self.agent_historical, self.visibility_historical,
                     self.image_groups_historical):
            with self.subTest(name=name):
                self.write(name, (ROOT / "backend/migrations" / name).read_bytes() + b"-- changed\n")
                self.commit()
                code, output = self.check()
                self.assertEqual(code, 1, output)
                self.assertIn(
                    f"backend/migrations/{name}: historical migration differs from pinned content",
                    output,
                )

    def test_historical_prefixes_are_reserved_against_older_release_base(self) -> None:
        (self.migrations / "289_existing.sql").rename(self.migrations / "286_existing.sql")
        self.commit()
        self.base = self.git("rev-parse", "HEAD").strip()
        for name in (*self.historical, *self.gemini_historical):
            self.write(name, (ROOT / "backend/migrations" / name).read_bytes())
        self.write("290_new.sql")
        self.commit()
        code, output = self.check()
        self.assertEqual(code, 0, output)
        self.assertIn("1 new SQL file(s), 5 unchanged historical file(s)", output)
        self.write("287_new.sql")
        self.commit()
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("prefix 287 must be greater than existing maximum 289", output)

    def test_renamed_historical_content_is_not_exempt(self) -> None:
        self.write("287_renamed.sql", (ROOT / "backend/migrations" / self.historical[0]).read_bytes())
        self.commit()
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("must be greater than existing maximum 289", output)

    def test_both_295_migrations_pass_against_each_deployed_lineage(self) -> None:
        # Acceptance: both branches already deployed their own 295 file. A
        # merge retains both names/blobs, rather than rewriting either source.
        common_base = self.base
        agents = (*self.agent_historical, self.visibility_historical)
        for branch, present, imported in (
            ("seven-platform", agents, (self.image_groups_historical,)),
            ("main", (self.image_groups_historical,), agents),
        ):
            with self.subTest(branch=branch):
                self.git("checkout", "-q", "-B", branch, common_base)
                for name in present:
                    self.write(name, (ROOT / "backend/migrations" / name).read_bytes())
                self.commit()
                self.base = self.git("rev-parse", "HEAD").strip()
                for name in imported:
                    self.write(name, (ROOT / "backend/migrations" / name).read_bytes())
                self.write("296_next_unique.sql")
                self.commit()
                code, output = self.check()
                self.assertEqual(code, 0, output)
                self.assertIn(
                    f"1 new SQL file(s), {len(imported)} unchanged historical file(s)",
                    output,
                )

    def test_seven_platform_historical_prefixes_do_not_allow_new_295_or_duplicates(self) -> None:
        for name in (*self.agent_historical, self.visibility_historical,
                     self.image_groups_historical):
            self.write(name, (ROOT / "backend/migrations" / name).read_bytes())
        self.write("296_next_unique.sql")
        self.commit()
        code, output = self.check()
        self.assertEqual(code, 0, output)
        self.assertIn("1 new SQL file(s), 7 unchanged historical file(s)", output)

        self.write("295_unrelated.sql")
        self.write("296_duplicate.sql")
        self.commit()
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("prefix 295 must be greater than existing maximum 295", output)
        self.assertIn("new migrations contain duplicate numeric prefixes", output)

    def test_renaming_either_deployed_295_migration_is_forbidden(self) -> None:
        for name in (self.visibility_historical, self.image_groups_historical):
            with self.subTest(name=name):
                self.write(name, (ROOT / "backend/migrations" / name).read_bytes())
                self.commit()
                self.base = self.git("rev-parse", "HEAD").strip()
                (self.migrations / name).rename(self.migrations / f"296_renamed_{name[4:]}")
                self.commit()
                code, output = self.check()
                self.assertEqual(code, 1, output)
                self.assertIn("existing migrations may not be R100", output)

    def test_other_old_prefix_and_new_duplicates_fail(self) -> None:
        self.write("289_other.sql")
        self.write("290_new.sql")
        self.write("290_duplicate.sql")
        self.commit()
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("prefix 289 must be greater than existing maximum 289", output)
        self.assertIn("new migrations contain duplicate numeric prefixes", output)

    def test_modification_or_deletion_of_existing_historical_file_fails(self) -> None:
        for name in (self.historical[0], self.visibility_historical,
                     self.image_groups_historical):
            with self.subTest(name=name):
                self.write(name, (ROOT / "backend/migrations" / name).read_bytes())
                self.commit()
                self.base = self.git("rev-parse", "HEAD").strip()
                self.write(name)
                self.commit()
                code, output = self.check()
                self.assertEqual(code, 1, output)
                self.assertIn("existing migrations may not be M", output)
                (self.migrations / name).unlink()
                self.commit()
                code, output = self.check()
                self.assertEqual(code, 1, output)
                self.assertIn("existing migrations may not be D", output)


class WorkflowProvenanceTests(unittest.TestCase):
    def test_api_query_filters_exact_sha_and_normalizes_authoritative_fields(self) -> None:
        payload = {"total_count": 1, "workflow_runs": [{"name": "CI", "event": "push",
            "head_branch": "main", "head_sha": OFFICIAL_COMMIT,
            "status": "completed", "conclusion": "success"}]}
        with mock.patch.object(subprocess, "run", return_value=subprocess.CompletedProcess(
                [], 0, json.dumps(payload), "")) as query:
            runs = workflow_provenance.list_branch_runs("owner/repo", "main", OFFICIAL_COMMIT)
        args = query.call_args.args[0]
        self.assertEqual(args[:2], ["gh", "api"])
        self.assertIn("head_sha=" + OFFICIAL_COMMIT, args[2])
        self.assertIn("event=push", args[2])
        self.assertEqual(runs[0]["headSha"], OFFICIAL_COMMIT)
        self.assertEqual(runs[0]["workflowName"], "CI")

    def test_api_uses_workflow_path_when_name_is_display_title(self) -> None:
        payload = {"total_count": 1, "workflow_runs": [{
            "name": "PR 214 base " + "a" * 40,
            "display_title": "PR 214 base " + "a" * 40,
            "path": ".github/workflows/backend-ci.yml",
            "event": "pull_request", "head_branch": "release/candidate",
            "head_sha": OFFICIAL_COMMIT, "status": "completed",
            "conclusion": "success",
        }]}
        with mock.patch.object(subprocess, "run", return_value=subprocess.CompletedProcess(
                [], 0, json.dumps(payload), "")):
            runs = workflow_provenance.list_branch_runs(
                "owner/repo", "release/candidate", OFFICIAL_COMMIT, event="pull_request",
            )
        self.assertEqual(runs[0]["workflowName"], "CI")
        self.assertEqual(runs[0]["title"], "PR 214 base " + "a" * 40)

    def test_incomplete_api_window_fails_closed(self) -> None:
        with mock.patch.object(subprocess, "run", return_value=subprocess.CompletedProcess(
                [], 0, '{"total_count": 101, "workflow_runs": []}', "")):
            with self.assertRaisesRegex(workflow_provenance.WorkflowProvenanceError, "complete response"):
                workflow_provenance.list_branch_runs("owner/repo", "main", OFFICIAL_COMMIT)

    @staticmethod
    def make_run(
        workflow: str,
        *,
        branch: str = "main",
        sha: str = OFFICIAL_COMMIT,
        status: str = "completed",
        conclusion: str = "success",
        event: str = "push",
    ) -> dict[str, object]:
        return {
            "workflowName": workflow,
            "event": event,
            "headBranch": branch,
            "headSha": sha,
            "status": status,
            "conclusion": conclusion,
        }

    def test_exact_successful_main_runs_pass(self) -> None:
        runs = [self.make_run("CI"), self.make_run("Security Scan")]
        self.assertEqual(
            runs,
            workflow_provenance.require_successful_workflows(
                runs,
                branch="main",
                sha=OFFICIAL_COMMIT,
            ),
        )

    def test_wrong_branch_or_sha_does_not_satisfy_provenance(self) -> None:
        runs = [
            self.make_run("CI", branch="release/candidate"),
            self.make_run("Security Scan", sha="b" * 40),
        ]
        with self.assertRaisesRegex(
            workflow_provenance.WorkflowProvenanceError,
            "CI: missing; Security Scan: missing",
        ):
            workflow_provenance.require_successful_workflows(
                runs,
                branch="main",
                sha=OFFICIAL_COMMIT,
            )

    def test_missing_required_workflow_fails(self) -> None:
        with self.assertRaisesRegex(
            workflow_provenance.WorkflowProvenanceError,
            "Security Scan: missing",
        ):
            workflow_provenance.require_successful_workflows(
                [self.make_run("CI")],
                branch="main",
                sha=OFFICIAL_COMMIT,
            )

    def test_any_unsuccessful_exact_run_fails(self) -> None:
        runs = [
            self.make_run("CI"),
            self.make_run("CI", conclusion="failure"),
            self.make_run("Security Scan"),
        ]
        with self.assertRaisesRegex(
            workflow_provenance.WorkflowProvenanceError,
            "CI: completed/failure",
        ):
            workflow_provenance.require_successful_workflows(
                runs,
                branch="main",
                sha=OFFICIAL_COMMIT,
            )

    def test_release_candidate_requires_pr_event_not_main_push(self) -> None:
        runs = [
            self.make_run("CI", branch="release/candidate", event="pull_request"),
            self.make_run("Security Scan", branch="release/candidate", event="pull_request"),
            self.make_run("CI", branch="release/candidate", event="push", conclusion="failure"),
        ]
        matches = workflow_provenance.require_successful_workflows(
            runs, branch="release/candidate", sha=OFFICIAL_COMMIT,
            event="pull_request",
        )
        self.assertEqual(2, len(matches))
        with self.assertRaisesRegex(workflow_provenance.WorkflowProvenanceError, "missing"):
            workflow_provenance.require_successful_workflows(
                runs, branch="release/candidate", sha=OFFICIAL_COMMIT,
                event="push",
            )

    def test_latest_local_status_must_be_successful(self) -> None:
        success = {"context": "sub2api/local-validation", "state": "success",
                   "description": "Platform-container validation passed",
                   "id": 1, "updated_at": "2026-12-01T00:00:00Z"}
        for latest in (
            {"context": "sub2api/local-validation", "state": "failure",
             "description": "Platform-container validation passed",
             "id": 2, "updated_at": "2026-12-01T00:01:00Z"},
            {"context": "sub2api/local-validation", "state": "pending",
             "description": "Platform-container validation passed",
             "id": 2, "updated_at": "2026-12-01T00:01:00Z"},
        ):
            with self.subTest(state=latest["state"]), mock.patch.object(
                workflow_provenance, "github_json",
                return_value={"statuses": [latest, success]},
            ):
                with self.assertRaisesRegex(
                    workflow_provenance.WorkflowProvenanceError,
                    "latest full local-validation status",
                ):
                    workflow_provenance.require_local_status("owner/repo", OFFICIAL_COMMIT)

    def test_release_candidate_verification_binds_marker_status_workflows_and_merge_tree(self) -> None:
        base, head, merge = "a" * 40, "b" * 40, "c" * 40
        body = f'<!-- sub2api-submit-pr: {{"base":"{base}","head":"{head}","profile":"full"}} -->'
        pr = {"number": 17, "merged_at": "2026-12-01T00:00:00Z",
              "merge_commit_sha": merge, "body": body,
              "base": {"ref": "main"},
              "head": {"ref": "release/candidate", "sha": head,
                       "repo": {"full_name": "owner/repo"}}}
        status = {"statuses": [{"context": "sub2api/local-validation", "state": "success",
                                "description": "Platform-container validation passed"}]}
        runs = [self.make_run("CI", branch="release/candidate", sha=head, event="pull_request"),
                self.make_run("Security Scan", branch="release/candidate", sha=head, event="pull_request")]
        runs[0].update(path=".github/workflows/backend-ci.yml", databaseId=101, attempt=1)
        runs[1].update(path=".github/workflows/security-scan.yml", databaseId=102, attempt=1)
        for run in runs:
            run.update(title=f"PR 17 base {base}", headRepository="owner/repo")
        ci_jobs = ["repository-policy", "deployment-config", "test-unit", "test-unit-arm64",
                   "test-integration", "test", "frontend", "golangci-lint", "goreleaser-config"]
        security_jobs = ["backend-security", "frontend-security"]
        job_responses = [{"total_count": len(names), "jobs": [
            {"name": name, "status": "completed", "conclusion": "success", "run_attempt": 1}
            for name in names
        ]} for names in (ci_jobs, security_jobs)]
        with (
            mock.patch.object(workflow_provenance, "github_json", side_effect=[[pr], status, *job_responses]),
            mock.patch.object(workflow_provenance, "list_branch_runs", return_value=runs),
            mock.patch.object(workflow_provenance, "git_output", side_effect=[
                f"{merge} {base} {head}", "tree", "tree",
            ]),
        ):
            evidence = workflow_provenance.verify_release_candidate(
                "owner/repo", "main", merge, root=Path("/repo"),
            )
        self.assertEqual({"pr": 17, "base": base, "head": head,
                          "branch": "release/candidate", "merge": merge,
                          "workflows": ["CI", "Security Scan"]}, evidence)

        mismatched_base = [runs[0], {**runs[1], "title": f"PR 17 base {'d' * 40}"}]
        with (
            mock.patch.object(workflow_provenance, "list_branch_runs", return_value=mismatched_base),
            self.assertRaisesRegex(workflow_provenance.WorkflowProvenanceError, "Security Scan: missing"),
        ):
            workflow_provenance.require_candidate_workflows(
                "owner/repo", pr=17, base=base, head=head, branch="release/candidate",
            )

        next(job for job in job_responses[0]["jobs"] if job["name"] == "test-unit-arm64")["conclusion"] = "skipped"
        with (
            mock.patch.object(workflow_provenance, "list_branch_runs", return_value=runs),
            mock.patch.object(workflow_provenance, "github_json", side_effect=job_responses),
            self.assertRaisesRegex(workflow_provenance.WorkflowProvenanceError, "successful job test-unit-arm64"),
        ):
            workflow_provenance.require_candidate_workflows(
                "owner/repo", pr=17, base=base, head=head, branch="release/candidate",
            )

    def test_release_candidate_rejects_focused_marker_and_tree_mismatch(self) -> None:
        base, head, merge = "a" * 40, "b" * 40, "c" * 40
        focused = f'<!-- sub2api-submit-pr: {{"base":"{base}","head":"{head}","profile":"focused","scope":"{"d" * 64}"}} -->'
        pr = {"number": 17, "merged_at": "2026-12-01T00:00:00Z",
              "merge_commit_sha": merge, "body": focused,
              "base": {"ref": "main"},
              "head": {"ref": "release/candidate", "sha": head,
                       "repo": {"full_name": "owner/repo"}}}
        with mock.patch.object(workflow_provenance, "github_json", return_value=[pr]):
            with self.assertRaisesRegex(workflow_provenance.WorkflowProvenanceError, "full validation profile"):
                workflow_provenance.verify_release_candidate(
                    "owner/repo", "main", merge, root=Path("/repo"),
                )
        full = f'<!-- sub2api-submit-pr: {{"base":"{base}","head":"{head}","profile":"full"}} -->'
        pr["body"] = full
        with (
            mock.patch.object(workflow_provenance, "github_json", return_value=[pr]),
            mock.patch.object(workflow_provenance, "git_output", side_effect=[
                f"{merge} {base} {head}", "tree-a", "tree-b",
            ]),
        ):
            with self.assertRaisesRegex(workflow_provenance.WorkflowProvenanceError, "tree differs"):
                workflow_provenance.verify_release_candidate(
                    "owner/repo", "main", merge, root=Path("/repo"),
                )


class PublishedReleaseCheckTests(unittest.TestCase):
    def test_offline_published_evidence_rejects_source_swaps_without_remote_queries(self) -> None:
        # Success: exact repo/tag/local target matches the host capture.
        # Failure/boundary: another target cannot authorize finalization.
        # Side effects: evidence consumers never query or mutate GitHub.
        with tempfile.TemporaryDirectory() as temporary:
            evidence = Path(temporary) / 'published.json'
            data = {'repository': 'LuckyKuang/sub2api-plus', 'tag': TAG, 'target': OFFICIAL_COMMIT}
            argv = ['check_published_release.py', '--repository', data['repository'],
                    '--tag', TAG, '--evidence', str(evidence)]
            with mock.patch.object(sys, 'argv', argv), \
                 mock.patch.object(check_published_release.release_cli, 'capture', return_value=OFFICIAL_COMMIT), \
                 mock.patch.object(check_published_release, 'verify') as remote:
                evidence.write_text(json.dumps(data))
                self.assertEqual(check_published_release.main(), 0)
                evidence.write_text(json.dumps({**data, 'target': 'a' * 40}))
                self.assertEqual(check_published_release.main(), 1)
            remote.assert_not_called()

    def test_ci_wrapper_verifies_remote_tag_workflow_and_assets_read_only(self) -> None:
        published = mock.Mock(target=OFFICIAL_COMMIT)
        argv = [
            "check_published_release.py",
            "--repository",
            "LuckyKuang/sub2api-plus",
            "--tag",
            TAG,
        ]
        with (
            mock.patch.object(sys, "argv", argv),
            mock.patch.object(check_published_release.release_cli, "validate_tag") as validate,
            mock.patch.object(
                check_published_release.release_cli,
                "require_published_remote_tag",
                return_value=published,
            ) as remote_tag,
            mock.patch.object(
                check_published_release.release_cli,
                "require_release_workflow_success",
            ) as workflow,
            mock.patch.object(
                check_published_release.release_cli,
                "verify_release",
            ) as release,
            mock.patch.object(
                check_published_release.release_cli,
                "github_gate",
            ) as github_gate,
        ):
            self.assertEqual(check_published_release.main(), 0)

        validate.assert_called_once_with(TAG)
        remote_tag.assert_called_once_with("LuckyKuang/sub2api-plus", TAG)
        workflow.assert_called_once_with(
            "LuckyKuang/sub2api-plus",
            TAG,
            OFFICIAL_COMMIT,
        )
        release.assert_called_once_with("LuckyKuang/sub2api-plus", TAG)
        github_gate.assert_not_called()

@dataclass(frozen=True)
class ReviewedExternalAction:
    version: str
    runtime: str


SUPPORTED_EXTERNAL_ACTION_RUNTIMES = frozenset({"node24"})
REVIEWED_EXTERNAL_ACTIONS = {
    ("actions/cache", "caa296126883cff596d87d8935842f9db880ef25"): ReviewedExternalAction(
        "v5.1.0", "node24"
    ),
    ("actions/checkout", "3d3c42e5aac5ba805825da76410c181273ba90b1"): ReviewedExternalAction(
        "v7.0.1", "node24"
    ),
    ("actions/download-artifact", "9000827ccba6bdab643e8b6fd33ac0654aef8333"): ReviewedExternalAction(
        "v8.0.2", "node24"
    ),
    ("actions/upload-artifact", "cf430e030ddbb5b0abf93d22962f4752f3646cd9"): ReviewedExternalAction(
        "v7.0.2", "node24"
    ),
    ("docker/login-action", "8aa5831fb8d48d8f76594c7ddde61ae58019f550"): ReviewedExternalAction(
        "v4.8.0", "node24"
    ),
    ("docker/setup-buildx-action", "f87e5991a6d7451dcb8d9637bfbc97413f497069"): ReviewedExternalAction(
        "v4.4.1", "node24"
    ),
    ("docker/setup-qemu-action", "99012661954931238ded8c8b007157a8430204e1"): ReviewedExternalAction(
        "v4.4.0", "node24"
    ),
}
_EXTERNAL_ACTION_SHA_RE = re.compile(r"[0-9a-f]{40}")
_ACTION_RELEASE_COMMENT_RE = re.compile(r"\s+#\s*(\S+)\s*")


def _iter_uses_nodes(node: Node, seen: set[int] | None = None):
    if seen is None:
        seen = set()
    identity = id(node)
    if identity in seen:
        return
    seen.add(identity)
    if isinstance(node, MappingNode):
        for key, value in node.value:
            if isinstance(key, ScalarNode) and key.value == "uses":
                yield value
            yield from _iter_uses_nodes(value, seen)
    elif isinstance(node, SequenceNode):
        for value in node.value:
            yield from _iter_uses_nodes(value, seen)


def _release_annotation(node: ScalarNode, lines: list[str]) -> str | None:
    if node.start_mark.line != node.end_mark.line:
        return None
    if node.start_mark.line >= len(lines):
        return None
    suffix = lines[node.start_mark.line][node.end_mark.column:]
    match = _ACTION_RELEASE_COMMENT_RE.fullmatch(suffix)
    return match.group(1) if match else None


def external_action_policy_findings(
    text: str,
    *,
    label: str | Path = "<yaml>",
    reviewed: dict[tuple[str, str], ReviewedExternalAction] = REVIEWED_EXTERNAL_ACTIONS,
    supported_runtimes: frozenset[str] = SUPPORTED_EXTERNAL_ACTION_RUNTIMES,
) -> list[str]:
    """Return offline pin, review, annotation and runtime policy violations."""
    name = str(label)
    try:
        root = yaml.compose(text, Loader=yaml.SafeLoader)
    except yaml.YAMLError as error:
        mark = getattr(error, "problem_mark", None)
        if mark is not None:
            return [
                f"{name}:{mark.line + 1}:{mark.column + 1}: invalid YAML for Action policy"
            ]
        return [f"{name}: invalid YAML for Action policy"]
    if root is None:
        return []

    lines = text.splitlines()
    findings: list[str] = []
    for node in _iter_uses_nodes(root):
        location = (
            f"{name}:{node.start_mark.line + 1}:{node.start_mark.column + 1}"
        )
        if not isinstance(node, ScalarNode):
            findings.append(f"{location}: uses must be a scalar Action reference")
            continue
        value = node.value
        if value.startswith("./"):
            continue
        if value.startswith("docker://"):
            findings.append(
                f"{location}: Docker Action references are outside the reviewed Node runtime policy"
            )
            continue
        action, separator, revision = value.rpartition("@")
        if not separator or not action or not revision:
            findings.append(
                f"{location}: external Action {value!r} is missing @<commit> revision"
            )
            continue
        if _EXTERNAL_ACTION_SHA_RE.fullmatch(revision) is None:
            findings.append(
                f"{location}: {action} revision must be a 40-character lowercase commit SHA"
            )

        entry = reviewed.get((action, revision))
        if entry is None:
            findings.append(
                f"{location}: {action}@{revision} is not an approved pinned Action revision"
            )
        elif entry.runtime not in supported_runtimes:
            findings.append(
                f"{location}: {action}@{revision} uses unreviewed or unsupported runtime "
                f"{entry.runtime!r}"
            )

        annotation = _release_annotation(node, lines)
        if annotation is None:
            findings.append(
                f"{location}: external Action lacks an inline '# <version>' release annotation"
            )
        elif entry is not None and annotation != entry.version:
            findings.append(
                f"{location}: {action} release annotation {annotation!r} does not match "
                f"reviewed {entry.version!r}"
            )
    return findings


class WorkflowPolicyTests(unittest.TestCase):
    def test_external_actions_are_pinned_reviewed_and_annotated(self) -> None:
        paths = sorted(
            path
            for path in ROOT.joinpath(".github").rglob("*")
            if path.is_file() and path.suffix in {".yml", ".yaml"}
        )
        self.assertTrue(paths)
        for path in paths:
            with self.subTest(path=path.relative_to(ROOT)):
                text = path.read_text(encoding="utf-8")
                self.assertNotIn("@latest", text)
                findings = external_action_policy_findings(
                    text,
                    label=path.relative_to(ROOT),
                )
                self.assertEqual(findings, [])

    def test_reviewed_action_allowlist_uses_supported_node_runtime(self) -> None:
        self.assertEqual(SUPPORTED_EXTERNAL_ACTION_RUNTIMES, frozenset({"node24"}))
        expected = {
            (
                "actions/cache",
                "caa296126883cff596d87d8935842f9db880ef25",
                "v5.1.0",
                "node24",
            ),
            (
                "actions/checkout",
                "3d3c42e5aac5ba805825da76410c181273ba90b1",
                "v7.0.1",
                "node24",
            ),
            (
                "actions/download-artifact",
                "9000827ccba6bdab643e8b6fd33ac0654aef8333",
                "v8.0.2",
                "node24",
            ),
            (
                "actions/upload-artifact",
                "cf430e030ddbb5b0abf93d22962f4752f3646cd9",
                "v7.0.2",
                "node24",
            ),
            (
                "docker/login-action",
                "8aa5831fb8d48d8f76594c7ddde61ae58019f550",
                "v4.8.0",
                "node24",
            ),
            (
                "docker/setup-buildx-action",
                "f87e5991a6d7451dcb8d9637bfbc97413f497069",
                "v4.4.1",
                "node24",
            ),
            (
                "docker/setup-qemu-action",
                "99012661954931238ded8c8b007157a8430204e1",
                "v4.4.0",
                "node24",
            ),
        }
        actual = {
            (action, revision, reviewed.version, reviewed.runtime)
            for (action, revision), reviewed in REVIEWED_EXTERNAL_ACTIONS.items()
        }
        self.assertEqual(actual, expected)
        for action, revision, version, runtime in actual:
            with self.subTest(action=action):
                self.assertRegex(revision, r"^[0-9a-f]{40}$")
                self.assertRegex(version, r"^v\d+\.\d+\.\d+$")
                self.assertIn(runtime, SUPPORTED_EXTERNAL_ACTION_RUNTIMES)

    def test_action_policy_accepts_quoted_and_sequence_uses(self) -> None:
        checkout = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
        cache = "actions/cache@caa296126883cff596d87d8935842f9db880ef25"
        text = (
            "jobs:\n"
            "  test:\n"
            "    steps:\n"
            f"      - uses: \"{checkout}\" # v7.0.1\n"
            "      - name: restore\n"
            f"        uses: '{cache}' # v5.1.0\n"
            "      - uses: ./.github/actions/local\n"
        )
        self.assertEqual(
            external_action_policy_findings(text, label="valid.yml"),
            [],
        )

    def test_action_policy_rejects_missing_or_floating_revisions(self) -> None:
        text = (
            "jobs:\n"
            "  test:\n"
            "    steps:\n"
            "      - uses: actions/checkout\n"
            "      - uses: actions/cache@v5.1.0 # v5.1.0\n"
            "      - uses: actions/checkout@latest # v7.0.1\n"
            "      - uses: actions/checkout@ # v7.0.1\n"
        )
        findings = external_action_policy_findings(text, label="floating.yml")
        self.assertEqual(
            sum("missing @<commit> revision" in item for item in findings),
            2,
        )
        self.assertGreaterEqual(
            sum("40-character lowercase commit SHA" in item for item in findings),
            2,
        )
        for item in findings:
            self.assertTrue(item.startswith("floating.yml:"), item)

    def test_action_policy_uses_yaml_source_location_for_quoted_uses(self) -> None:
        checkout = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
        text = (
            "jobs:\n"
            "  test:\n"
            "    steps:\n"
            f"      - uses: \"{checkout}\"\n"
        )
        findings = external_action_policy_findings(text, label="location.yml")
        self.assertEqual(len(findings), 1)
        self.assertTrue(findings[0].startswith("location.yml:4:15:"), findings)

    def test_action_policy_rejects_unknown_or_drifted_actions(self) -> None:
        unknown_revision = "a" * 40
        drifted_checkout = "f" * 40
        text = (
            "jobs:\n"
            "  test:\n"
            "    steps:\n"
            f"      - uses: example/unknown@{unknown_revision} # v1.0.0\n"
            f"      - uses: actions/checkout@{drifted_checkout} # v7.0.1\n"
        )
        findings = external_action_policy_findings(text, label="drift.yml")
        self.assertTrue(any("example/unknown" in item and "not an approved" in item for item in findings))
        self.assertTrue(any("actions/checkout" in item and "not an approved" in item for item in findings))

    def test_action_policy_rejects_missing_or_mismatched_release_annotation(self) -> None:
        checkout = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
        text = (
            "jobs:\n"
            "  test:\n"
            "    steps:\n"
            f"      - uses: {checkout}\n"
            f"      - uses: {checkout} # v7.0.0\n"
            f"      - uses: {checkout} # v7.0.1 extra\n"
        )
        findings = external_action_policy_findings(text, label="comments.yml")
        self.assertGreaterEqual(
            sum("lacks an inline '# <version>' release annotation" in item for item in findings),
            2,
        )
        self.assertTrue(any("does not match reviewed 'v7.0.1'" in item for item in findings))

    def test_action_policy_rejects_obsolete_runtime_without_network(self) -> None:
        action = "actions/cache"
        revision = "caa296126883cff596d87d8935842f9db880ef25"
        text = f"jobs:\n  test:\n    steps:\n      - uses: {action}@{revision} # v5.1.0\n"
        for runtime in ("node20", "node18", "node24-preview"):
            reviewed = {(action, revision): ReviewedExternalAction("v5.1.0", runtime)}
            with self.subTest(runtime=runtime), \
                 mock.patch.object(subprocess, "run", side_effect=AssertionError("offline test")):
                findings = external_action_policy_findings(
                    text,
                    label="runtime.yml",
                    reviewed=reviewed,
                    supported_runtimes=SUPPORTED_EXTERNAL_ACTION_RUNTIMES,
                )
            self.assertTrue(
                any("unreviewed or unsupported runtime" in item for item in findings),
                findings,
            )

    def test_action_policy_reports_invalid_yaml_with_source_location(self) -> None:
        findings = external_action_policy_findings(
            "jobs:\n  test:\n    steps: [\n",
            label="broken.yml",
        )
        self.assertEqual(len(findings), 1)
        self.assertRegex(findings[0], r"^broken\.yml:\d+:\d+: invalid YAML")

    def test_release_checkout_does_not_persist_credentials(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/release.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("persist-credentials: false", workflow)

    def test_release_pricing_assets_are_integrity_bound_and_not_replaced(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/release.yml").read_text(
            encoding="utf-8"
        )
        helper = ROOT.joinpath(".github/release-tools/release_pricing.py").read_text()
        self.assertIn("Publish verified artifacts and pricing last", workflow)
        self.assertIn("model-pricing.json", helper)
        self.assertIn("model-pricing-manifest.json", helper)
        self.assertIn("./cmd/pricing-manifest-build", helper)
        self.assertIn("Refusing to replace immutable pricing asset", helper)
        self.assertIn("name: release", workflow)
        self.assertIsNone(
            re.search(r"PRICING_MANIFEST_(?:SIGNING|PUBLIC)_KEY", workflow)
        )
        self.assertIsNone(
            re.search(r"model-pricing-manifest\.json\.sig", workflow)
        )
        self.assertNotIn("--clobber", workflow + helper)

    def test_release_publish_is_automatic_only_after_verification(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/release.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("name: Build and publish", workflow)
        self.assertIn("needs: [prepare, build-binaries]", workflow)
        self.assertIn("needs.prepare.result == 'success'", workflow)
        self.assertIn("needs.build-binaries.result == 'success'", workflow)
        self.assertIn("environment:\n      name: release", workflow)
        self.assertNotIn("required reviewers", workflow)

    def test_release_verifies_exact_pr_evidence_and_merge_tree(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/release.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("name: Verify release provenance", workflow)
        helper = ROOT.joinpath(".github/release-tools/release_job.py").read_text()
        host = ROOT.joinpath(".github/release-tools/release_host.py").read_text()
        # Host retains exact PR/job gates; worker independently checks its bound
        # offline result and merge parents/tree without receiving GitHub identity.
        self.assertIn("provenance.verify_release_candidate", host)
        self.assertIn(".release-plan/provenance.json", helper)
        self.assertIn("candidate['base'], candidate['head']", helper)
        self.assertIn("candidate['head'] + '^{tree}'", helper)
        self.assertIn("'git', 'merge-base', '--is-ancestor'", helper)
        self.assertNotIn("uses: ./.github/workflows/backend-ci.yml", workflow)
        self.assertRegex(
            workflow,
            r"prepare:\n(?:.|\n)*?permissions:\n\s+actions: read\n\s+contents: read",
        )

    def test_each_workflow_classifies_finalization_once_before_full_jobs(self) -> None:
        expected_owners = {"backend-ci.yml": "repository-policy",
                           "security-scan.yml": "backend-security"}
        job_re = re.compile(
            r"^  (?P<job>[a-z0-9-]+):\n(?P<body>.*?)(?=^  [a-z0-9-]+:\n|\Z)",
            re.MULTILINE | re.DOTALL,
        )
        for workflow_name, owner in expected_owners.items():
            workflow = ROOT.joinpath(".github", "workflows", workflow_name).read_text(
                encoding="utf-8"
            )
            jobs = {match.group("job"): match.group("body") for match in job_re.finditer(workflow)}
            with self.subTest(workflow=workflow_name):
                classifiers = [job for job, body in jobs.items()
                               if "uses: ./.github/actions/classify-release-finalization" in body]
                self.assertEqual(classifiers, [owner])
                body = jobs[owner]
                self.assertLess(body.index("uses: ./.github/actions/prepare-validation"),
                                body.index("uses: ./.github/actions/classify-release-finalization"))
                self.assertIn("fetch-depth: 0", body)
                self.assertIn("profile: ${{ steps.validation-profile.outputs.profile }}", body)

    def test_finalization_repository_policy_rechecks_published_release(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/backend-ci.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("tools/check_published_release.py", workflow)
        self.assertIn("tools/ci_validation.py lane --lane finalization", workflow)
        self.assertIn(
            "if: steps.validation-profile.outputs.profile == 'release-finalization'",
            workflow,
        )

    def test_security_scan_does_not_run_for_tag_or_main_pushes(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/security-scan.yml").read_text(
            encoding="utf-8"
        )
        self.assertNotIn("push:", workflow)
        self.assertNotIn("tags:", workflow)
        self.assertIn("schedule:", workflow)

    def test_ci_and_security_scan_run_on_pull_requests_not_main_pushes(self) -> None:
        for name in ("backend-ci.yml", "security-scan.yml"):
            workflow = ROOT.joinpath(".github", "workflows", name).read_text(
                encoding="utf-8"
            )
            with self.subTest(workflow=name):
                self.assertNotIn("push:", workflow)
                self.assertIn("pull_request:", workflow)
                self.assertNotRegex(workflow, r'branches:\n\s+- "\*\*"')
                self.assertIn("cancel-in-progress:", workflow)

    def test_backend_test_aggregator_requires_unit_and_integration_lanes(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/backend-ci.yml").read_text(
            encoding="utf-8"
        )
        job_re = re.compile(
            r"^  (?P<job>[a-z0-9-]+):\n(?P<body>.*?)(?=^  [a-z0-9-]+:\n|\Z)",
            re.MULTILINE | re.DOTALL,
        )
        jobs = {match.group("job"): match.group("body") for match in job_re.finditer(workflow)}
        body = jobs["test"]
        self.assertIn("needs: [repository-policy, test-unit, test-integration]", body)
        self.assertIn("if: always()", body)
        self.assertNotIn(
            "uses: ./.github/actions/classify-release-finalization",
            body,
        )

    def test_actionlint_container_is_pinned_to_a_digest(self) -> None:
        workflow = ROOT.joinpath(".github/workflows/backend-ci.yml").read_text(
            encoding="utf-8"
        )
        self.assertRegex(
            workflow,
            r"rhysd/actionlint:1\.7\.12@sha256:[0-9a-f]{64}",
        )

    def test_goreleaser_validation_uses_embedded_release_version(self) -> None:
        # The command executes inside the pinned validation image; behavior is
        # covered by test_ci_validation.ContainerAndProfileTests.
        workflow = ROOT.joinpath(".github/workflows/backend-ci.yml").read_text()
        action = ROOT.joinpath(".github/actions/run-validation-lane/action.yml").read_text()
        self.assertIn("lane: goreleaser-config", workflow)
        self.assertIn('python3 tools/ci_validation.py lane --lane "$LANE"', action)
        self.assertIsNone(re.search(
            r"DOCKER_TAG_VERSION:\\s+v\\d+\\.\\d+\\.\\d+-custom\\.\\d{3}", workflow,
        ))

    def test_repository_policy_runs_all_cli_self_tests(self) -> None:
        import validation_checks
        commands = {tuple(step.command) for step in validation_checks.ci_steps(
            ROOT, "repository-policy", python="python3", base="a" * 40,
        )}
        for path in (
            "skills/compress-cli/tests/test_compress_cli.py",
            "skills/push-cli/tests/test_push_cli.py",
            "skills/release-cli/tests/test_release_cli.py",
            "tools/check_test_build_tags.py",
        ):
            self.assertIn(("python3", path), commands)
        workflow = ROOT.joinpath(".github/workflows/backend-ci.yml").read_text()
        self.assertIn("python3 tools/ci_validation.py lane --lane repository-policy", workflow)

class ReleaseTagTests(unittest.TestCase):
    def test_tag_creation_preserves_markdown_headings(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            notes_file = root / "release-notes.md"
            notes = valid_notes()
            notes_file.write_text(notes, encoding="utf-8")

            commands = (
                ("git", "init", "--quiet"),
                ("git", "config", "user.name", "Release Policy Test"),
                ("git", "config", "user.email", "release-policy@example.invalid"),
                ("git", "commit", "--allow-empty", "--quiet", "-m", "initial"),
                release_preflight.tag_creation_command(TAG, "HEAD", notes),
            )
            for command in commands:
                result = release_preflight.run(command, cwd=root, capture=True)
                self.assertEqual(
                    result.returncode,
                    0,
                    result.stderr or result.stdout,
                )

            result = release_preflight.run(
                (
                    "git",
                    "for-each-ref",
                    "--format=%(contents)",
                    f"refs/tags/{TAG}",
                ),
                cwd=root,
                capture=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.strip(), notes.strip())
            self.assertIn("## Highlights", result.stdout)
            self.assertIn("## Upstream baseline", result.stdout)
            commit = release_preflight.run(
                ("git", "rev-parse", "HEAD"), cwd=root, capture=True
            ).stdout.strip()
            original_run = release_preflight.run
            with mock.patch.object(
                release_preflight,
                "run",
                side_effect=lambda command, **options: original_run(
                    command,
                    cwd=root,
                    capture=options.get("capture", False),
                ),
            ):
                release_preflight.verify_created_tag(
                    TAG,
                    commit,
                    f"Sub2API Plus {TAG}",
                    notes,
                )


class ReleaseDocumentTests(unittest.TestCase):
    CURRENT = "v0.1.166+custom.008"
    ROLLBACK = "v0.1.166+custom.006"
    OLD = "v0.1.165+custom.004"

    @staticmethod
    def document_text(rule: release_docs.DocumentRule) -> str:
        lines = [
            *(
                f"install --version '{ReleaseDocumentTests.OLD}'"
                for _ in range(rule.install_commands)
            ),
            *(
                f"rollback '{ReleaseDocumentTests.OLD}'"
                for _ in range(rule.rollback_commands)
            ),
        ]
        old = ReleaseDocumentTests.OLD
        old_application = old.removeprefix("v")
        old_oci = old.replace("+", "-")
        current_value_fixtures = {
            "deploy/README.md": (
                f"Git/GitHub: {old}",
                f"GHCR: ghcr.io/luckykuang/sub2api-plus:{old_oci}",
            ),
            "deploy/DOCKER.md": (
                f"Immutable release, for example `{old_oci}`",
                f"Git/GitHub: {old}",
                f"GHCR: ghcr.io/luckykuang/sub2api-plus:{old_oci}",
            ),
            "UPSTREAM.md": (
                f"Git/GitHub: {old}",
                f"Application: {old_application}",
                f"GHCR: ghcr.io/luckykuang/sub2api-plus:{old_oci}",
            ),
        }
        lines.extend(current_value_fixtures.get(rule.path, ()))
        return "\n".join(lines) + "\n"

    @classmethod
    def upstream_rows(cls) -> str:
        return (
            "| Custom Release | Official Release | Official Commit | Status |\n"
            "| --- | --- | --- | --- |\n"
            f"| `{cls.ROLLBACK}` | `v0.1.166` | `{'a' * 40}` | published |\n"
            f"| `{cls.CURRENT}` | `v0.1.166` | `{'a' * 40}` | planned |\n"
        )

    def test_document_rollback_skips_invalid_iteration(self) -> None:
        tags = [
            "v0.1.166+custom.005",
            self.ROLLBACK,
            "v0.1.166+custom.007",
            self.CURRENT,
        ]
        statuses = {
            "v0.1.166+custom.005": "published",
            self.ROLLBACK: "published",
            "v0.1.166+custom.007": "invalid",
            self.CURRENT: "published",
        }
        self.assertEqual(
            release_docs.select_previous_release_tag(
                tags,
                statuses,
                self.CURRENT,
                eligible_statuses=release_docs.DOCUMENT_ROLLBACK_STATUSES,
            ),
            self.ROLLBACK,
        )

    def test_document_rollback_uses_only_published_releases(self) -> None:
        published = "v0.1.166+custom.003"
        tags = [
            published,
            "v0.1.166+custom.004",
            "v0.1.166+custom.005",
            self.ROLLBACK,
            "v0.1.166+custom.007",
        ]
        statuses = {
            published: "published",
            "v0.1.166+custom.004": "planned",
            "v0.1.166+custom.005": "withdrawn",
            self.ROLLBACK: "historical",
            "v0.1.166+custom.007": "invalid",
        }
        self.assertEqual(
            release_docs.select_previous_release_tag(
                tags,
                statuses,
                self.CURRENT,
                eligible_statuses=release_docs.DOCUMENT_ROLLBACK_STATUSES,
            ),
            published,
        )

    def test_rewrite_updates_every_expected_command_and_mapping(self) -> None:
        for rule in release_docs.DOCUMENT_RULES:
            with self.subTest(path=rule.path):
                updated = release_docs.rewrite_document(
                    rule,
                    self.document_text(rule),
                    self.CURRENT,
                    self.ROLLBACK,
                )
                self.assertEqual(
                    release_docs.INSTALL_COMMAND_RE.findall(updated),
                    [
                        ("install --version '", self.CURRENT, "'")
                        for _ in range(rule.install_commands)
                    ],
                )
                self.assertEqual(
                    release_docs.ROLLBACK_COMMAND_RE.findall(updated),
                    [
                        ("rollback '", self.ROLLBACK, "'")
                        for _ in range(rule.rollback_commands)
                    ],
                )
                for current_value in rule.current_values:
                    expected = release_docs._current_value(
                        self.CURRENT,
                        current_value.value_type,
                    )
                    self.assertEqual(
                        [
                            match[1]
                            for match in current_value.pattern.findall(updated)
                        ],
                        [expected] * current_value.expected_count,
                    )

    def test_rewrite_rejects_missing_and_duplicate_commands(self) -> None:
        rule = release_docs.DOCUMENT_RULES[0]
        valid = self.document_text(rule)
        missing = valid.replace(f"install --version '{self.OLD}'\n", "")
        duplicate = valid + f"rollback '{self.OLD}'\n"

        with self.assertRaisesRegex(
            release_docs.ReleaseDocsError,
            "has 0 install command",
        ):
            release_docs.rewrite_document(
                rule,
                missing,
                self.CURRENT,
                self.ROLLBACK,
            )
        with self.assertRaisesRegex(
            release_docs.ReleaseDocsError,
            "has 2 rollback command",
        ):
            release_docs.rewrite_document(
                rule,
                duplicate,
                self.CURRENT,
                self.ROLLBACK,
            )

    def test_generation_failure_leaves_all_documents_unchanged(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            version_path = root / "backend/cmd/server/VERSION"
            version_path.parent.mkdir(parents=True)
            version_path.write_text(
                self.CURRENT.removeprefix("v") + "\n",
                encoding="utf-8",
            )
            originals: dict[Path, str] = {}
            for rule in release_docs.DOCUMENT_RULES:
                path = root / rule.path
                path.parent.mkdir(parents=True, exist_ok=True)
                text = self.document_text(rule)
                if rule.path == "UPSTREAM.md":
                    text = self.upstream_rows() + text
                if rule.path == "deploy/README.md":
                    text += f"install --version '{self.OLD}'\n"
                path.write_text(text, encoding="utf-8")
                originals[path] = text

            with self.assertRaisesRegex(
                release_docs.ReleaseDocsError,
                "deploy/README.md has 3 install command",
            ):
                release_docs.generate_release_doc_updates(root)

            for path, original in originals.items():
                self.assertEqual(path.read_text(encoding="utf-8"), original)

    def test_release_check_reports_stale_files_and_update_command(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            version_path = root / "backend/cmd/server/VERSION"
            version_path.parent.mkdir(parents=True)
            version_path.write_text(
                self.CURRENT.removeprefix("v") + "\n",
                encoding="utf-8",
            )
            for rule in release_docs.DOCUMENT_RULES:
                path = root / rule.path
                path.parent.mkdir(parents=True, exist_ok=True)
                text = self.document_text(rule)
                if rule.path == "UPSTREAM.md":
                    text = self.upstream_rows() + text
                path.write_text(text, encoding="utf-8")

            errors: list[str] = []
            check_release.validate_release_documentation(root, errors)

            self.assertEqual(
                [error for error in errors if "stale release-version" in error],
                [
                    f"{Path(rule.path)} has stale release-version examples"
                    for rule in release_docs.DOCUMENT_RULES
                ],
            )
            self.assertEqual(errors[-1], "Run: python3 tools/update_release_docs.py")


if __name__ == "__main__":
    unittest.main()
