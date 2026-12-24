"""Manifest conditional validation, source coverage, and CI unmapped-change gates."""
from __future__ import annotations

from pathlib import Path

from .common import MigrationError, load_json, safe_path
from .git import Git
from .schema import Validator

SCHEMAS = Path(__file__).resolve().parent.parent / "schemas"


def manifest_validator() -> Validator:
    return Validator(SCHEMAS / "frontend-migration.schema.json")


def delta_validator() -> Validator:
    return Validator(SCHEMAS / "upstream-frontend-delta.schema.json")


def validate_manifest(root: Path, manifest: object, *, require_complete: bool = False,
                      historical_paths: list[str] | None = None) -> list[str]:
    errors = manifest_validator().check(manifest)
    if not isinstance(manifest, dict) or not isinstance(manifest.get("entries"), list):
        return errors or ["invalid manifest: expected an object with an entries array"]
    entries = manifest["entries"]
    seen_sources = set()
    by_source = {}
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            continue
        source = entry.get("vue")
        if isinstance(source, str):
            if source in seen_sources:
                errors.append(f"duplicate Vue input: {source}")
            seen_sources.add(source)
            by_source[source] = index
        else:
            continue
        for field in ("react", "api", "tests", "evidence"):
            values = entry.get(field, [])
            targets = [values] if field == "react" and isinstance(values, str) else values
            if not isinstance(targets, list):
                continue
            for target in targets:
                if not isinstance(target, str):
                    continue
                try:
                    path = safe_path(root, target)
                except MigrationError as exc:
                    errors.append(f"{source}: {exc}")
                    continue
                # Pending targets are plans. Only ported work must exist;
                # skipped evidence may name a durable document outside this fixture.
                if entry.get("status") == "ported" and field in ("react", "api", "tests", "evidence") and not path.is_file():
                    detail = "does not exist" if field == "evidence" else "is not a file"
                    errors.append(f"{source}: {field} path {detail}: {target}")
        related_targets = entry.get("relatedTargets", [])
        for target in related_targets if isinstance(related_targets, list) else []:
            if not isinstance(target, str):
                continue
            try:
                path = safe_path(root, target)
                if entry.get("status") == "ported" and not path.is_file():
                    errors.append(f"{source}: related target is not a file: {target}")
            except MigrationError as exc:
                errors.append(f"{source}: {exc}")
        if entry.get("status") == "ported":
            if not entry.get("tests"):
                errors.append(f"{source}: ported entry has no tests path")
            if not entry.get("evidence"):
                errors.append(f"{source}: ported entry has no evidence")
            if not entry.get("react"):
                errors.append(f"{source}: ported entry has no actual target")
        if entry.get("status") == "skipped":
            if not entry.get("skipReason"):
                errors.append(f"{source}: skipped entry has no reason")
            if not entry.get("evidence"):
                errors.append(f"{source}: skipped entry has no evidence path")
        if require_complete and entry.get("status") in ("pending", "in-progress"):
            errors.append(f"{source}: incomplete migration status {entry['status']}")
    if historical_paths is not None:
        expected = {path for path in historical_paths if path.startswith("frontend/")}
        for source in sorted(expected - set(by_source)):
            errors.append(f"unmapped historical frontend input: {source}")
        for source in sorted(set(by_source) - expected):
            errors.append(f"manifest source is not in frozen inventory: {source}")
    return errors


def generate_manifest(root: Path, plus_baseline: str, upstream_baseline: str,
                      owner_task: str = "1.1", target_root: str = "frontend-react") -> dict:
    from .inventory import build_inventory
    from .schema import Validator
    inventory = build_inventory(root)
    entries = []
    for index, source in enumerate((path for path in inventory["paths"] if path.startswith("frontend/")), 1):
        suffix = Path(source).suffix
        if suffix == ".vue":
            stem = Path(source).stem.removesuffix("View")
            target = f"{target_root}/src/features/input-{index}/{stem[:1].upper() + stem[1:]}Page.tsx"
        elif suffix in (".ts", ".tsx", ".js", ".jsx", ".vue", ".json"):
            relative = source.removeprefix("frontend-react/").removeprefix("frontend/")
            target = f"{target_root}/src/ported/{relative}"
            if suffix == ".vue":
                target = target[:-4] + ".tsx"
        else:
            relative = source.removeprefix("frontend-react/").removeprefix("frontend/")
            target = f"{target_root}/src/assets/{relative}"
        entries.append({"vue": source, "react": target, "ownerTask": owner_task,
                        "status": "pending", "notes": ["Generated inventory mapping; implementation and review required."]})
    manifest = {"version": 1, "plusBaseline": Git(root).resolve(plus_baseline),
                "upstreamBaseline": Git(root).resolve(upstream_baseline), "entries": entries}
    errors = Validator(SCHEMAS / "frontend-migration.schema.json").check(manifest)
    if errors:
        raise MigrationError("generated invalid manifest: " + "; ".join(errors))
    return manifest


def unmapped_changes(root: Path, manifest: dict, base: str, head: str) -> list[str]:
    """A Vue change needs an entry with notes/evidence; additions also need a target.

    This gate is intentionally coverage-oriented: it does not infer that a
    stale pending mapping constitutes a completed port.
    """
    errors = []
    if not isinstance(manifest, dict) or not isinstance(manifest.get("entries"), list):
        return ["invalid manifest: expected an object with an entries array"]
    git = Git(root)
    resolved_base = git.resolve(base)
    if manifest.get("upstreamBaseline") and manifest["upstreamBaseline"] != resolved_base:
        errors.append("upstream delta base does not match manifest upstreamBaseline")
    for change in git.changed(resolved_base, head, ("frontend/",)):
        path = change["path"]
        matches = [entry for entry in manifest.get("entries", []) if isinstance(entry, dict) and entry.get("vue") == path]
        if len(matches) != 1:
            errors.append(f"{change['changeType']} Vue input has no unique mapping: {path}")
        elif matches[0]["status"] == "skipped" and not matches[0].get("evidence"):
            errors.append(f"skipped Vue change lacks owning evidence: {path}")
    return errors
