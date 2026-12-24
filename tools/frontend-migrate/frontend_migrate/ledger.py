"""Durable Markdown ledger and manifest synchronization checks."""
from __future__ import annotations

import re
from pathlib import Path

from .common import MigrationError, load_json
from .manifest import validate_manifest

STATUSES = {"pending", "in-progress", "complete", "blocked"}
ROW_RE = re.compile(r"^\|\s*(\d+(?:\.\d+)+)\s*\|\s*([\w-]+)\s*\|([^|]*)\|([^|]*)\|\s*$")
MIRROR_RE = re.compile(r"^- \[([ xX])\] (\d+(?:\.\d+)+)\s+(.+)$")


def parse_ledger(text: str) -> dict[str, dict]:
    tasks = {}
    duplicates = []
    for line in text.splitlines():
        match = ROW_RE.match(line)
        if not match:
            continue
        task, status, description, evidence = match.groups()
        if task in tasks:
            duplicates.append(task)
        tasks[task] = {"status": status, "description": description.strip(), "evidence": evidence.strip()}
    if duplicates:
        raise MigrationError("duplicate ledger task IDs: " + ", ".join(duplicates))
    return tasks


def parse_mirror(text: str) -> dict[str, dict]:
    tasks = {}
    duplicates = []
    for line in text.splitlines():
        match = MIRROR_RE.match(line)
        if match:
            checked, task, description = match.groups()
            if task in tasks:
                duplicates.append(task)
            tasks[task] = {"status": "complete" if checked.lower() == "x" else "pending", "description": description.strip()}
    if duplicates:
        raise MigrationError("duplicate mirrored task IDs: " + ", ".join(duplicates))
    return tasks


def check_ledger(root: Path, ledger_path: Path, manifest: dict, *, mirror_path: Path | None = None,
                 require_complete: bool = False) -> list[str]:
    errors = validate_manifest(root, manifest, require_complete=require_complete)
    if not isinstance(manifest, dict) or not isinstance(manifest.get("entries"), list):
        return errors + ["invalid manifest: expected an object with an entries array"]
    try:
        text = ledger_path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        return errors + [f"cannot read ledger: {exc}"]
    tasks = parse_ledger(text)
    if not tasks:
        errors.append("ledger contains no task rows")
    by_task = {}
    for entry in manifest["entries"]:
        task = entry["ownerTask"]
        by_task.setdefault(task, []).append(entry)
        if task not in tasks:
            errors.append(f"ownerTask missing from durable ledger: {task}")
            continue
        if tasks[task]["status"] not in STATUSES:
            errors.append(f"invalid ledger status for {task}: {tasks[task]['status']}")
        if entry["status"] == "ported" and tasks[task]["status"] != "complete":
            errors.append(f"ported entry requires complete ownerTask: {task}")
        if entry["status"] != "ported" and tasks[task]["status"] == "complete":
            errors.append(f"complete ownerTask has non-ported entry: {task}")
        if tasks[task]["status"] == "complete" and not tasks[task]["evidence"].strip():
            errors.append(f"complete ownerTask has no evidence: {task}")
    # Duplicate module statuses for a shared task are permitted only when consistent.
    for task, entries in by_task.items():
        statuses = {e["status"] for e in entries}
        if len(statuses) > 1:
            errors.append(f"shared ownerTask {task} has mixed module statuses: {sorted(statuses)}")
    if mirror_path is not None:
        try:
            mirror = parse_mirror(mirror_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, MigrationError) as exc:
            errors.append(f"cannot read local mirror: {exc}")
        else:
            if set(mirror) != set(tasks):
                errors.append("local mirror and durable ledger task ID sets differ")
            for task in sorted(set(mirror) & set(tasks)):
                expected = "complete" if tasks[task]["status"] == "complete" else "pending"
                if mirror[task]["status"] != expected:
                    errors.append(f"local mirror status differs for {task}")
    return errors
