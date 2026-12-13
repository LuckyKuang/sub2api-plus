# Ollama Cloud

Use an API-key account with platform `ollama_cloud`. Adaptive routing selects
Chat Completions, stateless Responses or Anthropic Messages according to the
inbound protocol. Pinning a protocol restricts routing. Custom relay URLs
remain explicit. The compatible outbound identity defaults to Codex; see
[Outbound identity](../OUTBOUND_IDENTITY.md).

Set a model mapping, or define the outbound list in `extra.allowed_models`.
Each target must have a system token price. A channel-only price does not
satisfy account admission. A literal tagged SKU wins over its base name;
the registered cloud spelling (for example, `gpt-oss:120b-cloud`) resolves
to the same size (`gpt-oss:120b`), never a different tag. The
[platform fallback](../CHANNEL_PRICING.md) is disabled by default. Preflight
honors explicit group and channel prices and rejects an unresolved price with
HTTP 400 before upstream I/O. If pricing fails at settlement, the gateway
returns a pricing error without charging or recording a free request.
Hosted aliases settle against the actual target. Unpriced Claude aliases are
not evidence of a Claude charge.

Legacy mode reports five-hour and seven-day windows. Credits mode uses a
monthly credit balance. Monitoring uses the OpenAI-compatible Chat endpoint.
Quota refresh is limited to eligible official accounts and is independent of
inference routing. Changing mode does not rewrite custom relay endpoints.
