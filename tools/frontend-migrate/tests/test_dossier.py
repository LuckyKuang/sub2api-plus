"""Dossier and unverified scaffold requirements on synthetic Vue inputs."""

import json

from frontend_migrate.common import MigrationError
from frontend_migrate.dossier import build_dossier, dossier_markdown, scaffold
from tests.test_support import RepositoryCase


class DossierTests(RepositoryCase):
    def test_dossier_success_is_deterministic_and_includes_route_tests_and_blockers(self):
        self.write("frontend/src/router/index.ts", "{ path: '/keys', component: () => import('@/views/KeysView.vue') }")
        self.write("frontend/src/views/KeysView.spec.ts", "test")
        self.write("frontend/src/views/KeysView.vue", """<template><UnknownThing v-unknown /></template>
<script setup>import api from '@/api/keys'; const n = ref(1);</script>""")
        self.commit()
        first = build_dossier(self.root, "frontend/src/views/KeysView.vue")
        self.assertEqual(first, build_dossier(self.root, "frontend/src/views/KeysView.vue"))
        self.assertEqual(first["routes"][0]["path"], "/keys")
        self.assertEqual(first["tests"], ["frontend/src/views/KeysView.spec.ts"])
        self.assertIn("unmapped blocked: UnknownThing", first["blockers"])
        self.assertIn("unmapped blocked: unknown", first["blockers"])
        self.assertEqual(first["status"], "unverified")
        self.assertFalse(first["automaticMigration"])
        self.assertIn("Required behavior checklist", dossier_markdown(first))

    def test_untracked_and_malformed_dossiers_preserve_findings_and_reject_non_vue(self):
        self.write("frontend/src/views/Untracked.vue", "<template><BaseDialog /></template>")
        data = build_dossier(self.root, "frontend/src/views/Untracked.vue", tests=["frontend/evidence.spec.ts"])
        self.assertEqual(data["tests"], ["frontend/evidence.spec.ts"])
        self.assertEqual(data["blockers"], [])
        self.write("frontend/src/views/Bad.vue", "<template><div></template>")
        bad = build_dossier(self.root, "frontend/src/views/Bad.vue", tests=["test.ts"])
        self.assertFalse(bad["parse"]["valid"])
        self.assertTrue(bad["blockers"])
        self.assertEqual(bad["blocks"][0]["content"], "<div>")
        for path in ("frontend/src/a.ts", "../escape.vue", "frontend/missing.vue"):
            with self.subTest(path=path), self.assertRaises(MigrationError):
                build_dossier(self.root, path, tests=["test.ts"])

    def test_dossier_does_not_depend_on_unrelated_tracked_files_existing(self):
        (self.root / "frontend/src/router/index.ts").unlink()
        data = build_dossier(self.root, "frontend/src/views/KeysView.vue", tests=["test.ts"])
        self.assertEqual(data["api"], [])

    def test_scaffold_dry_files_refuse_blockers_traversal_and_existing_targets(self):
        data = build_dossier(self.root, "frontend/src/views/KeysView.vue", tests=["test.ts"])
        files = scaffold(data, self.root, "frontend-react/src/features/keys")
        self.assertEqual(set(files), {"frontend-react/src/features/keys/KeysPage.tsx",
                                     "frontend-react/src/features/keys/BEHAVIOR_CHECKLIST.md",
                                     "frontend-react/src/features/keys/migration-status.json"})
        self.assertIn("UNVERIFIED", files["frontend-react/src/features/keys/KeysPage.tsx"])
        self.assertEqual(json.loads(files["frontend-react/src/features/keys/migration-status.json"])["status"], "unverified")
        self.assertFalse((self.root / "frontend-react").exists())
        for bad in ({**data, "blockers": ["blocked"]}, {**data, "parse": {"valid": False}}, {}, []):
            with self.subTest(bad=bad), self.assertRaises(MigrationError):
                scaffold(bad, self.root, "frontend-react/src/new")
        (self.root / "frontend-react/src/features/keys").mkdir(parents=True)
        for target in ("../escape", "/absolute", "frontend-react/src/features/keys"):
            with self.subTest(target=target), self.assertRaises(MigrationError):
                scaffold(data, self.root, target)
        with self.assertRaisesRegex(MigrationError, "target already exists"):
            scaffold(data, self.root, "frontend-react/src/features/keys")
