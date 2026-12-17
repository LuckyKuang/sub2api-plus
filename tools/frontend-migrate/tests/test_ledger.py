"""Durable ledger status, evidence, owner consistency, and mirror requirements."""

from frontend_migrate.common import MigrationError
from frontend_migrate.ledger import check_ledger, parse_ledger, parse_mirror
from tests.test_support import RepositoryCase


class LedgerTests(RepositoryCase):
    def ledger(self, rows):
        return self.write("docs/frontend-migration/ledger.md",
                          "# Ledger\n\n| Task | Status | Description | Evidence |\n| --- | --- | --- | --- |\n" + rows)

    def test_parsers_accept_durable_rows_and_reject_duplicate_ids(self):
        rows = "| 6.6 | complete | Keys | docs/evidence.md |\n"
        self.assertEqual(parse_ledger(rows)["6.6"]["status"], "complete")
        self.assertEqual(parse_mirror("- [x] 6.6 Keys\n- [ ] 6.7 Other")["6.6"]["status"], "complete")
        for parser, text in ((parse_ledger, rows + rows), (parse_mirror, "- [x] 6.6 A\n- [ ] 6.6 B")):
            with self.subTest(parser=parser.__name__), self.assertRaisesRegex(MigrationError, "duplicate"):
                parser(text)

    def test_complete_ported_success_and_missing_evidence_failure(self):
        ledger = self.ledger("| 6.6 | complete | Keys | docs/frontend-migration/keys-evidence.md |\n")
        self.ported_files()
        manifest = self.manifest([self.ported_entry()])
        self.assertEqual(check_ledger(self.root, ledger, manifest, require_complete=True), [])
        self.ledger("| 6.6 | complete | Keys | |\n")
        self.assertTrue(any("no evidence" in e for e in check_ledger(self.root, ledger, manifest)))

    def test_invalid_missing_owner_mixed_and_non_ported_complete_failures(self):
        ledger = self.ledger("| 6.6 | in-progress | Keys | docs/e.md |\n")
        self.ported_files()
        ported = self.manifest([self.ported_entry()])
        self.assertTrue(any("requires complete" in e for e in check_ledger(self.root, ledger, ported)))
        cases = [
            ("| 6.6 | done | Keys | docs/e.md |\n", ported, "invalid ledger status"),
            ("| 7.7 | pending | Other | |\n", ported, "ownerTask missing"),
            ("| 6.6 | complete | Keys | docs/e.md |\n", self.manifest(), "non-ported entry"),
            ("| 6.6 | complete | Keys | docs/e.md |\n",
             self.manifest([self.ported_entry(), self.entry("frontend/src/Other.vue")]), "mixed module statuses"),
        ]
        for index, (text, manifest, expected) in enumerate(cases):
            with self.subTest(expected=expected):
                path = self.write(f"ledger-{index}.md", text)
                self.assertTrue(any(expected in e for e in check_ledger(self.root, path, manifest)))

    def test_mirror_drift_missing_duplicate_corrupt_and_empty_ledger_are_reported(self):
        ledger = self.ledger("| 6.6 | pending | Keys | |\n")
        manifest = self.manifest()
        mirror = self.write("tasks.md", "- [x] 6.6 Keys\n")
        self.assertTrue(any("mirror status differs" in e for e in check_ledger(self.root, ledger, manifest, mirror_path=mirror)))
        self.write("tasks.md", "- [x] 6.6 Keys\n- [ ] 7.7 Other\n")
        self.assertTrue(any("task ID sets differ" in e for e in check_ledger(self.root, ledger, manifest, mirror_path=mirror)))
        for text in ("- [x] 6.6 Keys\n- [ ] 6.6 Keys\n", "not markdown"):
            self.write("tasks.md", text)
            self.assertTrue(check_ledger(self.root, ledger, manifest, mirror_path=self.root / "tasks.md"))
        self.assertTrue(any("no task rows" in e for e in check_ledger(self.root, self.ledger("empty"), manifest)))
        self.assertTrue(check_ledger(self.root, self.root / "missing.md", manifest))
