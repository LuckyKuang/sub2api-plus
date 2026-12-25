#!/usr/bin/env python3
"""Codex native identity gates must reject API-key omissions and retired sync."""

from contextlib import redirect_stderr
import io
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import Mock, patch

import check_openai_codex_identity as guard
import capture_codex_clienthello as capture


class CodexCaptureTests(unittest.TestCase):
    def test_models_only_connection_is_not_a_responses_sample(self) -> None:
        # A models GET may use its own connection. Retain the opening frame
        # without attributing it to a Responses POST on another connection.
        wire = io.BytesIO(b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n" + bytes.fromhex("00000101050000000182"))
        conn = Mock()
        conn.recv.side_effect = wire.read
        opening = capture.read_http2_opening(conn)
        self.assertEqual("82", opening["headers_frame"]["block_hex"])
        self.assertNotIn("responses_headers_frame", opening)

    def test_wrong_version_cannot_label_a_capture(self) -> None:
        # A previous patch or prerelease must fail before generating keys,
        # opening a listener or replacing the previous baseline.
        with tempfile.TemporaryDirectory() as tmp:
            binary = Path(tmp) / "codex"
            baseline = Path(tmp) / "previous.json"
            baseline.write_text("unchanged", encoding="utf-8")
            for reported in ("0.179.0", "0.180.0-alpha.1", "0.180.00"):
                with self.subTest(reported=reported):
                    binary.write_text(f"#!/bin/sh\necho codex-cli {reported}\n", encoding="utf-8")
                    binary.chmod(0o700)
                    args = ["capture", "--binary", str(binary), "--out", str(baseline), "--version", "0.180.0"]
                    with patch("sys.argv", args), patch.object(capture, "make_material", side_effect=AssertionError), redirect_stderr(io.StringIO()):
                        self.assertEqual(2, capture.main())
                    self.assertEqual("unchanged", baseline.read_text(encoding="utf-8"))


class CodexIdentityGuardTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        paths = set(guard.PATH_GUARDS) | {
            Path("backend/internal/pkg/outboundidentity/identity.go"),
            Path("backend/internal/pkg/openai/request.go"),
            Path("backend/internal/service/openai_gateway_service.go"),
            Path("backend/internal/codexcli/manifest.go"),
            Path("frontend/src/api/codex.ts"),
            Path("frontend-react/src/api/codex.ts"),
            Path("backend/internal/service/account_header_override_test.go"),
            Path("frontend/src/components/account/credentialsBuilder.ts"),
            Path("docs/protocols/CODEX_CLIENT_PROFILES.md"),
        }
        for relative in paths:
            target = self.root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(guard.ROOT / relative, target)

    def check(self) -> tuple[int, str]:
        errors = io.StringIO()
        with patch.object(guard, "ROOT", self.root), patch.object(guard, "SOURCE_ROOT", self.root / "backend"), redirect_stderr(errors):
            result = guard.main()
        return result, errors.getvalue()

    def test_current_native_declarations_and_exact_default_pass(self) -> None:
        result, errors = self.check()
        self.assertEqual(0, result, errors)

    def test_runtime_and_catalog_cannot_lag_behind_default_identity(self) -> None:
        # Requirement: manually approved identity upgrades also advance the
        # pinned runtime and browser catalog. Restoring the old runtime version
        # alone must fail even when the outbound declarations remain coherent.
        for filename, pattern in (
            ("backend/internal/codexcli/manifest.go", 'const targetVersion = "0.180.0"'),
            ("frontend/src/api/codex.ts", "const DEFAULT_CODEX_CLIENT_VERSION = '0.180.0'"),
            ("frontend-react/src/api/codex.ts", "const DEFAULT_CODEX_CLIENT_VERSION = '0.180.0'"),
        ):
            with self.subTest(path=filename):
                target = self.root / filename
                original = target.read_text(encoding="utf-8")
                self.assertIn(pattern, original)
                target.write_text(original.replace(pattern, pattern.replace("0.180.0", "0.165.0"), 1), encoding="utf-8")
                try:
                    result, errors = self.check()
                    self.assertEqual(1, result, errors)
                    self.assertIn("must match compiled outbound identity", errors)
                    self.assertIn(filename, errors)
                finally:
                    target.write_text(original, encoding="utf-8")

    def test_editor_cannot_accept_reserved_auth_and_protocol_headers(self) -> None:
        target = self.root / "frontend/src/components/account/credentialsBuilder.ts"
        original = target.read_text(encoding="utf-8")
        for name in ("x-openai-actor-authorization", "content-encoding", "x-openai-internal-codex-residency",
                     "x-openai-subagent", "x-openai-memgen-request", "x-responsesapi-include-timing-metrics",
                     "x-grok-req-id", "x-xai-token-auth"):
            with self.subTest(header=name):
                declaration = f"  '{name}',\n"
                self.assertIn(declaration, original)
                target.write_text(original.replace(declaration, "", 1), encoding="utf-8")
                try:
                    result, errors = self.check()
                    self.assertEqual(1, result, errors)
                    self.assertIn("missing reserved override headers", errors)
                    self.assertIn(name, errors)
                finally:
                    target.write_text(original, encoding="utf-8")

    def test_each_inference_path_rejects_oauth_only_declarations(self) -> None:
        # Official Codex inference declares Originator and Version for API keys
        # as well as OAuth. Restricting finalization to UsesOpenAICodexProtocol
        # omits API keys, and the guard must reject every such regression.
        for name, carrier, condition in (
            ("openai_gateway_forward.go", "req.Header", "account.UsesOpenAICodexProtocol()"),
            ("openai_gateway_passthrough.go", "req.Header", "account.UsesOpenAICodexProtocol()"),
            ("openai_ws_forwarder_payload.go", "headers", "account != nil && account.UsesOpenAICodexProtocol()"),
            ("openai_images.go", "headers", "account != nil && account.UsesOpenAICodexProtocol()"),
            ("openai_alpha_search.go", "req.Header", "account.UsesOpenAICodexProtocol()"),
        ):
            with self.subTest(path=name):
                target = self.root / "backend/internal/service" / name
                original = target.read_text(encoding="utf-8")
                native = f"s.applyOpenAIOutboundIdentity(ctx, account, {carrier}, true)"
                self.assertIn(native, original)
                target.write_text(original.replace(native, f"s.applyOpenAIOutboundIdentity(ctx, account, {carrier}, {condition})", 1), encoding="utf-8")
                try:
                    result, errors = self.check()
                    self.assertEqual(1, result, errors)
                    self.assertIn(name, errors)
                finally:
                    target.write_text(original, encoding="utf-8")

    def test_retired_version_sync_cannot_return_to_production(self) -> None:
        target = self.root / "backend/internal/service/openai_gateway_service.go"
        original = target.read_text(encoding="utf-8")
        for key in ("openai_codex_client_version_synced", "openai_codex_client_version_synced_checked_at", "openai_codex_client_version_sync_error", "openai_codex_version_auto_sync_enabled", "OpenAICodexVersionSyncService"):
            with self.subTest(key=key):
                target.write_text(original + f'\nconst restoredCodexSyncSetting = "{key}"\n', encoding="utf-8")
                try:
                    result, errors = self.check()
                    self.assertEqual(1, result, errors)
                    self.assertIn("forbidden obsolete identity bypass", errors)
                finally:
                    target.write_text(original, encoding="utf-8")

    def test_cli_tasks_cannot_drop_acquired_owner_or_trusted_identity(self) -> None:
        target = self.root / "backend/internal/service/codex_cli_forward.go"
        original = target.read_text(encoding="utf-8")
        for boundary in (
            "ctx = withRequestCredentialOwner(ctx, account, token)",
            "requestCredentialOwner(ctx, account)",
            "identity := s.applyOpenAIOutboundIdentity(ctx, owner, headers, true)",
            '"http_headers": trustedHeaders',
        ):
            with self.subTest(boundary=boundary):
                self.assertIn(boundary, original)
                target.write_text(original.replace(boundary, "removed_boundary", 1), encoding="utf-8")
                try:
                    result, errors = self.check()
                    self.assertEqual(1, result, errors)
                    self.assertIn("codex_cli_forward.go", errors)
                finally:
                    target.write_text(original, encoding="utf-8")


if __name__ == "__main__":
    unittest.main()
