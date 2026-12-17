"""Deterministic contract extraction and guarded TS codemod.

Only API/types/constants/locales/pure utils are eligible. This deliberately does
not rewrite components or runtime semantics.
"""
from __future__ import annotations

import re
from pathlib import Path

from .common import MigrationError, read_text, safe_path

ELIGIBLE = {
    "contract": lambda p: "/api/" in p or p.endswith(("/api.ts", "/types.ts", "/types/index.ts")),
    "pure-logic": lambda p: any(f"/{x}/" in p for x in ("utils", "constants", "types", "lib")) or p.endswith((".d.ts",)),
    "locale": lambda p: "/locales/" in p or "/i18n/" in p,
}
SOURCE_SUFFIXES = (".ts", ".tsx", ".js", ".jsx", ".json", ".vue")


def classify(path: str) -> str:
    for kind, predicate in ELIGIBLE.items():
        if predicate(path):
            return kind
    if ".spec." in path or ".test." in path or "/__tests__/" in path or "/e2e/" in path or "/layout-tests/" in path:
        return "test"
    if "/views/" in path or path.endswith("pages/") or "/pages/" in path:
        return "page"
    if "/components/" in path or "/features/" in path or path.endswith(".vue"):
        return "component"
    if re.search(r"\.(?:css|scss|s[ac]ss|svg|png|jpg|jpeg|gif|webp|woff2?|ttf|ico)$", path):
        return "asset"
    if re.search(r"(?:package\.json|lock|vite\.config|eslint|tsconfig|\.env|\.yaml|\.yml)", path.rsplit("/", 1)[-1]):
        return "config"
    return "component"


def extract_contracts(text: str, path: str) -> dict:
    if not path.endswith(SOURCE_SUFFIXES):
        return {"exports": [], "types": [], "constants": [], "localeKeys": [], "functions": [], "endpoints": [], "imports": []}
    endpoints = sorted(set(re.findall(r"['\"`](/[A-Za-z0-9_?=&${}/:.-]+)['\"`]", text)))
    locale_keys = sorted(set(re.findall(r"['\"]([A-Za-z][\w-]*(?:\.[\w-]+)+)['\"]", text))) if "/locales/" in path else []
    return {
        "exports": sorted(set(re.findall(r"\bexport\s+(?:default\s+)?(?:async\s+)?(?:const|let|var|function|class|interface|type|enum)\s+(\w+)", text))),
        "types": sorted(set(re.findall(r"\b(?:export\s+)?(?:interface|type)\s+(\w+)", text))),
        "constants": sorted(set(re.findall(r"\b(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\b", text))),
        "localeKeys": locale_keys,
        "functions": sorted(set(re.findall(r"\b(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(", text))),
        "endpoints": endpoints,
        "imports": sorted({source for pair in re.findall(r"\bfrom\s*['\"]([^'\"]+)['\"]|\bimport\s*\(\s*['\"]([^'\"]+)['\"]", text) for source in pair if source}),
    }


def transform_source(path: str, source: str) -> tuple[str, list[str]]:
    """Conservative codemod: strip Vue SFC wrapper and Vue type-only imports.

    Returns (output, warnings). The caller must review all warnings; complex SFCs
    are refused. No automatic correctness is claimed.
    """
    kind = classify(path)
    if kind not in ("contract", "pure-logic", "locale"):
        raise MigrationError(f"automatic migration is not permitted for {kind}: {path}")
    warnings = []
    if path.endswith(".vue"):
        raise MigrationError("Vue SFCs require dossier-guided manual migration")
    output = source
    # Vue imports are not portable; fail closed instead of silently preserving them.
    if re.search(r"\bfrom\s*['\"]vue(?:['\"]|/)|\bimport\s*\(\s*['\"]vue(?:/|['\"])", source):
        raise MigrationError(f"Vue runtime import requires manual migration: {path}")
    if re.search(r"\b(?:ref|reactive|computed|onMounted|onUnmounted|watch|nextTick|defineStore)\s*\(", source):
        raise MigrationError(f"reactive/lifecycle semantics require manual migration: {path}")
    if re.search(r"\$t\s*\(|\bi18n\.t\s*\(", source):
        warnings.append("Translation call syntax requires manual adaptation to the React i18n binding.")
    if re.search(r"\b(localStorage|sessionStorage)\b", source):
        warnings.append("Storage schema and persistence behavior require parity tests.")
    if re.search(r"@/", output):
        warnings.append("Vue aliases and package imports must be checked against the target tsconfig.")
    if re.search(r"\.vue['\"]", output):
        raise MigrationError(f"Vue component import requires manual migration: {path}")
    return output, warnings


def codemod(root: Path, source_path: str, target_path: str) -> dict:
    source = read_text(root, source_path)
    target = safe_path(root, target_path)
    if target.exists():
        raise MigrationError(f"refusing to overwrite {target}")
    output, warnings = transform_source(source_path, source)
    contract = extract_contracts(source, source_path)
    return {"source": source_path, "target": target_path, "content": output,
            "contract": contract, "warnings": warnings}
