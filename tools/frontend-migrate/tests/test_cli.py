"""CLI and compatibility entrypoint exit codes, outputs, and side-effect requirements."""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

from tests.test_support import RepositoryCase

TOOLS = Path(__file__).resolve().parents[1]


class CliTests(RepositoryCase):
    def test_inventory_creates_documents_once_and_check_reports_drift(self):
        output = self.root / "inventory"
        code, text, _ = self.cli("inventory", "--output", output)
        self.assertEqual(code, 0)
        self.assertTrue(json.loads(text)["ok"])
        self.assertTrue((output / "generated.json").is_file())
        code, text, _ = self.cli("inventory", "--check", output)
        self.assertEqual(code, 0)
        code, _, error = self.cli("inventory", "--output", output)
        self.assertEqual(code, 2)
        self.assertIn("refusing to overwrite", error)
        self.write("frontend/extra.ts", "x")
        self.git("add", "frontend/extra.ts")
        code, _, _ = self.cli("inventory", "--check", output)
        self.assertEqual(code, 1)

    def test_dossier_json_markdown_and_blocker_exit_codes(self):
        output = self.root / "dossier.json"
        self.assertEqual(self.cli("dossier", "--vue", "frontend/src/views/KeysView.vue", "--output", output)[0], 0)
        self.assertEqual(json.loads(output.read_text())["status"], "unverified")
        self.write("frontend/src/views/Bad.vue", "<template><Unknown /></template>")
        code, text, _ = self.cli("dossier", "--vue", "frontend/src/views/Bad.vue", "--output", output)
        self.assertEqual(code, 2)  # existing output is never overwritten
        bad = self.root / "bad.md"
        code, text, _ = self.cli("dossier", "--vue", "frontend/src/views/Bad.vue", "--output", bad)
        self.assertEqual(code, 1)
        self.assertIn("Unknown", text)
        self.assertTrue(bad.read_text().startswith("# Migration dossier"))
        self.assertEqual(self.cli("dossier", "--vue", "../escape.vue", "--output", self.root / "x.json")[0], 2)

    def test_scaffold_module_dry_run_and_legacy_default_write_never_overwrite(self):
        dossier = self.root / "dossier.json"
        self.cli("dossier", "--vue", "frontend/src/views/KeysView.vue", "--output", dossier)
        target = "frontend-react/src/features/keys"
        code, text, _ = self.cli("scaffold", "--dossier", dossier, "--target", target)
        self.assertEqual(code, 0)
        self.assertFalse(json.loads(text)["written"])
        self.assertFalse((self.root / target).exists())
        code, text, _ = self.cli("scaffold", "--dossier", dossier, "--target", target, "--write")
        self.assertEqual(code, 0)
        self.assertEqual(len(list((self.root / target).iterdir())), 3)
        self.assertEqual(self.cli("scaffold", "--dossier", dossier, "--target", target, "--write")[0], 2)

    def test_registry_manifest_and_contract_commands(self):
        code, _, _ = self.cli("registry", "--write")
        self.assertEqual(code, 0)
        self.assertEqual(self.cli("registry", "--write")[0], 2)
        manifest_path = self.root / "manifest.json"
        code, text, _ = self.cli("manifest", "--generate", "--path", manifest_path)
        self.assertEqual(code, 0)
        self.assertGreater(json.loads(text)["entries"], 0)
        self.assertEqual(self.cli("manifest", "--path", manifest_path)[0], 0)
        contract_path = self.root / "contract.json"
        code, text, _ = self.cli("contract", "frontend/src/views/KeysView.vue", "--write-target", contract_path)
        self.assertEqual(code, 2)  # Vue SFC codemods are refused before any write
        self.assertFalse(contract_path.exists())
        self.assertEqual(self.cli("contract", "../outside.ts")[0], 2)
        self.assertEqual(self.cli("manifest", "--path", manifest_path, "--unmapped-base", self.base)[0], 2)

    def test_parity_ledger_and_invalid_json_return_documented_codes(self):
        manifest = self.root / "manifest.json"
        self.json("manifest.json", self.manifest())
        ledger = self.write("ledger.md", "| 6.6 | pending | Keys | |\n")
        self.assertEqual(self.cli("parity", "--manifest", manifest)[0], 1)
        self.assertEqual(self.cli("ledger", "--ledger", ledger, "--manifest", manifest)[0], 0)
        self.write("manifest.json", "{")
        for args in (("parity", "--manifest", manifest), ("ledger", "--ledger", ledger, "--manifest", manifest),
                     ("delta", "--path", manifest)):
            with self.subTest(args=args):
                code, _, error = self.cli(*args)
                self.assertEqual(code, 2)
                self.assertIn("invalid JSON", error)

    def test_documented_compatibility_scripts_forward_arguments_and_exit_codes(self):
        scripts = [("dossier.py", ["dossier", "--vue", "frontend/src/views/KeysView.vue", "--output", str(self.root / "d.json")], 0),
                   ("manifest.py", ["manifest", "--generate"], 0),
                   ("parity_check.py", ["parity", "--manifest", str(self.root / "missing.json")], 2),
                   ("ledger_check.py", ["ledger", "--ledger", str(self.root / "missing.md"), "--manifest", str(self.root / "missing.json")], 2),
                   ("upstream_delta.py", ["delta", "--base", self.base, "--head", self.base, "--output", str(self.root / "delta.json")], 0)]
        for script, args, expected in scripts:
            with self.subTest(script=script):
                result = subprocess.run([sys.executable, str(TOOLS / script), *args[1:]],
                                        cwd=self.root, capture_output=True, text=True)
                self.assertEqual(result.returncode, expected, result.stderr)

    def test_compatibility_scripts_accept_global_root_and_json_from_another_directory(self):
        with tempfile.TemporaryDirectory() as outside:
            output = self.root / "delta.json"
            result = subprocess.run(
                [sys.executable, str(TOOLS / "upstream_delta.py"), "--root", str(self.root), "--json",
                 "--base", self.base, "--head", self.base, "--output", str(output)],
                cwd=outside, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["files"], [])
            self.assertTrue(output.is_file())
