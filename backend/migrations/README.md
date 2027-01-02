# Database Migrations

Migration `332_subscription_plan_recommended.sql` adds `subscription_plans.recommended`
so administrators can mark one or more plans with the recommended ribbon on the
purchase page. Existing plans default to `false`; the first for-sale plan
(lowest `sort_order`) is backfilled to `true` to preserve the ribbon the purchase
page previously placed on its first card.

Migration `331_react_default_frontend.sql` switches the persisted legacy
`frontend_default=vue` setting to React for existing deployments. Fresh
installations default to React in application code.

Migration `327_channel_monitor_daily_window.sql` adds `channel_monitors.daily_window`.
The empty default retains all-day checking. A nonempty value specifies one
daily `HH:mm-HH:mm` window with distinct endpoints, including overnight ranges.
See [channel monitoring](../../docs/CHANNEL_MONITOR.md#v1-每日监控时段).

Migration `325_affiliate_order_available_quota.sql` tracks the available
portion of each order rebate so a pending refund holds only that order's
unpaid quota. On deployments that already used migration 323, the backfill
attributes the existing aggregate to the newest remaining credits first.
It preserves the user's aggregate quota and original ledger amounts.
Migration `324_group_balance_online_hold_recovery.sql` indexes idle online
holds for recovery. Batch image holds are managed by their job lifecycle.

Migration `321_group_balance_redeem_codes.sql` adds group-scoped balance grants
and their per-request holds: `group_balance_grants` (issuing code, target group,
granted/remaining/reserved amounts, optional expiry, one grant per redeemed code)
and `group_balance_reservations` (per-request, per-batch holds that survive
settlement for replay). `source_redeem_code_id` is intentionally not a foreign
key, and grants are never deleted with their code or group, so history stays
reconcilable. Balances and holds are non-negative with `reserved <= remaining`.
Migration `322_batch_image_job_billing_group.sql` records the resolved billing
group on new async image jobs; jobs created before the upgrade keep `NULL` and
retain the original general-balance hold semantics. See
[group balance redeem codes](../../docs/ADMIN_PAYMENT_INTEGRATION_API.md#group-balance-codes-typegroup_balance).

Migration `318_quality_inspection.sql` adds the model quality inspection tables:
plans (single group + single model, `unique(group_id, model)`), per-plan question
snapshots, runs (one per schedule slot, `unique(plan_id, trigger, slot)`), per-question
results, and account-level quarantine records (`unique(account_id)`). Artifacts live in
the async-image object bucket, so only `artifact_key` is stored. See
[MODEL_QUALITY_INSPECTION.md](../../docs/MODEL_QUALITY_INSPECTION.md).

Migration `316_channel_pricing_ultrafast_multiplier.sql` adds an optional
channel-level multiplier for the OpenAI ultrafast service tier. `NULL` keeps the
model-owned default, including the GPT-6.2 introductory rate; a positive value
overrides it for that channel only and leaves the Fast/priority and Flex
multipliers untouched. Official migration 252 is renumbered to Plus 316. See
[channel pricing](../../docs/CHANNEL_PRICING.md) for the date-based rate.

Migration `314_group_force_openai_ultrafast.sql` adds the non-null,
false-default group Ultrafast preference. Existing groups retain their tier
policy until an administrator enables it. See
[OpenAI group tier policy](../../docs/protocols/OPENAI_RESPONSES.md#compatibility-and-per-turn-billing).

Migration `315_group_usage_rollup_nonblocking_build.sql` adds the retention
floor and active-build dirty-date tracking to the group usage rollup state.
Rebuild computation permits usage writes, and publication stops at the earliest
dirty date so changed days remain in the raw-log tail. Summary reads use one
read-only repeatable-read snapshot for state, published buckets and raw rows.
Cleanup advances the retention floor and invalidates affected retained days.
The two official migration files numbered 251 become Plus 314 and 315.
Historical migration filenames and checksums remain immutable.

Migration `311_async_image_task_user_history.sql` adds the platform of an
asynchronous image task and the user-scoped indexes used by the console. The
console lists every API key of one user, while gateway endpoints keep their
existing `(user_id, api_key_id)` ownership and index. Migration
`313_async_image_task_legacy_platform.sql` clears the prefix-based platform
inference for records predating 311: model aliases can cross platforms, so these
rows remain unknown. New submissions preserve their explicitly resolved platform. See
[async image tasks](../../docs/ASYNC_IMAGE_TASKS.md).

SQL migrations are embedded in the application and applied automatically at
startup. The runner records each filename and SHA256 checksum in
`schema_migrations`.

Migration `309_usage_log_api_key_cost_index_notx.sql` adds the concurrent
API-key/time usage index with `actual_cost` included. A retry drops a leftover
invalid index before recreating it; only this new nontransactional migration
uses the invalid-index recovery hook.
Migration `310_openai_cache_write_ttl.sql` adds non-null zero-default 30m/12h
usage counters and nullable 12h prices in channel/group/account-statistics cards
and intervals. Zero historical counters mean no observed split, not proof that
the writes used either duration. NULL 12h price preserves the generic rate;
explicit zero means free. New official 249/250 files are renumbered to 309/310;
all historical migration filenames/checksums remain immutable.

Migration `308_aggregate_api_keys.sql` adds explicit single/all/custom group
bindings and atomic custom membership. Existing keys retain single-group or
ungrouped behavior, including Composite conversion preferences. See
[aggregate API keys](../../docs/AGGREGATE_API_KEYS.md).

Migration `305_api_key_native_access_preferences.sql` adds empty-default client
and endpoint presentation preferences. They grant no endpoint access and change
no routing; omitted updates preserve values. See [native Composite access](../../docs/COMPOSITE_GROUPS.md#optional-unified-endpoint-and-native-access).

Migration `304_usage_outbound_metadata.sql` adds nullable administrator dispatch
evidence. Historical rows stay NULL; the existing usage accuracy CHECK and
atomic billing transaction remain unchanged. See [Codex CLI evidence](../../docs/CODEX_CLI.md#usage-accuracy-and-outbound-evidence).

Migration `302_scoped_admin_api_keys.sql` adds revocable, scope-limited
administrator keys with hashed secrets, IP restrictions, expiry and retained
revocation/deletion metadata. See [administrator keys](../../docs/admin-api-keys.md).
Migration `303_group_image_count_billing.sql` adds an opt-in group flag, default
`false`, for dedicated image request billing. See
[image-count billing](../../docs/CHANNEL_PRICING.md#image-count-billing).
These new upstream migrations were numbered 247/248; only the newly imported
files are renumbered, and historical Plus SQL remains unchanged.

Migration `300_gateway_unfinished_tasks.sql` adds the SQL-owned cross-key and
cross-provider per-user unfinished task ledger. Active Batch and async-image
history rows are backfilled; unknown creates never expire automatically. No
prompt or credential data is stored. See [task admission and reconciliation](../../docs/GATEWAY_TASK_LIMITS.md).

Migration `301_release_completed_batch_task_capacity.sql` releases existing
Batch reservations with matching user, API key and task identities when durable
`indexing`, `settling`, `completed` or `output_deleted` state proves provider
completion. Admission recovers before workers resume; output and billing retries
continue independently. Unknown, locally failed or cancelled work remains
reserved. Migration 300 and its historical checksum remain unchanged.

Migration `294_outbound_identity_ids.sql` stores official-client random IDs by
semantic namespace and irreversible scope digest. PostgreSQL atomically chooses
the first value across replicas. Records have no scheduling-cache TTL, so an
application restart or cache eviction cannot rotate an active conversation ID.
They contain no prompts or credentials; backing up/restoring the database also
preserves these installation and session identities. This operational table is
owned by the SQL repository, like `openai_session_routes`, rather than Ent.
See [outbound identity](../../docs/OUTBOUND_IDENTITY.md).

Migration `295_channel_monitor_v2_model_visibility.sql` supplies explicit display
mode and empty exclusion defaults in V2 platform JSON while retaining operator
lists, custom fields and raw history. It advances the configuration version once
when needed; exclusions are applied on reads without rebuilding stored rollups.
See [V2 model visibility](../../docs/CHANNEL_MONITOR_V2.md).

Migration `297_provider_files.sql` stores gateway file IDs, caller ACL scope,
credential epochs, metadata, isolated upload reservations and deletion-recovery
state. Original file bytes and plaintext credentials are not stored. The SQL
repository owns this operational table; Ent does not generate it. Existing
external native references acquire no mapping automatically. See
[Provider Files](../../docs/providers/FILES.md).

Migration `298_zhipu_offpeak_tickets.sql` stores off-peak ticket generations,
fenced control leases, per-request leases and durable settlement intent. The
minimal original-owner cleanup snapshot is encrypted with an external keyring;
the table does not contain model inputs/outputs. The feature defaults off;
applying the schema alone does not enable restart recovery. Tables retain
pending cleanup evidence after account deletion rather than cascading it away.
See [Zhipu recovery](../../docs/providers/ZHIPU.md).

Migration `299_composite_billing_rate_policy.sql` adds per-platform/model selling
factors and monotonically increasing group pricing revisions. Empty policies
preserve existing charges. Usage and payment orders store public rule evidence;
historical records keep version zero and NULL evidence rather than fabricating
past prices. Batch-image jobs retain their submitted rate evidence for deferred
settlement. See [Composite groups](../../docs/COMPOSITE_GROUPS.md).

Migration `307_mcp_oauth.sql` imports official migration 249 after Plus 306.
It stores OAuth grants, one-use authorization-code digests and rotating credential
digests for the opt-in management MCP. Existing users receive no grant during
upgrade; schema installation alone does not enable MCP. See [management MCP](../../docs/mcp.md).

## Mandatory Rules

- Existing migration files are immutable: never modify, delete, or rename them.
- Create a new forward-only migration for every database change.
- Revert behavior with a new compensating migration; there are no Down blocks.
- Use the next unique, increasing numeric prefix.
- Keep each migration focused and idempotent where practical.

The repository contains historical duplicate numeric prefixes. They remain
unchanged because filenames and checksums are already deployed. Do not add new
duplicates.

Migration `281_drop_platform_check_constraints.sql` transfers the quota-platform
and composite-route-platform whitelist to the shared application catalog. It
runs after Plus migration 277, which registered StepFun in those CHECKs, so new
installations and upgraded databases reach the same state. Application API,
service, repository and Ent validation still reject unregistered platforms.
Channel-monitor provider CHECKs continue to enforce implemented probe capability.

Migration `282_redeem_order_snapshots.sql` adds opt-in redeem-code order snapshots
and payment-order source, currency, plan-name and unique redeem-code linkage.
Existing codes default to no order; existing orders keep the `payment` source
and their established provider-snapshot currency resolution. Historical orders
remain valid after a code or plan is deleted. See [payments](../../docs/PAYMENT.md).

Migration `283_channel_monitor_v3_probe_sources.sql` extends V3 fact, state and
incident keys with source and scope. Existing rows become `request` observations
with their original group ID as scope, preserving history and incident IDs.
Probe scopes use monitor IDs and nullable group IDs; extra probes default off.
See [channel monitoring](../../docs/CHANNEL_MONITOR.md).

Migration `284_usage_service_tier_snapshots.sql` adds independent nullable
outbound-request and upstream-response service-tier diagnostics. Historical
rows stay unrecorded; billing tiers and prices are unchanged. These fields are
administrator-only. See [Responses diagnostics](../../docs/protocols/OPENAI_RESPONSES.md#administrator-usage-service-tier-diagnostics).

Migration `285_first_byte_timing.sql` adds independent nullable body-first-data
timing to usage and V1 histories and independent successful-probe rollup sums
and counts. Existing rows stay NULL/zero-sample; no token clock is backfilled.
See [usage timing](../../docs/USAGE_TIMING.md).

Migration `286_group_i18n.sql` adds a non-null JSONB translation map to groups,
defaulting to `{}` for existing and new groups. Original names/descriptions,
Plus five-hour limits, reset sources and custom prices remain intact. The
official source names this new migration `242_group_i18n.sql`; Plus already
uses prefix 242, so only the new Plus 286 migration is imported. Existing
filenames and checksums remain immutable.

Migration `287_channel_monitor_stream_probe.sql` adds opt-in V1 streaming probes,
nullable first-text/mode history and independent successful-text rollup sums/counts.
Only supported existing replace-mode boolean `stream:true` snapshots are promoted;
merge/off snapshots stay disabled and historical timings stay unknown. See
[channel monitoring](../../docs/CHANNEL_MONITOR.md#v1-流式探测).

Migration `288_openai_session_routes.sql` adds the authoritative logical-session
route table `openai_session_routes`. PostgreSQL is authoritative for the
canonical route owner; Redis only accelerates reads and carries the same
generation. Rows store the authorization domain, an irreversible session
digest, the owner account and the compare-and-set generation/lease state used to
commit a migration; no prompt text, credentials, or conversation history is
persisted. Existing sessions have no row until their next bind, and the request
path does not consume the table yet. See
[Responses routing](../../docs/protocols/OPENAI_RESPONSES.md).

Migrations `287_gemini_cached_contents.sql`,
`288_gemini_cached_contents_channel_usage.sql`, and
`289_gemini_cached_contents_mutation_lease.sql` add Gemini explicit-cache
tables, channel-usage snapshots, and mutation leases. Official numbered these
243–245; Plus already uses those prefixes, so they land at 287–289. Historical
SQL is unchanged.

The main/feature merge retained the independently committed 287/288 files above.
Their full filenames and checksums remain immutable. The channel-monitor/session
route migrations and Gemini cache migrations have independent dependencies;
lexicographic execution and upgrades from either branch retain all five files.
The seven-platform branch independently deployed 290–294 and
`295_channel_monitor_v2_model_visibility.sql`; main independently published
`295_enable_gemini_image_generation_groups.sql`. Their dependencies are separate,
so synchronization retains both complete 295 filenames and original checksums.
New migrations start after 295 and must use unique increasing prefixes.
The migration policy checker pins the complete filenames and original Git blobs
of these twelve migrations in `tools/check_new_migrations.py`. Only those unchanged
historical files may enter comparisons against either branch's newer baseline.
They also reserve their numeric prefixes when comparing against an older release.
Modified or renamed files, other old prefixes and new duplicate prefixes remain
forbidden.

Migration `295_enable_gemini_image_generation_groups.sql` enables image
permissions for existing Gemini and Antigravity groups. Composite and other
platforms retain their saved value. Official migration 246 uses a prefix
already occupied by Plus, so main imported it as 295 before this synchronization.

## File Naming

Regular migration:

```text
NNN_description_in_snake_case.sql
```

Non-transactional concurrent-index migration:

```text
NNN_description_in_snake_case_notx.sql
```

The full filename is the migration identity. Files execute in lexicographic
filename order.

## Execution Model

Regular `*.sql` files execute as a single transaction. Do not add executable
Down SQL or transaction-control sections; the runner executes the complete file
as-is.

Example:

```sql
ALTER TABLE usage_logs
    ADD COLUMN IF NOT EXISTS example_column VARCHAR(100);
```

`*_notx.sql` exists only for concurrent index operations. It may contain:

- `CREATE INDEX CONCURRENTLY IF NOT EXISTS ...`
- `DROP INDEX CONCURRENTLY IF EXISTS ...`

It must not contain other DDL/DML or explicit `BEGIN`, `COMMIT`, or `ROLLBACK`.

## Creating a Migration

1. Find the largest existing numeric prefix.
2. Create one file using the next unused number.
3. Write a forward-only change.
4. Add tests for schema, data, compatibility, or migration behavior.
5. Run:

   ```bash
   cd backend
   go test ./migrations ./internal/repository/...
   go test ./...
   ```

6. Verify startup against both a new database and a representative upgraded
   database when the change is operationally significant.

## Checksum Failures

Migration files are LF text. The runner hashes trimmed embedded bytes, so a
CRLF checkout changes checksums and prevents startup; restore LF with the
repository `.gitattributes` and re-checkout before debugging a mismatch.

A checksum mismatch means a previously applied migration differs from the
tracked file. The correct recovery is:

1. Restore the exact released migration content.
2. Create a new migration for the intended change.
3. Re-run the migration and repository tests.

Do not update the database checksum manually. The compatibility allowlist in
`internal/repository/migrations_runner.go` is only for explicitly audited
historical incidents and must not be used for routine development.

## Operational Notes

- PostgreSQL advisory locking serializes migrations across application
  instances.
- Applied files with matching checksums are skipped.
- New migrations run before the application begins normal service.
- A failed regular migration rolls back its transaction.
- A failed non-transactional migration requires operator review before retry.

## Domestic identity environment

Migration 276 deletes the superseded Kimi/ZCode OS, kernel and architecture
overrides from global and account identities. They now use the pinned Ubuntu
24.04 environment. Device name/UUID, locale, timezone and unrelated configuration
are preserved. See [outbound identity](../../docs/OUTBOUND_IDENTITY.md).

## Native client family selection

Migration 278 removes retired default mappings and whole foreign identity
candidates from native provider/cloud accounts. Compatible supplier mappings,
correct-family candidates, global profiles/runtime declarations, credentials,
model restrictions and billing settings remain intact. The cleanup is tested
against isolated PostgreSQL, including repeated execution and empty settings.
See [outbound identity](../../docs/OUTBOUND_IDENTITY.md#selection-and-persistence).

## Upgrade Prerequisites

Back up PostgreSQL before upgrading. Replacing the application binary alone
cannot reverse renamed columns or data cleanup; recovery requires the matching
pre-upgrade backup or a reviewed forward compensation. Applied migration files
and checksums remain immutable.

- **Model policies (259–262):** `models_list_config` becomes `model_allowlist`
  in storage and management JSON. Update management clients to the new field.
  Migration 262 trims entries, removes case-insensitive duplicates in order,
  and disables legacy enabled empty/blank lists. It never replaces them with
  `*`. Malformed JSON, non-string entries and non-trailing wildcard patterns
  stop this historical migration; repair the indicated group before retrying.
  Diagnostics contain group IDs, without model names or credentials. Current
  runtime policies support `*` at any position; that does not change migration
  262's one-time validation. See [model admission](../../docs/protocols/OPENAI_RESPONSES.md).
- **Access logs (263):** an installation with pre-existing user rows preserves
  explicit `persist_access_logs` and receives `true` only when that field is
  missing. Fresh databases keep the application default `false`. Unrelated
  runtime-log fields are preserved; malformed configuration needs repair.
  This switch does not disable required security-audit exception logs.
- **Platforms and quotas (261, 266, 267, 273, 277):** platform constraints retain the
  full Plus platform set, including MiniMax, OpenCode and TypeSafe. Migration
  267 removes quota rows whose daily, weekly and monthly limits are all NULL;
  those rows are unlimited. Migration 273 expands both quota and composite
  target constraints without removing existing platforms. Migration 277 adds
  StepFun to those constraints and the legacy probe-provider constraints.
- **Usage and payments (269, 270, 274):** rollout budget units remain a reserved
  usage dimension; affiliate `operation_id` supports idempotent ledger writes.
  Historical payment orders receive `bonus_amount=0`. See [payment behavior](../../docs/PAYMENT.md).
- **Authentication caches:** password-reset links stored in the previous
  plaintext form are rejected; users request new links. Verification codes
  carry forward legacy attempt counters: four attempts permit at most one
  more comparison; five or more permit none. See [authentication](../../docs/AUTHENTICATION.md).

For explicit upstream URL allowlists, add `api.minimax.io` for the international
MiniMax site (`api.minimaxi.com` for China); new defaults do not merge into
existing explicit lists. The system-log cleanup fallback
`ops.cleanup.system_log_retention_days` is 30 and must be positive when cleanup
is enabled; runtime ops settings can override it. See the maintained
[deployment configuration](../../deploy/config.example.yaml).

Runner implementation:
`backend/internal/repository/migrations_runner.go`.

## Local security audit error attribution

Migration 279 corrects reliably identifiable historical local 403 refusals to
request/client attribution with their exact policy or prompt-guard code.
Malformed, ambiguous and provider records remain unchanged. It preserves
bodies, timestamps, business-limit flags and unknown timing and is safe to repeat.
The runtime uses trusted decisions for new records. See
[error diagnostics](../../docs/ERROR_REQUEST_DIAGNOSTICS.md).

## Retired Grok cache control

Migration 280 removes `grok_client_tool_cache_enabled` only from Grok account
extra objects. Credentials, unrelated extras, foreign-platform rows and
non-object historical values are preserved. The retired switch no longer grants
hosted search tools or changes cache routing. See [Grok](../../docs/providers/GROK.md#cache-and-tool-declarations).

## Codex native API-key identity and manual versions

Migration `290_codex_native_identity_and_manual_versions.sql` removes the retired
Codex synchronization settings and the `openai:apikey` default-family mapping.
Foreign account identity candidates are discarded atomically; credential-owner
UA, explicit version pins, valid Codex selections, upstream supplier mappings
and every unrelated provider setting remain intact. Runtime ignores stale
synchronization values and rejects foreign API-key families before cleanup.

Migrations 291–293 align the [official agent baselines](../../docs/OFFICIAL_AGENT_BASELINES.md):
Grok API-key native identity, DeepSeek anonymous Harness owner UUIDs, and removal
of linked ZCode copied project secrets in favor of memory-only PAT issuance.
Manual API keys and valid native identity pins are preserved.

Migration `294_outbound_identity_ids.sql` persists official-agent request-state
identifiers by namespace and irreversible owner-scope digest. Both independently
deployed 295 migrations retain their original identities as described above;
neither existing SQL file is renamed to resolve the historical prefix collision.

### Codex observation ownership (296)

Weekly reset observations retain a principal/proxy baseline generation and the
exact credential generation for pending corroboration. Queued follow-reset
events retain their verified principal/proxy generation (or the exact grant
when the principal is unknown) and are skipped
when that upstream principal or proxy no longer owns the source account. Legacy empty generations
cannot authorize a reset. Ordinary token rotation preserves a known principal's
baseline, while pending samples cannot corroborate across rotating grants.

### Provider capability records (297–298)

`297_provider_files.sql` adds operational metadata, authorization scope,
idempotency and cleanup leases for the supported DeepSeek/MiniMax Files
profiles. It does not store original bytes or plaintext provider credentials.
See [Files](../../docs/providers/FILES.md) for the supported lifecycle and
explicitly unsupported combinations.

`298_zhipu_offpeak_tickets.sql` stores admission generations, fenced operation
leases, per-request leases and durable settlement intent/ACK. Minimal owner
snapshots are AEAD-encrypted with a dedicated external keyring when persistence
is enabled. Account deletion cannot cascade away outstanding settlement intent.
The rows contain no prompt or model response. See
[ZCode recovery](../../docs/providers/ZHIPU.md#durable-off-peak-recovery) for
configuration, key rotation, retention and the default process-local mode.

### Optional Composite conversion (306)

`306_api_key_composite_conversion.sql` adds `api_keys.conversion_enabled`,
defaulting to false for both existing and new keys. Previously saved client and
endpoint preferences remain native access until the owner explicitly enables
conversion. See [Composite groups](../../docs/COMPOSITE_GROUPS.md).

### Ollama Cloud channel monitors (326)

Migration 326 extends the provider checks for channel monitors and templates
to permit `ollama_cloud` while retaining existing platforms including StepFun.
Apply it before saving Ollama Cloud monitors. No account rewrite is required.

### Batch image dispatch evidence (329)

`329_batch_image_outbound_metadata.sql` adds a nullable
`batch_image_jobs.outbound_metadata` JSONB column with no default and no
backfill. It accepts SQL NULL or a `native/gateway_send` object, matching the
`usage_logs.outbound_metadata` whitelist. The snapshot is written only when the
final batch creation request is dispatched and is copied into settlement usage
rows; legacy jobs and auxiliary upload/status requests keep NULL.

### 8K image usage constraint (330)

`330_allow_8k_image_usage.sql` (renumbered from upstream `254`) replaces the
`usage_logs_image_billing_size_check` constraint so `image_size` accepts `8K`
alongside `1K`, `2K`, `4K` and `mixed`, while preserving the existing video
exemptions. The constraint is added `NOT VALID`; existing rows are not rewritten
and new writes are validated. Apply it with the 8K pricing release before
recording 8K image usage.

The immutable SQL comment in migration 330 refers to upstream pricing migration
`253`; its Plus counterpart is `328_group_image_price_8k.sql`. It is not a
reference to Plus migration 253.
