"""Static contract parity and mapping completeness checks (not runtime proof)."""
from __future__ import annotations

import json
import re
from pathlib import Path

from .common import MigrationError, load_json, read_text, safe_path, unique
from .git import Git
from .inventory import LAYOUT_RE, TEST_RE, extract_routes
from .manifest import validate_manifest

STORAGE_PATTERN = re.compile(r"(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\s*\(\s*['\"]([^'\"]+)['\"]|\buse(?:Local|Session)Storage\s*\(\s*['\"]([^'\"]+)['\"]")
API_PATTERN = re.compile(r"['\"`](/[A-Za-z0-9_?=&${}/:.-]+)['\"`]")


def _tracked(root: Path) -> list[str]:
    # Parity can run against staged files in an unborn repository and must
    # report a deleted target tree as a failed comparison, not an inventory error.
    return Git(root).tracked()


def _texts(root: Path, paths: list[str], predicate) -> dict[str, str]:
    return {p: read_text(root, p) for p in paths if predicate(p)}


def _support_resources(files: dict[str, str]) -> list[str]:
    return sorted({key for path, text in files.items() if Path(path).name == "adminSupport.ts"
                   for key, target in re.findall(r"['\"]?([\w-]+)['\"]?\s*:\s*['\"]([^'\"]+)['\"]", text)
                   if "/" in target and key not in ("path", "redirect")})


def _template_route_paths(value: str, resources: list[str]) -> set[str]:
    if "${resource}" not in value:
        return {value} if "${" not in value else set()
    prefix = value.split("${resource}", 1)[0]
    if prefix != "/admin/support/users/:user_id/":
        return set()
    return {f"{prefix}{resource}" + ("/:id" if resource == "custom" else "") for resource in resources}


def _route_paths(root: Path, target_prefix: str) -> set[str]:
    paths = _tracked(root)
    texts = _texts(root, [p for p in paths if p.startswith(target_prefix) and (root / p).is_file()],
                   lambda p: p.endswith((".ts", ".tsx", ".js")) and "/router" in p)
    support_texts = _texts(root, [p for p in paths if p.startswith(target_prefix) and (root / p).is_file()],
                           lambda p: p.endswith((".ts", ".tsx", ".js")) and "adminSupport" in p)
    result = set()
    resources = _support_resources(support_texts)
    pattern = r"\bpath\s*:\s*(['\"])(.*?)\1|<Route\b[^>]*\bpath\s*=\s*(['\"])(.*?)\3|\bpath\s*[:=]\s*`([^`]+)`"
    for text in texts.values():
        result.update(re.findall(r"\broute\(\s*['\"`]([^'\"`]+)['\"`]", text))
        for match in re.finditer(pattern, text):
            plain, jsx, template = match.group(2), match.group(4), match.group(5)
            if template is not None:
                result.update(_template_route_paths(template, resources))
            else:
                result.add(plain or jsx)
    return {"/:pathMatch(.*)*" if path == "*" else path for path in result}


def _locale_keys(path: str, text: str) -> set[str]:
    if path.endswith(".json"):
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            return set()
        namespace = Path(path).stem
        result = set()
        def walk(value, prefix=""):
            if isinstance(value, dict):
                for key, child in value.items():
                    walk(child, f"{prefix}.{key}" if prefix else str(key))
            else:
                result.add(f"{namespace}.{prefix}" if namespace != "index" else prefix)
        walk(data)
        return result
    # TS locale modules use nested objects. Reconstruct dotted leaf keys from
    # indentation, prefixing the module name used by the locale index.
    namespace = Path(path).stem
    result = set()
    stack = []
    for line in text.splitlines():
        match = re.match(r"^(\s*)(['\"]?)([\w-]+)\2\s*:\s*(.*)$", line)
        if not match or match.group(3) in ("export", "default"):
            continue
        indent = len(match.group(1).expandtabs(2))
        while stack and stack[-1][0] >= indent:
            stack.pop()
        prefix = [item[1] for item in stack]
        value = match.group(4).lstrip()
        if value.startswith("{"):
            stack.append((indent, match.group(3)))
        elif value.startswith(("'", '"', "`")):
            leaf = ".".join([namespace, *prefix, match.group(3)]) if namespace != "index" else ".".join([*prefix, match.group(3)])
            result.add(leaf)
    return result


def _storage(texts: dict[str, str]) -> set[str]:
    result = set()
    for text in texts.values():
        constants = {name: value for name, value in re.findall(r"\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*['\"]([^'\"]+)['\"]", text)}
        result.update(re.findall(r"\bexport\s+const\s+[A-Za-z_$][\w$]*_STORAGE_KEY\s*=\s*['\"]([^'\"]+)['\"]", text))
        for object_name, body in re.findall(r"\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*\{([^}]+)\}\s*(?:as\s+const)?", text):
            for name, value in re.findall(r"\b([A-Za-z_$][\w$]*)\s*:\s*['\"]([^'\"]+)['\"]", body):
                constants[f"{object_name}.{name}"] = value
        for pair in STORAGE_PATTERN.findall(text):
            result.add(next(g for g in pair if g))
        for name in re.findall(r"\b(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\s*\(\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\s*[,)]", text):
            if name in constants:
                result.add(constants[name])
    return result


def _api(texts: dict[str, str]) -> set[str]:
    result = set()
    for text in texts.values():
        constants = {name: value for name, value in re.findall(r"\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*['\"](/[^'\"]+)['\"]", text)}
        expanded = text
        for _ in range(3):
            for name, value in constants.items():
                expanded = expanded.replace("${" + name + "}", value)
        for name in re.findall(r"\b(?:fetch|apiClient\.(?:get|post|put|patch|delete|request))\s*\(\s*([A-Za-z_$][\w$]*)\s*[,)]", expanded):
            if name in constants:
                result.add(constants[name])
        expanded = re.sub(r"\bconst\s+[A-Za-z_$][\w$]*\s*=\s*['\"]/[^'\"]+['\"]", "", expanded)
        for match in API_PATTERN.finditer(expanded):
            endpoint = re.sub(r"\$\{[^}]+\}", ":param", match.group(1))
            result.add(endpoint)
    return result


def compare_contracts(root: Path, vue_prefix: str = "frontend", react_prefix: str = "frontend-react",
                      entries: list[dict] | None = None, require_complete: bool = False) -> dict:
    tracked = _tracked(root)
    selected = [e for e in (entries or []) if e["status"] == "ported"] if entries is not None else []
    if require_complete and entries is not None and len(selected) != len(entries):
        raise MigrationError("parity cannot pass while manifest entries remain incomplete")
    source_paths = [p for p in tracked if p.startswith(vue_prefix + "/") and not TEST_RE.search(p) and not LAYOUT_RE.search(p)]
    target_paths = [p for p in tracked if p.startswith(react_prefix + "/") and not TEST_RE.search(p) and not LAYOUT_RE.search(p)]
    missing_targets = [p for p in target_paths if not (root / p).is_file()]
    missing_target_set = set(missing_targets)
    target_paths = [p for p in target_paths if p not in missing_target_set]
    source_api = _texts(root, [p for p in source_paths if "/api/" in p or p.endswith("/api.ts")], lambda p: True)
    target_api = _texts(root, [p for p in target_paths if "/api/" in p or p.endswith("/api.ts")], lambda p: True)
    source_locales = _texts(root, [p for p in source_paths if "/locales/" in p], lambda p: p.endswith((".json", ".ts")) and not p.endswith(".d.ts"))
    target_locales = _texts(root, [p for p in target_paths if "/locales/" in p], lambda p: p.endswith((".json", ".ts")) and not p.endswith(".d.ts"))
    source_storage = _texts(root, source_paths, lambda p: p.endswith((".vue", ".ts", ".js")))
    target_storage = _texts(root, target_paths, lambda p: p.endswith((".vue", ".ts", ".tsx", ".js")))
    source_route_files = _texts(root, source_paths, lambda p: p.endswith((".ts", ".js")) and ("/router/" in p or "adminSupport" in p))
    extracted_source_routes = extract_routes(source_route_files)
    source_routes = {r["path"] for r in extracted_source_routes}
    source_routes.update(r["alias"] for r in extracted_source_routes if r.get("alias"))
    target_routes = _route_paths(root, react_prefix)
    source_keys = set().union(*(_locale_keys(p, t) for p, t in source_locales.items())) if source_locales else set()
    target_keys = set().union(*(_locale_keys(p, t) for p, t in target_locales.items())) if target_locales else set()
    comparisons = {
        "routes": ({re.sub(r":[A-Za-z_$][\w$]*", ":param", path) for path in source_routes},
                   {re.sub(r":[A-Za-z_$][\w$]*", ":param", path) for path in target_routes}),
        "api": (_api(source_api), _api(target_api)),
        "i18n": (source_keys, target_keys),
        "storage": (_storage(source_storage), _storage(target_storage)),
    }
    result = {"version": 1, "status": "unverified", "checks": {}, "errors": [f"missing React tracked file: {path}" for path in missing_targets]}
    for name, (source, target) in comparisons.items():
        missing, extra = sorted(source - target), sorted(target - source)
        result["checks"][name] = {"source": len(source), "target": len(target), "missing": missing, "extra": extra, "pass": not missing and not extra}
        if missing or extra:
            result["errors"].append(f"{name}: missing={missing}, extra={extra}")
    result["status"] = "pass" if not result["errors"] and not require_complete else "pass" if not result["errors"] else "fail"
    return result


def parity_check(root: Path, manifest_path: Path, *, vue_prefix: str = "frontend", react_prefix: str = "frontend-react",
                 require_complete: bool = False) -> dict:
    manifest = load_json(manifest_path)
    if not isinstance(manifest, dict) or not isinstance(manifest.get("entries"), list):
        result = compare_contracts(root, vue_prefix, react_prefix)
        result["errors"].insert(0, "invalid manifest: expected an object with an entries array")
        result["status"] = "fail"
        return result
    errors = validate_manifest(root, manifest, require_complete=require_complete,
                               historical_paths=[p for p in _tracked(root) if p.startswith(vue_prefix + "/")])
    try:
        result = compare_contracts(root, vue_prefix, react_prefix, manifest["entries"], require_complete)
    except MigrationError as exc:
        result = {"status": "fail", "errors": [str(exc)], "checks": {}}
    result["errors"] = errors + result["errors"]
    result["status"] = "fail" if result["errors"] else result["status"]
    return result
