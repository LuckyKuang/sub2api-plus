#!/usr/bin/env python3
"""Validate the Sub2API Plus root AGENTS.md contract."""

from __future__ import annotations

import argparse
import re
from pathlib import Path
from typing import Sequence


ROOT = Path(__file__).resolve().parents[3]

REQUIRED_CATEGORIES = (
    "Scope",
    "Sources",
    "Dependencies",
    "Generated Code",
    "Interfaces",
    "Migrations",
    "Configuration",
    "Protocol Documentation",
    "README",
    "Locales",
    "Codex Identity",
    "Outbound Identity",
    "Security Audit",
    "OpenSpec",
    "Secrets",
    "Documented Commands",
    "Documentation Maintenance",
    "Implementation",
    "Design",
    "Test Design",
    "Verification",
    "Push",
    "Submit PR",
    "Release Promotion",
    "Release Notes",
    "Release Consistency",
    "Release Flow",
    "Publication Safety",
    "Upstream Merge",
    "Local Skill",
)

REQUIRED_PATHS = (
    "backend/cmd/server/VERSION",
    "backend/go.mod",
    "frontend/package.json",
    "frontend/pnpm-lock.yaml",
    ".tool-versions",
    "CONTRIBUTING.md",
    "docs/RELEASING.md",
    "UPSTREAM.md",
    "backend/migrations/README.md",
    "deploy/",
    "README.md",
    "README_CN.md",
    "README_JA.md",
    "docs/SECURITY_AUDIT_CONTENT_COVERAGE.md",
    "docs/OUTBOUND_IDENTITY.md",
    "skills/compress-cli",
    "skills/task-cli/SKILL.md",
    "skills/push-cli",
    "skills/release-cli",
)

PROTECTED_FRAGMENTS = {
    "Outbound Identity": (
        "Every provider-bound request must use a trusted User-Agent/client identifier/version triple under docs/OUTBOUND_IDENTITY.md",
        "OAuth, setup-token, API Key, upstream, Bedrock, Vertex/service_account, compatible suppliers, and new account types have no bypass",
        "Preserve the Codex Identity contract unchanged",
        "Non-Codex precedence: valid credential-owning account > configured global preset/type default > valid environment/compiled default; empty/invalid candidates fall through atomically as documented",
        "Inbound headers, generic overrides, cached fingerprints, SDK defaults, classification, and adapters must not select or overwrite identity",
        "Reuse the same-account snapshot across HTTP/WS, retries, probes, discovery, usage, OAuth, and batch paths; failover resolves the new credential owner",
        "Apply before signing and preserve signed declarations at send time",
        "Render only provider-defined identity headers and keep companion/body declarations coherent",
        "Version-only updates preserve source, client family, identifier, OS, architecture, terminal, and SDK fingerprint",
        "New types/paths, version/dependency upgrades, and upstream merges must preserve this contract and pass source/default, header/body, transport-path, signing, failover, and fingerprint regressions; synchronize owning docs and tests before merge",
        "Do not weaken identity rules or checks to accommodate upstream behavior",
    ),
    "Codex Identity": (
        "credentials.user_agent > valid global openai_codex_user_agent > compiled default",
        "Empty/invalid candidates fall through only to the next source",
        "Manual version updates may update only selected identity version declarations and must not change source, client family, Originator, OS, architecture, or terminal fingerprint; automatic Codex version synchronization is prohibited",
        "Inbound headers, generic overrides, request classification, retries, probes, and upstream merges must not bypass precedence",
        "Keep User-Agent, Originator, and Version coherent",
        "source-priority matrix",
        "all outbound-path tests",
    ),
    "Security Audit": (
        "Ingress audit ordering is an immutable security boundary",
        "Every accepted HTTP/WS request or turn",
        "before account selection, billing, concurrency acquisition, upstream writes, or other side effects",
        "API-key/OAuth account type, session affinity",
        "routing, retries, probes, protocol adapters, transforms, request classification, and upstream merges must not bypass this boundary",
        "Content Moderation and Prompt Audit must consume the same canonical protocol extraction contract",
        "Extraction compatibility follows v0.1.177+custom.003",
        "unknown item types, unknown Responses/Live frames, unknown sibling fields, valid-JSON unrecognized structures",
        "pass through without an audit-derived block",
        "Successfully extracted sibling content remains auditable",
        "must not become policy violations, unavailable decisions, HTTP 503 responses, or WebSocket closes",
        "Every extraction, evaluation, or audit-dependency exception must emit a structured log",
        "request ID, endpoint, protocol, stage, stable error code/reason, and available byte counts",
        "without raw content, credentials, or unsanitized user fields",
        "Invalid syntax remains the endpoint basic-validation responsibility",
        "docs/SECURITY_AUDIT_CONTENT_COVERAGE.md",
        "real-payload semantic tests for both engines",
        "HTTP/WS/account-type pass-through and side-effect-order tests",
    ),
    "OpenSpec": (
        "local untracked openspec/changes/ plans",
        "cross-cutting public API",
        "security-boundary",
        "multi-module changes",
        "Do not commit openspec/changes/",
        "owning documentation and tests",
    ),
    "Secrets": (
        "Never commit credentials, tokens, production configuration, or user data",
    ),
    "Documented Commands": (
        "repository scripts or Make targets",
        "verify syntax, supported version, and execution environment",
    ),
    "Documentation Maintenance": (
        "For descriptive documentation and implementation conventions only:",
        "When a repository’s documentation and its existing code disagree, follow the conventions used in the existing code, and in your final reply point out each inconsistency you found between the documentation and the code.",
        "Explicit current requirements, security boundaries, and authoritative protocol/test contracts take precedence over existing implementation",
        "When issues or changes are found during use, update all affected documentation, rules, skills, and their owning references/scripts/tests in the same change",
        "Report each discovered inconsistency with documentation/code locations, resolution, and any remaining external/read-only update with its reason",
        "Follow CONTRIBUTING.md#documentation-and-skill-maintenance",
    ),
    "Test Design": (
        "Derive test scenarios and expected results independently from business requirements, acceptance criteria, and authoritative contracts",
        "All unit tests must be written around distinct business scenarios; never reverse-infer test scenarios, assertions, or expected values from implementation code",
        "Do not infer correctness from current implementation or compute expected results with the code under test",
        "Cover applicable success, failure, boundary, and required/forbidden side effects",
        "When implementation conflicts with requirements, fix the implementation; never weaken assertions or change expectations merely to make tests pass",
        "Fake-green tests are prohibited: no test may be added, relaxed, skipped, narrowed, deleted, or re-anchored to make a run green",
        "Defect regressions must detect the original incorrect behavior",
        "Passing tests or coverage percentages alone do not establish business correctness",
        "Follow CONTRIBUTING.md#requirement-based-test-design",
    ),
    "Verification": (
        "All validation must run in Colima Docker containers on macOS",
        "macOS deployments also use Colima Docker",
        "Docker inside WSL2 Debian/Ubuntu on Windows",
        "Docker on Linux",
        "On Windows, validation must use an independent checkout on the WSL2 Linux filesystem",
        "/mnt/* Windows mounts are forbidden",
        "commit and push host edits, then pull the WSL checkout before container validation",
        "Run every full local validation matrix serially, including automatic escalation and release candidates",
        "Host-side validation is forbidden",
        "After every validation remove project validation containers, temporary resources, and historical writable snapshots",
        "Retain only project validation images and dependency caches whose deterministic identities match the current pinned toolchain and dependency-lock inputs",
        "Remove stale project validation generations without pruning unrelated projects or global runtime resources",
    ),
    "Push": (
        "skills/push-cli push",
        "Never target the repository default branch",
    ),
    "Submit PR": (
        "skills/push-cli submit-pr",
        "focused impact profile",
        "release/* candidates require the full profile",
        "scope digest",
        "deterministic finalization tree",
        "release-finalization",
        "Verification container environment",
        "focused checks use the same container environment",
        "Retain the local proof until enforceable trusted CI origin and protected cutover are verified",
    ),
    "Release Promotion": (
        "skills/release-cli",
        "exact typed submit-pr proof",
        "Independently regenerate release-finalization trees",
        "without admin bypass",
        "Release metadata validation must not repeat the complete local application matrix",
        "Release candidates require successful full PR-head CI and Security Scan plus exact merge parents/tree",
        "Main pushes must not repeat the full matrix",
        "Finalization requires successful focused PR gates and completes only after verifying exact merge parents/tree, main containment, and its deterministic [skip ci] merge subject",
        "Finalization branch commits must not skip PR workflows; no main-push validation workflow is triggered",
        "Resume already-merged finalization only after independent proof, tree, publication, and merge verification",
    ),
    "Release Flow": (
        "Never push or commit release changes directly to main",
        "Tag only the actual PR merge commit",
        "full PR-head CI/Security Scan and exact merge-tree evidence",
        "reuse that exact evidence rather than rerun the application matrix",
        "separate and resumable",
        "Only real publication may use write permissions and the release Environment; read-only rehearsals cannot authorize publication",
    ),
    "Publication Safety": (
        "release tags, Releases, or publication images",
        "without explicit publication request",
        "Local validation image builds, reuse, and scoped cleanup follow Verification",
        "Read-only release rehearsals may export local OCI archives without publication credentials or external writes",
    ),
    "Release Consistency": (
        "For each release artifact",
        "independently of the current embedded version",
        "Never reuse or retag a published version",
    ),
    "Local Skill": (
        "Any agent adding or changing features can follow skills/task-cli/SKILL.md directly",
        "Use compress-cli at skills/compress-cli",
        "when a request creates, compresses, validates, or updates AGENTS.md repository rules",
    ),
}

CATEGORY_RE = re.compile(r"^\|([^:|]+):(.+)$")


def parse_categories(lines: Sequence[str], errors: list[str]) -> dict[str, str]:
    categories: dict[str, str] = {}
    for line_number, line in enumerate(lines[1:], start=2):
        if not line:
            continue
        if not line.startswith("|"):
            errors.append(
                f"line {line_number} must start with '|': {line.strip() or '<blank>'}"
            )
            continue
        match = CATEGORY_RE.fullmatch(line)
        if match is None:
            errors.append(
                f"line {line_number} must use the '|Category:value' format"
            )
            continue
        category = match.group(1).strip()
        value = match.group(2).strip()
        if not category or not value:
            errors.append(f"line {line_number} has an empty category or value")
            continue
        if category in categories:
            errors.append(f"duplicate category '{category}' at line {line_number}")
            continue
        categories[category] = value
    return categories


def validate_source_paths(
    source_value: str,
    *,
    repo_root: Path,
    errors: list[str],
) -> None:
    for field in source_value.split("|"):
        if "=" not in field:
            continue
        label, raw_path = field.split("=", 1)
        source_path = raw_path.strip()
        candidate = Path(source_path)
        if not source_path:
            errors.append(f"source '{label.strip()}' has an empty path")
            continue
        if candidate.is_absolute() or ".." in candidate.parts:
            errors.append(
                f"source '{label.strip()}' must use a repository-relative path: {source_path}"
            )
            continue
        if not (repo_root / candidate).exists():
            errors.append(
                f"source '{label.strip()}' path does not exist: {source_path}"
            )


def validate_agents(path: Path, *, repo_root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    if not path.is_file():
        return [f"file not found: {path}"]

    lines = path.read_text(encoding="utf-8").splitlines()
    if not lines:
        return ["AGENTS.md is empty"]
    if lines[0] != "# AGENTS.md":
        errors.append("first line must be exactly '# AGENTS.md'")

    categories = parse_categories(lines, errors)
    document = "\n".join(lines)

    for category in REQUIRED_CATEGORIES:
        if category not in categories:
            errors.append(f"missing required category '{category}'")

    for category, fragments in PROTECTED_FRAGMENTS.items():
        value = categories.get(category)
        if value is None:
            continue
        for fragment in fragments:
            if fragment not in value:
                errors.append(
                    f"category '{category}' is missing protected content: {fragment}"
                )

    for required_path in REQUIRED_PATHS:
        if required_path not in document:
            errors.append(f"missing required repository path: {required_path}")
        if not (repo_root / required_path).exists():
            errors.append(f"required repository path does not exist: {required_path}")

    source_value = categories.get("Sources")
    if source_value is not None:
        validate_source_paths(source_value, repo_root=repo_root, errors=errors)

    return errors


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Validate the Sub2API Plus AGENTS.md contract."
    )
    subparsers = parser.add_subparsers(dest="action", required=True)
    check = subparsers.add_parser("check", help="validate without modifying files")
    check.add_argument("path", nargs="?", default="AGENTS.md", type=Path)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.action != "check":
        raise AssertionError(f"unsupported action: {args.action}")

    errors = validate_agents(args.path)
    if errors:
        for error in errors:
            print(f"FAIL: {error}")
        return 1
    print(f"PASS: {args.path} matches the Sub2API Plus AGENTS.md contract")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
