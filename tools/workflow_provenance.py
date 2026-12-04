#!/usr/bin/env python3
"""Verify exact release-candidate PR evidence and merge-tree provenance."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from collections.abc import Iterable, Sequence
from urllib.parse import urlencode


SHA_RE = re.compile(r"^[0-9a-f]{40}$")
CANDIDATE_WORKFLOWS = {
    "CI": (".github/workflows/backend-ci.yml", {
        "repository-policy", "deployment-config", "test-unit", "test-unit-arm64",
        "test-integration", "test", "frontend", "golangci-lint", "goreleaser-config",
    }),
    "Security Scan": (".github/workflows/security-scan.yml", {
        "backend-security", "frontend-security",
    }),
}
DEFAULT_WORKFLOWS = tuple(CANDIDATE_WORKFLOWS)


class WorkflowProvenanceError(RuntimeError):
    """The required immutable workflow evidence is absent or unsuccessful."""


def matching_runs(
    runs: Iterable[object],
    *,
    branch: str,
    sha: str,
    event: str = "push",
) -> list[dict[str, object]]:
    return [
        run
        for run in runs
        if isinstance(run, dict)
        and run.get("event") == event
        and run.get("headBranch") == branch
        and run.get("headSha") == sha
    ]


def require_successful_workflows(
    runs: Iterable[object],
    *,
    branch: str,
    sha: str,
    workflows: Sequence[str] = DEFAULT_WORKFLOWS,
    event: str = "push",
) -> list[dict[str, object]]:
    if not branch:
        raise WorkflowProvenanceError("workflow provenance requires a branch")
    if SHA_RE.fullmatch(sha) is None:
        raise WorkflowProvenanceError(
            "workflow provenance requires a 40-character lowercase commit SHA"
        )

    matches = matching_runs(runs, branch=branch, sha=sha, event=event)
    failures: list[str] = []
    for workflow in workflows:
        workflow_runs = [run for run in matches if run.get("workflowName") == workflow]
        if not workflow_runs:
            failures.append(f"{workflow}: missing")
            continue
        for run in workflow_runs:
            status = str(run.get("status") or "unknown")
            conclusion = str(run.get("conclusion") or "pending")
            if status != "completed" or conclusion != "success":
                failures.append(f"{workflow}: {status}/{conclusion}")

    if failures:
        raise WorkflowProvenanceError(
            f"required {branch} workflow evidence failed for {sha}: "
            + "; ".join(failures)
        )
    return matches


def _workflow_name(run: dict[str, object]) -> str:
    # GitHub sets the REST `name` field to the workflow run's display_title
    # when run-name is customized. The path remains the stable workflow identity.
    path = str(run.get("path") or "").partition("@")[0]
    for name, (expected_path, _) in CANDIDATE_WORKFLOWS.items():
        if path == expected_path:
            return name
    return str(run.get("name") or "")


def list_branch_runs(
    repository: str, branch: str, sha: str, *, event: str = "push",
) -> list[object]:
    # REST filtering works with the distribution's gh and avoids dropping older
    # exact-SHA evidence behind an arbitrary recent-run window.
    query = urlencode({"branch": branch, "event": event, "head_sha": sha, "per_page": 100})
    result = subprocess.run(
        [
            "gh",
            "api",
            f"repos/{repository}/actions/runs?{query}",
        ],
        check=False,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        raise WorkflowProvenanceError(
            "unable to query GitHub Actions workflow provenance"
            + (f": {detail[-2000:]}" if detail else "")
        )
    try:
        data = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise WorkflowProvenanceError(
            "GitHub Actions workflow provenance returned invalid JSON"
        ) from error
    if not isinstance(data, dict) or not isinstance(data.get("workflow_runs"), list):
        raise WorkflowProvenanceError(
            "GitHub Actions workflow provenance returned an unexpected value"
        )
    if data.get("total_count", 0) > len(data["workflow_runs"]):
        raise WorkflowProvenanceError("exact-SHA workflow evidence exceeds the complete response window")
    return [
        {"workflowName": _workflow_name(run), "event": run.get("event"),
         "headBranch": run.get("head_branch"), "headSha": run.get("head_sha"),
         "status": run.get("status"), "conclusion": run.get("conclusion"),
         "url": run.get("html_url"), "databaseId": run.get("id"),
         "attempt": run.get("run_attempt"), "path": run.get("path"),
         "title": run.get("display_title"), "headRepository": (run.get("head_repository") or {}).get("full_name")}
        for run in data["workflow_runs"] if isinstance(run, dict)
    ]


def git_output(root: Path, *args: str) -> str:
    result = subprocess.run(
        ["git", *args], cwd=root, check=False, text=True,
        encoding="utf-8", errors="replace", stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        raise WorkflowProvenanceError(
            f"git {' '.join(args)} failed" + (f": {detail[-2000:]}" if detail else "")
        )
    return (result.stdout or "").strip()


def github_json(repository: str, endpoint: str) -> object:
    result = subprocess.run(
        ["gh", "api", f"repos/{repository}/{endpoint}"], check=False, text=True,
        encoding="utf-8", errors="replace", stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        raise WorkflowProvenanceError(
            f"unable to query {endpoint}" + (f": {detail[-2000:]}" if detail else "")
        )
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise WorkflowProvenanceError(f"GitHub returned invalid JSON for {endpoint}") from error


def parse_full_marker(body: str) -> tuple[str, str]:
    matches = re.findall(r"<!--\s*sub2api-submit-pr:\s*(\{.*?\})\s*-->", body, re.DOTALL)
    if len(matches) != 1:
        raise WorkflowProvenanceError("release candidate must contain exactly one validation marker")
    try:
        payload = json.loads(matches[0])
    except json.JSONDecodeError as error:
        raise WorkflowProvenanceError("release-candidate validation marker is invalid JSON") from error
    if not isinstance(payload, dict):
        raise WorkflowProvenanceError("release-candidate validation marker is not an object")
    if payload.get("profile") != "full":
        raise WorkflowProvenanceError("release candidate requires the full validation profile")
    if set(payload) != {"base", "head", "profile"}:
        raise WorkflowProvenanceError("release-candidate validation marker has invalid fields")
    base, head = payload.get("base"), payload.get("head")
    if not isinstance(base, str) or not isinstance(head, str):
        raise WorkflowProvenanceError("release-candidate validation marker has invalid SHAs")
    if SHA_RE.fullmatch(base) is None or SHA_RE.fullmatch(head) is None:
        raise WorkflowProvenanceError("release-candidate validation marker has invalid SHAs")
    return base, head


def latest_commit_status(
    statuses: object, context: str,
) -> dict[str, object] | None:
    if not isinstance(statuses, list):
        raise WorkflowProvenanceError("commit status API returned an unexpected value")
    matches = [
        status for status in statuses
        if isinstance(status, dict) and status.get("context") == context
    ]
    if not matches:
        return None

    def status_order(status: dict[str, object]) -> tuple[str, int]:
        identifier = status.get("id")
        try:
            numeric_id = int(identifier) if isinstance(identifier, (int, str)) else 0
        except ValueError:
            numeric_id = 0
        return str(status.get("updated_at") or status.get("created_at") or ""), numeric_id

    return max(matches, key=status_order)


def require_local_status(repository: str, head: str) -> None:
    data = github_json(repository, f"commits/{head}/status")
    if not isinstance(data, dict):
        raise WorkflowProvenanceError("commit status API returned an unexpected value")
    latest = latest_commit_status(data.get("statuses"), "sub2api/local-validation")
    if latest is None:
        raise WorkflowProvenanceError("release candidate has no full local-validation status")
    if (
        latest.get("state") != "success"
        or latest.get("description") != "Platform-container validation passed"
    ):
        raise WorkflowProvenanceError(
            "release candidate latest full local-validation status is "
            f"{latest.get('state') or 'unknown'}"
        )


def require_candidate_workflows(
    repository: str, *, pr: int, base: str, head: str, branch: str,
) -> None:
    title = f"PR {pr} base {base}"
    runs = [
        run for run in list_branch_runs(repository, branch, head, event="pull_request")
        if isinstance(run, dict)
        and run.get("workflowName") in CANDIDATE_WORKFLOWS
        and str(run.get("path")).partition("@")[0] == CANDIDATE_WORKFLOWS[run["workflowName"]][0]
        and run.get("title") == title
        and str(run.get("headRepository")).lower() == repository.lower()
    ]
    verified = require_successful_workflows(
        runs, branch=branch, sha=head, workflows=DEFAULT_WORKFLOWS, event="pull_request",
    )
    for run in verified:
        run_id, attempt = run.get("databaseId"), run.get("attempt")
        if not isinstance(run_id, int) or not isinstance(attempt, int) or min(run_id, attempt) < 1:
            raise WorkflowProvenanceError("release-candidate workflow run has invalid attempt metadata")
        # A partial rerun inherits successful jobs from earlier attempts of this run.
        data = github_json(repository, f"actions/runs/{run_id}/jobs?filter=all&per_page=100")
        jobs = data.get("jobs") if isinstance(data, dict) else None
        if not isinstance(jobs, list) or data.get("total_count") != len(jobs):
            raise WorkflowProvenanceError("release-candidate workflow job response is incomplete")
        _, required_jobs = CANDIDATE_WORKFLOWS[run["workflowName"]]
        for name in sorted(required_jobs):
            matches = [job for job in jobs if isinstance(job, dict) and job.get("name") == name
                       and isinstance(job.get("run_attempt"), int) and 1 <= job["run_attempt"] <= attempt]
            latest = max((job["run_attempt"] for job in matches), default=0)
            selected = [job for job in matches if job["run_attempt"] == latest]
            if (len(selected) != 1 or selected[0].get("status") != "completed"
                    or selected[0].get("conclusion") != "success"):
                raise WorkflowProvenanceError(f"release-candidate workflow {run_id} requires successful job {name}")


def verify_release_candidate(
    repository: str, default_branch: str, merge_sha: str, *, root: Path,
) -> dict[str, object]:
    if not default_branch:
        raise WorkflowProvenanceError("release provenance requires a default branch")
    if SHA_RE.fullmatch(merge_sha) is None:
        raise WorkflowProvenanceError("release provenance requires an exact merge SHA")
    data = github_json(repository, f"commits/{merge_sha}/pulls")
    if not isinstance(data, list):
        raise WorkflowProvenanceError("commit pull-request API returned an unexpected value")
    candidates = [
        pr for pr in data
        if isinstance(pr, dict)
        and pr.get("merged_at")
        and isinstance(pr.get("base"), dict)
        and pr["base"].get("ref") == default_branch
        and pr.get("merge_commit_sha") == merge_sha
    ]
    if len(candidates) != 1:
        raise WorkflowProvenanceError("release merge must identify exactly one merged default-branch PR")
    pr = candidates[0]
    number = pr.get("number")
    if not isinstance(number, int) or number < 1:
        raise WorkflowProvenanceError("release candidate PR has invalid number")
    head_data = pr.get("head") if isinstance(pr.get("head"), dict) else None
    head = head_data.get("sha") if isinstance(head_data, dict) else None
    branch = head_data.get("ref") if isinstance(head_data, dict) else None
    if not isinstance(head, str) or not isinstance(branch, str) or not branch:
        raise WorkflowProvenanceError("release candidate PR has invalid head metadata")
    if not branch.startswith("release/") or branch.startswith("release/finalize-"):
        raise WorkflowProvenanceError("release candidate PR must use a release/* branch")
    head_repo = head_data.get("repo") if isinstance(head_data, dict) else None
    if not isinstance(head_repo, dict) or str(head_repo.get("full_name", "")).lower() != repository.lower():
        raise WorkflowProvenanceError("release candidate PR must come from the same repository")
    base, marker_head = parse_full_marker(str(pr.get("body") or ""))
    if marker_head != head:
        raise WorkflowProvenanceError("release-candidate marker head differs from the PR head")
    parents = git_output(root, "rev-list", "--parents", "-n", "1", merge_sha).split()
    if parents != [merge_sha, base, head]:
        raise WorkflowProvenanceError("release merge parents differ from the validated base/head")
    if git_output(root, "rev-parse", f"{merge_sha}^{{tree}}") != git_output(root, "rev-parse", f"{head}^{{tree}}"):
        raise WorkflowProvenanceError("release merge tree differs from the fully validated PR head")
    require_local_status(repository, head)
    require_candidate_workflows(repository, pr=number, base=base, head=head, branch=branch)
    return {"pr": number, "base": base, "head": head, "branch": branch,
            "merge": merge_sha, "workflows": list(DEFAULT_WORKFLOWS)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--branch", required=True)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--verify-release-candidate", action="store_true")
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument(
        "--workflow", action="append", dest="workflows",
        help="required workflow name; repeat for more than one",
    )
    args = parser.parse_args()

    try:
        if args.verify_release_candidate:
            evidence = verify_release_candidate(
                args.repository, args.branch, args.sha, root=args.root,
            )
            print(f"Release-candidate provenance passed: {json.dumps(evidence, sort_keys=True)}")
            return 0
        runs = list_branch_runs(args.repository, args.branch, args.sha)
        matches = require_successful_workflows(
            runs, branch=args.branch, sha=args.sha,
            workflows=tuple(args.workflows or DEFAULT_WORKFLOWS),
        )
    except WorkflowProvenanceError as error:
        print(f"Workflow provenance failed: {error}", file=sys.stderr)
        return 1

    names = sorted({str(run.get("workflowName")) for run in matches})
    print(
        f"Workflow provenance passed for {args.branch}@{args.sha}: "
        + ", ".join(names)
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
