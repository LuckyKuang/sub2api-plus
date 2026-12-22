"""Contract extraction and guarded codemod requirements."""

from frontend_migrate.common import MigrationError
from frontend_migrate.contracts import classify, codemod, extract_contracts, transform_source
from tests.test_support import RepositoryCase


class ContractTests(RepositoryCase):
    def test_classification_and_extraction_cover_public_contract_categories(self):
        cases = {"frontend/src/api/keys.ts": "contract", "frontend/src/types/a.ts": "pure-logic",
                 "frontend/src/locales/en/keys.ts": "locale", "frontend/src/views/A.vue": "page",
                 "frontend/src/components/A.vue": "component", "frontend/src/A.spec.ts": "test",
                 "frontend/src/logo.svg": "asset", "frontend/package.json": "config",
                 "frontend/src/other.ts": "component"}
        for path, expected in cases.items():
            with self.subTest(path=path):
                self.assertEqual(classify(path), expected)
        text = """export interface User { id: number }
export type ID = string;
export const API_KEY = 'x';
export async function load() {}
import { x } from './x'; const lazy = () => import('./lazy');
const endpoint = `/api/users/${id}`;"""
        data = extract_contracts(text, "frontend/src/api/keys.ts")
        self.assertEqual(data["exports"], ["API_KEY", "ID", "User", "load"])
        self.assertEqual(data["types"], ["ID", "User"])
        self.assertEqual(data["constants"], ["API_KEY"])
        self.assertEqual(data["functions"], ["load"])
        self.assertEqual(data["endpoints"], ["/api/users/${id}"])
        self.assertCountEqual(data["imports"], ["./x", "./lazy"])
        self.assertEqual(extract_contracts("x", "frontend/README.md")["exports"], [])

    def test_codemod_copies_eligible_content_with_explicit_warnings_and_no_side_effects(self):
        source = "export const KEY = 'a';\n"
        self.write("frontend/src/utils/keys.ts", source)
        result = codemod(self.root, "frontend/src/utils/keys.ts", "frontend-react/src/utils/keys.ts")
        self.assertEqual(result["content"], source)
        self.assertEqual(result["warnings"], [])
        self.assertFalse((self.root / result["target"]).exists())

    def test_codemod_refuses_runtime_component_and_ineligible_inputs(self):
        cases = [
            ("frontend/src/views/A.vue", "<template />", "not permitted"),
            ("frontend/src/utils/a.ts", "import { ref } from 'vue';", "Vue runtime"),
            ("frontend/src/utils/a.ts", "const n = ref(1);", "reactive/lifecycle"),
            ("frontend/src/utils/a.ts", "import A from './A.vue';", "Vue component"),
            ("frontend/src/a.ts", "export const x = 1;", "not permitted"),
        ]
        for path, source, expected in cases:
            with self.subTest(expected=expected, path=path), self.assertRaisesRegex(MigrationError, expected):
                transform_source(path, source)
        self.write("frontend/src/utils/a.ts", "export const x = 1;")
        self.write("frontend-react/src/utils/a.ts", "keep")
        with self.assertRaisesRegex(MigrationError, "refusing to overwrite"):
            codemod(self.root, "frontend/src/utils/a.ts", "frontend-react/src/utils/a.ts")
        self.assertEqual((self.root / "frontend-react/src/utils/a.ts").read_text(), "keep")
        with self.assertRaises(MigrationError):
            codemod(self.root, "../outside.ts", "frontend-react/src/a.ts")
