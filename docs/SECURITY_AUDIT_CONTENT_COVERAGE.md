# Security Audit Content Coverage

Risk-control prompt evidence recorded after an upstream `cyber_policy`,
`claude_safeguard` or ordinary OpenAI safety rejection uses the same canonical
`backend/internal/auditcontent` extraction view with the request's protocol.
Only canonical current user prompts and current tool outputs become evidence;
historical turns, instructions, unknown items and incomplete structures are not
recovered by walking backwards. Unknown-only or malformed payloads return empty
evidence and pass through without creating an audit block, changing ingress
audit order, or bypassing the pre-side-effect boundary. Stored excerpts and
upstream rejection details are redacted before persistence; structured
exception logs never include raw prompt content or credentials.
The [gateway ingress domain deadline](GATEWAY_INGRESS_TIMEOUTS.md) starts at
HTTP ingress or when a Responses WebSocket turn starts. The deadline only
controls request lifetime. Every accepted request and turn crosses canonical
extraction and both applicable audit engines before any provider write,
scheduling, billing or capacity acquisition.

[Aggregate API keys](AGGREGATE_API_KEYS.md) resolve an authorized ordinary
pay-as-you-go group using read-only grants, model and native capability metadata.
The original body is restored before the unchanged canonical audit entrypoint;
Files uploads retain the streaming parser. The selected group is request-local,
so both audit engines evaluate its policy before scheduling, concurrency/RPM,
billing reservations or provider writes. No aggregate cross-group fallback is
permitted after audit. Unknown valid items, sibling fields and incomplete
extraction preserve the existing pass-through contract. Explicit group hints
for resources and continuations cannot grant access outside the current scope
or replace existing resource/key/account ownership checks. HTTP and every WS
turn retain the existing canonical extraction and trusted outbound identity.

The v0.2.27 import generalizes Codex agent-context normalization in
`backend/internal/openaiwire`: `browser_tabs` and future `agent` namespace
`function_call_output` items without a `call_id` become untrusted user text before
both audit engines run. Client-supplied names are restricted to Codex's tag shape
or replaced with a generic tag; paired calls, other namespaces and invalid known
context retain their existing validation. Nested Responses envelopes use the same
normalizer. The upstream content-moderation excluded-account deferral is not
imported: configuring exclusions never moves audit after account selection, and
no request bypasses the pre-side-effect boundary documented above.


Administrator [read-only user assistance](USER_SUPPORT_VIEW.md) exposes explicitly registered panel GET reads, including existing image history, downloads and model catalogs. Model catalogs reuse the existing discovery handlers and trusted outbound identity contract. It does not expose inference, image submission, provider probes or other gateway write paths. The real administrator remains the management-audit actor, while the separately validated target scopes reads. No inference extraction, moderation ordering or outbound identity behavior changes in this flow.

The unified image console adds authenticated user-history GET reads (capability,
historical filter options, list/detail, task-local image ordinal and ZIP), plus
failed-history deletion. These management routes do not accept generation
prompts or select provider accounts, reserve balances, run generation or release
unfinished-task capacity. Support registers only target-authorized GET variants;
the original gateway generation/batch endpoints retain the same two-engine
canonical extraction and pre-side-effect ordering. Object reads use trusted
storage configuration and exact recorded keys, never user-supplied URLs.

The administrator-only model-quality inspection feature reuses account-test
adapters for administrator-configured questions. Its integration changes no
public inference body, canonical extractor, audit engine or HTTP/WS admission
ordering. Question prompts are inserted into existing provider text fields
before signing. The inspection runner cannot act as a gateway forwarding
adapter or bypass either engine for accepted gateway requests.

This document is the normative content-extraction matrix for Content
Moderation and Prompt Audit. The shared implementation is
`backend/internal/auditcontent`; protocol handlers and account paths must not
maintain alternate text extractors.

The November 8 [Codex source review](OFFICIAL_AGENT_BASELINES.md#november-8-protocol-alignment)
includes chronological Responses Lite tool catalogs and developer Code Mode
definition/removal messages. They remain context, not current direct-user text.
Both engines consume the original envelope before outbound namespace migration;
recognized current user siblings remain auditable, and an unknown-only current
item passes without an audit supplier request. The shared real-shape fixture is
`backend/internal/testdata/official_agents/codex_incremental_exec.json`.
The fixture also includes an object-shaped turn metadata carrier. Its fields
are context, never current user text. Identity mapping and conversion to the
official JSON string happen only after audit, on the outbound copy.

For Responses the last-item rule below uses the last recognized boundary.
An unsupported trailing item alone does not conceal an adjacent recognized
user message. A recognized control such as a compaction trigger ends the
preceding user turn, even if an unknown item follows it. Never search the
whole history for a user message. See `responsesCurrentStart` and
`TestPromptSnapshotUnknownItemPassesEmptyAndKeepsExtractedSibling`.

`handler/TestCodexIncrementalExecCanonicalAudits` covers HTTP and flat/nested
WS envelopes; `TestCodexIncrementalExecRealAuditsBeforeSideEffects` exercises
both real engines, HTTP/WS, and OAuth/API-key candidate types, with zero account
selection, billing, concurrency or provider writes on recognized-content blocks.
Its unknown-only controls reach user admission without an audit-derived block;
the fixture then denies that slot before account/provider work. No extraction,
audit policy or endpoint validation rule changes. Downstream answer display
metadata is independent of these ingress decisions.

The opt-in [official Codex CLI transparent bridge](CODEX_CLI.md) retains the
existing Responses, Chat, Messages and Responses WebSocket ingress endpoints.
It changes the prepared outbound HTTP transport only after their existing
authentication, basic validation, canonical audit, scheduling and admission.
Both audit engines receive the original protocol envelope before a CLI process,
local relay or provider send can start. Each WebSocket turn retains the same
audit and owner-generation fence; the existing HTTP bridge adapts SSE events
back to frames without invoking the CLI agent loop. Unknown valid items and
siblings retain this document's extraction pass-through contract. Account and
global bridge switches cannot change content classification or bypass audit.
`TestCodexCLIBridgeOrdinaryResponsesBothRealAuditsPrecedeSideEffects` and
`TestCodexCLIBridgeOrdinaryResponsesBothEnginesReceiveOriginalEnvelope` retain
the real-engine recognized-sibling and unchanged-envelope ordering evidence.
`TestCodexCLIBridgeUnknownResponsesPassBothAuditsBeforeTransportAdmission`
checks OAuth and API Key accounts with their bridge permission enabled: unknown
valid input passes each real engine before user/account admission, without
calling an audit supplier. A later unavailable bridge remains a transport error
and cannot authorize native fallback.

The optional [managed Codex CLI task route](CODEX_CLI.md),
`POST /v1/codex-cli/responses`, accepts a deliberately limited single-turn text
Responses envelope. Its basic-validation contract permits only `model`,
string `input`, string `instructions`, boolean `stream` and the supported
`reasoning.effort`. Unsupported/multiturn/tool/media/continuation structures
receive the endpoint's ordinary HTTP 400 basic-validation response, rather
than an audit extraction or policy failure. After authentication and basic
validation, the unchanged canonical Responses extractor feeds both audit
engines before model/account admission, concurrency, reservations, credential
refresh, private task-file creation or CLI process startup. An audit rejection
cannot start a task or write its `auth.json`.

The string input is current direct-user content; instructions remain context.
The shared extraction contract retains its existing pass-through treatment for
unknown/unextractable content on endpoints that accept it. This new endpoint's
narrow syntax does not redefine extraction failures as violations or 503s.
All extraction/evaluation/dependency exceptions retain the existing structured
request-ID/endpoint/protocol/stage/reason/byte-count logging without raw prompt
or credentials. CLI-internal model turns and tool results occur inside the
admitted agent execution and are not separate client ingress turns. Full
Access may execute tools as the service user; its process and filesystem
effects are independent of whether a final text response is produced.

Codex's October 28 source review includes named unpaired `function_call_output`
context from official commit `6d8f311b00e823052622eac2b463919ad86a666d`.
The item has a nonempty `name`, optional `namespace`, a text/content-array
`output`, and an absent/null `call_id`. It is self-contained context rather
than a reply requiring a previous tool call or response anchor. Both audit
engines retain the existing canonical tool-output extraction: name/namespace
are source metadata, recognized current user siblings remain auditable, and
ordinary tool context stays outside direct user text. Recognized standalone
page snapshots use the attributed external-user projection documented in the
Official v0.2.21 section below. Unknown sibling content still
passes without an audit-derived block. HTTP/WS and OAuth/API-key paths retain
their original audit-before-selection, concurrency, billing and upstream-write
ordering. Ordinary malformed or unnamed outputs keep paired-call validation.

At third-party OpenAI API-key HTTP Responses destinations, the sender can
represent a named text output as an attributed external user message. This
conversion applies to the outbound attempt after audit, including HTTP writes
from a Responses WebSocket bridge. The shared extractor still receives the
original input. For example, a named `notifications` item remains tool
context for both engines and a current user message beside it remains
auditable. Content that cannot be represented as text produces a local
destination compatibility error at egress, independent of audit extraction.

Catalog diagnostics, response-model observations and image endpoint billing
markers introduce no alternate inference extractor. Mixed Messages, Chat,
Responses and WebSocket requests retain canonical text/image extraction for
both audit engines even when their responses contain generated images; an
image in the response cannot reclassify their ingress as a dedicated image
endpoint or authorize pre-audit provider writes. Scoped administrator Codex
import parses credentials without creating a gateway inference exemption.

Provider Files ingress uses the same boundary for authenticated
`POST /v1/files`, `POST /v1/files/upload`, `GET /v1/files`,
`GET /v1/files/:file_id` and `DELETE /v1/files/:file_id`. Each route has exactly
one unified handler registration. Basic multipart/ID validation precedes audit;
account selection, user/account concurrency, ACL/mapping reads and writes, and
provider traffic follow it. The canonical `provider_files` upload envelope
contains only an operation and sanitized binary byte count. File bytes are
unextractable content: both engines permit the request without inventing prompt
text, and their existing structured extraction diagnostics contain request ID,
endpoint, protocol, stage, stable reason and available byte counts. Filename,
purpose, credentials and binary data are never copied into prompt text or logs.
List/metadata/delete have a known empty prompt body. Local file references in
inference are resolved only after the original Chat/Responses/Messages audit;
rewriting and owner pinning do not replace or bypass that audit. Unknown valid
content still passes while recognized sibling user text remains auditable.
Reference detection uses decoded protocol fields, so JSON escaping cannot bypass
the Files scope or owner checks. A local namespace mentioned only in text, tool
arguments or unknown siblings does not request Files resolution or trigger an
unsupported-bridge rejection; its ordinary extracted text remains auditable.
Model allowlisting leaves the two exact Files upload routes' binary bodies
unread so the owning handler can enforce bounded private spooling after basic
validation. This exemption does not bypass authentication, audit, or inference
model admission. The upstream video PRs' `/files` Prompt Audit exclusion is
rejected; all five operations retain deny-before-side-effect coverage, and no
OpenAI video staging or bridge is introduced.

Gateway model discovery and usage metadata (`/v1/models`, model retrieval,
Codex manifests and local quota, Antigravity models, Gemini native list/get,
and `/v1/usage`, including route aliases) have known empty prompt bodies.
After authentication and basic platform/path/query validation, they enter the
canonical audit boundary and acquire the same global user request lease before
account selection, upstream discovery or local metadata reads. They retain the
lease until the response finishes and do not capture current billing prices.
Audit rejection or unconfirmed Redis admission stops before those effects;
missing concurrency wiring fails closed. These metadata calls do not treat
model IDs, query filters or cached manifests as inference prompt text.

Usage timing observers are separate from this ingress extraction contract.
Classifying upstream `compaction`/`compaction_summary` output for timing does not
add an ingress extraction rule, policy decision, or audit bypass. Encrypted
compact output is not treated as a text-token delta; see [usage timing](USAGE_TIMING.md).

The authenticated [available-channel catalog](AVAILABLE_CHANNELS.md) is a
configuration read. Restricting the page to authorized groups bound to active
channels only narrows this read projection; API-key and sale group quotes retain their
separate configured-model scope. These reads do not accept inference content,
select accounts, acquire inference concurrency, reserve balances or contact
providers. Catalog search and price details stay in the browser. This
view adds no inference endpoint, extraction input or alternative audit path;
actual model requests still enter both audit engines through the existing
HTTP/WS handlers before their side effects.

## Boundary And Ordering

User and `(user, group)` RPM admission follows the same security boundary as
execution concurrency and billing. Authentication and basic request validation
precede canonical audit; RPM override lookup and Redis counter reads/increments
follow a permitted audit decision. A rejected audit cannot consume RPM or start
account selection, balance reservation, provider traffic, or a background task.
This includes known-empty metadata/control requests and every Responses WS turn.
Same-request retries and a cross-group fallback retain their trusted RPM scope;
they do not create an alternative audit path. Independent agent requests and
later WS turns still enter audit before their own admission. Live/Realtime frame
audit does not turn each audio/control frame into another RPM request. See the
[gateway admission contract](GATEWAY_ADMISSION.md) for counting and existing
failure policies; an RPM error is not an audit-derived content violation.

Codex account-affinity recovery retains the original audited current turn.
Cross-owner tool-history validation runs after this audit boundary. Tool outputs
and opaque item references remain historical protocol data; both engines still
extract a recognized current user sibling and pass unknown valid structures.
Credential-owner projection and removal of an obsolete response reference do
not create an alternative extraction path. An opaque reference with an input
delta is insufficient evidence for cross-account replay; only history retained
from a complete turn may seed that replay. A new WS turn still enters both audit
engines before selection, billing, concurrency or provider writes. Unknown valid
structures and recognized sibling content retain the shared extraction policy.

The automatic hosted `image_generation` bridge is limited to eligible OpenAI
accounts after ingress audit and account selection. An account's image routing
opt-out suppresses the bridge. Images endpoints and explicit hosted tools in
Responses `tools` and Responses Lite `additional_tools` use the account image
eligibility check after the shared audit and before admission. A passive
`image_gen` tool declaration still permits ordinary text. Both engines audit
the original recognized content and retain the same handling of user-supplied
tools and extractable siblings in each mode.
Deleting a group removes only its ID from Content Moderation scope in the same
transaction; concurrent configuration writes lock live groups before settings.
This configuration maintenance does not change either engine's ingress ordering,
unknown-content pass-through or structured exception logging.

Cline and Command Code API-key accounts reuse the Responses, Chat Completions
and Messages ingress gates. Their protocol routing/catalog requests occur only
after the original ingress body has been audited. Developer-role preservation,
legacy function-call pairing, named tool choices, inline tool changes and
web-search history normalization do not select alternate extraction. Both
engines retain the canonical current-user selection rules; historical assistant,
developer instruction and tool context do not replace the current user content.
Unrecognized tool-change/search siblings pass through without an audit-derived
block, and extracted sibling user text remains auditable. WS group-price refresh
occurs after each turn's audit and keeps an immutable billing snapshot for that
turn, including deferred usage settlement.

Customer pricing capture also follows the successful audit decision. Each HTTP
inference request freezes its group policy, personal rate, price-card generation
and pricing time before billing eligibility, reservations or provider access;
retries and detached settlement retain that snapshot. A rejected audit does not
capture pricing or start billing. Responses WS retains the complete context
derived by first-turn audit, including an ungrouped key's default OpenAI target
and frozen global Fast rules when no retail group snapshot exists. Reservation,
selected-account reconciliation and forwarding must share those accepted rules
even when administrators change them after audit. The IP-policy cancellation
domain remains their parent. Responses WS reuses the admitted first-turn
snapshot and captures a fresh authenticated group and public model for every
later admitted turn. Deferred normal and cyber-policy usage retain their own
turn's snapshot rather than the connection's first-turn configuration. Pricing
validation failures are billing errors; they are not audit-derived violations.

Grok Voice HTTP routes enter the gate before billing and account access. TTS
normalizes spoken input to the existing Chat current-user envelope and uses the
actual billed `tts` identity. STT bytes and custom-voice metadata carry no
invented prompt. Grok Realtime audits connection admission before account
selection, then audits every syntactically valid client JSON frame through the
canonical Live extractor before upstream writes or audio-observed accounting.
The HTTP audit cache never skips frame admission. Unknown events, binary audio
and empty control frames pass through; recognized sibling user text remains
auditable. Rejecting a later frame prevents that frame from reaching upstream
without erasing already transmitted audio consumption. Existing Realtime billing
remains based on connection audio time; frame audit does not introduce a new
per-turn audio tariff.

Image and batch submission also enter audit when their prompt is empty or
unextractable, before task creation or execution. Grok video status/content
lookups enter the metadata gate before ownership lookup, concurrency or provider
traffic. Their deferred consumption restores the task's creation-time pricing
snapshot before claiming settlement. Gemini cache extension binds the model
learned from the authorized resource to the request's frozen generation before
price validation, mutation or upstream writes.
Composite asynchronous image submission accepts only an already resolved OpenAI
or Grok target. Unsupported or unresolved targets fail capability validation;
accepted tasks preserve the public-model audit identity and admitted pricing
generation in their detached worker after the submit request finishes.

Forwarding-account outbound identity presets are resolved after this boundary
and account selection. UA/SDK declarations are never audit inputs or an audit bypass.
Claude billing-header version rewriting uses the selected outbound identity.
Transport-specific `additional_tools`/`item_reference` ID compaction, GPT-6.2/6.3
system-to-developer rewriting, default-prefix insertion, refusal/content-filter
mapping and Anthropic server-tool filtering all operate on the outbound document
after both engines consume the original inbound content. HTTP upgrades keep
the original tool IDs on WebSocket. A pre-submit fallback compacts IDs only
on the outgoing HTTP request. Gemini and Antigravity billing-marker filtering
and Antigravity schema ordering also run only after both audits. The canonical inbound
content shared by both audit engines stays unchanged.
OAuth, API-key, Bedrock, Vertex and compatible adapters retain the same ordering.
Token-count forwarding captures its identity only after ingress audit and
account selection, before token acquisition or request construction. Signature
retries reuse that snapshot; they do not re-extract or change the audited input.
Anthropic Vertex service-account `count_tokens` returns `404 not_found_error`
after that audit and applicable Claude 5.5 validation, before token acquisition,
dispatch, usage charge or account penalty.
All Anthropic-shaped `POST /v1/messages/count_tokens` handlers, including the
OpenAI bridge and Grok's local estimator, enter the same Anthropic Messages
audit contract after authentication and basic validation. They retain the raw
inbound document before `[1m]` model normalization; client classification,
thinking context, billing, account selection, credential bootstrap, forwarding,
and local estimation follow the gate. Unknown valid blocks pass through while
recognized sibling text remains auditable for both engines and account types.
Responses WS allocates its outbound identity scope after the first-turn audit
and before credential refresh or the upstream handshake. The scope only retains
resolver results; it does not evaluate content, select an account or perform I/O.
Reusing a scope on retry or reconnection never skips subsequent-turn audit.
Prompt Audit inference/model probes and Content Moderation calls use their own
configured supplier credentials and a separate trusted outbound identity under
[Outbound Identity](OUTBOUND_IDENTITY.md). They resolve the native Codex
global/default identity without selecting or inheriting a forwarding account. Prompt
chunks and same-credential retries retain a supplier snapshot; failover resolves
the new owner. These headers do not change canonical extraction, scan payloads,
audit decisions or exception/pass-through semantics. Forwarding still waits for
the required ingress audit result.
Standalone search preserves `X-Codex-Turn-Metadata` for OAuth and API keys,
including opaque `mcp_request_meta` / `openai/search_context` metadata. This
protocol header is not a content-extraction input or an audit decision. The
canonical Alpha Search body (`commands`, `settings`, `input`) still enters both
engines before account selection and outbound header construction; retaining
metadata or changing the passthrough switch cannot skip that boundary.

Every accepted HTTP request, WebSocket turn, and Live Sideband client frame
must cross the same security-audit boundary after authentication and basic
request validation, but before:

1. account selection or API-key/OAuth credential normalization;
2. RPM lookup/increment, billing, quota reservation, or concurrency acquisition;
3. routing, retry, probe, fingerprint, or protocol transformations; and
4. any upstream request or frame write.

Responses WebSocket connection leases also follow this ordering: upgrade and
first-message syntax/model validation precede first-turn audit, and Redis ingress
capacity is acquired only after audit permits the turn. Rejected or malformed
first frames never reserve a lease. The first-message deadline bounds sockets
awaiting content. After acquisition, renewal and release cover the remaining
connection lifetime; subsequent frames still cross the canonical audit hook.

In-flight balance reservations follow the same boundary on HTTP and Responses
WebSocket paths. First-turn audit precedes session reservation; later turns
still enter both engines before billing eligibility, routing or upstream
writes. Handler and asynchronous billing-task reservation ownership changes
do not alter extraction. Standalone web/x search audits its normalized user
query before billing or reservation. Grok TTS audits its normalized spoken
text before those side effects. Claude Code fallback routing on Responses and
Chat Completions remains behind canonical audit. Unknown siblings and
unextractable content retain the existing pass-through contract.

Session affinity, account type, inbound role labels, envelope `type` values,
and protocol adapters cannot bypass the audit hook. Extraction remains
compatible with `v0.1.177+custom.003`: unsupported or unrecognized content may
produce no audit input and pass through, while every successfully extracted
sibling segment remains auditable.

Sonnet 5.5 stable computer/browser toolsets (`computer_toolset_20260801` and
`browser_toolset_20260801`) use this same Messages extraction contract. New
toolset state and unknown provider options pass through; recognized sibling
user text remains available to both engines. The stable-toolset semantic test
in `security_audit_content_contract_test.go` covers that mixed payload.

## Gemini image permissions and tool schemas

Gemini-family image permission checks run after canonical ingress audit and
channel mapping, before account selection, concurrency or billing. The account
model-mapping check remains behind that same audit boundary. Disabled image
permissions cannot skip either audit engine. Native `countTokens` is exempt
from the image feature gate and retains its normal audit path.

Tool-schema constants, annotations and unknown sibling structures are not
alternate audit inputs. Messages and Gemini payloads retain extractable current
user text before the outbound tool-schema conversion. Unknown siblings remain
pass-through under the existing extraction compatibility contract. The semantic
fixtures in `security_audit_content_contract_test.go` cover both engines;
`gemini_image_generation_gate_test.go` exercises actual HTTP handlers and proves
that a blocking audit wins before the feature gate or account selection. Existing
HTTP/WS and account-type regressions retain turn-by-turn audit coverage.

## Risk-Control User Allowlist

The admin cyber-risk center stores `cyber_policy_user_allowlist` in the settings
store, empty by default. It accepts positive platform user IDs separated by
commas or whitespace, rejects invalid IDs, and deduplicates entries. Membership
applies to all of that user's API keys. Refresh failures retain the last valid
membership snapshot and retry; a successful edit replaces it.

An allowlisted user still enters the canonical ingress audit before account
selection, billing, concurrency acquisition or upstream writes. Content
Moderation keyword, hash, pre-block and observation hits retain their evidence
with mode `risk_control_log_only`. Network-policy and upstream safety rejection
hits for allowlisted users retain `cyber_policy` / `claude_safeguard` /
`openai_safety` with mode `cyber_log_only`. Both log-only modes are excluded
from violation counts alongside the existing action exclusions. A log-only
event skips both synchronous and deferred automatic bans, API-key disabling,
session-block writes and notification email, including when the Plus immediate
cyber-ban option is enabled.

The v0.2.33 import unifies non-allowlisted upstream safety rejections:
`cyber_policy`, `claude_safeguard` and `openai_safety` (including structured
OpenAI/Claude model refusals) are recorded in `post_upstream` mode and count
toward the shared violation threshold unless `cyber_policy_exclude_from_ban_count`
is enabled. Image-generation safety rejections use the separate `image_safety`
action, always remain log-only evidence, never count toward automatic bans and
are excluded from violation-count queries alongside `hash_block`,
`session_block` and `shadow`. Direct `/v1/images/*` terminal safety refusals
record this evidence as well as Responses image paths. Settings or evidence-store
failures do not change the upstream response; their structured diagnostics contain
the gateway request ID, endpoint, inbound protocol (`openai_images` for direct
Images requests), `post_upstream` stage,
stable failure code/kind and available prompt/upstream-message byte counts, never
raw prompts, upstream messages, dependency errors or user identity fields.
Non-image `openai_safety` settings, persistence and notification exceptions
follow the same metadata-only logging contract and retain the inbound protocol.

The import also establishes trailing non-turn
boundaries in canonical ingress extraction: a trailing Anthropic
`system`/`developer` message without tool changes and a trailing Responses
content-free `configuration_update` or ordinary `system`/`developer` message
does not start a new turn, so the latest user turn remains the
current audited content. A `configuration_update` carrying recognized text or
media is extracted as current content instead. The pre-side-effect audit
boundary and the unknown/unextractable pass-through contract are unchanged.

This setting changes Content Moderation and cyber-risk penalties. Prompt Audit
retains its independently configured policy and shares the same extractor;
membership does not bypass its audit hook or change extraction semantics.
Unknown structures and extraction failures retain the pass-through and
structured exception-log contract below. See the allowlist service tests and
the HTTP/WS ingress side-effect ordering regressions for both engines.

## Canonical Result

The shared extractor returns a protocol-independent document containing text
segments and image inputs. Both carry `Role`, `Source`, `Current`, and
`ClientControlled`; the document also carries `ContentBearing` and `Incomplete`
classifications.

- `Current` identifies the new content in this request or turn. Consecutive
  trailing tool results are all current.
- `ClientControlled` is independent of the claimed role. A current
  `assistant` or `model` message remains client-controlled inbound content.
- Structured tool arguments and results are encoded as deterministic JSON.
- Recognized media blocks are explicit no-text content. Images remain in the
  canonical result with the same role, source, and current-turn attribution as
  their containing item. Prompt Audit does not scan URLs or encoded media as
  prompt text. Structured results are sanitized before text
  serialization so image/file URLs, data URLs, long base64 payloads, encrypted
  compaction data, screenshots, and image-generation results are not persisted;
  ordinary text beside those fields remains auditable.
- Any non-empty recognized content item that cannot be completely normalized
  may set `Incomplete` for metrics and structured logs. `Incomplete` does not
  discard successfully extracted sibling segments and does not itself block,
  return an unavailable decision, or change an empty selection into a policy
  violation.

## Protocol Matrix

| Protocol family | Canonical text sources | Current-content rule | Explicit no-text or control cases |
| --- | --- | --- | --- |
| OpenAI Chat Completions | `instructions`; `tools` and `functions`; `messages[].content`; `messages[].reasoning_content`; `tool_calls[].function.arguments`; `function_call.arguments`; tool/function-role results, including structured content | Last message is current; if the tail contains tool/function results, every consecutive trailing result is current; system/developer context is current audit context. Assistant reasoning is classified as reasoning, while user-role reasoning retains direct-user attribution. | Recognized image/video content blocks |
| Anthropic Messages | `system`; `tools`; message text and thinking text; client/server tool-use input; tool-result content, including structured content. `POST /v1/messages/count_tokens` uses the same original document for native forwarding, the OpenAI bridge, and Grok local estimation. | Last message is current; a trailing system/developer message that carries no tool changes does not start a new turn, so the latest remaining message is current; system and tool definitions remain current audit context | Recognized image blocks and encrypted `redacted_thinking` blocks; trailing tool-change-free system/developer messages stay non-turn; unknown valid blocks do not hide recognized sibling content |
| OpenAI Responses HTTP and WebSocket | Top-level, `response`-nested, or session-update `instructions`, `tools`, native `input`, legacy Chat-shaped `messages`, legacy string `prompt`, and reusable `prompt.variables`; message/reasoning/refusal text; visible `compaction`, `compaction_summary`, and `compaction_trigger` fields; function/custom/tool-search outputs; local/hosted shell, apply-patch, computer, MCP, code-interpreter, program/program-output, additional-tools, and accepted search call payloads. `POST /v1/responses/input_tokens` uses the same Responses document before any token-count account selection. Fast `service_tier` is a routing/billing field and does not bypass the audit hook. | A present non-null native `input` takes precedence over legacy `messages` and string `prompt`; otherwise `messages` precedes `prompt`. Use the last recognized input boundary; an unsupported trailing item does not hide an adjacent extractable sibling; a trailing content-free `configuration_update` or an ordinary trailing `system`/`developer` message does not start a new turn, while a `configuration_update` carrying recognized content/media is itself current; every consecutive trailing recognized output is current; `tool_search_output.tools` and other dynamic definitions are current context; a claimed system/developer role remains context and all other current roles remain client-controlled. | Encrypted compaction content, IDs, status, fingerprints, recognized media/opaque items, and control envelopes produce no text; content-free `configuration_update` items and trailing system/developer messages stay non-turn; unknown frames, item types, sibling fields, and valid-JSON unrecognized structures pass through without an audit-derived block |
| OpenAI Live | Initial session instructions, tools, input, legacy `input_audio_transcription.prompt`/`keywords`, current `audio.input.transcription.prompt`/`keywords`; `session.update`; `transcription_session.update`; `conversation.item.create`; Live-shaped `response.create` | Every initial HTTP session, content-free Sideband connection admission, and accepted Sideband client frame enters the audit hook before its downstream side effect or upstream write | Known control events and unknown frames, session/config fields, item types, or valid-JSON structures may produce no audit input and pass through without an audit-derived close |
| Managed Codex CLI tasks | String `input` and optional `instructions` through the existing canonical Responses extractor | Input is current direct-user content and instructions remain context; audit precedes every admission effect, private file write and CLI process start | Only the endpoint's documented single-turn text envelope is accepted by basic validation; CLI-internal turns and tools are not client ingress turns |
| Alpha Search | Deterministically serialized, media-sanitized `commands`, `settings`, and top-level `input`, including `commands.search_query[].q` and Responses-shaped input items | Every extracted value is current; Responses-shaped input retains its item attribution. Successfully extracted siblings remain auditable when another field is incomplete. | Empty collections and media-only values; URLs, base64 payloads, and opaque media fields are omitted from structured text |
| OpenAI Embeddings | String or string-array `input` | Every string input is current | Empty input and unsupported token-ID arrays produce no audit text and pass through |
| Gemini | `systemInstruction`/`system_instruction`; tools; `contents`/`content`; batched `requests`; `instances[].prompt`; part text; `functionCall` arguments; `functionResponse.response`. `POST/GET/PATCH/DELETE /v1beta/cachedContents` uses the same Gemini extraction on the inbound body (empty for list/get/delete) after auth and before account, billing, concurrency, or upstream writes, including Composite requests resolved to the Gemini supplier. Public model aliases do not alter content extraction or resource ownership. | Last content item is current; system and tools remain current audit context | `inlineData`/`fileData` media-only parts |
| TypeSafe System One | Question IDs; every question field name and value except the validated `type`, including `instructions` and `criteria` values; unknown question and top-level extension fields; the evaluated `state` | Every extracted leaf is current, client-controlled direct-user text; keys are visited in sorted order so the canonical document and Prompt Audit hash stay stable, and the `state` is the final canonical segment | `model`, `stream`, and validated `type` enum values produce no text; non-string scalars emit nothing and do not mark the document incomplete; a literal `<system-reminder>` or `<environment_context>` is ordinary audited evaluation text rather than CLI harness metadata |
| Images and media | Deterministic prompt-like keys such as prompt, description, query, lyrics, negative prompt, and input | Every extracted prompt is current; duplicate text is emitted once | HTTP(S) URLs, `data:image`/`data:video` values, and large base64-like media payloads |

Both engines consume the accepted client payload before provider selection and
outbound composition. Administrator-configured request-instruction plugins add
their text at the outbound boundary, including per-question System One
instructions and Responses WebSocket `response.create` turns. The audit
continues to evaluate the original client-supplied fields.
Grok image generation and editing treat model, quality and resolution as
routing or generation parameters. The request prompt still enters both engines
before the account is selected and before any Image 2.0 outbound model rewrite.

For unknown protocol labels, the fallback recognizes Chat-shaped `messages`,
Responses-shaped `input` or `instructions`, Gemini-shaped content, Alpha
Search commands, and finally the media prompt allowlist. Unrecognized values
pass through; a newly accepted content field needs an explicit adapter before
it becomes auditable by both engines.

An envelope `type` value or empty top-level field never overrides content
present elsewhere in the payload. In particular, a non-`response.create` type
carrying `input`, `instructions`, or nested `response.input` is still
content-bearing, and top-level plus nested Responses fields are both inspected.
An unsupported envelope type is still counted and safely logged as an
extraction failure even when those sibling fields are extracted successfully.
Likewise, a media type label does not suppress recognized text in the same
content block. Unknown sibling keys are ignored, and unsupported item types,
unknown Responses/Live frames, valid-JSON unrecognized structures, and other
incomplete or unextractable content pass through. Successfully extracted
sibling content remains available to both engines. Responses passthrough and
Live Sideband still invoke the audit hook before every upstream frame write;
an extraction failure alone does not prevent that write.

A non-empty Responses or Live root, nested `response`, or session object
containing no recognized request, control, content, or metadata field is an observable
extraction failure rather than an ordinary empty request. Both engines count
and safely log that failure before allowing it. Unknown sibling keys remain
ignored when the containing object has at least one recognized field.

Call-less Codex automation, delegation and page snapshot items are a documented
Responses exception to ordinary tool-output attribution. When the shared strict
wire validator confirms the supported namespace/name, envelope, missing call
anchor, unique JSON-member, and empty `previous_response_id` requirements, the
canonical extractor classifies the output as a current client-controlled user
message because the post-audit protocol adapter sends that exact text upstream
as `role=user`. Ordinary function/tool outputs, unsafe or ambiguous bootstrap
shapes, and outputs with a real call/reference anchor remain tool output and are
excluded by both engines. The handler still audits the immutable inbound bytes
before applying the actual request transform. Page snapshots use namespace
`agent`, `codex_apps_open_page` or a validated
`codex_apps_selected_page_part_N_of_M`, absent/empty string call_id, unique JSON
members and a valid page snapshot/header. Page history can retain
`previous_response_id`; its validator does not apply automation's bootstrap-only
restriction. Root and nested Responses inputs share this attribution. Real call
anchors remain tool context. Unknown sibling input still passes, and recognized
siblings remain auditable. `upstream021_audit_contract_test.go` covers both engines,
HTTP/WS, OAuth/API key, no-content pass-through and forbidden selection/slot/send
side effects. HTTP invalid UTF-8 is basic validation before audit; extraction
failures retain the existing structured, content-free error logs.

The v0.2.22 import extends that shared external-user projection to nonempty
`agent.browser_info`, `agent.goal_objective` and `agent.untrusted_context`
function-call outputs with absent or blank string `call_id`. Their text is
wrapped as `<external_NAME>output</external_NAME>` and retains history references.
Real call anchors, null/non-string IDs, duplicate JSON members and blank output
keep their tool-output attribution. Both engines use the same normalizer as the
post-audit HTTP/WS adapter. `upstream022_audit_contract_test.go` covers the literal
projection, anchored-output exclusion, OAuth/API-key HTTP/WS blocking before
side effects and unknown-item pass-through for all three names.

The same shared projection recognizes `agent.ide_context`,
`agent.untrusted_content` and `agent.proposed_plan`. It keeps IDE text,
an unnamed context source's string (including an empty string), and
whitespace-bearing nonempty plan chunks. Null or non-string output and
anchored tool output retain their existing attribution. Both engines audit
the projected user text before any HTTP or Responses WS forwarding.

A Kimi Chat system message with named function declarations in `tools` and
an absent `content` is tool-definition context. A present null or empty
`tools` list also leaves the preceding current user message or tool result
current: the bridge removes these no-op declarations. An absent `tools`,
explicit `content: null`, content-bearing system message, or malformed tool
list does not match this rule; explicit null content remains present content
and is rejected by the bridge. Definitions may be promoted only after ingress
audit. `chat_tool_declaration_test.go` covers canonical classification, and
`upstream024_audit_contract_test.go` exercises both real audit engines for
named/null/empty lists with unknown siblings, across OAuth/API Key candidates
configured for native Chat, Responses or Messages. Blocking precedes billing,
credential selection, concurrency and sending. The actual Responses/Messages
wire cases and explicit-null content rejection are covered by
`openai_gateway_kimi_dynamic_tools_test.go`.

Gateway duplicate-member checks are basic validation. The HTTP gateway
rejects repeated JSON members and scalar multipart fields before Composite
rewrite. Responses WS validates frames before resolving their turn policies.
JSON Schema and tool-argument key spaces keep distinct case-sensitive keys.
Arbitrary metadata keys retain the same map semantics; only reserved
`metadata.user_id` aliases are case-folded to keep typed binding and session
extraction unambiguous. Exact duplicate keys remain invalid.
The model allowlist retains its existing response when it rejects an HTTP
request or the initial Responses WS frame first. Unknown unique input and
unknown sibling fields retain the canonical extraction behavior. Streaming
provider file uploads keep their own bounded multipart validation. Grok
async image edits validate multipart upload limits before auditing the
accepted request and before task creation.

Prompt-audit enqueue wakes local workers only after durable enqueue succeeds.
Workers retain database claims, lease expiry, retry polling and cross-replica
idempotency; wakeups never run selection or forwarding before the ingress gate.

Anthropic and Bedrock `fallbacks` are outbound routing/control fields rather
than prompt text. Sanitizing them for upstream beta compatibility happens only
after ingress audit; recognized message, system, and tool-definition siblings
retain the canonical attribution in the protocol matrix above.

Anthropic URL images remain image segments of the original Messages request
before conversion to Responses or Chat Completions. Moderation may scan
current user-role images. Prompt Audit scans the same eligible text, and both
engines exclude tool-result images from user attribution. Responses
`function_call.arguments` accepts JSON objects along with string arguments in
the Chat bridge. Canonical extraction keeps them as assistant tool context
across HTTP and WS. The v0.2.26 regressions check both engines, OAuth/API Key
candidates, recognized siblings and unknown-only pass-through before side
effects. See the [seven-provider matrix](SEVEN_PROVIDER_TEST_MATRIX.md#v026-import-requirements).

## Engine Selection

Both engines consume the same canonical document:

| Engine/mode | Segment selection |
| --- | --- |
| Content Moderation | Scans only current direct-user text and images. Chat and Anthropic require an explicit `user` role; Responses, Live, and Gemini also accept their protocol-defined roleless user forms. Direct Alpha Search queries, embedding strings, and media prompts remain eligible. Instructions, system/developer context, reusable prompt variables, assistant/model messages, reasoning, tool definitions/calls/results, approval responses, and tool-produced images are excluded so platform or external content is not attributed to the user. |
| Prompt Audit blocking and async | Scans the same current direct-user text as Content Moderation. It does not scan images. Chat and Anthropic require an explicit `user` role; Responses, Live, and Gemini also accept their protocol-defined roleless user forms. Direct Alpha Search queries, embedding strings, and media prompts remain eligible. Instructions, system/developer context, reusable prompt variables, assistant/model messages, reasoning, tool definitions/calls/results, and approval responses are excluded. A turn with no current user text is an empty selection. Client harness XML blocks inside user text (`environment_context`, `permission_profile`, `system-reminder`, `filesystem`) are stripped; surrounding user sentences remain. Native System One is the exception: its literal `<system-reminder>`/`<environment_context>` text is ordinary audited content that is never stripped, and its evaluated state is promoted to the priority segment. |

Sharing a canonical document does not mean that the engines evaluate identical
payloads. Content Moderation preserves the `v0.1.177+custom.003` attribution
rule: only a direct user submission may produce a user content-policy
violation, and it may also scan current-user images. Prompt Audit Guard scans
that same current-user text through Qwen3Guard and never treats URLs or encoded
media as prompt text. Ordinary user `hi` still blocks when that text itself is
a jailbreak. Client wrapper XML such as `<environment_context>` inside a user
message is stripped so sentences like `你能做什么？` are scanned without the
harness block. A turn containing only instructions, a tool result, or tool
schema is an empty Prompt Audit selection. Incomplete canonical extraction is
observable but does not override either engine's selection policy: extracted
content is still evaluated, while an empty selection passes through.

The optional Codex environment-timezone alignment rewrites the model-visible
`<timezone>` / `<current_date>` pair inside the stripped `<environment_context>`
wrapper block at the outbound build stage — after ingress security audit has
already consumed the original body, and never on the audit path itself. The
rewrite is cosmetic (IANA timezone name and that timezone's current date),
never injects new user text, keeps failures silent by preserving the original
self-consistent block, and therefore does not create an audit-vs-upstream
content divergence for either engine.

Content Moderation list rows keep a 240-rune redacted `input_excerpt`. The
admin detail view stores `input_content` as the same current-user scan window
sent to the external Moderation API: at most 12,000 runes after secret
redaction and NUL stripping. `input_content_truncated` is true only when the
text passed to log persistence still exceeded that window. The live Check
path normalizes to 12,000 runes before persist, so a longer original prompt
is stored as the clipped scan window with `input_content_truncated=false`.
Image URLs and raw request bodies are not persisted as detail text.

Inbound `<system-reminder>` markup is not a trust boundary. Content Moderation
treats it as ordinary direct-user text. Prompt Audit may still strip known
client-harness wrapper blocks under its documented selection policy; that
engine-specific cleanup does not suppress the same text from Content
Moderation.

## Content Moderation Text Authority

`text_api_mode` controls only the external Moderation API's authority over
text. Missing, empty, legacy, and invalid values normalize to `blocking`.
Local keyword checks, pre-hash checks, canonical extraction, and image
moderation remain independent.

| Text API mode | External text behavior | Image behavior |
| --- | --- | --- |
| `blocking` | Follows the global Content Moderation mode and preserves the existing synchronous blocking behavior in `pre_block` | Follows the global mode |
| `observe` | Runs as shadow comparison only; a finding is logged as `shadow` and cannot block, seed a risk hash, notify, increment violations, or ban/disable an identity | Follows the global mode independently |
| `off` | Does not call the external API for text | Follows the global mode independently |
| `auto` | Resolves to `observe` only when active, non-degraded, synchronous Prompt Guard includes the exact request group; otherwise resolves to `blocking` | Follows the global mode independently |

The request-scoped Prompt Guard authority signal is derived inside the audit
coordinator. Async-only, disabled, degraded, untrusted, and out-of-scope Guard
configurations never grant text authority. Actions are distinct:
`hash_block`, `keyword_block`, `block`, `session_block`, `shadow`, and
`cyber_policy`.

## Content Moderation Session Block

When `session_block_enabled` is true, an API-backed Content Moderation
`pre_block` decision with `action=block` (text or image threshold hit) records
the explicit client session ID for `session_block_ttl_seconds` (default 30
days). Later HTTP and WebSocket turns that present the same tenant-isolated
session ID are rejected as `session_block` before another Moderation API call,
account selection, billing, or upstream write.

The block is independent of cyber-policy user bans and of the OpenAI cyber
session table. Keyword hits, hash blocks, shadow findings, Prompt Guard
blocks, extraction failures, and missing session IDs never seed it.
Administrators are blocked for the current request only and are not written
into the session blacklist. Raw audio frames remain unextractable and are
not a session-block trigger. Redis is a TTL cache in front of the durable
table. A cache miss or Redis error falls back to PostgreSQL and, on a live
row, rehydrates the remaining TTL with `SETNX` so later hits do not extend
expiry. A Redis hit is confirmed against PostgreSQL; an expired or deleted
row clears the cache and does not block. If Redis still has the key and
PostgreSQL is unavailable, the cached hit remains authoritative. A cache
miss plus a PostgreSQL error fails open. Administrators may list, delete a
specific tenant-isolated block key, or clear the durable session-block index
from Risk Control. Deletes and clears write PostgreSQL first, then Redis, so
a later lookup cannot resurrect a removed block. An active session block
still rejects later turns even when the current request is outside the
configured group or model filter.

## Content Moderation Endpoint Failover

External Moderation API calls use enabled endpoints in administrator-defined
priority order and rotate usable keys inside each endpoint. Retryable transport,
timeout, 5xx, invalid-response, or exhausted-key failures may place that
endpoint into cooldown and continue the same audit evaluation with the next
endpoint. Authentication and rate-limit responses first affect only the
corresponding key.

Cooldown recovery is passive: expiry never creates probe traffic. The next real
moderation request performs the single half-open attempt; concurrent requests
skip that endpoint until the attempt finishes. Manual connection tests are
administrator actions and do not run on a schedule. Context cancellation and
canonical extraction failures never penalize endpoint health. If every endpoint
is unavailable, the existing dependency-failure behavior remains authoritative;
an unavailable dependency is not converted into a policy violation.

Successful API-backed audit records snapshot the stable moderation endpoint ID
and its display name so operators can distinguish the platform that actually
produced the decision after failover. Local keyword/hash decisions, dependency
failures without a moderation decision, and historical rows keep both values
empty. Endpoint URLs, API keys, raw content, and unsanitized upstream errors are
not added to audit records.

## Prompt Audit Operations

Prompt Audit events retain at most 65,536 runes of the selected current-user
text; `full_prompt_truncated` states whether the retained value reached that
bound. The redacted preview is taken from the head of that selected text. The
scanner input limit remains at most 100,000 runes per chunk. Operational
metadata includes trusted normalized client IP, prompt length, selected
message count, execution mode, queue delay, effective input limit, matched
chunk index, and separate last-success and last-error timestamps. Client IP
filtering is exact-match. These diagnostics do not create a complete-context
download API or expand the canonical selection contract.

## Failure Semantics

All enabled engine paths expose `extraction_attempted`,
`extraction_succeeded`, `extraction_empty`, and `extraction_failed` counters.
Every extraction, evaluation, or audit-dependency exception emits a structured
log containing request ID, endpoint, protocol, stage, a stable error
code/reason, available byte counts, and bounded incomplete reasons. Logs must
not contain raw content, credentials, or unsanitized user fields. Extraction
failure is an observability outcome, never a policy violation or an unavailable
decision.

Content Moderation applies the same log contract to asynchronous persistence,
hash-cache, account-side-effect, notification, worker, cleanup, runtime, and
post-upstream cyber-policy failures. These logs use stable error categories;
they do not include raw dependency errors, panic values, or recipient email
addresses. Prompt Audit applies it to enqueue, payload-store, job-claim,
lease-refresh, completion/retry/failure persistence, worker, reclaim, startup,
shutdown, and runtime health failures.

| Engine/mode | Content-bearing extraction failure |
| --- | --- |
| Content Moderation observe | Record failure; evaluate any selected extracted content; otherwise allow |
| Content Moderation pre-block | Record failure; evaluate any selected extracted content; otherwise allow without HTTP 503 |
| Prompt Audit async | Record failure; enqueue successfully extracted content or skip an empty snapshot; never affect request forwarding |
| Prompt Audit blocking | Record failure; evaluate successfully extracted content or allow an empty snapshot without HTTP 503 |

A confirmed policy match continues to use `content_policy_violation` or the
Prompt Audit block decision. Extraction failure alone must not become a policy
block, an unavailable decision, HTTP 503, or WebSocket close. Independent audit
dependency failures retain their documented availability behavior.

Deterministic structured serialization is part of extraction. Sanitization or
JSON serialization failure may set `Incomplete` and omit that value, but does
not discard successfully extracted siblings or block the request by itself.

Live Sideband first audits its authenticated, content-free connection admission
at `live_sideband_connection`, before RPM, call-mapping lookup, controller claim,
WebSocket upgrade, or provider connection. Each reconnect has its own user and
user-group RPM admission; it reuses the existing Live session's concurrency
lease. Rejecting this gate cannot take over or dial the session. The empty
connection audit does not replace content extraction for later client frames.

Live Sideband and Responses passthrough are control connections: every client
text or binary frame enters the audit hook before `upstream.WriteFrame`.
Unsupported, binary, or otherwise unextractable content passes through unless
independent transport/basic validation rejects it. WebRTC media does not
traverse the Sideband control connection and is outside this text-extraction
boundary.

## Change Evidence

Any endpoint, accepted payload field, tool form, role rule, control event, or
protocol transform that can affect inbound content must update this matrix in
the same change and provide all of the following evidence:

- production-shaped shared-extractor tests;
- the dual-engine contract in
  `backend/internal/handler/security_audit_content_contract_test.go`;
- Content Moderation and Prompt Audit payload/selection tests;
- HTTP and WebSocket ordering tests proving extraction failures pass through,
  while confirmed policy blocks still produce zero account, billing,
  concurrency, or upstream side effects; and
- Live lifecycle tests when Sideband classification or forwarding changes.
- `handler/openai_live_sideband_admission_test.go` verifies connection audit and
  RPM rejection before mapping/controller/provider access, single-count
  connection admission without an extra execution lease, and independent
  content-frame audit without another RPM count. Its allowed-connection fixture
  declines controller ownership after upgrade; real provider transport and
  lifecycle evidence remains in the service Live suites.

Route-call presence or static source-order assertions alone do not prove
content coverage.

## Model admission, route aliases and follow-up turns

Group `model_allowlist` admission uses the client model before account/channel
mapping and does not replace content audit. Root route aliases and Plus batch
and asynchronous image endpoints retain the same audit ordering as `/v1`.
WebSocket follow-up `response.create` calls invoke `BeforeRequest` for canonical
audit before `BeforeTurn` acquires resources; each turn invokes that acquisition
hook once. Unknown valid frames still reach the audit hook and pass extraction
without an audit-derived rejection. A real policy rejection prevents upstream
writes, including for successfully extracted content alongside unknown fields.

The [official CN provider catalog](CN_PROVIDER_MODELS.md) supplies management
allowlist candidates and the existing DeepSeek/MiniMax native Codex model
fallback lists. Updating those IDs does not add an ingress path or change the
allowlist matching rules, extraction, mapping, or side-effect boundaries above.
The DeepSeek empty-mapping admission list also accepts `deepseek-v4.1-flash`;
Flash request names are forwarded unchanged without an automatic alias mapping.
The versioned IDs `deepseek-v4-flash-0731` and `deepseek-v4-pro-0813` also use
the shared catalog for candidates and empty-mapping admission. These names use
the same extraction and audit ordering as existing names.

Named function/custom-tool inputs, allowed-tools metadata and terminal `done`
argument reconstruction do not introduce a separate extractor. If reconstructed
output returns as a later request, it follows the same shared extraction matrix
for both engines. Metadata that is not extractable content remains pass-through;
known sibling inputs remain auditable. Extraction/evaluation/dependency exceptions
retain the structured diagnostics and non-blocking behavior specified above.


DeepSeek, Kimi and MiniMax native OAuth accounts use the existing Messages,
Chat Completions and Responses ingress routes and canonical extraction. Their
new management login endpoints carry authorization data, not inference content.
Account selection, request-path credential refresh, protocol adaptation and
provider writes remain after ingress audit. Unknown valid structures retain
pass-through behavior for both API Key and native OAuth account types; known
sibling content remains auditable. Domestic OAuth credentials introduce no new
WebSocket ingress or direct WebSocket upstream capability. The account-type
pass-through regression matrix includes all three native providers, alongside
the existing HTTP/WS stage-order and canonical real-payload suites.

The official DeepSeek harness at `22ddee3792402c3e70ec5f86a63c3e3e895a2f60`
serializes file images as `{"type":"image","source":{"type":"file","file_id":"..."}}`
and tool activation/removal as `tool_addition` / `tool_removal` blocks with a
`tool_reference` in system-role Messages. Its declared tools may carry
`defer_loading: true`. Native Messages forwarding preserves those fields and
the official `files-api-2025-04-14` and
`mid-conversation-tool-changes-2026-07-01` beta tokens. File IDs, tool references
and system tool updates are opaque to direct-user audit. A final system update
does not make an earlier user message current; a later current user text block
remains auditable by both engines, including alongside a file image.

MiniMax Code at `da22f11c55d4748155d7162c1030414228a00565` accepts inline
image/video sources and replaces uploaded media sources with
`{"type":"url","url":"mm_file://..."}` while retaining the original image or
video block. Its legacy image block with a `video/*` MIME type uses the same
pass-through contract. Provider file references and video bytes are not prompt
text or fetchable audit images. Inline `image/*` data retains the existing
Content Moderation image extraction; recognized sibling user text enters both
engines. Opaque-only payloads remain allowed in blocking mode and cannot become
audit dependency errors or WebSocket closes.

`domestic_provider_audit_contract_test.go` fixes these independently derived
semantic expectations for both engines and exercises the shared HTTP/WS audit
stages. `domestic_provider_audit_order_test.go` exercises the actual Messages
handler and proves that a policy block precedes account selection and user
concurrency. `domestic_provider_native_payload_test.go` verifies the original
Messages payload and beta tokens at upstream dispatch for API Key/native OAuth
and streaming/buffered responses, alongside provider-owned authentication and
trusted identity. These tests cover existing Messages forwarding only; they do
not add or claim Files upload, download, listing or deletion routes.

Linked GLM OAuth accounts acquire a short-lived project access token (PAT) using
the credential-owning login and public project Key ID. The public Key ID is
metadata, never an authentication fallback. PAT acquisition for an accepted
inference request occurs after canonical extraction, policy evaluation and
account selection, preserving the existing CN adapter's audit-before-selection
boundary. Credential operations reuse the selected owner's trusted identity;
old off-peak ticket refresh and settlement retain their original owner after a
relink. These changes introduce no ingress endpoint, payload shape, audit
exemption or raw-content logging.

## StepFun transport

StepFun API Key and native Step Plan OAuth use the existing audited Chat
Completions, Responses and Messages HTTP handlers. Responses/Messages convert
to Chat Completions only after canonical audit. Tool arguments/results,
reasoning content, images and unknown siblings retain the existing shared
extraction contract for both engines. Platform selection and OAuth's Bearer
credential do not introduce a pre-audit upstream operation. Native upstream
Responses WebSocket is not advertised for StepFun. The domestic account-type
pass-through matrix includes StepFun alongside the existing providers.

The opt-in API-key Step Plan usage lookup sends a separate account-level GET
with no request content. The automatic trigger is on close of the actual
upstream model response in the audited forwarding chain. Administrator
lookups use the existing authenticated quota endpoint.

StepFun's administrator-only OAuth model preview (`cn/oauth/stepfun/models`)
accepts an owned ready session handle and reads a model catalog without creating
an account. It carries no inference content and preserves the existing
administrator authentication boundary. Completion stores model restrictions;
neither operation changes the gateway extraction or audit ordering contract.

StepFun response usage accepts the official flat `usage.cached_tokens` field
and retains it through both response bridges. Client model catalogs also expose
synced StepFun IDs, positive output limits and capabilities. The Step 5 transport
alignment changes only the final Chat Completions output-budget field to
`max_tokens`; it adds no ingress endpoint, inference input field, audit exemption
or side effect. Both account types still use the same canonical extraction and
pre-selection audit boundary above.

### Error-record attribution

Trusted local 403 denials from either engine are request refusals with the
`security_audit` usage category and no selected-account/upstream attribution.
The exact local decision, not a matching inbound/provider string, authorizes
this classification. Dependency failures keep their existing classification;
extraction failures continue to pass through under the table above. HTTP wire
bodies, WebSocket errors/closes, SLA/business-limit flags and audit ordering are
unchanged. WebSocket attribution is per turn. See
[error request diagnostics](ERROR_REQUEST_DIAGNOSTICS.md) for filtering and the
one-time historical correction.

### Grok official outbound adaptation

Grok cache keys and tenant-isolated request associations are applied only after
both audit engines consume the canonical ingress extraction. Cache routing grants
no tools: the removed Free account/client controls cannot inject hosted searches.
Explicit hosted/function name collisions follow the official Grok mapper after
audit; neither engine attributes tool definitions to the direct user. Host's
outbound project-token exception affects destination policy only and never skips
ingress audit, account ownership, billing or concurrency ordering. Existing
Responses/Chat/Messages/WS/media pass-through and side-effect-order regressions
remain mandatory; unknown and unextractable content keeps the established
pass-through contract.


V1 optional `stream_probe` changes only outbound probe transport and response
parsing. The generated challenge / replace snapshot and existing probe execution
boundary are unchanged; it introduces no public HTTP/WS ingress or audit bypass.
Client request extraction and side-effect ordering remain identical for streaming
and non-streaming traffic. Unknown incoming content still passes through under
the canonical extraction contract.


### Codex outbound transport preference

`openai_codex_ws_enabled` and `openai_codex_http_ws_enabled` select outbound
transport only. HTTP ingress completes the existing authentication/basic
validation/security audit before account selection and the HTTP-to-WS helper.
WS ingress retains its first-frame audit and per-frame/per-turn `BeforeRequest`
audit before billing, concurrency and upstream writes. Disabling WS cannot
create an unaudited bridge. A fresh HTTP bridge with an opaque continuation
returns a reconnect/full-history error without generation; incomplete content
extraction still passes through under the canonical extraction contract.
Live sideband also checks the outbound permission after each client-frame audit
and before upstream writes. Transport selection does not add extraction rules
or change moderation policy.

The Codex `1b6e0d8145` compatibility repair keeps that boundary: Responses Lite
transport metadata, `stream_options.reasoning_summary_delivery`, Guardian role
headers and non-root cache/session hints are protocol context, not user text or
authorization. Both engines still extract successfully recognized user content
from the original HTTP request or WS turn before these outbound adaptations.
Unknown metadata/options/items remain pass-through; recognized sibling content
remains auditable. OAuth Zstd encoding happens at the final HTTP/plugin send
boundary, after ingress decoding and audit, with no new endpoint or ingress path.
Plugin request instructions are an outbound-only adaptation applied after ingress
audit and before final compression/signing; they add no inbound content. Transport
plugins receive the same already-audited request and can change only the sender;
their bytes are not re-ingested by the host audit. Models residency adds an
outbound declaration only. Real-payload regressions
cover plain/Lite HTTP and WS shapes, canonical content in both engines, and the
existing blocked/allowed stage-order gates for both credential types.

## Codex outbound identity maintenance

The official-source parity update at Codex `770ed6dcea40` changes outbound
thread/request/parent identity projections and retires the administrative version
sync endpoint. It adds no inference ingress or audited content field. Flat and
embedded parent-thread metadata remain protocol context, never user prompt text.
`TestCodexProtocolOptionsPreserveCanonicalAuditContent` exercises real HTTP and
WS response.create envelopes with this metadata for both engines, preserving
recognized sibling text and unknown-item pass-through. Existing HTTP/WS
account-type and side-effect-order suites remain required.

Codex Responses/compact/WS outbound capability negotiation also ensures
`x-codex-beta-features` includes `remote_compaction_v2` for native OAuth,
setup-token and API-key credentials, as official Codex `770ed6dcea40` does.
This header is protocol context, not audited user text or authorization. The
capability is completed in outbound request builders after the existing ingress
audit boundary. Both engines continue to audit the original canonical HTTP/WS
payload; unknown content and successfully extracted siblings keep their existing
pass-through and evaluation behavior. Capability negotiation adds no endpoint,
body field, account-selection exception or side effect before audit.
Real-payload regressions retain the documented current-item distinction: a
trailing bare `compaction_trigger` contributes no user text and does not make
preceding history current; a trigger before a new user tail cannot hide that
current user content from either engine.


The official-agent baseline update keeps all seven providers' OAuth/API Key
requests behind the existing HTTP/WS audit boundaries. Step-Code's outbound
`developer`→`system` Chat adaptation occurs only after ingress audit and account
selection, preserves instruction content/unknown siblings, and leaves the
original retry body unchanged. DeepSeek attribution/catalog filtering, Kimi
reasoning metadata, Step cloud-login polling and ZCode PAT issuance do not change
canonical content extraction. Both engines still audit recognized sibling user
text and pass through unknown structures. See `official_agent_update_test.go`,
`openai_chat_roles_test.go`, `security_audit_content_contract_test.go` and the
existing account-type/order/WS audit suites.
Linked ZCode personal/team model discovery remains an authenticated
administrative catalog operation with no user prompt payload. PAT rejection,
team-scope rendering and redirect prohibition run at the final outbound boundary;
they add no inference ingress, canonical content field, account-type audit
exception or side effect before the existing audit decision.

## Non-blocking console request observation

`LiveRequestContext` attaches local metadata without publishing before audit.
`runSecurityAudit` publishes observation only after the coordinator returns; an
audit denial is terminal and is never published as processing. The observer does
not modify extraction, decisions or downstream ordering. Redis failures cannot
become audit violations or forwarding errors. Responses WS retry observations
use a separate turn offset without modifying the security-audit turn/dedupe keys.
The existing semantic first-output timing signal may advance an already-audited
observation to transmitting; it cannot create an observation before audit or
revive a terminal turn. Billing task context carries only the observation's
owner-scoped binding; final billing keys link persisted usage in a bounded read.
Neither binding nor enrichment changes settlement, routing, outbound identity,
payload extraction, protocol parsing or audit decisions. Multiple money events
remain unassociated rather than assigning a session bill to individual turns.
Regressions: `handler/live_requests_test.go` covers audit-before-observation,
rejection, interleaved turns and failover identity; the existing audit ordering
and pass-through tests remain applicable. See [UI_INTERACTION](UI_INTERACTION.md).

## Official agent typed IDs and outbound ownership

The 2026-10-22 alignment maps Codex v7 thread/turn/parent/window relationships,
adds ZCode request attribution and persists device/conversation IDs. These are
outbound protocol context, not canonical prompt fields. Preparation and its
mapping-table writes run after the existing HTTP/WS ingress audit gate, as do
account selection, refresh and forwarding. Both engines still consume the
original canonical request, including recognized text next to unknown valid
items. Identity storage failures are infrastructure errors after audit; they
must not be reported as audit violations or extraction failures.

`TestOfficialAgentRequestStatePreservesCanonicalAuditContent` covers real
Responses HTTP/WS metadata and ZCode Messages metadata for both engines. It
asserts that IDs/user metadata cannot hide successfully extracted sibling text.
The existing HTTP/WS/account-type allow, block, pass-through and side-effect-order
suites remain required. See [OFFICIAL_AGENT_REQUEST_STATE.md](OFFICIAL_AGENT_REQUEST_STATE.md).

Responses WebSocket `ctx_pool` and HTTP bridge follow-up frames run their
canonical audit hook immediately after basic validation, before typed metadata,
fingerprint or handshake preparation can access persistent ID mappings. The
hook receives the original frame and runs once per client turn, independent of
upstream retries. `TestCodexWSFollowupAuditPrecedesPersistentIdentityMapping`
captures real second-turn rejection in both modes and asserts zero ID-store
access, turn-resource acquisition and upstream writes after the accepted first
turn. Legacy IDs and unknown valid siblings cannot move preparation ahead of
the audit boundary; the canonical extraction/pass-through rules are unchanged.


The 2026-10-24 official-agent alignment changes only outbound credential
snapshots, catalog authentication/filtering, provider error classification and
ticket resource lifetimes. Canonical ingress extraction and audit ordering are
unchanged: every accepted HTTP/WS turn is audited before account selection or
provider side effects. A terminal upstream `model_not_found` is a provider
response, never an audit violation. Settings/catalog/ticket control probes do
not manufacture inference content or audit decisions.

Composite native Grok admission uses the same canonical Voice, Realtime and
standalone-search extraction as plain Grok groups at root and `/v1` endpoints.
The fixed supplier is bound before audit; Composite membership is retained.
A denied audit creates no pricing snapshot, reservation or upstream request.
Standalone search names its actual billable public meter (`grok-web-search` or
`grok-x-search`) rather than the internal text-model account selector.

Responses WebSocket captures pricing for each accepted turn. Grok Voice Realtime
retains its existing whole-connection minute meter and freezes pricing once at
session admission; every client frame is still audited independently before
relay. A later frame does not replace the admitted session's billing quote.

Native Grok media and Ark/Seedance task endpoints bind their protocol-defined
supplier before content audit and pricing capture. Composite task creation with
an invalid effective supplier rate completes content audit, then rejects with
`BILLING_RATE_UNAVAILABLE` before user/account slots or any upstream task write.
Ark native model arguments bypass text Composite alias rewrites.

Task status/content and Seedance deletion audit each ingress before resolving
resource ownership or importing stored billing evidence. A new-admission price
lookup is not part of these existing-task operations; valid captured prices
survive later policy errors or personal-rate repository outages. Missing/corrupt
price evidence permits an authorized lookup but cannot consume a settlement
claim or create a charge. Wrong key/user/group remains 404 before price import.


User-wide capacity admission follows successful canonical ingress audit for
independent search, voice/realtime, token counters, provider file operations,
explicit cache controls, model/quota metadata and async/batch task controls.
Content-free metadata/control requests run the same audit boundary with no
fabricated prompt and do not capture current billing prices for previously
accepted tasks. They acquire a short user request lease before repository reads,
account selection or storage/provider effects. Submit payloads retain their
existing canonical prompt extraction; detached workers acquire a new execution
lease and preserve the audited pricing evidence. Audit denial never acquires
capacity. Redis admission failure is an infrastructure response after audit,
without account selection or an audit-derived violation.

Regressions include `user_request_admission_test.go`,
`gateway_metadata_admission_test.go` and the existing media/cache/file ordering
suites. Unknown valid fields retain the established pass-through behavior.


### OpenAI API Key CLI bridge audit coverage

The transparent CLI hop also accepts credential-owning OpenAI API Key accounts,
including compatible custom base URLs, without changing canonical extraction or
audit ordering. Both real audit engines run before account selection, billing,
slots and CLI/provider writes; unknown structures retain the documented
pass-through policy. Native WS requires 1012 reconnect before a newly bridged
turn; submitted turns are never replayed. Regression coverage is in
`openai_codex_cli_bridge_audit_test.go`, `codex_cli_apikey_bridge_test.go` and
`codex_cli_bridge_ws_switch_test.go`. Independent agent tasks remain OAuth only.

The CLI hop also wraps existing administrator probes and model/quota control
requests. Model discovery and WHAM metadata do not become new content ingress.
The existing fixed internal usage inference probe remains system-owned; the hop
introduces no additional prompt or audit exemption for accepted user traffic.
OAuth issuer login, refresh and revocation remain outside this hop.

Codex CLI usage accuracy and administrator outbound evidence do not change
canonical ingress extraction, accepted payloads or audit ordering. Observation
occurs at the existing post-audit prepared transport/generation boundary; it
extracts only the tier and trusted identity declarations, retains no raw body,
and performs no routing, credential acquisition or extra provider request.
Managed tasks retain the Standard-only admission checks and existing audit
before task side effects. Existing real-payload, pass-through and HTTP/WS
side-effect-order regressions remain required.

### Composite endpoint admission and optional conversion

Gemini native generation and cache creation reject unknown/ambiguous public
models during basic route validation, before downstream admission. Unified
Responses continuation pins native Responses credentials through selection and
failover. Gemini Chat, like the other compatibility senders, checks explicit
conversion consent before any provider write; native mode cannot enter its
bridge. These checks do not change canonical extraction or audit ordering for
accepted requests. Regressions are in `composite_platform_test.go`,
`composite_native_protocol_test.go` and `composite_access_policy_test.go`.

A Composite key with `conversion_enabled: false` (including legacy saved endpoint
preferences) accepts only the resolved model/account's native
ingress protocol. A configured key explicitly opts into one HTTP/SSE Responses,
Chat or Messages interface and rejects other inference endpoints before side
effects. Both modes retain the original canonical extraction: protocol conversion
runs only after both audit gates, account selection and admission. URL/body
protocol mismatches remain endpoint basic-validation errors. No new extraction
rules or audit exceptions are introduced by the client/endpoint fields.

Unknown valid-JSON siblings and incomplete structures retain the existing
pass-through contract; recognized user content remains auditable by both engines.
Audit failures retain their structured logs and do not become policy violations.
Native cache/history fields are preserved, while provider-owned continuation IDs
cannot be silently dropped by a conversion-only route. Unified mode does not
admit WebSocket or dedicated non-chat protocols through a chat adapter.

`composite_unified_audit_test.go` sends original Responses payloads with unknown
siblings through the Anthropic/Gemini handler, compares canonical moderation and
prompt extraction, and proves blocking occurs before account/concurrency/billing
or adapter writes. The same file repeats the proof for the unified Messages and
Chat Completions endpoints, so every admitted unified interface audits the
original client payload rather than its converted form. Existing HTTP/WS,
account-type, provider real-payload and side-effect-order suites remain required.
`composite_access_policy_test.go` covers native/unified admission, cache parity,
actual conversion wire traffic, and the terminal per-account protocol guard on
every conversion sender.

`POST /v1/messages/count_tokens` is an auxiliary of the Messages interface, not
inference. A unified Messages key admits it alongside its own inference path;
the Responses and Chat Completions endpoints admit no auxiliary, so every other
sub-path stays a basic-validation rejection. The admitted call keeps the existing
ingress audit before its own side effects.

### Downstream safety buffering display projection

`openai_codex_safety_buffering_suppressed` only projects response display
metadata at the final HTTP/SSE and WS client writers. Both audit engines retain
the same canonical request extraction and ingress ordering. Native OAuth/API
Key and official CLI bridge paths cannot use this switch to skip admission,
classification or provider policy errors. Internal observers consume original
events; mixed guardian, moderation and verification fields survive projection.
Malformed projection input passes through with request/endpoint/protocol/stage,
a stable diagnostic code and byte counts, without logging raw content.

The `TestCodexSafetyBuffering*` service regressions cover the two carriers,
mixed metadata, failures, fragmented SSE, release of staged events, per-event
hot switching, native/CLI account matrices, WS delivery and replica refresh.
`TestCodexSafetyBufferingEOFFlushAndDisconnectRetainUsage` runs both switch
states with a real settings service, proving EOF flush delivery and usage
draining after downstream write failures in native and passthrough parsers.
`TestCodexSafetyBufferingEOFWriteFailureIsNotSuccess` additionally isolates a
failure only on the final EOF event write: neither account type nor switch state
may report successful delivery, and the collected usage must remain available.
`TestCodexSafetyBufferingOfficialCLIWire` additionally requires the independently
verified official binary; an absent-binary skip is not official wire evidence.
`TestCodexSafetyBufferingBusiness*` defines acceptance independently of the
projection: pure notices leave no event/frame, unknown and security siblings
survive, staged events follow on/off/on at release, accepted events above 4 MiB
cannot leak, and temporary-storage failure cannot release raw notices.
`TestCodexSafetyBufferingOfficialCLIInteractive` drives the verified official
TUI with an off positive control for the real notice and retry/dismiss choices,
plus on silence and normal completion in the account/outbound matrix. This
observes client rendering without changing ingress audit or client binaries.

### Downstream session error wording projection

OpenAI-owned calls always project the public error catalog at the final
HTTP/SSE/WS output boundary; custom mode only selects saved overrides over the
built-in defaults. The projection introduces no request extraction, tool-field,
endpoint, identity, account-selection or ingress audit changes. Both audit
engines consume the same original canonical request and retain their existing
admission/side-effect ordering. Errors remain failures; other providers, unknown
events, user content and policy codes pass through. HTTP ops capture is inside
the final projection boundary, and WS observers see original frames, so
diagnostic persistence remains original. Diagnostic response headers are
removed before commit; Retry-After remains. User error history rebuilds the
public body, while administrator Ops keeps the original record. The independently
derived `TestOpenAIErrorMessages*` regressions cover precise protocol carriers,
forbidden field changes, default/custom release, account/outbound/socket matrices,
settings persistence and reconciliation. Handler
`TestOpenAIErrorMessagesPreserveOpsDiagnostics` observes actual queued original
error records and downstream replacement, including handler-produced SSE and EOF.
The dedicated official CLI consumer matrix provides client display evidence.
Sanitized final errors retain only an exact recognized source code or trusted
status fallback as display metadata; retry candidates cannot set it, and each
HTTP-bridged WS turn clears it. Regressions exercise actual account recovery
versus exhaustion, unknown final failures, HTTP/WS rejection sanitization and raw
ops capture. Real HTTP socket checks also cover fixed-length headers committed
before the final error write.
These changes stay after request admission and do not alter either audit engine.
`TestOpenAIErrorMessagesNonStreamingFailure` covers native/passthrough SSE-to-JSON
rejections and compact failures after keepalive; the original terminal/error
code stays intact. `TestOpenAIErrorMessagesSanitizedPendingToggle` exercises
both live toggle directions before a fragmented sanitized error is released.

## November 7 official-client compatibility

Codex main's per-turn `prompt_cache_options.ttl` (`30m` or `12h`) is request
control metadata. Preserving it on OAuth/setup-token HTTP/WS, compaction and
bridge forwarding does not hide the recognized current user input from Content
Moderation or Prompt Audit. Unknown sibling items still pass with extracted
siblings auditable. Neither cache lifetime nor ZCode's stripped
`x-zcode-session-features` attribution may select a client identity, bypass
canonical extraction or move audit after selection, billing, concurrency or send.

Regression evidence includes `TestCodexProtocolOptionsPreserveCanonicalAuditContent`
(HTTP, direct/nested WS and unknown content),
`TestCodexCLIBridgeOrdinaryResponsesBothRealAuditsPrecedeSideEffects` (OAuth/API
Key with real engines), the HTTP/WS pass-through and side-effect-order suites,
and `TestCodexOfficialPromptCacheTTLPreservedAcrossTransportsAndTurns`.

Codex native Images GIF controls (`output_format`, `frame_count`,
`frame_duration_ms`) are non-content options. Both canonical audit engines
continue to consume the current prompt and recognized input images; unknown
valid sibling options and empty prompts retain pass-through extraction.
`TestOfficialCodexGIFControlsPreserveBothCanonicalAudits` covers recognized and
empty input, and `TestOfficialCodexGIFBothRealAuditsPrecedeImageSideEffects`
covers real moderation and Prompt Audit rejection on OAuth/API-key image
requests before account reads, slots, billing, transport or task effects.

The reviewed managed executable is now `0.180.0`, matching the compiled default
outbound identity. Its unchanged `responses-api-proxy` source forwards the
already-admitted body through the private nonce relay; installation/update
cannot admit traffic, change credential owners, or bypass either audit engine.
`tools/test_codex_cli_wire.py` exercises the actual official binary, including
OAuth/API-key bridge transport, error output and interactive safety buffering.
Native and bridged HTTP/WS ingress retain the existing original-content audit
ordering and unknown-content pass-through contract. Codex 0.180.0 keeps
`mcp_direct_call_mixed_output` off by default; when a mixed
`function_call_output.output` array contains structured JSON, text and media,
both engines extract the identified siblings without deduplicating, recursively
rewriting or treating media, `encrypted_content` or unknown items themselves as
violations. Conditional internal sampling metadata and the WS-only
`ws_request_header_oai_client_session` key are opaque to both audits. A trailing
`/responses` `compaction_trigger` input item is audited from the original
payload and keeps the independent, non-estimated usage observation contract.

## Official v0.2.20 import

Native Images requests may include `complexity`, SVG author options, markup
media and GIF frame controls. Both audit engines extract the original prompt
and recognized image references from the canonical Images contract. New options
and unknown valid sibling fields do not become prompt text or extraction-based
blocks. `TestUpstream020NativeImageOptionsPreserveCanonicalAudits` and
`TestUpstream020NativeImageAuditsPrecedeSideEffects` cover the real field shapes
for both engines and OAuth/API-key ingress. Existing HTTP/WS unknown-frame and
side-effect-order matrices remain mandatory for all protocol conversion changes.

Ingress buffering and per-operation timeouts are basic resource admission.
Capacity rejection is a distinct `gateway.*` resource failure (503 with
Retry-After), never an audit extraction/dependency failure. Read/decode/normalize
exceptions preserve sanitized request ID, normalized endpoint, protocol, stage,
stable reason and byte counts. No body, credential or raw decoder/socket error
is logged. Async image execution owns a separate body reservation after submit
returns; its prior audit and Plus task-capacity ownership remain in force.

Management MCP is a control-plane OAuth endpoint, not an inference adapter.
Its tools reuse Plus REST ownership/permission/step-up guards and operation audit;
they do not create an alternate inference ingress. Disabled MCP, read-only grants,
role changes, user deactivation, token replay and revoked grants must prevent
unauthorized dispatch. See [MCP](mcp.md) and its HTTP/SDK and PostgreSQL tests.

Native image edits recognize `markup.image_url`/uploaded markup as image inputs
alongside image and mask. Raw JSON and normalized audit payloads share that
canonical media projection. `TestUpstream020MarkupEntersCanonicalAudits` covers
both engines; `TestUpstream020EmptyNativeImageContentPassesAudits` verifies that
empty/unknown content proceeds past both engines before scheduling.


## Official v0.2.21 import

Standalone Codex page snapshots (`agent.codex_apps_open_page` and
`codex_apps_selected_page_part_N_of_M`) with no anchored `call_id` are projected
to attributed external user text by the shared `openaiwire` normalizer. Both
engines consume this projection for HTTP and flat/nested `response.create`
payloads; Content Moderation retains its whitespace folding and Prompt Audit
retains its prompt text formatting. A real anchored tool output remains context.
The HTTP forwarding transformation runs after ingress audit and before tool
continuation validation. Unknown valid sibling fields and unknown items retain
the established pass-through behavior. `TestUpstream021PageSnapshotCanonicalAudits`
and `TestUpstream021PageSnapshotRealAuditsBeforeSideEffects` cover literal content,
OAuth/API-key HTTP/WS rejection before slots, account reads, billing or sends,
and admission of unknown content through both engines.

## v0.2.29: Images, Responses and Composite pools

Both `/v1/images/generations` and `/v1/images/edits` use the same extraction
for prompt, source images, mask and markup. Image inputs remain available to
Content Moderation; Prompt Audit consumes the same recognized textual content.
Unknown valid options do not hide recognized siblings or cause a policy failure.
See `upstream020_audit_contract_test.go` for both engines and empty inputs.

Codex delegation, automation and heartbeat normalization is an outbound
transformation. HTTP and each accepted WS turn audit the original payload
before owner selection, ID mapping, holds or writes. Retain recognized tool
output and current user text, including long inline text. Unknown content and
historical references alone do not justify a block. Composite retries and
pool narrowing reuse this audited turn.
