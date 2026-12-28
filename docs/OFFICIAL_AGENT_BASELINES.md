# Official agent outbound baselines

Both **OAuth and API Key** accounts for each platform use its official agent
below. This is the source index for future version and outbound-protocol reviews;
it contains no developer checkout paths. The seven-provider review was refreshed
on 2026-11-08 against each official default branch; Codex was re-reviewed on
2026-12-25 for the `0.180.0` identity and CLI baseline. It covers OAuth and API-key
request headers/bodies, SDK and runtime declarations, auxiliary authentication,
model discovery, request ownership and terminal errors. Historical review notes
below retain the source/version they originally evaluated.

| Platform | Official source | Reviewed commit | Selected agent version |
| --- | --- | --- | --- |
| OpenAI | [openai/codex](https://github.com/openai/codex.git) | `cc8ab2ea5654c15673ca3095fee461c88429a0c3` | stable `rust-v0.180.0` |
| xAI | [xai-org/grok-build](https://github.com/xai-org/grok-build.git) | `2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8` | stable `1.0.100` artifact; public protocol source `1.0.45` |
| DeepSeek | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness.git) | `fcc0ad462172522aaf5c93a7b2e01f6b9f0b0159` | `0.2.2-rc.1` (prerelease) |
| Kimi | [MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code.git) | `eb2035f3cad57cc12d4d5082ec626f7f0ea5f651` | stable `2.5.2` |
| MiniMax | [MiniMax-AI/minimax-code](https://github.com/MiniMax-AI/minimax-code) | `3c21163c85a9684030cb147bfef48c6284fa3c46` | product `0.7.2`; managed UA versionless; BYOK SDK `0.91.1` |
| StepFun | [stepfun-ai/Step-Code](https://github.com/stepfun-ai/Step-Code.git) | `17f98e9a53d5f2676aca3fab5e24425bcd3b25bf` | published CLI `0.1.8`; inference UA versionless; OpenAI JS `6.40.0` |
| Zhipu | [zai-org/ZCode](https://github.com/zai-org/ZCode.git) | `a9fe401eede6e6e5e01be9048679c206fe6f02d9` | stable product `3.17.2`; separate CLI line `0.17.1` |

StepFun was re-reviewed on 2026-12-01 at
[`17f98e9a53d5f2676aca3fab5e24425bcd3b25bf`](https://github.com/stepfun-ai/Step-Code/commit/17f98e9a53d5f2676aca3fab5e24425bcd3b25bf).
The [official install manifest](https://static-openapi.stepfun.com/stepcode/latest.json)
publishes CLI `0.1.8` without a commit mapping; the login body uses that published
version while the source SHA remains independent review evidence. The reviewed
main still uses Chat Completions, a versionless inference UA, OpenAI JS `6.40.0`
and `step-5-preview` as its client default. The public Step Plan guide recommends
`step-5`; the gateway keeps both model identities and their independent price
cards. Queue lifecycle, new client headers and native Messages/Responses remain
follow-up scope rather than attributes of the verified `0.1.8` fingerprint.

The managed Codex bridge/task runtime additionally pins the official
[`rust-v0.180.0` release](https://github.com/openai/codex/releases/tag/rust-v0.180.0)
and its source commit
[`cc8ab2ea5654c15673ca3095fee461c88429a0c3`](https://github.com/openai/codex/tree/cc8ab2ea5654c15673ca3095fee461c88429a0c3).
Its execution review includes static API-key file authentication, custom model
providers, Responses Lite `additional_tools`, `exec` JSONL events, noninteractive
approval enforcement, plugin startup, cloud skills, configuration discovery and
system/MDM precedence. Relevant entries include `codex-rs/exec/src/lib.rs`,
`codex-rs/config/src/loader/{mod.rs,macos.rs}` and
`codex-rs/core/src/client.rs`. Transparent bridge review additionally covers
[`codex-rs/responses-api-proxy/src/lib.rs`](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/responses-api-proxy/src/lib.rs)
and [`read_api_key.rs`](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/responses-api-proxy/src/read_api_key.rs): HTTP-only request forwarding, stdin API-key constraints,
startup status, upstream errors and streaming bytes. The gateway uses a random
loopback nonce for that stdin key, keeping the actual OAuth JWT in its existing
credential-owner sender. Embedded archive and native-executable digests are owned by
`backend/internal/codexcli/manifest.go`; the real-binary contract harness is
`tools/test_codex_cli_wire.py`. Its official proxy cases and
`codexcli/TestCodexBridgeOfficialBinaryWire` capture real wire traffic through
the Go nonce relay and synthetic upstream, including API Key model GETs,
compatible Responses and JSON/binary multipart image requests. They do not
imply real-account or live-model acceptance. Project bridge owners are
`backend/internal/codexcli/bridge.go`,
`backend/internal/service/codex_cli_bridge_transport.go`,
`openai_plugin_transport.go` and `openai_codex_transport.go`.
The downstream display review also covers the release source's
[`codex-rs/tui/src/chatwidget/safety_buffering.rs`](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/tui/src/chatwidget/safety_buffering.rs).
`service/TestCodexSafetyBufferingOfficialCLIInteractive` runs the unmodified
pinned binary with `--no-daemon` in a private PTY through the gateway. It observes
the notice/actions off, their absence on, normal completion and one generation
for both OAuth/API Key owners and native/official CLI outbound. The PTY owner is
`tools/test_codex_safety_buffering_tui.py`; desktop App rendering is not executed.
The auxiliary title request follows
[`codex-rs/tui/src/app/thread_title.rs`](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/tui/src/app/thread_title.rs)
and is counted separately from the user's original generation. Codex 0.180.0
can display the first message as a temporary title while generation runs.

The catalog still includes GPT-6.3 Astra (15 descriptors, SHA-256
`46a084eb29fd60c0c70794695f30cf0a427f02622e5c5888001bd010de64d8cb`). The bridge proxy and login default client
retain their previous source bytes. Review authenticated Responses installation
metadata against `codex-rs/core/src/client.rs` and
`codex-rs/http-client/src/openai_endpoints.rs`. See the
[release source](https://github.com/openai/codex/releases/tag/rust-v0.180.0) and
[model catalog](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/models-manager/models.json).
The v0.2.33 selective sync advanced none of the seven selected agent
versions. It excluded the upstream Antigravity `2.42.0` client version and
Linux transport metadata update, retaining Plus pinned
`antigravity/hub/2.23.0 linux/amd64`; the selected Codex and other
official-agent identities are unchanged. The v0.2.32 selective sync advanced none of the seven selected agent
versions; it added Claude Opus/Sonnet 5.6 model catalog and pricing support
without changing the selected Codex or other official-agent identities. A
subsequent manual review advances the Codex baseline to `rust-v0.180.0`. The
v0.2.30 selective sync advanced none of the seven selected agent versions.
Its upstream automatic Codex version synchronization and `0.177.3` fallback are
excluded; the compiled `0.180.0` version is instead checked against every pinned
catalog `minimal_client_version` without clamping valid manual pins.

ZCode's selected product version matches the published
[`v3.17.2` release](https://github.com/zai-org/ZCode/releases/tag/v3.17.2) and
the project-access-token implementation at the reviewed commit. DeepSeek
explicitly follows the `dsh-v0.2.2-rc.1` prerelease; it is not a stable Release.

The [0.180.0 patch](https://github.com/openai/codex/compare/rust-v0.177.4...rust-v0.180.0)
writes the thread originator into Responses request bodies for HTTP and WS,
adds conditional internal sampling metadata (`sampling_request_id`,
`predecessor_response_ids`) and the per-turn WS session attribution key
`ws_request_header_oai_client_session`, keeps `mcp_direct_call_mixed_output`
off by default, and accepts an inline `compaction_trigger` at the end of
`/responses`. The bundled model catalog is byte-identical to 0.177.3. The
earlier [0.177.4 patch](https://github.com/openai/codex/compare/rust-v0.177.3...rust-v0.177.4)
stopped composer predictions inheriting the source turn's access program.

The supplementary [Codex source comparison](https://github.com/openai/codex/commit/b067617d5e9c199c92c0cea85f5bad2bba3dd83c) confirms
`codex-rs/core/src/responses_metadata.rs` builds string-valued client metadata.
Object-shaped embedded metadata is gateway compatibility input, not a change
to the reviewed CLI version. See `service/openai_codex_turn_metadata.go`,
`service/openai_codex_account_identity.go` and
`service/openai_codex_fingerprint.go` for normalization and owner projection.

| Agent | Official code entrypoints to review | Project owners |
| --- | --- | --- |
| Codex | `codex-rs/login/src/auth/default_client.rs`, `codex-rs/model-provider`, `codex-rs/model-provider-info/src/lib.rs` (`uses_openai_actor_authorization`), `codex-rs/codex-api`, auth and WebSocket clients, `codex-rs/protocol/src/{session_id,thread_id}.rs`, `codex-rs/runtime-agent-instance/src/installation_id.rs`, `codex-rs/core/src/{responses_metadata,client,realtime_conversation}.rs`, `codex-rs/core/src/state/auto_compact_window.rs`, `codex-rs/core/src/session/mod.rs`, `codex-rs/exec/src/exec_events.rs`, `codex-rs/responses-api-proxy/src/{lib,read_api_key}.rs` | `service/openai_codex_identity.go`, `service/account_header_override.go`, `openai_gateway_service.go`, `openai_ws_client.go`, `pkg/openai`, `internal/codexcli`, `service/codex_cli_{account,forward,request,bridge_setting,bridge_transport}.go`, `service/openai_plugin_transport.go`, `service/openai_codex_transport.go`, `tools/test_codex_cli_wire.py`, complete Codex transport/identity suites |
| grok-build | `crates/codegen/xai-grok-sampler`, `xai-grok-voice`, `xai-grok-shell/src/agent/media_tool_config.rs`, OAuth/OIDC nonce and JWT verification, billing clients and sampler request/conversation IDs | `pkg/xai`, `service/grok_*`, `account_test_service_grok_test.go` |
| deepseek-harness | `packages/llm/llm/src/attribution.ts`, `packages/llm/llm-deepseek/src/{config,adapter,messages-api,files-api,file-id,file-store}.ts`, `llm-deepseek/src/{listing,listed-catalog}.ts`, `llm-deepseek-api-key/src/{index,config}.ts`, account-platform and anonymous-user-id packages | `pkg/deepseek`, `pkg/cnoauth/client.go`, `service/{deepseek_request_state,domestic_agent_models,cn_oauth_service,provider_files}.go`, `handler/provider_files_handler.go`, `repository/provider_files_repo.go` |
| kimi-code | `packages/oauth/src/{identity,oauth,managed-kimi-code,managed-usage}.ts`, `packages/agent-core-v2/src/llm-adapter`, `packages/agent-core-v2/src/human/llm/builtin/provider/kimi/{index,protocol}.ts` | `pkg/kimi`, `pkg/cnoauth/client.go`, `service/{domestic_agent_models,upstream_models,cn_oauth_service}.go` |
| minimax-code | `packages/oauth-core/src`, `packages/local-runtime-v2/src/service/model-system/resolution/{model-resolver-helpers,model-resolver-byok}.ts`, [`packages/tui/src/account/matrix-account-client.ts`](https://github.com/MiniMax-AI/minimax-code/blob/da22f11c55d4748155d7162c1030414228a00565/packages/tui/src/account/matrix-account-client.ts) personal workspace/region quota, `packages/shared/src/llm-error-classifier.ts` plan/Credits errors, `packages/local-runtime-v2/src/service/turn-system/agent-host/assembly/{local-turn-payload-transform,messages-file-api-patcher}.ts`, Anthropic provider and lockfile | `pkg/minimax`, `pkg/cnoauth/client.go`, `service/{minimax_request_state,minimax_oauth_quota,cn_provider_quota_service,provider_files}.go`, domestic wire/quota and Files tests |
| Step-Code | `packages/providers/src/step-provider/{index,login-client}.ts`, `api/openai-completions.ts`, `utils/pi-user-agent.ts`, coding-agent `step/{defaults,environment,search-web-tool,mcp-client}.ts` | `pkg/stepfun`, `pkg/cnoauth/stepfun.go`, `service/{stepfun_*,openai_chat_roles}.go`, login panel/composable tests; remote MCP [contract audit only](providers/STEPFUN.md#remote-web-search-mcp-contract-audit) |
| ZCode | `packages/shared/src/{project-access-token-client,project-access-token,zcodeEndpoint,official-glm-model-id}.ts`, `packages/services/src/model-provider/{zaiStartPlanBilling,codingPlanProviderAvailability}.ts`, CLI `auth/coding-plan-api-key.ts`, `model/{runner-attribution,model-request-headers}.ts`, UUID/request-trace attribution and device-mid helpers, `model/off-peak-request-auth.ts`, bootstrap `model-config.ts`, runtime-platform headers and lockfile | `pkg/zcode`, `service/{zhipu_oauth_service,zhipu_project_tokens,zhipu_offpeak_ticket,zhipu_start_plan_entitlement}.go` |

Project paths in the last column are relative to `backend/internal/` unless
stated otherwise. Source layout may move; locate the named symbol in the pinned
commit rather than substituting a different agent or desktop bundle.

These commits identify reviewed source, not completion of a deployment's
acceptance checks. Behavior changes require the owning regression suites and
container validation before submission.

The defaults and exact source-priority matrix belong to
[OUTBOUND_IDENTITY.md](OUTBOUND_IDENTITY.md). Valid administrator account/global
pins keep their priority; manual baseline upgrades change defaults, not existing
pins. Codex automatic version synchronization remains prohibited.

Every update reviews both credential types independently: endpoint, auth,
request/body and companion headers, SDK/runtime fingerprint, streaming/WS,
retries, probes, discovery, usage and OAuth auxiliary calls. A product version
must not be inserted into a versionless official inference UA. MiniMax's managed
`MiniMaxAgent` and BYOK `Anthropic/JS 0.91.1` are deliberately different profiles
from the same official MiniMax agent.

Gateway extensions remain explicit: API-key Chat/Responses adapters, configured
compatible endpoints and model discovery can exceed an agent's native UI/API
surface, while retaining that platform's trusted identity and account-owned
authentication. DeepSeek OAuth and official-origin native Messages API-key routes use the
shared Harness `/models` catalog and version/Messages gates, with their own
`x-dsh-auth-token` and `x-api-key` authentication. API-key Chat/Responses and
custom compatible catalogs remain explicit gateway extensions. ZCode project tokens are only for
linked accounts; manually entered API keys are sent unchanged.

Migration 291 removes Grok API-key foreign-family candidates/mapping; 292 gives
DeepSeek credential owners a persistent anonymous UUID; 293 removes obsolete
ZCode linked-account project secrets. They preserve manual API keys and valid
native identity pins. Older Z.ai links lacking their original OAuth token can
use a still-valid stored business token, then require reauthorization; no copied
project-key fallback is retained.

Migration 294 stores random outbound IDs by namespace and irreversible scope
digest, without a scheduling-cache TTL. See [OFFICIAL_AGENT_REQUEST_STATE.md](OFFICIAL_AGENT_REQUEST_STATE.md)
for ID versions, lifetime, grant ownership and failover contracts. Codex main
uses a development manifest version, so its stable identity is manually selected
as `0.180.0` (stable tag commit `cc8ab2ea5654c15673ca3095fee461c88429a0c3`,
[published as rust-v0.180.0](https://github.com/openai/codex/releases/tag/rust-v0.180.0));
reviewing protocol changes never enables automatic identity-version updates.

## November 8 protocol alignment

The other five official source heads are unchanged from November 7. None of
the seven platforms requires a selected product-version, SDK or default
fingerprint change in this review. Codex's selected stable release remains
`rust-v0.170.0`; `rust-v0.171.0-alpha.13` is a prerelease and is not selected.
Account/global pins retain their existing precedence for both credential types.

- Codex's [incremental Code Mode catalog](https://github.com/openai/codex/blob/c9b4267c370a755da12ec1c8648c2451163212b7/codex-rs/core/src/context/world_state/top_level_tools.rs)
  carries initial/restored declarations in ordered `input[].additional_tools`
  items. Changed definitions, namespace instructions and removal notices use
  developer `input_text` messages. A restored namespace may differ from its
  earlier declaration. The gateway's OAuth Lite compatibility migration now
  retains that history instead of rejecting it as a simultaneous conflict;
  a migrated top-level tool is compared with the latest declaration for its
  identity. Conflicting migrated declarations still fail before sending.
  Native API-key requests keep their existing carrier policy. The source's
  [scenario suite](https://github.com/openai/codex/blob/c9b4267c370a755da12ec1c8648c2451163212b7/codex-rs/core/tests/suite/scenarios_exec_tools.rs)
  supplies the restoration/update requirements; the separate top-level
  namespace in the project fixture is a gateway compatibility extension.
- Codex's [answer display instructions](https://github.com/openai/codex/blob/c9b4267c370a755da12ec1c8648c2451163212b7/codex-rs/protocol/src/items.rs)
  remain opaque response metadata: `action`, `blockType`, `cyberTrustedAccess`
  and `checkTrustedContacts` reach the producing client, including unknown
  actions. Plus safety-buffering display suppression cannot remove this
  independent metadata. This is separate from ingress security audit.
- Codex Analytics now uses
  [runtime authentication](https://github.com/openai/codex/blob/c9b4267c370a755da12ec1c8648c2451163212b7/codex-rs/backend-client/src/analytics_session.rs).
  The gateway exposes no client Analytics endpoint; controlled CLI tasks keep
  analytics disabled. No new auxiliary request or credential source is added.
- Step-Code's [four new commits](https://github.com/stepfun-ai/Step-Code/compare/a4141afa49f686296cb04f5aac5bf8940679c0a3...c1e9e299674df15bf65d83437eaa60cb49c64de0)
  change local subagent admission, session process lifetime and scheduled tasks.
  Its provider adapters, authentication, SDK lock and versionless inference UA
  are unchanged. These local tools remain ordinary tool definitions/results
  for gateway forwarding; the gateway does not execute their task scheduler.

The retained wire families are Codex's coherent UA/Originator/Version, Grok's
destination-specific sampler/media identities, the versioned DeepSeek Harness
UA, Kimi's complete first-party product/device block, MiniMax's distinct managed
and BYOK profiles, Step-Code's versionless inference profile, and ZCode's paired
product/control declarations. Existing owner, strict-proxy, signing and audit
boundaries still apply to every path. The regressions and their exact scope
are listed in [the business matrix](SEVEN_PROVIDER_TEST_MATRIX.md#november-8-official-agent-review).

## November 18 identity and CLI alignment

Codex's stable identity is manually advanced to `0.170.0`; source selection,
Originator, Ubuntu/architecture/terminal fingerprint and explicit administrator
version pins keep their existing contracts. The separately embedded, digest
verified CLI executable is upgraded to the same release with independently
computed archive and native executable digests for all four supported
platforms. Settings installs or updates only this reviewed target on an
explicit click. Runtime, browser catalog and compiled default identity version
equality is enforced. The other six providers are unchanged.

The gateway serves Codex model descriptors from the release's own
[model catalog](https://github.com/openai/codex/blob/29eb79e9866b3262a777fdf8195c1b9e63684c91/codex-rs/models-manager/models.json)
(pinned `rust-v0.170.0`, SHA-256 `d50b6749506d97e5f334dbabcb666eb1689f423cf3e88cfabdcf3c536b873068`,
last catalog change `176cbbe92c` "Add GPT-6.2 Sol and Astra to model catalogs").
The embedded bytes are served verbatim: fourteen descriptors replace the two
per-model extracts and every hand-synthesized value they could not cover.
Official values are authoritative for context and maximum windows, priorities,
reasoning levels and defaults, truncation policy, model messages and every field
the gateway does not model, which passes through unchanged. Plus keeps only
catalog policy: listed visibility for administrator-configured models, the
Plus-only ultrafast tier, the audited `unified_exec` shell surface and the
verified image-input allowlist. A catalog refresh never changes the pinned
identity, CLI executable or outbound fingerprint.

## November 7 protocol alignment

- Codex's stable identity is manually advanced to `0.167.0`; source selection,
  Originator, Ubuntu/architecture/terminal fingerprint and explicit administrator
  version pins keep their existing contracts. The separately embedded, digest
  verified CLI executable is also upgraded to `0.167.0` with reviewed archive
  and native executable digests for all four supported platforms. Settings
  installs or updates only this reviewed target on an explicit click. Runtime,
  browser catalog and compiled default identity version equality is enforced;
  explicit administrator identity pins retain priority.
- Main's [per-turn cache options](https://github.com/openai/codex/commit/41cbd5b9b2d5369ba35957328504093ed324333c)
  serialize `prompt_cache_options.ttl` as `30m` or `12h` on Responses HTTP and WS.
  OAuth/setup-token transforms now preserve that field, including compaction and
  the HTTP bridge; an omitted option on the next turn stays omitted. Existing
  platform API-key model gates retain their documented behavior. This protocol
  change is reviewed from main independently of the selected stable identity.
- The exact `budget_reached` and six audio rejection codes in
  [Codex's error parser](https://github.com/openai/codex/blob/efdacaf46ff54660a239189a6d62434c5db33d2c/codex-rs/codex-api/src/error.rs)
  are terminal with HTTP 400 or a statusless SSE/WS event. They preserve their
  codes without same-owner retries, failover, cooldown or account penalties;
  this includes WebSocket prewarm and scheduler/health observations across
  HTTP, SSE, direct WS, passthrough and the HTTP bridge.
  Unrelated HTTP authentication/server statuses retain their original policy.
  The follow-up review covers wrapped WS `status`/`status_code` as well:
  explicit authentication, quota and server statuses cannot be hidden by a
  budget/audio code, including status-only envelopes without an error type.
  Regression coverage includes OAuth/API Key final forwarding and API-key
  quota persistence alongside the statusless/400 no-penalty controls.
- Codex's [animated Images controls](https://github.com/openai/codex/commit/f9e7b19df8aa75490fc1d90f98d3d95ad716d08e)
  flatten `output_format: "gif"`, optional `frame_count` (2–16), and optional
  `frame_duration_ms` (20–2000) into sibling request fields. Native OAuth/setup
  requests now preserve these options, API-key requests retain them, omission
  leaves API defaults intact, and generated GIF data URLs use `image/gif`.
  GIF requests cannot fall back to the Responses tool and lose their controls.
  Guardian-only parent-connection routing cookies remain client-owned optional
  hints; the gateway neither invents these cookies nor forwards inbound cookies.
- Harness `0.2.2-rc.1` retains raw account `x-dsh-auth-token`, native API-key
  `x-api-key`, Messages/Files bases and attribution. Listing badges are optional
  display data, not auth or capability gates. Request serialization, beta tokens,
  anonymous-user/session ownership and web OAuth declarations remain compatible.
- Kimi `2.5.2` retains the locked Anthropic `0.95.2` and OpenAI `6.34.0` SDKs and
  product/device declarations. Its [provider-specific thinking transform](https://github.com/MoonshotAI/kimi-code/blob/eb2035f3cad57cc12d4d5082ec626f7f0ea5f651/packages/agent-core-v2/src/human/llm/builtin/provider/kimi/protocol.ts)
  explicitly chooses `context-management-2025-06-27` for enabled or disabled
  thinking; the gateway now uses that beta instead of generic interleaved thinking.
  Caller prompt, tools and requested thinking fields remain intact.
- ZCode `3.17.2` adds [session-feature attribution](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/model/runner-attribution.ts).
  The optional `x-zcode-session-features` comes only from the client's own
  accumulated workflow context. The gateway has no such runtime facts, so it
  omits the field and rejects static overrides, including old stored/imported
  values. Inbound case variants cannot leak to inference or control calls.
  PAT, off-peak, source headers and locked inference SDK declarations are retained.
- MiniMax `0.7.2` still sends managed `MiniMaxAgent`, control `MiniMaxCode`, and
  BYOK `Anthropic/JS 0.91.1`. OAuth refresh-journal and prompt-suggestion changes
  are client execution concerns; product version never enters its versionless UA.
- Step-Code's reviewed tree retains product `0.84.4`, versionless inference UA,
  OpenAI JS `6.40.0` and login contract. New unfinished-tool/empty-turn detection
  is client execution behavior; the gateway does not execute those tools.
  Grok's default branch remains at the previous reviewed commit and `1.0.45`.

The request-content and transport regressions include
`official_agent_alignment_november_test.go`, `openai_input_terminal_error_test.go`,
the updated complete identity/default suites and both canonical audit engines.
These are local synthetic wire checks, not a claim of live-account acceptance.

## October 28 Codex alignment

The review compares `970111f6cb62cc02fe36a82ea7d71b37a2889c97` with the
Codex source above. The gateway changes cover both OAuth and API-key routes:

- Exact `policy_capacity_unavailable` errors follow the official
  [SSE error classification](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/codex-api/src/sse/responses_error.rs).
  They keep their code and bounded Retry-After evidence through HTTP/SSE/WS;
  Plus treats capacity failures as request-scoped, without account penalties.
- [FedRAMP API-key recognition](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/login/src/auth/api_key.rs)
  selects government default inference/catalog endpoints and the credential-owned
  routing header. Explicit configured base URLs remain authoritative.
- [Named additional context](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/context-fragments/src/additional_context.rs)
  uses a named `function_call_output` without a call ID. Its content remains
  subject to the shared audit contract, while it creates no paired-call dependency.
  [Codex 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/features/src/lib.rs#L1251-L1256)
  enables this form by default under [`untrusted_as_tool_output`](https://github.com/openai/codex/pull/60487).
  Plus adapts the form at third-party OpenAI API-key HTTP Responses destinations
  using the client's external user-context representation.
- [Workspace selection](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/login/src/auth/manager/workspace_switching.rs)
  retains the original ID/refresh token. Session import adopts the selected
  access token's account, plan and government routing only for a matching
  workspace and known login user; mismatches cannot write an account.
- The [official model catalog](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/models-manager/models.json)
  adds `gpt-6.1-terra`. Catalog metadata and reasoning options do not establish
  a credential's model entitlement or introduce a new price.

The official doctor WebSocket probe produces a client support report. Local
workspace switching UI, OpenTelemetry management, local tool execution and
that report are client responsibilities; this gateway exposes no new client
support-report API. The identity source matrix, environment fingerprint and
ingress audit ordering remain governed by their existing contracts.


## October 28 upstream patch review

Upstream gateway patches are candidates, not provider protocol authorities.
The October 28 merge review rechecked Terra against the pinned official
[Codex catalog](https://github.com/openai/codex/blob/154e8736a51224e12b2d990753622a2cd8118f54/codex-rs/models-manager/models.json):
`context_window=500000`, `max_context_window=872000`, default reasoning `low`,
and supported efforts `low`, `medium`, `high`, `xhigh`, `max`, `ultra`.
`default_reasoning_summary=none` is a summary setting, not an advertised `none`
effort. The catalog does not establish API-wide rejection behavior or prices.
At that review the candidate 1,050,000 context, 128,000 output and new Terra
price fallback were deferred pending independent authoritative evidence.
The candidate Terra-specific Chat tool prohibition is also deferred: a Codex
client's use of Responses does not establish a general API restriction on Chat
tool calls. Likewise the proposed OpenCode-hosted DeepSeek role rewrite is not
enabled by model spelling alone without evidence for that hosted endpoint;
existing native-provider role handling remains in force.

The v0.2.19 Plus release review separately verifies the current official
[Terra API model](https://developers.openai.com/api/docs/models/gpt-6.1-terra)
and [API pricing](https://developers.openai.com/api/docs/pricing). The API price
is now independently established: per million tokens, standard input/output/
cached input/30-minute cache writes are $1/$5/$0.05/$1.25. Fast is twice standard,
Flex and Batch are half standard, and total input above 272,000 applies twice
the input/cache prices and 1.5 times the output price to the entire request.
This evidence authorizes Terra's own price card; no Sol/Astra price is inherited.
Explicit operator prices and the request's frozen billing snapshot retain Plus
precedence. API limits and capabilities are a separate contract from the pinned
Codex client descriptor: this pricing change does not replace that descriptor
or alter the manually selected client identity.

A limited xAI catalog review also inspected
[`EndpointsConfig::resolve_models_list_url`](https://github.com/xai-org/grok-build/blob/f0e3be1100ef5252488e3be8bb0e91cf68d8c305/crates/codegen/xai-grok-shell/src/agent/config.rs)
and the official
[subscription-unblock catalog refresh test](https://github.com/xai-org/grok-build/blob/f0e3be1100ef5252488e3be8bb0e91cf68d8c305/crates/codegen/xai-grok-pager-pty-harness/tests/pty_e2e/subscription_watch_and_gate_verify_pty.rs).
They support destination-specific catalog resolution and refreshing the catalog
after an authenticated entitlement change. This limited inspection does not
upgrade the selected xAI client identity or claim review of that entire tree.
Gateway catalog diagnostics add an owner/proxy fence and bounded snapshot CAS;
those are gateway controls, not newly inferred provider wire requirements.

The candidate common CN frequency-limit rule based on free-form wording and a
90-percent quota threshold remains deferred. It must not replace the existing
provider-specific structured status, captured-owner and cooldown contracts.

## Grok Build 1.0.100 stable identity

The 2026-12-03 review confirmed the [stable channel](https://x.ai/cli/stable) and
the [Linux x86_64 release artifact](https://x.ai/cli/grok-1.0.100-linux-x86_64.zst).
The compressed artifact's SHA-256 is
`64701840a4c2bdb3582d390dea244ace245a88837d0266b466f9174e1b7dd7dc`.
In an isolated loopback fixture, the binary's model-list request declared
`grok-shell/1.0.100 (linux; x86_64)`. Headless Responses and Chat Completions
requests also declared identifier `grok-shell`, version `1.0.100`, and mode
`headless`. These observations support the default version bump. The fixture
used API-key samples through a custom endpoint. The public source commit remains
the reference for destination-specific OAuth, billing, media and Voice behavior.
The [2.x unified CLI](https://docs.grok.com/build/whats-new) has its own harness
and model entitlements and requires a separate protocol review.

## October 24 protocol alignment

Codex's exact `model_not_found` terminal classification follows main commit
`60adfa8513f77c27826f0c5b770e7a7d4eca538e`, after the selected stable tag.
HTTP 400/403/404 and statusless SSE/WS errors keep the exact code. A bounded
gateway failover may try another eligible owner, but never penalizes the whole
account or retries the same owner for a model rejection. Updating the identity
version alone does not supply this behavior.

Grok URL construction, ordinary relay overrides, voice/media/WS egress and
compression settings use the acquired credential snapshot. Compression
observations and single-flight work are isolated by target, credential
generation and proxy configuration, including negative observations.

DeepSeek rc.3 native API-key discovery uses the official auth/path and shared
version/capability parser; metadata writes are conditional on the captured
grant. ZCode ticket control accepts both official successful response shapes,
emits a fresh request ID per physical send and retains an active lease through
the complete model response lifetime. Old active grants drain independently
after credential rotation.

Kimi 2.3.1's login-region resolver does not change inference adapters or the
locked SDK; explicitly linked account regions remain authoritative. MiniMax's
reviewed tree is unchanged. Step-Code's five added commits change agent-local
tools/extension turns/cwd/feedback, without provider, SDK-lock or identity
changes. Neither versionless inference UA acquires a product version.

## Files and Start capability review

The October26 review uses the same pinned trees. DeepSeek's
[`config.ts`](https://github.com/deepseek-ai/deepseek-harness/blob/22ddee3792402c3e70ec5f86a63c3e3e895a2f60/packages/llm/llm-deepseek/src/config.ts)
selects `/anthropic` as the default base;
[`adapter.ts`](https://github.com/deepseek-ai/deepseek-harness/blob/22ddee3792402c3e70ec5f86a63c3e3e895a2f60/packages/llm/llm-deepseek/src/adapter.ts)
passes that connection to Files, and
[`messages-api.ts`](https://github.com/deepseek-ai/deepseek-harness/blob/22ddee3792402c3e70ec5f86a63c3e3e895a2f60/packages/llm/llm-deepseek/src/messages-api.ts)
and [`files-api.ts`](https://github.com/deepseek-ai/deepseek-harness/blob/22ddee3792402c3e70ec5f86a63c3e3e895a2f60/packages/llm/llm-deepseek/src/files-api.ts)
produce `/anthropic/v1/files` for both account and native Anthropic API-key
profiles. A header-only test's temporary unprefixed base is not the production
default. The gateway first batch uses Anthropic objects/beta, raw account
`X-Dsh-Auth-Token` or API-key `X-Api-Key`, and the conservative public64MiB limit.

MiniMax Code's
[`messages-file-api-patcher.ts`](https://github.com/MiniMax-AI/minimax-code/blob/da22f11c55d4748155d7162c1030414228a00565/packages/local-runtime-v2/src/service/turn-system/agent-host/assembly/messages-file-api-patcher.ts)
is conditional on a separately advertised managed gateway. It does not establish
direct OAuth or BYOK Anthropic upload entitlement. The first gateway batch
therefore uses the [public upload contract](https://platform.minimax.io/docs/api-reference/file-management-upload)
only for global API-key Chat `video_understanding`, with actual `video_url`
references. Managed, CN, image-understanding, local references in protocol
bridges and unproved remote lifecycle operations remain unsupported. Both
providers use one trusted owner/strict-proxy snapshot, durable local ACLs and
hard inference-owner constraints; the full capability contract is
[FILES.md](providers/FILES.md).

ZCode Start follows
[`zaiStartPlanBilling.ts`](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/packages/services/src/model-provider/zaiStartPlanBilling.ts),
[`codingPlanProviderAvailability.ts`](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/packages/services/src/model-provider/codingPlanProviderAvailability.ts),
[`zcodeEndpoint.ts`](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/packages/shared/src/zcodeEndpoint.ts)
and [`official-glm-model-id.ts`](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/packages/shared/src/official-glm-model-id.ts).
Its independent balance GET carries the trusted `app_version` and linked JWT,
with ZCode control identity and the same owner's strict proxy. It never issues
or substitutes a coding project PAT. See [ZHIPU.md](providers/ZHIPU.md).

## November 8 v0.2.20 import review

The [Terra API model page](https://developers.openai.com/api/docs/models/gpt-6.1-terra)
and [GPT-6 migration guide](https://developers.openai.com/api/docs/guides/latest-model#gpt-6-astra-gpt-61-terra)
now independently establish API efforts `none`, `low`, `medium` (default),
`high`, `xhigh`, `max`, and Responses-only tool calling. This supersedes the
October 28 deferral of the Terra Chat tool restriction and the shared Sol/Terra
rejection of `none`. `minimal` remains invalid. Codex retains its separately
reviewed 500,000 default window and low-through-ultra catalog; an API fact does
not rewrite that client descriptor or change its identity/version selection.
The gateway adopts the API distinction with actual compatibility-path regressions
in `openai_gpt61_terra_test.go` and `pkg/openai/constants_test.go`.

## Claude v0.2.21 integration baseline

The additional Anthropic client baseline is the official
[Claude Code v2.1.321 Release](https://github.com/anthropics/claude-code/releases/tag/v2.1.321),
reviewed on 2026-11-12. `pkg/claude/constants.go` selects compiled `2.1.321`;
`pkg/claude/cli_version*.go` and `service/outbound_identity*.go` retain trusted
source precedence and the existing SDK/runtime fingerprint. This version-only
change retains the independently fixed `2.1.258` acceptance floor and every
previously valid account/global/environment pin. Upgrading the compiled default
does not raise that floor. It leaves the seven provider baselines above unchanged
and does not select an inbound or cached client identity.

Model capabilities and prices use independent provider sources:
[Fable 5.2](https://platform.claude.com/docs/en/models/fable-5-2/whats-new-fable-5-2),
[Mythos 5.2](https://platform.claude.com/docs/en/models/mythos-5-2/overview) and
[pricing](https://platform.claude.com/docs/en/about-claude/pricing).
Catalog/effort/Bedrock mapping live in `pkg/claude`, conversion in `pkg/apicompat`,
and billing/reference cards in `service/billing_service.go` and
`service/channel_pricing_reference.go`. Provider documentation grants no local
account entitlement; Mythos access still requires provider approval.

## Sub2API v0.2.24 integration

This upstream import keeps the selected official-agent revisions and identity
versions above. Codex compatibility changes use the existing owner-scoped
profile and descriptor catalog. The pinned catalog is preserved byte for byte.
Grok billing consumes provider response usage, and DeepSeek and Kimi protocol
bridges use the same account identity and transport as their existing native
routes. Shared gateway changes cover MiniMax, StepFun and Zhipu through the
same OAuth and API Key paths. See the [seven-provider test matrix](SEVEN_PROVIDER_TEST_MATRIX.md#v024-import-requirements).

## Sub2API v0.2.27 integration

The selected official-agent revisions and identity versions above are unchanged.
The import adapts gateway/shared behavior only: Codex WS input/context/ETag
handling, safety-review redaction, API-key Chat session affinity, bounded bridge
history, Retry-After, scheduler cache write suppression and Grok subscription-tier
projection. It does not select a new agent version, alter the pinned Codex catalog
or enable automatic identity synchronization. See the
[seven-provider test matrix](SEVEN_PROVIDER_TEST_MATRIX.md#v027-import-requirements).
