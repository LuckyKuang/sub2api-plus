"""Maintained validation commands shared by local submission and CI.

Coverage ownership: docs/CI_VALIDATION.md. CI success is not local proof.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from pathlib import Path
from typing import Sequence


@dataclass(frozen=True)
class ValidationStep:
    name: str
    command: Sequence[str]
    cwd: Path
    lane: str


def frontend_install_command() -> list[str]:
    # pnpm 9 otherwise exits zero at a closed-stdin modules-purge prompt.
    # Only the validation-owned dependency mount may be rebuilt this way.
    return ["pnpm", "--dir", "frontend", "install", "--frozen-lockfile",
            "--config.confirmModulesPurge=false"]


def full_steps(
    root: Path, *, python: str, frontend_workers: int = 2, migration_base: str | None = None,
) -> list[ValidationStep]:
    backend = root / "backend"
    # Run inexpensive policy and deployment gates before Go compilation or
    # frontend work so a deterministic failure stops the serial full matrix
    # early. The complete inventory below remains authoritative.
    policy_steps = [
        ValidationStep(
            "Redis health regressions",
            [python, "deploy/tests/test_redis_health.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Compress CLI self-tests",
            [python, "skills/compress-cli/tests/test_compress_cli.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Push CLI self-tests",
            [python, "skills/push-cli/tests/test_push_cli.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Release CLI self-tests",
            [python, "skills/release-cli/tests/test_release_cli.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Admin CLI self-tests",
            ["node", "--test", "skills/sub2api-admin/tests/test_sub2api_admin.cjs"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Release policy tests",
            [python, "tools/test_release_policy.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Codex outbound identity",
            [python, "tools/check_openai_codex_identity.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Codex identity guard tests",
            [python, "tools/test_openai_codex_identity.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "README synchronization",
            [python, "tools/check_readme_sync.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Go test build tags",
            [python, "tools/check_test_build_tags.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Go test build-tag regressions",
            [python, "tools/test_test_build_tags.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Release metadata sources",
            [python, "tools/check_release.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Linux installer syntax",
            ["bash", "-n", "deploy/install.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Binary installer resources",
            ["bash", "deploy/tests/install-runtime-resources-test.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Docker deployment helper syntax",
            ["bash", "-n", "deploy/docker-deploy.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Docker Compose configuration",
            ["sh", "deploy/tests/docker-compose-config-test.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Docker Compose security",
            ["sh", "deploy/tests/docker-compose-security-test.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Docker runtime resources",
            ["sh", "deploy/tests/docker-runtime-resources-test.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Caddy cache policy",
            ["bash", "deploy/test-caddyfile-cache.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Docker Compose gateway environment",
            ["sh", "deploy/tests/docker-compose-gateway-env-test.sh"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "CI validation regressions",
            [python, "tools/test_ci_validation.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Validation scope regressions",
            [python, "tools/test_validation_scope.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Validation operations regressions",
            [python, "tools/test_validation_operations.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Validation workspace regressions",
            [python, "tools/test_validation_workspace.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Seven-provider coverage gate regressions",
            [python, "tools/test_seven_provider_coverage.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Seven-provider browser runner regressions",
            [python, "tools/test_run_seven_provider_browser.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Seven-provider frontend gate regressions",
            [python, "tools/test_seven_provider_frontend.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Release packaging tests",
            [python, "-m", "unittest", "discover", "-s", ".github/release-tools",
             "-p", "test_release_*.py"],
            root,
            "backend-lint-policy",
        ),
        ValidationStep(
            "Release image script syntax",
            ["bash", "-n", ".github/release-tools/release-images.sh"],
            root,
            "backend-lint-policy",
        ),
    ]
    if migration_base is not None:
        policy_steps.append(
            ValidationStep(
                "Migration policy",
                [python, "tools/check_new_migrations.py", "--base", migration_base],
                root,
                "backend-lint-policy",
            )
        )
    backend_steps = [
        ValidationStep(
            "Go module tidiness",
            ["go", "mod", "tidy", "-diff"],
            backend,
            "backend-tests",
        ),
        ValidationStep(
            "Backend unit tests",
            ["go", "test", "-tags=unit", "./..."],
            backend,
            "backend-tests",
        ),
        ValidationStep(
            "Backend integration tests",
            ["go", "test", "-count=1", "-tags=integration", "./..."],
            backend,
            "backend-tests",
        ),
        ValidationStep(
            "Seven-provider required unit regressions",
            [python, "tools/check_seven_provider_coverage.py", "--profile", "unit"],
            root,
            "backend-tests",
        ),
        ValidationStep(
            "Seven-provider required integration regressions",
            [python, "tools/check_seven_provider_coverage.py", "--profile", "integration"],
            root,
            "backend-tests",
        ),
        ValidationStep(
            "Backend lint",
            ["golangci-lint", "run", "./..."],
            backend,
            "backend-lint-policy",
        ),
    ]
    frontend_steps = [
        ValidationStep(
            "Frontend frozen install",
            frontend_install_command(),
            root,
            "frontend",
        ),
        ValidationStep(
            "Frontend lint",
            ["pnpm", "--dir", "frontend", "run", "lint:check"],
            root,
            "frontend",
        ),
        ValidationStep(
            "Frontend typecheck",
            ["pnpm", "--dir", "frontend", "run", "typecheck"],
            root,
            "frontend",
        ),
        ValidationStep(
            "Frontend tests",
            [
                "pnpm",
                "--dir",
                "frontend",
                "run",
                "test:run",
                f"--maxWorkers={frontend_workers}",
            ],
            root,
            "frontend",
        ),
        ValidationStep(
            "Seven-provider required frontend regressions",
            [python, "tools/check_seven_provider_frontend.py"],
            root,
            "frontend",
        ),
        ValidationStep(
            "Frontend production build",
            ["pnpm", "--dir", "frontend", "run", "build"],
            root,
            "frontend",
        ),
    ]
    return [*policy_steps, *backend_steps, *frontend_steps]


# CI adds security/workflow/config coverage; it does not remove any local step.
CI_STEP_NAMES = {
    "deployment-config": (
        "Linux installer syntax", "Binary installer resources",
        "Docker deployment helper syntax", "Docker Compose configuration", "Docker Compose security",
        "Docker Compose gateway environment", "Docker runtime resources",
        "Caddy cache policy",
        "Redis health regressions",
    ),
    "test-unit": ("Go module tidiness", "Backend unit tests", "Seven-provider required unit regressions"),
    "test-integration": ("Backend integration tests", "Seven-provider required integration regressions"),
    "frontend": (
        "Frontend frozen install", "Frontend lint", "Frontend typecheck",
        "Frontend tests", "Seven-provider required frontend regressions", "Frontend production build",
    ),
    "golangci-lint": ("Backend lint",),
    "repository-policy": (
        "Compress CLI self-tests", "Push CLI self-tests", "Release CLI self-tests", "Admin CLI self-tests",
        "Release policy tests", "Codex outbound identity", "Codex identity guard tests", "README synchronization",
        "Go test build tags", "Go test build-tag regressions",
        "CI validation regressions", "Validation scope regressions", "Release metadata sources", "Migration policy",
        "Validation operations regressions", "Validation workspace regressions",
        "Seven-provider coverage gate regressions",
        "Seven-provider browser runner regressions",
        "Seven-provider frontend gate regressions",
        "Release packaging tests", "Release image script syntax",
    ),
}
CI_LANES = (*CI_STEP_NAMES, "goreleaser-config", "backend-security", "frontend-security")


def focused_steps(
    root: Path, scope: dict[str, object], *, python: str,
    frontend_workers: int = 2, migration_base: str | None = None,
) -> list[ValidationStep]:
    """Return the deterministic impact-selected subset of the full inventory."""
    full = {step.name: step for step in full_steps(
        root, python=python, frontend_workers=frontend_workers, migration_base=migration_base,
    )}
    paths = scope["paths"]
    packages = scope["go_packages"]
    frontend_files = scope["frontend_files"]
    steps = [full["Validation scope regressions"], full["CI validation regressions"]]
    if any(path.startswith("README") for path in paths):
        steps.append(full["README synchronization"])
    if any(path.startswith("backend/") and path.endswith("_test.go") for path in paths):
        steps.extend([full["Go test build tags"], full["Go test build-tag regressions"]])

    if packages:
        for name in ("Backend unit tests", "Backend integration tests", "Backend lint"):
            step = full[name]
            steps.append(replace(step, command=[*step.command[:-1], *packages]))
    if frontend_files:
        if not scope["frontend_full"]:
            full["Frontend tests"] = replace(full["Frontend tests"], command=[
                "pnpm", "--dir", "frontend", "exec", "vitest", "related", "--run",
                "--passWithNoTests", f"--maxWorkers={frontend_workers}", *frontend_files,
            ])
        steps.extend(full[name] for name in CI_STEP_NAMES["frontend"]
                     if name != "Seven-provider required frontend regressions")
    if "deployment-config" in scope["lanes"]:
        steps.extend(full[name] for name in CI_STEP_NAMES["deployment-config"])
    return steps


def ci_steps(
    root: Path, lane: str, *, python: str, base: str,
    profile: str = "full", scope: dict[str, object] | None = None,
) -> list[ValidationStep]:
    if profile == "focused":
        if scope is None:
            raise ValueError("focused CI validation requires an exact scope")
        names = set(CI_STEP_NAMES[lane])
        return [step for step in focused_steps(root, scope, python=python, migration_base=base)
                if step.name in names]
    steps = {step.name: step for step in full_steps(
        root, python=python, migration_base=base,
    )}
    return [steps[name] for name in CI_STEP_NAMES[lane]]
