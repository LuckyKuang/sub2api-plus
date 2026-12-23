Sub2API Plus v0.2.32+custom.001

## Highlights

- Selectively imports all 70 reviewed official v0.2.30 → v0.2.32 non-merge commits with Plus contracts taking precedence.
- Updates Kimi, Zhipu and MiniMax model catalogs and fallback prices, adds MiniMax mainland M Plan quota probing and `api.minimax.cn` egress support, clamps DeepSeek Bailian-hosted temperature, and repairs Grok reasoning items.
- Adds Claude Opus/Sonnet 5.6 and Bedrock 5.6 model pricing, SearchApi web search, System One/TypeSafe `allowed_models` decoupling, Responses header cache-key fallback and channel-aware model catalogs.
- Integrates Gemini Interactions API, Nano Banana 3 and 8K image pricing with migration `328_group_image_price_8k.sql` and regenerated Ent code.
- Adapts risk-control and Claude Safeguard prompt evidence, session blocking and upstream safety-rejection accounting onto Plus canonical audit extraction and ingress-audit ordering.

## Changed

- The OpenAI Responses header cache key is derived from explicit session headers, scoped by API key and credential owner, while preserving the official `session-id` wire spelling.
- Model catalogs respect channel pricing restrictions and group allowlists; Composite catalog routing aligns its platform scope with request routing.
- Token-priced image generation separates independent image charges from text charges while preserving peak-rate and frozen-price rules.
- Frontend overrides `parse5` to `>=8.1.1` (GHSA-wp8c-jm64-5g84), upgrades Axios to `^1.23.0` (fixing GHSA-6746-99mh-37fc and related advisories), and regenerates `pnpm-lock.yaml`.
- Usage pagination labels lookahead totals as lower bounds; subscription progress is computed from the normalized snapshot; simple-mode sidebar honors channel visibility flags.

## Fixed

- Sticky-session writeback now rolls back tentative bindings when a request fails before serving and refreshes TTL only after a successful forward, retaining Plus credential-owner semantics.
- Anthropic passthrough streaming handles in-band SSE errors with failover-before-commit, error-policy side effects and Plus timing/drain accounting.
- MiniMax mainland M Plan recognizes official endpoints and used percentages; DeepSeek Bailian temperature is bounded to `[0, 1.99]`; Grok reasoning inputs keep valid summary arrays.
- Deterministic SSE client errors are classified as HTTP 400 request-scoped failures without penalizing healthy OpenAI accounts; Codex OAuth preserves `max_output_tokens` and retries rejected fields boundedly.
- Revoked OAuth quota refresh reports revoked credentials with owner fencing; asynchronous image tasks persist terminal history across cache outages and apply terminal-state idempotency.
- Claude OAuth sanitizes third-party client markers; account connection probes require visible text in Responses and Chat paths; `grok_media` preserves claimed video billing across queue overflow and timeout.

## Deferred upstream scope

- Process-level blue-green hot reload and graceful multi-process reload remain deferred.
- OpenAI `video_read` relay remains deferred in line with the existing video PR exclusion.
- Upstream automatic Codex version synchronization remains excluded; Codex stays manually pinned at `rust-v0.177.4`.

## Compatibility and migration

- Application `0.2.32+custom.001`, Git tag `v0.2.32+custom.001`, GHCR image `ghcr.io/luckykuang/sub2api-plus:v0.2.32-custom.001`.
- Migration `328_group_image_price_8k.sql` adds group 8K image pricing; Ent code is regenerated. Deploy examples add `image_task_result_ttl_seconds` and the `api.minimax.cn` egress allowlist entry.
- Existing deployment configuration and the manually pinned Codex 0.177.4 identity remain in place.

## Known issues

- Deferred upstream clusters listed above remain outside this baseline.

## Upstream baseline

Official release: v0.2.32
Official commit: 998890b2d8841464191cea06a297b27d39adb2f6
