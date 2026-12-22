"""Mapping registry requirements: deterministic targets, unknown blockers, and overwrite refusal."""

import json

from frontend_migrate.common import MigrationError
from frontend_migrate.mappings import kebab, load_registry, map_items, normalize, registry, write_registry
from tests.test_support import RepositoryCase


class MappingTests(RepositoryCase):
    def test_names_match_pascal_kebab_path_basename_and_unknowns_block(self):
        names = ["BaseDialog", "base-dialog", "@/components/BaseDialog.vue", "shared/base-dialog.vue", "UnknownThing"]
        rows = map_items(names, "components")
        self.assertEqual([row["target"] for row in rows[:-1]], ["shared/Dialog"] * 4)
        self.assertEqual(rows[-1], {"input": "UnknownThing", "target": None, "kind": "blocked"})
        self.assertEqual(map_items(["BaseDialog"], "components", registry())[0]["kind"], "mapped")
        self.assertEqual(kebab("HTTPClient"), "http-client")
        self.assertEqual(normalize("@/components/BaseDialog.vue"), "BaseDialog")

    def test_registry_round_trip_is_versioned_and_rejects_corrupt_shapes(self):
        paths = write_registry(self.root)
        self.assertEqual(json.loads((self.root / paths[0]).read_text()), registry())
        with self.assertRaisesRegex(MigrationError, "refusing to overwrite"):
            write_registry(self.root)
        self.assertEqual(load_registry(self.root / paths[0]), registry())
        for value in ({}, {**registry(), "version": 2}, {**registry(), "stores": []},
                      {**registry(), "components": []}):
            with self.subTest(value=value):
                self.json("registry.json", value)
                with self.assertRaises(MigrationError):
                    load_registry(self.root / "registry.json")
        self.write("registry.json", "{")
        with self.assertRaisesRegex(MigrationError, "invalid registry"):
            load_registry(self.root / "registry.json")
