# Upstream Mapping

This file is the authoritative mapping of Plus tags to official baselines and
publication status. Release naming and procedures live in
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

## Previous v0.2.25 baseline

The current integration also merges Plus feature branches
`fix/channel-monitor-v1-timeouts` (`959798afbf07b636bce42fa2e2a377733167e2f9`)
and `feat/model-quality-inspection` (`48cc6723095804e1c4230aaf9392c3c15ec582ca`).
These are Plus changes and do not advance the official baseline below. Both
settings groups are preserved. The incoming quality-inspection migration is
renumbered to 318 after existing migration 317, preserving all previously
integrated SQL. The admin inspection UI follows the shared console components
and English/Chinese locale contracts; automatic quarantine and effort injection
retain the limitations in [model quality inspection](docs/MODEL_QUALITY_INSPECTION.md).

The previous tree integrated official [`v0.2.25`](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.25),
peeled commit `348997267d756eab5729bb6b78a275a15d18796a`, from Plus main
`25617c9b1`. The bounded upstream delta starts at the previously reviewed v0.2.24
tag and ends at v0.2.25. It adds identity-report variables to account header
overrides, upstream-group name/notes synchronization, OpenAI passthrough error
redaction and structured-field bounds, and an `invalid_encrypted_content`
client response. The dependency bump in the same tag is already present in Plus.

Plus imports the header-override identity variables under the existing outbound
identity contract: only API-key accounts resolve them, identity header names stay
blocked by `outboundidentity.IsIdentityHeader`, OAuth and setup-token accounts
drop a variable-bearing override entirely at runtime and reject it on save, and
`request_id` is sanitized before interpolation because a client may supply it.
Model-list and manifest requests resolve variables without an inbound user scope,
and the OpenAI WS pool buckets connections by the reported identity so handshakes
are never shared across users. Ops error events record only variable-generated
headers, with literal template text redacted so relay secrets never reach logs.

The OpenAI passthrough path keeps the audited error catalog as the
client-visible authority. Upstream's base-URL/credential redaction, scalar and
length bounds for `error.type`/`code`/`param`, and the
`invalid_encrypted_content` routing to the catalog are integrated. Upstream's
rule-driven rewrite of the client status and body for `openai_passthrough`
accounts is not imported: it would let an administrator rule replace the audited
catalog text, which [CODEX_PUBLIC_ERRORS](docs/protocols/CODEX_PUBLIC_ERRORS.md)
forbids.

Upstream's upstream-group synchronization rebuilds the billing probe that Plus
retired in `234_drop_upstream_billing_probe.sql` under the
`remove-sub2api-brand-and-upstream-billing-probe` decision, including its
upstream-declared rate write-back into `accounts.rate_multiplier`. That cluster
(upstream commits for group sync, include multi-value, text validation and
VERSION sync) is intentionally excluded; the probe route remains absent and the
retirement migration stays authoritative.

The [seven provider gate](docs/SEVEN_PROVIDER_TEST_MATRIX.md#v025-import-requirements)
covers the existing official-agent baselines. Codex keeps its pinned identity
catalog and manually selected identity; the variable feature never selects or
rewrites an identity declaration. Shared header-override, ops and passthrough
paths apply to MiniMax, StepFun and Zhipu while their agent-specific protocols
retain the reviewed baselines. This import needs no SQL migration or dependency
pin change.

## Previous baseline

The previous tree integrated official [`v0.2.24`](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.24),
peeled commit `5c2982a81b46e2142d0143d2f83c1ce9c4da1d24`, from Plus main
`56bec477d64add7e468b97e07a92d0f5d637230d`. The bounded upstream delta starts
at the previously reviewed v0.2.23 tag and ends at v0.2.24. It adds duplicate
request-member validation, text-route limits before body inspection, exact-owner
OpenAI rotation persistence after an enrichment deadline, tool-search 403
handling, buffered Responses item recovery, xAI search counts and image edit
limits, DeepSeek thinking-history repair and Kimi dynamic tools in bridges.
Claude, Gemini, TypeSafe, scheduler snapshots and the management console
adopt compatible changes from the same tag.

The [seven provider gate](docs/SEVEN_PROVIDER_TEST_MATRIX.md#v024-import-requirements)
covers the existing official-agent baselines and the applicable import
regressions. Plus retains provider-owned identities, canonical ingress audit
and trusted session state, strict proxy binding and frozen billing. Codex
keeps the pinned official 0.170.0 catalog and manually selected identity.
Compatible Codex metadata and external context changes layer over those paths.
Shared ingress, bridge and scheduler changes also apply to MiniMax, StepFun
and Zhipu while their agent-specific protocols retain the reviewed baselines.
Search emulation keeps the existing provider set. Upstream's Exa adapter uses
generic HTTP client declarations and needs a reviewed credential-owner identity
and wire regression before integration.
This import needs no SQL migration or dependency pin change.

The follow-up review closes compatibility gaps: metadata retains
case-sensitive user keys while reserved `user_id` aliases remain guarded;
empty/null Kimi dynamic tool declarations cannot hide the current audit turn;
buffered response recovery retains completed text, refusal and reasoning parts;
the review also fixes an existing Messages streaming limitation, recovering
later done-only text parts anchored to their declared message identity while
preserving protection against ambiguous duplicates;
WHAM token acquisition preserves a completed rotation after cancellation without
resuming the canceled quota operation, and finishes bounded cache invalidation
and owner readback; and account usage reads/probes reject
stale results, errors and loading updates across account snapshots and batches.
Owning protocol, security and UI documents and regressions record these rules.

The previous sync integrated official `v0.2.23`, peeled commit
`5af9afb588c4b014b3df9db7d4073af1f8ae01b6`, after official `v0.2.22`
`b0fa9f3e6eeab1968a53e1289b69daa4bb40ca2b`. That sync started at
Plus main `f3f55fd22ce9432544085c7543f12a2d0a3394dd`.
Plus remains authoritative when upstream behavior conflicts with an intentional
Plus contract. The previous release mapping remains published. Integration and
local validation do not publish artifacts.
Post-tag official main is excluded.

The `v0.2.23` sync (32 official commits) aligns the Codex client surface with
official `rust-v0.170.0`: the gateway serves the release's own
`codex-rs/models-manager/models.json`, honors a declared
`x-codex-websocket-max-message-bytes` across pooled, prewarmed and passthrough
writes, preserves the per-kind response item ID prefixes the client allocates,
and permutes model-facing `context_window_id` values within their official
decimal pools. Registered GPT-6 effort and compact aliases use the published
descriptors. Channel cards gain an
optional Ultra Fast multiplier (official migration 252, renumbered to Plus 316)
so the ultrafast tier can be priced independently of Fast/priority. Cache
accounting is rewritten rather than cherry-picked: one authoritative write total
feeds billing and logs, a repeated zero from a compatible provider no longer
erases a reported write, prompt totals reconcile across cache-only updates, and
unclassified writes are billed in the 5m class instead of being dropped. Stream
deadlines follow the last upstream byte read, and an idle stream that has produced no
model output fails over once instead of surfacing a timeout. GPT-6.2 Sol and Astra
are fully supported: the published model IDs, their request-instant Ultra Fast
multiplier (3× through February 2027, then 6×), the published token rates, the
Pro-plan Ultra Fast entitlement and the Chat-fallback sampling rules all ship with
this sync.

The Go and `follow-redirects` pins already match the reviewed tag. Plus retains
its existing native Chat SSE flush timing and DeepSeek/Ollama reasoning rewrites
for upstream performance-only commits `2c6784496` and `d86729926`.

The `v0.2.22` branch review restored atomic usage-log persistence for batched billing,
persists DeepSeek per-field override provenance across durable snapshot restores,
and aligns Ultrafast and Vertex endpoint reservation pricing with settlement.
Available-channel catalogs preserve the passthrough account's model-filter
opt-in. Group usage summaries read their state, buckets and raw tail from one
repeatable-read snapshot, closing a race also present in the starting Plus main.
Native Gemini admission also fixes a pre-existing repeated channel mapping,
preserving the original requested model before account selection.
The review adds v0.2.22 external-context audit boundary regressions and completes
the endpoint chart's optional account-cost column. Fable recovery conditionally
clears only the observed credential owner's unchanged cooldown, and sticky
session cleanup atomically preserves concurrent account rebindings. Tool-schema
regex sanitation treats Unicode-escaped input consistently. Owning protocol,
pricing, configuration and migration documentation records these behaviors.

The Codex descriptor catalog is independent of the upstream baseline. The
gateway serves the official `rust-v0.170.0`
`codex-rs/models-manager/models.json` (release commit
`29eb79e9866b3262a777fdf8195c1b9e63684c91`, catalog change `176cbbe92c`,
SHA-256 `d50b6749506d97e5f334dbabcb666eb1689f423cf3e88cfabdcf3c536b873068`)
instead of the 0.169-era descriptors embedded by upstream v0.2.23. The
catalog is embedded byte for byte and pinned by digest; Plus policy is layered
in code and never written back into it. See
[Codex client profiles](docs/protocols/CODEX_CLIENT_PROFILES.md) and
[Official agent baselines](docs/OFFICIAL_AGENT_BASELINES.md).

The v0.2.22 import (187 upstream commits, 340 files) adds the group
`force_openai_ultrafast` tier gated per model, `openai_passthrough_model_filter`,
scheduler-snapshot projection fixes, SSE-error framing after keepalives,
first-output spool fallback, tool-schema regex sanitation, Codex
`additional_tools` declaration-ID preservation with prompt-cache-key fork
inheritance, Vertex multi-region pricing and Gemini 4 Hydrogen/Carbon,
group-usage-rollup non-blocking rebuild, DeepSeek explicit-price semantics, and
the Kimi new-plan quota parser. Official migrations `251` (two independent
files) become Plus `314_group_force_openai_ultrafast.sql` and
`315_group_usage_rollup_nonblocking_build.sql`; no historical migration is
rewritten. Upstream's `tryImmediate` concurrency parameter, generic Grok
transport fallback and zero-allocation call-output gate are not imported:
Plus keeps its own slot acquisition, transport and canonical extraction
contracts.

The v0.2.21 import adds disjoint OpenAI 30-minute/12-hour cache-write meters and
optional 12-hour prices, atomic console refresh-token consumption, prompt-audit
worker wakeups, account-slot cleanup on hydration failure, memory-aware ingress
budget defaults, EasyPay refund success-code configuration and console fixes.
Official new migrations 249/250 become Plus 309/310; deployed SQL is unchanged.
Claude Code's compiled version advances to `2.1.321` with its source priority,
client family and SDK/runtime fingerprint preserved. Fable/Mythos 5.2 receive
separate catalog, conversion and billing support; account access remains subject
to provider eligibility. See [Claude](docs/providers/CLAUDE.md).
The independently fixed Claude acceptance floor remains `2.1.258`, preserving
existing explicit pins. OpenAI cache-duration counters survive converted HTTP
streams/buffered responses and native WS turn/session accounting, with one
shared validator and the existing aggregate fallback for unknown durations.

Upstream semantic/visible TTFT settings and its injectable WS classifier are
excluded: Plus removed that setting and retains strict nonempty token deltas,
independent first-output/first-byte clocks and per-response WS timing windows.
At that import the Codex pin was `0.167.0`, with no automatic version synchronization.
Call-less page snapshots share the wire validator with canonical audit extraction;
raw ingress audit still precedes account selection, pricing and forwarding.
Plus Release-manifest pricing trust, atomic validated cache bundles, frozen
billing, aggregate keys, owner snapshots, strict proxies, error policies, UI
controls and container validation/release workflows remain authoritative.

The import adds bounded request buffering, per-operation upload/write timeouts,
finite post-disconnect usage draining, bounded stream parsers and background
work, protocol completion/reasoning fixes, image-size routing and native image
options, exact registration-email blacklists, explicit administrator permissions
and opt-in OAuth management MCP. MCP remains disabled without `MCP_PUBLIC_URL`;
existing keys do not implicitly gain full access. Official migration
`249_mcp_oauth.sql` is imported as Plus `307_mcp_oauth.sql`, after immutable Plus
migrations 304–306. No historical migration is rewritten.

Plus retains its credential-owner snapshots and generation-checked observations,
strict proxy binding, canonical session routing, ingress audit ordering and
unknown-content pass-through, frozen prices, Composite access/rates, asynchronous
task capacity and console controls. Codex used manually selected `0.167.0`, its
identity precedence and reviewed fingerprints; the WS HTTP bridge uses the same
owner-bound fingerprint resolver. Upstream's generic Grok transport fallback,
legacy scheduler replacement, sponsor content and host-based CI/release paths do
not replace the corresponding Plus implementations. Provider protocol sources
remain [the official-agent baselines](docs/OFFICIAL_AGENT_BASELINES.md).

Terra API `none` effort and Responses-only tool calling are independently
confirmed by the official model documentation; the Codex descriptor remains a
separate client contract. Resource settings bind `gateway.*`, despite the
upstream release prose's `security.*` spelling. See
[resource safety](deploy/EDGE_SECURITY.md), [management MCP](docs/mcp.md),
[administrator keys](docs/admin-api-keys.md) and
[security audit coverage](docs/SECURITY_AUDIT_CONTENT_COVERAGE.md).

The v0.2.19 follow-up adds configurable Gemini same-account retries, bound-cache
pool retries, declared-model discovery, current Gemini catalogs, model-cache
singleflight rechecks and channel web-search dimension preservation. Bound-cache
retries retain the first authorized credential owner and proxy route. The frontend
retains Plus shared controls and every supported platform's model options.
GPT-6.1 Terra already has Plus catalog/forwarding support; this release adds
verified official pricing, including cache writes, Fast/Flex and long-context
rates, while preserving explicit operator prices and frozen request billing.
Importing the official tag does not change any historical release mapping.
For OpenAI, xAI, DeepSeek, Kimi, MiniMax, StepFun and Zhipu, the mapped official
agent sources in [OFFICIAL_AGENT_BASELINES.md](docs/OFFICIAL_AGENT_BASELINES.md)
govern external protocol behavior. Wei-Shaw/sub2api patches are reviewed against
those sources; Plus credential ownership, outbound identity, ingress audit,
strict proxy binding and frozen billing contracts remain mandatory.

This import adds scoped administrator keys, owner-bound Grok catalog diagnostics,
and opt-in image-count billing for dedicated image requests. New upstream SQL
migrations 247/248 are imported as 302/303, preserving deployed Plus migrations.
At the v0.2.19 import Codex used manually selected 0.165.0; the later
0.170.0 identity and reviewed Terra descriptor followed the official-agent baseline;
Terra API pricing/specifications are verified separately from the pinned client
descriptor. Shared domestic-provider keyword/90% quota cooldown heuristics remain
deferred. DeepSeek Pro pricing no longer switches
to Flash on a calendar date, following the provider's continued Pro service.
The image-count option retains frozen prices and factors, rejects unidentified
prices, and does not reclassify mixed Messages/Chat/Responses/WS requests.
The follow-up review adds actual Terra forwarding regressions, consistent
DeepSeek cache usage across protocol bridges, captured-owner Grok failure
handling, complete image-size admission pricing, and nonblocking scoped OAuth
refresh when another refresh owns the lock. The requirement-to-test mapping is
maintained in [the seven-provider matrix](docs/SEVEN_PROVIDER_TEST_MATRIX.md).

Preserve intentional Plus behavior during every import. Current contracts live
in [outbound identity](docs/OUTBOUND_IDENTITY.md),
[ingress audit](docs/SECURITY_AUDIT_CONTENT_COVERAGE.md),
[provider/protocol documentation](docs/README.md),
[pricing](docs/CHANNEL_PRICING.md) and
[upgrade prerequisites](backend/migrations/README.md#upgrade-prerequisites).
Completed integration narratives remain in Git history.

The v0.2.18 integration preserves Plus Codex account/global/default identity
priority and complete configured client fingerprints. Official TUI-to-CLI
normalization does not override accepted Plus identities. Anthropic/Gemini
stream cancellation and upstream-error handling retain Plus partial usage,
completion diagnostics, timing, audit ordering, channel pricing and billing
idempotency. Vertex account quotas and Gemini image permissions use the same
Plus security boundaries. Official migration 246 is imported as Plus 295;
historical migrations remain unchanged. Plus retains its container CI/release
workflows, vendored SheetJS dependency and stronger dependency security floors.

The Codex egress review merges Plus `main` at
`0b5acf5796b40a695f1e42ebc01aa48875283823` and compares the client contract with
openai/codex `770ed6dcea40fedb83bb831f6d5e3760a933cc9a`. OpenAI OAuth and API-key
accounts keep native Codex identity; compatible upstream suppliers retain their
explicit family mapping. Codex version changes are maintained manually in code
or by an explicit administrator pin, without remote version synchronization.
The existing Plus identity priority, fingerprint controls and ingress audit
boundaries remain governed by the owning contracts above. Historical migrations
from both branches retain their complete filenames and checksums.

The October 28 Codex protocol review advances the agent baseline to
`154e8736a51224e12b2d990753622a2cd8118f54` and manually selects stable
`rust-v0.165.0`. It aligns policy-capacity errors, government API-key routing,
named tool context, workspace session import and Terra catalog metadata.
The exact sources and boundaries are recorded in
[OFFICIAL_AGENT_BASELINES.md](docs/OFFICIAL_AGENT_BASELINES.md); the immutable
Plus identity precedence, credential-owner isolation and ingress audit ordering
remain authoritative. This source alignment does not publish a Plus release.

The seven-platform synchronization starts from Plus branch commit
`90d9f67e0fc891bee6e9d13d97271d8daf7d1924` and merges Plus `main` at
`1818c299307ac394c0e3101b45d6c6ef22515c0c`. The existing official-agent baselines
in [OFFICIAL_AGENT_BASELINES.md](docs/OFFICIAL_AGENT_BASELINES.md) govern OpenAI,
xAI, DeepSeek, Kimi, MiniMax, StepFun and Zhipu. Codex retains its manually
selected version default, credential-owner/global/default precedence, trusted
fingerprints, model-rejection failover and audit boundary. Compatible upstream
fixes add semantic-output-aware overload recovery, stream cancellation billing,
quota/scheduler improvements and authenticated Redis health checks. DeepSeek
image aliases retain the branch's deployed compatibility behavior. Migrations
290–294 and the existing console UI remain intact.
The acceptance review also refreshes every bound account after proxy mutations
and keeps native provider account-test model catalogs separate from Claude's
defaults. These fixes retain the existing identity and protocol contracts.
The independently deployed model-visibility and Gemini-permission migrations
both retain prefix 295 with their complete original filenames and checksums;
future migrations start at 296. This is a branch integration, not publication
of a new release.

## Current Version

These identifiers describe the current source revision. The release mapping
below records its publication status.

```text
Git/GitHub: v0.2.33+custom.001
Application: 0.2.33+custom.001
GHCR: ghcr.io/luckykuang/sub2api-plus:v0.2.33-custom.001
```

## Release Mapping

| Custom Release | Official Release | Official Commit | Status |
| --- | --- | --- | --- |
| `v0.1.164+custom.001` | `v0.1.164` | `cd8bb98c44303b2c8f04c0da340447c992f0cb7d` | historical |
| `v0.1.164+custom.003` | `v0.1.164` | `cd8bb98c44303b2c8f04c0da340447c992f0cb7d` | historical |
| `v0.1.164+custom.004` | `v0.1.164` | `cd8bb98c44303b2c8f04c0da340447c992f0cb7d` | historical |
| `v0.1.164+custom.005` | `v0.1.164` | `cd8bb98c44303b2c8f04c0da340447c992f0cb7d` | historical |
| `v0.1.165+custom.001` | `v0.1.165` | `e9a58c1cb8b5ef626a75c93b4d953fde5e67aa29` | published |
| `v0.1.165+custom.002` | `v0.1.165` | `e9a58c1cb8b5ef626a75c93b4d953fde5e67aa29` | published |
| `v0.1.165+custom.003` | `v0.1.165` | `e9a58c1cb8b5ef626a75c93b4d953fde5e67aa29` | published |
| `v0.1.165+custom.004` | `v0.1.165` | `e9a58c1cb8b5ef626a75c93b4d953fde5e67aa29` | published |
| `v0.1.166+custom.001` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.002` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.003` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.004` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.005` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.006` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.007` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | invalid |
| `v0.1.166+custom.008` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.009` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.166+custom.010` | `v0.1.166` | `dc893dd0b8eab41df5be595ae9fcd1aa74a062b8` | published |
| `v0.1.168+custom.001` | `v0.1.168` | `99c8e4bf7564823bafbab369acab6539e734c1bb` | published |
| `v0.1.169+custom.001` | `v0.1.169` | `26d894ef4f50645a4bf1030e378ac892f17d0223` | published |
| `v0.1.169+custom.002` | `v0.1.169` | `26d894ef4f50645a4bf1030e378ac892f17d0223` | published |
| `v0.1.170+custom.001` | `v0.1.170` | `c043c24774228ba891ddf90d783aa6dc7d0855b5` | published |
| `v0.1.170+custom.002` | `v0.1.170` | `c043c24774228ba891ddf90d783aa6dc7d0855b5` | published |
| `v0.1.171+custom.001` | `v0.1.171` | `f0e7a9c7a23a7d02fb159b62fa809621eb0475a6` | published |
| `v0.1.172+custom.001` | `v0.1.172` | `155c494964c3ea6ecc31f52679525c1034bf0f16` | published |
| `v0.1.173+custom.002` | `v0.1.173` | `29009f0b2ea14edf3b11ae2564fb617ff91a03b4` | published |
| `v0.1.173+custom.003` | `v0.1.173` | `29009f0b2ea14edf3b11ae2564fb617ff91a03b4` | published |
| `v0.1.173+custom.004` | `v0.1.173` | `29009f0b2ea14edf3b11ae2564fb617ff91a03b4` | published |
| `v0.1.176+custom.001` | `v0.1.176` | `e803e3851c0a7e222cfadeafad7b8636ab959d11` | published |
| `v0.1.176+custom.002` | `v0.1.176` | `e803e3851c0a7e222cfadeafad7b8636ab959d11` | published |
| `v0.1.177+custom.001` | `v0.1.177` | `073e92d17178a1ccdb0a27017f572f10c9c7ab62` | published |
| `v0.1.177+custom.002` | `v0.1.177` | `073e92d17178a1ccdb0a27017f572f10c9c7ab62` | published |
| `v0.1.177+custom.003` | `v0.1.177` | `073e92d17178a1ccdb0a27017f572f10c9c7ab62` | published |
| `v0.1.178+custom.001` | `v0.1.178` | `e0c48a19ed794a565e3858662520afe0a1f9f0ba` | published |
| `v0.1.178+custom.002` | `v0.1.178` | `e0c48a19ed794a565e3858662520afe0a1f9f0ba` | published |
| `v0.1.178+custom.003` | `v0.1.178` | `e0c48a19ed794a565e3858662520afe0a1f9f0ba` | published |
| `v0.1.178+custom.004` | `v0.1.178` | `e0c48a19ed794a565e3858662520afe0a1f9f0ba` | published |
| `v0.1.178+custom.005` | `v0.1.178` | `e0c48a19ed794a565e3858662520afe0a1f9f0ba` | published |
| `v0.1.183+custom.001` | `v0.1.183` | `e8cb019fabf8b55199436229044cbf9aa7a82564` | published |
| `v0.1.183+custom.002` | `v0.1.183` | `e8cb019fabf8b55199436229044cbf9aa7a82564` | published |
| `v0.1.183+custom.003` | `v0.1.183` | `e8cb019fabf8b55199436229044cbf9aa7a82564` | published |
| `v0.1.183+custom.004` | `v0.1.183` | `e8cb019fabf8b55199436229044cbf9aa7a82564` | published |
| `v0.2.0+custom.001` | `v0.2.0` | `aa236488351eb71e120fc2b6fb32e36b0374c918` | published |
| `v0.2.0+custom.002` | `v0.2.0` | `aa236488351eb71e120fc2b6fb32e36b0374c918` | published |
| `v0.2.0+custom.003` | `v0.2.0` | `aa236488351eb71e120fc2b6fb32e36b0374c918` | published |
| `v0.2.1+custom.001` | `v0.2.1` | `578785ee7fb35030b094b69624efe25670a36f5f` | published |
| `v0.2.1+custom.002` | `v0.2.1` | `578785ee7fb35030b094b69624efe25670a36f5f` | published |
| `v0.2.1+custom.003` | `v0.2.1` | `578785ee7fb35030b094b69624efe25670a36f5f` | published |
| `v0.2.4+custom.001` | `v0.2.4` | `5de5e2bed035d43591a2e10e51f420ef6a84eb98` | published |
| `v0.2.4+custom.002` | `v0.2.4` | `5de5e2bed035d43591a2e10e51f420ef6a84eb98` | published |
| `v0.2.4+custom.003` | `v0.2.4` | `5de5e2bed035d43591a2e10e51f420ef6a84eb98` | published |
| `v0.2.4+custom.004` | `v0.2.4` | `5de5e2bed035d43591a2e10e51f420ef6a84eb98` | published |
| `v0.2.4+custom.005` | `v0.2.4` | `5de5e2bed035d43591a2e10e51f420ef6a84eb98` | published |
| `v0.2.4+custom.006` | `v0.2.4` | `badfad8b7248b8aac0e6b503a06e392aa31cb294` | withdrawn |
| `v0.2.5+custom.001` | `v0.2.5` | `86f93c28ee34cc74b629dafb748bd5ac5ca8c5ea` | published |
| `v0.2.7+custom.001` | `v0.2.7` | `aea725f2ea644d5592d0bbb1d63b607efa7e200a` | published |
| `v0.2.8+custom.001` | `v0.2.8` | `fd80b08c90b55edcad5b00171b53f08721d30da1` | published |
| `v0.2.8+custom.002` | `v0.2.8` | `fd80b08c90b55edcad5b00171b53f08721d30da1` | published |
| `v0.2.9+custom.001` | `v0.2.9` | `4c00df2e0183e2c70b7fa8ba45914205e36aad0c` | published |
| `v0.2.10+custom.001` | `v0.2.10` | `2f3fed2fdb0787141294cec81487a5df30426f7f` | published |
| `v0.2.11+custom.001` | `v0.2.11` | `96f4c115c9749078f90cbf210a01d39baf3f53b6` | published |
| `v0.2.11+custom.002` | `v0.2.11` | `96f4c115c9749078f90cbf210a01d39baf3f53b6` | published |
| `v0.2.13+custom.001` | `v0.2.13` | `3040209f205472038c1ba745a1bedd2edd9053b1` | published |
| `v0.2.14+custom.001` | `v0.2.14` | `0363b8cdba8cec3e2ba4b2dbd49c4481143fa55d` | published |
| `v0.2.14+custom.002` | `v0.2.14` | `0363b8cdba8cec3e2ba4b2dbd49c4481143fa55d` | published |
| `v0.2.14+custom.003` | `v0.2.14` | `0363b8cdba8cec3e2ba4b2dbd49c4481143fa55d` | published |
| `v0.2.14+custom.004` | `v0.2.14` | `0363b8cdba8cec3e2ba4b2dbd49c4481143fa55d` | published |
| `v0.2.15+custom.001` | `v0.2.15` | `f2669c8cf62555cd92389b3f55920e9e6e7c6ff2` | published |
| `v0.2.15+custom.002` | `v0.2.15` | `f2669c8cf62555cd92389b3f55920e9e6e7c6ff2` | published |
| `v0.2.15+custom.003` | `v0.2.15` | `ab80abc6d1f929a6864c8804fd077b509d21fda2` | published |
| `v0.2.17+custom.001` | `v0.2.17` | `060d0160417782cd962a0c7f460f6cd4565d4916` | published |
| `v0.2.18+custom.001` | `v0.2.18` | `ac1b8f1271be0d674fa6f074403c1410f30a3a81` | published |
| `v0.2.18+custom.002` | `v0.2.18` | `ac1b8f1271be0d674fa6f074403c1410f30a3a81` | withdrawn |
| `v0.2.18+custom.003` | `v0.2.18` | `ac1b8f1271be0d674fa6f074403c1410f30a3a81` | published |
| `v0.2.19+custom.001` | `v0.2.19` | `dece26153621959ccd7635814f4b2d08304e681a` | published |
| `v0.2.19+custom.002` | `v0.2.19` | `dece26153621959ccd7635814f4b2d08304e681a` | published |
| `v0.2.19+custom.003` | `v0.2.19` | `dece26153621959ccd7635814f4b2d08304e681a` | published |
| `v0.2.19+custom.004` | `v0.2.19` | `dece26153621959ccd7635814f4b2d08304e681a` | published |
| `v0.2.19+custom.005` | `v0.2.19` | `dece26153621959ccd7635814f4b2d08304e681a` | published |
| `v0.2.19+custom.006` | `v0.2.19` | `dece26153621959ccd7635814f4b2d08304e681a` | published |
| `v0.2.20+custom.001` | `v0.2.20` | `dab829a4e9b7d1cc307189aea8b0319eb29e29d0` | published |
| `v0.2.21+custom.001` | `v0.2.21` | `10ba8f9b4dc2e6023d4a9879ab77b21841babd10` | published |
| `v0.2.21+custom.002` | `v0.2.21` | `10ba8f9b4dc2e6023d4a9879ab77b21841babd10` | published |
| `v0.2.22+custom.001` | `v0.2.22` | `b0fa9f3e6eeab1968a53e1289b69daa4bb40ca2b` | published |
| `v0.2.23+custom.001` | `v0.2.23` | `5af9afb588c4b014b3df9db7d4073af1f8ae01b6` | published |
| `v0.2.24+custom.001` | `v0.2.24` | `5c2982a81b46e2142d0143d2f83c1ce9c4da1d24` | published |
| `v0.2.24+custom.002` | `v0.2.24` | `5c2982a81b46e2142d0143d2f83c1ce9c4da1d24` | published |
| `v0.2.25+custom.001` | `v0.2.25` | `348997267d756eab5729bb6b78a275a15d18796a` | published |
| `v0.2.26+custom.001` | `v0.2.26` | `9494105c7e350937a61bd78b3f913a5a10867f58` | published |
| `v0.2.26+custom.002` | `v0.2.26` | `9494105c7e350937a61bd78b3f913a5a10867f58` | published |
| `v0.2.27+custom.001` | `v0.2.27` | `4f41f253f4422753ce7ba16f7ad7ab5d0bdf05e5` | published |
| `v0.2.29+custom.001` | `v0.2.29` | `b0d97176144fddc6e860a011bb43e10397650165` | published |
| `v0.2.29+custom.002` | `v0.2.29` | `b0d97176144fddc6e860a011bb43e10397650165` | published |
| `v0.2.30+custom.001` | `v0.2.30` | `bbdd6de93857a7c3c1a678488f9a963ba4406896` | published |
| `v0.2.30+custom.002` | `v0.2.30` | `bbdd6de93857a7c3c1a678488f9a963ba4406896` | published |
| `v0.2.32+custom.001` | `v0.2.32` | `998890b2d8841464191cea06a297b27d39adb2f6` | published |
| `v0.2.32+custom.002` | `v0.2.32` | `998890b2d8841464191cea06a297b27d39adb2f6` | published |
| `v0.2.32+custom.003` | `v0.2.32` | `998890b2d8841464191cea06a297b27d39adb2f6` | published |
| `v0.2.33+custom.001` | `v0.2.33` | `efc24fdc0bc22376cb0c5652960c4637269155b9` | published |

`v0.2.15+custom.003` records the integrated official main snapshot in the
Official Commit column. Its tagged official baseline remains
`v0.2.15` / `f2669c8cf62555cd92389b3f55920e9e6e7c6ff2`.

`v0.2.17+custom.001` records official tag `v0.2.17` / peeled
`060d0160417782cd962a0c7f460f6cd4565d4916`. Official tag VERSION is `0.2.16`;
Plus writes `0.2.17+custom.001`.

`v0.2.18+custom.001` records official tag `v0.2.18` / peeled
`ac1b8f1271be0d674fa6f074403c1410f30a3a81`. Official tag VERSION is `0.2.17`;
Plus writes `0.2.18+custom.001`. Its mapping is finalized after publication.

`v0.2.18+custom.002` added the seven-provider gateway work, but is withdrawn after
its post-publication audit found that binary archives placed fallback pricing at
the wrong path and the installer omitted resources. Its immutable tag and assets
are preserved. Docker's separate resource-copy path is outside this archive defect.

`v0.2.18+custom.003` prepares the binary archive and installer correction on the
same official baseline. Its mapping is finalized only after publication and
verification of the immutable release artifacts.

`v0.2.19+custom.001` records official tag `v0.2.19` / peeled
`dece26153621959ccd7635814f4b2d08304e681a`. Official tag VERSION is `0.2.18`;
Plus writes `0.2.19+custom.001`. Official migrations 247/248 already entered
Plus as immutable 302/303 during the preceding snapshot import; this tag adds
no duplicate migrations. Seven-provider agent identities, audit boundaries,
strict proxy ownership, frozen billing and the Plus UI remain authoritative.

`v0.2.19+custom.002` retains the same official baseline and prepares the
Codex CLI bridge, pricing and console updates accumulated since `.001`,
including consistent administrator usage-record table surfaces. Its mapping
was published after immutable artifact verification.

`v0.2.19+custom.003` retains the same official baseline and prepares the desktop
and mobile console layout corrections accumulated since `.002`, including
readable verification dialogs, responsive record cards, themed key instructions
and administrator live-request pagination. It also aligns available-channel
catalog membership with current channel pricing, invalidates catalog caches after
channel edits, preserves explicitly selected OpenAI billing models, refreshes
default fallback pricing models and updates frontend dependency security floors.
Its mapping was published after immutable artifact verification.

`v0.2.19+custom.004` retains the same official baseline and adds available-channel
binding corrections, Codex usage-record source tracking and persisted outbound
metadata accumulated since `.003`. Its mapping was published after immutable
artifact verification.

`v0.2.19+custom.005` retains the same official baseline for the Composite access,
tier-pricing and console update. Its mapping was published after immutable
artifact verification.

`v0.2.19+custom.006` retains the same official baseline for the live Codex
safety buffering notice suppression and normalized OpenAI session error wording.
Its mapping was published after immutable artifact verification.

`v0.2.4+custom.006` is marked withdrawn because official `v0.2.5` was imported before that snapshot overlay was published. Do not reuse or retag `.006`.

`v0.1.166+custom.007` is marked invalid because its tag contains embedded and
documented version `0.1.166+custom.006`. Remote Release and OCI artifact status
still require a maintainer audit. Do not reuse or retag `.007`.

## Repository Roles

- `origin`: [Sub2API Plus](https://github.com/LuckyKuang/sub2api-plus), the
  installation, update, rollback and release source.
- `upstream`: [official Sub2API](https://github.com/Wei-Shaw/sub2api), the source
  input for imports.

Update this mapping in the same change as an upstream integration. Keep tag,
embedded version and OCI naming synchronized through the release workflow;
published tags and artifacts are immutable.
