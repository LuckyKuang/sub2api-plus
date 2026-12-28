"""Requirement: missing/skipped frontend business cases cannot pass the gate."""
from __future__ import annotations

from pathlib import Path
import unittest
from unittest import mock

import check_seven_provider_frontend as gate

FRONTEND = Path("/isolated/frontend")


def report() -> dict:
    return {"success": True, "testResults": [
        {"name": str(FRONTEND / file), "status": "passed", "assertionResults": [
            {"fullName": title, "status": "passed"} for title in titles
        ]} for file, titles in gate.REQUIRED.items()
    ]}


class FrontendCoverageTests(unittest.TestCase):
    def test_legacy_auth_override_edits_require_correction_before_writes(self) -> None:
        for name in ("X-OpenAI-Actor-Authorization", "x-openai-actor-authorization", "X-OPENAI-ACTOR-AUTHORIZATION"):
            self.assertIn(
                f"EditAccountModal Codex CLI saves rejects unchanged legacy actor override {name} before either write",
                gate.REQUIRED["src/components/account/__tests__/EditAccountModal.codexCli.spec.tsx"],
            )
        grok = gate.REQUIRED["src/components/account/__tests__/EditAccountModal.grokUpstream.spec.tsx"]
        self.assertIn("EditAccountModal Grok upstream configuration keeps ordinary stored header overrides on an untouched save", grok)
        for name in ("x-xai-token-auth", "X-OpenAI-Actor-Authorization", "X-Stainless-Package-Version"):
            self.assertIn(
                f"EditAccountModal Grok upstream configuration rejects unchanged identity override {name} before any write", grok,
            )

    def test_imported_openai_actor_auth_overrides_must_be_rejected(self) -> None:
        self.assertIn(
            "validateHeaderOverrideRows reserves OpenAI actor authorization for credential-owned authentication",
            gate.REQUIRED["src/components/account/__tests__/credentialsBuilder.spec.ts"],
        )
        for name in ("Content-Encoding", "X-OpenAI-Internal-Codex-Residency", "X-OpenAI-Memgen-Request",
                     "X-OpenAI-Subagent", "X-ResponsesAPI-Include-Timing-Metrics",
                     "X-Grok-Client-Surface", "X-Grok-Req-Id", "X-Grok-Session-Id", "X-Grok-Agent-Id",
                     "X-Grok-Conv-Group-Id", "X-Grok-Model-Override", "X-Grok-User-Id",
                     "X-Grok-Deployment-Id", "X-Grok-Turn-Idx", "X-Grok-Transient-Retry",
                     "X-UserID", "X-Email", "X-XAI-Token-Auth", "X-AuthenticateResponse"):
            self.assertIn(
                f"validateHeaderOverrideRows rejects adapter-owned override {name} before save",
                gate.REQUIRED["src/components/account/__tests__/credentialsBuilder.spec.ts"],
            )

    def test_start_plan_states_models_reauthorization_and_owner_fences_remain_required(self) -> None:
        expected = {
            *(f"Zhipu Start plan entitlement shows independent {state} state"
              for state in ("available", "unavailable", "pending", "unknown")),
            "Zhipu Start plan entitlement distinguishes unknown models, explicit empty models and discovered model IDs",
            "Zhipu Start plan entitlement discards a late result from the previous credential owner",
            "Zhipu Start plan entitlement retains pending and a proven negative state after failures without exposing error text",
            "Zhipu Start plan entitlement shows reauthorization and rejects uncommitted observations",
            *(f"Zhipu Start plan entitlement does not probe non-Start plan {plan}"
              for plan in ("off-peak", "individual-coding-plan", "team-coding-plan")),
        }
        self.assertEqual(set(gate.REQUIRED["src/components/account/__tests__/ZhipuStartPlanCell.spec.tsx"]), expected)

    def test_v0230_console_cases_are_required(self) -> None:
        self.assertIn(
            "UsageCleanupDialog parity does not dispatch when the dialog or confirmation is cancelled",
            gate.REQUIRED["src/components/admin/usage/__tests__/UsageCleanupDialog.parity.spec.tsx"],
        )
        self.assertIn(
            "KeysPage group selector and CC-Switch import does not dispatch a cancelled Composite import or reuse its stale key for another row",
            gate.REQUIRED["src/features/user/__tests__/KeysPage.behavior.test.tsx"],
        )
        self.assertIn(
            "PWA manifest contract links the React manifest and keeps it aligned with the public scope",
            gate.REQUIRED["src/pwa.test.ts"],
        )

    def test_each_required_platform_and_lifecycle_case_must_execute(self) -> None:
        self.assertEqual(gate.coverage_errors(report(), frontend=FRONTEND), [])
        for index, titles in enumerate(gate.REQUIRED.values()):
            for missing in range(len(titles)):
                fixture = report()
                del fixture["testResults"][index]["assertionResults"][missing]
                self.assertTrue(any("missing required case" in error
                                    for error in gate.coverage_errors(fixture, frontend=FRONTEND)))

    def test_skipped_todo_failed_and_unfinished_cases_reject_successful_parent(self) -> None:
        for status in ("skipped", "pending", "todo", "failed", "running", None):
            fixture = report()
            fixture["testResults"][0]["assertionResults"][0]["status"] = status
            with self.subTest(status=status):
                self.assertTrue(gate.coverage_errors(fixture, frontend=FRONTEND))

    def test_other_file_or_duplicate_case_cannot_replace_missing_case(self) -> None:
        for change in ("other-file", "duplicate", "other-name"):
            fixture = report()
            first = fixture["testResults"][0]
            if change == "other-file":
                first["name"] = str(FRONTEND / "src/unrelated.spec.ts")
            elif change == "duplicate":
                first["assertionResults"].append(dict(first["assertionResults"][0]))
            else:
                first["assertionResults"][0]["fullName"] = "unrelated passing scenario"
            with self.subTest(change=change):
                self.assertTrue(gate.coverage_errors(fixture, frontend=FRONTEND))

    def test_no_tests_global_failure_and_process_failure_cannot_pass(self) -> None:
        self.assertTrue(gate.coverage_errors({}, frontend=FRONTEND))
        self.assertTrue(gate.coverage_errors({"success": True}, frontend=FRONTEND))
        self.assertTrue(gate.coverage_errors({**report(), "success": False}, frontend=FRONTEND))
        self.assertTrue(gate.coverage_errors(report(), frontend=FRONTEND, returncode=1))

    def test_container_guard_precedes_any_process_execution(self) -> None:
        with mock.patch.object(gate.validation_runtime, "require_in_validation", side_effect=RuntimeError("container required")), \
                mock.patch.object(gate.subprocess, "run") as run:
            with self.assertRaisesRegex(RuntimeError, "container required"):
                gate.run()
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
