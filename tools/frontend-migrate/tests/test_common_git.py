"""Requirements for deterministic helpers and fail-closed Git access."""

import subprocess
import tempfile
import unittest
from pathlib import Path

from frontend_migrate.common import (MigrationError, dump_json, find_root, load_json,
                                      read_text, safe_path, unique, write_new)
from frontend_migrate.git import Git


class CommonTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def test_safe_path_accepts_nested_paths_and_rejects_escape_forms(self):
        self.assertEqual(safe_path(self.root, "frontend/src/a.ts"), self.root / "frontend/src/a.ts")
        for value in ("/etc/passwd", "C:/secret", "../secret", "frontend/../secret",
                      "frontend//a.ts", "frontend\\a.ts", "frontend/a\n.ts", " frontend/a.ts", ""):
            with self.subTest(unsafe=value), self.assertRaises(MigrationError):
                safe_path(self.root, value)

    def test_safe_path_rejects_symlink_escape_without_touching_target(self):
        outside = tempfile.TemporaryDirectory()
        self.addCleanup(outside.cleanup)
        (self.root / "frontend").symlink_to(Path(outside.name), target_is_directory=True)
        with self.assertRaises(MigrationError):
            safe_path(self.root, "frontend/secret.ts")
        self.assertEqual(list(Path(outside.name).iterdir()), [])

    def test_json_round_trip_deduplicates_objects_and_is_stable(self):
        value = [{"b": 2, "a": 1}, {"a": 1, "b": 2}, "x"]
        self.assertEqual(unique(value), ["x", {"a": 1, "b": 2}])
        self.assertEqual(dump_json({"b": 1, "a": 2}), '{\n  "a": 2,\n  "b": 1\n}\n')

    def test_read_and_write_fail_closed_on_missing_corrupt_and_existing_inputs(self):
        with self.assertRaisesRegex(MigrationError, "missing input"):
            read_text(self.root, "missing.ts")
        self.write_file("bad.ts", b"\xff")
        with self.assertRaisesRegex(MigrationError, "cannot read"):
            read_text(self.root, "bad.ts")
        path = self.write_file("result.json", '{"old": true}\n')
        with self.assertRaisesRegex(MigrationError, "refusing to overwrite"):
            write_new(path, "replacement")
        self.assertEqual(path.read_text(), '{"old": true}\n')
        for content in ("{", b"\xff"):
            self.write_file("corrupt.json", content)
            with self.assertRaisesRegex(MigrationError, "invalid JSON"):
                load_json(path.parent / "corrupt.json")

    def test_write_new_creates_parents_and_preserves_existing_evidence(self):
        path = self.root / "nested/result.txt"
        write_new(path, "new\n")
        self.assertEqual(path.read_text(), "new\n")
        with self.assertRaises(MigrationError):
            write_new(path, "overwrite")
        self.assertEqual(path.read_text(), "new\n")

    def test_find_root_rejects_non_repository_and_finds_ancestor(self):
        with self.assertRaisesRegex(MigrationError, "no git repository"):
            find_root(self.root)
        (self.root / ".git").mkdir()
        nested = self.root / "a/b"
        nested.mkdir(parents=True)
        self.assertEqual(find_root(nested), self.root.resolve())

    def write_file(self, path, value):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(value if isinstance(value, bytes) else value.encode())
        return target


class GitTests(unittest.TestCase):
    def git(self, *args, check=True):
        result = subprocess.run(["git", *args], cwd=self.root, capture_output=True,
                                text=True, encoding="utf-8", check=False)
        if check and result.returncode:
            self.fail(result.stderr)
        return result.stdout.strip()

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.git("init", "--quiet")
        self.git_tool = Git(self.root)
        with self.assertRaises(MigrationError):
            self.git_tool.resolve("HEAD")

    def test_tracked_is_sorted_z_safe_and_excludes_untracked_and_other_trees(self):
        self.write("frontend/z file.ts")
        self.write("frontend-react/a.ts")
        self.write("backend/ignored.ts")
        self.git("init", "--quiet")
        self.git("add", "--all")
        self.write("frontend/untracked.ts")
        self.assertEqual(self.git_tool.tracked(), ["frontend-react/a.ts", "frontend/z file.ts"])

    def test_resolve_requires_commits_and_head_handles_unborn_then_born_repo(self):
        self.git("init", "--quiet")
        self.assertIsNone(self.git_tool.resolve_head())
        for ref in ("HEAD", "missing", ""):
            with self.subTest(ref=ref), self.assertRaises(MigrationError):
                self.git_tool.resolve(ref)
        self.write("frontend/a.ts")
        self.git("add", "--all")
        self.git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false",
                 "commit", "--quiet", "-m", "base")
        self.assertEqual(self.git_tool.resolve_head(), self.git_tool.resolve("HEAD"))

    def test_changed_expands_rename_and_reports_identical_refs_as_empty(self):
        self.write("frontend/old.ts")
        self.commit()
        base = self.git_tool.resolve("HEAD")
        self.git("mv", "frontend/old.ts", "frontend/new.ts")
        self.write("frontend-react/ignored.ts")
        head = self.commit()
        self.assertEqual(self.git_tool.changed(base, head, ("frontend/",)), [
            {"path": "frontend/new.ts", "changeType": "added"},
            {"path": "frontend/old.ts", "changeType": "deleted"},
        ])
        self.assertEqual(self.git_tool.changed(head, head), [])

    def test_blob_reads_ref_content_not_dirty_disk_and_missing_blob_fails(self):
        self.write("frontend/a.ts", "committed\n")
        self.commit()
        head = self.git_tool.resolve("HEAD")
        self.write("frontend/a.ts", "dirty\n")
        self.assertEqual(self.git_tool.blob(head, "frontend/a.ts"), "committed\n")
        self.assertEqual(self.git_tool.blob_bytes(head, "frontend/a.ts"), b"committed\n")
        self.assertFalse(self.git_tool.contains(head, "frontend/missing.ts"))
        with self.assertRaisesRegex(MigrationError, "cannot read"):
            self.git_tool.blob(head, "frontend/missing.ts")

    def write(self, path, content="x\n"):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)

    def commit(self):
        self.git("add", "--all")
        self.git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false",
                 "commit", "--quiet", "-m", "fixture")
        return self.git_tool.resolve("HEAD")
