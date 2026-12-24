"""Trusted Git-pair upstream delta generation and independent validation."""
from __future__ import annotations

from pathlib import Path

from .common import MigrationError, safe_path, unique
from .contracts import classify
from .git import Git
from .manifest import delta_validator


def build_delta(root: Path, base: str, head: str, repository: str = "Wei-Shaw/sub2api") -> dict:
    git = Git(root)
    base_sha, head_sha = git.resolve(base), git.resolve(head)
    changes = git.changed(base_sha, head_sha, ("frontend/",))
    rows = []
    for change in changes:
        path = change["path"]
        kind = classify(path)
        risk = "high" if kind in ("page", "component", "test") or path.endswith((".vue", ".ts")) and "/api/" in path else "medium"
        if path.endswith((".svg", ".png", ".jpg", ".css")):
            risk = "low"
        rows.append({**change, "classification": kind, "risk": risk, "status": "pending"})
    return {"version": 1, "repository": repository, "base": base_sha, "head": head_sha, "files": rows}


def validate_delta(root: Path, document: object, *, base: str | None = None, head: str | None = None,
                   repository: str | None = None, require_complete: bool = True) -> list[str]:
    errors = delta_validator().check(document)
    if isinstance(document, dict) and isinstance(document.get("files"), list):
        seen = set()
        for row in document["files"]:
            if isinstance(row, dict) and isinstance(row.get("path"), str):
                if row["path"] in seen:
                    errors.append(f"duplicate delta path: {row['path']}")
                seen.add(row["path"])
    if errors:
        return errors
    git = Git(root)
    try:
        expected_base = git.resolve(base or document["base"])
        expected_head = git.resolve(head or document["head"])
    except MigrationError as exc:
        return [f"cannot resolve delta commit: {exc}"]
    if document["base"] != expected_base:
        errors.append(f"stale/substituted base: {document['base']} != {expected_base}")
    if document["head"] != expected_head:
        errors.append(f"stale/substituted head: {document['head']} != {expected_head}")
    if repository and document["repository"] != repository:
        errors.append(f"unexpected repository: {document['repository']}")
    if errors:
        return errors
    if expected_base == expected_head and document["files"]:
        errors.append("equal base/head must have an empty delta")
    actual = git.changed(expected_base, expected_head, ("frontend/",))
    expected = {row["path"]: row["changeType"] for row in actual}
    recorded = {}
    for row in document["files"]:
        path = row["path"]
        if path in recorded:
            errors.append(f"duplicate delta path: {path}")
        recorded[path] = row["changeType"]
        if expected.get(path) != row["changeType"]:
            errors.append(f"unexpected delta path/operation: {path} {row['changeType']}")
        if require_complete and row["status"] == "pending":
            errors.append(f"pending upstream change: {path}")
        if row["status"] == "skipped" and len(row["skipReason"].split()) < 3:
            errors.append(f"skip reason is not descriptive: {path}")
        if row["status"] == "migrated":
            for target in row.get("reactTargets", []):
                if not safe_path(root, target).is_file():
                    errors.append(f"migrated target is not a file: {target}")
            for removed in row.get("removedPaths", []):
                if git.contains(expected_head, removed):
                    errors.append(f"removedPath still exists at head: {removed}")
                if not git.contains(expected_base, removed) and not safe_path(root, removed).exists():
                    errors.append(f"removedPath has no prior/current evidence: {removed}")
            for test in row.get("tests", []):
                if not git.contains(expected_head, test) and not safe_path(root, test).exists():
                    errors.append(f"migrated test does not survive: {test}")
    for path in sorted(set(expected) - set(recorded)):
        errors.append(f"missing upstream delta path: {path}")
    return errors


def apply_manifest_mappings(delta: dict, manifest: dict) -> dict:
    """Resolve approved manifest targets into a draft without changing status."""
    result = {**delta, "files": [{**row} for row in delta["files"]]}
    by_source = {entry["vue"]: entry for entry in manifest.get("entries", [])}
    for row in result["files"]:
        entry = by_source.get(row["path"])
        if entry and entry.get("react"):
            row["reactTargets"] = unique([entry["react"], *entry.get("relatedTargets", [])])
        if entry and entry.get("tests"):
            row["tests"] = entry["tests"]
    return result
