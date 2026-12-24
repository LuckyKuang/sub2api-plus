"""Manifest generation, schema conditionals, file evidence, coverage, and traversal requirements."""

from frontend_migrate.common import MigrationError
from frontend_migrate.git import Git
from frontend_migrate.manifest import generate_manifest, unmapped_changes, validate_manifest
from tests.test_support import RepositoryCase


class ManifestTests(RepositoryCase):
    def test_generation_creates_pending_entries_with_resolved_baselines_and_no_writes(self):
        document = generate_manifest(self.root, "HEAD", self.base)
        self.assertEqual(document["plusBaseline"], self.base)
        self.assertEqual(len(document["entries"]), len(validate_sources(self.root)))
        self.assertTrue(all(e["status"] == "pending" for e in document["entries"]))
        self.assertTrue(all(e["react"].startswith("frontend-react/") for e in document["entries"]))
        self.assertFalse((self.root / "frontend-react").exists())
        self.assertEqual(validate_manifest(self.root, document), [])
        with self.assertRaises(MigrationError):
            generate_manifest(self.root, "missing", self.base)

    def test_generation_and_historical_coverage_use_only_vue_sources(self):
        self.write("frontend-react/src/existing.ts", "export {};\n")
        self.commit()
        document = generate_manifest(self.root, "HEAD", self.base)
        sources = [entry["vue"] for entry in document["entries"]]
        self.assertTrue(sources)
        self.assertTrue(all(source.startswith("frontend/") for source in sources))
        self.assertNotIn("frontend-react/src/existing.ts", sources)
        self.assertEqual(validate_manifest(self.root, document, historical_paths=Git(self.root).tracked()), [])

    def test_validation_accepts_pending_and_ported_and_requires_complete_on_request(self):
        pending = self.manifest()
        self.assertEqual(validate_manifest(self.root, pending), [])
        self.assertTrue(validate_manifest(self.root, pending, require_complete=True))
        self.ported_files()
        ported = self.manifest([self.ported_entry()])
        self.assertEqual(validate_manifest(self.root, ported, require_complete=True), [])
        for field in ("react", "tests", "evidence"):
            entry = self.ported_entry()
            del entry[field]
            with self.subTest(missing=field):
                self.assertTrue(validate_manifest(self.root, self.manifest([entry])))
        (self.root / "frontend-react/src/__tests__/KeysPage.spec.tsx").unlink()
        self.assertTrue(validate_manifest(self.root, ported))

    def test_skipped_requires_reason_and_evidence_but_not_existing_evidence_file(self):
        skipped = self.entry(status="skipped", skipReason="Owned by another product.",
                             evidence=["docs/not-created-in-fixture.md"])
        del skipped["react"]
        self.assertEqual(validate_manifest(self.root, self.manifest([skipped])), [])
        for values in ({"skipReason": "", "evidence": ["docs/e.md"]},
                       {"skipReason": "reason", "evidence": []},
                       {"react": "frontend-react/a.ts", "skipReason": "reason", "evidence": ["docs/e.md"]}):
            entry = {k: v for k, v in skipped.items() if k not in values}
            entry.update(values)
            with self.subTest(values=values):
                self.assertTrue(validate_manifest(self.root, self.manifest([entry])))

    def test_duplicate_missing_extra_and_unsafe_paths_fail_without_side_effects(self):
        self.assertTrue(any("duplicate" in e for e in validate_manifest(self.root,
                                                                       self.manifest([self.entry(), self.entry()]))))
        historical = validate_sources(self.root)
        self.assertTrue(any("unmapped historical" in e for e in validate_manifest(self.root, self.manifest([],), historical_paths=historical)))
        self.assertTrue(any("not in frozen inventory" in e for e in validate_manifest(
            self.root, self.manifest([self.entry("frontend/src/Other.vue")]), historical_paths=historical)))
        for path in ("frontend-react/../escape.ts", "/absolute.ts", "frontend-react//a.ts"):
            with self.subTest(path=path):
                self.assertTrue(validate_manifest(self.root, self.manifest([self.entry(react=path)])))
        self.assertFalse((self.root / "frontend-react").exists())

    def test_unmapped_gate_detects_added_deleted_missing_duplicate_and_stale_base(self):
        self.write("frontend/src/views/AddedView.vue", "<template />")
        head = self.commit("add")
        self.assertTrue(any("no unique mapping" in e for e in unmapped_changes(self.root, self.manifest(), self.base, head)))
        manifest = self.manifest([self.entry(), self.entry("frontend/src/views/AddedView.vue")])
        self.assertEqual(unmapped_changes(self.root, manifest, self.base, head), [])
        self.assertTrue(unmapped_changes(self.root, self.manifest([self.entry()]), "HEAD^", head))
        (self.root / "frontend/src/views/KeysView.vue").unlink()
        deletion = self.commit("delete")
        errors = unmapped_changes(self.root, self.manifest([self.entry("frontend/src/views/AddedView.vue")]), head, deletion)
        self.assertTrue(any("deleted Vue input" in e for e in errors), errors)


def validate_sources(root):
    from frontend_migrate.git import Git
    return Git(root).tracked()
