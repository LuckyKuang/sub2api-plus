Sub2API Plus v0.2.29+custom.001

## Highlights

- Imports upstream v0.2.28 and v0.2.29, including GPT-6.3 Astra, per-window quotas, Composite account pools, Ollama Cloud, Gemini streaming and payment fixes.
- Manually updates the default OpenAI outbound identity, catalog and managed Codex CLI to 0.177.3. Authenticated official Responses requests use the credential owner's mapped installation ID.
- Keeps explicit account and global identity pins, pre-admission auditing, frozen prices and measured usage.

## Compatibility and migration

- Candidate application version `0.2.29+custom.001`, Git tag `v0.2.29+custom.001`, GHCR image tag `v0.2.29-custom.001`.
- Apply migration 326 for Ollama Cloud channel monitor and template support. Install the updated managed CLI explicitly. Existing API keys and custom relay addresses remain configured.
- Upstream gzip and simple-mode group isolation are opt-in. Shared OpenAI overload remains request-scoped; saturated concurrency rejects immediately.

## Known issues

- Model visibility does not guarantee entitlement. Ollama Cloud Responses is stateless; use full history where native continuation is unavailable.
- Local verification uses isolated fixtures and the official executable, without live supplier credentials.

## Upstream baseline

Official release: v0.2.29
Official commit: b0d97176144fddc6e860a011bb43e10397650165
