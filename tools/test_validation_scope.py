#!/usr/bin/env python3
"""Requirement tests for deterministic impact-scoped validation selection."""

from __future__ import annotations

import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import validation_scope


FULL_MATRIX_LANES = {
    "deployment-config", "test-unit", "test-integration", "frontend",
    "golangci-lint", "repository-policy", "goreleaser-config",
    "backend-security", "frontend-security",
}


class ValidationScopeTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.git("init", "--quiet")
        self.git("config", "user.name", "Validation Scope Test")
        self.git("config", "user.email", "validation-scope@example.invalid")
        self.git("config", "commit.gpgsign", "false")
        self.write("UPSTREAM.md", "| Custom Release | Official Release | Official Commit | Status |\n")
        self.write("docs/guide.md", "base\n")
        self.write("frontend/src/view.ts", "export const view = 1;\n")
        self.write("backend/go.mod", "module example.test/app\n\ngo 1.27.0\n")
        self.write("backend/internal/a/a.go", "package a\n")
        self.write("backend/internal/b/b.go", "package b\nimport _ \"example.test/app/internal/a\"\n")
        self.write("backend/internal/c/c.go", "package c\n")
        self.base = self.commit("base")

    def git(self, *args: str) -> str:
        return subprocess.check_output(
            ["git", *args], cwd=self.root, text=True, stderr=subprocess.STDOUT,
        ).strip()

    def write(self, path: str, content: str) -> None:
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    def commit(self, message: str) -> str:
        self.git("add", "--all")
        self.git("commit", "--quiet", "-m", message)
        return self.git("rev-parse", "HEAD")

    def classify(self, *, branch: str = "feature/test", event: str = "pull_request"):
        return validation_scope.classify(
            self.root, base=self.base, head=self.head, branch=branch,
            default_branch="main", event=event,
        )

    def test_docs_only_pr_runs_focused_repository_policy(self) -> None:
        self.write("docs/guide.md", "changed\n")
        self.head = self.commit("docs")
        scope = self.classify()
        self.assertEqual("focused", scope.profile)
        self.assertEqual(("repository-policy",), scope.lanes)
        self.assertEqual((), scope.go_packages)
        self.assertEqual((), scope.frontend_files)

    def test_backend_selection_includes_reverse_dependencies_not_unrelated_packages(self) -> None:
        self.write("backend/internal/a/a.go", "package a\n// changed\n")
        self.head = self.commit("backend")
        graphs = {
            "unit": ("example.test/app", {
                "example.test/app/internal/a": set(),
                "example.test/app/internal/b": {"example.test/app/internal/a"},
                "example.test/app/internal/c": set(),
            }),
            "integration": ("example.test/app", {
                "example.test/app/internal/a": set(),
                "example.test/app/internal/b": {"example.test/app/internal/a"},
                "example.test/app/internal/c": set(),
            }),
        }
        with mock.patch.object(validation_scope, "go_list_graph", side_effect=lambda _root, tag: graphs[tag]):
            scope = self.classify()
        self.assertEqual("focused", scope.profile)
        self.assertEqual(("./internal/a", "./internal/b"), scope.go_packages)
        self.assertEqual(
            {"repository-policy", "test-unit", "test-integration", "golangci-lint", "backend-security"},
            set(scope.lanes),
        )

    def test_security_and_provider_changes_escalate_to_full_matrix(self) -> None:
        for path in (
            "backend/internal/service/openai_gateway.go",
            "backend/internal/auditcontent/extract.go",
            "backend/internal/handler/content_moderation_helper.go",
            "backend/internal/pkg/geminicli/oauth.go",
        ):
            with self.subTest(path=path):
                self.git("reset", "--hard", self.base)
                self.write(path, "package fixture\n")
                self.head = self.commit(path)
                scope = self.classify()
                self.assertEqual("full", scope.profile)
                self.assertCountEqual(FULL_MATRIX_LANES, scope.lanes)

    def test_backend_change_with_missing_package_escalates_to_full(self) -> None:
        self.write("backend/internal/a/a.go", "package a\n// changed\n")
        (self.root / "backend/internal/c/c.go").unlink()
        self.head = self.commit("change one package and remove another")
        graph = ("example.test/app", {"example.test/app/internal/a": set()})
        with mock.patch.object(validation_scope, "go_list_graph", return_value=graph):
            scope = self.classify()
        self.assertEqual("full", scope.profile)
        self.assertCountEqual(FULL_MATRIX_LANES, scope.lanes)

    def test_external_test_dependency_selects_the_real_package(self) -> None:
        self.write("backend/go.mod", "module example.test/app\n")
        self.write("backend/internal/c/a_test.go", 'package c_test\nimport _ "example.test/app/internal/a"\n')
        self.base = self.commit("add external test")
        self.write("backend/internal/a/a.go", "package a\n// changed\n")
        self.head = self.commit("change external test dependency")
        scope = self.classify()
        self.assertEqual("focused", scope.profile)
        self.assertEqual(("./internal/a", "./internal/b", "./internal/c"), scope.go_packages)

    def test_unknown_path_and_empty_diff_fail_closed_to_full(self) -> None:
        self.write("unexpected.bin", "unknown")
        self.head = self.commit("unknown")
        unknown = self.classify()
        self.assertEqual("full", unknown.profile)
        self.assertEqual(("unknown path",), unknown.reasons)
        self.head = self.base
        empty = self.classify()
        self.assertEqual("full", empty.profile)
        self.assertEqual(("empty diff",), empty.reasons)

    def test_release_candidate_branch_always_runs_full(self) -> None:
        self.write("docs/guide.md", "release docs")
        self.head = self.commit("release docs")
        scope = self.classify(branch="release/candidate")
        self.assertEqual("full", scope.profile)
        self.assertCountEqual(FULL_MATRIX_LANES, scope.lanes)

    def test_main_push_has_no_validation_lanes(self) -> None:
        self.write("docs/guide.md", "merged")
        self.head = self.commit("merged")
        scope = self.classify(branch="main", event="push")
        self.assertEqual("main", scope.profile)
        self.assertEqual((), scope.lanes)

    def test_frontend_related_selection_and_dynamic_import_fallback(self) -> None:
        self.write("frontend/src/view.ts", "export const view = 2;\n")
        self.head = self.commit("frontend")
        scope = self.classify()
        self.assertEqual("focused", scope.profile)
        self.assertEqual(("src/view.ts",), scope.frontend_files)
        self.assertFalse(scope.frontend_full)
        self.write("frontend/src/view.ts", "export const view = import('./lazy');\n")
        self.head = self.commit("dynamic frontend")
        scope = self.classify()
        self.assertTrue(scope.frontend_full)
        self.assertIn("dynamic or unreadable frontend import", scope.reasons)

    def test_non_go_backend_asset_escalates_to_full(self) -> None:
        self.write("backend/resources/runtime.json", "{}\n")
        self.head = self.commit("runtime asset")
        self.assertEqual("full", self.classify().profile)

    def test_candidate_only_source_change_selects_candidate_without_vue(self) -> None:
        self.write("frontend-react/src/view.tsx", "export const view = 1;\n")
        self.head = self.commit("candidate")
        scope = self.classify()
        self.assertEqual("focused", scope.profile)
        self.assertEqual(("src/view.tsx",), scope.frontend_react_files)
        self.assertEqual((), scope.frontend_files)
        self.assertFalse(scope.frontend_react_full)
        self.assertEqual({"repository-policy", "frontend", "frontend-security"}, set(scope.lanes))
        self.assertEqual((), scope.go_packages)
        self.write("frontend-react/src/App.tsx", "export const App = () => null;\n")
        self.head = self.commit("candidate entrypoint")
        self.assertTrue(self.classify().frontend_react_full)

    def test_candidate_lock_configuration_and_tooling_changes_escalate_to_full(self) -> None:
        for path in ("frontend-react/pnpm-lock.yaml", "frontend-react/package.json",
                     "frontend-react/e2e/playwright.config.ts", "frontend-migration.json",
                     "frontend-unit-crosswalk.json", "frontend-react/scripts/unitParity.mjs",
                     "frontend-react/scripts/unitParity.test.mjs",
                     "frontend-react/scripts/runUnitParity.mjs",
                     "frontend-react/scripts/runUnitParity.test.mjs",
                     "tools/frontend-migrate/schemas/frontend-unit-crosswalk.schema.json",
                     "tools/frontend-migrate/frontend_migrate/cli.py"):
            with self.subTest(path=path):
                self.git("reset", "--hard", self.base)
                self.write(path, "changed\n")
                self.head = self.commit(path)
                scope = self.classify()
                self.assertEqual("full", scope.profile)
                self.assertCountEqual(FULL_MATRIX_LANES, scope.lanes)
                self.assertTrue(scope.frontend_full)
                self.assertTrue(scope.frontend_react_full)

    def test_candidate_digest_round_trip_binds_react_fields(self) -> None:
        self.write("frontend-react/src/view.tsx", "export const view = 1;\n")
        self.head = self.commit("candidate")
        payload = self.classify().to_dict()
        self.assertEqual(payload, validation_scope.scope_from_dict(payload).to_dict())
        payload["frontend_react_files"] = []
        with self.assertRaisesRegex(validation_scope.ValidationScopeError, "digest mismatch"):
            validation_scope.scope_from_dict(payload)

    def test_finalization_precedes_candidate_classification(self) -> None:
        self.write("frontend-react/src/view.tsx", "export const view = 1;\n")
        self.head = self.commit("candidate")
        result = SimpleNamespace(paths=frozenset({"frontend-react/src/view.tsx"}),
                                 tag="v1.2.3+custom.009")
        with mock.patch.object(validation_scope.release_finalization, "classify", return_value=result):
            scope = self.classify(branch="release/finalize-1.2.3-custom.009")
        self.assertEqual("release-finalization", scope.profile)
        self.assertEqual(("repository-policy",), scope.lanes)
        self.assertEqual((), scope.frontend_react_files)
        self.assertFalse(scope.frontend_react_full)

    def test_scope_digest_is_stable_and_binds_changed_paths(self) -> None:
        self.write("docs/guide.md", "one")
        self.head = self.commit("one")
        first = self.classify()
        self.assertEqual(first.digest(), validation_scope.scope_from_dict(first.to_dict()).digest())
        self.write("docs/guide.md", "two")
        self.head = self.commit("two")
        second = self.classify()
        self.assertNotEqual(first.digest(), second.digest())

    def test_scope_parser_rejects_digest_tampering_and_invalid_sha(self) -> None:
        self.write("docs/guide.md", "one")
        self.head = self.commit("one")
        payload = self.classify().to_dict()
        payload["paths"].append("frontend/src/evil.ts")
        with self.assertRaisesRegex(validation_scope.ValidationScopeError, "digest mismatch"):
            validation_scope.scope_from_dict(payload)
        with self.assertRaisesRegex(validation_scope.ValidationScopeError, "exact 40-character"):
            validation_scope.classify(
                self.root, base="main", head=self.head, branch="feature/test",
                default_branch="main", event="pull_request",
            )

    def test_finalization_is_classified_before_release_candidate_prefix(self) -> None:
        self.write("docs/guide.md", "finalization")
        self.head = self.commit("finalization")
        result = SimpleNamespace(paths=frozenset({"UPSTREAM.md"}), tag="v1.2.3+custom.009")
        with mock.patch.object(validation_scope.release_finalization, "classify", return_value=result):
            scope = self.classify(branch="release/finalize-1.2.3-custom.009")
        self.assertEqual("release-finalization", scope.profile)
        self.assertEqual("v1.2.3+custom.009", scope.tag)
        self.assertEqual(("repository-policy",), scope.lanes)


if __name__ == "__main__":
    unittest.main()
