"""Inventory extraction requirements using only tracked temporary files."""

import json

from frontend_migrate.common import MigrationError
from frontend_migrate.inventory import (build_inventory, category, check_inventory,
                                        extract_routes, inventory_markdown, related_tests, scan_module)
from tests.test_support import RepositoryCase


class InventoryTests(RepositoryCase):
    def test_inventory_is_deterministic_and_excludes_untracked_missing_and_non_frontend(self):
        self.write("frontend/src/views/AdminView.vue", '<template><BaseDialog /></template>\n')
        self.write("frontend/src/utils/date.ts", 'import { x } from "@/api/x";\nfetch("/direct");\n')
        self.write("frontend/src/views/AdminView.spec.ts", "test\n")
        self.write("frontend/src/router/index.ts", "export default {};\n")
        self.commit()
        self.write("frontend/untracked.ts", "ignored")
        first = build_inventory(self.root)
        self.assertEqual(first, build_inventory(self.root))
        self.assertNotIn("frontend/untracked.ts", first["paths"])
        self.assertIn("frontend/src/utils/date.ts", first["categories"]["utils-constants-types"])
        self.assertEqual(first["modules"]["frontend/src/utils/date.ts"]["directRequests"], ["/direct"])
        self.assertEqual(first["vue"]["frontend/src/views/AdminView.vue"]["relatedTests"],
                         ["frontend/src/views/AdminView.spec.ts"])
        self.assertEqual(first["summary"]["frontend_tracked_files"], len(first["paths"]))
        self.assertIn("routes.md", inventory_markdown(first))
        (self.root / "frontend/src/utils/date.ts").unlink()
        with self.assertRaisesRegex(MigrationError, "tracked files missing"):
            build_inventory(self.root)

    def test_inventory_source_ref_ignores_non_frontend_evidence_commits(self):
        self.write("frontend/src/views/KeysView.vue", "<template />\n")
        frontend_head = self.commit("frontend inputs")
        self.write("docs/inventory.md", "evidence only\n")
        evidence_head = self.commit("evidence update")
        inventory = build_inventory(self.root)
        self.assertEqual(inventory["source"]["ref"], frontend_head)
        self.assertNotEqual(inventory["source"]["ref"], evidence_head)

    def test_historical_inventory_uses_git_blobs_and_rejects_non_utf8_text(self):
        self.write("frontend/src/utils/date.ts", "old\n")
        self.base = self.commit("old")
        self.write("frontend/src/utils/date.ts", "new\n")
        self.head = self.commit("new")
        historical = build_inventory(self.root, ref=self.base)
        self.assertEqual(historical["modules"]["frontend/src/utils/date.ts"]["directRequests"], [])
        self.assertEqual(historical["source"]["ref"], self.base)
        self.write("frontend/src/utils/date.ts", b"\xff")
        corrupt = self.commit("corrupt")
        with self.assertRaisesRegex(MigrationError, "non-UTF-8"):
            build_inventory(self.root, ref=corrupt)

    def test_inventory_check_reports_corrupt_duplicate_missing_extra_and_changed_evidence(self):
        actual = build_inventory(self.root)
        output = self.root / "inventory"
        output.mkdir()
        self.json("inventory/generated.json", actual)
        self.assertEqual(check_inventory(self.root, output), [])
        cases = [
            ({**actual, "paths": actual["paths"] + [actual["paths"][0]]}, "duplicate"),
            ({**actual, "paths": actual["paths"][1:]}, "missing"),
            ({**actual, "paths": actual["paths"] + ["frontend/extra.ts"]}, "extra"),
            ({**actual, "summary": {**actual["summary"], "vue_files_total": 999}}, "counts"),
            ({"paths": "not-an-array"}, "invalid inventory"),
        ]
        for value, expected in cases:
            with self.subTest(expected=expected):
                self.json("inventory/generated.json", value)
                self.assertTrue(any(expected in error for error in check_inventory(self.root, output)))
        self.write("inventory/generated.json", "{")
        self.assertTrue(check_inventory(self.root, output))

    def test_route_extraction_handles_aliases_redirects_nested_paths_and_dynamic_support(self):
        router = """export default [
          { path: '/', redirect: '/keys' },
          { path: '/keys', alias: '/api-keys', name: 'keys', component: () => import('@/views/user/KeysView.vue') },
          { path: '/old', redirect: { path: '/new' } },
        ];"""
        self.assertEqual([(r["path"], r["kind"], r["redirect"], r["alias"]) for r in
                          extract_routes({"frontend/src/router/index.ts": router})], [
            ("/", "redirect", "/keys", None),
            ("/keys", "alias", None, "/api-keys"),
            ("/old", "redirect", "/new", None),
        ])
        support = "export const selfPaths = { users: '@/views/admin/UsersView.vue', custom: './Custom.vue', ignored: 'x' };"
        routes = extract_routes({"frontend/src/router/adminSupport.ts": support})
        self.assertEqual([r["path"] for r in routes], ["/admin/support/users/:user_id/custom/:id",
                                                       "/admin/support/users/:user_id/users"])

    def test_dynamic_support_routes_ignore_non_router_admin_support_helpers(self):
        support = "export const selfPaths = { users: '@/views/admin/UsersView.vue' };"
        helper = "const adminSupportUrl = { url: '/admin/support/users/:user_id/url' };"
        fixture = "export const selfPaths = { url: '/admin/support/users/:user_id/url' };"
        routes = extract_routes({
            "frontend/src/utils/adminSupport.ts": support,
            "frontend/src/utils/adminSupportHelpers.ts": helper,
            "frontend/src/api/__tests__/adminSupportClient.spec.ts": fixture,
        })
        self.assertEqual([r["path"] for r in routes], ["/admin/support/users/:user_id/users"])

    def test_imports_dynamic_imports_and_related_test_boundaries(self):
        rows = scan_module("import '@/utils/a'; import {b} from './b.ts'; const c = () => import('../c.vue');",
                           "frontend/src/views/A.vue")["imports"]
        self.assertEqual([r["resolved"] for r in rows], ["frontend/src/utils/a", "frontend/src/views/b.ts",
                                                          "frontend/src/c.vue"])
        self.assertEqual(related_tests("frontend/src/views/KeysView.vue",
                                      ["frontend/src/views/KeysView.test.ts", "frontend/src/views/__tests__/KeysView.spec.ts"]),
                         ["frontend/src/views/KeysView.test.ts", "frontend/src/views/__tests__/KeysView.spec.ts"])
