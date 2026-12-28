Sub2API Plus v0.2.33+custom.001

## Highlights

- Selectively integrate official v0.2.33 across all seven provider families while retaining Plus identity precedence, canonical ingress auditing, strict credential-owner isolation and frozen billing.
- Improve pre-output streaming failover, account-bound history recovery, Grok compact v2, signed Claude reasoning, audio conversion and Gemini/Antigravity grounding, signatures and usage accounting.
- Add password-reset frontend URL allowlists, configurable account numeric inputs, Persistent reasoning-effort display and reliable payment fulfillment tracking.

## Fixed

- Reject refunds above the remaining credited amount before changing balances, orders or refund state.
- Clamp accepted currency-tolerance discrepancies to the credited remainder so the balance clawback cannot exceed it.
- Prevent a stale Claude usage query or its singleflight waiters from clearing a newer rate-limit generation.
- Keep PAID/RECHARGING payment results polling through transient lookup failures; refresh the correct balance or subscription only after fulfillment.
- Preserve the signed checkout's order ID for React polling fallback and isolate recovery state and late responses across result-route changes; distinguish signed and anonymous response types in both clients.
- Correct reviewed payment case parity and document existing subscription fulfillment and isolated legacy CNY defaults.
- Pass optional frontend-origin lists through every Compose deployment without shadowing YAML when unset.
- Expose the new first-output switch budget, Alpha Search limits and trusted request-filtered relay list as optional Compose overrides without shadowing YAML.
- Make Windows release finalization resumable across the required commit/push/WSL-pull boundary, without host-side validation or duplicate commits.
- Update the React translation runtime/compiler and stale transitive dependency overrides to patched versions rather than suppressing dependency alerts.
- Retain direct Images safety-refusal evidence without adding violations or penalties; dependency failures log only safe, correlated metadata.
- Keep GitHub and registry credentials on the workflow host; validate source-bound offline provenance, pricing and OCI evidence in credential-free containers before host-only publication.

- React account quota-count revocation now immediately disables scheduling for the confirmed credential owner instead of waiting for a list refresh.
- React error-log queries preserve the default rolling 24-hour window and forward model/account/group filters; explicit date selection remains day-bounded.

## Compatibility and migration

- Migration 330 extends image-usage validation to 8K. Use the normal forward-only database migration flow; back up the database before upgrading.
- Non-image upstream safety refusals now participate in violation counting by default. Review the existing exclusion setting if that policy is not desired; image_safety remains evidence-only.
- Standalone /alpha/search defaults to a per-process, per-user concurrency limit of 3 with a 15-second bounded wait; 0 disables the dedicated limit. General Plus admission boundaries remain unchanged.
- Password-reset frontend origins must match the configured allowlist. A persisted empty list explicitly overrides deployment defaults.
- Antigravity streaming request bodies use gzip. Its manually pinned identity remains antigravity/hub/2.23.0 linux/amd64; upstream dynamic identity/version changes and automatic Codex synchronization are not imported.
- New groups retain platform-default model candidates until accounts are bound. Existing Plus provider identity and tenant/session isolation contracts are unchanged.

## Known issues

- Process-level blue-green hot reload, the video_read relay and upstream pre-creation account-model expansion remain intentionally excluded.
- Upstream first-output retries can cause additional provider usage; keep the default switch budget unless that trade-off is acceptable.

## Upstream baseline

Official release: v0.2.33
Official commit: efc24fdc0bc22376cb0c5652960c4637269155b9
