"""Generate deterministic JSON and Markdown migration dossiers."""
from __future__ import annotations

from pathlib import Path

from .common import MigrationError, dump_json, read_text, safe_path
from .git import Git
from .inventory import TEST_RE, build_inventory, extract_routes, related_tests
from .mappings import load_registry, map_items
from .sfc import extract, parse_sfc


def build_dossier(root: Path, path: str, mappings: dict | None = None, tests: list[str] | None = None) -> dict:
    if not path.endswith(".vue"):
        raise MigrationError("dossier input must be a .vue file")
    source = read_text(root, path)
    parsed = parse_sfc(path, source)
    findings = extract(parsed, tests)
    try:
        inventory = build_inventory(root)
        all_tests = inventory["paths"]
    except MigrationError as exc:
        # Dossiers support standalone/untracked Vue inputs. Only unrelated missing
        # worktree files are irrelevant; Git discovery/corruption still fail closed.
        if "not a git repository" not in str(exc) and "tracked files missing from worktree" not in str(exc):
            raise
        all_tests = sorted(
            path.relative_to(root).as_posix()
            for prefix in ("frontend", "frontend-react")
            for path in (root / prefix).rglob("*")
            if path.is_file() and ".git" not in path.parts and "node_modules" not in path.parts
        )
    related = tests if tests is not None else []
    if tests is None:
        related = related_tests(path, all_tests)
        if not related:
            related = [p for p in all_tests if TEST_RE.search(p) and "layout-tests" in p and p.endswith(".spec.ts")]
    routes = [r for r in extract_routes({p: read_text(root, p) for p in all_tests if p.endswith((".ts", ".js")) and ("/router/" in p or p.endswith("routes.ts"))})
              if r.get("component") == path or r.get("component") == path[:-4]]
    component_map = map_items(findings["components"], "components", mappings)
    directive_map = map_items(findings["directives"], "directives", mappings)
    composable_map = map_items([r for r in findings["state"] if r.startswith("use")], "composables", mappings)
    # Composables imported from a store-like source are also evidence.
    composable_map += map_items([name for row in findings["imports"] if "/composables/" in row["resolved"] for name in row["names"]], "composables", mappings)
    store_map = map_items([name for row in findings["imports"] if "/stores/" in row["resolved"] or "/store/" in row["resolved"] for name in row["names"]], "stores", mappings)
    blockers = [f"unmapped {row['kind']}: {row['input']}" for group in (component_map, directive_map, composable_map, store_map) for row in group if row["kind"] == "blocked"]
    blockers += [f"malformed SFC: {error}" for error in parsed.errors]
    unknowns = findings["unknowns"] + (["No related tests found; behavior evidence is required."] if not related else [])
    return {
        "version": 1, "input": path, "source": source,
        "routes": routes, "imports": findings["imports"],
        "components": findings["components"], "componentMappings": component_map,
        "directiveMappings": directive_map, "composableMappings": composable_map, "storeMappings": store_map,
        "api": findings["api"], "i18n": findings["i18n"], "localeModules": findings["localeModules"],
        "storage": findings["storage"], "browserApis": findings["browserApis"],
        "browserOperations": findings["browserOperations"], "timers": findings["timers"],
        "realtime": findings["realtime"], "state": findings["state"], "lifecycle": findings["lifecycle"],
        "events": findings["events"], "permissions": findings["permissions"], "tests": related,
        "blocks": findings["blocks"], "unknowns": sorted(set(unknowns)), "blockers": blockers,
        "parse": {"valid": parsed.valid, "errors": parsed.errors},
        "status": "unverified", "automaticMigration": False,
    }


def dossier_markdown(dossier: dict) -> str:
    def section(title: str, key: str):
        values = dossier[key]
        return f"## {title}\n\n" + ("".join(f"- `{v}`\n" for v in values) if isinstance(values, list) and all(not isinstance(v, dict) for v in values) else f"```json\n{dump_json(values)}```\n") + "\n"
    text = f"# Migration dossier: {dossier['input']}\n\nStatus: **unverified** (static evidence only).\n\n"
    for title, key in (("Routes", "routes"), ("Imports", "imports"), ("Components", "components"),
                       ("API dependencies", "api"), ("i18n keys", "i18n"), ("Storage keys", "storage"),
                       ("Browser APIs", "browserApis"), ("Timers", "timers"), ("Realtime", "realtime"),
                       ("State", "state"), ("Lifecycle", "lifecycle"), ("Events", "events"),
                       ("Related tests", "tests")):
        text += section(title, key)
    text += "## Mapping decisions\n\n```json\n" + dump_json({key: dossier[key] for key in ("componentMappings", "directiveMappings", "composableMappings", "storeMappings")}) + "```\n"
    text += "## Blockers and unknowns\n\n" + "".join(f"- {value}\n" for value in dossier["blockers"] + dossier["unknowns"]) + "\n"
    text += "## Required behavior checklist\n\n- [ ] Success, failure, and boundary scenarios independently specified.\n- [ ] Loading, empty, error, disabled, and read-only states verified.\n- [ ] Cancellation, late-response isolation, cleanup, and duplicate-submission behavior verified.\n- [ ] Keyboard/focus, mobile/desktop, light/dark, en/zh, and reduced-motion checked.\n- [ ] Required and forbidden side effects covered by tests.\n"
    return text


def scaffold(dossier: dict, root: Path, target: str) -> dict[str, str]:
    if not isinstance(dossier, dict) or dossier.get("version") != 1 or not isinstance(dossier.get("input"), str):
        raise MigrationError("invalid dossier: expected version 1 and an input path")
    if not isinstance(dossier.get("blockers"), list) or not isinstance(dossier.get("parse", {}), dict):
        raise MigrationError("invalid dossier: malformed blockers or parse evidence")
    if dossier["blockers"] or dossier.get("parse", {}).get("valid") is False:
        raise MigrationError("cannot scaffold a malformed SFC or dossier with mapping blockers")
    safe_path(root, dossier["input"])
    target_path = safe_path(root, target)
    if target_path.exists():
        raise MigrationError(f"target already exists: {target}")
    stem = Path(dossier["input"]).stem.removesuffix("View")
    name = stem[:1].upper() + stem[1:] + "Page"
    component_name = name
    imports = sorted({p for p in dossier.get("api", []) if isinstance(p, str)})
    body = (f'import {{ useEffect }} from "react";\n'
            + "".join(f'// Contract dependency (not implemented): {p}\n' for p in imports)
            + '\n// UNVERIFIED scaffold. This is not a ported implementation.\n'
            + f'export default function {component_name} {{\n'
            + '  useEffect(() => {\n    // TODO: restore lifecycle, cancellation, realtime, and timer cleanup.\n    return () => {};\n  }, []);\n\n'
            + '  // TODO: implement success/failure/boundary states and accessibility.\n'
            + '  return <main aria-busy="true">Unverified migration scaffold</main>;\n}\n')
    checklist = f"# Behavior checklist: {name}\n\nSource: `{dossier['input']}`\n\nStatus: **unverified**\n\n"
    for key in ("routes", "api", "i18n", "storage", "browserApis", "timers", "realtime", "events", "unknowns"):
        checklist += f"## {key}\n\n" + "".join(f"- [ ] `{item}`\n" for item in dossier.get(key, []))
    checklist += "\n- [ ] Success/failure/boundary scenarios have independent expected results.\n- [ ] Forbidden side effects and cleanup are tested.\n- [ ] Browser checks passed before marking ported.\n"
    return {
        f"{target}/{name}.tsx": body,
        f"{target}/BEHAVIOR_CHECKLIST.md": checklist,
        f"{target}/migration-status.json": dump_json({"version": 1, "source": dossier["input"], "status": "unverified", "automaticCorrectnessClaimed": False}),
    }
