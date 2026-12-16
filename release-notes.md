Sub2API Plus v0.2.29+custom.002

## Highlights

- Fixes client-disconnect risk settings reads being canceled by the inbound request context, preserving consecutive-disconnect enforcement and removing false `context canceled` warnings.
- Adds regression coverage for canceled request contexts, bounded settings reads, safe defaults on repository failure, and cache invalidation during finalization.

## Compatibility and migration

- Candidate application version `0.2.29+custom.002`, Git tag `v0.2.29+custom.002`, GHCR image tag `v0.2.29-custom.002`.
- No database migration is required. Existing API keys, accounts, groups, and relay configuration remain unchanged.

## Known issues

- None.

## Upstream baseline

Official release: v0.2.29
Official commit: b0d97176144fddc6e860a011bb43e10397650165
