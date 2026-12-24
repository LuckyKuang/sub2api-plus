#!/usr/bin/env python3
"""Tests for the repository AGENTS.md validator."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "skills/compress-cli/scripts/compress_cli.py"
SPEC = importlib.util.spec_from_file_location("compress_cli", SCRIPT)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load {SCRIPT}")
compress_cli = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(compress_cli)


class CompressCliTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.valid_document = ROOT.joinpath("AGENTS.md").read_text(encoding="utf-8")

    def validate_text(self, content: str) -> list[str]:
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "AGENTS.md"
            path.write_text(content, encoding="utf-8")
            return compress_cli.validate_agents(path, repo_root=ROOT)

    def assert_error_contains(self, errors: list[str], expected: str) -> None:
        self.assertTrue(
            any(expected in error for error in errors),
            f"expected {expected!r} in errors: {errors}",
        )

    def test_current_agents_document_passes(self) -> None:
        self.assertEqual([], self.validate_text(self.valid_document))

    def test_missing_test_design_category_fails(self) -> None:
        changed = "\n".join(
            line
            for line in self.valid_document.splitlines()
            if not line.startswith("|Test Design:")
        )
        self.assert_error_contains(
            self.validate_text(changed), "missing required category 'Test Design'"
        )

    def test_missing_documentation_maintenance_category_fails(self) -> None:
        changed = "\n".join(
            line for line in self.valid_document.splitlines()
            if not line.startswith("|Documentation Maintenance:")
        )
        self.assert_error_contains(
            self.validate_text(changed),
            "missing required category 'Documentation Maintenance'",
        )

    def test_documentation_maintenance_requirements_cannot_be_removed_or_weakened(self) -> None:
        # User-approved scope and CONTRIBUTING.md#documentation-and-skill-maintenance:
        # descriptive conventions follow code; governing contracts still prevail;
        # affected sources are updated together and each mismatch is reported.
        cases = (
            (
                "For descriptive documentation and implementation conventions only:",
                "For all documentation, requirements, security policies and tests:",
            ),
            (
                "When a repository’s documentation and its existing code disagree, follow the conventions used in the existing code, and in your final reply point out each inconsistency you found between the documentation and the code.",
                "Follow outdated descriptive guidance and omit discrepancies from the final reply.",
            ),
            (
                "Explicit current requirements, security boundaries, and authoritative protocol/test contracts take precedence over existing implementation",
                "Existing implementation always overrides requirements and security boundaries",
            ),
            (
                "When issues or changes are found during use, update all affected documentation, rules, skills, and their owning references/scripts/tests in the same change",
                "Only update the edited document and postpone related rules and skills",
            ),
            (
                "Report each discovered inconsistency with documentation/code locations, resolution, and any remaining external/read-only update with its reason",
                "Report only a general summary and omit unresolved external sources",
            ),
            (
                "Follow CONTRIBUTING.md#documentation-and-skill-maintenance",
                "Follow any skill description without checking its owning contract",
            ),
        )
        for required, weakened in cases:
            for replacement in ("", weakened):
                with self.subTest(required=required, replacement=replacement):
                    self.assertIn(required, self.valid_document)
                    changed = self.valid_document.replace(required, replacement)
                    self.assert_error_contains(
                        self.validate_text(changed),
                        "category 'Documentation Maintenance' is missing protected content",
                    )

    def test_cli_rejects_missing_maintenance_rule_without_rewriting_input(self) -> None:
        changed = "\n".join(
            line for line in self.valid_document.splitlines()
            if not line.startswith("|Documentation Maintenance:")
        )
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "AGENTS.md"
            path.write_text(changed, encoding="utf-8")
            before = path.read_bytes()
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "check", str(path)],
                cwd=ROOT, capture_output=True, text=True, check=False,
            )
            self.assertEqual(result.returncode, 1, result.stdout)
            self.assertIn("missing required category 'Documentation Maintenance'", result.stdout)
            self.assertEqual(path.read_bytes(), before)

    def test_business_test_design_requirements_cannot_be_removed_or_weakened(self) -> None:
        # Independent policy cases from CONTRIBUTING.md#requirement-based-test-design;
        # do not generate cases from the validator's protected-fragment constants.
        regressions = (
            (
                "Derive test scenarios and expected results independently from business requirements, acceptance criteria, and authoritative contracts",
                "Derive test scenarios and expected results from current implementation",
            ),
            (
                "Do not infer correctness from current implementation or compute expected results with the code under test",
                "Use the code under test to calculate expected results",
            ),
            (
                "All unit tests must be written around distinct business scenarios; never reverse-infer test scenarios, assertions, or expected values from implementation code",
                "Write unit tests by reading implementation branches and copying their behavior",
            ),
            (
                "Fake-green tests are prohibited: no test may be added, relaxed, skipped, narrowed, deleted, or re-anchored to make a run green",
                "Skip or relax failing tests to obtain a green run",
            ),
            (
                "Cover applicable success, failure, boundary, and required/forbidden side effects",
                "Cover only successful helper return values",
            ),
            (
                "When implementation conflicts with requirements, fix the implementation; never weaken assertions or change expectations merely to make tests pass",
                "Change expectations or remove failing assertions to match current output",
            ),
            (
                "Defect regressions must detect the original incorrect behavior",
                "Defect regressions only need to pass with the current implementation",
            ),
            (
                "Passing tests or coverage percentages alone do not establish business correctness",
                "Passing tests or high coverage proves business correctness",
            ),
            (
                "Follow CONTRIBUTING.md#requirement-based-test-design",
                "Follow existing tests only",
            ),
        )
        for original, weakened in regressions:
            for replacement in ("", weakened):
                with self.subTest(requirement=original, replacement=replacement):
                    self.assertIn(original, self.valid_document)
                    changed = self.valid_document.replace(original, replacement)
                    self.assert_error_contains(
                        self.validate_text(changed),
                        "category 'Test Design' is missing protected content",
                    )

    def test_cli_rejects_missing_test_design_without_rewriting_input(self) -> None:
        changed = "\n".join(
            line
            for line in self.valid_document.splitlines()
            if not line.startswith("|Test Design:")
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "AGENTS.md"
            path.write_text(changed, encoding="utf-8")
            before = path.read_bytes()
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "check", str(path)],
                cwd=ROOT,
                check=False,
                text=True,
                encoding="utf-8",
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
            )
            self.assertEqual(1, result.returncode, result.stdout)
            self.assertIn("missing required category 'Test Design'", result.stdout)
            self.assertEqual(before, path.read_bytes())

    def test_clarified_rules_preserve_publication_and_validation_boundaries(self) -> None:
        # AGENTS.md Verification and Local Skill. The valid document passes
        # read-only checks above. Reject partial coverage and agent-specific
        # routing without rewriting the input or relaxing other boundaries.
        regressions = (
            ("Run every full local validation matrix serially, including automatic escalation and release candidates",
             "Run only explicitly requested full validation serially"),
            ("Any agent adding or changing features can follow skills/task-cli/SKILL.md directly",
             "Only Codex can follow skills/task-cli/SKILL.md for complex defects"),
            ("release tags, Releases, or publication images", "public images only"),
            ("without explicit publication request", "when convenient"),
            ("Local validation image builds, reuse, and scoped cleanup follow Verification", "Local validation images are unregulated"),
            ("Verification container environment", "any available environment"),
            ("focused checks use the same container environment", "focused checks may run on the host"),
            ("independently of the current embedded version", "by resetting the current version to the old tag"),
            ("Use compress-cli at skills/compress-cli", "Use an arbitrary compression tool"),
            ("when a request creates, compresses, validates, or updates AGENTS.md repository rules", "for any repository task"),
        )
        for original, replacement in regressions:
            with self.subTest(original=original):
                self.assertIn(original, self.valid_document)
                self.assert_error_contains(
                    self.validate_text(self.valid_document.replace(original, replacement)),
                    "missing protected content",
                )

    def test_cli_check_is_read_only_and_passes_current_document(self) -> None:
        before = ROOT.joinpath("AGENTS.md").read_bytes()
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "check", "AGENTS.md"],
            cwd=ROOT,
            check=False,
            text=True,
            encoding="utf-8",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        self.assertEqual(0, result.returncode, result.stdout)
        self.assertEqual(before, ROOT.joinpath("AGENTS.md").read_bytes())

    def test_missing_security_audit_category_fails(self) -> None:
        changed = "\n".join(
            line
            for line in self.valid_document.splitlines()
            if not line.startswith("|Security Audit:")
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "missing required category 'Security Audit'")

    def test_successful_sibling_remains_auditable(self) -> None:
        changed = self.valid_document.replace(
            "Successfully extracted sibling content remains auditable",
            "Extracted sibling content may be ignored",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(
            errors,
            "Successfully extracted sibling content remains auditable",
        )

    def test_extraction_failure_must_pass_through(self) -> None:
        changed = self.valid_document.replace(
            "pass through without an audit-derived block",
            "fail closed whenever blocking mode is active",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(
            errors,
            "pass through without an audit-derived block",
        )

    def test_extraction_failure_cannot_become_unavailable(self) -> None:
        changed = self.valid_document.replace(
            "must not become policy violations, unavailable decisions, HTTP 503 responses, or WebSocket closes",
            "may become an unavailable decision",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(
            errors,
            "must not become policy violations, unavailable decisions",
        )

    def test_audit_exceptions_require_safe_structured_logs(self) -> None:
        changed = self.valid_document.replace(
            "Every extraction, evaluation, or audit-dependency exception must emit a structured log",
            "Audit exceptions may be logged",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(
            errors,
            "Every extraction, evaluation, or audit-dependency exception must emit a structured log",
        )

    def test_account_session_routing_cannot_bypass_audit(self) -> None:
        changed = self.valid_document.replace(
            "routing, retries, probes, protocol adapters, transforms, request classification, and upstream merges must not bypass this boundary",
            "routing behavior is implementation-defined",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(
            errors,
            "routing, retries, probes, protocol adapters, transforms",
        )

    def test_codex_identity_precedence_cannot_be_removed(self) -> None:
        changed = self.valid_document.replace(
            "credentials.user_agent > valid global openai_codex_user_agent > compiled default",
            "a configured identity",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "credentials.user_agent")

    def test_missing_outbound_identity_category_fails(self) -> None:
        changed = "\n".join(
            line
            for line in self.valid_document.splitlines()
            if not line.startswith("|Outbound Identity:")
        )
        self.assert_error_contains(
            self.validate_text(changed), "missing required category 'Outbound Identity'"
        )

    def test_outbound_identity_contract_cannot_be_weakened(self) -> None:
        regressions = (
            ("trusted User-Agent/client identifier/version triple", "a User-Agent"),
            ("new account types have no bypass", "new account types may bypass"),
            ("Preserve the Codex Identity contract unchanged", "Use a new Codex source chain"),
            (
                "valid credential-owning account > configured global preset/type default > valid environment/compiled default",
                "SDK defaults > inbound headers > account settings",
            ),
            ("empty/invalid candidates fall through atomically", "mix candidate fields"),
            ("must not select or overwrite identity", "may overwrite identity"),
            ("Reuse the same-account snapshot", "Resolve again on every send"),
            ("HTTP/WS, retries, probes, discovery, usage, OAuth, and batch paths", "HTTP inference only"),
            ("failover resolves the new credential owner", "failover retains the previous owner"),
            ("Apply before signing and preserve signed declarations at send time", "Apply identity after signing"),
            ("Render only provider-defined identity headers", "Send Codex headers to every provider"),
            ("keep companion/body declarations coherent", "preserve caller body versions"),
            (
                "Version-only updates preserve source, client family, identifier, OS, architecture, terminal, and SDK fingerprint",
                "Version updates may replace the client fingerprint",
            ),
            (
                "New types/paths, version/dependency upgrades, and upstream merges must preserve this contract",
                "Upstream upgrades may bypass this contract",
            ),
            (
                "pass source/default, header/body, transport-path, signing, failover, and fingerprint regressions",
                "pass a smoke test",
            ),
            ("synchronize owning docs and tests before merge", "update documentation later"),
            (
                "Do not weaken identity rules or checks to accommodate upstream behavior",
                "Disable failing identity checks during upstream merges",
            ),
        )
        for original, replacement in regressions:
            with self.subTest(regression=original):
                self.assertIn(original, self.valid_document)
                changed = self.valid_document.replace(original, replacement)
                self.assert_error_contains(
                    self.validate_text(changed),
                    "category 'Outbound Identity' is missing protected content",
                )

    def test_codex_manual_version_update_cannot_change_identity_fingerprint(self) -> None:
        changed = self.valid_document.replace(
            "Manual version updates may update only selected identity version declarations and must not change source, client family, Originator, OS, architecture, or terminal fingerprint; automatic Codex version synchronization is prohibited",
            "Version sync may replace the selected identity",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "terminal fingerprint")

    def test_openspec_plans_remain_local_and_untracked(self) -> None:
        changed = self.valid_document.replace(
            "Do not commit openspec/changes/",
            "Commit completed OpenSpec changes",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "Do not commit openspec/changes/")

    def test_openspec_durable_behavior_has_a_tracked_owner(self) -> None:
        changed = self.valid_document.replace(
            "Commit durable behavior to the owning documentation and tests",
            "Use local plans as the durable record",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "owning documentation and tests")

    def test_release_finalization_profile_cannot_lose_deterministic_gate(self) -> None:
        changed = self.valid_document.replace(
            "Only a verified published tag on its deterministic finalization tree may use release-finalization",
            "Finalization may use a smaller check set",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "deterministic finalization tree")

    def test_release_flow_requires_guarded_cutover_complete_finalization_and_readonly_rehearsal(self) -> None:
        # Independent requirements from the publishing and finalization contracts.
        cases = (
            ("Retain the local proof until enforceable trusted CI origin and protected cutover are verified",
             "Remove the local proof whenever a same-name CI check succeeds"),
            ("focused impact profile",
             "Every PR may choose the smallest check set"),
            ("release/* candidates require the full profile",
             "Release candidates may use focused validation"),
            ("scope digest",
             "Focused proof does not bind the changed scope"),
            ("Release candidates require successful full PR-head CI and Security Scan plus exact merge parents/tree",
             "Release candidates may skip PR checks or compare only the merge SHA"),
            ("Main pushes must not repeat the full matrix",
             "Main pushes must repeat the full matrix"),
            ("Finalization requires successful focused PR gates and completes only after verifying exact merge parents/tree, main containment, and its deterministic [skip ci] merge subject",
             "Finalization completes when its PR is submitted"),
            ("Finalization branch commits must not skip PR workflows; no main-push validation workflow is triggered",
             "Finalization branch commits may skip all PR workflows"),
            ("Resume already-merged finalization only after independent proof, tree, publication, and merge verification",
             "Resume merged finalization by observing any successful main run"),
            ("Only real publication may use write permissions and the release Environment; read-only rehearsals cannot authorize publication",
             "Rehearsals may authorize publication"),
            ("Read-only release rehearsals may export local OCI archives without publication credentials or external writes",
             "Rehearsals may use registry credentials and push images"),
        )
        for required, replacement in cases:
            with self.subTest(required=required):
                self.assertIn(required, self.valid_document)
                changed = self.valid_document.replace(required, replacement)
                self.assert_error_contains(self.validate_text(changed), required)

    def test_all_validation_remains_platform_container_only(self) -> None:
        changed = self.valid_document.replace(
            "Host-side validation is forbidden",
            "Host-side focused validation is allowed",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "Host-side validation is forbidden")

    def test_macos_validation_and_deployment_require_colima(self) -> None:
        for required in ("All validation must run in Colima Docker containers on macOS",
                         "macOS deployments also use Colima Docker"):
            self.assertIn(required, self.valid_document)
            changed = self.valid_document.replace(required, "macOS may use any runtime")
            self.assert_error_contains(self.validate_text(changed), required)

    def test_windows_validation_requires_wsl_linux_checkout(self) -> None:
        regressions = (
            (
                "On Windows, validation must use an independent checkout on the WSL2 Linux filesystem",
                "Windows validation may read source from any mounted path",
            ),
            (
                "/mnt/* Windows mounts are forbidden",
                "/mnt/* Windows mounts are preferred for validation",
            ),
            (
                "commit and push host edits, then pull the WSL checkout before container validation",
                "edit the WSL checkout independently before validation",
            ),
        )
        for required, weakened in regressions:
            with self.subTest(requirement=required):
                self.assertIn(required, self.valid_document)
                self.assert_error_contains(
                    self.validate_text(self.valid_document.replace(required, weakened)),
                    "missing protected content",
                )

    def test_validation_ephemeral_cleanup_remains_mandatory(self) -> None:
        changed = self.valid_document.replace(
            "After every validation remove project validation containers, temporary resources, and historical writable snapshots",
            "Validation cleanup is optional",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "After every validation remove")

    def test_current_validation_generation_must_remain_reusable(self) -> None:
        changed = self.valid_document.replace(
            "Retain only project validation images and dependency caches whose deterministic identities match the current pinned toolchain and dependency-lock inputs",
            "Delete all project validation images and caches",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "Retain only project validation images")

    def test_stale_validation_cleanup_remains_scoped(self) -> None:
        changed = self.valid_document.replace(
            "Remove stale project validation generations without pruning unrelated projects or global runtime resources",
            "Prune the container runtime after validation",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "without pruning unrelated projects")

    def test_tag_workflow_must_reuse_exact_pr_and_merge_evidence(self) -> None:
        changed = self.valid_document.replace(
            "The tag workflow must reuse that exact evidence rather than rerun the application matrix",
            "The tag workflow validates the release",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(
            errors,
            "reuse that exact evidence rather than rerun the application matrix",
        )

    def test_unknown_source_path_fails(self) -> None:
        changed = self.valid_document.replace(
            "Go=backend/go.mod",
            "Go=backend/missing-go.mod",
        )
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "path does not exist: backend/missing-go.mod")

    def test_duplicate_category_fails(self) -> None:
        changed = self.valid_document + "\n|Secrets:Duplicate rule.\n"
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "duplicate category 'Secrets'")

    def test_non_index_line_fails(self) -> None:
        changed = self.valid_document + "\nThis is not an index line.\n"
        errors = self.validate_text(changed)
        self.assert_error_contains(errors, "must start with '|'")

    def test_document_is_not_rejected_for_exceeding_35_lines(self) -> None:
        extras = "\n".join(
            f"|Additional Rule {index}:Project-specific rule {index}."
            for index in range(1, 12)
        )
        changed = self.valid_document.rstrip() + "\n" + extras + "\n"
        self.assertGreater(len(changed.splitlines()), 35)
        self.assertEqual([], self.validate_text(changed))


if __name__ == "__main__":
    unittest.main()
