Sub2API Plus v0.2.32+custom.001

## Highlights

- Selectively imports the reviewed official v0.2.30 → v0.2.32 delta (48 of 70 non-merge commits) with Plus contracts taking precedence.
- Updates Kimi, Zhipu and MiniMax model catalogs and fallback prices, adds MiniMax mainland M Plan quota probing and `api.minimax.cn` egress support, clamps DeepSeek Bailian-hosted temperature, and repairs Grok reasoning items.
- Adds Claude Opus/Sonnet 5.6 and Bedrock 5.6 model pricing, SearchApi web search, System One/TypeSafe `allowed_models` decoupling, Responses header cache-key fallback and channel-aware model catalogs.

## Changed

- The OpenAI Responses header cache key is derived from explicit session headers, scoped by API key and credential owner, while preserving the official `session-id` wire spelling.
- Model catalogs respect channel pricing restrictions and group allowlists; Composite catalog routing aligns its platform scope with request routing.
- Token-priced image generation separates independent image charges from text charges while preserving peak-rate and frozen-price rules.
- Frontend overrides `parse5` to `>=8.1.1` (GHSA-wp8c-jm64-5g84) and regenerates `pnpm-lock.yaml`.

## Fixed

- Sticky-session writeback now rolls back tentative bindings when a request fails before serving and refreshes TTL only after a successful forward, retaining Plus credential-owner semantics.
- Anthropic passthrough streaming handles in-band SSE errors with failover-before-commit, error-policy side effects and Plus timing/drain accounting.
- MiniMax mainland M Plan recognizes official endpoints and used percentages; DeepSeek Bailian temperature is bounded to `[0, 1.99]`; Grok reasoning inputs keep valid summary arrays.

## Deferred upstream scope

- Upstream risk-control/Claude Safeguard extraction, evidence handling and session-block changes.
- Gemini Interactions API, Nano Banana 3 and 8K image pricing (upstream migration 253 is not imported).
- OpenAI deterministic SSE 400 classification, Codex OAuth `max_output_tokens` retries and revoked-OAuth account-status changes.
- Async image terminal-state idempotency refactor, `grok_media` claimed-video billing and account connection-test visible-text probes.
- Claude OAuth third-party marker filtering, pagination lower-bound, subscription-progress and simple-mode sidebar UI changes.
- `video_read` relay and process-level blue-green hot reload remain excluded. Upstream automatic Codex version synchronization remains excluded; Codex stays manually pinned at `rust-v0.177.4`.

## Compatibility and migration

- Application `0.2.32+custom.001`, Git tag `v0.2.32+custom.001`, GHCR image `ghcr.io/luckykuang/sub2api-plus:v0.2.32-custom.001`.
- No SQL migration, Ent or Wire regeneration is included. Deploy examples add `image_task_result_ttl_seconds` and the `api.minimax.cn` egress allowlist entry.
- Existing deployment configuration and the manually pinned Codex 0.177.4 identity remain in place.

## Known issues

- Deferred upstream clusters listed above remain outside this baseline.
- Full seven-provider validation, frontend typecheck/Vitest and release validation must be completed before publication.

## Upstream baseline

Official release: v0.2.32
Official commit: 998890b2d8841464191cea06a297b27d39adb2f6
