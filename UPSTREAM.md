# Upstream Mapping

This file maps the most recent 10 Plus releases to their official baselines and
publication status; older mapping rows and special statuses remain in Git
history and GitHub Releases. Release naming and procedures live in
[RELEASING.md](docs/RELEASING.md).

## Frontend baseline

The production frontend is the React 19 SPA in `frontend/` (stage 3 cutover,
2026-12-28). Upstream `Wei-Shaw/sub2api` remains a Vue reference input for
selective synchronization; Vue sources are read from Git history or a temporary
reference worktree and are never merged into the production tree. Synchronization
records the exact upstream base/head pair, classifies each changed upstream
`frontend/` path, and maps it to current React targets under `frontend/` or
records an explicit skip reason and evidence. The retained upstream-sync
baseline is under `docs/frontend-migration/historical/`, with tooling in
`tools/frontend-migrate/`.

## Integrated Baseline

Plus selectively imports the reviewed
[v0.2.32](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.32) →
[v0.2.33](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.33) delta
(peeled commits `998890b2d8841464191cea06a297b27d39adb2f6` and
`efc24fdc0bc22376cb0c5652960c4637269155b9`) on Plus
`sync/upstream-v0.2.33`. The common ancestor remains v0.2.22, so this is a
selective import rather than a tag merge. Upstream release metadata, sponsor and
README updates, automatic Codex version synchronization, the upstream
Antigravity `2.42.0` version/transport metadata bump, process-level blue-green
hot reload and the `video_read` relay are excluded/deferred.

Plus also retains platform-default model candidates for a new group (`id <= 0`)
instead of importing upstream `7ba395d95` / `#9100`, which merges schedulable
account models before the group exists. Configured account aliases become
candidates only after the group exists and its accounts are bound. This preserves
the group-scoped account-model visibility boundary; the upstream create-flow
expansion is intentionally excluded, not an omitted import.

The import covers all seven provider families: OpenAI/Codex first-output switch
budget configuration, opt-in trusted-host `request_filtered` failover, per-user
Alpha Search admission, Chat/Responses pre-output stream read failover,
keepalive-aware failover, account-bound history retry, filtered-model sticky
preservation, usage-limit 429 classification and WS HTTP-bridge compaction
replay fencing; Grok compact v2 conversation/header handling and versioned
compatible-endpoint detection; DeepSeek omitted-effort defaults and audio/reasoning
conversion; Kimi/MiniMax/StepFun/Zhipu shared compatible-protocol refusal,
reasoning-details and audio conversion plus channel-monitor/account usage
stability. Gemini/Antigravity receive grounding-query metering and pricing,
tool-schema ARRAY `items`, offline token pricing, thought signatures, gzip
request handling, cumulative streaming usage and function-call ID completion.

Cross-cutting changes add frontend URL allowlists for password-reset links,
unified upstream safety-rejection violation counting (including OpenAI
structured refusals, with `image_safety` always log-only), exact-decimal payment
rounding and PAID/RECHARGING fulfillment polling, scoped checkout recovery
snapshots, compressed XLSX export, cache TTL override badge correction,
configurable numeric account inputs, Persistent reasoning-effort display and the
8K image-usage constraint in new migration
`330_allow_8k_image_usage.sql` (renumbered from upstream 254). Risk-control and
audit behavior remains adapted onto Plus canonical ingress extraction, audit
ordering, public OpenAI error catalog, strict user admission, tenant-scoped
sticky hashing, credential-owner fences and the pinned Antigravity
`antigravity/hub/2.23.0 linux/amd64` outbound identity. Deferred upstream
clusters remain: process-level blue-green hot reload and the `video_read` relay.

## Previous v0.2.32 baseline

Plus selectively imports the reviewed
[v0.2.30](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.30) →
[v0.2.32](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.32) delta
(peeled commits `bbdd6de93857a7c3c1a678488f9a963ba4406896`,
`eb78a3370021d777dba47b3c5774e8165c49eea3` and
`998890b2d8841464191cea06a297b27d39adb2f6`) on Plus `sync/upstream-v0.2.32`.
The common ancestor remains v0.2.22, so this is a selective import rather than
a tag merge: all 70 reviewed non-merge commits are integrated; upstream release
metadata, sponsor updates, automatic Codex version synchronization, process-level
blue-green hot reload and the `video_read` relay are excluded/deferred.

The import advances Kimi, Zhipu and MiniMax model catalogs and fallback prices,
MiniMax mainland M Plan quota endpoints and `api.minimax.cn` egress allowlists,
DeepSeek Bailian-hosted temperature clamping, Grok reasoning-item repair,
Claude Opus/Sonnet 5.6 and Bedrock 5.6 model pricing, OpenAI Responses header
cache keys, placeholder Responses tool removal, Codex OAuth field handling,
deterministic SSE client-error classification, Codex OAuth `max_output_tokens`
preservation with bounded rejected-field retry, revoked-OAuth status fencing and
channel-aware model catalogs. It also adds SearchApi web search through the
shared brand-identity HTTP client, System One/TypeSafe `allowed_models`
decoupling, async image result-TTL configuration and terminal-state idempotency,
`grok_media` claimed-video billing, usage lookahead lower-bound labels,
subscription-progress snapshot normalization, simple-mode channel navigation,
account probe visible-text validation and Claude OAuth third-party marker
filtering.

Risk-control and Claude Safeguard changes are adapted onto Plus canonical
protocol extraction, ingress-audit ordering and prompt-evidence rules; upstream
parallel audit extraction is not imported. Gemini Interactions API, Nano Banana 3
and 8K image pricing are included with new migration
`328_group_image_price_8k.sql` (renumbered from upstream 253), regenerated Ent
code and the frozen-price accounting contract. Plus retains its canonical ingress
audit before side effects, credential-owner identity and sticky-session rollback
semantics, frozen prices, strict proxies, session isolation, upstream JSON/SSE
contracts and release tooling. Plus keeps its manually pinned Codex baseline,
manually advanced to `rust-v0.180.0` after this import, and excludes upstream
automatic Codex version synchronization. Deferred upstream clusters remain: process-level blue-green hot
reload and `video_read` relay.

## Previous v0.2.30 baseline

Plus selectively imports the reviewed
[v0.2.29](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.29) →
[v0.2.30](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.30) delta
(peeled commits `b0d97176144fddc6e860a011bb43e10397650165` and
`bbdd6de93857a7c3c1a678488f9a963ba4406896`) on Plus
`3c51fde1d17d028e231238e012f19e01034b596b`. The common ancestor remains
v0.2.22, so this is a selective import of 57 non-merge and 42 merge commits,
not a tag merge.

The import covers usage-cleanup scope previews, neutral payment-result titles,
PWA standalone navigation, key-usage animation cleanup, Composite CC Switch
client imports and Redis test readiness. Protocol and provider fixes cover
official API-key connection probes, Cline recommended-model discovery,
Gemini/Antigravity catalog and quota handling, Zhipu team quota resets, Kimi
engine-overload classification, compact fallback eligibility, refusal and
server-tool conversion, transport-specific Codex tool IDs, reasoning-effort
projection, OAuth image/context metadata and Claude session/cache behavior.
Streaming and settlement fixes preserve bounded non-stream disconnect draining,
Chat idle handling, visible Messages stream interruptions, credential-fenced
custom in-band failure rules, per-turn WS compaction markers, final-account cache
billing, quantized low-water notifications and transport-aware session binding.

Plus retains the manually reviewed Codex `rust-v0.177.4` identity, managed CLI
and catalog bytes (advanced to `rust-v0.180.0` by a later manual review); canonical ingress audit before side effects; strict
credential-owner proxy and identity snapshots; immediate external concurrency
rejection; frozen prices; session isolation; Provider Files lifecycle; and Plus
release tooling. Upstream automatic Codex version synchronization and the
`0.177.3` fallback are excluded. Both video PRs (`#9496`, `#9516`) are deferred,
including staging, bridges, scheduler projections, admin controls and per-turn
video billing. The upstream release commit, branding, dependency changes and
new non-stream disconnect configuration are not imported. No SQL migration,
Ent/Wire regeneration or dependency-lock change is required.

## Previous v0.2.29 baseline

The delta includes GPT-6.3 Astra, reasoning and tier policy, per-window quota
resets, image inputs on the unified generation endpoint, continuation and SSE
handling, cross-platform Composite dispatch, Ollama Cloud, Gemini/Antigravity
compatibility, billing, payment reconciliation and administration changes.
Migration 326 extends the platform constraints while retaining StepFun. The
independent OpenAI review originally pinned the Codex catalog, managed CLI and
compiled identity to [rust-v0.177.3](https://github.com/openai/codex/releases/tag/rust-v0.177.3).
The subsequent [manual review](docs/OFFICIAL_AGENT_BASELINES.md) advanced them
to [rust-v0.177.4](https://github.com/openai/codex/releases/tag/rust-v0.177.4)
without changing the imported application baseline; a later manual review
advances the Codex baseline to `rust-v0.180.0`.

Plus retains immediate external concurrency rejection (including WS turns),
full canonical prompt audit before side effects, credential-owner identity,
manual version pinning, frozen prices, session isolation, existing Zstd handling
and Plus release tooling. The upstream WS user wait queue, inline prompt
redaction, automated catalog identity, duplicate compression implementation,
branding and unrelated dependency pins are excluded.

## Previous v0.2.27 baseline

Plus prepares the reviewed v0.2.26→v0.2.27 delta from
[official v0.2.27](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.27),
peeled commit `4f41f253f4422753ce7ba16f7ad7ab5d0bdf05e5`, on branch
`sync/upstream-v0.2.27` from Plus main `6e75678c117e8c49ae7f694b749dc29adf00d0e6`.
The upstream tag is not merged directly: the common ancestor is v0.2.22, so a
direct merge would replay 395 already-reviewed or intentionally excluded commits.

The selective import adds Tavily Bearer authentication, actionable admin
WebSearch test failures, content-moderation worker shutdown, the
Responses-to-Anthropic thinking-budget correction, Gemini Vertex Schema
filtering, Gemini 4 Argon/Carbon formal fallback prices, compatible Antigravity
cache/import fixes, Codex config template corrections, and numeric image-cost
Excel exports. OpenAI gains safety-review detail redaction, API-key-isolated
Chat session IDs, Codex WS string-input normalization, generalized agent-context
handling, model-catalog ETag mapping, alpha-search API-key failover,
earliest-expiry manual quota reset, and bounded WS HTTP bridge replay history.
Shared gateway changes add capped `Retry-After`, unchanged-account scheduler
cache write suppression, and Grok subscription-tier metadata projection.

The OpenAI pre-output connection-reset replay is implemented but defaults off
through `gateway.openai_retry_on_connection_reset_before_output`; the first
attempt may already have been accepted and billed upstream. Content-moderation
account exclusion/deferral, the audit clean-result fast path, and Codex hidden
automatic modes are not imported. They conflict with the canonical pre-side-effect
audit boundary or require separate model-entitlement and billing review. Upstream
release workflows, sponsor/README changes, duplicate account-threshold UI and the
already-present `golang.org/x/image v0.45.0` pin remain Plus-owned or skipped.

This import needs no SQL migration or Ent change. The seven-provider official
agent baselines are unchanged; the
[seven-provider gate](docs/SEVEN_PROVIDER_TEST_MATRIX.md#v027-import-requirements)
covers the shared protocol, identity, audit, proxy, failover and settlement
regressions. Plus retains credential-owner identity precedence, the pinned Codex
catalog and manual version selection, canonical ingress audit ordering, unknown
content pass-through, public error catalogs, strict proxies and frozen billing.

## Previous v0.2.26 baseline

Plus integrates the reviewed delta from official v0.2.25 through
[official v0.2.26](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.26),
peeled commit `9494105c7e350937a61bd78b3f913a5a10867f58`, on Plus main
`9029389de457372ba9c2ad334842d8caf14dcd55`. The official tag's embedded
VERSION still says `0.2.25`. Plus first shipped this baseline as `0.2.26+custom.001`.

The import preserves object-valued Responses tool arguments, assistant
commentary accompanying pending tool calls, and distinct parallel streaming
calls when the Chat supplier omits indices. Anthropic Messages bridges preserve
URL images, with canonical audit on the original request. GPT-6.1 Sol and
Terra can switch from a Chat-only OpenAI account to a Responses-capable account
before sending a tool request. Redis terminal session writeback preserves a
concurrent rebind and its TTL. Kimi K3.1 Pro and Highspeed receive narrow model
routing and reasoning support, and Zhipu's structured overload 429 uses the
configured seconds-scale cooldown through the existing credential-owner write.

The compiled Codex identity and manually installed runtime advance to official
`rust-v0.174.0`, release commit `2d42293d1d32079068f1e4ed8aa70fdbf146ec01`.
Previously pinned account and global identities retain precedence. The official
model catalog is byte-identical to the previous embedded catalog. See the
[official agent baselines](docs/OFFICIAL_AGENT_BASELINES.md) and the
[seven-provider gate](docs/SEVEN_PROVIDER_TEST_MATRIX.md#v026-import-requirements).

This import needs no SQL migration or dependency pin changes. Plus already
preserves partial Anthropic output usage, Chat length-terminal semantics and
the tagged Go version. Plus retains its audit and outbound identity contracts,
trusted proxy routing, frozen billing and the retired upstream billing-probe
boundary. The review defers split tool-name streaming restoration, AI Studio
synthetic thought signatures, Antigravity quota/status changes, upstream
prompt templates, bundled Kimi PAYG prices and optional console features.
The upstream updater checksum revert does not change Plus's signed release
or CLI integrity requirements. Post-tag official main is outside this import.

Preserve intentional Plus behavior during every import. Current contracts live
in [outbound identity](docs/OUTBOUND_IDENTITY.md),
[ingress audit](docs/SECURITY_AUDIT_CONTENT_COVERAGE.md),
[provider/protocol documentation](docs/README.md),
[pricing](docs/CHANNEL_PRICING.md) and
[upgrade prerequisites](backend/migrations/README.md#upgrade-prerequisites).
Completed integration narratives remain in Git history.

## Current Version

These identifiers describe the current source revision. The release mapping
below records its publication status.

```text
Git/GitHub: v0.2.33+custom.002
Application: 0.2.33+custom.002
GHCR: ghcr.io/luckykuang/sub2api-plus:v0.2.33-custom.002
```

## Release Mapping

| Custom Release | Official Release | Official Commit | Status |
| --- | --- | --- | --- |
| `v0.2.27+custom.001` | `v0.2.27` | `4f41f253f4422753ce7ba16f7ad7ab5d0bdf05e5` | published |
| `v0.2.29+custom.001` | `v0.2.29` | `b0d97176144fddc6e860a011bb43e10397650165` | published |
| `v0.2.29+custom.002` | `v0.2.29` | `b0d97176144fddc6e860a011bb43e10397650165` | published |
| `v0.2.30+custom.001` | `v0.2.30` | `bbdd6de93857a7c3c1a678488f9a963ba4406896` | published |
| `v0.2.30+custom.002` | `v0.2.30` | `bbdd6de93857a7c3c1a678488f9a963ba4406896` | published |
| `v0.2.32+custom.001` | `v0.2.32` | `998890b2d8841464191cea06a297b27d39adb2f6` | published |
| `v0.2.32+custom.002` | `v0.2.32` | `998890b2d8841464191cea06a297b27d39adb2f6` | published |
| `v0.2.32+custom.003` | `v0.2.32` | `998890b2d8841464191cea06a297b27d39adb2f6` | published |
| `v0.2.33+custom.001` | `v0.2.33` | `efc24fdc0bc22376cb0c5652960c4637269155b9` | published |
| `v0.2.33+custom.002` | `v0.2.33` | `efc24fdc0bc22376cb0c5652960c4637269155b9` | published |

Older mapping rows and special statuses (`withdrawn`, `invalid`) remain in
Git history and GitHub Releases. Published tags and artifacts are immutable;
never reuse or re-tag a historical release.

## Repository Roles

- `origin`: [Sub2API Plus](https://github.com/LuckyKuang/sub2api-plus), the
  installation, update, rollback and release source.
- `upstream`: [official Sub2API](https://github.com/Wei-Shaw/sub2api), the source
  input for imports.

Update this mapping in the same change as an upstream integration. Keep tag,
embedded version and OCI naming synchronized through the release workflow;
published tags and artifacts are immutable.
