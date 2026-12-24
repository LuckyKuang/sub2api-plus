#!/usr/bin/env python3
"""Classify exact-commit validation scope for pull requests and releases."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

import release_finalization


ROOT = Path(__file__).resolve().parents[1]
SHA_RE = re.compile(r"^[0-9a-f]{40}$")
FOCUSED_PROFILE = "focused"
FULL_PROFILE = "full"
FINALIZATION_PROFILE = "release-finalization"
MAIN_PROFILE = "main"
SCOPE_SCHEMA = 2
RELEASE_CANDIDATE_PREFIX = "release/"
FINALIZATION_PREFIX = release_finalization.FINALIZATION_PREFIX
ALL_LANES = (
    "deployment-config", "test-unit", "test-integration", "frontend",
    "golangci-lint", "repository-policy", "goreleaser-config",
    "backend-security", "frontend-security",
)
FULL_PATH_PREFIXES = (
    ".github/", "tools/", "skills/", "backend/migrations/", "backend/ent/",
    "tools/frontend-migrate/",
)
FULL_PATHS = frozenset({
    "AGENTS.md", "CONTRIBUTING.md", "backend/go.mod", "backend/go.sum",
    "backend/cmd/server/VERSION", "UPSTREAM.md", "deploy/Dockerfile.validation",
    "frontend/package.json", "frontend/pnpm-lock.yaml", "frontend/vitest.config.ts",
    "frontend/vite.config.ts", "frontend-react/package.json",
    "frontend-react/pnpm-lock.yaml", "frontend-react/vitest.config.ts",
    "frontend-react/vite.config.ts", "frontend-migration.json",
    "frontend-unit-crosswalk.json", "frontend-react/scripts/unitParity.mjs",
    "frontend-react/scripts/unitParity.test.mjs",
    "frontend-react/scripts/runUnitParity.mjs",
    "frontend-react/scripts/runUnitParity.test.mjs",
    "tools/frontend-migrate/schemas/frontend-unit-crosswalk.schema.json",
    "docs/CI_VALIDATION.md", "docs/RELEASING.md",
})
HIGH_RISK_PARTS = (
    "auditcontent", "securityaudit", "content_moderation", "prompt_audit",
    "identity", "gateway", "billing", "pricing", "apicompat", "oauth", "stepfun",
)
FRONTEND_FULL_PREFIXES = (
    "src/main.ts", "src/App.vue", "src/router/", "src/stores/", "src/api/",
    "src/components/common/", "src/composables/", "src/styles/",
)
REACT_FRONTEND_FULL_PREFIXES = (
    "src/main.tsx", "src/App.tsx", "src/router/", "src/stores/", "src/api/",
    "src/components/common/", "src/composables/", "src/styles/", "src/i18n/",
)
FRONTEND_SOURCE_SUFFIXES = (".ts", ".tsx", ".js", ".jsx", ".vue")
REACT_FRONTEND_SOURCE_SUFFIXES = (".ts", ".tsx", ".js", ".jsx")
DYNAMIC_IMPORT_RE = re.compile(r"\bimport\s*\(|import\.meta\.glob\s*\(")


class ValidationScopeError(RuntimeError):
    """The exact candidate cannot be classified safely."""


@dataclass(frozen=True)
class ValidationScope:
    profile: str
    base: str
    head: str
    branch: str
    paths: tuple[str, ...]
    lanes: tuple[str, ...]
    go_packages: tuple[str, ...]
    frontend_files: tuple[str, ...]
    frontend_full: bool
    reasons: tuple[str, ...]
    tag: str | None = None
    frontend_react_files: tuple[str, ...] = ()
    frontend_react_full: bool = False

    def payload(self) -> dict[str, object]:
        return {
            "schema": SCOPE_SCHEMA, "profile": self.profile, "base": self.base,
            "head": self.head, "branch": self.branch, "paths": list(self.paths),
            "lanes": list(self.lanes), "go_packages": list(self.go_packages),
            "frontend_files": list(self.frontend_files),
            "frontend_full": self.frontend_full,
            "frontend_react_files": list(self.frontend_react_files),
            "frontend_react_full": self.frontend_react_full,
            "reasons": list(self.reasons), "tag": self.tag,
        }

    def digest(self) -> str:
        payload = json.dumps(self.payload(), sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    def to_dict(self) -> dict[str, object]:
        return {**self.payload(), "scope_digest": self.digest()}


def capture(root: Path, command: Sequence[str]) -> str:
    result = subprocess.run(
        [str(item) for item in command], cwd=root, check=False, text=True,
        encoding="utf-8", errors="replace", stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        raise ValidationScopeError(
            f"{' '.join(str(item) for item in command)} failed with exit code "
            f"{result.returncode}" + (f": {detail[-2000:]}" if detail else "")
        )
    return (result.stdout or "").strip()


def changed_paths(root: Path, base: str, head: str) -> tuple[str, ...]:
    output = capture(root, [
        "git", "diff", "--no-renames", "--name-only", "-z", f"{base}...{head}",
    ])
    return tuple(sorted(path for path in output.split("\0") if path))


def require_sha(value: str, label: str) -> None:
    if SHA_RE.fullmatch(value) is None:
        raise ValidationScopeError(f"{label} must be an exact 40-character lowercase SHA")


def is_release_candidate(branch: str) -> bool:
    return branch.startswith(RELEASE_CANDIDATE_PREFIX) and not branch.startswith(FINALIZATION_PREFIX)


def high_risk_path(path: str) -> bool:
    lowered = path.lower()
    if path in FULL_PATHS or path.startswith(FULL_PATH_PREFIXES):
        return True
    if lowered.startswith("backend/") and any(part in lowered for part in HIGH_RISK_PARTS):
        return True
    if lowered.startswith(("docs/releasing", "docs/ci_validation")):
        return True
    return False


def go_list_graph(root: Path, tags: str) -> tuple[str, dict[str, set[str]]]:
    backend = root / "backend"
    module = capture(backend, ["go", "list", "-m", "-f", "{{.Path}}"])
    template = '{{.ImportPath}}|{{join .Imports " "}} {{join .TestImports " "}} {{join .XTestImports " "}}'
    output = capture(backend, [
        "go", "list", "-mod=readonly", f"-tags={tags}", "-f", template, "./...",
    ])
    graph: dict[str, set[str]] = {}
    for line in output.splitlines():
        if "|" not in line:
            raise ValidationScopeError("go list returned an invalid package graph")
        package, imports = line.split("|", 1)
        graph.setdefault(package, set()).update(imports.split())
    return module, graph


def package_pattern(module: str, package: str) -> str | None:
    prefix = module + "/"
    if package == module:
        return "."
    if not package.startswith(prefix):
        return None
    return "./" + package.removeprefix(prefix)


def go_packages_for_paths(root: Path, paths: tuple[str, ...]) -> tuple[str, ...]:
    seeds: set[str] = set()
    for path in paths:
        if not path.startswith("backend/") or not path.endswith(".go"):
            continue
        relative = Path(path).relative_to("backend")
        parent = relative.parent.as_posix()
        seeds.add("." if parent == "." else "./" + parent)
    if not seeds:
        return ()

    selected: set[str] = set()
    module = ""
    for tags in ("unit", "integration"):
        module, graph = go_list_graph(root, tags)
        patterns = {
            package: pattern
            for package in graph
            if (pattern := package_pattern(module, package)) is not None
        }
        matched = {package for package, pattern in patterns.items() if pattern in seeds}
        if {patterns[package] for package in matched} != seeds:
            raise ValidationScopeError(
                "changed Go packages are absent from the exact-tag package graph"
            )
        reverse: dict[str, set[str]] = {}
        for importer, imports in graph.items():
            for imported in imports:
                reverse.setdefault(imported, set()).add(importer)
        tag_selected: set[str] = set()
        pending = list(matched)
        while pending:
            package = pending.pop()
            if package in tag_selected:
                continue
            tag_selected.add(package)
            pending.extend(reverse.get(package, ()))
        selected.update(tag_selected)
    return tuple(sorted({
        pattern for package in selected
        if (pattern := package_pattern(module, package)) is not None
    }))


def frontend_scope(
    root: Path, head: str, paths: tuple[str, ...], *, tree: str = "frontend",
) -> tuple[tuple[str, ...], bool, tuple[str, ...]]:
    prefix = tree + "/src/"
    source_suffixes = (FRONTEND_SOURCE_SUFFIXES if tree == "frontend"
                       else REACT_FRONTEND_SOURCE_SUFFIXES)
    files = tuple(sorted(
        path.removeprefix(tree + "/") for path in paths
        if path.startswith(prefix) and path.endswith(source_suffixes)
    ))
    if not files:
        return (), False, ()
    full_prefixes = (FRONTEND_FULL_PREFIXES if tree == "frontend"
                     else REACT_FRONTEND_FULL_PREFIXES)
    reasons: list[str] = []
    full = any(
        path in full_prefixes or path.startswith(full_prefixes)
        for path in files
    )
    if full:
        reasons.append(f"shared {tree} entrypoint or module")
    for path in files:
        if path.endswith((".test.ts", ".spec.ts", ".test.tsx", ".spec.tsx",
                          ".test.js", ".spec.js", ".test.jsx", ".spec.jsx")):
            continue
        result = subprocess.run(
            ["git", "show", f"{head}:{tree}/{path}"], cwd=root, check=False,
            text=True, encoding="utf-8", errors="replace", stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        if result.returncode != 0 or DYNAMIC_IMPORT_RE.search(result.stdout or ""):
            full = True
            reasons.append(f"dynamic or unreadable {tree} import")
            break
    return files, full, tuple(sorted(set(reasons)))


def select_lanes(paths: tuple[str, ...], *, backend: bool, frontend: bool) -> tuple[str, ...]:
    lanes = {"repository-policy"}
    if backend:
        lanes.update({"test-unit", "test-integration", "golangci-lint", "backend-security"})
    if frontend:
        lanes.update({"frontend", "frontend-security"})
    if any(path.startswith("deploy/") for path in paths):
        lanes.add("deployment-config")
    if any(path in {".goreleaser.yml", ".goreleaser.yaml", "goreleaser.yml", "Dockerfile", "backend/Dockerfile"} for path in paths):
        lanes.add("goreleaser-config")
    return tuple(sorted(lanes))


def classify(
    root: Path,
    *,
    base: str,
    head: str,
    branch: str,
    default_branch: str,
    event: str,
) -> ValidationScope:
    require_sha(base, "base")
    require_sha(head, "head")
    finalization = release_finalization.classify(
        root, base=base, head=head, branch=branch,
        default_branch=default_branch, event=event,
    )
    if finalization is not None:
        return ValidationScope(
            FINALIZATION_PROFILE, base, head, branch, tuple(sorted(finalization.paths)),
            ("repository-policy",), (), (), False,
            ("deterministic published-release finalization",), finalization.tag,
        )

    paths = changed_paths(root, base, head)
    if event == "push" and branch == default_branch:
        return ValidationScope(MAIN_PROFILE, base, head, branch, paths, (), (), (), False,
                               ("main pushes do not repeat the validation matrix",))
    if event == "schedule" or is_release_candidate(branch):
        reason = "scheduled security scan" if event == "schedule" else "release-candidate branch"
        return ValidationScope(FULL_PROFILE, base, head, branch, paths, ALL_LANES,
                               ("./...",), (), True, (reason,), frontend_react_full=True)

    high_risk = tuple(path for path in paths if high_risk_path(path))
    allowed_roots = ("backend/", "frontend/", "frontend-react/", "docs/", "deploy/", "README", "LICENSE", ".gitignore")
    unknown = tuple(path for path in paths if not path.startswith(allowed_roots))
    if high_risk or unknown or not paths:
        reasons: list[str] = []
        if high_risk:
            reasons.append("high-risk or validation-owned path")
        if unknown:
            reasons.append("unknown path")
        if not paths:
            reasons.append("empty diff")
        return ValidationScope(FULL_PROFILE, base, head, branch, paths, ALL_LANES,
                               ("./...",), (), True, tuple(reasons), frontend_react_full=True)

    backend_paths = tuple(path for path in paths if path.startswith("backend/"))
    frontend_paths = tuple(path for path in paths if path.startswith("frontend/"))
    frontend_react_paths = tuple(path for path in paths if path.startswith("frontend-react/"))
    for tree, tree_paths in (("frontend", frontend_paths), ("frontend-react", frontend_react_paths)):
        suffixes = FRONTEND_SOURCE_SUFFIXES if tree == "frontend" else REACT_FRONTEND_SOURCE_SUFFIXES
        if any(not path.startswith(tree + "/src/") or not path.endswith(suffixes)
               for path in tree_paths):
            return ValidationScope(FULL_PROFILE, base, head, branch, paths, ALL_LANES,
                                   ("./...",), (), True, (f"non-source {tree} configuration or suite",),
                                   frontend_react_full=True)
    if any(not path.endswith(".go") for path in backend_paths):
        return ValidationScope(FULL_PROFILE, base, head, branch, paths, ALL_LANES,
                               ("./...",), (), True, ("non-Go backend runtime asset",),
                               frontend_react_full=True)
    try:
        packages = go_packages_for_paths(root, paths)
    except ValidationScopeError as error:
        return ValidationScope(FULL_PROFILE, base, head, branch, paths, ALL_LANES,
                               ("./...",), (), True, (str(error),), frontend_react_full=True)
    frontend_files, frontend_full, frontend_reasons = frontend_scope(root, head, paths)
    react_files, react_full, react_reasons = frontend_scope(
        root, head, paths, tree="frontend-react",
    )
    lanes = select_lanes(
        paths, backend=bool(backend_paths), frontend=bool(frontend_paths or frontend_react_paths),
    )
    reasons = ("changed-path impact selection", *frontend_reasons, *react_reasons)
    return ValidationScope(FOCUSED_PROFILE, base, head, branch, paths, lanes,
                           packages, frontend_files, frontend_full, reasons,
                           frontend_react_files=react_files, frontend_react_full=react_full)


def scope_from_dict(data: object) -> ValidationScope:
    if not isinstance(data, dict):
        raise ValidationScopeError("validation scope must be an object")
    expected = {"schema", "profile", "base", "head", "branch", "paths", "lanes",
                "go_packages", "frontend_files", "frontend_full", "frontend_react_files",
                "frontend_react_full", "reasons", "tag", "scope_digest"}
    if set(data) != expected or data.get("schema") != SCOPE_SCHEMA:
        raise ValidationScopeError("validation scope has an invalid schema")
    if data.get("profile") not in {FOCUSED_PROFILE, FULL_PROFILE, FINALIZATION_PROFILE, MAIN_PROFILE}:
        raise ValidationScopeError("validation scope has an invalid profile")
    require_sha(str(data.get("base")), "scope base")
    require_sha(str(data.get("head")), "scope head")
    for key in ("paths", "lanes", "go_packages", "frontend_files", "frontend_react_files", "reasons"):
        if not isinstance(data.get(key), list) or any(not isinstance(item, str) for item in data[key]):
            raise ValidationScopeError(f"validation scope {key} must be a string list")
    if not isinstance(data.get("branch"), str) or not isinstance(data.get("frontend_full"), bool):
        raise ValidationScopeError("validation scope has invalid branch or frontend mode")
    if not isinstance(data.get("frontend_react_full"), bool):
        raise ValidationScopeError("validation scope has invalid React frontend mode")
    tag = data.get("tag")
    if tag is not None and not isinstance(tag, str):
        raise ValidationScopeError("validation scope tag must be a string or null")
    scope = ValidationScope(
        str(data["profile"]), str(data["base"]), str(data["head"]), str(data["branch"]),
        tuple(data["paths"]), tuple(data["lanes"]), tuple(data["go_packages"]),
        tuple(data["frontend_files"]), data["frontend_full"], tuple(data["reasons"]), tag,
        tuple(data["frontend_react_files"]), data["frontend_react_full"],
    )
    if data.get("scope_digest") != scope.digest():
        raise ValidationScopeError("validation scope digest mismatch")
    return scope


def write_github_output(path: Path | None, scope: ValidationScope) -> None:
    if path is None:
        return
    values = {
        "profile": scope.profile,
        "tag": scope.tag or "",
        "lanes": json.dumps(scope.lanes, separators=(",", ":")),
        "scope": json.dumps(scope.to_dict(), separators=(",", ":"), sort_keys=True)
        if scope.profile == FOCUSED_PROFILE else '{"lanes":[]}',
    }
    with path.open("a", encoding="utf-8") as output:
        for key, value in values.items():
            output.write(f"{key}={value}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", required=True)
    parser.add_argument("--branch", default="")
    parser.add_argument("--default-branch", default="main")
    parser.add_argument("--event", default="pull_request")
    parser.add_argument("--github-output", type=Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        scope = classify(
            ROOT, base=args.base, head=args.head, branch=args.branch,
            default_branch=args.default_branch, event=args.event,
        )
    except (OSError, release_finalization.ReleaseFinalizationError, ValidationScopeError) as error:
        print(f"Validation scope failed: {error}", file=sys.stderr)
        return 1
    write_github_output(args.github_output, scope)
    if args.json:
        print(json.dumps(scope.to_dict(), sort_keys=True, separators=(",", ":")))
    else:
        print(
            f"Validation profile: {scope.profile}; lanes: {', '.join(scope.lanes) or '<none>'}; "
            f"scope: {scope.digest()}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
