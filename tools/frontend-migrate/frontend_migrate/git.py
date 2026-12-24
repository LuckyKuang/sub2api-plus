"""Read-only Git access. Renames are deliberately expanded to delete + add."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

from .common import MigrationError

FRONTEND_PREFIXES = ("frontend/", "frontend-react/")


class Git:
    def __init__(self, root: Path):
        self.root = root

    def run(self, *args: str, check: bool = True) -> str:
        try:
            proc = subprocess.run(
                ["git", "-c", f"safe.directory={self.root}", *args],
                cwd=self.root, capture_output=True, text=True, encoding="utf-8", check=False,
            )
        except OSError as exc:
            raise MigrationError(f"cannot run git: {exc}") from exc
        if check and proc.returncode:
            raise MigrationError(proc.stderr.strip() or f"git {args[0]} failed")
        return proc.stdout

    def tracked(self, ref: str | None = None) -> list[str]:
        args = ["ls-files", "-z"]
        if ref:
            args.append(ref)
        args.extend(["--", "frontend", "frontend-react"])
        return sorted(p for p in self.run(*args).split("\0") if p)

    def resolve(self, ref: str) -> str:
        value = self.run("rev-parse", "--verify", f"{ref}^{{commit}}").strip()
        if not re.fullmatch(r"[0-9a-f]{40}", value):
            raise MigrationError(f"cannot resolve full commit SHA for {ref!r}")
        self.run("cat-file", "-e", f"{value}^{{commit}}")
        return value

    def resolve_head(self) -> str | None:
        """Return HEAD for an unborn repository without treating it as corrupt."""
        try:
            proc = subprocess.run(
                ["git", "-c", f"safe.directory={self.root}", "rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
                cwd=self.root, capture_output=True, text=True, encoding="utf-8", check=False,
            )
        except OSError as exc:
            raise MigrationError(f"cannot run git: {exc}") from exc
        if proc.returncode:
            return None
        value = proc.stdout.strip()
        return value if len(value) == 40 else None

    def frontend_head(self) -> str:
        """Return the latest commit touching inventoried inputs, not evidence files."""
        value = self.run("log", "-1", "--format=%H", "--", "frontend", "frontend-react").strip()
        return value or self.resolve_head()

    def changed(self, base: str, head: str, prefixes=FRONTEND_PREFIXES) -> list[dict]:
        base, head = self.resolve(base), self.resolve(head)
        if base == head:
            return []
        # --no-renames makes the trusted operation set independent of similarity detection.
        raw = self.run(
            "diff", "--no-renames", "--name-status", "-z", base, head, "--",
            *prefixes,
        )
        tokens = raw.split("\0")
        result = []
        index = 0
        while index < len(tokens):
            status = tokens[index]
            index += 1
            if not status:
                continue
            if index >= len(tokens) or not tokens[index]:
                raise MigrationError("truncated git name-status output")
            path = tokens[index]
            index += 1
            mapping = {"A": "added", "M": "modified", "D": "deleted"}
            if status not in mapping:
                raise MigrationError(f"unsupported git change type: {status}")
            result.append({"path": path, "changeType": mapping[status]})
        return sorted(result, key=lambda row: row["path"])

    def blob(self, ref: str, path: str) -> str:
        try:
            return self.run("show", f"{ref}:{path}")
        except MigrationError as exc:
            raise MigrationError(f"cannot read {path} at {ref}: {exc}") from exc

    def blob_bytes(self, ref: str, path: str) -> bytes:
        try:
            proc = subprocess.run(
                ["git", "-c", f"safe.directory={self.root}", "show", f"{ref}:{path}"],
                cwd=self.root, capture_output=True, check=False,
            )
        except OSError as exc:
            raise MigrationError(f"cannot run git: {exc}") from exc
        if proc.returncode:
            raise MigrationError(f"cannot read {path} at {ref}: {proc.stderr.decode('utf-8', 'replace').strip()}")
        return proc.stdout

    def contains(self, ref: str, path: str) -> bool:
        proc = subprocess.run(
            ["git", "-c", f"safe.directory={self.root}", "cat-file", "-e", f"{ref}:{path}"],
            cwd=self.root, capture_output=True, check=False,
        )
        return proc.returncode == 0
