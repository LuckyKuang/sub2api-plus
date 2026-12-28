# OpenAI Responses and WebSocket Ingress

Sub2API Plus accepts OpenAI-compatible Responses requests over HTTP and
client-facing WebSocket ingress. Account routing can use an upstream WebSocket
or bridge the client WebSocket to an HTTP/SSE upstream.

[Ingress domain rules](../GATEWAY_INGRESS_TIMEOUTS.md) set a total HTTP
request deadline or a deadline per Responses WebSocket turn. A turn that
exceeds its limit closes the client WebSocket. The same turn keeps its
original deadline through upstream retries.

The separate [managed Codex CLI task endpoint](../CODEX_CLI.md),
`POST /v1/codex-cli/responses`, accepts only single-turn text tasks and maps
the CLI's final result to a limited Responses-shaped response. Enabling it on
an account leaves the ordinary Responses HTTP/WebSocket routes unchanged. The
CLI executes an agent task and may run tools under its saved sandbox/approval
policy; it does not transparently relay arbitrary Responses payloads.
It supports Standard service tier only; a group/global policy that ultimately
requires Fast returns HTTP 403 before credential lookup or CLI startup.

The **Use Key** dialog enables `api_key_model_discovery = true` under `[features]`
when generating a remote Codex model catalog configuration. This applies to
OpenAI HTTP/WebSocket, Grok, and all routed Codex groups, including StepFun and
Composite, on Unix and Windows. File catalog mode uses `model_catalog_json`
without the remote discovery flag. Switching catalog mode preserves the
selected authentication mode and the group's existing API base URL.

The existing DeepSeek and MiniMax native Codex model fallback lists use the
[shared official provider catalog](../CN_PROVIDER_MODELS.md). Group allowlist
candidates use each provider's own models; saved client aliases and account
model mappings retain their existing behavior. Catalog updates do not change
request extraction, model admission order, routing, billing, or outbound identity.
DeepSeek Flash aliases are separate candidates: with no explicit administrator
mapping, `deepseek-flash`, `deepseek-v4.1-flash`, `deepseek-v4-flash-vision-exp`
and `deepseek-v4-flash` retain their requested spelling in the upstream model field.
The versioned IDs `deepseek-v4-flash-0731` and `deepseek-v4-pro-0813` follow the
same rule and are included in both model candidates and empty-mapping admission.

Usage timing follows the shared [first-byte/first-token/total-duration/TPS contract](../USAGE_TIMING.md)
(Average TPS uses non-media output tokens over total forwarding/turn duration),
including HTTP passthrough, individual WS turns, and remote compaction. Aggregate
compact output does not create a token clock. The obsolete `openai_ttft_mode`
admin setting has been removed; `timing_version` identifies verified token timing.
`first_byte_ms` independently measures the first response-body read before
decompression or parsing, or the first attributable application frame for each
WS turn. Headers, pings and local keepalives do not count. Missing and historical
observations remain null; token and total duration values never fill that gap.

## Image generation routing

OpenAI groups control image access through `allow_image_generation`. A group
that disables it returns HTTP `403` for image generations, edits and explicit
Responses image operations. New OpenAI groups require this permission to be
enabled in the group editor.

On an OpenAI account, **Allow image generation on this account** is enabled
by default. The account's `extra.openai_image_generation_enabled = false`
excludes it from Images and explicit Responses image routing, including sticky
selection and failover. That account remains eligible for text and receives no
automatic hosted image tool. An unset account flag retains the account's
existing model, endpoint and size capabilities. In a group with one text-only
account and one image-capable account, use account priority to prefer the
text-only account for text and the capability filter sends images to the
image-capable account.

An explicit image operation includes an image model, a hosted
`image_generation` tool in `tools` or a Responses Lite tool catalog, or an
explicit image tool choice. A passive Codex `image_gen` tool declaration can
accompany text. When the Codex client uses the gateway as its provider, the
built-in tool's separate Images request is subject to the same group and
account rules. A matching pool configured entirely with image generation
disabled returns `403` before user concurrency or billing admission. A busy
image-capable account follows the usual capacity and retry rules.

The first WebSocket turn uses the same policy for account selection. Later
turns recheck the selected account's current settings before admitting an
explicit image turn. A connection bound to an image-disabled account closes
with `1008` and a reconnect message so a new connection can select an eligible
account. An image turn rejected by group policy also closes with `1008`.

## Compatibility and per-turn billing

GPT-6.3 Astra uses the manually pinned Codex catalog. Forwarding preserves
dated model IDs and the supported `max` effort unless the group imposes a
lower ceiling. On this model, an object at
`reasoning.experimental.persistent` also obeys an active group ceiling:
deny mode rejects the request and cap mode removes the object. The gateway
applies the policy to the final routed model, including passthrough, Chat
adapters and subsequent WebSocket turns. Historical
`configuration_update` items remain part of the prompt-cache prefix; only the
latest recognized active effort is evaluated and rewritten. Empty or unknown
trailing updates do not shadow it. Usage retains the original requested effort
separately from the normalized effort actually forwarded, and Responses-to-Chat
fallback reads the serialized Chat effort after policy application.

The built-in `gpt-6.3-astra` card, including its dated snapshot, is distinct
from `gpt-6-astra`. Per million tokens it charges $8 input, $40 output,
$0.40 cache reads, $10 for 30-minute writes and $20 for 12-hour writes.
Fast doubles these amounts. There is no Ultrafast tier. Where long-context
billing applies, the first higher-priced request has 272,001 input tokens
(2× input, 1.5× output); subscription OAuth remains exempt. Tool calls
require a Responses-capable upstream, including requests converted from
Messages and Chat Completions.

OpenAI API-key accounts in passthrough mode accept every model by default.
The account `extra.openai_passthrough_model_filter` switch defaults to `false`.
When explicitly enabled together with `extra.openai_passthrough`, scheduling
and available-channel offers apply the source keys of `credentials.model_mapping`
as model filters. Empty mappings remain unrestricted. Mapping targets do not
rewrite the passthrough request model. Create, edit and bulk-edit controls persist
the same switch, and the group model allowlist continues to apply independently.

OpenAI groups can persist `force_openai_ultrafast`, default `false`, alongside
`force_openai_fast`. For a supported final upstream model, the Ultrafast flag
selects `ultrafast` before the global tier policy. When both flags are enabled,
supported models use Ultrafast and other models use Fast. With only the
Ultrafast flag enabled, other models retain the caller's tier. The supported
model set and tier multipliers use the shared OpenAI policy in forwarding,
reservation and settlement. Group duplication and API-key authentication-cache
snapshots retain both flags.

OpenAI Fast/default settlement uses the final outbound tier. A request whose last
prepared body carries `priority` or `fast` is billed at the Fast card when the
upstream response declares `default`; this covers OAuth, setup-token and API-key
credentials, including official direct and compatible relay connections. The rule
does not generally extend to API-key Ultra Fast. OAuth-like accounts ignore a
`default` echo for Ultra Fast too. A custom OpenAI API-key relay can opt into
the same treatment with `extra.openai_ignore_default_service_tier_downgrade`
(default off). The option is validated against the effective destination;
returning to an official endpoint clears it. An explicit `flex` declaration still
downgrades, a policy-filtered Fast request is billed at the tier actually sent,
and a response cannot raise an untiered request or an API-key Ultra Fast request.
Request, response and billing diagnostics remain separate, and historical usage
rows keep the amounts and tier stored at settlement.

OAuth requests replaying `web_search_call` history declare a cached-only
`web_search` tool (`external_web_access=false`) when absent. Standard Responses
uses `tools`; Responses Lite uses an `additional_tools` input item and preserves
a trailing `compaction_trigger`. When the caller supplied no tools, the injected
declaration keeps tool invocation disabled with `tool_choice=none`. Existing
explicit choices and caller tools retain their semantics. The dedicated
`/responses/compact` endpoint is excluded. HTTP normal/passthrough and WS use
the same normalization after ingress audit, except that native upstream
WebSocket keeps hyphenated `at_` UUIDs in `additional_tools` and matching
`item_reference` items. OAuth HTTP and a WS turn bridged to HTTP compact both
IDs together. An HTTP request upgraded to WebSocket retains the original IDs.
If the upgrade fails before submission, the HTTP fallback compacts the pair.
API-key traffic and unrelated IDs keep their original spelling.
Each retry starts from the immutable inbound body so an HTTP transform cannot
leak into a later native-WS attempt.

For GPT-6.2/6.3 Codex OAuth, system input is rewritten in place to `developer`.
A synthesized default prefix is inserted once only for an eligible initial
user-first request, after leading `additional_tools` and `configuration_update`
items in their original order. Continuations, tool-only input, compact requests
and requests with explicit instructions do not receive a duplicate prefix.
System or developer guidance anywhere in the input, including after an earlier
user turn, also suppresses the synthesized prefix.

A 400 `thinking_signature_invalid` response is eligible for the existing
encrypted-reasoning recovery only when it identifies encrypted content that
could not be verified and decrypted/parsed. Recovery retains the same account
identity and existing one-retry/lineage rules; unrelated signature errors do
not trigger this path.

Chat compatibility preserves `developer` roles, named tool choices and legacy
function-call/result pairing. Responses refusal output maps to Chat's
`message.refusal`/`delta.refusal` field separately from ordinary content. Chat
refusal deltas map back to Responses refusal parts and events, and a
`content_filter` finish reason maps to `incomplete` with reason `content_filter`;
reasoning is never promoted into a substitute answer. Delta, done and terminal
aggregates remain deduplicated. Aggregate-only output does not start or extend
the token clock. Anthropic thinking blocks retain a `signature` field even when
empty; an empty field does not represent a verified signature. Converted Chat
streams retain SSE heartbeat comments without counting them as token output.

Responses WS refreshes the same API key's group pricing on later turns through
the existing authentication cache. A valid snapshot must retain the same key,
group, platform and subscription type; lookup failure or an ownership/type
change retains the connection's billing group. User/key limits and subscription
eligibility keep the Plus per-turn checks. Same-key, same-user global RPM is
refreshed even if the key moved groups or has no group. An incompatible group
cannot supply its override to the connection's retained billing group; that
group's own override is queried. Each external turn counts once under the
[shared request-admission policy](../GATEWAY_ADMISSION.md).
Each turn's model mapping, OpenAI Fast policy, reservation, profit admission and
settlement share its frozen pricing generation and billing-group snapshot.
Channel mappings and global/group Fast changes apply to the next audited turn;
account credentials and account model mappings remain connection-scoped.
Passthrough, pool and HTTP bridge execution use the accepted turn's model/tier,
including global Fast rules for ungrouped keys without a retail snapshot.
Retries reuse that turn's accepted generation. The current
and previous turn retain separate snapshots so deferred settlement cannot use
the next turn's price. Every refresh follows that turn's ingress audit and
precedes account-slot acquisition or upstream writes. Ordinary turns refresh
after user-capacity admission. Explicit image turns recheck group and account
permission before acquiring the next user slot. Rejection during subsequent
payload preparation releases the turn's slots and reservation when the connection
closes. WS image-input usage is propagated through relay and adapter without
adding it twice to total input tokens.

OpenAI API-key capability probes freeze the acquired account's credentials,
base URL, model mapping, header overrides, identity, TLS profile and proxy for
the probe. A missing configured proxy or outbound preparation failure prevents
the request. Probe capability flags are written only if that credential and
proxy snapshot still matches; late responses after account relinking are
discarded. The local capability flags for native domestic-provider protocols
use the same conditional write, with no unconditional fallback when persistence
is unavailable. Codex models discovery also uses the acquired credential
owner's frozen proxy, including shadow accounts, and fails before sending when
that proxy cannot be proven.

Automatic API-key Responses capability probes also use the current global and
credential-owner Codex CLI bridge permissions. Both enabled selects the official
bridge; either disabled preserves the native TLS sender. The prepared request
and owner snapshot remain unchanged. An unavailable required permission or
runtime, or a bridge failure before/after sending, never authorizes a native
fallback and cannot be persisted as evidence of Responses support.

## GPT-6 Astra

The gateway uses OpenAI's canonical `gpt-6-astra` model ID. Bare `gpt-6`
remains an independent, unknown model spelling and does not inherit Astra
compatibility, catalog capabilities, cache identity, or billing policy.
Reasoning-level suffixes are never treated as model IDs.
Astra accepts `low`, `medium`, `high`, `xhigh`, and `max` reasoning effort;
it does not accept `none` or `minimal`. Configured Codex catalogs default it
to `low` and preserve `max` as distinct from `xhigh` in request and usage
metadata. The additional Codex catalog level `ultra` is a client-side
multi-agent preset that delegates with `xhigh`; it is never sent upstream as
an API reasoning effort.

Generated API client configuration advertises the 1,050,000-token API context
window and 128,000-token maximum output. Configured Codex catalogs follow the
Codex client contract separately: the active context window is 272,000 and the
maximum configuration override is 872,000.

Default OpenAI model catalogs and model-mapping presets list Astra first. The
admin account test UI still prefers `gpt-5.6-sol` when it is available, so
catalog presentation order does not silently change the connectivity probe.

Default API cost accounting uses $10 input, $1 cached input, $12.50 cache
write, and $50 output per million tokens. Flex is half of Standard and Fast is
twice Standard. Astra Ultrafast costs six times Standard independently of a
channel's Fast multiplier. Official Platform API-key catalogs advertise it;
OAuth catalogs require an explicit upstream account capability rather than a
subscription-plan label. Native account-provided service tiers remain authoritative.
OpenAI publishes Batch at half of Standard through its separate
Batch API; this Responses gateway does not infer Batch from `service_tier`.
When total input is 272,001 tokens or more, the whole-request long-context
policy multiplies all ordinary input, cache-read input, and cache-write input
by 2 and all output by 1.5. The 272,000-token boundary retains Standard rates.
Platform API-key Astra requests always apply this official cost policy;
ChatGPT OAuth account policy remains independently configurable. Group and
channel custom selling-price overrides retain their existing precedence.

Astra tool calling requires the Responses API. Callers must omit
`temperature`, `top_p`, and `top_logprobs`; Chat Completions callers must also
omit `logprobs`, and Responses callers must not request
`message.output_text.logprobs` through `include`. Fast/priority processing is
not available with EU data residency and does not carry a latency SLA.
Responses features such as async tool calls, `configuration_update`, and
mid-turn WebSocket steering pass through the gateway without Astra-specific
rewriting.

## Chat bridge tool history

The Responses-to-Chat bridge preserves object-valued function arguments as
JSON strings on Chat's wire. Assistant commentary between a call and its
result stays on the assistant message that owns the call. Chat-to-Responses
streaming associates separate tool calls using explicit indices and call IDs.
An indexless, ID-less continuation uses the most recent tool call.

Anthropic Messages conversion preserves URL image sources in user messages and
tool results alongside existing base64 handling. Ingress audit uses the
[original Messages payload](../SECURITY_AUDIT_CONTENT_COVERAGE.md#protocol-matrix).

## GPT-6.1 Sol and GPT-6 Sol/Luna

`gpt-6.1-sol`, `gpt-6-sol`, and `gpt-6-luna` retain separate model and billing
identities. Registered effort suffixes and provider-qualified spellings resolve
to the same SKU; preview names and unknown suffixes do not inherit these rules.
Live account metadata remains authoritative. Offline Sol/Luna catalogs use the
existing GPT-5.6 context template; GPT-6.1 Sol uses its bundled Codex metadata,
with a 500,000 default active context and 872,000 maximum configuration override.
The active default applies only when upstream context metadata is missing or
null; an explicit upstream window, including a lower one, remains authoritative.

GPT-6.1 Sol defaults to `low` and accepts `max` separately from `xhigh`.
Its catalog `ultra` level delegates with `xhigh` and is not an upstream effort.
GPT-6.1 Sol rejects `minimal` or disabled thinking after model mapping.
Official Responses requests also reject explicit `none`. Compatible Responses
accounts can strip the legacy Codex `none` placeholder before conversion.
GPT-6.1 Sol and Terra tool calls require
Responses. On `/v1/responses` a Chat-only OpenAI account can yield to another
eligible account before the upstream send. Exhaustion returns HTTP 400, or a
`response.failed` terminal after SSE starts, without marking an upstream or
account-health failure. Other Chat-only entry points return a client error
before sending upstream. GPT-6 Sol/Luna allow
Chat tool calls only with `reasoning_effort=none`. With reasoning enabled, these
families drop incompatible sampling and logprob fields in Responses conversion.
Chat Completions and Messages bridges use the final mapped upstream model for
model-specific conversion, including removal of unsupported sampling fields.
The inbound model and content remain available for cache identity and the
pre-conversion canonical audit.

All three families share the supported Responses prompt-cache contract. The
fallback Standard input/output/cache-write/cache-read prices per million tokens
are respectively $2/$10/$2.50/$0.10 for GPT-6.1 Sol, $2/$10/$2.50/$0.20 for
GPT-6 Sol, and $0.10/$0.50/$0.125/$0.01 for GPT-6 Luna. Fast is 2x and Flex is
0.5x. At more than 272,000 total input tokens, whole-request input/cache rates
are 2x and output rates 1.5x. Explicit channel prices, including zero cache
write, retain precedence; one SKU cannot fall back to another family's card.

GPT-6.1 Sol requests using OpenAI OAuth/setup-token subscription credentials
are exempt from the model-card long-context surcharge. The decision uses the
actual credential owner and final sent model, not the inbound alias or a
response/billing label. API-key requests retain their account/group context
policy; Astra's mandatory API-key rule and other model families are unaffected.
Explicit administrator context intervals remain billable. The exemption follows
response-model repricing, Free Fast settlement and account-cost statistics,
without bypassing Plus automatic-review model mismatch protection.

## Alpha Search and Live preflight routes

`/v1/alpha/search` validates the credential owner's captured proxy binding before
token lookup or PAT metadata completion. A configured binding with a missing,
mismatched, malformed or incompletely authenticated hydrated proxy fails before
`whoami`, account-metadata mutation or inference. Validation after the metadata
request would already expose the PAT to an unauthorized route. A valid bound
request uses that route for both metadata completion and inference; an explicitly
unbound account uses direct egress even if a stale proxy association remains.
The standalone `/v1/alpha/search` endpoint also has a process-local per-user
admission limit (`gateway.alpha_search.max_concurrent_per_user`, default 3; `0`
disables it) shared across all of a user's API keys, with bounded queued wait
(`wait_timeout_seconds`, default 15). Queueing does not consume ordinary user or
account concurrency; a full queue or timeout returns HTTP 429.

Live sideband dialing first copies the loaded credential owner, including its
credentials and proxy snapshot, and validates the binding before constructing
authentication headers or obtaining a token. The WebSocket dial uses the frozen
route. A broken binding cannot initiate a dial or alter the supplied call record,
including its lease and encrypted attestation fields. Explicit unbinding ignores
a residual hydrated proxy association here as well.

Creation also requires an enabled WS control transport for the selected
credential owner. A successful provider creation is never replayed because its
SDP answer cannot be read or its mapping cannot be saved. The gateway instead
attempts to close the known call with the original grant, identity and proxy,
retaining capacity while closure is unconfirmed. A success response without a
usable call location cannot be closed by ID; its capacity reservation has the
same bounded lifetime and emits an explicit unconfirmed-closure reason.
See [Live creation compensation](../COMPOSITE_GROUPS.md#user-concurrency-across-suppliers-and-agent-requests)
for recovery bounds and limitations. Sideband reconnects enter security audit
and user/group RPM before mapping lookup or controller takeover, reuse the
existing Live execution lease, and retain per-frame content audit.

Live sessions share the user's execution capacity with HTTP requests, Responses
WS turns and other gateway operations across keys and instances. A missing Live
lease owner or a renewal-backend error makes both the client controller and
observer send the existing `session.close` instruction with a two-second write
bound, then close the sideband socket. Socket closure still runs when that write
fails. The real-socket regression is
`TestLiveConcurrencyLeaseLossStopsActualProviderSessionAndSocket`; it does not
prove availability or permissions for a real platform account.

These checks preserve the Codex identity order: valid credential-owning account
`credentials.user_agent`, then valid global `openai_codex_user_agent`, then the
compiled default. PAT `whoami` remains an auth-plane request with the selected
User-Agent and Originator and without a `Version` header. Live sideband retains
the selected coherent User-Agent, Originator and Version declarations.

## Prompt Cache Identity and Usage

Current Codex clients can supply the canonical `session-id`, `thread-id`, and
`x-client-request-id` headers. The gateway also accepts the supported legacy
session aliases, including `session_id`, for sticky routing compatibility.
When direct session headers are absent, the stable string `session_id` inside
`X-Codex-Turn-Metadata` is also accepted; request-scoped `turn_id` is never a
routing key. This lets `/v1/responses` WebSocket ingress and
`/v1/alpha/search` share one account route even when Alpha Search would
otherwise fall back to its search ID.
The same sanitized value is recorded as `usage_logs.session_id` and participates
in cyber-session blocking. Endpoint fallbacks and `turn_id` remain routing
details and are not persisted as client session IDs.
Thread and client-request identifiers remain paired request context and never
replace the session-scoped cache identity.

Native OpenAI `/responses` requests preserve omission of `prompt_cache_key`.
An explicit custom cache key is tenant-scoped independently of the execution
session; it does not replace the `session-id` header, and a missing session
header is not manufactured from the cache key. HTTP forwarding, passthrough
and Responses WebSocket handshakes use this same rule for root and subagent
requests. Gateway-owned Chat/Messages adapters and legacy compact conversion
retain their explicit cache-generation policies; a model-only request receives
no content-derived key. Raw Chat Completions forwarding receives no
Responses-only cache fields.

The ordinary logical cache identity belongs to the authenticated tenant and
logical cache seed, so it remains stable when the scheduler changes credential
owner. Existing opt-in OAuth session-sharing policy retains its separate
account/user/policy authorization domain. Neither policy allows one tenant's
raw session string to acquire another tenant's routing binding. Legacy
tenant-less route bindings are not a fallback source.

Responses WebSocket affinity is published only for a final account that passes
transport eligibility after slot acquisition. A batch fallback wait plan does
not bind the session; sequential eager binding retains its existing behavior.
Rejected batch or non-batch WS candidates cannot create, delete, replace or
extend a valid HTTP fallback binding. This includes losing WS support during
acquisition or wait planning. A stale completion cannot overwrite a concurrent
rebind or its TTL. `native_compaction_v2` follows the current turn's `compaction_trigger` for
both passthrough and pooled WS; retries and account switches reset the cached
first body so a previous turn cannot leak into usage logs, filtering or totals.

Execution session, thread and turn identities have a different scope: they are
mapped for the selected credential owner, and therefore change on owner
failover while remaining stable for repeated sends to the same owner. Native
sessions and threads use UUIDv7. Valid incoming UUIDv7 timestamps are retained;
legacy IDs use an atomic durable UUIDv7 mapping. Installation uses a preserved
configured device pin or a persistent UUIDv4 mapping. It is carried in body
`client_metadata` and canonical turn metadata. For authenticated HTTPS/WSS
Responses on supported official origins, Codex 0.180.0 also sends the mapped
`x-codex-installation-id` when available. Inbound and override values are
removed before projection. Custom relays, other paths and unauthenticated
requests receive no direct installation header. Both OAuth and API-key native
requests emit the official `session-id` spelling and remove `session_id` and
`conversation_id`; compatible supplier protocols retain their defined aliases.
Inbound legacy aliases remain accepted for sticky routing.

Codex 0.180.0 writes the thread originator into HTTP and WS Responses bodies
as `client_metadata.originator`. The gateway synchronizes an existing value to
the trusted credential-owner Originator snapshot (including passthrough,
prewarm, protocol conversion and failover) and leaves an absent value absent.
Conditional internal sampling metadata in `client_metadata["x-codex-turn-metadata"]`
(`sampling_request_id`, `predecessor_response_ids`) is preserved as opaque JSON
with unknown siblings, large integers and empty-array versus absent
distinctions; the client's 8096-byte trim order is not turned into a gateway
rejection rule. The WS-only top-level `client_metadata.ws_request_header_oai_client_session`
is retained only on a real non-prewarm turn to a trusted official OpenAI TLS
target on 443 without userinfo or Host override, bounded to 128 UTF-8 bytes,
never inherited across turns and never forwarded over HTTP/fallback paths. An
inline trailing `compaction_trigger` input item on `/responses` is audited from
the original payload and keeps independent usage observation rather than the
legacy standalone `/responses/compact` request path.

Native official Codex bodies carry their base prompt as a `developer`/`system`
input item and send no top-level `instructions` field. The gateway therefore
does not synthesize a default `instructions` value when the input already
carries that instruction content; Chat Completions/Messages conversion still
synthesizes instructions at its own conversion boundary, and callers that send
no instruction content at all keep the previous default. The passthrough
Codex-model fallback follows the same rule.

An enabled request-instruction plugin can add configured `instructions` at
the outbound boundary, after ingress audit. Native WebSocket `response.create`
turns and HTTP requests use the matching credential owner's plugin rules and
retain the client-supplied input items.

Codex-protocol outbound request bodies always carry
`include: ["reasoning.encrypted_content"]`, matching the official client's
unconditional declaration: the gateway merges and deduplicates the item with
any client-provided `include` values and preserves other client-declared
items. HTTP passthrough and WebSocket compatibility bodies receive the same
merge. The only exception is the HTTP `/responses/compact` endpoint, whose
request shape differs and is handled separately. Remote Compact v2
(`compaction_trigger` on `/responses`) still carries the include declaration,
matching the official Responses client. `turn_id`, `parent_turn_id` and
`root_turn_id` use the same typed mapping so references still target the
corresponding turn. A turn remains stable through its tool loop and retries;
no turn is invented for prewarm or an absent declaration. Original
`turn_started_at_unix_ms` and window counters remain unchanged.
`window_id` stays `<mapped thread>:<counter>`, and `context_window_id` changes
only when the client's compaction context changes. Unknown metadata keys and
`mcp_attribution` remain untouched; the gateway does not generate or trim the
client's MCP attribution.

The declaration never depends on the transport or the attempt number: WebSocket
reconnects replay the request payload unchanged, so a retried turn still carries
`include: ["reasoning.encrypted_content"]`.

Codex-protocol requests are normalized with one unsupported-field set across the
HTTP forward, HTTP passthrough, Messages bridge, and WebSocket compatibility
paths: `max_output_tokens`, `max_completion_tokens`, `temperature`, `top_p`,
`frequency_penalty`, `presence_penalty`, `chat_template_kwargs`, `user`,
`metadata`, `prompt_cache_options`, `prompt_cache_retention`,
`safety_identifier`, `truncation`, and `stop_sequences` are
removed before the upstream request. A passthrough account therefore produces
the same body as a non-passthrough account instead of relying on a rejected-field
retry to recover from a first-request 400.

Responses `stream_options` is preserved, including official Codex
`reasoning_summary_delivery` and unknown sibling options. Only Chat's
`stream_options.include_usage` is removed, along with its parent when that
object would otherwise be empty.

Under the default hard-affinity mode, account priority changes do not replace a
valid active session route. The optional sticky-weighted scheduler mode remains
score-based by design. If the configured health/concurrency sticky escape
temporarily bypasses a degraded account, a movable Responses continuation does
not fall back to that account through its older response ID; the temporary
candidate order is derived from the shared session identity, while the
canonical sticky binding remains unchanged. Removing an account from the
requesting group, disabling it, or making it incompatible with the session
invalidates the binding. Both ordinary sticky routing and `previous_response_id` routing
recheck the current account before reuse. Long-lived Responses WebSocket
connections also run current billing and reload the selected account before
every turn in `ctx_pool`, `http_bridge`, and `passthrough` modes. The refreshed
account must still satisfy group, status, schedulability, quota, client-model,
endpoint-capability, transport, parent-health, runtime-block, scheduling
threshold, and proxy-quarantine gates. Follow-up image intent also repeats the
group permission and Responses-capability checks. If any gate fails, the
gateway closes before sending that turn upstream; a reconnect then performs
normal account selection. The first turn is billed-eligible once before
selection, while every later turn is checked once at its pre-turn boundary. A
movable WebSocket continuation follows a session route that has already failed
over to another account and removes the old account's response ID before
forwarding. Tool-output continuations without complete call context remain on
the response owner and keep the existing fail-closed OAuth ownership checks.

`prompt_cache_options` is forwarded only for GPT-6 Astra, GPT-6.1 Sol,
GPT-6 Sol/Luna, and GPT-5.6-family
OpenAI Platform API-key Responses/Compact traffic. ChatGPT OAuth and older or
unknown model families have that field removed. Deprecated
`prompt_cache_retention` is removed on every path. Current callers should use
`prompt_cache_options.ttl` with the only supported value, `30m`; setting
`mode` to `explicit` disables the implicit cache breakpoint.

Usage ingestion treats ordinary input, cache-read input, and cache-write input
as mutually exclusive stored buckets. Usage pages may report each bucket's
share of total tokens, but do not derive a prompt-cache hit rate from these
counters.
Canonical nested usage details take priority by field presence, including an
explicit zero, before known top-level compatibility aliases are considered.

## Chat compatibility media and signed reasoning

Chat Completions `input_audio` conversion is supported only on the Gemini and
Antigravity routes and for user-role messages. Supported formats, duplicate-field
rejection and `invalid_request_error` behavior are documented in
[Gemini audio input](../providers/GEMINI.md#chat-completions-audio-input).
Claude Chat bridges use opaque `reasoning.encrypted` / `anthropic-claude-v1`
`reasoning_details` for signed-thinking replay, not reconstructed visible
reasoning; see [Claude conversion](../providers/CLAUDE.md#model-mappings-and-protocol-conversion).
Neither compatibility representation bypasses the original ingress audit or
changes provider-bound identity selection.

## Codex Scheduler Quota Windows

OpenAI account scoring reads canonical `codex_5h_*` and `codex_7d_*` usage
fields first. Historical `codex_primary_*` / `codex_secondary_*` snapshots reuse
the same Normalize window classification used when writing extras, so `primary`
is never assumed to be the 7-day window. Reset scoring prefers the canonical
5-hour reset time and falls back to the session window. Relative
`reset_after_seconds` is anchored at `codex_usage_updated_at`; a missing sample
time does not slide the countdown forward on each score. Scheduler weights
and Plus session/quota accounting are unchanged.

Per-account `auto_pause_5h_disabled` and `auto_pause_7d_disabled` suppress the
corresponding OpenAI quota auto-pause and platform scheduling-threshold window,
including account/global threshold overrides. They do not disable the other
window, automatic credit reset, upstream rate limits, model cooldowns or error
policies; those may still make an account temporarily unschedulable.

Automatic credit reset is opt-in on the primary OpenAI OAuth account only.
With `auto_reset_credit_enabled`, the 5h and 7d windows each have a reset
threshold (default 1.0) and an independent `auto_reset_credit_5h_disabled`
or `auto_reset_credit_7d_disabled` flag. Reaching an enabled threshold
pauses selection pending reset. Disabling a window does not disable its
ordinary quota pause. Between the pause and reset thresholds, scheduling
requires fresh evidence of an available credit.

## Upstream Capacity Shed

OpenAI capacity-shed signals (`server_is_overloaded`, `slow_down`, and messages
such as `Our servers are currently overloaded` or `Selected model is at
capacity`) are request-scoped. By default the gateway does not retry the same account and
does not switch accounts. The first upstream response is returned to the
client as HTTP 503. Account health, account-wide scheduling, and pause state
are unchanged. An enabled explicit model-scoped temporary-unschedulable rule
may park only the already mapped model when its status and error fields match;
output text, request metadata, and model names cannot trigger that rule. The
default no-retry rule applies whether or not a model cooldown matches.

An administrator can enable [per-reason account switching](CODEX_PUBLIC_ERRORS.md#按错误原因自动切换账号)
independently of custom text. Only a recognized original error code can opt in.
For example, `model_overloaded` permits an attempt on a different eligible
account for `server_is_overloaded` or `slow_down` before semantic output. A
message-only match, `policy_capacity_unavailable` or the shared public code
does not activate that switch. The scheduler retains its owner exclusions,
session and replay checks, account health attribution and switch limits.
Optional same-account retries yield to owner selection. A recovered attempt
stays out of the client response. Exhaustion uses the final failure's catalog
entry. Native WS requires a replayable first turn. Later WS-to-HTTP bridge
turns must supply a safe current-turn replay payload.

When forwarding these capacity events, Plus uses `server_error` for both
`server_is_overloaded` and `slow_down`. The public error layer applies the effective catalog message.
The rewritten event omits embedded retry-delay headers and reset hints.
This does not remove the reset metadata from real rate-limit events.
The pinned Codex SSE parser classifies the original `slow_down` as a rate
limit and `server_is_overloaded` as overload. Plus keeps
`rate_limit_exceeded` intact. [Codex SSE error parser](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/codex-api/src/sse/responses_error.rs#L82-L98)
With switching disabled, Codex WebSocket HTTP-bridge and native WS turns deliver that rewritten event
on the current connection instead of switching accounts or closing with a
generic proxy failure.

Anthropic `overloaded_error` / HTTP 529 and Grok shared model-capacity errors
follow the same no-retry rule for the current request.

Without a matching switch rule, transport failures, account-scoped 401/403/429
and OAuth 429 windows keep their existing retry and failover behavior.

Account health scoring and permission to try another account are independent.
A connection failure or gateway timeout explicitly permits a bounded attempt
through another account/egress without blaming the selected credential for a
shared transport failure. Before the first semantic output, an unusable grant
(including an expired token without a refresh token or a missing API key) also
enters the same request's account failover loop. Permanent quarantine compares
the failed platform, account type, complete credential document and proxy in one
atomic write; a concurrently reauthorized grant is preserved. Shared credential
dependencies and configuration failures stop without scanning or disabling the
account pool. Exhaustion returns a fixed credential-unavailable message without
provider error details.

Successful OpenAI OAuth rotations use the same exact-grant conditional write and
atomic scheduler notification. A concurrent authorization wins over an older
refresh response; the durable account is reread and its replacement token can
recover the same request. Credential caches are invalidated at that boundary.
Owner or proxy changes, ambiguous persistence, and unchanged-token conflicts stop
without replaying a rejected token or penalizing the account.

Permanent HTTP 401 quarantine for the seven official provider mappings also
uses the exact credential snapshot that produced the bearer sent on that
attempt, including a token refreshed after selection. Durable quarantine must commit
before any process-local scheduling block; a late response from an older grant
cannot disable a concurrent login or API-key replacement. Spark shadow requests
retain the parent snapshot acquired before transport. HTTP refresh retries and
WS attempts bind independent immutable evidence while their outbound identity
stays frozen. A token reused across different credential snapshots marks future
attempt evidence ambiguous and skips quarantine. Without
evidence for the actual bearer, a late 401 can fail over but cannot permanently
quarantine a newly reread parent grant.

Recoverable OAuth 401 cooldowns use the same exact-grant conditional write.
Token-cache invalidation and runtime blocking follow a successful cooldown
write; stale, ambiguous or unavailable evidence cannot pause a newer login.
Native OAuth transports publish their final transmitted grant once to their
own outer attempt, so pre-expiry refresh and internal retries retain correct
evidence for HTTP and streaming authentication responses.
The native Messages, Chat and Responses readers apply existing account-side
authentication and quota handling once for a recognized stream error, including
after output. They continue collecting usage and preserve the no-replay boundary;
unknown errors and shared overload do not acquire account penalties.
Native non-streaming Messages also classify recognized JSON error envelopes
received with HTTP 200 before recording success or writing client output; their
semantic status follows the existing HTTP error and account-failover policy.

WS pool compatibility also includes a private digest of the actual credential
generation, Authorization, destination and proxy. Ordinary, preferred, pinned
and prewarmed connections follow the same rule: changed credentials cannot reuse
an older authenticated socket. A forced preferred connection from another
generation is unavailable. Agent Identity retains its per-dial signing contract;
the compatibility digest does not include signature bytes.

For these mappings, passthrough HTTP 401 also permits account failover before
client output, after the existing same-account OpenAI OAuth refresh attempt.
Explicit custom-status exclusions retain their existing meaning. Other
passthrough statuses continue to use their documented classifications.

The replacement becomes the session owner only after accepted semantic output
or a successful metered result. Later turns retain that owner. Capacity shedding without an explicit switch rule,
unsafe continuations that cannot be reconstructed, and failures after actual
output retain their existing no-replay boundaries on HTTP and WebSocket paths.

## Responses Stream Sequence Numbers

Gateway-synthesized and re-emitted Responses SSE frames always write
`sequence_number`, including `0`. Compact HTTP/SSE bridges number events
monotonically from `0`. Synthetic `response.failed` frames and WebSocket-to-HTTP
bridge error/`response.failed` events emit `0` when the previous sequence is
unknown. Strict clients such as Grok Build treat the field as required and abort
the turn when it is omitted. The OpenAI spec marks it optional; Plus still emits
it so those clients can deserialize the stream.

## Codex Rate-Limit Response Headers

For Codex Responses requests, successful HTTP and SSE responses can include
the following rate-limit fields for both `Primary` and `Secondary` windows.
WebSocket upgrade responses include the same fields when the local Codex
subscription quota view is enabled:

- `X-Codex-*-Used-Percent` is the consumed percentage.
- `X-Codex-*-Window-Minutes` is the window length in minutes.
- `X-Codex-*-Reset-At` is the next reset time as Unix seconds.
- `X-Codex-*-Reset-After-Seconds` remains alongside `Reset-At` for older
  clients that only understand a relative countdown.

When local Codex subscription quota is enabled, `Primary` represents the local
7-day window and `Secondary` represents the local rolling 5-hour window. This
local view is authoritative even when the selected OpenAI account enables
automatic passthrough. The gateway clears all upstream default rate-limit
fields before writing the local values, so one response never mixes upstream
reset times with local percentages or window sizes.

When the local view is disabled, the selected account's real default quota is
visible only when that account enables OpenAI automatic passthrough. Otherwise
the gateway removes the default `Primary` and `Secondary` quota fields after
generic response-header filtering, so an additional response-header allowance
cannot bypass this policy.

A client WebSocket `101` response is committed before the gateway connects to
the selected upstream. The gateway therefore writes only the local quota view
known before the upgrade. The official WebSocket client updates quota from
in-band `codex.rate_limits` events, so the gateway applies the same policy to
the default `codex` event family: replace it with local subscription windows,
pass it through for an automatic-passthrough account, or suppress it. Named
model-specific limit families remain independent. HTTP and SSE headers are
finalized before their response bodies are written.

Beyond the default `codex` family, the gateway parses the official
supplementary declarations on every successful response:

- `X-Codex-Limit-Name` names the default metered limit (typically the metered
  model slug).
- `X-Codex-Credits-Has-Credits`, `X-Codex-Credits-Unlimited`, and
  `X-Codex-Credits-Balance` form a realtime credits snapshot supplement and
  are persisted on the account Extra (`codex_credits_*`); the WHAM
  usage/credit pull remains the authoritative source. In-band
  `codex.rate_limits` events may carry credits without windows and still
  refresh that snapshot.
- Additional metered limit families are discovered by scanning the
  `x-{limit}-primary-used-percent` suffix the way the official client does:
  `x-codex-secondary-primary-*` belongs to the `codex_secondary` family (not
  the default 5-hour window), together with its `x-{limit}-limit-name` and
  secondary-window variants. Additional families and the default
  `X-Codex-Limit-Name` are persisted on the account Extra for diagnostics;
  the default 5h/7d quota windows and the auto-pause thresholds continue to
  come from the default family only.
- `x-codex-promo-message` and `x-codex-rate-limit-reached-type` are official
  display-only declarations and are relayed to the downstream client verbatim
  after generic response-header filtering; the gateway never derives quota or
  billing decisions from them.

Observed `plan_type` values from OpenAI `429` responses are persisted and
applied to the current request's account with copy-on-write credentials. Cached
scheduler masters and sibling requests retain their original credential maps.

On an upstream `429`, the gateway classifies the condition before deciding how
to schedule:

- `x-codex-active-limit` names the metered family the upstream actually hit. When
  it names a family other than the default `codex` family, that family's window
  and reset time drive the cooldown; the default family's healthy 5h/7d windows
  cannot override the named family's exhausted window.
- A 429 whose error type declares an exhausted account quota or credit —
  `insufficient_quota`, `credit_balance_exhausted`, any
  `*_spend_limit_exceeded` variant, or `usage_not_included` — is terminal. The
  gateway opens no same-account retry window for it and parks the account so
  scheduling selects a different one, instead of re-firing a request that cannot
  succeed.
- `openai-model` names the model that actually served the request. It joins
  the response-model observer before body events (terminal body declarations
  still win, and a disagreement raises the conflict flag). In-band events
  follow the official `response_model()` order: nested `response.headers`,
  then top-level `headers` on WebSocket metadata events; `response.model` is
  a Plus fallback when neither header is present. These observations remain
  diagnostic evidence and do not implicitly replace the requested,
  channel-mapped or upstream-selected billing model, including for OAuth and
  setup-token accounts without a public price card and restored legacy tasks.
  Thus channel mapping `gpt-6-luna` to `gpt-6-sol` bills Sol, and a request for
  `gpt-6.1-sol` retains its price even if the provider reports `gpt-6-luna`.
  Only an explicit `response_model` billing source may adopt the observation,
  with identified pricing, no conflict or media charges, and the existing
  non-increasing-price and retail-price protections. Public paid/free cards
  retain their prices and selling factors. The downstream response body is
  never rewritten by billing. The `x-openai-model` spelling is accepted as well.

- `x-models-etag` marks the upstream model-catalog revision. The gateway records
  a bounded, ten-minute mapping from each upstream ETag to the group-specific
  manifest ETag it served, including every source of a merged pinned-account
  manifest. `codex.response.metadata` is translated to the served ETag on native
  WS, WSv2 and HTTP-bridge paths; an unknown mapping is removed so the client
  falls back to its normal catalog TTL. This never refreshes or rewrites the
  pinned catalog bytes or the manually selected Codex identity.
- The `codex_rollout_budget_units` declaration in `response.completed` usage
  is a fractional JSON number; the gateway parses and records it per usage
  log as a reserved billing dimension and does not use it in cost calculation
  yet.

The dedicated `/backend-api/wham/usage` route remains a local-only view. It
returns the API key subscription quota when the local setting is enabled and
returns 404 otherwise; it does not select an account or proxy upstream quota.

Administrators may optionally bind an OpenAI subscription group to one
credential-owning OpenAI OAuth account that is already bound to that group.
This does not change the group's routing pool. Raw default weekly observations
from real inference HTTP traffic (including compatible endpoints) and
`codex.rate_limits` WebSocket events share one observation path, before
client-facing local quota rewrites. WebSocket connection handshake headers
may refresh the account usage cache, but they are a connection-time snapshot
and never drive this feature. Account usage probes, standalone quota
queries and reset-credit workflows never drive this feature. Only an
explicit 10,080-minute / 604,800-second default window with a raw absolute reset
time is eligible. Daily, 5-hour, monthly, unknown and model-specific/Spark windows
never drive this feature. Display countdowns, expired-cache synthetic zeroes,
reset-credit expiration dates and local account A/U costs are not reset signals.

No background worker queries OpenAI for this feature. A reset is evaluated only
when an eligible source account returns a fresh official weekly window during a
real inference session. Local pending events are still processed in the
database, but processing them never performs an upstream request.

Saving a new binding, re-enabling a disabled binding or changing its source locks
the source and clears the group's old baseline. Its first fresh confirmed window
only establishes a baseline; it never clears subscriptions, even if the account
retains an old deadline or pending reset evidence from an earlier activation.
Only a real inference session sampled after activation establishes that baseline;
standalone quota queries and samples observed at or before activation cannot
establish it. Sample time is the HTTP response or WebSocket event time, so a
request that started before activation and completed after it can establish the
baseline. While an off-schedule window is awaiting confirmation, new bindings keep waiting.
Disabling clears the baseline and advances the configuration generation, making
old pending events inapplicable. Upgrades preserve continuously enabled bindings
and existing subscription counters; the migration performs no quota resets.
Migration `265_openai_weekly_reset_observations.sql` changes the event uniqueness
key to include the reset sequence. Deploy it together with the updated backend;
backend instances sharing this database must not mix old and new event writers.
Ordinary group edits, including copying members while retaining
the same reset source, preserve the current baseline and configuration generation; stale
source-configuration saves are rejected for reload. Natural rollover can be
accepted when the prior deadline has expired and the next deadline advances by
more than five minutes. Early deadline changes in either direction, and usage
drops of at least one percentage point with an unchanged deadline, first persist
pending evidence. A separate real inference session sampled at least one second
later and within ten minutes must corroborate it. Deadline changes within five
minutes are treated as clock drift. Stale/out-of-order samples are ignored.
A sample cannot confirm or postpone its own pending evidence. Confirmation
requires two real inference samples: live HTTP `/responses` (and compatible)
headers, or in-band `codex.rate_limits` events. Reparsing the same WebSocket
handshake headers at a later turn cannot corroborate or dismiss pending
evidence. Account usage-cache writes also compare sample times under
the account row lock, retaining subsecond precision: older or duplicate samples
cannot replace newer usage percentages or deadlines. Unrelated account settings
in the same update still merge; missing or invalid historical timestamps do not
prevent fresh snapshots from being stored. No zero-percent observation is required: the first observed
post-reset usage may already be 7% or higher. A first-ever same-deadline reset
cannot be inferred without a prior utilization sample.

Quota, capability-probe and reset-credit observations carry the immutable
credential-owning account and hydrated proxy that actually transmitted the
request. HTTP, native WebSocket, HTTP-to-WebSocket bridges, account connection
tests and compact probes use the same conditional repository port. The merge
locks the live owner and proxy and compares the complete credentials, account
type/status, proxy binding and proxy protocol/host/port/authentication/status.
A missing, changed or deleted owner/proxy discards the response without an
unconditional write, cache merge or reset notification. OpenAI 429 cooldowns and their runtime scheduling notifications use the same
captured-owner conditional mutation; stale headers/bodies cannot block the
successor. ChatGPT `plan_type` learning is restricted to active OpenAI OAuth
owners and conditionally patches only that metadata field after quota/cooldown
observations, without replacing authentication or identity fields.
Snapshot throttles are
isolated by that credential/proxy generation, so an old response cannot suppress
a newly authorized account's first snapshot. The persisted owner-generation
marker resets the snapshot time domain when the grant changes: old future
timestamps, windows, credits and probe runtime state cannot block or leak into
its successor; operator configuration is retained. Observation-only samples refresh
the scheduler snapshot without producing an account-change outbox event.

Migration `296_codex_observation_owner_generation.sql` separates the weekly
baseline of a verified ChatGPT principal and proxy from exact-grant pending
corroboration. Queued confirmed events retain the verified principal/proxy
generation, allowing ordinary token refresh to preserve both a legitimate reset
and a known principal's baseline. Pending samples cannot confirm across token
rotation. A known ChatGPT principal requires both the account/team ID and user
ID; a team ID without a user ID is isolated by the exact credential grant.
Unknown principals use the complete credential generation; a new principal or
proxy establishes a fresh baseline and never clears subscriptions on that first
sample. Empty legacy event generations cannot authorize replay. Both the event
worker and the billing path recheck the current verified principal/proxy (or exact grant for an unknown
principal) and active source before applying a queued reset. They lock the account, then its proxy, then the
group and subscription rows. A source-binding change observed during billing
returns an error and rolls the charge transaction back for retry, without
recording a successful charge or consuming its idempotency key. Deploy the
migration with the updated backend; mixed old/new observation writers are not
supported. No raw credential or proxy secret is stored in the generation columns.

Confirmed resets have a durable monotonic sequence, so two real resets with
the same announced deadline remain distinguishable while refreshes are idempotent.
Each event resets the active subscriptions' 5-hour, daily, and weekly usage;
monthly usage is reset only when the group explicitly enables it and has a
monthly limit. The local confirmation time starts the new subscription windows;
quota limits are unchanged. Historical consumption is not replayed or backfilled
from account A/U statistics, and account usage logs remain intact. New charges
after the reset accumulate normally. Event application and usage billing lock the group and
subscription records in the same order, so a concurrent charge is
deterministically ordered before or after the reset. Deleting the source
account, or removing it from the group, leaves its recorded name and ID on the
group for diagnosis, but disables further automatic resets until another
eligible bound source is selected.

Source membership is checked when creating reset events and again when either
billing or the local event applier applies them. An unbound source neither advances
the group's baseline nor clears usage through a previously pending event.
Observation and event-application paths acquire the group lock before rechecking
membership in a fresh statement, so a lock wait cannot retain pre-edit membership.
Event application also refreshes source eligibility before applying any reset.

An accepted window repeated by the source still establishes missing group
baselines without resetting them. A behind baseline on a continuously enabled
group can be reconciled after natural rollover. Synchronized groups do not create
duplicate events. Opening the group editor reloads its current server detail,
including the baseline, rather than reusing an older list-row snapshot.
While the editor remains open, its baseline/status refresh every 15 seconds
without changing unsaved settings; refreshes stop when it closes.
Async editor detail, routing and manifest-name results are discarded after a
new edit selection, closing the editor or leaving the page.

Creating or editing a group with copied accounts commits its configuration,
membership and scheduler outbox entries together. A failed copy rolls back the
entire write. Copying an unchanged source cannot temporarily expose an unbound
source to reset workers. Copied accounts are locked before the group, in ID
order, matching observation lock ordering and avoiding membership-FK deadlocks.
The same account-before-group order applies to single-account additions,
replacement of an account's group bindings, and batch membership inserts.
Creating a Spark shadow with group bindings also locks the existing credential
parent before groups, since the new account's parent foreign key locks that row.
Membership writers lock all affected existing accounts in ascending ID order
before acquiring live-group locks or inserting membership foreign keys. This
also applies inside a caller-owned transaction; callers that edit groups before
binding members must prelock the complete account set at transaction entry.
Weekly observations and membership writes can wait for one another without
reversing that order, and a rollback retains the original group bindings.

Multiple workers process each group's pending events in order, preserving
earlier monthly-reset decisions. Billing consumes eligible pending events
before adding the request's cost, including inside a caller-owned transaction;
subsequent worker passes cannot erase that cost. Pending events with deleted,
ineligible, disabled, or replaced sources are ignored by both paths. Persistence
of an already received upstream observation uses a bounded five-second context
independent of downstream cancellation and makes no additional upstream call.

This response-header compatibility does not make Codex App API-key calls to
`account/rateLimits/read` available; that App Server authentication behavior is
outside this gateway's request path.

## Codex Residency

The global setting `codex_residency` is `off` or `us`. `us` adds
`x-openai-internal-codex-residency: us` to Codex-protocol Responses forwarding,
including HTTP passthrough and the Responses WebSocket handshake, and to
Codex models discovery for OAuth and API Key using the Codex preset,
refresh, revoke, and chatgpt.com backend-api calls. `off` sends nothing and
strips a client-supplied copy. Authorization-code exchange and device-code do
not send the header. See `docs/OUTBOUND_IDENTITY.md` for the source rule.

## Codex Fingerprint Convergence

OpenAI OAuth accounts may rewrite outbound Codex installation, session, and
thread carriers. Unset accounts use `device` mode. Ordinary Responses,
Chat-Completions-to-Responses, Messages-to-Responses, HTTP-to-WebSocket, and
direct Responses WebSocket turns use the configured account mode. Native
remote Compact v2 is an ordinary Responses session for fingerprint purposes
and therefore also uses the full configured mode. The ChatGPT Codex OAuth
legacy compact compatibility path uses installation-only convergence for every
non-`off` mode and preserves its own compact session, cache, and thread
namespace.

Here `legacy` refers only to the ChatGPT Codex OAuth compatibility branch used
by this gateway. The public API-key
[`/v1/responses/compact`](https://developers.openai.com/api/reference/java/resources/responses/methods/compact)
endpoint remains a distinct supported OpenAI API surface. Response retrieve,
cancel, and other non-create subpaths are not session turns and receive no
fingerprint mutation.

Fingerprint preparation runs before final request construction. The typed
mapper applies metadata convergence without creating new turns or resetting
compaction windows on each generation. `session` mode keeps separate actual
threads and their parent/fork references; `full` mode converges the metadata
thread scope. Routing `session-id` still uses the tenant/session-sharing
execution domain, independently of custom or omitted cache keys. `off`
disables optional convergence, while owner isolation, official carrier
selection, security and sharing policy still apply. WebSocket reuse compares
final stable handshake carriers in every mode. Usage-log `session_id` stays
the sanitized client-original value.

Only credential-owning OpenAI OAuth accounts participate. Personal access
token and Agent Identity accounts follow the same endpoint semantics because
they are OpenAI OAuth credential owners. API-key, setup-token, and non-session
endpoints such as count-tokens and alpha-search are excluded. User-Agent,
Originator, and Version use one source chain: valid credential-owner
`credentials.user_agent`, then valid global `openai_codex_user_agent`, then the
compiled default. Version synchronization changes only the version declaration
of the selected identity.

## Security Audit Content Boundary

Inbound Responses content is normalized for Content Moderation and Prompt
Audit before account selection, billing, concurrency acquisition, fingerprint
convergence, request adaptation, or upstream writes. API-key and OAuth account
paths therefore use the same audit content.

The canonical boundary covers top-level and `response`-nested `instructions`,
`tools`, `input`, reusable `prompt.variables`, message text, tool definitions,
and the arguments, input, output, result, or dynamic tools carried by function,
custom, tool-search, local/hosted shell, apply-patch, computer, MCP,
code-interpreter, and programmatic-tool-calling items. Media fields and
encoded screenshots are removed before text serialization and persistence;
ordinary text in the same structured result is retained.

Content Moderation consumes the same canonical result but selects only the
current direct-user message text and images. It excludes `instructions`, tool
definitions, reusable prompt variables, assistant/model messages, reasoning,
tool calls/results, approval responses, and tool-produced screenshots. This
prevents platform context or external tool content from being reported as a
user policy violation. Prompt Audit consumes the same current direct-user text
and does not scan images. It excludes `instructions`, tool definitions,
reusable prompt variables, assistant/model messages, reasoning, and tool
calls/results. Client harness XML inside user text may be stripped before the
Guard scan. A turn with no current user text is an empty Prompt Audit
selection.
A supported WebSocket control frame may produce no audit input. Unknown sibling
keys, unsupported event/item types, and valid-JSON unrecognized structures pass
through without an audit-derived block. When the canonical extractor recognizes
`input`, `instructions`, or nested `response.input`, an envelope `type` value
does not suppress those extracted segments. An unsupported envelope type is
still counted and safely logged as an extraction failure while those extracted
segments remain auditable.
Non-empty root, nested `response`, and session objects with no recognized field
are counted and safely logged as extraction failures before they pass through;
unknown sibling keys on an otherwise recognized object remain ordinary success.
Direct passthrough runs the audit hook for every client text or binary frame,
including `conversation.item.create` and `session.update`, before any
non-`response.create` frame is forwarded. Unsupported binary/JSON content and
recognized items that cannot be normalized are logged and pass through unless
independent transport/basic validation rejects them. Successfully extracted
sibling content remains auditable. Extraction failure alone never becomes a
policy block, unavailable decision, HTTP 503, or WebSocket close. Compact
keepalive output and channel mapping start only after this gate. The audit uses
an immutable copy of the inbound body so compact normalization and reasoning
policy rewrites cannot remove content from the audited view.

The complete protocol/source matrix is maintained in
[`docs/SECURITY_AUDIT_CONTENT_COVERAGE.md`](../SECURITY_AUDIT_CONTENT_COVERAGE.md).

## Request Replay and Upstream Failures

Custom temporary scheduling rules for HTTP 200 and WebSocket errors inspect only the
event's error fields, using its explicit 400–599 status before the mapped
status. Built-in classification and credential-level authentication handling
retain priority. This includes model-scoped 401 and capacity-shed 503 exceptions
where eligible, plus 429 and 529 handling. A matching account or model rule
can write only against the credential generation that sent the request.
Failure to verify that owner cannot trigger a second, unconditional write.
Output and instructions cannot supply a matching keyword. WebSocket semantic
quota signals and transient errors use this same rule. HTTP handshake failures
retain their original HTTP policy.

Raw Chat and Chat-backed Responses and Messages use the
[stream idle and client disconnect rules](../GATEWAY_INGRESS_TIMEOUTS.md).
Losing the downstream during a silent interval stops output while preserving
observed usage. A drain timeout cannot trigger failover or an upstream penalty.

When a Responses request replays a previous tool call, the gateway preserves an
item `id` only when its prefix matches the item type. In particular,
`custom_tool_call` uses `ctc...`; a mismatched item ID is removed rather than
rewritten. Its `call_id` remains unchanged so the paired
`custom_tool_call_output` continues to reference the original call.

The exact local proxy response `507` with
`exceeded request buffer limit while retrying upstream` is not an account or
model failure. The gateway stops replaying the request, keeps the selected
account eligible, and returns an OpenAI-compatible `413` with:

```text
Request payload is too large to retry safely
```

Reduce the request size or adjust the reverse-proxy retry-buffer policy before
retrying. The gateway does not retry that request through another account,
because doing so can duplicate work and billing while encountering the same
buffer limit.

Connection refusal/reset and HTTP `504` gateway failures are recorded as
provider or proxy transport failures rather than model-capacity failures. A
proxy-backed OpenAI account is isolated by the bounded proxy circuit, keyed by
the configured proxy ID; a shared proxy incident therefore does not directly
put every associated account into an account-level cooldown. Management error
records retain only structured, bounded diagnostic categories and never store
raw proxy URLs, credentials, or outbound User-Agent values.

For the native HTTP/SSE and WebSocket paths, diagnostics distinguish an edge
gateway timeout from the gateway's own response-header, first-semantic-output,
and WebSocket first-semantic-output deadlines. A first-output timeout may use
the existing pre-output controlled failover path; it is never enabled after
semantic output has reached the client. HTTP `/v1/responses` limits account
switches after a first-output timeout with
`gateway.openai_first_output_timeout_max_switches` (default 1, range 1-3); other
pre-output failovers such as idle timeout share that budget.

By default a failed request does not switch hosts on HTTP 400 `request_filtered`.
Operators may opt into one pre-output retry for stateless text `/v1/responses`
requests on group-isolated OpenAI API-key `pool_mode` accounts by listing exact
trusted HTTPS hostnames in `gateway.openai_request_filtered_hosts`. Hosts must
serve Responses directly with redirects disabled and must be confirmed to use
`request_filtered` only for channel availability, never moderation or safety;
the alternate does not update session affinity. The retry remains bounded by
`max_account_switches` and is excluded for passthrough, composite pools, stored
state, tools and background requests.

## v0.2.27 WebSocket compatibility

Native Codex WebSocket upstreams receive the same string-`input` normalization as
HTTP Responses: a nonempty string becomes one user message and whitespace becomes
an empty list. Only the outbound copy changes; the original payload remains the
audit, replay and session-history source. Agent namespace `function_call_output`
items without `call_id`, including `browser_tabs` and future context names,
are audited as untrusted context. Native non-flattened Responses preserve the
source namespace. Compact and flattened requests strip residual namespaces;
third-party HTTP destinations receive the user-text adaptation described below.

Client-visible `response.failed` and `error` events strip only the upstream
`misalignment` detail on HTTP/SSE, native WS, WSv2 and HTTP-bridge paths. Stable
status, code and message remain governed by the Plus public error catalog.
API-key Chat Completions accounts may opt into `openai_chat_session_id`; the
gateway emits an API-key-isolated `X-Session-ID` derived from the canonical
session source without selecting or replacing outbound identity.

HTTP-bridge replay history is byte-bounded. When a turn cannot be retained, the
gateway drops the history atomically. A subsequent frame requiring that lost
history closes with `1012` before admission. An in-progress turn that exceeds
the history budget closes with `1013`. Both require full input on reconnect. An independent
uncached turn still retains its current-turn failover payload.

`gateway.openai_retry_on_connection_reset_before_output` defaults to `false`.
When enabled, a reset/EOF before any client-visible output may replay once on the
same account, excluding dial/proxy/timeout/cancellation failures, plugin sends
that may already have executed, non-replayable bodies and committed responses.
The first attempt may already have been billed upstream, so enabling this is an
explicit duplicate-billing trade-off.

## WebSocket Ingress Limits

`gateway.openai_ws` bounds the lifetime and aggregate count of client-facing
sessions independently from per-turn user and account concurrency:

```yaml
gateway:
  openai_ws:
    http_bridge_enabled: true
    http_bridge_threshold_bytes: 0
    client_first_message_timeout_seconds: 30
    ingress_inter_turn_idle_timeout_seconds: 300
    max_ingress_connections_per_api_key: 64
```

- The gateway announces its own read limit via
  `x-codex-websocket-max-message-bytes`. The optional first-frame HTTP bridge
  uses a separate routing hint from the account's last successful handshake.
  A positive limit up to 1 GiB is usable for 24 hours; a new handshake with
  no valid hint clears it. Reserve 1 MiB when the hint exceeds that margin.
  A positive configured threshold caps that value. With neither, use 15 MiB.
  This routing hint never raises the socket's enforced write limit or the
  gateway's read limit.
- The first-message timeout covers receiving and decompressing the complete
  first client message.
- The inter-turn timeout closes idle sockets after a completed turn; `0`
  disables it.
- The API-key connection cap is distributed through Redis; `0` disables it.

The connection lease is acquired after the first frame passes basic validation
and security audit, before user/account concurrency, billing and upstream work.
An upgraded socket waiting for its first frame is bounded by the first-message
timeout and does not yet consume a Redis lease. Capacity exhaustion or an
unavailable lease backend closes the upgraded socket with code `1013` (try again
later); clients should reconnect with backoff. Audit rejection retains its own
error frame and close status and never consumes a connection lease.

Each active turn independently enters the shared user execution pool after its
ingress audit and reads the current server-side user limit. A stale handshake
limit or a main/subagent header cannot enlarge capacity; idle connections keep
only the separate connection guard. Losing an active turn's execution lease
cancels its actual provider socket, independently from the ingress connection
lease. See [global user concurrency](../COMPOSITE_GROUPS.md#user-concurrency-across-suppliers-and-agent-requests).

Large contexts or slow image-heavy requests may require a higher first-message
timeout. The timeout expires before HTTP bridge routing and is not overridden
by bridge mode.

Distributed connection leases last 60 seconds and refresh every 20 seconds. If
a process cannot confirm a lease for a full lease lifetime, it closes the local
socket instead of continuing outside the global cap.

## Mode Router

Enable the v2 mode router before selecting an account WebSocket mode such as
`http_bridge`:

```yaml
gateway:
  openai_ws:
    mode_router_v2_enabled: true
```

The environment equivalent is
`GATEWAY_OPENAI_WS_MODE_ROUTER_V2_ENABLED=true`. Use `http_bridge` when the
client keeps a WebSocket while the selected upstream uses HTTP/SSE.

## Encrypted history recovery

An explicit `invalid_encrypted_content` HTTP 400 or HTTP 200 SSE
`response.failed`/`error` may recover once on the same credential owner before
semantic output is committed. The HTTP and SSE paths share one request-local
recovery budget. Metadata and gateway keepalive do not count as output; delivered
text, reasoning, tool actions and media do. Generic error messages do not trigger
cipher cleanup.

The replacement body uses the existing encrypted-history sanitizer: remove
rejected opaque encrypted fields/compaction while retaining readable reasoning
summaries, ordinary input, tool calls/results, and required continuation IDs.
Without usable input after cleanup (including an isolated reasoning ID with no
readable summary/content), return the original failure without replay.
Both regular forwarding and HTTP passthrough use the same rules and the same
account identity snapshot. No account switch or unauthenticated identity source
is introduced by this recovery.

The recovered rejection is recorded as a `retry` upstream attempt with reason
`invalid_encrypted_content`, and updates the existing session invalid-cipher
lineage. Only the final response contributes the final usage result; no extra
terminal event or duplicate final billing occurs. A repeated rejection is
returned normally. See [error diagnostics](../ERROR_REQUEST_DIAGNOSTICS.md).

## Administrator usage service-tier diagnostics

The administrator usage table has an optional **Service tier** column, hidden
by default and enabled through column settings. It shows only request and
response lines, for example `Request Fast` and `Response default`, for OAuth,
setup-token and API-key accounts. The billing line and the request/response
difference hint are not displayed.
`requested_service_tier` records the final outbound tier after pass/filter/force
policy, before billing resolution; `priority` and `fast` display as `Fast`.
`response_service_tier` independently records the upstream declaration, preserving
`default`, `priority`, `fast` and unknown provider values (trimmed, at most 64
characters). HTTP bodies, SSE terminal events and individual WebSocket turns use
these diagnostics. Responses creation/in-progress echoes are ignored; terminal
declarations take precedence. Conflicting nonterminal Chat Completions chunks
without a terminal declaration do not establish a response tier.

Migration 284 adds nullable snapshots without backfilling: historical NULL values
mean **Not recorded**, a newly captured empty request means **Unspecified**, and
an empty response means **Not returned** (no unambiguous declaration). The
billable `service_tier` follows the Fast/default settlement rule above: a final
outbound Fast tier is billed as Fast when the response echoes `default`, while
an explicit `flex` response or a filtered Fast request is billed at the actual
sent tier. Diagnostic request and response fields are never rewritten from the
billable value, and a `default` response alone does not prove that Fast was
disabled, especially through Codex OAuth or compatible providers with their own
reporting behavior.

Both administrator and user cost details show the recorded `service_tier` above
the rate using the upstream-compatible formatter. `fast` and `priority` display
as Fast, `default` and `standard` as Standard, `flex` as Flex, and `ultrafast` as
Ultra Fast. Other non-empty values pass through unchanged; missing or empty
values display as Standard. The model column shows a Fast badge only when the
record's effective platform is OpenAI and the final request Fast state is true.
Composite groups resolve the effective platform from the selected account.

Anthropic Messages conversion applies the same OpenAI Fast policy whether the
selected OpenAI account uses Responses or Chat Completions. The exact
`anthropic-beta` Fast token requests priority; trusted group force applies
before global pass/filter/block/missing-tier rules. A blocked request returns
before an upstream write. Usage records capture the final converted tier and
settlement uses the accepted retail Free Fast setting. Native Anthropic
forwarding and other target platforms retain their own protocol behavior.

Raw usage tier fields are administrator-only API data. User usage responses omit
`service_tier`, `requested_service_tier` and `response_service_tier`. The public
nullable boolean `request_fast_enabled` describes the recorded final request:
trimmed, case-insensitive `priority`/`fast` mean true, `default`/`auto`/`flex` mean
false, and missing, empty or unrecognized values mean null. It is derived only
from `requested_service_tier`, never the upstream response, billable tier, model,
cost or current configuration. The user and administrator cost tooltips also
show the nullable `billing_service_tier`, normalized from the stored billable
tier to `fast`, `standard`, `flex` or `ultrafast`; null means a historical record,
captured absence or unrecognized value and is omitted instead of being inferred.
Free Fast keeps the Fast raw card and charges Standard, so the field remains
`fast` while the original and actual amounts differ. The user table places the
request Fast state and reasoning effort below the requested model; raw tiers
remain absent from user column settings and exports. This display does not
change pricing.


## Codex transport and active probe timing

The ordinary Codex configuration explicitly sets `supports_websockets = false`
and still streams over HTTP/SSE. The WebSocket configuration explicitly enables
it. A custom provider in official Codex defaults this setting to false; HTTP
streaming does not buffer the whole response. Client WebSocket and upstream
WebSocket are separate decisions; account/global routing may bridge to HTTP/SSE.
Connection reuse can improve continuation overhead, but does not remove audit,
scheduling, retry or model reasoning time. Compare the same model, effort, tier,
credential owner and network exit before attributing slow first text to transport.

V1 probes optionally set `stream_probe=true`, consume `response.output_text.delta`
and require `response.completed` with completed status. `response.incomplete`,
`response.failed`, `error` or disconnect cannot pass based on partial text.
The standalone probe `first_text_ms` clock excludes metadata/reasoning/tool events
and does not change real-request first-byte/token billing observations.


## Runtime Codex upstream WebSocket controls

The outbound settings page persists two independent controls in the settings
store (no new deployment environment variable):

| Admin settings field | Default | Effect |
| --- | --- | --- |
| `openai_codex_ws_enabled` | `true` | Permit new upstream WS work within existing deployment/account restrictions |
| `openai_codex_http_ws_enabled` | `false` | Prefer upstream Responses WS for eligible HTTP streaming requests |
| `openai_codex_ws_deployment_allowed` | Read-only | Whether startup flags permit Responses WS for any account type |

The first switch controls **gateway-to-upstream** connections. It does not
turn off client-facing WS ingress, HTTP streaming or HTTP/2. Startup `enabled`,
`force_http`, account-type gates, Responses WS v2 enablement, account mode/off
and account force-HTTP remain authoritative. Missing persisted fields preserve
the defaults above; malformed values and database read failures disable new WS
work. Saving updates the local settings cache immediately; other instances
observe it within five seconds.

With the preference enabled, a streaming HTTP `/responses` request can use the
existing WS pool and stream its events back as SSE. Compact, non-streaming,
background, opaque `previous_response_id` continuations and stream-ID requests
remain HTTP. Passthrough on/off does not change this selection or identity
priority. Native HTTP continuations retain their ID; the gateway must not drop it to
make an upgrade eligible. An explicit account opt-out is never overridden.

Only a handshake/dial failure before generation submission can fall back to
HTTP. Existing `fallback_cooldown_seconds` (default 30) suppresses subsequent
upgrade attempts for that account; zero explicitly disables cooling. A write
attempt followed by disconnect or missing output is ambiguous and is not
replayed through HTTP. Upstream WS support is therefore optional; enabling this
preference does not establish a first-text latency improvement.

Disabling upstream WS prevents new dials, acquisition/reuse and prewarm. Active
turns finish; Live sideband checks each audited client data frame and blocks
new frames when disabled. Later native Responses WS turns close with 1012 and ask the client to
reconnect with full history. Idle pooled sockets drain on the existing
30-second sweep (plus cross-instance settings propagation). A new admitted
client WS may use the HTTP bridge; an opaque continuation without retained
history, or pointing outside its last retained response, is rejected with 1012 before billing/concurrency hooks or upstream
writes. Audit still precedes account selection and each subsequent turn's
billing/concurrency/upstream side effects. Existing account ingress opt-outs
remain in force.

OAuth/API-key provider HTTP and WS handshakes use the same trusted identity.
WS handshakes add `OpenAI-Beta: responses_websockets=2026-02-06`; HTTP removes
legacy Responses and WS-only beta declarations. Native Codex uses `session-id` and drops
`session_id`/`conversation_id` aliases after Plus session isolation. OAuth
ChatGPT account headers remain credential-specific. See
[Codex client profiles](CODEX_CLIENT_PROFILES.md) for auxiliary/auth omissions.

### Same-user shared OpenAI affinity

Ordinary routing hashes remain scoped to the API key. Opt-in sharing derives a
separate same-user digest from explicit session headers, `prompt_cache_key`, or
Messages metadata. It can reuse a binding across keys only for the same
authorized user and account and the groups allowed by that account's current
`ScopeVersion`. Content-only hashes and random WebSocket fallback seeds never
share. The shared v3 index requires current-policy proof; editing the sharing
policy makes prior bindings unusable and cannot revive them later. Normal token
refresh does not rotate `ScopeVersion`. Cache-only WebSocket selection also
defers ordinary and shared affinity publication until the selected account
passes client-policy checks and terminal concurrency admission; rejecting a
candidate cannot expose it to another key through the shared index.


Quota read-side provenance is mandatory as well as write-side CAS. Automatic quota pause, credit-reset decisions, and quota-based scheduling scores may use only observations whose `codex_usage_owner_generation` matches the current credential owner and proxy. Unmarked legacy or mismatched observations may be displayed and trigger a new probe, but cannot pause an account, consume a credit, inherit probe-failure backoff, or reset subscription usage. Operator thresholds, explicit disable flags and manual session windows remain intact. Spark shadows validate their own quota against the current parent grant using the existing parent-health lookup; the parent's global quota does not block Spark.

The administrator table also displays the billing tier and flags
`priority`/`default` request/response differences. New `outbound_metadata`
records the dispatched tier from the final JSON body only when the request is
actually handed to the final transport (including after Codex/gzip request
compression preparation); this takes precedence over an earlier transform's
tier at usage settlement. An omitted wire tier is recorded as observed but
unspecified, not silently reused from a previous turn. `outbound_transport`
distinguishes native sends, verified CLI bridge callbacks and managed-task
execution; historical evidence is unknown. Native/bridge rows without a
recorded User-Agent keep their send label and show “UA not recorded”; NULL,
`unknown` and omitted metadata show “Outbound evidence not recorded” without
guessing the cause. These fields are administrator-only and do not prove
upstream Fast execution.
See [CLI usage and evidence](../CODEX_CLI.md#usage-accuracy-and-outbound-evidence).

## Downstream Codex safety buffering notices

The carrier contract follows the reviewed Codex source's
[`ResponsesStreamEvent` parsing](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/codex-api/src/sse/responses.rs)
and [header treatment](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/codex-api/src/safety_buffering.rs).

The administrator setting `openai_codex_safety_buffering_suppressed` defaults
to `false`. It applies to OpenAI OAuth and API Key accounts, including custom
API Key endpoints, the official CLI transparent bridge, and transport plugins.
It is a downstream display projection: upstream requests, safety decisions,
account identity, billing and credential ownership keep their existing rules.

When enabled, the final HTTP/SSE or WebSocket writer removes top-level
`safety_buffering` and the buffering-specific `type`, `use_cases`, `reasons`
and `retry_model` fields in `response.metadata` whose `metadata.type` is
`safety_buffering`. Mixed-event verification, moderation, guardian and unknown
sibling metadata survive. Body text, tool arguments and nested user fields keep
their contents. Real errors, usage and terminal events remain visible. The two
`x-codex-safety-buffering-{enabled,faster-model}` response headers are removed
before response commitment, including the protocol's embedded header carrier.
If only the target notice remains after projection, its entire
`response.metadata` event is discarded, including SSE event/id framing and WS
text or binary frames. No empty envelope, empty frame, replacement message or
client action is emitted. Independent SSE comment keepalives survive. Unknown
root fields or sibling metadata make an event mixed, so they are retained.

Each complete event uses the current instance's setting at actual downstream
write, including staged/pending output and bridge replay. Enabling or disabling
it affects an ongoing generation without resubmitting, reconnecting or changing
transport. Already committed events cannot be recalled; suppressed historical
fields are not replayed. HTTP/handshake headers cannot be retroactively changed;
after a mid-stream disable, a later notice without `retry_model` may therefore
lack the header-derived retry option.

Successful saves update the local runtime atomically. Other replicas reconcile
through the existing Redis invalidation bus and a one-second background poll;
this is eventual consistency, not simultaneous cluster-wide commitment. Failed
refreshes retain the last valid value; an unavailable first read uses the default
off. Malformed projection input passes through with a structured,
content-free diagnostic. One event is staged using the existing anonymous spool;
fragmented JSON and SSE above 4 MiB remain subject to projection. There is no
size-based raw bypass; existing gateway parsers own accepted input limits. At
projection the accepted event is materialized for the JSON transform, rather
than retaining a whole generation. Staging/write failures follow transport
failure handling and never release unsanitized staged data as a fallback.
Existing endpoint validation and transport
failures keep their owning behavior. Keepalive, cancellation and resource
cleanup are independent of notice suppression.
An EOF event without a final empty line is flushed before reporting delivery;
a failure on that final write marks the client disconnected while retaining
collected usage and any existing upstream error.

## Downstream session error wording

OpenAI-owned calls (OAuth, setup-token, API Key and custom API-key addresses) are
always classified at the failure source and return platform-generated text.
`openai_error_messages_normalized` is now the "use custom messages" mode; it
does not enable classification. On first start and with custom mode off, every
entry uses its built-in default. With custom mode on, saved overrides apply and
all other entries keep their defaults. The complete 76-key catalog, defaults,
groups, admin API and conflict semantics are owned by
[the public error contract](CODEX_PUBLIC_ERRORS.md).

The downstream projection rebuilds every confirmed failure from the platform-
generated `type`, `code` and `message`, bounded correlation fields and the
protocol's terminal shape. Only the approved platform-level `param` values
(`model`, `input`, `tools`, `instructions`, `previous_response_id`,
`service_tier`, `stream`, `messages`, `system`) survive. It drops upstream
`detail`, `innererror`, nested field paths, extensions, URLs, account or plan
text and diagnostic headers (`WWW-Authenticate`, `Location`,
proxy/debug/tracing headers); `Retry-After` remains. HTTP status is normalized
to the catalog row (B01–B05/B08 → 503, B06/B09/B13 → 429, B07 → 503,
C03/C05 → 502); retry and failover, billing, usage and security audit keep
their original behavior. Local authentication, balance, quota, audit and
assistance errors keep their local contracts.
WebSocket close reasons use the same effective text and are truncated on UTF-8
boundaries. User error history rebuilds the same safe projection; administrator
Ops retains its original diagnostics.

The three previously handled codes remain in the catalog: A12
`session_account_lost`, C03 `upstream_response_interrupted` and C04
`upstream_unavailable`. C03 and C04 no longer share one sentence. Non-OpenAI
providers are untouched. Admin text is plain single-line text of 1-500 Unicode
code points; blank, control-character, unknown-key and stale-revision writes are
rejected with 400 or 409.

## v0.2.20 protocol corrections

Terra API compatibility accepts `none` reasoning but rejects `minimal`, following
the [official model page](https://developers.openai.com/api/docs/models/gpt-6.1-terra).
Tool calls must use Responses; plain Chat requests remain supported. Codex's
client descriptor retains its separate default effort and window. OAuth/setup-token
Terra requests share the subscription long-context exemption with Sol; API-key
requests retain the API card and Plus frozen pricing and explicit operator rules.

OAuth passthrough accepts an empty string `instructions` and restores the client's
original instructions in response echoes. Missing instructions do not replace
existing developer/system input. Non-stream Responses reconstruct JSON from SSE
even when OAuth upstream omits Content-Type, including incomplete/cancelled
terminal responses. The WS HTTP bridge resolves fingerprints from the same Plus
credential-owner snapshot as HTTP and retries; inbound headers cannot select identity.

Image accounts may restrict eligible 1K/2K/4K tiers. Spillover selection preserves
the binding that existed before the first size pass. An unspecified size retains
each Plus scheduler's existing selection policy: legacy priority/load selection
and advanced response-ID affinity remain distinct. Native GPT Image 2.6, SVG,
markup and animation controls cannot silently fall back to a Responses path
that discards them. Ingress audit still precedes account selection and writes.
Active API-key image probes omit `response_format`: GPT Image models always
return base64 and do not support that legacy parameter, per the
[official Images API](https://developers.openai.com/api/reference/resources/images/methods/generate).
Transport-error cooldown remains enabled unless
`gateway.disable_openai_transport_error_cooldown` is explicitly true.
For pool-mode accounts a reachability failure can switch attempts without
cooling down the entire account. Rejected proxy credentials remain a
persistent failure. A shared proxy still uses its own circuit.
Native Anthropic-to-Chat/Responses conversion preserves the original read-limit
or cancellation error in the returned error chain, including buffered responses.
Already observed usage remains available as incomplete usage; failed streams
cannot synthesize a successful terminal response.

## v0.2.21 usage and compatibility

Observed cache writes may include `cache_write_tokens_details` with integer,
nonnegative `ttl_30m_tokens` and `ttl_12h_tokens` summing exactly to aggregate
`cache_write_tokens`. Invalid or absent details retain aggregate billing;
historical zero counters never imply an observed duration. The independent
12h price, explicit-zero semantics, speed/context factors and frozen settlement
are defined in [channel pricing](../CHANNEL_PRICING.md).
The same wire validator supplies HTTP usage, typed Responses-to-Chat/Messages
conversion, and native WS passthrough. Typed reserialization retains the nested
duration details. Terminal usage replacement, per-turn WS results and session
totals preserve the validated buckets without double counting; invalid or absent
details keep aggregate billing rather than retaining an earlier split.

HTTP Responses rejects invalid UTF-8 before JSON transformations, selection or
upstream writes. Valid call-less `agent` page snapshot outputs become untrusted
user messages only after raw ingress audit; shared wire validation supplies the
same canonical user attribution to both audit engines. Anchored tool results
remain tool context, and unknown valid structures retain audit pass-through.
Namespace routing and `encrypted_function_args` markers (including null/empty
arrays) survive compatibility handling; sealed arguments never become plaintext.
Effort validation runs after model mapping and applicable group policies.

WebSocket search activation can reconnect a pooled connection initialized
without search before sending the newly requested search turn. Later turns are
not replayed after semantic output. Metadata, empty reasoning announcements,
media and terminal aggregates never start strict token timing; first byte and
first meaningful output remain separate. The obsolete TTFT setting stays removed.

## v0.2.22 compatibility

Codex `additional_tools` declarations retain their IDs when history storage is
disabled. The transport rules above govern the spelling of UUID-shaped `at_`
IDs and their matching `item_reference` IDs.

The OpenAI tool-schema adapter removes unsupported regex constraints from
`pattern` and `patternProperties` while retaining ordinary patterns. JSON
Unicode escapes receive the same normalization as their decoded characters.
Removing a pattern-property key reopens restrictive `additionalProperties` so formerly
accepted argument keys remain representable. Traversal stays inside schema
keywords and preserves instance values such as `examples`, `default`, `enum`
and `const`. These transformations follow ingress audit and retain the shared
body-size, nesting and edit-count limits.

If a concurrency keepalive already committed SSE response headers, a later
upstream error uses an SSE error event. Before streaming begins the endpoint
retains the applicable HTTP error response. The concurrency ping setting is
documented in [Docker configuration](../../deploy/DOCKER.md#startup-and-database-recovery).

## v0.2.23 cache-creation accounting

Anthropic's `cache_creation` breakdown decides the TTL classes a write is billed
at, while the flat `cache_creation_input_tokens` is the provider's own total.
`ephemeral_5m_input_tokens` and `ephemeral_1h_input_tokens` are read as pointers,
so an explicit zero means "no write in this class" rather than "field omitted".

Both quantities resolve into one total, in this order: a positive flat total, then
the breakdown sum, then zero. A positive total wins because a stale breakdown can
report zero classes while the aggregate still carries the write; the breakdown
only becomes the source when the total is missing or zero, which is how
compatible providers that report the split alone stay billable. Billing caps a
contradictory breakdown at that total instead of trusting the classes. The
buffered converter, the streaming state machine and the service usage merge all
resolve the same total, so the uncached input bucket
(`prompt_tokens - cache_read - cache_creation`) cannot drift.

`cache_write_tokens` and `cache_creation_tokens` remain two spellings of one
quantity. A declared `cache_write_tokens` now wins even when its value is zero or
negative: presence is preserved through JSON round trips, a negative value clamps
to zero, and the older alias is not counted on top. Clients that omit the field
keep the previous fallback to `cache_creation_tokens`. The resolved total is also
what `input_tokens_details` advertises, so a zero write leaves no uncounted
alias in the detail block. See [channel pricing](../CHANNEL_PRICING.md) for the
price side of the TTL classes.

### Compatible snapshot semantics

Anthropic-compatible providers replay the whole usage object. A later
`message_delta` therefore often repeats `cache_read_input_tokens` and
`cache_creation_input_tokens` as zeros after `message_start` already reported real
values. Treating those repetitions as authoritative silently erased the write and
under-billed the request, so a zero now only applies when the current value is
also zero; a positive value always wins. The same rule governs the compat prompt
normalization path, the passthrough SSE reader and the Antigravity extractor.

The generic SSE reader, passthrough SSE reader and Anthropic bridges track whether
the total came from a positive aggregate or the TTL breakdown. A TTL-only update
recomputes a derived total. Once the provider sends a positive aggregate, later
TTL fields update the classes while that aggregate continues to govern the total.
These readers also retain `message_start.output_tokens` if a later frame repeats
zero. The Antigravity forwarder carries both parsed TTL classes into settlement.
See `gateway_cache_snapshot_semantics_test.go`.

For Responses-to-Messages conversion, a terminal frame's `response.usage` governs
the client message and settlement. The frame's top-level `usage` provides the
fallback when the nested field is absent.

### Prompt total reconciliation

A compatible provider reports `prompt_tokens` as the total of Anthropic's three
buckets, then keeps refining only the cache buckets in later frames. The gateway
remembers that total on the usage object, so a frame that carries nothing but
`cache_read_input_tokens` still recomputes the uncached bucket as
`prompt_tokens - cache_read - cache_write`. Without it a cache-only update grew the
cache bucket while the uncached bucket kept its old value, and the three buckets
stopped summing to the provider's own total.

A reported `prompt_cache_miss_tokens` is authoritative and wins outright; it also
invalidates the remembered total, because hit and miss describe the same quantity
in different shapes and mixing them double counts. The reconciliation runs in the
SSE patch merge, the Anthropic usage merge and the compat prompt normalization, and
`message_start` and `message_delta` both feed it. See
`anthropic_prompt_total_reconcile_test.go`.

Buffered conversions (Responses, Chat Completions, and both native-Anthropic
bridges) now rebuild the client response from the merged usage instead of a
stripped structure. Previously those paths copied only input, output, cache-read
and the flat cache-write fields, so a response whose writes arrived as a 5m/1h
breakdown reported `cache_creation_input_tokens: 0` to the client while the
request was billed for the writes. A stream that reported only cache buckets also
counts as reported usage, so the guard no longer discards it as "nothing to say".

## Upstream request and response compatibility

Repeated JSON members fail basic validation (HTTP 400 or Responses WebSocket
policy close). JSON Schema and custom tool-argument key spaces preserve
distinct case-sensitive names. Arbitrary `metadata` keys also remain
case-sensitive, so `tag` and `Tag` may coexist. The reserved `metadata.user_id`
field still rejects case-folded aliases such as `user_id` plus `USER_ID`,
because typed Antigravity binding and gateway session extraction must agree.
Exact duplicate metadata keys, including equivalent JSON escapes, remain
invalid. Requests with unique unknown fields retain the existing audit and
forwarding rules.
See [security audit coverage](../SECURITY_AUDIT_CONTENT_COVERAGE.md).

Codex external IDE context, unnamed context, and proposed plan chunks use
the same shared post-audit adapter as browser context. The
`configuration_update` item can record the last explicitly requested
reasoning effort for the turn while the top-level request remains stable.

For third-party OpenAI API-key destinations reached over HTTP Responses, named
`function_call_output` items without a call ID are adapted to `user` messages.
The message text is tagged as `<external_NAME>text</external_NAME>`, with
delimiter characters in the source name percent-escaped. A string or an array
of plain `input_text` parts can be represented this way. The gateway reports
HTTP 400 `named_context_requires_text` for incompatible output and returns the
equivalent WebSocket error event when using the HTTP bridge. This request-level
failure has no upstream write, usage charge, account penalty, or account retry.
Each outbound attempt starts from the canonical request, so an account switch
uses the format appropriate to the new destination. Official and Gov API
endpoints, the ChatGPT backend, and native WebSocket sends use their native
representation for items that reach this adapter.
Clients can select the user-message representation directly by setting
`features.untrusted_as_tool_output = false` in Codex configuration.

When a compatible upstream ends an SSE response with empty output, buffered
Chat and Messages can reconstruct completed items from prior stream events.
Text, refusal and reasoning parts retain suffixes and later parts supplied
only by completed text or part events, using each part's own index. Repeated
completed snapshots do not duplicate content; populated item and terminal
output remain authoritative, and hosted items retain their ordering.
Messages streaming also recovers a later done-only text part when its nonempty
`item_id` and `output_index` match an earlier message item declaration. Parts
remain distinct by `content_index`, including when their text is identical.
Repeated done snapshots do not duplicate text. Without that identity anchor,
unfamiliar indices retain the existing duplicate guard; conflicting item IDs
cannot replace a declared message's output-index binding.

A tool-level Alpha Search 403 can trigger request failover without affecting
account scheduling. A verified account or workspace access rejection retains
its account-level handling. OAuth refresh persists a successful token
rotation with a bounded exact-owner write even if optional enrichment
runs out of time. WHAM usage and reset token acquisition also completes
that local write, retaining its complete credential-owner, identity and proxy
CAS checks. The original canceled caller context still governs quota HTTP
requests; persisting the new refresh token does not resume a canceled operation.
After a successful quota rotation CAS, bounded local cleanup invalidates the
old access-token cache and rereads the committed owner even if the caller was
canceled. Cleanup failure terminates token acquisition without retrying the
issuer; a later request cannot be handed a stale cached token as the new grant.
