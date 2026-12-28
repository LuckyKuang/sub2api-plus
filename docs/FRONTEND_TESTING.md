# Frontend Testing

## Test design

Every changed behavior enumerates success, failure, boundary and required or
forbidden side effects before implementation. Expected values come from the
approved requirement or authoritative protocol, never from the code under test.
Defect regressions must detect the original incorrect behavior.

## Layers

- Unit: pure logic, contracts, storage migration, cancellation and lifecycle.
- Component: React Testing Library behavior, keyboard, focus and state coverage.
- Integration: real API adapters with controlled fixtures and observable request
  and side-effect assertions.
- Browser: Playwright routes, layout geometry, overlays, realtime, payment
  sandboxes, files, clipboard and plugin bridges.
- Performance: cold and route-level bundle budgets, 10,000-row table scrolling,
  memory and payment SDK lazy loading.
- Security: Markdown/HTML sanitization, iframe sandbox, callback source/origin,
  credential handling and audit side-effect ordering.

## Container rule

All lint, typecheck, test, build, policy and browser validation runs in the
repository's Colima/Docker validation environment. Host execution is forbidden.
One-shot containers and writable snapshots are removed after every attempt;
only the deterministic current validation image and dependency-cache generation
are retained.

## Dependency maintenance

Review the production manifest and lockfile when shared dependency security
fixes land. This includes jsdom's `ws` and `parse5` transitives: the frontend
overrides vulnerable releases and runs an all-dependency `pnpm audit`, not only
a production-dependency audit. The same rule covers
[semver range-parser ReDoS](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)
in the lint toolchain. See the
[ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) and
[parse5 advisory](https://github.com/advisories/GHSA-wp8c-jm64-5g84).
The i18next 26 runtime uses `initAsync` in
place of the removed `initImmediate` option; existing runtime-message, locale
switching, pluralization and fallback cases remain required after upgrades.
See the [i18next advisory](https://github.com/advisories/GHSA-6jcc-5g8w-32mx)
and [upstream migration guide](https://www.i18next.com/misc/migration-guide).

## Frontend commands

The production frontend is `frontend/`; it builds to
`backend/internal/web/dist` and provides the unit, coverage, browser and layout
scripts. Run these only inside the validation container after a frozen install:

```bash
pnpm --dir frontend install --frozen-lockfile --config.confirmModulesPurge=false
pnpm --dir frontend run lint:check
pnpm --dir frontend run typecheck
pnpm --dir frontend run test:coverage
pnpm --dir frontend run check:i18n
pnpm --dir frontend run build
pnpm --dir frontend run test:e2e
pnpm --dir frontend run test:layout
```

Full validation runs V8 coverage for the production tree. Focused source
changes keep using `vitest related` without coverage. The tree enforces the
migration 80% target for statements, branches, functions and lines.

Local Playwright home and routing checks provide a public configuration fixture
when there is no external server. Separate cases exercise a failed configuration
request. Check the default login destination, unchanged guest 404 URL and
invalid reset flow with no password input or write. Configured external smoke
targets retain their own settings outside the explicit failure cases.

The seven-provider frontend gate runs the required React component and
integration scenarios directly:

```bash
python3 tools/check_seven_provider_frontend.py
```

## Historical unit migration evidence

The Vue/React unit comparison crosswalk, expanded case lists and comparator
scripts are archived under
[`frontend-migration/historical/`](frontend-migration/historical/) and
[`frontend-migration/unit-comparison-20261215.md`](frontend-migration/unit-comparison-20261215.md).
They document the pre-cutover migration review and are not active validation
entrypoints.

## Route appearance smoke check

With a production build served at a local origin reachable from the validation
container, run this from the repository root inside that container:

```bash
node frontend/scripts/checkRouteAppearance.mjs http://127.0.0.1:8080
node frontend/scripts/checkAdminInteractions.mjs http://127.0.0.1:8080
```

The script reads the route inventory in `frontend/scripts/route-inventory.md`.
Each of its 87 entries runs in Chromium with a fresh profile across the full
cross-product of Chinese and English, light and dark, and 375 px and 1440 px
widths (696 renders). It checks the destination, non-empty content, canvas
color, horizontal overflow, browser errors and leaked translation keys.
Synthetic profiles and controlled API failures exercise error rendering.
External requests and WebSockets are blocked. The layout tests add populated
user records, theme persistence, locale menus, public settings and access
guards.

The interaction check exercises four independent combinations of English,
Chinese, light and dark with a synthetic administrator. It clicks through the
moderation dialog, verifies appearance preview rollback and retained drafts
when changing tabs, opens the account editor, and switches audit views. It
exercises user, group and account rows at desktop/tablet/mobile widths,
including fixed-column clipping, action menus, mobile filters and absent
versus zero charges. It also opens an available-channel card with two synthetic
quotes, checks the effective price range and focus restoration, switches to
list mode and opens the same model at 375 px. Layout changes must not trigger a
second directory read. On the usage page it verifies that opening and
dismissing the nested calendar at 375 px preserves focus and the original
query. Applying a new preset on desktop must perform one new read using the
selected dates. An incomplete template list, TLS profile list or event response
must produce a local error while the rest of the page remains usable. It fails
on unexpected writes or browser errors.

These checks do not certify pixel parity or successful live account flows.
`src/router/__tests__/secondaryMenuInventory.spec.ts` separately locks the
40-page release scope: 26 admin pages, 12 user pages and both Model Plaza
contexts.

The acceptance matrix is preserved at
[`frontend-migration/acceptance-matrix.md`](frontend-migration/acceptance-matrix.md).
A file-count match or passing unit suite alone does not establish product parity.
