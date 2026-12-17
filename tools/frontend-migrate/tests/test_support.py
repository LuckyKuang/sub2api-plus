"""Shared temporary Git fixtures; no test touches the live worktree."""

import contextlib
import io
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from frontend_migrate.cli import main

SHA = "a" * 40


class RepositoryCase(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.git("init", "--quiet")
        self.git("config", "user.name", "Migration Tests")
        self.git("config", "user.email", "migration@example.invalid")
        self.git("config", "commit.gpgsign", "false")
        self.write("frontend/src/views/KeysView.vue", '<template><div /></template>\n<script setup lang="ts"></script>\n')
        self.write("frontend/src/router/index.ts", "export default {};\n")
        self.base = self.commit("base")

    def git(self, *args, check=True):
        result = subprocess.run(["git", *args], cwd=self.root, capture_output=True,
                                text=True, encoding="utf-8", check=False,
                                env={**os.environ, "GIT_CONFIG_NOSYSTEM": "1"})
        if check and result.returncode:
            self.fail(f"git {args}: {result.stderr}")
        return result.stdout.strip()

    def write(self, path, content):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(content, bytes):
            target.write_bytes(content)
        else:
            target.write_text(content, encoding="utf-8", newline="\n")
        return target

    def json(self, path, value):
        return self.write(path, json.dumps(value, indent=2) + "\n")

    def commit(self, message="fixture"):
        self.git("add", "--all")
        self.git("commit", "--quiet", "-m", message)
        return self.git("rev-parse", "HEAD")

    def cli(self, *args):
        output, error = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(error):
            code = main(["--root", str(self.root), "--json", *map(str, args)])
        return code, output.getvalue(), error.getvalue()

    def entry(self, source="frontend/src/views/KeysView.vue", status="pending", **values):
        entry = {"vue": source, "react": "frontend-react/src/KeysPage.tsx",
                 "ownerTask": "6.6", "status": status}
        entry.update(values)
        return entry

    def manifest(self, entries=None, **values):
        return {"version": 1, "plusBaseline": self.base, "upstreamBaseline": self.base,
                "entries": entries if entries is not None else [self.entry()], **values}

    def ported_files(self):
        for path in ("frontend-react/src/KeysPage.tsx",
                     "frontend-react/src/__tests__/KeysPage.spec.tsx",
                     "docs/frontend-migration/keys-evidence.md"):
            if not (self.root / path).exists():
                self.write(path, "fixture evidence\n")

    def ported_entry(self):
        return self.entry(status="ported", routes=["/keys"], api=[], i18n=[], storage=[],
                          tests=["frontend-react/src/__tests__/KeysPage.spec.tsx"],
                          evidence=["docs/frontend-migration/keys-evidence.md"])
