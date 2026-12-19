Sub2API Plus v0.2.30+custom.001

## Highlights

- Administrators can review the effective scope of usage cleanup before confirming. Selecting all request types clears inherited stream filters.
- Composite keys can be imported into CC Switch for Claude Code, Codex over HTTP and Gemini CLI.
- Provider discovery and quota handling improve for Cline, Gemini, Antigravity, Kimi and Zhipu. OpenAI and Anthropic API-key connection tests use their official request formats on the official hosts.

## Fixed

- Codex now keeps tool declaration and reference IDs intact over WebSocket, including HTTP upgrades. HTTP fallback converts both IDs together. Existing developer guidance prevents duplicate default prompts.
- Chat and Responses conversion preserves refusals and filtering outcomes. Interrupted Messages streams report an error to connected clients. Client disconnects preserve late usage without penalizing the upstream for a stalled drain.
- In-band scheduling rules check the credential that served the request before applying a cooldown. Official Cline discovery can use recommended models when the primary list is empty.
- Account selection preserves sticky sessions when a candidate loses transport support. Cache billing follows the final serving account and balance notifications use the committed deduction.
- Antigravity preserves repeated billing markers after the first and orders merged schema requirements consistently.
- Payment result titles stay neutral while the outcome loads. Leaving the key usage page cancels pending animations.

## Compatibility and migration

- Application `0.2.30+custom.001`, Git tag `v0.2.30+custom.001`, GHCR image `ghcr.io/luckykuang/sub2api-plus:v0.2.30-custom.001`.
- No database migration or deployment configuration change is required. Existing disconnect limits and the manually pinned Codex 0.177.4 identity remain in place.

## Known issues

- The upstream video features are deferred. Composite Codex imports support HTTP only.
- Standalone navigation is covered by manifest tests. iOS home-screen navigation has not been verified on a physical device.

## Upstream baseline

Official release: v0.2.30
Official commit: bbdd6de93857a7c3c1a678488f9a963ba4406896
