"""Trusted Git-pair delta generation, stale evidence, renames, and recovery requirements."""

from frontend_migrate.delta import apply_manifest_mappings, build_delta, validate_delta
from tests.test_support import RepositoryCase


class DeltaTests(RepositoryCase):
    def test_build_classifies_all_operation_types_and_rename_expansion(self):
        self.write("frontend/src/api/old.ts", "old")
        self.base = self.commit("old")
        self.git("mv", "frontend/src/api/old.ts", "frontend/src/api/new.ts")
        self.write("frontend/src/views/NewView.vue", "<template />")
        self.write("frontend/src/logo.svg", "<svg />")
        head = self.commit("changes")
        delta = build_delta(self.root, self.base, head)
        rows = {r["path"]: r for r in delta["files"]}
        self.assertEqual(rows["frontend/src/api/old.ts"]["changeType"], "deleted")
        self.assertEqual(rows["frontend/src/api/new.ts"]["changeType"], "added")
        self.assertEqual(rows["frontend/src/api/new.ts"]["classification"], "contract")
        self.assertEqual(rows["frontend/src/views/NewView.vue"]["risk"], "high")
        self.assertEqual(rows["frontend/src/logo.svg"]["risk"], "low")
        self.assertTrue(all(r["status"] == "pending" for r in delta["files"]))
        self.assertEqual(delta["base"], self.base)
        self.assertEqual(delta["head"], head)
        self.assertEqual(build_delta(self.root, head, head)["files"], [])

    def test_validation_accepts_migrated_and_skipped_but_rejects_pending_when_complete(self):
        self.write("frontend/src/api/keys.ts", "export const KEY = 'a';\n")
        head = self.commit("change")
        delta = build_delta(self.root, self.base, head)
        self.assertTrue(any("pending" in e for e in validate_delta(self.root, delta)))
        self.assertEqual(validate_delta(self.root, delta, require_complete=False), [])
        self.ported_files()
        row = {**delta["files"][0], "status": "migrated",
               "reactTargets": ["frontend-react/src/KeysPage.tsx"],
               "tests": ["frontend-react/src/__tests__/KeysPage.spec.tsx"]}
        self.assertEqual(validate_delta(self.root, {**delta, "files": [row]}), [])
        skipped = {k: v for k, v in delta["files"][0].items()}
        skipped.update(status="skipped", skipReason="Conflicts with Plus security boundary.")
        self.assertEqual(validate_delta(self.root, {**delta, "files": [skipped]}), [])
        skipped["skipReason"] = "weak"
        self.assertTrue(any("not descriptive" in e for e in validate_delta(self.root, {**delta, "files": [skipped]})))

    def test_validation_rejects_duplicates_missing_extra_substituted_stale_and_corrupt_rows(self):
        self.write("frontend/src/api/keys.ts", "export const KEY = 'a';\n")
        head = self.commit("add contract")
        delta = build_delta(self.root, self.base, head)
        row = {"path": "frontend/src/views/KeysView.vue", "changeType": "added",
               "classification": "page", "risk": "high", "status": "pending"}
        corrupt = {**delta, "files": [row, row]}
        self.assertTrue(any("duplicate" in e for e in validate_delta(self.root, corrupt)))
        for document in ([], {**delta, "base": "b" * 40}, {**delta, "head": "b" * 40},
                         {**delta, "files": [{"path": "frontend/src/other.ts"}]},
                         {**delta, "repository": "untrusted/fork"}):
            with self.subTest(document=document):
                self.assertTrue(validate_delta(self.root, document))
        self.assertTrue(any("stale/substituted" in e for e in validate_delta(
            self.root, delta, base=head)))
        self.assertTrue(validate_delta(self.root, delta, repository="untrusted/fork"))

    def test_deletion_recovery_requires_removed_target_absent_and_test_surviving(self):
        (self.root / "frontend/src/views/KeysView.vue").unlink()
        head = self.commit("delete source")
        delta = build_delta(self.root, self.base, head)
        row = {**delta["files"][0], "status": "migrated", "removedPaths": ["frontend-react/src/KeysPage.tsx"],
               "tests": ["frontend-react/src/__tests__/KeysPage.spec.tsx"]}
        self.write("frontend-react/src/KeysPage.tsx", "exists")
        self.write("frontend-react/src/__tests__/KeysPage.spec.tsx", "test")
        self.assertEqual(validate_delta(self.root, {**delta, "files": [row]}), [])
        for removed, tests in (("frontend/src/router/index.ts", ["frontend-react/src/__tests__/KeysPage.spec.tsx"]),
                               ("frontend-react/src/KeysPage.tsx", ["frontend-react/missing.spec.ts"])):
            changed = {**row, "removedPaths": [removed], "tests": tests}
            with self.subTest(removed=removed, tests=tests):
                self.assertTrue(validate_delta(self.root, {**delta, "files": [changed]}))

    def test_manifest_mapping_is_non_mutating_and_preserves_pending_status(self):
        self.write("frontend/src/api/keys.ts", "x")
        head = self.commit("add")
        delta = build_delta(self.root, self.base, head)
        manifest = self.manifest([self.entry("frontend/src/api/keys.ts", tests=["frontend-react/a.test.ts"],
                                             relatedTargets=["frontend-react/a2.ts"])])
        mapped = apply_manifest_mappings(delta, manifest)
        self.assertEqual(mapped["files"][0]["status"], "pending")
        self.assertEqual(mapped["files"][0]["reactTargets"],
                         ["frontend-react/a2.ts", "frontend-react/src/KeysPage.tsx"])
        self.assertEqual(mapped["files"][0]["tests"], ["frontend-react/a.test.ts"])
        self.assertNotIn("reactTargets", delta["files"][0])
