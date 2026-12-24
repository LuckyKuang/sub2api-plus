"""Requirement tests for the checked-in schemas and their supported validator subset."""

import tempfile
import unittest
from pathlib import Path

from frontend_migrate.common import MigrationError
from frontend_migrate.manifest import SCHEMAS, delta_validator, manifest_validator
from frontend_migrate.schema import Validator, schema_errors, validate


class SchemaTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def schema(self, value):
        path = self.root / "schema.json"
        import json
        path.write_text(json.dumps(value))
        return path

    def test_checked_in_schemas_accept_examples_and_reject_corrupt_documents(self):
        for validator, example in ((manifest_validator(), "frontend-migration.example.json"),
                                   (delta_validator(), "upstream-frontend-delta.example.json")):
            import json
            with self.subTest(schema=example):
                document = json.loads((SCHEMAS / example).read_text())
                self.assertEqual(validator.check(document), [])
                self.assertTrue(validator.check([]))
                self.assertTrue(validator.check({**document, "unexpected": True}))
                self.assertTrue(validator.check({**document, "version": 2}))

    def test_manifest_conditionals_cover_skipped_ported_and_required_targets(self):
        base = {"vue": "frontend/src/a.ts", "react": "frontend-react/src/a.ts",
                "ownerTask": "1.1", "status": "pending"}
        validator = manifest_validator()
        self.assertTrue(validator.check({}))
        skipped = {"vue": base["vue"], "ownerTask": "1.1", "status": "skipped",
                   "skipReason": "Not owned by this product.", "evidence": ["docs/evidence.md"]}
        self.assertEqual(validator.check(self.document([skipped])), [])
        self.assertTrue(validator.check(self.document([{**skipped, "react": base["react"]}])))
        self.assertTrue(validator.check(self.document([{k: v for k, v in skipped.items() if k != "evidence"}])))
        ported = {**base, "status": "ported", "routes": [], "api": [], "i18n": [], "storage": [],
                  "tests": ["frontend-react/src/a.test.ts"], "evidence": ["docs/evidence.md"]}
        self.assertEqual(validator.check(self.document([ported])), [])
        self.assertTrue(validator.check(self.document([{**ported, "skipReason": "not allowed"}])))
        for field in ("react", "routes", "api", "i18n", "storage", "tests", "evidence"):
            with self.subTest(missing=field):
                self.assertTrue(validator.check(self.document([{k: v for k, v in ported.items() if k != field}])))

    def test_delta_conditionals_require_evidence_and_exclusive_recovery_mode(self):
        row = {"path": "frontend/src/a.ts", "changeType": "modified", "classification": "contract",
               "risk": "medium", "status": "pending"}
        validator = delta_validator()
        self.assertEqual(validator.check(self.document([row])), [])
        self.assertEqual(validator.check(self.document([{**row, "classification": "locale"}])), [])
        self.assertTrue(validator.check(self.document([{**row, "reactTargets": ["../escape"]}])))
        self.assertTrue(validator.check(self.document([{**row, "status": "skipped"}])))
        migrated = {**row, "status": "migrated", "tests": ["frontend-react/src/a.test.ts"],
                    "reactTargets": ["frontend-react/src/a.ts"]}
        self.assertEqual(validator.check(self.document([migrated])), [])
        self.assertTrue(validator.check(self.document([{**migrated, "removedPaths": ["frontend/src/a.ts"]}])))
        self.assertTrue(validator.check(self.document([{**row, "changeType": "added", "status": "migrated",
                                                       "tests": migrated["tests"], "removedPaths": ["frontend/src/a.ts"]}])))

    def test_validator_keywords_and_type_boundaries(self):
        schema = {"type": "object", "required": ["value"], "additionalProperties": False,
                  "properties": {"value": {"type": "array", "minItems": 1, "uniqueItems": True,
                                           "items": {"type": "integer", "minimum": 0}}}}
        # minimum is intentionally unsupported: schema extensions must fail closed.
        with self.assertRaisesRegex(MigrationError, "unsupported schema keywords"):
            Validator(self.schema(schema))
        del schema["properties"]["value"]["items"]["minimum"]
        self.assertEqual(validate({"value": [1]}, schema), [])
        self.assertTrue(validate({"value": []}, schema))
        self.assertTrue(validate({"value": [1, 1]}, schema))
        self.assertTrue(validate({"value": [True]}, schema))
        self.assertTrue(validate({"value": [1], "extra": 1}, schema))
        self.assertTrue(validate({}, schema))
        self.assertEqual(validate(None, True), [])
        self.assertTrue(validate(None, False))
        with self.assertRaisesRegex(MigrationError, "external"):
            validate({}, {"$ref": "https://example.invalid/schema"})

    def test_schema_loader_rejects_invalid_json_and_unsupported_keywords(self):
        path = self.root / "schema.json"
        path.write_text("{")
        with self.assertRaisesRegex(MigrationError, "invalid JSON"):
            schema_errors({}, path)
        path.write_text('{"type": "string", "format": "email"}')
        with self.assertRaisesRegex(MigrationError, "unsupported"):
            schema_errors("x", path)

    def document(self, entries):
        return {"version": 1, "plusBaseline": "a" * 40, "upstreamBaseline": "b" * 40,
                "entries": entries} if entries is None or "vue" in entries[0] else {
                    "version": 1, "base": "a" * 40, "head": "b" * 40,
                    "repository": "Wei-Shaw/sub2api", "files": entries}
