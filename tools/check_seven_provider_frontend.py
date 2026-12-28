#!/usr/bin/env python3
"""Require execution of the seven-provider frontend business regressions."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import tempfile

import validation_runtime

ROOT = Path(__file__).resolve().parents[1]
PROVIDERS = ("openai", "grok", "deepseek", "kimi", "minimax", "stepfun", "zhipu")
OAUTH_GROUP = "OAuth proxy change and late browser callback isolation"
GROK_GROUP = "Grok independent import and saved-account completion boundaries"
PROBE_GROUP = "proxy management single and batch probe ownership"
REAUTH_GROUP = "existing-account reauthorization owner boundaries"
REAUTH_ENTRIES = ("openai exchange", "openai RT", "grok exchange", "grok RT", "grok SSO")
ADAPTER_OWNED_OVERRIDES = (
    "Content-Encoding", "X-OpenAI-Internal-Codex-Residency", "X-OpenAI-Memgen-Request",
    "X-OpenAI-Subagent", "X-ResponsesAPI-Include-Timing-Metrics",
    "X-Grok-Client-Surface", "X-Grok-Req-Id", "X-Grok-Session-Id", "X-Grok-Agent-Id",
    "X-Grok-Conv-Group-Id", "X-Grok-Model-Override", "X-Grok-User-Id",
    "X-Grok-Deployment-Id", "X-Grok-Turn-Idx", "X-Grok-Transient-Retry",
    "X-UserID", "X-Email", "X-XAI-Token-Auth", "X-AuthenticateResponse",
)
MANAGED_IDENTITY_HEADERS = (
    "User-Agent", "Originator", "Version", "X-App", "X-Goog-Api-Client",
    "X-Grok-Client-Version", "X-Grok-Client-Identifier", "X-Stainless-Lang",
    "X-Stainless-Package-Version", "X-Stainless-OS", "X-Stainless-Arch",
    "X-Stainless-Runtime", "X-Stainless-Runtime-Version",
    "X-Device-Mid", "X-Client-Bundle-Id", "X-Client-Platform",
    "X-Client-Version", "X-Client-Locale", "X-Client-Timezone-Offset",
    "X-ZCode-Session-Features", "X-ZCode-App-Version", "X-ZCode-Agent",
    "HTTP-Referer", "X-Title", "X-Release-Channel", "X-Client-Language",
    "X-Client-Timezone", "X-Platform", "X-Os-Category", "X-Os-Version",
)
HOSTS = ("menu reauthorization", "account editor")
NATIVE_PROVIDERS = ("deepseek", "kimi", "minimax", "stepfun")
REAUTH_ENTRIES = ("openai exchange", "openai RT", "grok exchange", "grok RT", "grok SSO")
SEVEN_PROVIDERS = ("openai", "grok", "deepseek", "kimi", "minimax", "stepfun", "zhipu")


def _native_boundaries(host: str, provider: str) -> list[str]:
    boundaries = ["another account", "same account route", "close and reopen"]
    if (host == "menu reauthorization" and provider == "kimi") or (host == "account editor" and provider == "stepfun"):
        boundaries += ["redacted credential owner", "same proxy endpoint"]
    return boundaries


REQUIRED = {
    "src/components/account/__tests__/credentialsBuilder.spec.ts": (
        "validateHeaderOverrideRows reserves OpenAI actor authorization for credential-owned authentication",
        *(f"validateHeaderOverrideRows rejects adapter-owned override {name} before save" for name in ADAPTER_OWNED_OVERRIDES),
        *(f"validateHeaderOverrideRows rejects managed identity {name}, including legacy JSON imports" for name in MANAGED_IDENTITY_HEADERS),
    ),
    "src/components/account/__tests__/CodexCLIEditor.spec.tsx": (
        "Codex CLI account editor shows defaults and disables task mode until the pinned runtime is ready",
        "Codex CLI account editor separates secret preservation, replacement and explicit clearing",
        "Codex CLI account editor revokes a prepared save when authorization changes under the same account ID",
    ),
    "src/components/account/__tests__/EditAccountModal.codexCli.spec.tsx": (
        "EditAccountModal Codex CLI saves rejects enabling the CLI when execution is unavailable before either write",
        "EditAccountModal Codex CLI saves saves unrelated edits without writing CLI defaults or credentials",
        "EditAccountModal Codex CLI saves retains the CLI draft and reports partial success without leaking the API error",
        "EditAccountModal Codex CLI saves does not submit an old CLI draft after the selected account changes during Save",
        "EditAccountModal Codex CLI saves saves a proxy independently, then binds reopened CLI edits to the reloaded owner",
        *(f"EditAccountModal Codex CLI saves rejects unchanged legacy actor override {name} before either write"
          for name in ("X-OpenAI-Actor-Authorization", "x-openai-actor-authorization", "X-OPENAI-ACTOR-AUTHORIZATION")),
    ),
    "src/components/account/__tests__/EditAccountModal.grokUpstream.spec.tsx": (
        "EditAccountModal Grok upstream configuration keeps ordinary stored header overrides on an untouched save",
        *(f"EditAccountModal Grok upstream configuration rejects unchanged identity override {name} before any write"
          for name in ("x-xai-token-auth", "X-OpenAI-Actor-Authorization", "X-Stainless-Package-Version")),
    ),
    "src/features/admin-advanced/__tests__/AdminAccessKeySettings.spec.tsx": (
        "AdminAccessKeySettings requirements lists keys and creates a scoped key with normalized IPs and a one-time secret",
        "AdminAccessKeySettings requirements requires the exact full-access phrase before enabling legacy full access",
        "AdminAccessKeySettings requirements rotates a key, replaces the cached item, and displays the new secret",
        "AdminAccessKeySettings requirements reports failed writes without showing a secret or claiming success",
    ),
    "src/components/account/__tests__/ZhipuStartPlanCell.spec.tsx": (
        *(f"Zhipu Start plan entitlement shows independent {state} state" for state in ("available", "unavailable", "pending", "unknown")),
        "Zhipu Start plan entitlement distinguishes unknown models, explicit empty models and discovered model IDs",
        "Zhipu Start plan entitlement discards a late result from the previous credential owner",
        "Zhipu Start plan entitlement retains pending and a proven negative state after failures without exposing error text",
        "Zhipu Start plan entitlement shows reauthorization and rejects uncommitted observations",
        *(f"Zhipu Start plan entitlement does not probe non-Start plan {plan}"
          for plan in ("off-peak", "individual-coding-plan", "team-coding-plan")),
    ),
    "src/features/admin/__tests__/GrokModelDiagnosticsPanel.spec.tsx": (
        "GrokModelDiagnosticsPanel behavioral parity labels the current endpoint separately from models observed before a source change",
        "GrokModelDiagnosticsPanel behavioral parity shows a fresh snapshot gap as the previous catalog when the latest attempt fell back",
        "GrokModelDiagnosticsPanel behavioral parity keeps a real leap day, numeric offset, and fractional second as last success",
    ),
    "src/api/__tests__/admin.accounts.oauthOwner.spec.ts": (
        "admin account OAuth owner precondition sends the initiating owner unchanged with the replacement grant",
        "admin account OAuth owner precondition propagates an owner conflict without retrying against a new owner",
    ),
    "src/components/common/__tests__/select.spec.tsx": (
        "checkbox dropdown keyboard interaction starts at the first result, preserves IME navigation, and prevents search Enter submission",
        "checkbox dropdown keyboard interaction opens from either arrow and closes at both panel tab boundaries",
        "checkbox dropdown keyboard interaction never exposes disabled choices and closes when disabled while open",
    ),
    "src/components/common/__tests__/proxySelector.spec.tsx": (
        "proxy connection tests does not restart an individual test when a batch starts",
        "proxy connection tests shows per-proxy outcomes and allows another batch after failure",
        "proxy observations after route repair clears cached connectivity when the saved route changes",
        "proxy observations after route repair ignores old success and keeps the replacement pending until its own response",
        "proxy observations after route repair does not attach delayed failure to a deleted and recreated option",
    ),
    "src/features/admin/__tests__/ProxiesPage.probeOwner.spec.tsx": (
        *(f"proxy management single and batch probe ownership {kind} batch shares a pending single probe for an unchanged route"
          for kind in ("connectivity", "quality")),
        *(f"proxy management single and batch probe ownership {kind} old single completion cannot release or certify a replacement batch route"
          for kind in ("connectivity", "quality")),
        *(f"proxy management single and batch probe ownership {kind} {mode} {outcome} is discarded after leaving the management page"
          for kind in ("connectivity", "quality") for mode in ("single", "batch") for outcome in ("success", "failure")),
        "proxy management single and batch probe ownership rolls back connectivity status and surfaces the server failure on a failed single probe",
        "proxy management single and batch probe ownership keeps prior quality data and does not open a report when a quality probe fails",
        "proxy management single and batch probe ownership counts a failed batch quality probe and refreshes the current page",
    ),
    "src/__tests__/integration/native-reauth-management.spec.tsx": (
        *(f"native existing-account reauthorization management entrypoints {host} {provider} preserves ready native authorization during a same-owner {metadata} refresh"
          for host, provider in (("menu reauthorization", "kimi"), ("account editor", "stepfun"))
          for metadata in ("observation", "proxy metadata")),
        *(f"native existing-account reauthorization management entrypoints {host} {provider} renews the saved owner through its native authorization service"
          for host in HOSTS for provider in NATIVE_PROVIDERS),
        *(f"native existing-account reauthorization management entrypoints {host} {provider} discards old {boundary} {stage} {outcome} without finishing the replacement"
          for host in HOSTS for provider in NATIVE_PROVIDERS for boundary in _native_boundaries(host, provider)
          for stage in ("complete", "reload") for outcome in ("success", "failure")),
        "native existing-account reauthorization management entrypoints does not offer unsupported ZCode in-place UI relinking or send a Claude login",
        *(f"native existing-account reauthorization management entrypoints {provider} does not offer an unpublished business-login refresh operation"
          for provider in ("deepseek", "zhipu")),
        *(f"native existing-account reauthorization management entrypoints {provider} retains its supported account-refresh action"
          for provider in ("kimi", "minimax", "stepfun")),
    ),
    "src/__tests__/integration/reauth-owner-generation.spec.tsx": (
        *(f"existing-account reauthorization owner boundaries {entry} keeps its active login when a fresh redacted DTO changes only {metadata}"
          for entry in ("openai RT", "grok SSO") for metadata in ("usage metadata", "proxy name and timestamp")),
        "existing-account reauthorization owner boundaries selects Grok refresh-token reauthorization from the real redacted credential-status DTO",
        *(f"existing-account reauthorization owner boundaries {entry} applies the current grant only to its initiating account"
          for entry in REAUTH_ENTRIES),
        *(f"existing-account reauthorization owner boundaries {entry} discards old {boundary} {stage} {outcome} and the replacement can finish"
          for entry in REAUTH_ENTRIES
          for boundary in (["another account", "same account route", "close and reopen"] + (["redacted credential owner", "same proxy endpoint"] if entry in ("openai RT", "grok SSO") else []))
          for stage in ("grant", "apply") for outcome in ("success", "failure")),
        "OpenAI device existing-account reauthorization boundaries applies the current device grant only to its initiating account",
        *(f"OpenAI device existing-account reauthorization boundaries discards old {boundary} {stage} {outcome} and the replacement device flow can finish"
          for boundary in ("another account", "same account route", "close and reopen", "unmount")
          for stage in ("start", "poll", "apply") for outcome in ("success", "failure")),
        *(f"OpenAI device existing-account reauthorization boundaries {boundary} stops an old device loop during its polling interval"
          for boundary in ("another account", "same account route", "close and reopen", "unmount")),
    ),
    "src/__tests__/integration/oauth-proxy-generation.spec.tsx": (
        *(f"OAuth proxy change and late browser callback isolation {platform} {scenario}"
          for platform in ("openai", "grok") for scenario in (
              "ignores a late URL when the user starts on another route",
              "cannot create from a late exchange after a route change, and the replacement can finish",
              "stops an old RT batch before any second validation or account write",
              "cannot create from an exchange after the dialog closes",
          )),
        "Grok independent import and saved-account completion boundaries stops the old password batch after its route is replaced",
        *(f"Grok independent import and saved-account completion boundaries ignores an old SSO import {outcome} after the replacement authorization starts"
          for outcome in ("success", "failure")),
        *(f"Grok independent import and saved-account completion boundaries an old account POST {outcome} cannot finish the replacement Grok flow"
          for outcome in ("success", "failure")),
        *(f"OpenAI device login route and disposal boundaries ignores a late device {stage} after returning to change proxy"
          for stage in ("start", "poll")),
        "OpenAI device login route and disposal boundaries does not issue another device poll after its modal unmounts during the interval",
        *(f"ZCode link proxy-generation boundaries {scenario}" for scenario in (
            "drops a delayed start after proxy replacement and retains the replacement link",
            "drops a delayed poll after proxy replacement without exposing old credentials",
            "drops a delayed callback and clears its old-route input when a proxy is replaced",
            "does not report an old submitted creation as completion of a replacement link",
        )),
    ),
    "src/__tests__/integration/seven-provider-proxy-lifecycle.spec.tsx": (
        *(f"seven-provider proxy management business chain '{provider}' '{kind}' creates, binds, edits, repairs and deletes through actual API adapters"
          for provider in SEVEN_PROVIDERS for kind in ("apikey", "oauth")),
        *(f"proxy quality observations after an in-flight route edit {mode} quality results cannot certify a repaired endpoint"
          for mode in ("single", "batch")),
        "batch connectivity tests still reach proxies outside the displayed page",
    ),
    "src/components/admin/usage/__tests__/UsageCleanupDialog.parity.spec.tsx": (
        "UsageCleanupDialog parity passes cleanup mode and retains the selected model alongside discovered options",
        "UsageCleanupDialog parity does not dispatch when the dialog or confirmation is cancelled",
    ),
    "src/components/admin/usage/__tests__/UsageFilters.parity.spec.tsx": (
        "UsageFilters parity — options and errors shows only cleanup-supported advanced filters and counts their active values",
    ),
    "src/features/public/__tests__/KeyUsagePage.spec.tsx": (
        "KeyUsage daily detail and wallet labels renders every daily column, token count, cache read share and actual cost",
        "KeyUsage daily detail and wallet labels uses the local calendar date for both bounds near midnight",
        "KeyUsage daily detail and wallet labels leaves no pending animation timers after unmount",
    ),
    "src/features/user/__tests__/KeysPage.behavior.test.tsx": (
        "KeysPage column preferences migrates older hidden-column versions, toggles columns and persists the current version",
        "KeysPage create, aggregate and custom key validation creates aggregate custom and all keys with exact scope metadata",
        "KeysPage group selector and CC-Switch import offers Claude, Codex HTTP and Gemini for Composite keys and forces Codex HTTP",
        "KeysPage group selector and CC-Switch import does not dispatch a cancelled Composite import or reuse its stale key for another row",
    ),
    "src/utils/__tests__/ccswitchImport.spec.ts": (
        "ccswitchImport utils encodes embedded Codex configuration as UTF-8 and escapes TOML strings",
    ),
    "src/pwa.test.ts": (
        "PWA manifest contract links the React manifest and keeps it aligned with the public scope",
    ),
    "src/router/__tests__/payment-result-title.spec.ts": (
        "/payment/result browser title uses a neutral title key while preserving the public result route",
        "/payment/result browser title provides distinct non-empty neutral titles in English and Chinese",
    ),
}

def coverage_errors(report: dict, *, frontend: Path, returncode: int = 0) -> list[str]:
    errors: list[str] = []
    seen: set[tuple[str, str]] = set()
    required = {(file, title) for file, titles in REQUIRED.items() for title in titles}
    if report.get("success") is not True:
        errors.append("Vitest did not report success")
    for result in report.get("testResults", []):
        try:
            file = Path(result["name"]).resolve().relative_to(frontend.resolve()).as_posix()
        except (KeyError, ValueError, TypeError):
            errors.append("invalid frontend result filename")
            continue
        if result.get("status") != "passed":
            errors.append(f"{file}: file did not pass")
        for assertion in result.get("assertionResults", []):
            title = assertion.get("fullName")
            if not isinstance(title, str):
                errors.append(f"{file}: invalid assertion name")
                continue
            case = (file, title)
            if case in seen:
                errors.append(f"{file}: duplicate case {title}")
            seen.add(case)
            if assertion.get("status") != "passed":
                errors.append(f"{file}: {title}: did not execute successfully")
    for file, title in sorted(required - seen):
        errors.append(f"{file}: missing required case {title}")
    if returncode:
        errors.append(f"Vitest exited {returncode}")
    return errors


def run(*, root: Path = ROOT) -> int:
    validation_runtime.require_in_validation(tool="seven-provider frontend coverage gate")
    frontend = root / "frontend"
    with tempfile.TemporaryDirectory(prefix="sub2api-frontend-gate-") as temporary:
        report_file = Path(temporary) / "vitest.json"
        result = subprocess.run([
            "pnpm", "--dir", "frontend", "test:run", *REQUIRED,
            "--maxWorkers=2", "--reporter=json", f"--outputFile={report_file}",
        ], cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False)
        if not report_file.is_file():
            print("Seven-provider frontend: missing Vitest JSON report", file=sys.stderr)
            return 1
        problems = coverage_errors(json.loads(report_file.read_text()), frontend=frontend,
                                   returncode=result.returncode)
        for problem in problems:
            print(f"Seven-provider frontend: {problem}", file=sys.stderr)
        if not problems:
            print(f"Seven-provider frontend: {sum(map(len, REQUIRED.values()))} required cases passed")
        return int(bool(problems))


if __name__ == "__main__":
    try:
        sys.exit(run())
    except (OSError, ValueError, validation_runtime.ValidationRuntimeError) as error:
        print(f"Seven-provider frontend coverage failed: {error}", file=sys.stderr)
        sys.exit(1)
