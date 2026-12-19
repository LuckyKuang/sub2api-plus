# Antigravity

Sub2API Plus supports authorized Antigravity accounts for Claude and Gemini
traffic.

Outbound UA and client versions are managed in **System Settings → Outbound
identity**. Native OAuth retains the Antigravity preset; upstream accounts may
select another preset. See [outbound identity](../OUTBOUND_IDENTITY.md) for
inheritance, existing-setting defaults, and OAuth/probe coverage.

## OAuth and privacy identity

Code exchange and refresh-token validation select one global native Antigravity
identity before the first provider request. Token, user/project discovery and
privacy set/verify calls keep that snapshot through the operation; a later
operation observes new settings. Account refreshes use the credential-owning
account's configured identity. The `loadCodeAssist` request body's
`metadata.ideVersion` matches the selected Antigravity UA version.

The compiled UA is `antigravity/hub/2.23.0 linux/amd64`. The privacy endpoints
`/v1internal:setUserSettings` and `/v1internal:fetchUserInfo` on
`daily-cloudcode-pa.googleapis.com` also send the trusted SDK declaration
`X-Goog-Api-Client: gl-node/22.21.1`. It is independent of the CLI version and is
preserved when identity is reapplied at send time. Client version changes retain
the chosen source and system fingerprint as well as this SDK pin.

This header belongs only to those two privacy requests. Other requests keep the
base preset's declarations. Generic header overrides cannot provide or replace
it. See the [source-priority matrix](../OUTBOUND_IDENTITY.md#presets-and-default-mappings)
for account, global and environment/compiled fallback behavior.

## Dedicated Endpoints

When a request-instruction plugin matches, OAuth forwarding places its text
after the managed identity prefix and before the client system instructions.
An Anthropic-compatible `upstream` account uses the Anthropic `system` slot.

| Endpoint | Models |
| --- | --- |
| `/antigravity/v1/messages` | Claude |
| `/antigravity/v1beta/` | Gemini |

Gemini native SSE passthrough rewrites each upstream `data:` line as a complete
event (`data: ...\n\n`) and does not forward the following blank separator line.
Forwarding that extra newline produced `\n\n\n` between events. The Antigravity
CLI's google-genai Go SDK splits on `\n\n`, so the extra newline stuck to the
next event as a `\ndata` prefix and failed with `invalid stream chunk`.

For Claude Code-style clients:

```bash
export ANTHROPIC_BASE_URL="https://your-sub2api.example.com/antigravity"
export ANTHROPIC_AUTH_TOKEN="sk-your-sub2api-key"
```

## Hybrid Scheduling

When hybrid scheduling is enabled, the general `/v1/messages` and `/v1beta/`
routes can also select Antigravity accounts.

Anthropic Claude and Antigravity Claude must not be mixed in the same
conversation context. Use separate groups to isolate them.

`MODEL_CAPACITY_EXHAUSTED` is shared across accounts for the same model. The
gateway returns the upstream 503 immediately: it does not retry the same
account, switch accounts, or mark the model rate-limited. Ordinary
`RATE_LIMIT_EXCEEDED` waits or account switches are unchanged.

The v0.2.21 sync keeps Pro Argon quota cooldowns isolated from other Gemini
models. Tool-result images follow consecutive functionResponse parts rather
than splitting their required sequence. Retry handling retains the captured
credential owner, proxy binding, configured limits and canonical ingress audit.
Forced quota refresh remains scoped to the authorized target account.

Gemini schema composition preserves existing `required` names in their original
order and appends only new names from `allOf` once in sorted order, including
when the parent has no `required` list. Antigravity removes at most one leading
Claude billing marker per system block during identity handling. Tier suffixes
`-minimal`, `-low`, `-medium`, `-high`, `-xhigh`, `-max` and `-tiered` are recognized
case-insensitively for variant handling. A response that reports the exact base
model for a sent tier variant is not a model mismatch; a different tier, family
or a suffixed response to a bare request remains distinct. Historical usage rows
use the same audit-only equivalence without changing automatic tier selection or
repricing records.

For Chat/Responses compatibility streams, a keepalive may commit HTTP 200
before the provider produces content. If that stream ends or reaches the
pre-content timeout without content, the gateway cannot fail over within the
committed response. It atomically removes this session's sticky binding only
when it still names the failed account, so the client's retry can be scheduled
again. A concurrent replacement binding remains intact; the account receives
no cooldown or exclusion from this release, and other sessions are unaffected.
Missing bindings and cache errors do not trigger an unconditional deletion.

Manual quota refresh freezes the selected credential owner and its proxy before
network access. A configured missing or invalid proxy fails before cache lookup
or any direct request. Usage cache and concurrent refresh sharing are bound to
the complete credential/proxy generation, so a late response for an old grant
cannot be returned for a replacement grant. Cached countdowns are recalculated
on a private progress value.

Only a fresh, successful, non-forbidden quota response may clear a recoverable
account error. Recovery atomically compares the saved credentials, platform,
account type, complete proxy route and exact observed error; a concurrent token
rotation, proxy repair or newer error prevents the write. The scheduler outbox
commits with that write, while scheduling flags and cooldowns remain unchanged.
Cache hits, degraded responses and scoped admin reads never recover an account.
