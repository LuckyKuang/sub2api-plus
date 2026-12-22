"""Complete git-tracked frontend inventory and route/import evidence."""
from __future__ import annotations

import posixpath
import re
from pathlib import Path

from .common import MigrationError, dump_json, read_text, unique
from .git import Git
from .sfc import parse_sfc, resolve_import

TEXT_SUFFIXES = {".vue", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".md", ".css", ".scss", ".html", ".svg", ".txt", ".yml", ".yaml"}
TEST_RE = re.compile(r"(?:^|/)(?:__tests__|tests?|e2e)(?:/|$)|\.(?:spec|test)\.[jt]sx?$")
LAYOUT_RE = re.compile(r"(?:^|/)layout-tests/|\.layout\.[jt]sx?$")


def category(path: str) -> str:
    name = path.rsplit("/", 1)[-1]
    suffix = Path(path).suffix
    if suffix == ".vue":
        if "/views/" in path:
            return "views"
        if "/components/" in path:
            return "components"
        if "/features/" in path:
            return "feature-vue-files"
        if LAYOUT_RE.search(path):
            return "layout-fixture-vue-files"
        return "other-vue-files"
    if "/api/" in path or name in ("api.ts", "api.tsx") or re.search(r"/(?:request|http|client)\.[jt]s$", path):
        return "api-modules"
    if "/locales/" in path or "/i18n/" in path:
        return "locales"
    if any(f"/{part}/" in path for part in ("utils", "constants", "types", "composables", "stores")):
        return "utils-constants-types" if "/composables/" not in path and "/stores/" not in path else "composables-stores"
    if "/features/" in path and suffix in (".ts", ".tsx"):
        return "feature-typescript"
    if LAYOUT_RE.search(path):
        return "layout-tests"
    if TEST_RE.search(path):
        return "e2e-tests" if "/e2e/" in path else "tests"
    return "other-inputs"


def related_tests(path: str, files: list[str]) -> list[str]:
    stem = Path(path).stem
    folder = posixpath.dirname(path)
    candidates = [
        f"{folder}/__tests__/{stem}.spec.ts", f"{folder}/__tests__/{stem}.test.ts",
        f"{folder}/{stem}.spec.ts", f"{folder}/{stem}.test.ts",
        f"frontend/tests/{stem}.spec.ts",
    ]
    result = [p for p in candidates if p in files]
    # Layout fixtures and smoke tests often match by role, not by filename.
    if stem in ("KeysView", "DataTable", "BaseDialog", "Select"):
        result += [p for p in files if LAYOUT_RE.search(p) and p.endswith(".spec.ts") and stem.lower().replace("view", "") in p.lower()]
    return unique(result)


def scan_module(text: str, path: str) -> dict:
    imports = []
    for match in re.finditer(r"\b(?:import|export)\s+[^;]+?\s+from\s*['\"]([^'\"]+)['\"]|\bimport\s*\(\s*['\"]([^'\"]+)['\"]\s*\)|\bimport\s*['\"]([^'\"]+)['\"]", text):
        source = next(g for g in match.groups() if g)
        resolved = resolve_import(source, path)
        imports.append({"source": source, "resolved": resolved})
    requests = unique(re.findall(r"\bfetch\s*\(\s*['\"`]([^'\"`]+)['\"`]|\baxios\.(?:get|post|put|patch|delete|request)\s*\(\s*['\"`]([^'\"`]+)['\"`]", text))
    requests = unique([next(g for g in pair if g) for pair in requests])
    return {"imports": imports, "directRequests": requests}


def _skip_string_or_comment(text: str, index: int) -> int:
    """Return the first index after a quoted string or comment, or index."""
    if text[index] in "'\"`":
        quote = text[index]
        index += 1
        while index < len(text):
            if text[index] == "\\":
                index += 2
            elif text[index] == quote:
                return index + 1
            else:
                index += 1
        return index
    if text.startswith("//", index):
        end = text.find("\n", index + 2)
        return len(text) if end < 0 else end + 1
    if text.startswith("/*", index):
        end = text.find("*/", index + 2)
        return len(text) if end < 0 else end + 2
    return index


def _objects(text: str):
    """Yield balanced JavaScript object bodies, ignoring strings and comments."""
    index = 0
    while index < len(text):
        skipped = _skip_string_or_comment(text, index)
        if skipped != index:
            index = skipped
            continue
        if text[index] != "{":
            index += 1
            continue
        start = index + 1
        depth = 1
        index += 1
        while index < len(text) and depth:
            skipped = _skip_string_or_comment(text, index)
            if skipped != index:
                index = skipped
                continue
            if text[index] == "{":
                depth += 1
            elif text[index] == "}":
                depth -= 1
            index += 1
        if depth == 0:
            yield start, index - 1
            # Continue inside the object as well so nested children routes are
            # inspected independently instead of being swallowed by their parent.
            index = start


def _direct_properties(body: str) -> dict[str, str]:
    """Extract direct object property values without descending into nested data."""
    result = {}
    index = 0
    depth = 0
    while index < len(body):
        skipped = _skip_string_or_comment(body, index)
        if skipped != index:
            index = skipped
            continue
        char = body[index]
        if char in "([{":
            depth += 1
            index += 1
            continue
        if char in ")]}":
            depth -= 1
            index += 1
            continue
        if depth == 0:
            match = re.match(r"(?:([A-Za-z_$][\w$]*)|(['\"])([^'\"]+)\2)\s*:\s*", body[index:])
            if match:
                name = match.group(1) or match.group(3)
                value_start = index + match.end()
                end = value_start
                value_depth = 0
                while end < len(body):
                    skipped = _skip_string_or_comment(body, end)
                    if skipped != end:
                        end = skipped
                        continue
                    char = body[end]
                    if char in "([{":
                        value_depth += 1
                    elif char in ")]}":
                        if value_depth == 0:
                            break
                        value_depth -= 1
                    elif char == "," and value_depth == 0:
                        break
                    end += 1
                result[name] = body[value_start:end].strip()
                index = end
                continue
        index += 1
    return result


def _quoted(value: str | None) -> str | None:
    if value is None:
        return None
    match = re.match(r"^['\"]([^'\"]+)['\"]", value)
    return match.group(1) if match else None


def extract_routes(files: dict[str, str]) -> list[dict]:
    routes = []
    for path, text in files.items():
        if "/router/" not in path and not path.endswith(("routes.ts", "routes.js")):
            continue
        # Inspect each balanced route object independently. In particular, a
        # redirect's nested { path } must not be mistaken for another route and
        # must not consume the following route declaration.
        for start, end in _objects(text):
            props = _direct_properties(text[start:end])
            route_path = _quoted(props.get("path"))
            component = re.search(r"\(\s*\)\s*=>\s*import\s*\(\s*['\"]([^'\"]+)['\"]", props.get("component", ""))
            redirect_value = props.get("redirect", "")
            redirect = _quoted(redirect_value)
            if redirect is None and redirect_value.startswith("{"):
                redirect = _quoted(_direct_properties(redirect_value[1:-1]).get("path"))
            name = _quoted(props.get("name"))
            alias = _quoted(props.get("alias"))
            if route_path is None or not (component or redirect or alias or name):
                continue
            routes.append({"path": route_path, "name": name,
                           "component": resolve_import(component.group(1), path) if component else None,
                           "redirect": redirect, "alias": alias, "source": path,
                           "kind": "redirect" if redirect else "alias" if alias else "component"})
    # Dynamic support routes assembled from the selfPaths resource map.
    for path, text in files.items():
        if TEST_RE.search(path):
            continue
        match = re.search(r"\bselfPaths\b[^=]*=\s*(\{)", text)
        if not match:
            continue
        object_start = match.start(1)
        bounds = next(_objects(text[object_start:]), None)
        if bounds is None:
            continue
        start, end = bounds
        body = text[object_start + start:object_start + end]
        for match in re.finditer(r"['\"]?([\w-]+)['\"]?\s*:\s*['\"]([^'\"]+)['\"]", body):
            key, target = match.groups()
            if "/" in target and key not in ("path", "redirect"):
                routes.append({"path": f"/admin/support/users/:user_id/{key}" + ("/:id" if key == "custom" else ""),
                               "name": key, "component": resolve_import(target, path),
                               "redirect": None, "alias": None, "source": path, "kind": "dynamic-support"})
    return sorted(routes, key=lambda row: (row["path"], row["source"]))


def build_inventory(root: Path, git: Git | None = None, ref: str | None = None) -> dict:
    git = git or Git(root)
    tracked = git.tracked(ref)
    if not tracked:
        raise MigrationError("no tracked frontend paths found")
    files, missing = {}, []
    for path in tracked:
        if ref is not None:
            # A historical inventory must read the requested tree, not dirty disk state.
            raw = git.blob_bytes(ref, path)
            if path.endswith((".vue", ".svg")) or Path(path).suffix in TEXT_SUFFIXES:
                try:
                    files[path] = raw.decode("utf-8")
                except UnicodeError as exc:
                    raise MigrationError(f"non-UTF-8 tracked text: {path}") from exc
            continue
        disk = root / path
        if not disk.is_file():
            missing.append(path)
            continue
        if path.endswith((".vue", ".svg")) or Path(path).suffix in TEXT_SUFFIXES:
            try:
                files[path] = read_text(root, path)
            except MigrationError as exc:
                raise MigrationError(f"cannot read tracked text {path}: {exc}") from exc
    if missing:
        raise MigrationError("tracked files missing from worktree: " + ", ".join(missing))
    vue = [p for p in tracked if p.endswith(".vue")]
    tests = [p for p in tracked if TEST_RE.search(p)]
    summary = {
        "frontend_tracked_files": len(tracked), "vue_files_total": len(vue),
        "view_vue_files": sum("/views/" in p for p in vue),
        "component_vue_files": sum("/components/" in p for p in vue),
        "feature_vue_files": sum("/features/" in p for p in vue),
        "layout_fixture_vue_files": sum(p.endswith(".vue") and bool(LAYOUT_RE.search(p)) for p in tracked),
        "other_vue_files": sum(p.endswith(".vue") and "/" in p and not any(x in p for x in ("/views/", "/components/", "/features/", "/layout-tests/")) for p in tracked),
        "api_modules_under_api": sum(category(p) == "api-modules" and "/api/" in p for p in tracked),
        "feature_api_modules": sum(category(p) == "api-modules" and "/features/" in p for p in tracked),
        "production_api_network_modules": sum(category(p) == "api-modules" for p in tracked),
        "api_test_files": sum(category(p) == "api-modules" and bool(TEST_RE.search(p)) for p in tracked),
        "utils_modules": sum("/utils/" in p and p.endswith(".ts") and not TEST_RE.search(p) for p in tracked),
        "constants_modules": sum("/constants/" in p and p.endswith(".ts") and not TEST_RE.search(p) for p in tracked),
        "types_modules": sum("/types/" in p and p.endswith(".ts") and not TEST_RE.search(p) for p in tracked),
        "feature_typescript_modules": sum(category(p) == "feature-typescript" for p in tracked),
        "composables": sum("/composables/" in p and p.endswith(".ts") and not TEST_RE.search(p) for p in tracked),
        "stores": sum("/stores/" in p and p.endswith(".ts") and not TEST_RE.search(p) for p in tracked),
        "locale_modules_per_language": min((sum(p.startswith(f"frontend/src/i18n/locales/{lang}/") for p in tracked) for lang in ("en", "zh")), default=0),
        "src_test_files": sum(p.startswith("frontend/src/") and bool(TEST_RE.search(p)) for p in tracked),
        "layout_test_specs": sum(bool(LAYOUT_RE.search(p)) and bool(TEST_RE.search(p)) for p in tracked),
        "e2e_test_specs": sum("/e2e/" in p and bool(TEST_RE.search(p)) for p in tracked),
        "frontend_test_specs_total": len(tests),
        "layout_test_files_total": sum(bool(LAYOUT_RE.search(p)) for p in tracked),
        "aliases": sum("alias:" in text for text in files.values()),
        "feature_domains": len({p.split("/")[3] for p in tracked if p.startswith("frontend/src/features/") and len(p.split("/")) > 3}),
    }
    routes = extract_routes(files)
    source_routes = [route for route in routes if route["source"].startswith("frontend/")]
    static_lazy = sum(r["kind"] == "component" and r["path"] != "/:pathMatch(.*)*" for r in source_routes)
    summary.update({
        "route_entries_total": len(source_routes), "normal_static_routes": static_lazy,
        "static_lazy_routes_including_not_found": static_lazy + sum(r["path"] == "/:pathMatch(.*)*" for r in source_routes),
        "not_found_routes": sum(r["path"] == "/:pathMatch(.*)*" for r in source_routes),
        "dynamic_support_routes": sum(r["kind"] == "dynamic-support" for r in source_routes),
        "redirects": sum(r["kind"] == "redirect" for r in source_routes),
    })
    categories = {}
    for name in sorted(set(category(p) for p in tracked) | {"other-inputs"}):
        categories[name] = [p for p in tracked if category(p) == name]
    modules = {path: scan_module(text, path) for path, text in files.items()
               if path.endswith((".ts", ".tsx", ".js", ".vue")) and not TEST_RE.search(path)}
    dossiers = {}
    for path in vue:
        parsed = parse_sfc(path, files[path])
        dossiers[path] = {"components": sorted(set(re.findall(r"<([A-Z][\w]*)", parsed.template))),
                          "errors": parsed.errors, "relatedTests": related_tests(path, tracked)}
    external = []
    for path, data in modules.items():
        for row in data["imports"]:
            resolved = row["resolved"]
            if resolved.startswith(("@", "node:", "http")) or (resolved.startswith("frontend/") and resolved not in files and not resolved.endswith((".css", ".svg", ".json")) and not any(resolved == p.rsplit(".", 1)[0] for p in files)):
                external.append({"source": path, "import": row["source"], "resolved": resolved})
    source_ref = git.resolve(ref) if ref else git.frontend_head()
    return {
        "version": 1, "source": {"kind": "git", "ref": source_ref, "prefixes": ["frontend/", "frontend-react/"]},
        "paths": tracked, "categories": categories, "summary": summary, "routes": routes,
        "modules": modules, "vue": dossiers, "externalReferences": unique(external),
    }


def inventory_markdown(inventory: dict) -> dict[str, str]:
    files = {"summary.json": dump_json(inventory["summary"])}
    for name, paths in inventory["categories"].items():
        files[name + ".md"] = f"# {name}\n\nTotal: {len(paths)}\n\n" + "".join(f"- `{p}`\n" for p in paths)
    rows = "\n".join(f"| `{r['path']}` | `{r['name'] or ''}` | `{r['kind']}` | `{r['component'] or r['redirect'] or r['alias'] or ''}` |" for r in inventory["routes"])
    files["routes.md"] = "# Routes\n\n| Path | Name | Kind | Target |\n| --- | --- | --- | --- |\n" + rows + "\n"
    return files


def check_inventory(root: Path, directory: Path) -> list[str]:
    from .common import load_json
    actual = build_inventory(root)
    try:
        recorded = load_json(directory / "generated.json")
    except MigrationError as exc:
        return [str(exc)]
    errors = []
    if not isinstance(recorded, dict) or not isinstance(recorded.get("paths"), list) or not all(isinstance(path, str) for path in recorded["paths"]):
        return ["invalid inventory: expected an object with a string paths array"]
    if recorded != actual:
        # Give actionable path-level evidence rather than a huge document diff.
        old_paths = recorded["paths"]
        for label, wanted, found in (("missing", actual["paths"], old_paths), ("extra", old_paths, actual["paths"])):
            difference = sorted(set(wanted) - set(found))
            if difference:
                errors.append(f"{label} inventory paths: {', '.join(difference)}")
        if not errors:
            errors.append("inventory evidence/counts differ from regenerated inventory")
        if recorded["paths"] != sorted(set(recorded["paths"])):
            errors.append("inventory contains duplicate paths")
    return errors
