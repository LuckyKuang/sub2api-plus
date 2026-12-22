"""Shared deterministic JSON and repository helpers (standard library only)."""
from __future__ import annotations

import json
import re
from pathlib import Path


class MigrationError(Exception):
    """An input or validation error suitable for display by the CLI."""


PATH_RE = re.compile(r"^(?!/|[A-Za-z]:)(?!.*(?:^|/)\.{1,2}(?:/|$))(?!.*//)(?!.*[\\\r\n])\S(?:.*\S)?$")


def safe_path(root: Path, value: str) -> Path:
    if not PATH_RE.fullmatch(value):
        raise MigrationError(f"unsafe repository path: {value!r}")
    path = (root / value).resolve()
    try:
        path.relative_to(root.resolve())
    except ValueError as exc:
        raise MigrationError(f"path escapes repository: {value}") from exc
    return path


def read_text(root: Path, value: str) -> str:
    path = safe_path(root, value)
    if not path.is_file():
        raise MigrationError(f"missing input: {value}")
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        raise MigrationError(f"cannot read {value}: {exc}") from exc


def load_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise MigrationError(f"invalid JSON in {path}: {exc}") from exc


def dump_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def unique(values):
    """Sorted deduplication for JSON-shaped evidence, including objects."""
    import json
    seen = {}
    for value in values:
        seen[json.dumps(value, ensure_ascii=False, sort_keys=True)] = value
    return [seen[key] for key in sorted(seen)]


def write_new(path: Path, content: str) -> None:
    """Never overwrite existing migration work."""
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with path.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(content)
    except FileExistsError as exc:
        raise MigrationError(f"refusing to overwrite {path}") from exc


def find_root(start: Path | None = None) -> Path:
    start = (start or Path.cwd()).resolve()
    for candidate in (start, *start.parents):
        if (candidate / ".git").exists():
            return candidate
    raise MigrationError(f"no git repository above {start}")
