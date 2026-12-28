# Claude / Anthropic

## Fable and Mythos 5.2

`claude-fable-5-2` and `claude-mythos-5-2` have distinct registered model entries,
provider/Bedrock spellings and same-SKU aliases. Both expose
`low`, `medium`, `high`, `xhigh`, `max` effort and always-on adaptive thinking;
conversion validates against the final mapped model. Older models retain their
own thinking and effort rules. Claude Code uses compiled `2.1.321`; source
priority and non-version identity declarations remain unchanged.
Its independently fixed minimum remains `2.1.258`; existing explicit
account/global/environment pins below the new default remain valid and keep
their source priority. Model-specific provider eligibility still applies.

Standard input/output/5m-cache-write/1h-cache-write/cache-read rates per million
tokens are $8/$40/$10/$16/$0.20. Fast input/output are $16/$80.
Reference-price lookup retains platform and exact-SKU isolation; manually
configured prices and admitted frozen cards retain precedence. This support
does not grant Mythos eligibility or bypass provider access errors. Official
sources and reviewed entrypoints are indexed in
[official-agent baselines](../OFFICIAL_AGENT_BASELINES.md#claude-v0221-integration-baseline).

Sonnet 5.5 cache reads use $0.10/MTok at all supported context sizes, including
the 1M window, in both catalog and fallback pricing. Sonnet 5 retains its own
$0.20/MTok rate. See the [official Sonnet 5.5 pricing change](https://platform.claude.com/docs/en/models/sonnet-5-5/whats-new-sonnet-5-5).

An explicit finite, nonnegative Fable `7d_oi` utilization below 95% can recover
an exhausted-window model cooldown. Missing or invalid utilization, a rejected
window, credits-required responses and administrator thresholds cannot authorize
that recovery. Passive response headers and active usage refreshes use the same
rule. Recovery compares the transmitted credential owner and the entire observed
scope record, including its reason and reset time, in one database operation
with the scheduler notification. A newer rejection, changed login or storage
failure leaves both the stored cooldown and the request's local snapshot intact;
other model cooldowns remain unchanged.

Account-level Anthropic OAuth rate limits recover only from a fresh usage query
that explicitly reports finite, nonnegative five-hour and seven-day utilization
below 100%. The query initiator alone attempts recovery against its observed
limited/reset timestamp pair. Singleflight waiters and cached responses cannot
apply that result to a newer 429 generation; a failed conditional clear preserves
the stored limit and local snapshot. This does not change model-level Fable
recovery thresholds or credential-owner identity selection.

## Model mappings and protocol conversion

The Chat Completions bridge preserves supported Claude signed-thinking blocks
in `reasoning_details` entries with `type: reasoning.encrypted`,
`format: anthropic-claude-v1`, an opaque `data` envelope and an `index`.
Clients must return the envelope unchanged, not rebuild it from visible
`reasoning_content`. Only applicable final mapped Claude signed-thinking models
replay those entries into Anthropic thinking blocks; malformed or foreign
entries are ignored independently. Streaming and buffered replies use the same
representation. If upstream rejects a replayed signature, the existing bounded
retry removes thinking blocks once; it does not change account identity or
the original ingress audit.

Chat Completions and Responses bridges resolve the account's final upstream
model before Anthropic conversion and model-specific input validation. A
public alias mapped to Claude 5.5 receives that model's signed-thinking and
parameter rules. A Claude 5.5 client model mapped to an older Claude model
uses the destination model's rules; the original name cannot prematurely
reject temperature or forced tool use supported by that destination. The
gateway forces upstream streaming after this single conversion and retains
the original client model for downstream protocol behavior and accounting.

`POST /v1/messages/count_tokens` audits the original Messages document after
authentication and basic validation, before client classification, billing
eligibility, account selection or forwarding. OAuth and API-key accounts use
the same Content Moderation and Prompt Audit gates. Unknown valid blocks pass
through, and recognized sibling content remains auditable under the shared
[content coverage contract](../SECURITY_AUDIT_CONTENT_COVERAGE.md).

In standard Messages and token-counting forwarding, the billing attribution
block uses the selected Claude User-Agent's version and declared entrypoint.
See [Outbound Identity](../OUTBOUND_IDENTITY.md#outbound-paths-and-invariants).
Anthropic Vertex service-account `count_tokens` requests return
`404 not_found_error` after the original audit and applicable Claude 5.5
validation, before token acquisition or dispatch. Invalid Claude 5.5 parameters
still return `400`; Gemini service accounts keep their existing path.

For Chat Completions forwarded to a mapped Claude model through an Anthropic API
key, a valid session header and gateway key ID derive a stable fallback
`metadata.user_id`. Explicit `X-Claude-Code-Session-Id` or valid
`metadata.user_id` takes precedence. Missing session/key values, OAuth accounts
and unrelated models receive no synthesized identifier.

## Interrupted compatibility streams

Anthropic-backed Chat Completions and Responses streams stop writing after
client disconnection and continue reading upstream usage for billing. The
configured stream data interval timeout bounds reads; when disabled, a
disconnected drain uses a 180-second read-interval bound. Plus retains semantic
first/last-token timing and marks client-disconnected usage incomplete.

For a connected client, upstream timeout, read error or missing terminal event
returns a protocol error instead of a fabricated successful completion. An
OpenAI-backed `/v1/messages` stream that has already emitted partial output
receives exactly one Anthropic SSE `error`; a disconnected client receives no
further writes. Observed partial usage remains billable through the existing
idempotent Plus path. An upstream SSE error can trigger account failover only
before downstream output is committed, retaining the existing trusted identity
and ingress audit contracts.

## Native reset-credit status

Administrators can query an account's native Claude reset-credit availability
from the account table, or with
`GET /api/v1/admin/accounts/:id/claude/reset-credits`. The route uses the
existing admin authentication middleware. It accepts Anthropic OAuth accounts
whose credential scope contains `user:profile`; API-key, setup-token and other
provider accounts are rejected before any network request.

The service reads
`GET https://api.anthropic.com/api/oauth/usage?cedar_ember=1&skip_spend=1`
using the credential-owning account's OAuth token and configured proxy. It
uses the trusted Claude identity under [Outbound Identity](../OUTBOUND_IDENTITY.md),
captured before token acquisition. HTTP redirects are not followed, preventing
OAuth credentials from being forwarded to another host. This endpoint reads
availability; it does not redeem a credit or reset account limits.

The response projects only `eligible`, `available_count`, `credits`,
`cooldown_until`, `weekly_resets_at`, and UTC `fetched_at`. Each credit exposes
`label`, `resets_left`, optional `starts_at`/`expires_at`, `clears`,
`percent_used`, `blocking`, `use_requires_limit` and `redeemable`. Grant and
organization IDs, selection tokens, credentials and the raw upstream response
are excluded. Missing/null reset-credit data produces an empty credit list;
malformed data produces a typed gateway error.

Only active grants with a valid ID, positive remaining count, a nonempty
cleared-window list and valid time bounds appear. A grant is redeemable only
when eligible, usable now, selected as the next grant, unblocked, outside the
cooldown, and at the limit if required. `available_count` sums the remaining
counts of redeemable grants. Percent-used values outside 0–100 are omitted.

| HTTP status | Error code | Meaning |
| --- | --- | --- |
| 400 | `CLAUDE_RESET_OAUTH_REQUIRED` | Account is not Anthropic OAuth. |
| 400 | `CLAUDE_RESET_PROFILE_SCOPE_REQUIRED` | OAuth scope lacks `user:profile`. |
| 503 | `CLAUDE_RESET_PROXY_UNAVAILABLE` | Configured account proxy cannot be resolved. |
| 503 | `CLAUDE_RESET_TOKEN_UNAVAILABLE` | Token acquisition fails or returns an empty token. |
| 503 | `CLAUDE_RESET_QUERY_FAILED` | Upstream transport request fails. |
| 502 | `CLAUDE_RESET_QUERY_FAILED` | Upstream status is not HTTP 200. |
| 502 | `CLAUDE_RESET_STATUS_INVALID` | Usage/reset-credit payload is invalid. |

Invalid account IDs and repository lookup errors use the existing admin error
handling. Error messages do not include raw upstream payloads or tokens.

## Native reset-credit redemption

Administrators redeem the next available credit with
`POST /api/v1/admin/accounts/:id/claude/reset-credits/redeem`. The route uses
the same admin authentication, audit logging and compliance guard as the
Codex reset-quota route. The request has no payload; the server selects the
grant from a fresh eligibility query. An `Idempotency-Key` is required for
each operator confirmation. Reusing a key replays its stored result without
sending another claim. A new confirmation requires a new key.

The same Anthropic OAuth and `user:profile` requirements apply. After acquiring
an account lease, the service reads `/api/oauth/profile` to resolve a validated
organization UUID, acquires an organization lease shared by duplicate local
accounts, then reads fresh reset-credit availability. It sends a single
`POST /api/organizations/:organization/reset_rate_limits` with the server-selected
grant, program `cedar_ember`, and a deterministic operation identifier. A
successful known outcome triggers a fresh status query for the updated credits.

Token acquisition, OAuth refresh, profile lookup, eligibility query, claim and
status refresh retain the credential-owning account's first trusted identity
snapshot. Account or global settings changes during the operation take effect
on a subsequent operation. Inbound identity headers and SDK defaults cannot
replace that snapshot. All requests render only Claude identity declarations,
including `X-App: cli` and the fixed Stainless fingerprint, through the same
redirect-disabled transport. No cookies or caller session headers are forwarded.

The result contains `outcome`, optional sanitized `reason`, `cleared`,
`cooldown_until`, updated `credits`, and `replayed`. Known outcomes are `reset`,
`already_used`, `not_limited`, `cooldown`, `ineligible` and `unknown`. Only known
reason codes and cleared-window names are returned; grant, organization and
upstream operation IDs and OAuth credentials never appear in the result or
durable result records.

Both durable idempotency storage and account/organization locks are mandatory.
Before sending a claim, the service persists an unknown-outcome organization
fence. Transport errors, unexpected statuses or malformed/unknown results leave
that fence in place: the same confirmation never resends and new confirmations
are blocked for 24 hours. An explicit well-formed `unavailable` outcome fences
the organization for 15 minutes. After the fence expires, a fresh eligibility
query is authoritative. Result-persistence failure returns `unknown` with
`result_persistence_failed`; the pre-send fence remains conservative.
Malformed stored fences, unknown stored outcomes/reasons and missing timestamps
require reconciliation and never authorize a new claim or an unsafe replay.
Accepted operations continue under a 60-second execution deadline independently
of caller cancellation; outcome persistence uses a separate short deadline.
Both deadlines fit within the 90-second account/organization leases.

| HTTP status | Error code | Meaning |
| --- | --- | --- |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` / `IDEMPOTENCY_KEY_INVALID` | Missing or invalid confirmation key. |
| 503 | `IDEMPOTENCY_STORE_UNAVAILABLE` | Durable coordination is unavailable. |
| 503 | `CLAUDE_RESET_LOCK_UNAVAILABLE` | Lock storage is unavailable. |
| 409 | `CLAUDE_RESET_BUSY` | Another claim holds the account or organization lease. |
| 503 / 502 | `CLAUDE_RESET_PROFILE_FAILED` | Profile transport fails or its status/payload is invalid. |
| 502 | `CLAUDE_RESET_ORGANIZATION_INVALID` | Profile contains no valid organization UUID. |
| 409 | `CLAUDE_RESET_NOT_AVAILABLE` | No eligible next grant exists at claim time. |
| 409 | `CLAUDE_RESET_UNRESOLVED` | Previous claim is unconfirmed or its fence needs reconciliation. |
| 409 | `CLAUDE_RESET_UPSTREAM_UNAVAILABLE` | Explicit upstream unavailability is still fenced. |

Query, account-validation and idempotency errors retain their existing typed
responses. A sent claim with an uncertain result returns an `unknown` outcome
instead of encouraging an automatic retry of the irreversible operation.

The admin cell invalidates its previous availability snapshot after a claim.
Unknown outcomes and explicit pre-claim refusals require the operator to query
the count again before opening a new confirmation; the server's durable fence
still decides whether a subsequent redemption is permitted. Transport and
idempotency-in-progress failures retain the confirmation key so a retry replays
the same operation instead of creating another claim.

## Compaction cache and search compatibility

Claude Code compaction keeps matching ephemeral cache breakpoints in the
5-minute class when the recognized prompt is in the final user message,
alongside tool results, or in a subsequent system message as text or a top-level
text block. An older prompt before a later user turn and unrelated system text
keep the ordinary one-hour policy. The account usage view can estimate OAuth and
setup-token window cost from recorded demand. In the Claude Messages bridge,
a Codex model with native search-tool support receives ToolSearch declarations in
the provider's native format, and web search result blocks carry available
source links. Anthropic-to-Chat conversion omits reviewed server-tool types
while preserving client tools, including client tools without an input schema.
