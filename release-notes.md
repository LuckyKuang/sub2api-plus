Sub2API Plus v0.2.32+custom.002

## Highlights

- Ships the React frontend alongside the existing Vue SPA in one binary. Vue remains the default; administrators can switch the default or set a per-browser preference, with same-origin runtime switching between the two bundles.
- Displays group-specific balances on Redeem, Profile and Dashboard, including per-batch expiry times and permanent balances, and emphasizes approaching expiry dates in both themes.
- Allows group-bound API keys with zero general balance to use their group balance, including fixed-charge reservations, and exposes group balances in the read-only admin support view.
- Enforces requirement-derived business-scenario unit tests and forbids reverse-inferred or fake-green tests in repository rules and validation.

## Changed

- Adds the React application, dual-SPA embed/static routing, admin frontend preference APIs, frontend-flavor settings and synchronized build output in the root and deploy Dockerfiles.
- Adds shared group-balance components and translations for both frontends, with expiry labels in Chinese and English.
- Aligns Vue and React behavior for OAuth session establishment, settings, monitoring, payment and support flows, and refreshes the unit-parity crosswalk and migration inventory.
- Updates release validation documentation and generated install, rollback and image examples for the custom.002 release.

## Fixed

- Group-bound API keys no longer fail with insufficient balance when their group has usable funds.
- Fixed-charge billing reserves and settles group balance before general balance instead of ignoring group funds.
- Read-only admin support requests can load group balances through the support route and personal-read allowlist.
- Quality inspection now selects choice answers from the question options.
- React OAuth session establishment no longer replaces a newer session, and React restart probes stop on unmount.
- Removes the unused `zod` dependency from the React production audit and fixes layout-preview server startup.

## Compatibility and migration

- Application `0.2.32+custom.002`, Git tag `v0.2.32+custom.002`, GHCR image `ghcr.io/luckykuang/sub2api-plus:v0.2.32-custom.002`.
- No database migration is included. The Vue frontend remains the default unless an administrator changes the default or a browser preference.
- Existing deployment configuration and the manually pinned Codex 0.177.4 identity remain in place.

## Known issues

- React layout and parity suites remain narrower than the full Vue suite; both frontends continue to receive focused regression coverage.
- iOS home-screen navigation has not been verified on a physical device.

## Upstream baseline

Official release: v0.2.32
Official commit: 998890b2d8841464191cea06a297b27d39adb2f6
