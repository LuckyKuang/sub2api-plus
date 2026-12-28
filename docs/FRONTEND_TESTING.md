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

Review both package manifests and lockfiles when shared dependency security
fixes land: the React tree must not retain older vulnerable overrides merely
because Vue has already upgraded. This includes jsdom's `ws` and `parse5`
transitives: both trees override vulnerable releases and run an all-dependency
`pnpm audit`, not only a production-dependency audit. The same rule covers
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

The production frontend is `frontend-react/`; it builds to
`backend/internal/web/dist` and provides the unit, coverage, browser and layout
scripts. The legacy `frontend/` Vue tree is retained only as frozen migration
reference until stage 3; full validation keeps its reference suites until that
removal. Run these only inside the validation container after a frozen install:

```bash
pnpm --dir frontend-react install --frozen-lockfile --config.confirmModulesPurge=false
pnpm --dir frontend-react run lint:check
pnpm --dir frontend-react run typecheck
pnpm --dir frontend-react run test:coverage
pnpm --dir frontend-react run check:i18n
pnpm --dir frontend-react run build
pnpm --dir frontend-react run test:e2e
pnpm --dir frontend-react run test:layout
```

Full validation runs V8 coverage for both the production tree and the frozen
Vue reference. Focused source changes keep using `vitest related` without
coverage. Both trees enforce the migration 80% target for statements, branches,
functions and lines.

Local Playwright home and routing checks provide a public configuration fixture
when there is no external server. Separate cases exercise a failed configuration
request. Check the default login destination, unchanged guest 404 URL and
invalid reset flow with no password input or write. Configured external smoke
targets retain their own settings outside the explicit failure cases.

## Unit migration inventory

Inside the validation container, install each frontend from its own frozen
lockfile, then collect expanded Vue titles and run the React suite. Use the
repository root and disposable paths; the JSON reporter can contain fixture
details and is not a repository artifact.

```bash
pnpm --dir frontend exec vitest list --json=/tmp/vue-cases.json --maxWorkers=3
pnpm --dir frontend-react run test:run --maxWorkers=3 --reporter=default --reporter=json --outputFile.json=/tmp/react-results.json
node frontend-react/scripts/unitParity.mjs /tmp/vue-cases.json /tmp/react-results.json > /tmp/unit-parity.json
```

The maintained `runUnitParity.mjs` launcher keeps the default reporter on the
console alongside its disposable JSON report so a failed suite remains diagnosable
after cleanup. Failure still stops the comparator and produces no parity proof.

The comparison uses a reviewed case-level crosswalk in `frontend-unit-crosswalk.json`.
Each expanded Vue case from a non-skipped manifest input must link to one or
more passing React cases, and every React case must be linked or explicitly
reviewed as additional coverage. Vue-only inputs explicitly marked `skipped`
in the manifest (for example the Vue network-guard harness) are excluded rather
than assigned fake React equivalents. The crosswalk
supports renamed, split, merged, and React-only scenarios; records the scenario,
reviewer, evidence, and both test-file SHA-256 hashes; and fails closed for missing,
duplicate, orphaned, stale, failed, skipped, or unreviewed cases. Title equality is
used only to bootstrap review candidates and never proves equal assertions.

Use `node frontend-react/scripts/unitParity.mjs --bootstrap-candidates ...` only
to generate unreviewed exact-title candidates. Bootstrap output is not acceptance
evidence. A changed source or target test file invalidates its review until the
crosswalk is regenerated and reapproved. Leave unstarted manifest groups pending;
use `in-progress` for an active owner task and mark entries `ported` only after
reviewing their behavior and evidence. See the
[December 15 route review](frontend-migration/route-comparison-20261215.md) and
[unit comparison](frontend-migration/unit-comparison-20261215.md) for historical
evidence and gaps.

## Compare live public data

For local side-by-side acceptance, both frontends must point to the **same**
backend. The local React static server forwards API and setup calls to the
Vue backend. Use the two container origins, not the validation container's
loopback interface. Production dual-SPA acceptance may instead use two browser
profiles on the same origin with different `sub2api_frontend` cookies. Keep the
backend and database running throughout the comparison. From the repository
root in the validation container:

```bash
node frontend-react/scripts/comparePublicBackend.mjs http://sub2api-vue:8080 http://sub2api-react
```

The check compares the complete public settings payload before opening 21
guest entry points in separate Chromium contexts, in Chinese and English,
light and dark. It compares the final path, title, rendered text, input count
and palette at 1440 px and checks overflow at 1440, 1024, 1023 and 375 px.
It reports field names and counts, never payload values. It permits same-origin
GETs only. A mismatch, blocked request or page error exits nonzero; restrictions
are counted separately because blocked callbacks and third-party resources
cannot establish an end-to-end result. An unavailable or different backend
stops comparison before rendering. This is not a pixel comparison.

Protected pages require independent normal sign-in on both origins or cookie
profiles with the same test account, scope, filters and time range. Do not copy
login state between origins or profiles. Live counters can change between reads;
record that separately from presentation differences. Never substitute the
fixtures below for this acceptance step.

## Route appearance smoke check

With a production build served at a local origin reachable from the validation
container, run this from the repository root inside that container:

```bash
node frontend-react/scripts/checkRouteAppearance.mjs http://sub2api-react
node frontend-react/scripts/checkAdminInteractions.mjs http://sub2api-react
```

The script reads the frozen route inventory in
`frontend-react/scripts/route-inventory.md`. Each of its 87 entries runs
in Chromium with a fresh profile across the full cross-product of Chinese and
English, light and dark, and 375 px and 1440 px widths (696 renders). It checks
the destination, non-empty content, canvas color, horizontal overflow, browser
errors and leaked translation keys. Synthetic profiles and controlled API
failures exercise error rendering. External requests and WebSockets are
blocked. The layout tests add populated user records, theme persistence,
locale menus, public settings and access guards.
The interaction check exercises four independent combinations of English,
Chinese, light and dark with a synthetic administrator. It clicks through
the moderation dialog, verifies appearance preview rollback and retained
drafts when changing tabs, opens the account editor, and switches audit views.
It exercises user, group and account rows at desktop/tablet/mobile widths,
including fixed-column clipping, action menus, mobile filters and absent
versus zero charges. It also opens an available-channel
card with two synthetic quotes, checks the effective price range and focus
restoration, switches to list mode and opens the same model at 375 px. Layout
changes must not trigger a second directory read. On the usage page it
verifies that opening and dismissing the nested calendar at 375 px preserves
focus and the original query. Applying a new preset on desktop must perform
one new read using the selected dates. An incomplete template list, TLS
profile list or event response must produce a local error while the rest
of the page remains usable. It fails on unexpected writes or browser errors.

These checks do not certify pixel parity or successful live account flows.
`src/router/__tests__/secondaryMenuInventory.spec.ts` separately locks the
40-page release scope: 26 admin pages, 12 user pages and both Model Plaza
contexts. Live Vue/React screenshot audits remain a release acceptance step and
must use independent same-backend sign-ins rather than copied storage state.

The final acceptance matrix is
[`frontend-migration/acceptance-matrix.md`](frontend-migration/acceptance-matrix.md).
A file-count match or passing unit suite alone does not establish product parity.
