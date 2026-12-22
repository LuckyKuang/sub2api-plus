"""Static parity requirements for routes, API, locale, storage, and completeness gates."""

from frontend_migrate.common import MigrationError
from frontend_migrate.git import Git
from frontend_migrate.parity import compare_contracts, parity_check
from tests.test_support import RepositoryCase


class ParityTests(RepositoryCase):
    def test_parity_success_normalizes_parameters_aliases_support_and_contract_constants(self):
        self.write("frontend/src/views/KeysView.vue", "<template />")
        self.write("frontend/src/router/index.ts", """{ path: '/keys/:id', alias: '/legacy/:key', component: () => import('@/views/KeysView.vue') }""")
        self.write("frontend/src/router/adminSupport.ts", "export const selfPaths = { users: '@/views/UsersView.vue' };")
        self.write("frontend/src/api/keys.ts", "const BASE = '/api'; fetch(`${BASE}/keys/${id}`); apiClient.get(URL); const URL = '/api/url';")
        self.write("frontend/src/locales/en/keys.json", '{"title":"Keys","nested":{"empty":""}}')
        self.write("frontend/src/views/KeysView.vue", "<script>localStorage.getItem('columns');</script><template />")
        self.write("frontend/src/views/Ignored.spec.ts", "fetch('/test-only');")
        self.write("frontend/src/layout-tests/Ignored.vue", "<script>localStorage.getItem('fixture-only');</script>")
        self.write("frontend-react/src/router/index.tsx", "route('/keys/:key'); <Route path='/legacy/:id' />; route(`/admin/support/users/:user_id/users`);")
        self.write("frontend-react/src/api/keys.ts", "const URL = '/api/url'; fetch('/api/keys/:param'); apiClient.get(URL);")
        self.write("frontend-react/src/locales/en/keys.json", '{"title":"Keys","nested":{"empty":"translated"}}')
        self.write("frontend-react/src/KeysPage.tsx", "localStorage.getItem('columns'); export default () => <main />;")
        self.write("frontend-react/src/views/Ignored.spec.ts", "fetch('/test-only');")
        self.commit()
        entries = [self.entry(source=source, status="ported", routes=[], api=[], i18n=[], storage=[],
                              tests=["frontend-react/src/__tests__/KeysPage.spec.tsx"],
                              evidence=["docs/frontend-migration/keys-evidence.md"])
                   for source in Git(self.root).tracked()
                   if source.startswith("frontend/")]
        manifest = self.manifest(entries)
        self.ported_files()
        self.json("frontend-migration.json", manifest)
        result = parity_check(self.root, self.root / "frontend-migration.json", require_complete=True)
        self.assertEqual(result["errors"], [], result)
        self.assertEqual(result["status"], "pass")
        self.assertTrue(all(check["pass"] for check in result["checks"].values()))

    def test_parity_reports_missing_and_extra_values_and_deleted_targets(self):
        self.write("frontend/src/api/keys.ts", "fetch('/api/keys');")
        self.write("frontend-react/src/api/keys.ts", "fetch('/api/extra');")
        self.write("frontend-react/src/deleted.ts", "export {};")
        self.commit()
        (self.root / "frontend-react/src/deleted.ts").unlink()
        result = compare_contracts(self.root)
        self.assertIn("missing React tracked file: frontend-react/src/deleted.ts", result["errors"])
        self.assertEqual(result["checks"]["api"]["missing"], ["/api/keys"])
        self.assertEqual(result["checks"]["api"]["extra"], ["/api/extra"])
        self.assertEqual(result["status"], "fail")

    def test_incomplete_and_invalid_manifests_fail_without_weakening_comparison(self):
        self.json("frontend-migration.json", self.manifest())
        with self.assertRaisesRegex(MigrationError, "incomplete"):
            compare_contracts(self.root, entries=[self.entry()], require_complete=True)
        result = parity_check(self.root, self.root / "frontend-migration.json", require_complete=True)
        self.assertEqual(result["status"], "fail")
        self.assertTrue(any("incomplete" in error for error in result["errors"]))
        self.json("frontend-migration.json", [])
        result = parity_check(self.root, self.root / "frontend-migration.json")
        self.assertTrue(result["errors"][0].startswith("invalid manifest"))
        self.write("frontend-migration.json", "{")
        with self.assertRaises(MigrationError):
            parity_check(self.root, self.root / "frontend-migration.json")

    def test_prefixes_support_cutover_and_empty_contracts_pass_at_boundary(self):
        self.write("legacy-vue/a.ts", "export {};")
        self.write("current-react/a.ts", "export {};")
        self.commit()
        result = compare_contracts(self.root, vue_prefix="legacy-vue", react_prefix="current-react")
        self.assertEqual(result["errors"], [])
        self.assertTrue(all(check["pass"] for check in result["checks"].values()))
