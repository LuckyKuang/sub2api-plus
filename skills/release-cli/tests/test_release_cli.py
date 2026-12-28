#!/usr/bin/env python3
"""Focused tests for release-cli state and mutation boundaries."""

from __future__ import annotations

import argparse
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "release_cli.py"
SPEC = importlib.util.spec_from_file_location("release_cli_under_test", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
release_cli = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = release_cli
SPEC.loader.exec_module(release_cli)

TAG = "v1.2.3+custom.009"
FINALIZATION_SUBJECT = "docs(release): mark v1.2.3+custom.009 published [skip ci]"
BASE = "a" * 40
HEAD = "b" * 40
MERGE = "c" * 40
REPOSITORY = "LuckyKuang/sub2api-plus"
ROOT = Path(__file__).resolve().parents[3]


def marker(
    base: str = BASE,
    head: str = HEAD,
    *,
    profile: str = release_cli.FULL_PROFILE,
    tag: str | None = None,
) -> str:
    data = {"base": base, "head": head, "profile": profile}
    if tag is not None:
        data["tag"] = tag
    payload = json.dumps(data, separators=(",", ":"))
    return f"<!-- sub2api-submit-pr: {payload} -->"


def protected_rules(
    *,
    strict: bool = True,
    contexts: frozenset[str] = release_cli.REQUIRED_PR_STATUS_CONTEXTS,
) -> list[dict[str, object]]:
    return [
        {
            "type": "pull_request",
            "parameters": {"allowed_merge_methods": ["merge"]},
        },
        {
            "type": "required_status_checks",
            "parameters": {
                "strict_required_status_checks_policy": strict,
                "required_status_checks": [
                    {"context": context} for context in sorted(contexts)
                ],
            },
        },
    ]


def automated_environment(
    *,
    can_admins_bypass: bool = False,
    rule_types: tuple[str, ...] = ("branch_policy",),
) -> dict[str, object]:
    return {
        "name": release_cli.RELEASE_ENVIRONMENT,
        "can_admins_bypass": can_admins_bypass,
        "protection_rules": [{"type": rule_type} for rule_type in rule_types],
        "deployment_branch_policy": {
            "protected_branches": False,
            "custom_branch_policies": True,
        },
    }


def release_deployment_policies(
    *, name: str = release_cli.RELEASE_TAG_POLICY, kind: str = "tag"
) -> dict[str, object]:
    return {
        "total_count": 1,
        "branch_policies": [{"name": name, "type": kind}],
    }


def tag_ruleset_summary() -> dict[str, object]:
    return {
        "id": 42,
        "target": "tag",
        "enforcement": "active",
        "source_type": "Repository",
    }


def tag_ruleset(
    *,
    rules: tuple[str, ...] = ("deletion", "update"),
    bypass_actors: list[dict[str, object]] | None = None,
) -> dict[str, object]:
    return {
        "id": 42,
        "name": "Protect immutable custom release tags",
        "target": "tag",
        "enforcement": "active",
        "conditions": {
            "ref_name": {
                "include": [release_cli.RELEASE_TAG_RULESET_REF],
                "exclude": [],
            }
        },
        "rules": [{"type": rule_type} for rule_type in rules],
        "bypass_actors": [] if bypass_actors is None else bypass_actors,
    }


def pull_request(
    *,
    state: str = "OPEN",
    base: str = BASE,
    head: str = HEAD,
    merge: str | None = None,
    auto_merge: bool = False,
) -> object:
    return release_cli.PullRequest(
        number=17,
        state=state,
        is_draft=False,
        base_branch="main",
        base_oid=base,
        head_branch="release/candidate",
        head_oid=head,
        head_owner="LuckyKuang",
        head_repository=REPOSITORY,
        merge_state="CLEAN",
        merge_commit=merge,
        auto_merge_enabled=auto_merge,
        body=marker(base, head),
        url="https://github.com/LuckyKuang/sub2api-plus/pull/17",
    )


class ValidationProofTest(unittest.TestCase):
    def test_pull_request_details_uses_rest_base_and_head_shas(self) -> None:
        payload = {
            "number": 17,
            "state": "closed",
            "merged_at": "2026-09-13T10:00:00Z",
            "draft": False,
            "base": {"ref": "main", "sha": BASE},
            "head": {
                "ref": "release/candidate",
                "sha": HEAD,
                "repo": {"owner": {"login": "LuckyKuang"}, "full_name": REPOSITORY},
            },
            "mergeable_state": "clean",
            "merge_commit_sha": MERGE,
            "auto_merge": {"merge_method": "merge", "commit_title": FINALIZATION_SUBJECT},
            "body": marker(),
            "html_url": "https://github.com/LuckyKuang/sub2api-plus/pull/17",
        }
        with mock.patch.object(release_cli, "json_capture", return_value=payload) as capture_json:
            pr = release_cli.pull_request_details(REPOSITORY, 17)
        capture_json.assert_called_once_with(
            ["gh", "api", f"repos/{REPOSITORY}/pulls/17"],
            description="GitHub pull-request API",
        )
        self.assertEqual("MERGED", pr.state)
        self.assertEqual(BASE, pr.base_oid)
        self.assertEqual(HEAD, pr.head_oid)
        self.assertEqual(MERGE, pr.merge_commit)
        self.assertTrue(pr.auto_merge_enabled)
        self.assertEqual(FINALIZATION_SUBJECT, pr.auto_merge_subject)

    def test_marker_requires_exact_base_and_head(self) -> None:
        proof = release_cli.parse_validation_proof(marker())
        self.assertEqual(release_cli.ValidationProof(BASE, HEAD), proof)

    def test_duplicate_marker_is_rejected(self) -> None:
        with self.assertRaisesRegex(release_cli.ReleaseCliError, "exactly one"):
            release_cli.parse_validation_proof(marker() + "\n" + marker())

    def test_release_finalization_marker_requires_matching_tag(self) -> None:
        proof = release_cli.parse_validation_proof(
            marker(profile=release_cli.FINALIZATION_PROFILE, tag=TAG)
        )
        self.assertEqual(
            release_cli.ValidationProof(
                BASE,
                HEAD,
                profile=release_cli.FINALIZATION_PROFILE,
                tag=TAG,
            ),
            proof,
        )

    def test_legacy_untyped_marker_is_rejected(self) -> None:
        payload = json.dumps({"base": BASE, "head": HEAD}, separators=(",", ":"))
        with self.assertRaisesRegex(release_cli.ReleaseCliError, "profile"):
            release_cli.parse_validation_proof(
                f"<!-- sub2api-submit-pr: {payload} -->"
            )

    def test_changed_pr_head_is_rejected(self) -> None:
        pr = pull_request(head="d" * 40)
        pr = release_cli.PullRequest(**{**pr.__dict__, "body": marker(BASE, HEAD)})
        with self.assertRaisesRegex(release_cli.ReleaseCliError, "head changed"):
            release_cli.require_promotable_pr(REPOSITORY, pr, "main")

    def test_latest_local_validation_status_must_match_the_profile(self) -> None:
        success = {
            "context": release_cli.LOCAL_VALIDATION_CONTEXT,
            "state": "success",
            "description": release_cli.VALIDATION_DESCRIPTIONS[release_cli.FULL_PROFILE],
            "id": 1,
            "updated_at": "2026-12-01T00:00:00Z",
        }
        failure = {
            **success,
            "state": "failure",
            "id": 2,
            "updated_at": "2026-12-01T00:01:00Z",
        }
        with mock.patch.object(
            release_cli, "json_capture", return_value={"statuses": [failure, success]},
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "no successful full"):
                release_cli.require_local_validation_status(
                    REPOSITORY, HEAD, release_cli.FULL_PROFILE,
                )


class RepositoryPolicyTest(unittest.TestCase):
    def test_required_contexts_are_emitted_by_pull_request_workflows(self) -> None:
        workflow_job_re = re.compile(r"^  ([a-zA-Z0-9_-]+):\n", re.MULTILINE)
        workflow_jobs: set[str] = set()
        for name in ("backend-ci.yml", "security-scan.yml"):
            workflow = ROOT.joinpath(".github", "workflows", name).read_text(
                encoding="utf-8"
            )
            workflow_jobs.update(workflow_job_re.findall(workflow))

        expected = release_cli.REQUIRED_PR_STATUS_CONTEXTS - {
            "sub2api/local-validation"
        }
        self.assertEqual(expected - workflow_jobs, set())

    def test_auto_merge_must_be_enabled(self) -> None:
        with mock.patch.object(
            release_cli,
            "repository_settings",
            return_value={"allow_auto_merge": False},
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "disabled"):
                release_cli.require_protected_auto_merge(REPOSITORY, "main")

    def test_merge_commit_mode_must_be_enabled(self) -> None:
        with mock.patch.object(
            release_cli,
            "repository_settings",
            return_value={"allow_auto_merge": True, "allow_merge_commit": False},
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "merge-commit"):
                release_cli.require_protected_auto_merge(REPOSITORY, "main")

    def test_required_rules_must_be_present(self) -> None:
        with (
            mock.patch.object(
                release_cli,
                "repository_settings",
                return_value={"allow_auto_merge": True, "allow_merge_commit": True},
            ),
            mock.patch.object(
                release_cli,
                "json_capture",
                return_value=[{"type": "pull_request"}],
            ),
        ):
            with self.assertRaisesRegex(
                release_cli.ReleaseCliError, "required_status_checks"
            ):
                release_cli.require_protected_auto_merge(REPOSITORY, "main")

    def test_branch_must_require_current_head_and_complete_matrix(self) -> None:
        incomplete = release_cli.REQUIRED_PR_STATUS_CONTEXTS - {"backend-security"}
        with (
            mock.patch.object(
                release_cli,
                "repository_settings",
                return_value={"allow_auto_merge": True, "allow_merge_commit": True},
            ),
            mock.patch.object(
                release_cli,
                "json_capture",
                return_value=protected_rules(strict=False, contexts=incomplete),
            ),
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "current"):
                release_cli.require_protected_auto_merge(REPOSITORY, "main")

        with (
            mock.patch.object(
                release_cli,
                "repository_settings",
                return_value={"allow_auto_merge": True, "allow_merge_commit": True},
            ),
            mock.patch.object(
                release_cli,
                "json_capture",
                return_value=protected_rules(contexts=incomplete),
            ),
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "backend-security"):
                release_cli.require_protected_auto_merge(REPOSITORY, "main")

    def test_complete_protected_policy_is_accepted(self) -> None:
        with (
            mock.patch.object(
                release_cli,
                "repository_settings",
                return_value={"allow_auto_merge": True, "allow_merge_commit": True},
            ),
            mock.patch.object(
                release_cli,
                "json_capture",
                return_value=protected_rules(),
            ),
        ):
            release_cli.require_protected_auto_merge(REPOSITORY, "main")


class ReleasePublicationPolicyTest(unittest.TestCase):
    def test_automatic_environment_and_immutable_tag_ruleset_are_accepted(
        self,
    ) -> None:
        with mock.patch.object(
            release_cli,
            "json_capture",
            side_effect=[
                automated_environment(),
                release_deployment_policies(),
                [tag_ruleset_summary()],
                tag_ruleset(),
            ],
        ):
            release_cli.require_automated_release_policy(REPOSITORY)

    def test_environment_reviewers_are_rejected(self) -> None:
        with mock.patch.object(
            release_cli,
            "json_capture",
            return_value=automated_environment(
                rule_types=("required_reviewers", "branch_policy")
            ),
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "not automatic"):
                release_cli.require_automated_release_environment(REPOSITORY)

    def test_environment_admin_bypass_is_rejected(self) -> None:
        with mock.patch.object(
            release_cli,
            "json_capture",
            return_value=automated_environment(can_admins_bypass=True),
        ):
            with self.assertRaisesRegex(
                release_cli.ReleaseCliError, "administrator bypass"
            ):
                release_cli.require_automated_release_environment(REPOSITORY)

    def test_environment_requires_exact_custom_tag_policy(self) -> None:
        with mock.patch.object(
            release_cli,
            "json_capture",
            side_effect=[
                automated_environment(),
                release_deployment_policies(name="v*"),
            ],
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "exactly"):
                release_cli.require_automated_release_environment(REPOSITORY)

    def test_tag_ruleset_must_block_update_and_deletion_without_bypass(self) -> None:
        with mock.patch.object(
            release_cli,
            "json_capture",
            side_effect=[
                [tag_ruleset_summary()],
                tag_ruleset(
                    rules=("deletion",),
                    bypass_actors=[{"actor_type": "RepositoryRole"}],
                ),
            ],
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "no-bypass"):
                release_cli.require_immutable_release_tag_ruleset(REPOSITORY)

    def test_tag_ruleset_must_allow_initial_creation(self) -> None:
        with mock.patch.object(
            release_cli,
            "json_capture",
            side_effect=[
                [tag_ruleset_summary()],
                tag_ruleset(rules=("creation", "deletion", "update")),
            ],
        ):
            with self.assertRaisesRegex(
                release_cli.ReleaseCliError, "initial release-tag creation"
            ):
                release_cli.require_immutable_release_tag_ruleset(REPOSITORY)


class RemoteTagTest(unittest.TestCase):
    def test_annotated_remote_tag_resolves_exact_target_and_subject(self) -> None:
        tag_object = "d" * 40
        with mock.patch.object(
            release_cli,
            "json_capture",
            side_effect=[
                [
                    {
                        "ref": f"refs/tags/{TAG}",
                        "object": {"type": "tag", "sha": tag_object},
                    }
                ],
                {
                    "tag": TAG,
                    "message": f"Sub2API Plus {TAG}\n\nRelease notes",
                    "object": {"type": "commit", "sha": MERGE},
                },
            ],
        ):
            details = release_cli.require_published_remote_tag(REPOSITORY, TAG)

        self.assertEqual(
            release_cli.RemoteTag(True, tag_object, MERGE, f"Sub2API Plus {TAG}"),
            details,
        )

    def test_lightweight_remote_tag_is_rejected(self) -> None:
        with mock.patch.object(
            release_cli,
            "json_capture",
            return_value=[
                {
                    "ref": f"refs/tags/{TAG}",
                    "object": {"type": "commit", "sha": MERGE},
                }
            ],
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "not annotated"):
                release_cli.require_published_remote_tag(REPOSITORY, TAG)


class PromotionTest(unittest.TestCase):
    def test_finalization_check_failures_prevent_auto_merge(self) -> None:
        branch = release_cli.finalization_branch(TAG)
        candidate = release_cli.PullRequest(**{**pull_request().__dict__, "head_branch": branch})
        proof = release_cli.ValidationProof(BASE, HEAD, release_cli.FINALIZATION_PROFILE, TAG)
        for failure_at in (0, 1):
            results = [subprocess.CompletedProcess([], 0, "passed")] * failure_at
            results.append(subprocess.CompletedProcess([], 1, "container check failed"))
            with (
                self.subTest(failure_at=failure_at),
                mock.patch.object(release_cli, "require_clean_worktree"),
                mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
                mock.patch.object(release_cli, "require_protected_auto_merge"),
                mock.patch.object(release_cli, "pull_request_details", return_value=candidate),
                mock.patch.object(release_cli, "require_promotable_pr", return_value=proof),
                mock.patch.object(release_cli, "current_head", return_value=HEAD),
                mock.patch.object(release_cli, "fetch_default_branch", return_value=BASE),
                mock.patch.object(release_cli, "setup_git_transport"),
                mock.patch.object(release_cli, "require_published_remote_tag", return_value=mock.Mock(target=MERGE)),
                mock.patch.object(release_cli, "require_release_workflow_success"),
                mock.patch.object(release_cli, "verify_release"),
                mock.patch.object(release_cli.release_validation, "run", side_effect=results) as checks,
                mock.patch.object(release_cli, "run_step") as step,
                mock.patch.object(release_cli, "require_required_pr_checks") as required,
            ):
                with self.assertRaisesRegex(release_cli.ReleaseCliError, "failed with exit code 1"):
                    release_cli.promote_pull_request(REPOSITORY, 17, TAG, None, "origin")
                self.assertEqual(checks.call_count, failure_at + 1)
                required.assert_not_called()
                step.assert_not_called()

    def test_promote_uses_native_auto_merge_and_waits_for_merge_sha(self) -> None:
        candidate = pull_request()
        merged = pull_request(state="MERGED", merge=MERGE, auto_merge=True)
        proof = release_cli.ValidationProof(BASE, HEAD)
        completed = subprocess.CompletedProcess([], 0, "")
        with (
            mock.patch.object(release_cli, "require_clean_worktree"),
            mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(release_cli, "require_protected_auto_merge"),
            mock.patch.object(
                release_cli,
                "pull_request_details",
                side_effect=[candidate, candidate, merged],
            ),
            mock.patch.object(release_cli, "require_promotable_pr", return_value=proof),
            mock.patch.object(release_cli, "current_head", return_value=HEAD),
            mock.patch.object(release_cli, "fetch_default_branch", return_value=BASE),
            mock.patch.object(release_cli, "setup_git_transport"),
            mock.patch.object(release_cli, "remote_tag_exists", return_value=False),
            mock.patch.object(release_cli, "run_metadata_preflight"),
            mock.patch.object(release_cli, "require_required_pr_checks"),
            mock.patch.object(release_cli.workflow_provenance, "require_candidate_workflows") as workflows,
            mock.patch.object(release_cli, "run_step") as run_step,
            mock.patch.object(release_cli, "run_command", return_value=completed),
            mock.patch.object(release_cli, "require_candidate_merge") as merge_check,
            mock.patch.object(release_cli, "require_candidate_provenance") as provenance,
        ):
            result = release_cli.promote_pull_request(
                REPOSITORY, 17, TAG, Path("release-notes.md"), "origin"
            )

        self.assertEqual(MERGE, result)
        workflows.assert_called_once_with(
            REPOSITORY, pr=17, base=BASE, head=HEAD, branch=candidate.head_branch,
        )
        merge_commands = [call.args[1] for call in run_step.call_args_list]
        self.assertIn(
            [
                "gh",
                "pr",
                "merge",
                "17",
                "--repo",
                REPOSITORY,
                "--auto",
                "--merge",
                "--match-head-commit",
                HEAD,
            ],
            merge_commands,
        )
        self.assertFalse(any("--admin" in command for command in merge_commands))
        merge_check.assert_called_once_with(merged, proof)
        provenance.assert_called_once_with(REPOSITORY, "main", MERGE)

    def test_finalize_promotion_requires_published_tag_and_no_notes(self) -> None:
        final_branch = release_cli.finalization_branch(TAG)
        candidate = release_cli.PullRequest(
            **{**pull_request().__dict__, "head_branch": final_branch}
        )
        proof = release_cli.ValidationProof(
            BASE,
            HEAD,
            profile=release_cli.FINALIZATION_PROFILE,
            tag=TAG,
        )
        with (
            mock.patch.object(release_cli, "require_clean_worktree"),
            mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(release_cli, "require_protected_auto_merge"),
            mock.patch.object(release_cli, "pull_request_details", return_value=candidate),
            mock.patch.object(release_cli, "require_promotable_pr", return_value=proof),
            mock.patch.object(release_cli, "current_head", return_value=HEAD),
            mock.patch.object(release_cli, "fetch_default_branch", return_value=BASE),
            mock.patch.object(release_cli, "setup_git_transport"),
            mock.patch.object(
                release_cli,
                "require_published_remote_tag",
                side_effect=release_cli.ReleaseCliError(
                    "release-finalization promotion requires the published remote tag"
                ),
            ),
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "published remote tag"):
                release_cli.promote_pull_request(REPOSITORY, 17, TAG, None, "origin")


class MainFlowTest(unittest.TestCase):
    def args(self, action: str) -> argparse.Namespace:
        return argparse.Namespace(
            action=action,
            tag=TAG,
            pr=None,
            notes_file=None,
            remote="origin",
            repo_root=Path("/repo"),
        )

    def test_publish_only_pushes_tag(self) -> None:
        args = self.args("publish")
        completed = subprocess.CompletedProcess([], 0, "")
        with (
            mock.patch.object(release_cli, "parse_args", return_value=args),
            mock.patch.object(release_cli, "github_gate", return_value=REPOSITORY),
            mock.patch.object(release_cli, "require_clean_worktree"),
            mock.patch.object(release_cli, "require_publishable_local_tag", return_value=MERGE),
            mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(release_cli, "fetch_default_branch", return_value=MERGE),
            mock.patch.object(release_cli, "run_command", return_value=completed),
            mock.patch.object(release_cli, "remote_tag_exists", return_value=False),
            mock.patch.object(release_cli, "release_details", return_value=None),
            mock.patch.object(
                release_cli, "require_automated_release_policy"
            ) as release_policy,
            mock.patch.object(release_cli, "setup_git_transport"),
            mock.patch.object(release_cli, "run_step") as run_step,
            mock.patch.object(release_cli, "watch_release") as watch,
            mock.patch.object(release_cli, "verify_release") as verify,
        ):
            self.assertEqual(0, release_cli.main())

        run_step.assert_called_once_with(
            "Push exact release tag", ["git", "push", "origin", TAG]
        )
        release_policy.assert_called_once_with(REPOSITORY)
        watch.assert_not_called()
        verify.assert_not_called()

    def test_verify_does_not_watch_workflow(self) -> None:
        args = self.args("verify")
        details = release_cli.RemoteTag(
            True, "d" * 40, MERGE, f"Sub2API Plus {TAG}"
        )
        with (
            mock.patch.object(release_cli, "parse_args", return_value=args),
            mock.patch.object(release_cli, "github_gate", return_value=REPOSITORY),
            mock.patch.object(
                release_cli, "require_published_remote_tag", return_value=details
            ),
            mock.patch.object(release_cli, "require_release_workflow_success") as success,
            mock.patch.object(release_cli, "verify_release") as verify,
            mock.patch.object(release_cli, "watch_release") as watch,
        ):
            self.assertEqual(0, release_cli.main())

        success.assert_called_once_with(REPOSITORY, TAG, MERGE)
        verify.assert_called_once_with(REPOSITORY, TAG)
        watch.assert_not_called()


class ReleaseMonitoringTest(unittest.TestCase):
    def test_monitor_watches_automatic_publication_through_success(self) -> None:
        run = release_cli.WorkflowRun(
            database_id=123,
            url="https://github.com/LuckyKuang/sub2api-plus/actions/runs/123",
            status="in_progress",
            conclusion=None,
        )
        watched = subprocess.CompletedProcess([], 0, "")
        with (
            mock.patch.object(release_cli, "find_release_run", return_value=run),
            mock.patch.object(
                release_cli,
                "workflow_state",
                side_effect=[
                    {
                        "status": "in_progress",
                        "conclusion": None,
                        "jobs": [],
                        "url": run.url,
                    },
                    {
                        "status": "completed",
                        "conclusion": "success",
                        "jobs": [
                            {
                                "name": "Build and publish",
                                "status": "completed",
                            }
                        ],
                        "url": run.url,
                    },
                ],
            ),
            mock.patch.object(
                release_cli, "run_command", return_value=watched
            ) as run_command,
        ):
            release_cli.watch_release(REPOSITORY, TAG, MERGE)

        run_command.assert_called_once_with(
            [
                "gh",
                "run",
                "watch",
                "123",
                "--repo",
                REPOSITORY,
                "--exit-status",
            ],
            timeout=release_cli.WATCH_SECONDS,
        )

    def test_waiting_environment_is_policy_drift(self) -> None:
        run = release_cli.WorkflowRun(
            database_id=123,
            url="https://github.com/LuckyKuang/sub2api-plus/actions/runs/123",
            status="waiting",
            conclusion=None,
        )
        with (
            mock.patch.object(release_cli, "find_release_run", return_value=run),
            mock.patch.object(
                release_cli,
                "workflow_state",
                return_value={
                    "status": "waiting",
                    "conclusion": None,
                    "jobs": [
                        {"name": "Build and publish", "status": "waiting"}
                    ],
                    "url": run.url,
                },
            ),
            mock.patch.object(
                release_cli,
                "require_automated_release_policy",
                side_effect=release_cli.ReleaseCliError(
                    "release environment is not automatic"
                ),
            ),
        ):
            with self.assertRaisesRegex(
                release_cli.ReleaseCliError, "not automatic"
            ):
                release_cli.watch_release(REPOSITORY, TAG, MERGE)

    def test_transient_waiting_environment_continues_when_policy_is_automatic(
        self,
    ) -> None:
        run = release_cli.WorkflowRun(
            database_id=123,
            url="https://github.com/LuckyKuang/sub2api-plus/actions/runs/123",
            status="waiting",
            conclusion=None,
        )
        watched = subprocess.CompletedProcess([], 0, "")
        with (
            mock.patch.object(release_cli, "find_release_run", return_value=run),
            mock.patch.object(
                release_cli,
                "workflow_state",
                side_effect=[
                    {
                        "status": "waiting",
                        "conclusion": None,
                        "jobs": [
                            {"name": "Build and publish", "status": "waiting"}
                        ],
                        "url": run.url,
                    },
                    {
                        "status": "completed",
                        "conclusion": "success",
                        "jobs": [
                            {
                                "name": "Build and publish",
                                "status": "completed",
                            }
                        ],
                        "url": run.url,
                    },
                ],
            ),
            mock.patch.object(
                release_cli, "require_automated_release_policy"
            ) as release_policy,
            mock.patch.object(
                release_cli, "run_command", return_value=watched
            ) as run_command,
        ):
            release_cli.watch_release(REPOSITORY, TAG, MERGE)

        release_policy.assert_called_once_with(REPOSITORY)
        run_command.assert_called_once()


class FinalizationTest(unittest.TestCase):
    def test_container_failure_restores_mapping_before_commit_or_submit(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / "UPSTREAM.md"
            original = f"| `{TAG}` | `v1.2.3` | `{'a' * 40}` | planned |\n"
            path.write_text(original, encoding="utf-8")
            with (
                mock.patch.object(release_cli, "ROOT", root),
                mock.patch.object(release_cli, "require_published_remote_tag", return_value=mock.Mock(target=MERGE)),
                mock.patch.object(release_cli, "require_release_workflow_success"),
                mock.patch.object(release_cli, "verify_release"),
                mock.patch.object(release_cli, "require_clean_worktree"),
                mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
                mock.patch.object(release_cli, "fetch_default_branch", return_value=BASE),
                mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 1, "")),
                mock.patch.object(release_cli, "run_step") as step,
                mock.patch.object(release_cli.release_validation, "run", return_value=subprocess.CompletedProcess([], 1, "Docker unavailable")),
            ):
                with self.assertRaisesRegex(release_cli.ReleaseCliError, "restored UPSTREAM.md"):
                    release_cli.finalize(REPOSITORY, TAG, "origin")
            self.assertEqual(path.read_text(encoding="utf-8"), original)
            self.assertEqual([call.args[0] for call in step.call_args_list], ["Create release-finalization branch"])

    def test_windows_finalization_commits_then_resumes_after_wsl_sync(self):
        # Verification contract: validate the clean planned base, commit/push,
        # then require the independently pulled candidate before focused proof.
        # Failure/stale base must leave Git and mapping unchanged; success must
        # never resubmit a duplicate commit, touch main or publish a local proof.
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            def git(*args):
                return subprocess.run(["git", *args], cwd=root, check=True,
                                      capture_output=True, text=True).stdout.strip()
            git("init", "--quiet", "--initial-branch=main")
            git("config", "user.name", "Finalization Test")
            git("config", "user.email", "finalization@example.invalid")
            path = root / "UPSTREAM.md"
            original = f'| `{TAG}` | `v1.2.3` | `{"a" * 40}` | planned |\n'
            path.write_text(original, encoding="utf-8")
            for name in release_cli.FINALIZATION_ALLOWED_PATHS - {"UPSTREAM.md"}:
                document = root / name
                document.parent.mkdir(parents=True, exist_ok=True)
                document.write_text("Unchanged release documentation fixture\n", encoding="utf-8")
            git("add", ".")
            git("commit", "--quiet", "-m", "base")
            base = git("rev-parse", "HEAD")
            git("update-ref", "refs/remotes/origin/main", base)
            git("switch", "--quiet", "-c", "release/candidate")
            commands = []
            def step(name, command):
                commands.append(command)
                if command[0] == "git":
                    git(*command[1:])
            def metadata(command, *, root):
                self.assertEqual(git("status", "--porcelain"), "")
                required = command[command.index("--require-status") + 1]
                self.assertIn(f"| {required} |", path.read_text(encoding="utf-8"))
                return subprocess.CompletedProcess(command, 0, "passed")
            with (
                mock.patch.object(release_cli, "ROOT", root),
                mock.patch.object(release_cli.platform, "system", return_value="Windows"),
                mock.patch.object(release_cli, "require_published_remote_tag", return_value=mock.Mock(target=MERGE)),
                mock.patch.object(release_cli, "require_release_workflow_success"),
                mock.patch.object(release_cli, "verify_release"),
                mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
                mock.patch.object(release_cli, "fetch_default_branch", return_value=base),
                mock.patch.object(release_cli, "run_step", side_effect=step),
                mock.patch.object(release_cli.release_validation, "run", side_effect=metadata) as validation,
                mock.patch.object(release_cli, "finalization_pr_number", side_effect=[None, None, 17]),
                mock.patch.object(release_cli, "promote_pull_request") as promote,
            ):
                for stale, available in ((True, True), (False, False)):
                    with self.subTest(stale=stale, available=available):
                        with mock.patch.object(release_cli, "current_head", return_value="f" * 40 if stale else base):
                            validation.side_effect = metadata if available else None
                            validation.return_value = subprocess.CompletedProcess([], 1, "WSL mismatch")
                            with self.assertRaises(release_cli.ReleaseCliError):
                                release_cli.finalize(REPOSITORY, TAG, "origin")
                        self.assertEqual(path.read_text(encoding="utf-8"), original)
                        self.assertEqual(git("branch", "--show-current"), "release/candidate")
                        self.assertEqual(git("rev-parse", "HEAD"), base)
                        self.assertEqual(commands, [])
                validation.side_effect = metadata
                with self.assertRaisesRegex(release_cli.PromotionPending, "committed and pushed"):
                    release_cli.finalize(REPOSITORY, TAG, "origin")
                head = git("rev-parse", "HEAD")
                self.assertNotEqual(base, head)
                self.assertEqual(git("rev-parse", "main"), base)
                self.assertEqual(git("rev-parse", "HEAD^"), base)
                self.assertEqual(git("diff", "--name-only", base, head), "UPSTREAM.md")
                self.assertEqual(path.read_text(encoding="utf-8"), original.replace("planned", "published"))
                self.assertEqual(git("status", "--porcelain"), "")
                self.assertEqual(commands[-1][2], "push")
                self.assertFalse(any("submit-pr" in command for command in commands))
                promote.assert_not_called()
                before = len(commands)
                validation.side_effect = None
                validation.return_value = subprocess.CompletedProcess([], 1, "WSL mismatch")
                with self.assertRaises(release_cli.ReleaseCliError):
                    release_cli.finalize(REPOSITORY, TAG, "origin")
                self.assertEqual(git("rev-parse", "HEAD"), head)
                self.assertEqual(len(commands), before)
                promote.assert_not_called()
                validation.side_effect = metadata
                release_cli.finalize(REPOSITORY, TAG, "origin")
                self.assertEqual(git("rev-parse", "HEAD"), head)
                self.assertIn("submit-pr", commands[-1])
                self.assertIn("release-finalization", commands[-1])
                promote.assert_called_once_with(REPOSITORY, 17, TAG, None, "origin")

    def test_unsubmitted_finalization_cannot_resume_on_another_branch(self):
        with (
            mock.patch.object(release_cli, "require_published_remote_tag", return_value=mock.Mock(target=MERGE)),
            mock.patch.object(release_cli, "require_release_workflow_success"),
            mock.patch.object(release_cli, "verify_release"),
            mock.patch.object(release_cli, "require_clean_worktree"),
            mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
            mock.patch.object(release_cli, "fetch_default_branch", return_value=BASE),
            mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 0, "")),
            mock.patch.object(release_cli, "finalization_pr_number", return_value=None),
            mock.patch.object(release_cli, "current_branch", return_value="main"),
            mock.patch.object(release_cli, "run_release_check") as check,
            mock.patch.object(release_cli, "run_step") as step,
        ):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, "check out"):
                release_cli.finalize(REPOSITORY, TAG, "origin")
        check.assert_not_called()
        step.assert_not_called()

    def test_only_absent_pr_allows_unsubmitted_resume(self):
        # Closed/ambiguous/malformed PRs must never become a fresh submission.
        for data in ([], [{"state": "CLOSED", "headRefOid": HEAD, "number": 17}],
                     [{}, {}], {}, None):
            with self.subTest(data=data), mock.patch.object(release_cli, "json_capture", return_value=data):
                if data == []:
                    self.assertIsNone(release_cli.finalization_pr_number(REPOSITORY, "branch", "main", required=False))
                else:
                    with mock.patch.object(release_cli, "current_head", return_value=HEAD):
                        with self.assertRaises(release_cli.ReleaseCliError):
                            release_cli.finalization_pr_number(REPOSITORY, "branch", "main", required=False)

    def test_branch_name_is_deterministic_and_oci_safe(self) -> None:
        self.assertEqual(
            "release/finalize-1.2.3-custom.009",
            release_cli.finalization_branch(TAG),
        )

    def test_finalization_validation_is_mapping_only(self) -> None:
        self.assertEqual(
            [
                sys.executable,
                "tools/check_release.py",
                "--tag",
                TAG,
                "--require-status",
                "published",
                "--mapping-only",
            ],
            release_cli.finalization_metadata_command(TAG),
        )

    def test_delayed_finalization_allows_only_synchronized_release_docs(self) -> None:
        self.assertEqual(
            {
                "UPSTREAM.md",
                "README.md",
                "README_CN.md",
                "README_JA.md",
                "deploy/README.md",
            },
            release_cli.FINALIZATION_ALLOWED_PATHS,
        )


class FinalizationAutomationTest(unittest.TestCase):
    def focused_checks(self):
        # The four proof/guard contexts must execute. Only these five full-suite
        # contexts are irrelevant after deterministic finalization is verified.
        return [
            {"name": name, "bucket": "pass", "state": "SUCCESS"}
            for name in ("sub2api/local-validation", "repository-policy", "test", "backend-security")
        ] + [
            {"name": name, "bucket": "skipping", "state": "SKIPPED"}
            for name in ("deployment-config", "frontend", "golangci-lint",
                         "goreleaser-config", "frontend-security")
        ]

    def test_only_verified_finalization_accepts_enumerated_job_skips(self):
        checks = self.focused_checks()
        with mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 0, json.dumps(checks), "")):
            release_cli.require_required_pr_checks(REPOSITORY, 17, profile="release-finalization")
            with self.assertRaises(release_cli.ReleaseCliError):
                release_cli.require_required_pr_checks(REPOSITORY, 17, profile="full")

    def test_focused_checks_reject_failed_cancelled_unknown_or_missing_evidence(self):
        for index in range(9):
            for bucket, state in (("fail", "FAILURE"), ("cancel", "CANCELLED"), ("skipping", "NEUTRAL")):
                checks = self.focused_checks()
                checks[index] = {**checks[index], "bucket": bucket, "state": state}
                with self.subTest(index=index, bucket=bucket, state=state), \
                     mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 0, json.dumps(checks), "")):
                    with self.assertRaises(release_cli.ReleaseCliError):
                        release_cli.require_required_pr_checks(REPOSITORY, 17, profile="release-finalization")
            checks = self.focused_checks()
            del checks[index]
            with self.subTest(missing=index), \
                 mock.patch.object(release_cli, "DISCOVERY_ATTEMPTS", 1), \
                 mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 0, json.dumps(checks), "")):
                with self.assertRaises(release_cli.PromotionPending):
                    release_cli.require_required_pr_checks(REPOSITORY, 17, profile="release-finalization")
        for index in range(4):
            checks = self.focused_checks()
            checks[index].update(bucket="skipping", state="SKIPPED")
            with self.subTest(skipped_proof=index), \
                 mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 0, json.dumps(checks), "")):
                with self.assertRaises(release_cli.ReleaseCliError):
                    release_cli.require_required_pr_checks(REPOSITORY, 17, profile="release-finalization")
        checks = self.focused_checks() + [{"name": "future-required-check", "bucket": "skipping", "state": "SKIPPED"}]
        with mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 0, json.dumps(checks), "")):
            with self.assertRaises(release_cli.ReleaseCliError):
                release_cli.require_required_pr_checks(REPOSITORY, 17, profile="release-finalization")

    def test_finalization_sets_merge_skip_marker_and_never_waits_for_main_ci(self):
        # User contract: PR checks still run, finalization retains its exact
        # deterministic merge subject, and no main-push matrix is triggered.
        proof = release_cli.ValidationProof(BASE, HEAD, profile="release-finalization", tag=TAG)
        for enabled, subject in ((False, None), (True, None), (True, FINALIZATION_SUBJECT)):
            candidate = release_cli.PullRequest(**{
                **pull_request(auto_merge=enabled).__dict__,
                "head_branch": "release/finalize-1.2.3-custom.009",
                "body": marker(profile="release-finalization", tag=TAG),
                "auto_merge_subject": subject,
            })
            merged = release_cli.PullRequest(**{**candidate.__dict__, "state": "MERGED", "merge_commit": MERGE})
            with (
                self.subTest(enabled=enabled, subject=subject),
                mock.patch.object(release_cli, "require_clean_worktree"),
                mock.patch.object(release_cli, "repository_default_branch", return_value="main"),
                mock.patch.object(release_cli, "require_protected_auto_merge"),
                mock.patch.object(release_cli, "pull_request_details", side_effect=[candidate, candidate, merged]),
                mock.patch.object(release_cli, "require_promotable_pr", return_value=proof),
                mock.patch.object(release_cli, "current_head", return_value=HEAD),
                mock.patch.object(release_cli, "fetch_default_branch", return_value=BASE),
                mock.patch.object(release_cli, "setup_git_transport"),
                mock.patch.object(release_cli, "require_published_remote_tag", return_value=mock.Mock(target="d" * 40)),
                mock.patch.object(release_cli, "require_release_workflow_success"),
                mock.patch.object(release_cli, "verify_release"),
                mock.patch.object(release_cli, "run_release_check"),
                mock.patch.object(release_cli, "require_required_pr_checks") as required,
                mock.patch.object(release_cli, "run_step") as step,
                mock.patch.object(release_cli, "run_command", return_value=subprocess.CompletedProcess([], 0, "")),
                mock.patch.object(release_cli, "capture", side_effect=[BASE + " " + HEAD, "tree", "tree", FINALIZATION_SUBJECT]),
                mock.patch.object(release_cli, "require_candidate_provenance") as provenance,
            ):
                self.assertEqual(release_cli.promote_pull_request(REPOSITORY, 17, TAG, None, "origin"), MERGE)
            required.assert_called_once_with(REPOSITORY, 17, profile="release-finalization")
            provenance.assert_not_called()
            commands = [call.args[1] for call in step.call_args_list]
            if enabled and subject == FINALIZATION_SUBJECT:
                self.assertEqual(commands, [])
            else:
                self.assertEqual(commands[-1], [
                    "gh", "pr", "merge", "17", "--repo", REPOSITORY,
                    "--auto", "--merge", "--match-head-commit", HEAD,
                    "--subject", FINALIZATION_SUBJECT,
                ])
                self.assertEqual(len(commands), 2 if enabled else 1)
                if enabled:
                    self.assertEqual(commands[0][-1], "--disable-auto")
            self.assertFalse(any("--admin" in command for command in commands))

    def test_real_merge_verification_binds_subject_parents_and_tree(self):
        # Exercise real Git metadata, including a merge whose subject claims
        # finalization but whose tree includes an extra change.
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            def git(*args):
                return subprocess.run(["git", *args], cwd=root, check=True,
                                      capture_output=True, text=True).stdout.strip()
            git("init", "--quiet")
            git("config", "user.name", "Finalization Test")
            git("config", "user.email", "finalization@example.invalid")
            (root / "UPSTREAM.md").write_text("planned\n")
            git("add", ".")
            git("commit", "--quiet", "-m", "base")
            base = git("rev-parse", "HEAD")
            git("checkout", "--quiet", "-b", "release/finalize-1.2.3-custom.009")
            (root / "UPSTREAM.md").write_text("published\n")
            git("commit", "--quiet", "-am", "docs(release): mark published")
            head = git("rev-parse", "HEAD")
            proof = release_cli.ValidationProof(base, head, profile="release-finalization", tag=TAG)
            branch_tree = git("rev-parse", "HEAD^{tree}")
            for subject, tree, parents, accepted in (
                (FINALIZATION_SUBJECT, branch_tree, [base, head], True),
                ("docs(release): mark published", branch_tree, [base, head], False),
                ("unrelated change [skip ci]", branch_tree, [base, head], False),
                (FINALIZATION_SUBJECT, branch_tree, [head, base], False),
                (FINALIZATION_SUBJECT, branch_tree, [head], False),
            ):
                commit_args = ["commit-tree", tree]
                for parent in parents:
                    commit_args.extend(["-p", parent])
                merge = git(*commit_args, "-m", subject)
                pr = release_cli.PullRequest(**{**self.merged().__dict__, "merge_commit": merge})
                with self.subTest(subject=subject, parents=parents), mock.patch.object(release_cli, "ROOT", root):
                    if accepted:
                        release_cli.require_finalization_merge(pr, proof, TAG)
                    else:
                        with self.assertRaises(release_cli.ReleaseCliError):
                            release_cli.require_finalization_merge(pr, proof, TAG)
            (root / "unrelated.py").write_text("print('extra change')\n")
            git("add", ".")
            unexpected_tree = git("write-tree")
            merge = git("commit-tree", unexpected_tree, "-p", base, "-p", head, "-m", FINALIZATION_SUBJECT)
            pr = release_cli.PullRequest(**{**self.merged().__dict__, "merge_commit": merge})
            with mock.patch.object(release_cli, "ROOT", root):
                with self.assertRaisesRegex(release_cli.ReleaseCliError, "tree differs"):
                    release_cli.require_finalization_merge(pr, proof, TAG)

    def test_check_discovery_pending_is_distinct_from_api_and_failed_checks(self):
        cases = [
            (subprocess.CompletedProcess([], 8, json.dumps([{'name': 'test', 'bucket': 'pending'}]), ''), release_cli.PromotionPending),
            (subprocess.CompletedProcess([], 1, '', 'no checks reported'), release_cli.PromotionPending),
            (subprocess.CompletedProcess([], 1, '', "no required checks reported on the 'release/finalize-test' branch"), release_cli.PromotionPending),
            (subprocess.CompletedProcess([], 1, '', 'HTTP 503'), release_cli.ReleaseCliError),
            (subprocess.CompletedProcess([], 0, json.dumps([{'name': 'test', 'bucket': 'skipping'}]), ''), release_cli.ReleaseCliError),
            (subprocess.CompletedProcess([], 0, json.dumps([{'name': 'test', 'bucket': 'cancel'}]), ''), release_cli.ReleaseCliError),
        ]
        for result, expected in cases:
            with self.subTest(result=result), mock.patch.object(release_cli, 'DISCOVERY_ATTEMPTS', 1), \
                 mock.patch.object(release_cli, 'run_command', return_value=result):
                with self.assertRaises(expected) as error:
                    release_cli.require_required_pr_checks(REPOSITORY, 17)
                if expected is release_cli.ReleaseCliError:
                    self.assertNotIsInstance(error.exception, release_cli.PromotionPending)

    def test_all_required_checks_must_be_successful(self):
        # Required contexts from docs/RELEASING.md, independent of CLI constants.
        names = ('sub2api/local-validation', 'deployment-config', 'test', 'frontend',
                 'golangci-lint', 'goreleaser-config', 'repository-policy',
                 'backend-security', 'frontend-security')
        checks = [{'name': name, 'bucket': 'pass'} for name in names]
        with mock.patch.object(release_cli, 'run_command', return_value=subprocess.CompletedProcess([], 0, json.dumps(checks), '')):
            release_cli.require_required_pr_checks(REPOSITORY, 17)
        with mock.patch.object(release_cli, 'DISCOVERY_ATTEMPTS', 1), \
             mock.patch.object(release_cli, 'run_command', return_value=subprocess.CompletedProcess([], 0, json.dumps(checks[:-1]), '')):
            with self.assertRaises(release_cli.PromotionPending):
                release_cli.require_required_pr_checks(REPOSITORY, 17)

    def merged(self):
        return release_cli.PullRequest(**{**pull_request(state='MERGED', merge=MERGE).__dict__,
            'head_branch': release_cli.finalization_branch(TAG),
            'body': marker(profile=release_cli.FINALIZATION_PROFILE, tag=TAG)})

    def test_merged_resume_verifies_merge_and_publication_without_waiting_for_main_ci(self):
        pr = self.merged()
        with mock.patch.object(release_cli, 'current_head', return_value=HEAD), \
             mock.patch.object(release_cli, 'require_local_validation_status') as status, \
             mock.patch.object(release_cli, 'fetch_default_branch'), \
             mock.patch.object(release_cli, 'capture', side_effect=[BASE + ' ' + HEAD, 'tree', 'tree', FINALIZATION_SUBJECT]), \
             mock.patch.object(release_cli, 'run_step') as steps, \
             mock.patch.object(release_cli, 'require_published_remote_tag', return_value=mock.Mock(target='d' * 40)) as tag, \
             mock.patch.object(release_cli, 'require_release_workflow_success') as workflow, \
             mock.patch.object(release_cli, 'verify_release') as published, \
             mock.patch.object(release_cli, 'run_release_check') as focused, \
             mock.patch.object(release_cli, 'require_candidate_provenance') as provenance:
            result = release_cli.resume_merged_finalization(REPOSITORY, pr, TAG, 'origin', 'main')
        self.assertEqual(result, MERGE)
        status.assert_called_once_with(REPOSITORY, HEAD, release_cli.FINALIZATION_PROFILE)
        tag.assert_called_once_with(REPOSITORY, TAG)
        workflow.assert_called_once_with(REPOSITORY, TAG, 'd' * 40)
        published.assert_called_once_with(REPOSITORY, TAG)
        self.assertEqual(focused.call_count, 2)
        provenance.assert_not_called()
        self.assertEqual(steps.call_count, 1)
        self.assertNotIn('merge', steps.call_args.args[1])

    def test_merged_resume_rejects_wrong_parents_or_tree_before_side_effects(self):
        for values in ([BASE + ' ' + 'e' * 40], [BASE + ' ' + HEAD, 'tree-a', 'tree-b']):
            with self.subTest(values=values), \
                 mock.patch.object(release_cli, 'current_head', return_value=HEAD), \
                 mock.patch.object(release_cli, 'require_local_validation_status'), \
                 mock.patch.object(release_cli, 'fetch_default_branch'), \
                 mock.patch.object(release_cli, 'capture', side_effect=values), \
                 mock.patch.object(release_cli, 'run_step') as steps, \
                 mock.patch.object(release_cli, 'require_candidate_provenance') as provenance:
                with self.assertRaises(release_cli.ReleaseCliError):
                    release_cli.resume_merged_finalization(REPOSITORY, self.merged(), TAG, 'origin', 'main')
            steps.assert_not_called()
            provenance.assert_not_called()

    def test_finalize_submits_then_calls_complete_promotion_flow(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'UPSTREAM.md').write_text(f'| `{TAG}` | `v1.2.3` | `{"a" * 40}` | planned |\n')
            with mock.patch.object(release_cli, 'ROOT', root), \
                 mock.patch.object(release_cli, 'require_published_remote_tag', return_value=mock.Mock(target=MERGE)), \
                 mock.patch.object(release_cli, 'require_release_workflow_success'), \
                 mock.patch.object(release_cli, 'verify_release'), \
                 mock.patch.object(release_cli, 'require_clean_worktree'), \
                 mock.patch.object(release_cli, 'repository_default_branch', return_value='main'), \
                 mock.patch.object(release_cli, 'fetch_default_branch', return_value=BASE), \
                 mock.patch.object(release_cli, 'run_command', return_value=subprocess.CompletedProcess([], 1, '')), \
                 mock.patch.object(release_cli.release_validation, 'run', return_value=subprocess.CompletedProcess([], 0, '')), \
                 mock.patch.object(release_cli, 'run_step') as step, \
                 mock.patch.object(release_cli, 'capture', return_value='UPSTREAM.md'), \
                 mock.patch.object(release_cli, 'finalization_pr_number', return_value=17), \
                 mock.patch.object(release_cli, 'promote_pull_request') as promote:
                release_cli.finalize(REPOSITORY, TAG, 'origin')
        promote.assert_called_once_with(REPOSITORY, 17, TAG, None, 'origin')
        submit = step.call_args.args[1]
        self.assertIn('submit-pr', submit)
        self.assertIn('release-finalization', submit)
        self.assertNotIn('full', submit)
        commit = next(call.args[1] for call in step.call_args_list
                      if call.args[0] == "Commit release finalization")
        self.assertEqual(commit, ["git", "commit", "-m", "docs(release): mark v1.2.3+custom.009 published"])

    def test_existing_finalization_branch_resumes_without_new_commit(self):
        with mock.patch.object(release_cli, 'require_published_remote_tag', return_value=mock.Mock(target=MERGE)), \
             mock.patch.object(release_cli, 'require_release_workflow_success'), \
             mock.patch.object(release_cli, 'verify_release'), \
             mock.patch.object(release_cli, 'require_clean_worktree'), \
             mock.patch.object(release_cli, 'repository_default_branch', return_value='main'), \
             mock.patch.object(release_cli, 'fetch_default_branch', return_value=BASE), \
             mock.patch.object(release_cli, 'run_command', return_value=subprocess.CompletedProcess([], 0, '')), \
             mock.patch.object(release_cli, 'finalization_pr_number', return_value=17), \
             mock.patch.object(release_cli, 'promote_pull_request') as promote, \
             mock.patch.object(release_cli, 'run_step') as step:
            release_cli.finalize(REPOSITORY, TAG, 'origin')
        step.assert_not_called()
        promote.assert_called_once_with(REPOSITORY, 17, TAG, None, 'origin')


class ReleaseRunDiscoveryTest(unittest.TestCase):
    def test_exact_push_api_query_works_for_container_cli_and_ignores_dispatch(self):
        sha = 'a' * 40
        common = dict(name='Release', head_sha=sha, head_branch=TAG,
                      status='completed', conclusion='success')
        payload = {'total_count': 3, 'workflow_runs': [
            dict(common, id=100, event='workflow_dispatch'),
            dict(common, id=40, event='push', html_url='https://example.invalid/40'),
            dict(common, id=30, event='push')]}
        with mock.patch.object(release_cli, 'json_capture', return_value=payload) as query:
            result = release_cli.find_release_run(REPOSITORY, TAG, sha)
        self.assertEqual(result.database_id, 40)
        self.assertEqual(result.url, 'https://example.invalid/40')
        args = query.call_args.args[0]
        self.assertEqual(args[:2], ['gh', 'api'])
        self.assertIn('head_sha=' + sha, args[2])
        self.assertIn('event=push', args[2])
        self.assertIn('custom.', args[2])

    def test_incomplete_exact_sha_response_cannot_authorize_publication(self):
        with mock.patch.object(release_cli, 'json_capture',
                               return_value={'total_count': 101, 'workflow_runs': []}):
            with self.assertRaisesRegex(release_cli.ReleaseCliError, 'complete exact-SHA'):
                release_cli.find_release_run(REPOSITORY, TAG, 'a' * 40)

if __name__ == "__main__":
    unittest.main()
