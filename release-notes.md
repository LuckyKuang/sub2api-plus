Sub2API Plus v0.2.32+custom.003

## Highlights

- Upgrades the manually reviewed Codex CLI and compiled default outbound identity from 0.177.4 to 0.180.0, including the managed executable manifest, model catalog release, Vue/React default versions and TLS/HTTP2 baseline.
- Keeps existing `client_metadata.originator` values coherent with the final outbound identity on HTTP and WebSocket paths, while confining the new WS client-session attribution field to trusted official turns.
- Passes the resolved Originator to managed CLI processes through `CODEX_INTERNAL_ORIGINATOR_OVERRIDE`, preserving credential-owner, global and compiled-default precedence.

## Changed

- Updates the four-platform Codex CLI archives and binary digests, reviewed model catalog tag, defaults, tests, documentation and frontend unit-parity crosswalk.
- Adds managed `--ephemeral` aggregation and zero-usage validation and disables `statsig_gates` in managed task configuration.
- Recaptures the Codex 0.180.0 TLS and HTTP/2 baseline and regenerates the profile and header-order data.

## Fixed

- Inherited WS turn metadata no longer carries previous sampling UUIDs or predecessor response references across frames or accounts.
- Existing body turn metadata is preserved instead of being overwritten by a shorter header value.

## Compatibility and migration

- Application `0.2.32+custom.003`, Git tag `v0.2.32+custom.003`, GHCR image `ghcr.io/luckykuang/sub2api-plus:v0.2.32-custom.003`.
- No database migration is included.
- Existing administrator Codex version overrides continue to take precedence; only the compiled default identity advances to 0.180.0. Managed task execution still requires the reviewed 0.180.0 CLI to be installed.

## Known issues

None.

## Upstream baseline

Official release: v0.2.32
Official commit: 998890b2d8841464191cea06a297b27d39adb2f6
