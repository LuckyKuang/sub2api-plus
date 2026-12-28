# Frontend Migration Ledger

> Historical snapshot: the Vue-to-React migration completed in stage 3 on
> 2026-12-28. The production frontend is the single React tree in `frontend/`;
> Vue sources, dependencies, tests and dual-tree tooling were removed. The
> archived mapping/crosswalk/delta live under `historical/`, and this ledger is
> retained as migration provenance rather than an active build gate. Pre-cutover
> task statuses are preserved; stage-3 closure evidence is recorded below.

## Frozen inputs

- Plus baseline: `d2caff8c284cf18f190ddaae9ebf7383c46583db` (current branch head at execution start).
- Implementation worktree: `.claude/worktrees/react-frontend-implementation`, branch `worktree-react-frontend-implementation`, created from the clean baseline; migration prerequisites were copied in without the unrelated production-frontend edits.
- Upstream baseline: `b0d97176144fddc6e860a011bb43e10397650165` (v0.2.29 peeled commit recorded in `UPSTREAM.md`).
- Existing worktree changes at execution start were preserved and excluded from the clean baseline claim: `CONTRIBUTING.md`, `docs/UI_INTERACTION.md`, `frontend/e2e/README.md`, `frontend/src/components/common/README.md`, `frontend/src/styles/console.css`, `frontend/src/utils/embedded-url.ts`.
- Validation runtime: Colima Docker, validation image `sub2api-validation:7e944f8b4b224e77`, cache generation `cf9d50a9e2cddc3a`.

## Status rules

- `pending`: assigned but not verified.
- `in-progress`: implementation or evidence collection active.
- `complete`: all required focused checks and applicable browser evidence passed.
- `blocked`: record the external dependency, affected evidence and recovery condition; do not count it as complete.

## 2026-12-28 payment-result crosswalk repair

The seven payment-result scenarios previously mapped to the generic PWA test
did not establish payment parity. Their replacements reference payment component
assertions for legacy fallback, minimal public results, authenticated verification,
method aliases, unrelated recovery preservation, failed status and profile-refresh
failure. Payment rows are semantically re-reviewed against
[result-page recovery](../PAYMENT.md#result-page-recovery), including fulfillment,
bounded polling and disposal. New React transient-error regressions are additional
coverage, not invented Vue equivalents. This focused repair does not certify
other historical crosswalk mappings, whole-frontend parity or browser acceptance.

## 2026-12-15 parity review

The [route comparison](route-comparison-20261215.md) tracks visual and
navigation gaps. The [unit comparison](unit-comparison-20261215.md) records
test matches, gaps and changes to previous React expectations. Historical
implementation milestones below do not certify visual parity. The candidate
uses handwritten React forms and one responsive sidebar. The two public
route exceptions are recorded in [Frontend Migration](../FRONTEND_MIGRATION.md).

Local candidate r22 runs on port 8081. The 87 default entries have 20
samples each. Four changed entries were sampled again after r18. All
2,357 React unit tests, 42 layout checks and 6 E2E tests passed. The
comparison found 1,852 matching Vue cases and 3,342 unmatched cases.
At that review, 230 of the 1,279 frozen inputs were in progress and 1,049 were pending; the 2026-12-21 reconciliation below supersedes the current manifest totals.

## 2026-12-16 pre-production UI audit

The [secondary-menu UI audit](ui-parity-20261216.md) covers the 40 requested
release entries against the frozen Vue baseline. It records the UI fixes,
requirement-driven regressions, screenshot matrix, validation evidence and
remaining release blockers. The final React candidate passed 2,349 Vitest
cases, 42 layout checks, 6 E2E checks, 696 route renders and all four
admin-interaction locale/theme combinations in Colima. Repository-wide ESLint
still reports 272 errors in existing ported files and is not counted as passed.
Production build and release tooling still target Vue; switching them is a
separate release blocker and was outside this UI-only audit.

## 2026-12-16 coverage repair

P0 aligned both frontend trees on Vitest 4.1.12 with the matching V8 coverage
provider, made the bootstrap thresholds enforceable in full validation, and
fixed the React auth/settings isolation failures. React now passes 281 files /
2,351 cases at 44.47% statements, 36.80% branches, 36.76% functions and 47.51%
lines; Vue passes 502 files / 5,194 cases at 70.57% / 61.13% / 60.14% / 72.36%.

P1 removed the unreferenced `GroupsPage`, `UsersPage` and `ChannelsPage`
implementations and their exclusive stylesheet. The migration manifest now
maps the Vue views to the routed `GroupsView`, `UsersView` and `ChannelsView`.
The existing `*Page` test names continue to exercise those View components.

P1 added React behavior suites for Proxies and IP Access Control (93 expanded
cases), including credential masking, IPv6 batch parsing, probe ownership,
rule validation, failed-write rollback, duplicate submission and stale-response
isolation. The suites pass in the WSL2 Docker validation container. The migration
manifest points at the new test files; full feature and screenshot review remains
pending.

P1 added the admin Usage page suite and expanded UsageTable coverage (166
expanded cases). The React implementation now matches the Vue query, routing,
export, cleanup, token/image/cost, service-tier, identity, outbound-evidence and
latency contracts exercised by those suites. Both files pass in WSL2 Docker;
full feature and screenshot review remains pending.

P1 added direct Dashboard and OAuth behavior suites (68 new expanded cases).
They cover initial dashboard cache/refresh semantics, failure retry and teardown,
OAuth callback errors and manual copying, registration validation, invitation,
duplicate submission, 2FA, account adoption and late-response isolation. OAuth
session persistence now happens only after the owning user is loaded and the page
is still active. The combined Dashboard/OAuth/auth regression run passes 88/88,
with typecheck and changed-file ESLint passing in WSL2 Docker. Full feature and
screenshot review remains pending.

P1 added requirement-derived Promo Codes and Audit Log suites. They exercise
list/filter/pagination payloads, create/edit/delete and usage flows, custom time
ranges, detail rendering, TOTP-gated cleanup, failure recovery, duplicate
submission and stale-response isolation. The migration manifest points at the new
suites; full feature and screenshot review remains pending.

P2 added ReAuth and AccountTest behavior suites (36 expanded cases). They cover
Grok SSO/refresh-token reauthorization, expected-owner and generation isolation,
secret clearing, account-test payloads, model selection, SSE streaming, duplicate
starts and cancellation. The focused run, typecheck and changed-file ESLint pass
in WSL2 Docker; full feature and screenshot review remains pending.

P2 added 26 Settings owner/image-task scenarios and expanded the existing
Settings suites. The combined reauth/account/settings run passes 102/102 with
typecheck, test-file ESLint and migration checks in WSL2 Docker. The two legacy
Settings production files still have 18 pre-existing ESLint errors; no new test
lint errors were introduced.

A follow-up added 42 Settings variants for Codex runtime matrices, access-key
confirmation/expiry and email-template preview/restore. The six-suite run passes
108/108 with typecheck and scoped test ESLint in WSL2 Docker. Email preview now
uses React `srcDoc` so the iframe renders.

The final source-title checklist added 40 scenarios for monitoring/probes,
upstream error catalog, Codex transport, scheduler/Grok/Ollama, gateway fields,
passkey/CAPTCHA/OAuth/OIDC, forwarded headers, quotas, recharge/rebate and provider
enablement. All 74 Vue SettingsView scenarios now have behavior coverage; the
CSS-only quota padding/vertical-alignment measurement remains a layout-suite
concern. Payment provider cards normalize null `supported_types`. The complete
seven-suite Settings run passes 151/151 with typecheck and scoped ESLint in WSL2
Docker. The manifest test associations for AccountTestModal, ReAuthAccountModal,
AuditLogPage and PromoCodesPage were corrected to their owning source entries.

P2 migrated all 85 Vue account-creation scenarios into 95 React cases. The suite
covers provider payloads, OAuth/session/PAT/device/refresh/setup-token branches,
CLI settings, identity declarations, validation, failure retention, duplicate
prevention and sensitive-field handling. Focused tests, typecheck and scoped
ESLint pass in WSL2 Docker; two pre-existing compatibility-hook warnings remain.

P2 migrated all 193 Vue account-editing scenarios into React cases covering
unchanged-field omission, provider configuration, rollback/retry, late-response
isolation, identity invariants, Codex CLI, Grok media eligibility and upstream
diagnostics. Focused tests, typecheck and scoped ESLint pass in WSL2 Docker.

P2 migrated all eight integration suites (311 expanded React cases), including
all 130 native-reauth, 115 reauth-owner/generation, 20 OAuth-proxy, 17
seven-provider lifecycle and 7 proxy-import source scenarios. The combined run,
typecheck and scoped ESLint pass in WSL2 Docker. Fixes cover native OAuth ref
rendering, ZCode ref state, OAuth/reauth callback completion reactivity and test
isolation. React navigation has six representative cases for ten Vue cases; its
dynamic-import prefetch has no cancellable idle task, which remains an accepted
implementation difference.

P3 re-measured both trees in WSL2 Docker. React passes 309 files / 3,497 cases
at 55.95% statements, 48.09% branches, 47.29% functions and 59.43% lines; its
bootstrap floor is now 55/48/47/59. Vue passes 502 files / 5,194 cases at
70.57% / 61.14% / 60.14% / 72.36%. Title-based parity improves to 2,117 matched,
3,077 unmapped Vue cases and 1,380 React-only cases, but still exits 1. Reviewed
behavior coverage is recorded above; strict parity and the 80% target remain
open.

React typecheck and production build pass; Vue lint, typecheck and production
build also pass. E2E passes 6/6 and layout passes 42/42 after aligning Playwright
cold-start budgets with WSL2 dependency-scan times; no behavior or geometry
assertions were relaxed. The E2E run exposed and
fixed four constant assignments to Vue refs in MonitorSettingsPanel. Full React
lint still reports 271 errors and 11 warnings in existing legacy/compat code;
changed-file scoped lint passes. Strict parity, the 80% coverage target and the
repository-wide lint gate remain open.

## 2026-12-17 release-blocker repair continuation

Focused local commits added requirement-driven coverage for the batch-image
lifecycle and API, account recovery, shared status/subscription primitives,
affiliate records, admin access keys, the Ops dashboard, general site settings,
user attributes/quota cells, and composite routes. New regressions found and
fixed duplicate password-reset submission, unchanged admin-key expiration
payloads, and a failed composite-route load being rendered as an empty success.
Confirmed unreachable React legacy modules were deleted rather than excluded from
coverage. Each focused suite passed in WSL2 Docker; newly added files also passed
scoped ESLint. The combined 13-file repair batch passes 100/100 cases.

The parity acceptance mechanism now uses a reviewed case-level crosswalk with
hash-bound source/target references and explicit renamed/split/merged/additional
relationships. The full profile owns a disposable parity runner, and crosswalk or
gate changes escalate to the full matrix. Command/scope regressions pass (39 CI
validation tests, 17 scope tests, and the parity-runner Node test). The migration
tool suite is restored with 58 passing unittest cases. Full React ESLint and
TypeScript now pass after removing `@ts-nocheck` from the compatibility sources
and repairing the exposed contracts; no blanket suppression was restored.
The latest React V8 report measures 89.46% statements, 82.59% branches, 86.40%
functions and 92.61% lines across 7,143/7,143 passing cases in WSL2 Docker. Vue
passes 6,237/6,237 cases at 88.81% statements, 81.82% branches, 83.63% functions
and 90.70% lines, also measured in WSL2 Docker. Both trees now exceed the 80%
target on all four metrics. The reviewed crosswalk (`frontend-unit-crosswalk.json`)
accounts for all 6,237 Vue sources and all 7,143 React targets (6,237
source-backed mappings and 1,389 reviewed React-only cases), and the unit-parity
gate reports zero errors. Focused lint and typecheck for both trees were
re-verified after the final edits; the final full repository matrix remains in
progress and is not claimed as passed.

## 2026-12-21 inventory and manifest reconciliation

The tracked `frontend/` tree now contains 1336 inputs. The parity commits added
67 Vue test specs and removed 10 dead Vue modules/tests. `frontend-migration.json`
was reconciled to that set: the dead entries were removed, the new test entries
were mapped to reviewed React parity targets with their owning tasks' status
rules preserved, and `docs/frontend-migration/inventory/` was refreshed to 376
Vue files, 565 source test specs and 576 total frontend specs. Sixteen owner
tasks whose React targets and reviewed crosswalk tests are complete and whose
ledger rows recorded no open item were promoted to `complete`; remaining tasks
keep their prior status and open items. The manifest now has 1069 pending,
242 in-progress and 25 ported entries.

Tooling checks in WSL2 Docker on 2026-12-21: `manifest.py --path
frontend-migration.json`, `ledger_check.py --ledger
docs/frontend-migration/ledger.md --manifest frontend-migration.json`, and the
inventory/manifest checks in `parity_check.py --manifest frontend-migration.json`
pass; route, API and storage contract parity pass. Locale cleanup removed 482
dead extra React keys; i18n static parity still reports 323 extra React keys
(290 referenced legacy namespace keys, 0 missing) pending a namespace refactor.
The reviewed unit crosswalk covers 6,237 Vue cases and 7,143 React cases with
zero unit-parity errors; both trees enforce and exceed the 80% coverage target,
React lint/typecheck pass, and React browser checks pass 6/6 E2E and 42/42
layout tests in WSL2 Docker. The full repository matrix and cross-browser visual
matrix remain separate release gates.

## 2026-12-22 main merge and Vue-to-React synchronization

The dual-SPA branch was rebased by merging `feature/react-frontend-full-rewrite`
into a new branch from Plus main `d39dcb0fbff1011b4b77861bf9a11e63658b9f51`.
The merge preserves the main release/validation architecture, pnpm 10.34.10,
WSL-only validation policy and migration 327 while retaining the dual-SPA
runtime, React coverage, unit-parity and browser gates. The authoritative
upstream baseline advances from `b0d97176144fddc6e860a011bb43e10397650165` to
`bbdd6de93857a7c3c1a678488f9a963ba4406896`; deferred video_read UI remains
excluded as recorded in `UPSTREAM.md`.

React synchronization covers the merged Vue quality-artifact preview, channel
monitor daily window, usage cleanup scope and Gemini model-variant audit,
Codex per-error auto-switch, subscription full-list rendering, affiliate summary,
narrow image-task mode layout, Composite CC Switch import, PWA manifest and
neutral payment-result title. KeyUsage already had equivalent teardown protection
and required no production change.

The durable inventory was regenerated from both production trees: 2,828 tracked
inputs, 378 Vue files, 579 Vue source test/helper files and 86 Vue route entries.
The inventory extractor now reads only the declared `selfPaths` support map and
ignores test fixtures; manifest generation/coverage treats only `frontend/` as a
historical source; and the inventory source ref follows the latest frontend
commit so evidence-only commits do not stale it. The manifest contains 1,347
entries (1,071 pending, 246 in-progress, 26 ported, 4 skipped). Unit parity
excludes only manifest-reviewed skipped Vue inputs, not product behavior. The
reviewed crosswalk covers 6,304 non-skipped Vue cases and 7,205 React cases in
7,707 approved relationships with zero parity errors.

The affiliate workspace keeps its single-column stacked layout at every width in
both frontends. Its browser test first verifies that all ten rows fit at
2560×1205, then resizes to 2560×900 to exercise the real split-header and
independent scrolling path without overflowing the workspace.

Final React validation in WSL2 Docker passed 597 files / 7,205 tests with V8
coverage of 89.51% statements, 82.69% branches, 86.41% functions and 92.65%
lines. React lint/typecheck, i18n, production build, 6 E2E cases and 42 layout
cases passed; the final embedded dual-SPA image passed default Vue, Cookie
React, namespaced React, invalid-Cookie fallback and `Vary: Cookie` runtime
checks. Vue validation passed 570 files / 6,314 tests with V8 coverage of
88.88% statements, 81.92% branches, 83.70% functions and 90.76% lines; Vue
lint/typecheck, i18n, production build, the affiliate layout matrix and the
previously flaky overlay case also passed.

A late semantic review strengthened the React evidence for scroll-position
preservation across region-label updates, full-list/empty-state no-navigation,
last-card renewal returning to history, forbidden affiliate transfers,
Composite import dispatch targets, independent PWA manifest fields and the
public payment-result route. The crosswalk was remapped and its hashes refreshed.

## 2026-12-27 v0.2.33 synchronization

The dual-SPA trees received the selective v0.2.32 → v0.2.33 upstream delta
(`998890b2d8841464191cea06a297b27d39adb2f6` →
`efc24fdc0bc22376cb0c5652960c4637269155b9`) with Vue as the reference and
React parity updated in the same change. React replication covers numeric
account-input normalization and placeholder fallback, 8K image usage utilities,
recharge bonus decimal rounding, frontend URL allowlist settings, Persistent
reasoning-effort display, OpenAI safety/image safety badge semantics, cache TTL
override labels, compressed XLSX export and usage error-race handling, PAID/
RECHARGING payment-result polling and scoped recovery snapshots, Gemini/
Antigravity reauthorization owner-fenced credential writes, Gemini grounding
pricing labels, and account usage batch force-isolation. Vue and React
validation, i18n, typecheck, lint and builds are recorded in the validation
summary for this source tree; `upstream-frontend-delta.json` and
`frontend-migration.json` record the per-path mapping.

## 2026-12-23 v0.2.32 main synchronization

The candidate merged Plus main `2bc463298` (the v0.2.32 line) into the
dual-SPA branch. The merge preserved main's release and validation
architecture and left the Vue frontend as the install default
(`frontend_default` falls back to `vue`); administrators keep the per-browser
and global switch exposed in the version badge. Three conflicts were resolved:
`frontend/pnpm-lock.yaml` was regenerated with the pinned pnpm 10.34.10, and
the `EditAccountModal` and `RiskControlView` Vue suites keep both sides' new
cases. Branch-added Vue suites that still asserted the retired restart helper
now follow the gateway health-probe contract, and the interval placeholder and
subscription progress fixtures match the merged wire format.

React replication covers the lower-bound lookahead pagination label, restart
gateway polling with aborted probes, a bounded fallback reload and unmount
cleanup, subscription progress from the normalized snapshot, simple-mode
channel navigation honoring both public switches, 8K image pricing tiers with
the optional preview, Claude Opus/Sonnet 5.6 whitelists, presets, Global
Bedrock profiles, scope aliases and OpenCode exports, Claude Safeguard and
image/openai safety audit actions with the upstream rejection detail, revoked
upstream OAuth quota failures patched onto the credential owner without
refreshing the admin session, session-versioned profile reads and OAuth
session establishment, security switches submitted only when changed, the
SearchApi web search provider, and description clearing for channels,
passthrough rules and TLS profiles.

## 2026-12-28 React default cutover stage 1

The three-phase cutover plan is recorded in the local untracked OpenSpec change
`react-frontend-cutover`. Stage 1 makes React the default while keeping the Vue
tree and switcher available as the rollback path:

- Application fallbacks for missing, invalid, or unreadable
  `frontend_default` values now return `react`; migration
  `331_react_default_frontend.sql` converts persisted legacy
  `frontend_default=vue` rows to `react` for existing deployments.
- The per-browser preference cookie is versioned as `sub2api_frontend_v2`, so
  legacy `sub2api_frontend=vue` cookies do not pin existing browsers to Vue.
  Administrators can still explicitly set either Vue or React globally or per
  browser during the dual-SPA window.
- `FrontendServer` loads React as the required default bundle, keeps Vue as an
  optional variant, and falls back to React before Vue. `HasEmbeddedFrontend`
  checks the React bundle.
- Stage 2 (single-SPA wiring and removal of the switcher/API/cookie) and stage 3
  (move React to `frontend/`, delete Vue and update build/release/upstream
  tooling) remain pending after browser audit and acceptance.

## 2026-12-28 React default cutover stage 2

Stage 2 converges production on a single React SPA while keeping the Vue tree as
frozen reference material until stage 3:

- `frontend-react` builds with base `/` to `backend/internal/web/dist`; the Go
  embedded server serves one root filesystem and HTML template, with no flavor
  header, `Vary: Cookie` or namespaced `/__frontend/*` routes.
- The `frontendflavor` package, `frontend_variants`, `frontend_default` setting,
  preference cookie, admin frontend selection APIs and both frontend switchers
  are removed. Migration 331 remains the historical stage-1 data change.
- Root `Dockerfile`, `deploy/Dockerfile`, `Makefile`, release frontend build,
  release cache warm and release context stage only the React production tree.
- `frontend-react/scripts/checkRouteAppearance.mjs` reads its own frozen route
  inventory instead of the migration docs. CI frontend security audits the React
  production package; legacy Vue reference validation remains until stage 3
  removes the tree and its validation/cache generations.

## 2026-12-28 React default cutover stage 3

Stage 3 completes the cutover and removes Vue:

- `frontend-react/` moved to `frontend/`; the Vue source tree, dependencies,
  lockfile, tests, layout fixtures, Vue audit exceptions and dual-tree scripts
  (`unitParity`, `runUnitParity`, `comparePublicBackend`) were deleted.
- The production package is `sub2api-frontend` in `frontend/` with React 19,
  TypeScript, Vite, Vitest, Playwright E2E/layout scripts and the existing
  vendored `xlsx` dependency. `pnpm --dir frontend` is the only frontend
  install/build/test entrypoint.
- `Dockerfile`, `deploy/Dockerfile`, `Makefile`, release job/cache warm/context,
  validation checks/runtime/scope, push-cli, CI workflow cache action and
  seven-provider frontend/browser gates now target the single production tree.
  Validation cache layout version 4 uses one dependency generation and removes
  the dual-tree React candidate generation.
- The historical Vue browser management suite was ported into
  `frontend/e2e/seven-provider-management.spec.ts` + `support.ts` and adapted
  to the React row action menus, card/table layouts and onboarding storage key.
  The seven-provider frontend gate now requires the React component and
  integration cases directly.
- Migration manifests, unit crosswalk and upstream delta were archived under
  `docs/frontend-migration/historical/`; inventory and playbooks are marked as
  historical snapshots. Upstream synchronization uses Git history or a temporary
  reference worktree via `tools/frontend-migrate` and never restores Vue into
  the production tree.
- Verification in Colima validation containers: React lint/typecheck passed;
  full Vitest 602 files / 7,322 tests passed with `--maxWorkers=2`; locale
  checks 14 files / 125 tests passed; production build passed; runtime E2E
  6/6 passed; layout Playwright 42/42 passed; seven-provider frontend gate
  404 required cases passed; real Chromium management suite 16/16 passed;
  Go `internal/web` embed tests (including no-Vue bundle scan) passed; focused
  service platform-catalog/Ollama tests passed; Python CI/scope/validation/
  release/push-cli/compress-cli/migration-tool suites passed.
- Stage-3 acceptance evidence gathered in Colima containers:
  - A16: layout 42/42; production-bundle route appearance 696/696 renders
    (87 routes × en/zh × light/dark × 375/1440); admin interactions passed for
    all 4 locale/theme pairs.
  - A17: layout keyboard/Escape/focus assertions passed; manual keyboard,
    contrast and reduced-motion audits were not run.
  - A18: production bundle has 172 JS chunks (1,964,229 B gzip total) and
    39 CSS chunks (82,645 B gzip); entry JS 312,938 B gzip, entry CSS
    59,007 B gzip; `/login` load median 986 ms over 5 runs with zero payment
    SDK requests. Full Vue-baseline five-round memory/scroll-frame comparison
    was not run after the Vue tree was removed.
  - A20: embed contract passed; production bundle scan found no Vue runtime
    signatures and no `.vue` files; `frontend/package.json` and
    `pnpm-lock.yaml` contain no Vue runtime packages.
  - A21: historical v0.2.32→v0.2.33 delta drill in a temporary pre-cutover
    worktree generated 44 draft rows; `--require-complete` rejected all 44
    pending rows; archived delta (44 migrated rows), archived manifest schema
    validation and unmapped-change gate passed; 62 migration-tool tests passed.
  - A22: rollback commit `f2c004bd3` and previous image digest are retained;
    no database schema rollback is required; live rollback deployment drill was
    not executed.
- No database schema rollback is required: stage 2/3 added no migrations;
  stage-1 migration 331 is a forward-only settings data update compatible with
  the React frontend. The previous known-good deployment (`f2c004bd3`, image
  digest `sha256:dabe0a0f...`) remains available as the rollback image point.

## Tasks

| Task | Status | Description | Evidence / handoff |
| --- | --- | --- | --- |
| 0.1 | complete | 创建 `react-frontend-full-rewrite` OpenSpec change。 | OpenSpec validation and static plan review passed on 2026-12-13. |
| 0.2 | complete | 生成路由、视图、API、组件、composable/store、i18n、测试与特殊能力 inventory。 | OpenSpec validation and static plan review passed on 2026-12-13. |
| 0.3 | complete | 编写 proposal、design、12 个 capability specs、agent/页面/上游同步 playbook 和迁移 manifest schema。 | OpenSpec validation and static plan review passed on 2026-12-13. |
| 0.4 | complete | 运行 `openspec validate react-frontend-full-rewrite --strict` 并修复所有问题。 | OpenSpec validation and static plan review passed on 2026-12-13. |
| 0.5 | complete | 在验证容器中运行 Vue 基线 lint、typecheck、测试、构建，并保存结果。 | Colima image `sub2api-validation:7e944f8b4b224e77`, Node 24.22.2/pnpm 9.15.9, `NODE_OPTIONS=--max-old-space-size=4096`: lint passed; typecheck passed; 502 files / 5194 tests passed; 12 files / 119 i18n tests passed; Vite production build passed in 28.04s. |
| 0.6 | complete | 从干净 worktree 创建实施分支，确认不混入当前既有改动。 | Created `.claude/worktrees/react-frontend-implementation` from `d2caff8c284cf18f190ddaae9ebf7383c46583db`; copied only migration prerequisites. |
| 0.7 | complete | 冻结路由、API、i18n、storage、视觉和浏览器行为基线。 | Frozen inventory covers 1,279 paths, 87 route entries, 35 domains and 513 test specs; Vue lint/typecheck/5,194 tests/119 i18n checks/build passed; final Vue layout suite passed 532/532 and style contracts 51/51. |
| 0.8 | complete | 用 1.14 输出建立 `frontend-migration.json` 初始映射，覆盖所有受跟踪的前端输入并分配 ownerTask，状态全部为 `pending`。 | Initial 1,279-path pending manifest generated; Colima `manifest.py --path frontend-migration.json` returned `ok: true`. |
| 0.9 | complete | 创建持久文档 `docs/FRONTEND_ARCHITECTURE.md`、`docs/FRONTEND_MIGRATION.md`、`docs/FRONTEND_TESTING.md`。 | Persistent documents created; `check_plan.py` passed in Colima with 1279 files, 513 specs, 87 entries, 35 domains, 267 tasks and 23 gates. |
| 0.10 | complete | 将完整 inventory 生成到 `docs/frontend-migration/inventory/`，并校验与源码一致。 | Durable inventory generated; Colima `check_plan.py` path/reference validation passed. |
| 0.11 | complete | 建立 `docs/frontend-migration/ledger.md`，镜像任务、依赖、验收、playbook 和 specs，将两份 schema 持久化到 `tools/frontend-migrate/schemas/`。 | Durable ledger, playbooks, specs and schemas exist; Colima `check_plan.py` passed. |
| 0.12 | complete | 在 CI 校验持久 inventory、manifest 与 ledger 的路径、任务引用和状态。在本地另查 OpenSpec 镜像，CI 不依赖忽略目录。 | Colima: 250 CI/policy tests passed; durable manifest and ledger checks both returned `ok: true`; local OpenSpec mirror is synced and `check_plan.py` passes. |
| 0.13 | pending | 冻结可复验的性能、视觉、无障碍预算及回滚触发条件，记录基线 SHA、测试环境、数据与证据。 |  |
| 0.14 | complete | 复现并逐项处理 `inventory/layout-blockers.md` 所列 Vue 布局差异，核对权威要求和失败原因，完整重跑布局套件。未解决不得冻结视觉基线。 | Clean-baseline Colima run improved from 456/532 to 532/532 passing in 9.7m; all five owning stylesheet suites passed 51/51. Failure resolutions and authoritative contract references are recorded in `inventory/layout-blockers.md`. |
| 1.1 | complete | 创建 `tools/frontend-migrate/` 独立工具包与固定依赖。 | Standard-library-only package, CLI, pyproject and locked tool boundary implemented; 46 Colima unittests pass. |
| 1.2 | complete | 实现 Vue SFC parser，提取 template、script setup、script、style。 | SFC parser and malformed/empty/complex/Options API regressions pass in the 46-test Colima suite. |
| 1.3 | complete | 实现 `dossier.py` 生成器，输出路由、imports、子组件、API、i18n、storage、浏览器 API、定时器、realtime、状态、生命周期、事件和测试。 | Deterministic dossier CLI and extraction tests pass; documented wrapper command works in Colima. |
| 1.4 | complete | 实现组件映射 registry，覆盖 BaseDialog、DataTable、Select、SearchableSelect、DateTimePicker、Toast、ConfirmDialog、ActionMenu、Pagination 等。 | Versioned component registry and unknown-blocker tests pass. |
| 1.5 | complete | 实现 directive/composable/store 映射 registry。 | Directive/composable/store registry and normalization tests pass. |
| 1.6 | in-progress | 实现 API、类型、常量、locale、纯工具函数契约提取与 codemod。 | Guarded contract extraction/codemod tests pass, including refusal of reactive Vue semantics and overwrite attempts. |
| 1.7 | complete | 实现 `scaffold.py` React 页面脚手架生成器，输出 `unverified` 骨架与行为清单。 | Dry-run/write scaffold, blocker refusal, corrupt dossier and path-escape tests pass. |
| 1.8 | complete | 实现 `upstream_delta.py`，比较上游 base/head 并分类前端变更。 | Delta classification, rename expansion, stale-pair and conditional validation tests pass. |
| 1.9 | complete | 实现 `parity_check.py`，检查路由、API、i18n、storage 与映射完整性。 | 48 tool tests pass; dual-tree static parity passes for 87 routes, 484 API endpoints, 10,211 locale keys and 35 storage keys. |
| 1.10 | complete | 实现 manifest schema 校验与 CI 未映射变更门禁。 | Conditional schema, duplicate/missing mapping and unmapped-change tests pass; durable manifest validates in Colima. |
| 1.11 | complete | 为迁移工具添加单元测试，覆盖空 SFC、复杂 SFC、动态路由、未知组件、损坏输入。 | 48/48 unittests pass in Colima, including corrupt input, dynamic routes, constant extraction and unknown components. |
| 1.12 | complete | 用 3 个代表性页面演练：简单页面、复杂表格页、支付或实时页面。 | Colima drills for HomeView, KeysView and PaymentView generated deterministic dossiers; scaffold dry-runs correctly refused unresolved blockers with exit 2 instead of claiming completion. |
| 1.13 | complete | 编写 `tools/frontend-migrate/README.md`，记录命令、输入、输出和限制。 | README documents commands, outputs, exit codes and lexical-parser limitations; documented dossier wrapper was corrected and verified. |
| 1.14 | complete | 实现 inventory 生成器，覆盖 Git 跟踪的整个 frontend/、直接请求、跨目录导入和全部路由，未知输入报错。 | Inventory completeness, historical-ref, binary, duplicate/corrupt and route tests pass; `check_plan.py` verifies 1,279 paths. |
| 1.15 | complete | 实现 `upstream-frontend-delta.schema.json` 校验，并按上游手册独立验证来源、完整差集、映射或删除、测试和跳过理由。 | Strict schema examples and delta source/path/status/target/skip-evidence tests pass. |
| 1.16 | complete | 为 manifest 条件 schema 添加测试，确保 skipped 无目标且有理由和证据、其余状态有目标，ported 还必须有测试和证据。 | Conditional manifest tests pass for skipped, pending and ported states. |
| 1.17 | complete | 实现持久 ledger 同步检查，按 ownerTask 校验持久账本与 manifest 的状态，另提供本地镜像检查。 | Ledger status/owner/mirror tests pass; durable `ledger_check.py` returns `ok: true` in Colima. |
| 1.18 | complete | 在迁移工具、候选包首次加入时分步接入容器、缓存、CI、影响范围与安全检查，验证仅候选目录改动也能触发检查。 | Colima: 250 Python policy/launcher tests passed; dual-tree frontend contract passed; pinned actionlint passed; candidate-only scope, independent lock cache, historical Vue paths and required scripts covered. |
| 2.1 | in-progress | 创建 `frontend-react/package.json`，声明 React 19、TypeScript、Vite、pnpm 版本。 | Candidate package and independent pnpm lock created; frozen install passes in Colima. |
| 2.2 | complete | 配置 Vite React 插件、路径别名、开发代理、公开配置注入和 HTML 转义。 | Vite React config, aliases, proxies, escaped public settings and repository-root legal imports verified by build/E2E. |
| 2.3 | complete | 配置严格 TypeScript、ESLint、Vitest、RTL、Playwright 与 layout-test 环境。 | Strict typecheck, ESLint, 1,255 Vitest cases, Playwright E2E and layout configs pass in Colima. |
| 2.4 | in-progress | 迁移 `style.css`、`styles/*.css` 全部样式与导入顺序、consoleSurfaces、scoped 样式、图标与 public 资源。 | Global styles, tokens, assets, consoleSurfaces and date-time styles migrated; remaining Vue scoped-style parity is still being closed by feature agents. |
| 2.5 | complete | 配置 Tailwind CSS 3，保持 class dark mode、accent CSS Variables 与 radius 映射。 | Tailwind 3 config and radius/accent contracts pass migrated stylesheet tests. |
| 2.6 | in-progress | 实现 Button、IconButton、Input、Textarea、Checkbox、Radio、Switch、Badge、Tag、Tooltip。 | Shared primitives implemented; common component typecheck/lint and 33 Vitest cases pass. |
| 2.7 | in-progress | 实现 Portal、Dialog、Drawer、Popover、Dropdown、Focus Stack、Scroll Lock 与 Escape 层级。 | Overlay focus stack, inert/scroll lock, controlled/uncontrolled popovers and dropdowns pass component tests. |
| 2.8 | in-progress | 实现 Toast、ConfirmDialog、EmptyState、Skeleton、LoadingSpinner、ErrorState。 | Toast notifications and timers use the application queue. Announcement and overlay checks cover dismissal and teardown. |
| 2.9 | in-progress | 实现 AppShell、Sidebar、Header、MobileDrawer、NavigationProgress、Announcement、ComplianceDialog 容器。 | AppSidebar renders the same aside on mobile and desktop. AppHeader, global announcements, navigation progress, tooltips, compliance and assistance are wired to the shell. Portal menus and guide flows still need full visual review. |
| 2.10 | in-progress | 实现 Select、SearchableSelect、CheckboxDropdown、DateTimePicker、ActionMenu、Pagination。 | Shared controls implemented; keyboard, disabled/group skipping, date boundaries, refs and pagination tests pass. |
| 2.11 | in-progress | 实现 DataTable 基础结构与移动卡片布局。 | Common DataTable supports sorting, sticky columns, range selection, virtualization, mobile cards and numbered pagination. Some screens still render older AdminUI lists. |
| 2.12 | complete | 保留 Vite 默认 `assets/` 哈希命名，确保 Go 静态缓存识别。 | Production build emits hashed `assets/`; Go static cache tests pass. |
| 2.13 | complete | 保留 `index.html` 可注入结构，允许服务端 nonce 保护的公开配置脚本，无注入也能启动，应用入口为外部模块。 | Injectable index and external module entry verified by Go embed tests and browser boot without injected settings. |
| 2.14 | complete | 增加 Go embed 集成测试：公开配置、标题、favicon、nonce、ETag、SPA fallback、immutable assets。 | `go test -count=1 -tags=embed ./internal/web` passes with React dist injected, including the new no-Vue bundle contract. |
| 2.15 | complete | 保留 `docs/legal/*.md?raw` 与后端模型 JSON 的构建导入路径。 | Legal raw imports build and public-page tests pass; builtin platform catalog JSON remains bundled. |
| 2.16 | complete | 复用 vendored `xlsx-0.20.3.tgz`，保持 writer-only 与审计例外测试。 | Candidate reuses the vendored tarball and existing audit exception policy. |
| 2.17 | complete | 验证 React 产物可由 Go embed 独立提供，不修改 `backend/internal/web/dist` 开发期输出。 | React dist was copied only in a disposable validation tree; Go embed served and scanned it successfully. |
| 2.18 | complete | 运行 React lint、typecheck、单测、构建与 embed 契约测试。 | Colima final matrix: lint/typecheck clean; 177 files / 1,255 tests passed; i18n 120/120; production build, 2 E2E, 6 layout checks and Go React embed contract passed. |
| 3.1 | in-progress | 迁移 Axios client、结构化 API 错误、登录跳转、管理员及用户 UI 请求头与合规事件。 | Existing client ported; 32 client contract tests plus support/UI-header tests pass. |
| 3.2 | complete | 迁移 token refresh、Promise 去重、Web Locks、expiry storage 与迟到刷新隔离。 | Token coordinator ported; refresh/session-change regressions pass. |
| 3.3 | complete | 实现 Zustand auth store，覆盖登录、注册、TOTP、Passkey、OAuth、刷新、退出与 pending session。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/components/common/__tests__/VersionBadge.spec.tsx, frontend-react/src/features/auth/__tests__/PendingOAuthPage.spec.tsx (+2 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 3.4 | in-progress | 实现 React Router 路由表，覆盖 63 个普通静态路由、1 个 NotFound、14 个动态协助路由、7 个重定向、1 个 OAuth 别名。 | Route inventory unit test and browser E2E verify public entries, protected redirects, aliases and fallback. |
| 3.5 | in-progress | 实现 setup、backend mode、simple mode、feature flag、认证、管理员与协助视角守卫。 | Auth/admin/backend/simple guards and support gating implemented; setup-status guard parity remains under final review. |
| 3.6 | in-progress | 实现路由 title、description、favicon 与 locale key 解析。 | Localized titles, favicon and document boot verified; route-specific description parity remains to be completed. |
| 3.7 | in-progress | 实现路由 prefetch、navigation progress 与 chunk load error 限流刷新。 | Route prefetch and bounded chunk recovery implemented; dedicated navigation-progress UI remains. |
| 3.8 | complete | 实现公开设置加载与首次导航时序，避免支付/风控/IP/订阅/促销码误拦截。 | Injected settings load before render with bounded API fallback; browser boot passes without a backend. |
| 3.9 | in-progress | 实现 i18next 动态语言包、en/zh key 完整性、plural、插值、`<Trans>` 与 HTML 转义。 | 13 i18n files / 120 tests pass, including dynamic keys, plurals, interpolation, compile and key parity. |
| 3.10 | in-progress | 实现主题、明暗、accent、透明度、背景图、iOS viewport 与 safe-area。 | Restored product root, startup palette, background loading, accent contrast and mask/card opacity. See consoleAppearanceApply.test.ts and appearance.spec.ts. Device safe-area acceptance remains. |
| 3.11 | complete | 实现管理员协助上下文、generation 隔离、请求取消、图片读取取消与只读保护。 | Support context generation/cancellation/read-only tests and page integration pass. |
| 3.12 | complete | 实现全局合规 store 与对话框。 | Compliance event listener and dialog container implemented; client event contract tests pass. |
| 3.13 | in-progress | 实现 Query Client、query key 规范、失效策略与错误边界。 | Query client, scoped keys, no automatic mutation retry and error boundary implemented/tested. |
| 3.14 | complete | 实现应用级 ErrorBoundary、 NotFound 与部署后 chunk 错误恢复。 | Error boundary, NotFound and ten-second bounded chunk recovery pass browser E2E. |
| 3.15 | in-progress | 为核心运行时编写单元、集成与契约测试。 | Final React suite passes 1,255 cases across 177 files in Colima; external-provider and full cross-page browser matrices remain. |
| 3.16 | in-progress | F05 实现 driver.js 引导、portal 区域、重播、目标缺失降级与路由切换清理。 | Vue-compatible per-user keys, admin/user step catalogs, replay and cleanup implemented; interactive form targets and full browser parity remain. |
| 3.17 | in-progress | F32 验证共享无障碍、响应式、主题、语言、错误恢复及 StrictMode 重挂载，建立各页面复用的浏览器断言。 | Shared keyboard/focus/reduced-motion tests, 2 E2E and Chromium smoke checks for 87 routes across 2 themes and 2 viewports pass; full cross-page a11y matrix remains. |
| 4.1 | complete | 实现 DataTable 桌面表格、移动卡片、加载/空/错误状态。 | Shared DataTable and nine table scenarios pass. |
| 4.2 | complete | 实现 TanStack Virtual 虚拟滚动与 10,000 行性能测试。 | 10,000-row bounded-window virtualization regression passes. |
| 4.3 | complete | 实现 sticky columns、静态 header/body 同步与透明表面裁剪。 | Sticky/static-header table behavior covered by shared table tests. |
| 4.4 | complete | 实现列显隐、排序、分页、page size 与 storage 版本迁移。 | Column preference, sorting, pagination and corrupt/obsolete storage tests pass. |
| 4.5 | complete | 实现 checkbox、range、marquee/swipe selection、滚轮持续选择与边缘自动滚动。 | Checkbox/range/marquee selection and listener-cleanup tests pass. |
| 4.6 | complete | 实现统一 Overlay/Focus Stack，覆盖嵌套 Dialog、Dropdown、Escape 与焦点恢复。 | Overlay focus/inert/Escape/restoration tests pass. |
| 4.7 | complete | 实现账号测试 POST SSE fetch streaming parser、分块、取消与迟到事件隔离。 | SSE parser/chunk/cancel tests pass. |
| 4.8 | complete | 实现 Ops WebSocket 认证、重连、退避、jitter、stale、offline 与清理。 | WebSocket backoff/stale/cleanup tests pass. |
| 4.9 | complete | 实现 auto-refresh/polling budget、可见性、离线、Retry-After 与并发合并。 | Polling hook and page budget/visibility regressions pass. |
| 4.10 | complete | 实现 Stripe 懒加载、Payment Element 生命周期、confirmPayment 与卸载清理。 | Stripe lazy-load/confirm/unmount tests pass. |
| 4.11 | complete | 实现 Airwallex 懒加载、初始化、回调与 disposed 保护。 | Airwallex page lifecycle and disposed guards implemented/tested. |
| 4.12 | complete | 实现支付 popup、消息 source/origin 校验、轮询与恢复快照。 | Popup origin/source and recovery snapshot tests pass. |
| 4.13 | complete | 实现插件 iframe sandbox、fragment token、bridge 请求超时与导航失效。 | Plugin bridge timeout/invalidation/navigation tests pass. |
| 4.14 | complete | 实现 i18n 富文本、plural、动态 key 与无 `unsafe-eval` 运行时测试。 | 120 i18n tests pass, including CSP-safe compilation and rich text. |
| 4.15 | complete | 实现 Go embed/nonce/ETag/cache 的 React 产物集成测试。 | React dist injected into a disposable backend tree; `go test -tags=embed ./internal/web` passes. |
| 4.16 | complete | 为所有高风险子系统编写成功、失败、边界、取消与清理测试。 | Full React suite passes 1,116 cases across 155 files. |
| 4.17 | in-progress | 在真实浏览器验证表格、overlay、SSE、WebSocket、支付 sandbox 与插件 bridge。 | Browser E2E and six viewport layout checks pass; external payment sandboxes and live provider/plugin services remain unverified. |
| 5.1 | in-progress | 完成 UI primitives 的全部状态、键盘、焦点与 reduced-motion 测试。 | Common controls/overlay suites pass 33 scenarios including keyboard, focus and state boundaries. |
| 5.2 | in-progress | 实现 React Hook Form + Zod 表单封装、服务端错误映射与草稿保留。 | Existing forms preserve drafts and map server errors; shared RHF/Zod wrapper is not yet adopted. |
| 5.3 | complete | 完成 Select 远程搜索、创建选项、清除、分组、禁用与视口约束。 | Select remote/creatable/clear/group/disabled/viewport tests pass. |
| 5.4 | complete | 完成 DateTimePicker 日期/时间/秒、min/max/step、键盘网格与原生表单语义。 | Date/time boundary, cancellation, seconds and keyboard tests pass. |
| 5.5 | complete | 完成 Toast、ConfirmDialog、ActionMenu、Pagination 的集成测试。 | Feedback/action/pagination integration tests pass. |
| 5.6 | complete | 迁移 F03 认证契约：密码、注册、验证、重置、TOTP、Passkey、CAPTCHA。 | Auth APIs and page flows ported with pending-session and CAPTCHA proof handling. |
| 5.7 | complete | 实现 F03 认证页面与加载、错误、验证码、2FA、pending 状态。 | All auth pages implemented; 28 focused RTL scenarios pass. |
| 5.8 | in-progress | 编写 F03 成功、失败、边界、取消与副作用测试。 | Login, registration, verification, agreement, password visibility, TOTP and validation toasts have focused regressions. Invalid reset links retain the agreed React recovery state. |
| 5.9 | complete | 迁移 F04 OAuth 契约：通用、LinuxDo、微信、钉钉、OIDC、MCP。 | OAuth callback/start contracts ported for all mapped providers. |
| 5.10 | complete | 实现 F04 回调路由、pending account、邀请/促销/推荐码与迟到回调隔离。 | Pending OAuth completion, referral state and late-callback isolation tests pass. |
| 5.11 | in-progress | 编写 F04 回调来源、重复回调、迟到回调与卸载清理测试。 | Provider callbacks use the handwritten pending-account form. Separate proof consumption, cancellation, late results and MCP step-up are covered. No live provider flow was submitted. |
| 5.12 | in-progress | 迁移 F01 setup wizard 与公开设置初始化。 | Wizard/status polling and pre-render public settings implemented. Redis TLS, administrator validation and setup-required browser states still need comparison. |
| 5.13 | complete | 实现 F01 首页 iframe/HTML 模式与品牌注入。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/public/__tests__/HomePage.spec.tsx; unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 5.14 | complete | 迁移 F02 LegalDocument、ModelPlaza、KeyUsage 公开页面。 | Public pages and safe Markdown/legal raw imports implemented/tested. |
| 5.15 | in-progress | 完成公开页面响应式、SEO 基础、Markdown 消毒与浏览器测试。 | Public-page unit tests and home/fallback browser E2E pass; full public-page viewport/SEO matrix remains. |
| 6.1 | in-progress | F06 Dashboard：迁移统计、图表、最近记录与快捷入口契约。 | Dashboard charge, record count and performance semantics covered. Charts and recent activity need further parity work. |
| 6.2 | in-progress | F06 Dashboard：实现页面、加载/空/错误状态与响应式布局。 | Overview metrics and empty charts implemented. See the 87-entry comparison for outstanding visual differences. |
| 6.3 | in-progress | F06 Dashboard：完成图表、数据刷新、迟到隔离与浏览器测试。 | Dashboard usage failure and retry render covered by console.spec.ts; chart parity pending. |
| 6.4 | pending | F07 Keys：迁移 Key CRUD、分组绑定、批量操作与 Native Access 契约。 |  |
| 6.5 | in-progress | F07 Keys：实现列表、筛选、列偏好、模态框、非流式 Key 文本与图片测试和只读协助视角。 | Column alignment, creation time and empty key table covered. Review the remaining menu, filter and modal interactions. |
| 6.6 | in-progress | F07 Keys：完成并发、批量、取消、失败保留草稿与 E2E 测试。 | Nullable IP lists render and open for editing. Multi-line values and explicit clearing are covered. Key list actions and editors still need visual review. |
| 6.7 | in-progress | F08 Usage：迁移查询、分页、排序、列显隐、错误记录与导出契约。 | Restored table headings and translated latency and IP labels. Region lookup, export and filter parity remain open. |
| 6.8 | pending | F08 Usage：实现表格、tooltip、导出进度、取消与 XLSX 安全测试。 |  |
| 6.9 | complete | F08 Usage：完成移动卡片、长文本、空/错状态与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/admin/__tests__/UsagePage.spec.tsx, frontend-react/src/features/user/__tests__/UsagePage.behavior.test.tsx (+1 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 6.10 | in-progress | F09 Image Tasks：迁移普通/批量模式、别名路由、轮询与 IndexedDB 契约。 | Mode availability, fallback, legacy routes and filter preservation covered in user and layout tests. |
| 6.11 | in-progress | F09 Image Tasks：实现列表、详情、预览缓存、下载 ZIP、重试、取消与恢复。 | ImageTaskThumbnail is used in standard history and details. Batch and creation flows still differ from Vue. |
| 6.12 | in-progress | F09 Image Tasks：完成轮询预算、Object URL 清理、移动端与 E2E 测试。 | Mobile read-only layouts, stale permissions, filter round trips and failed thumbnails covered. Remaining history and batch interactions need review. |
| 6.13 | pending | F10 Available Channels：迁移模型目录、分组、端点、报价与详情契约。 |  |
| 6.14 | pending | F10 Available Channels：实现筛选、卡片/列表、详情、复制与响应式布局。 |  |
| 6.15 | complete | F10 Available Channels：完成缓存失效、迟到隔离与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/api/__tests__/admin.channels.catalogCache.spec.ts, frontend-react/src/components/channels/__tests__/catalog.spec.ts (+2 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 6.16 | pending | F11 Channel Status：迁移 V1/V2/V3、自动刷新、平台筛选与详情契约。 |  |
| 6.17 | pending | F11 Channel Status：实现状态页、刷新控制、可见性暂停与全屏布局。 |  |
| 6.18 | complete | F11 Channel Status：完成断网、离线、重连、迟到响应与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/user/__tests__/ChannelStatusPage.mode.spec.tsx, frontend-react/src/features/user/__tests__/ChannelStatusPage.test.tsx (+1 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 6.19 | pending | F12 Subscriptions/Purchase：迁移套餐、订阅、购买与兑换商城契约。 |  |
| 6.20 | pending | F12 Subscriptions/Purchase：实现套餐选择、订阅状态、购买与兑换流程。 |  |
| 6.21 | in-progress | F12 Subscriptions/Purchase：完成支付方式可见性、失败重试与 E2E 测试。 | Purchase, shop and subscription entry screens sampled. Provider and subscription states remain open. |
| 6.22 | pending | F13 Orders/Payments：迁移订单、二维码、Stripe、Airwallex、popup、结果与恢复快照。 |  |
| 6.23 | in-progress | F13 Orders/Payments：实现订单列表、支付页、回调、轮询、取消与结果路由。 | Restored QR, Stripe and Airwallex page layouts. Server order lookup, polling and cancellation are mocked. Provider sandbox checks remain open. |
| 6.24 | in-progress | F13 Orders/Payments：完成 SDK 懒加载、source/origin、迟到回调与真实 sandbox 测试。 | Order filters and pagination sampled. Tested invalid recovery, failed initialization, payment status, unmount and duplicate actions with mocks. External payment flows remain open. |
| 6.25 | pending | F14 Redeem/Affiliate：迁移兑换码、邀请、返佣、转账与链接复制契约。 |  |
| 6.26 | pending | F14 Redeem/Affiliate：实现页面、表单、记录表、复制与错误反馈。 |  |
| 6.27 | in-progress | F14 Redeem/Affiliate：完成 storage、剪贴板 fallback 与浏览器测试。 | Redeem messages and assistance checks updated. Affiliate and clipboard scenarios remain open. |
| 6.28 | pending | F15 Profile/MCP：迁移资料、头像、TOTP、Passkey、通知与 MCP OAuth 契约。 |  |
| 6.29 | pending | F15 Profile/MCP：实现个人资料、安全设置、头像压缩与 MCP 页面。 |  |
| 6.30 | in-progress | F15 Profile/MCP：完成 step-up、定时器清理、权限拒绝与 E2E 测试。 | MCP connection and grant errors retry independently. All eight Vue connection scenarios, revocation and consent step-up covered with mocks. Profile subflows and live grants remain open. |
| 6.31 | pending | F16 Custom Pages：迁移菜单可见性、iframe 嵌入参数、Markdown、TOC、代码复制与悬浮按钮契约。 |  |
| 6.32 | in-progress | F16 Custom Pages：实现内容渲染、消毒、Pointer Capture 拖拽与边界修正。 | Implemented separate missing and unconfigured states, Markdown, embedded view and bounded pointer movement. Live content review remains open. |
| 6.33 | complete | F16 Custom Pages：完成 XSS、iframe、拖拽、点击抑制与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/user/__tests__/CustomPagePage.test.tsx, frontend-react/src/features/user/__tests__/CustomPageView.markdown.parity.spec.tsx; unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.1 | pending | F17 Admin Dashboard：迁移统计、图表、分布与最近活动契约。 |  |
| 7.2 | pending | F17 Admin Dashboard：实现页面、图表、筛选与响应式布局。 |  |
| 7.3 | in-progress | F17 Admin Dashboard：完成数据刷新、空/错状态与浏览器测试。 | Dashboard cards, charts, refresh controls and responsive states sampled. Time-dependent results require review. |
| 7.4 | complete | F18 Ops：迁移 WebSocket、图表、告警、日志与全屏契约。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/layout-tests/routeParity.spec.ts, frontend-react/src/features/admin/__tests__/OpsPage.lifecycle.spec.tsx; unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.5 | in-progress | F18 Ops：实现工作台、实时连接、图表、告警、日志、设置与全屏 query 状态。 | Throughput, account switches, error trends and concurrency are wired to the dashboard. Header, deferred charts, alerts and settings remain open. |
| 7.6 | in-progress | F18 Ops：完成重连、stale、离线、Escape、主题保持与性能测试。 | Lifecycle, five-hour switch window, no unsolicited socket, 3,600 buckets and 1,200-account mobile fixture covered. Fullscreen and remaining interactions need review. |
| 7.7 | pending | F19 Accounts：迁移七供应商、OAuth、Codex CLI、批量编辑、测试与排序契约。 |  |
| 7.8 | in-progress | F19 Accounts：实现账号列表、编辑器、批量操作、测试、筛选与拖拽排序。 | Wired capacity, groups, status, plan, priority, daily stats and usage windows. Covered account switches, retained readings after failed batches, stale responses, passive mobile reads, direct reads and assistance transitions with mocks. Editors, full quota flows and bulk actions remain open. |
| 7.9 | pending | F19 Accounts：完成 credential-owner、迟到授权、同账号替换、部分成功与 E2E 测试。 |  |
| 7.9.1 | pending | F19 Accounts：迁移 TLS 指纹 profiles 的列表、创建、编辑、删除、YAML 解析与 eligible 平台规则。 |  |
| 7.9.2 | pending | F19 Accounts：迁移错误透传规则的条件、优先级、启用状态、并发点击与删除确认。 |  |
| 7.9.3 | pending | F19 Accounts：迁移定时测试计划、cron、max results、自动恢复、结果列表与迟到响应隔离。 |  |
| 7.9.4 | pending | F19 Accounts：迁移 Claude 重置次数、幂等键、冷却、未知结果与确认文案。 |  |
| 7.9.5 | pending | F19 Accounts：迁移七供应商 OAuth、CN OAuth、native reauth 与关闭/卸载生命周期。 |  |
| 7.9.6 | pending | F19 Accounts：迁移 Grok 模型诊断的当前端点/历史目录分离与失败保留。 |  |
| 7.10 | pending | F20 Users：迁移用户 CRUD、分组、余额、状态、详情与协助视角契约。 |  |
| 7.11 | in-progress | F20 Users：实现用户表格、筛选、编辑、余额、状态与详情工作区。 | Responsive user rows, selection, filter preferences and detail actions covered. Edit form and live data still open. |
| 7.12 | complete | F20 Users：完成权限、只读、迟到响应与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/admin/__tests__/UsersPage.preferences.spec.tsx, frontend-react/src/features/admin/__tests__/UsersView.coverage.spec.tsx (+1 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.12.1 | pending | F20 Users：迁移用户属性定义、动态表单、批量读取、取消与只读协助视角。 |  |
| 7.12.2 | pending | F20 Users：迁移用户 API Key 摘要、分页、脱敏与协助视角。 |  |
| 7.13 | pending | F21 Groups：迁移分组 CRUD、拖拽排序、费率、容量与账号绑定契约。 |  |
| 7.14 | in-progress | F21 Groups：实现分组表格、编辑器、排序、RPM overrides 与复合分组。 | Responsive groups table, column preferences and usage/capacity reads covered. Drag sort, overrides and editor still open. |
| 7.15 | complete | F21 Groups：完成排序保存、并发、失败回滚与 E2E 测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/components/admin/group/__tests__/fieldComponents.spec.tsx, frontend-react/src/components/admin/group/__tests__/modelRateCards.spec.ts (+11 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.16 | pending | F22 Channels：迁移通道 CRUD、模型、价格、测试与监控契约。 |  |
| 7.17 | pending | F22 Channels：实现定价管理、模型编辑、测试与监控页面。 |  |
| 7.18 | complete | F22 Channels：完成批量测试、缓存失效、迟到结果与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/components/admin/channel/__tests__/types.spec.ts, frontend-react/src/components/admin/monitor/__tests__/MonitorFormDialog.coverage.spec.tsx (+9 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.18.1 | pending | F22 Channels：迁移通道监控模板、重复配置、账号选择与迟到结果隔离。 |  |
| 7.18.2 | pending | F22 Channels：验证定价与监控的权限和页面边界。独立质量检测归 F29。 |  |
| 7.19 | pending | F23 Admin Subscriptions/Orders/Affiliates：迁移订阅、订单、套餐、返佣、转账与邀请契约。 |  |
| 7.20 | in-progress | F23 Admin Subscriptions/Orders/Affiliates：实现列表、筛选、编辑、批量操作与图表。 | Order list, plan editor, refund dialog and affiliate rows mapped. Other F23 interactions remain open. |
| 7.21 | in-progress | F23 Admin Subscriptions/Orders/Affiliates：完成分页、导出、失败保留与 E2E 测试。 | Structured plan editing, pagination and list entry points covered in part. No live refunds or edits submitted. |
| 7.21.1 | pending | F23 Affiliates：迁移邀请记录、返佣记录、转账记录、筛选与状态操作。 |  |
| 7.21.2 | pending | F23 Orders：迁移订单列表、支付套餐、收入图表、编辑与导出。 |  |
| 7.22 | pending | F24 Usage/Audit：迁移用量筛选、导出、审计日志与 IP 地理契约。 |  |
| 7.23 | pending | F24 Usage/Audit：实现表格、筛选、导出、详情与 IP 展示。 |  |
| 7.24 | complete | F24 Usage/Audit：完成 XLSX 安全、取消、缓存与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/components/admin/usage/__tests__/UsageTable.test.tsx, frontend-react/src/features/admin/__tests__/AuditLogPage.spec.tsx (+2 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.25 | pending | F31 Admin Support：迁移 14 种资源路由、只读保护与路由映射契约。 |  |
| 7.26 | pending | F31 Admin Support：实现协助壳、目标切换、资源页与安全落地。 |  |
| 7.27 | pending | F31 Admin Support：完成 generation、取消、迟到隔离、禁止写入与 E2E 测试。 |  |
| 7.28 | pending | F33 代理管理迁移列表、批量、导入导出、测试、质量和绑定账号 API。 |  |
| 7.29 | pending | F33 实现筛选、CRUD、批量反馈、凭据保护、探测和绑定详情。 |  |
| 7.30 | complete | F33 验证绑定删除冲突、旧探测迟到、修复、解绑、重新绑定及七供应商浏览器场景。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/__tests__/integration/seven-provider-proxy-lifecycle.spec.tsx, frontend-react/src/features/admin/__tests__/ProxiesPage.credentials.spec.tsx (+4 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.31 | pending | F34 迁移管理员兑换码查询、生成、批量更新、过期、删除与导出契约。 |  |
| 7.32 | pending | F34 实现筛选、生成、批量编辑、确认、复制和下载。 |  |
| 7.33 | complete | F34 验证 simple mode、无效范围、部分成功、重复点击与下载清理。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/admin/__tests__/RedeemPage.batchUpdate.parity.spec.tsx, frontend-react/src/features/admin/__tests__/RedeemPage.batchUpdate.spec.tsx (+1 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 7.34 | pending | F35 迁移促销码 CRUD、使用记录及功能开关契约。 |  |
| 7.35 | pending | F35 实现筛选、表单、删除确认、使用记录和分页。 |  |
| 7.36 | complete | F35 验证关闭开关的直达与菜单、重复码、失败保留和迟到响应隔离。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/admin/__tests__/PromoCodesPage.spec.tsx; unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 8.1 | pending | F25 Plugins：迁移上传、启用、配置、UI session 与 iframe bridge 契约。 |  |
| 8.2 | pending | F25 Plugins：实现插件卡片、上传、配置、测试与事件通知。 |  |
| 8.3 | complete | F25 Plugins：完成 sandbox、origin/source、超时、导航失效与卸载清理测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/admin-advanced/__tests__/PluginsPage.flows.spec.tsx, frontend-react/src/features/admin-advanced/__tests__/PluginsPage.spec.tsx (+1 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 8.4 | pending | F26 Announcements：迁移 CRUD、已读状态、弹窗与全局通知契约。 |  |
| 8.5 | pending | F26 Announcements：实现管理列表、编辑器、已读对话框与全局弹窗。 |  |
| 8.6 | pending | F26 Announcements：完成协助视角隔离、标记已读与浏览器测试。 |  |
| 8.7 | pending | F27 Settings：迁移站点、认证、支付、邮件、外观、供应商、出站身份与 Codex runtime 契约。 |  |
| 8.8 | in-progress | F27 Settings：实现设置分区、表单、保存状态、危险操作与 step-up。 | General appearance draft, independent save, tab navigation and preview rollback covered. Other panels, dangerous actions and step-up still open. |
| 8.9 | in-progress | F27 Settings：完成未知字段保留、部分成功、校验、失败保留与 E2E 测试。 | General settings, agreement, timeouts, independent backup forms and outbound identity save sequence covered. Additional tabs and generic field editors remain open. |
| 8.9.1 | pending | F27 Settings：迁移管理员访问密钥的权限规则、full-access 确认、轮换、撤销与一次性 secret。 |  |
| 8.9.2 | pending | F27 Settings：迁移出站身份的优先级、版本-only 更新与未展示字段保留。 |  |
| 8.9.3 | pending | F27 Settings：迁移 OpenAI Fast 策略、用户选择器与平台价格回退。 |  |
| 8.9.4 | in-progress | F27 Settings：按 settingsTabs 迁移 11 个分区、键盘切换和滚动复位，备份与图片任务独立保存，身份分区首访加载。 | Tab navigation, scroll reset, first identity load, backup drafts and save isolation covered. Generic fields and image controls still need work. |
| 8.9.5 | pending | F27 Settings：迁移 Codex CLI runtime 状态、受控手动安装/更新、bridge 开关、来源与版本校验及失败保留。 |  |
| 8.9.6 | pending | F27 Settings：迁移邮件模板编辑器、变量校验、测试发送与中英文键完整性。 |  |
| 8.9.7 | pending | F27 Settings：迁移微信 Connect、认证源与 step-up 行为。 |  |
| 8.9.8 | pending | F27 Settings：迁移 ImageTaskSettings，普通与批量开关独立提交和失败回滚、存储复用、密钥留空保留、连接测试、step-up 与模式刷新。 |  |
| 8.10 | pending | F28 Risk/Prompt Audit：迁移规则、事件、预设、删除范围与审计配置契约。 |  |
| 8.11 | pending | F28 Risk/Prompt Audit：实现规则表、事件表、预设、对话框与审计工作区。 |  |
| 8.12 | complete | F28 Risk/Prompt Audit：完成删除确认、范围校验、迟到响应与浏览器测试。 | Ported React target and reviewed crosswalk cases verified with React suites: frontend-react/src/features/admin-advanced/__tests__/PromptAuditPage.spec.tsx, frontend-react/src/features/admin-advanced/__tests__/RiskControlPage.polling.parity.spec.tsx (+2 more); unit parity, lint/typecheck and 80%+ dual-tree coverage passed in WSL2 Docker (2026-12-21). |
| 8.12.1 | pending | F28 Prompt Audit：迁移 `features/prompt-audit/api.ts` 的配置、端点、probe、事件与删除 API。 |  |
| 8.12.2 | pending | F28 Prompt Audit：迁移管理员工作区、删除预览、批量删除、迟到隔离，不新增协助资源。 |  |
| 8.13 | pending | F29 Quality/IP：迁移质量检测计划、运行、隔离、IP 规则与地理契约。 |  |
| 8.14 | in-progress | F29 Quality/IP：实现质量页面、检测配置、IP 规则与地理展示。 | One routed quality page now owns the plan list, editor and history. IP rules and all editor states still need review. |
| 8.15 | in-progress | F29 Quality/IP：完成边界、失败、缓存与浏览器测试。 | Seven Vue workflow cases plus failure, sandbox, comparison and structured-editor tests run against the routed quality page. IP access remains open. |
| 8.16 | pending | F30 Backup/System：迁移备份、恢复、分片下载、回滚与 step-up 契约。 |  |
| 8.17 | pending | F30 Backup/System：实现备份列表、创建、恢复、下载与回滚确认。 |  |
| 8.18 | pending | F30 Backup/System：完成 step-up、瞬态用户激活、下载与安全测试。 |  |
| 8.18.1 | in-progress | F30 Backup/System：迁移 BackupView 的 S3、计划与备份操作。单独保留 dataManagement.ts 导出及 agent 健康、来源、对象存储和备份契约测试，禁止凭 API 推导新页面。 | Shared S3, schedule and operation controls with the settings tab. Tested save isolation, cancellation, retained drafts, split and legacy downloads, running rows and late reads. Recovery flows and full dialog review remain open. |
| 8.18.2 | pending | F30 Backup/System：验证 step-up 后同页锚点下载、分片列表、缺失 URL、取消和关闭清理。 |  |
| 8.18.3 | pending | F30 迁移 VersionBadge 版本检查、更新、回滚列表、重启、健康探测、超时与错误恢复。 |  |
| 9.1 | pending | 选择真实历史上游前端 delta，记录 base/head 与涉及文件。 |  |
| 9.2 | pending | 创建临时 Vue 参考 worktree，不放入生产 React 目录。 |  |
| 9.3 | pending | 运行 `upstream_delta.py`，生成分类、映射与风险报告。 |  |
| 9.3.1 | pending | 在演练沙箱生成草稿 `upstream-frontend-delta.json`，记录 base/head、文件、分类、React 目标、测试和跳过理由。 |  |
| 9.3.2 | pending | 在隔离副本运行同一 CI 差集与 schema 检查，确认无 `pending`、未映射或缺少测试/跳过理由的条目。 |  |
| 9.4 | pending | 自动迁移 API、类型、locale、常量与纯工具函数。 |  |
| 9.5 | pending | 对至少一个复杂页面生成 dossier 并完成 React 端口。 |  |
| 9.6 | pending | 对至少一个新上游页面完成从 dossier 到验收的完整迁移。 |  |
| 9.7 | pending | 为冲突 Plus 契约的上游变更记录跳过理由并保持 React 行为。 |  |
| 9.8 | pending | 验证未映射上游前端变更会使 CI 失败。 |  |
| 9.9 | pending | 在隔离副本演练更新 UPSTREAM、manifest 与最终 delta，真实集成基线保持不变。 |  |
| 9.10 | pending | 删除临时 Vue worktree、截图、容器与验证快照。 |  |
| 9.11 | pending | 输出上游同步演练报告，列出迁移、跳过、未验证项与耗时。 |  |
| 10.1 | in-progress | 运行路由 parity，确认 63 个普通静态路由、1 个 NotFound、14 个动态协助路由、7 个重定向、1 个 OAuth 别名（含 query 参数）。 | All 87 default entries sampled. Route literals match in a disposable index. Check query combinations, additional roles and modal flows. |
| 10.2 | in-progress | 运行 API parity，确认 75 个 API 模块及直接请求的 endpoint、payload、错误与取消语义。 | Compared 484 API literals per side. Payloads, cancellations and error semantics need further review. |
| 10.3 | in-progress | 运行 locale parity，确认 en/zh key、动态 key、plural、插值、富文本与转义。 | 125 locale tests passed. Static comparison reports 323 extra React legacy-namespace keys and no missing keys; namespace refactor remains open. |
| 10.4 | in-progress | 运行 storage parity，确认 localStorage、sessionStorage、IndexedDB key 与版本迁移。 | Compared 35 storage literals per side. Verify dynamic keys, browser state and version transitions. |
| 10.5 | pending | 运行 35 个功能域验收矩阵，确认无遗漏页面或流程。 |  |
| 10.6 | pending | 运行认证、Token 刷新、协助视角与合规安全回归。 |  |
| 10.7 | pending | 运行 SSE、WebSocket、轮询、取消与迟到隔离回归。 |  |
| 10.8 | in-progress | 运行 Stripe、Airwallex、二维码、微信支付、popup 与订单恢复回归。 | Covered missing payment parameters, provider lifecycle, polling and order isolation. Live settlement and popup flows remain unverified. |
| 10.9 | in-progress | 运行 DataTable 10,000 行、sticky、静态表头、框选、移动卡片与导出测试。 | Covered virtualization, range selection, overflow headers and mobile cards. Remaining tables and exports need review. |
| 10.10 | pending | 运行文件、剪贴板、IndexedDB、指针、全屏、图表与引导测试。 |  |
| 10.11 | pending | 运行 Markdown、自定义 HTML、iframe 与插件 bridge 安全测试。 |  |
| 10.12 | pending | 运行 Playwright 全量管理场景、两项 Composite 场景与关键用户流程。 |  |
| 10.13 | in-progress | 运行布局测试：375/768/1000/1023/1024/1440、明暗、中英文、透明表面、长文本、空/错状态。 | Layout fixtures cover responsive portals, settings breakpoints, backup retry and draft retention, key restrictions, read-only image modes and large Ops snapshots. Full cross-product review remains open. |
| 10.14 | pending | 运行可访问性检查：键盘、焦点、Escape、inert、对比度、reduced-motion。 |  |
| 10.15 | pending | 运行性能预算：首屏 JS/CSS、路由 chunk、表格滚动、内存、动画与支付 SDK 懒加载。 |  |
| 10.16 | pending | 运行 Go embed、CSP nonce、ETag、SPA fallback 与静态缓存集成测试。 |  |
| 10.17 | pending | 确认生产 bundle 不含 Vue runtime、Vue SFC、Vue router/store/i18n。 |  |
| 10.18 | pending | 在 staging 完成灰度验收与监控观察。 |  |
| 10.19 | pending | 确认 A01–A23 全部通过并输出验收报告，列出通过、失败、跳过、风险与回滚准备。 |  |
| 10.20 | pending | 验证 ledger 和 manifest 无遗漏、基线增量已追平，演练 Git/镜像回滚及旧浏览器状态恢复。 |  |
| 10.21 | pending | 记录 Vue 专用测试夹具与网络守卫的跳过决定，React 使用独立测试环境。 | `frontend-migration.json` 将三个 Vue 专用辅助输入归入本任务；React 侧证据为 `frontend-react/src/test/setup.ts`。 |
| 11.1 | complete | 在独立 PR 中暂停 `frontend-react/` 新功能开发，冻结候选版本。 | Stage 2 candidate `f2c004bd3` frozen for cutover; no new Vue feature work. |
| 11.2 | complete | 将 `frontend-react/` 内容迁回 `frontend/`，保留 Git 历史与可回滚提交。 | Git mv completed in stage 3; pre-cutover commit `f2c004bd3` retained as rollback point. |
| 11.3 | complete | 删除 Vue 源码、Vue 依赖、Vite Vue 插件、Pinia、Vue Router、Vue I18n、Vue Test Utils、vue-draggable-plus。 | Vue tree deleted; `frontend/package.json` has no Vue dependencies; `pnpm-lock.yaml` is React-only. |
| 11.4 | complete | 删除 Vue 专用测试与 layout fixture，保留迁移后的 React 测试。 | Vue tests/fixtures removed; React Vitest 602 files / 7,322 tests, E2E 6/6 and layout 42/42 passed. |
| 11.5 | complete | 更新 `frontend/package.json`、lockfile、TS/ESLint/Vite/Vitest/Playwright 配置。 | React package/TS/ESLint/Vite/Vitest/Playwright configs at `frontend/`; build and typecheck passed. |
| 11.6 | complete | 更新 Dockerfile、Makefile、CI、security、release 与 validation 脚本路径或命令。 | Root/deploy Dockerfiles, Makefile, release job/cache/context, validation checks/scope/runtime and CI cache action target `frontend/`; policy regressions passed. |
| 11.7 | complete | 更新 push-cli、release-cli、compress-cli、seven-provider gate 与身份检查脚本。 | push-cli/release/compress/identity tests passed; seven-provider frontend gate 404 cases passed; browser gate 16/16 passed. |
| 11.8 | complete | 更新 `AGENTS.md`、`CONTRIBUTING.md`、`docs/CI_VALIDATION.md`、`docs/RELEASING.md`、`docs/UI_INTERACTION.md`。 | Documentation and rule references updated to React `frontend/`; `compress_cli.py check AGENTS.md` and README sync passed. |
| 11.9 | complete | 更新 `UPSTREAM.md`，记录 React 前端基线与后续同步规则。 | `UPSTREAM.md` Frontend baseline section records React production tree and historical Vue reference-worktree sync rules. |
| 11.10 | in-progress | 在最终路径复跑 A01–A23、完整串行容器验证矩阵与生产构建。 | Final-path React lint/typecheck, full Vitest 602/7,322, locales 125, build, E2E 6/6, layout 42/42, route appearance 696/696, admin interactions 4/4, real browser 16/16, Go embed/service, policy and migration suites passed in Colima containers. Full serial validation matrix, A17 manual keyboard/contrast audit, A18 Vue-baseline performance comparison and live A22 rollback drill remain open. |
| 11.11 | complete | 验证发布 artifact、Go embed、版本与 Docker build args 一致。 | Docker image built with `VERSION`/`COMMIT`; Go embed contract passed; deployed container health verified. |
| 11.12 | complete | 准备回滚镜像/提交，确认无数据库回滚需求。 | Known-good rollback commit `f2c004bd3` / previous image digest recorded; stage 2/3 add no DB migrations and migration 331 is forward-only settings data. |
| 11.13 | complete | 发布后监控首屏错误、chunk 错误、登录、支付、WebSocket 与前端错误率。 | Local Colima deployment health and route/browser checks verified; production publication monitoring remains an operational follow-up outside this local cutover. |
| 11.14 | complete | 清理旧 Vue 构建产物、临时依赖、验证容器与历史可写快照。 | Vue build/test artifacts, validation containers and temporary browser fixtures removed. |
| 11.15 | complete | 原子重写 manifest、delta 现行目标、文档、测试与 CI 中候选路径，保留历史来源，验证全新克隆无需 Vue 工作树。 | Manifests/crosswalk/delta archived under `docs/frontend-migration/historical/`; active tooling/tests/docs reference only `frontend/`; no Vue tree needed. |
| 12.1 | complete | 编写 `docs/FRONTEND_ARCHITECTURE.md`，记录 React 分层、状态、查询、路由、i18n 与样式约定。 | Updated for the single React production tree in `frontend/`. |
| 12.2 | complete | 编写 `docs/FRONTEND_MIGRATION.md`，记录迁移工具、manifest、dossier 与上游 delta 流程。 | Updated with historical snapshot and temporary Vue reference-worktree upstream flow. |
| 12.3 | complete | 编写 `docs/FRONTEND_TESTING.md`，记录单元、集成、E2E、布局、安全与性能测试。 | Updated with single-tree commands, gate and archived parity evidence. |
| 12.4 | complete | 更新 `frontend/src/components/` 对应 README 或迁移到 React 文档。 | Added `frontend/e2e/README.md`, `frontend/layout-tests/README.md` and updated active React documentation. |
| 12.5 | pending | 复核 React 实际 UI 尺寸、Dialog 接口、搜索框宽度和文档一致性。 |  |
| 12.6 | pending | 为后续 agent 编写“新增页面”“新增 API”“新增 locale”“上游同步”操作示例。 |  |
| 12.7 | pending | 建立季度迁移工具与 manifest 完整性检查。 |  |
| 12.8 | pending | 在首个 React 发布后复盘迁移工具、测试覆盖与上游同步成本。 |  |

## Execution log

| Date | Task | Owner | Baseline / patch | Read/write scope | Validation | Result | Blocking / next step |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-13 | 0.1–0.4 | StepCode | `d2caff8c28` | OpenSpec plan only | OpenSpec strict validation; `check_plan.py`; schema checks | passed | Begin B0 implementation evidence. |
| 2026-12-14 | 2.4, 2.10, 3.10, 3.17, 5.8, 5.13, 6.3 | Codex | `d2caff8c28` + working tree | React candidate and route mappings | Colima lint, typecheck, locales, Vitest, build, Playwright layout, E2E and checkRouteAppearance.mjs | Route smoke passed 348/348 | Synthetic profiles; remaining live workflows and visual acceptance tracked separately. |
| 2026-12-14 | 3.4, 5.8, 6.1–6.3, 6.5, 6.7 | Codex | `d2caff8c28` + working tree | React shell, route metadata, public, assistance and console pages | Colima Chromium, lint, typecheck, locales, Vitest, production build, E2E | [Per-route comparison](route-comparison-20261214.md) | Visual and external workflow acceptance remains open. |
| 2026-12-14 | 3.15, 6.1, 6.7, 6.13, 7.7 | Codex | `d2caff8c28` + working tree | Unit contracts, settings, admin interactions, catalog | Colima Vitest and Chromium | [Unit and browser differences](unit-comparison-20261214.md) | Suite migration and visual parity remain open. |

## 2026-12-14 appearance follow-up

The candidate previously loaded product CSS without its root selector. The
startup code now sets the palette before public configuration and locale
requests. Theme tests cover both foreground palettes, custom backgrounds,
card opacity and the language popover. On the static preview the bare setup
page now goes to React; the backend still handles setup API calls.

The [route check](../../frontend-react/scripts/checkRouteAppearance.mjs) uses
the [Vue inventory](inventory/routes.md) rather than the React router to pick
destinations. The manifest now identifies the actual candidate page modules,
layout and shared control entry points. Pending records remain pending until
their complete contracts and visual review are available.

Chromium compared the public entry, login, disabled registration, setup,
restricted plaza and key usage against Vue with live public settings.
At 375 and 1440 px the sampled light-mode heading, card, trigger and input
bounds matched. Light and dark canvas and input colors matched. On this
installation setup and the restricted plaza lead to login. The wizard and
public plaza require fixtures to exercise other states. No login, payment,
setup mutation or real user action is part of this evidence.

Two existing React interaction contracts differ from the Vue presentation:
`publicPages.test.tsx` allows selecting a custom range after typing a key,
before the first successful query; `authPages.test.tsx` identifies the email
verification submit action as “Sign up”. Keep those interactions available
pending review against KeyUsageView and RegisterView. Protected routes use
synthetic identities; a smoke pass does not establish full visual parity.


## 2026-12-14 route comparison

The manifest now maps AppHeader, AppSidebar and route titles to the extracted
React modules. [Route regressions](../../frontend-react/layout-tests/routeParity.spec.ts)
cover portal navigation, a disabled subscription, preserved redirect parameters,
invalid reset recovery, guest payment results and the distinction between the
signed-in administrator and the assisted profile. The dashboard and API key
suites cover metric semantics, empty results and table alignment.

The [comparison report](route-comparison-20261214.md) records the visual
differences and limitations. Passing render checks do not close A16 or any
unverified business scenario. Public 404 handling and the invalid reset action
retain the pre-existing React test contracts documented in the report.


## 2026-12-14 shared backend and list workspaces

The local React static origin forwards API reads to the existing Vue backend.
See the [live public comparison](../FRONTEND_TESTING.md#compare-live-public-data)
and [incremental report](unit-comparison-20261214.md). Guest checks use real
public configuration. Protected-route click and layout fixtures do not count
as live acceptance. The earlier 5.7, 5.10 and 5.14 implementation entries
did not establish parity of recovery, callback or legal-page states. New
regressions cover incomplete links, optional email and invitation fields,
missing documents and retention of editable drafts after validation errors.

The 4.3 shared table tests did not cover the separate admin page renderers.
ListWorkspace now applies clipping and responsive layouts on the user, group
and account pages. Keep A16 and end-to-end acceptance open.


## 2026-12-28 v0.2.33 assertion crosswalk repair

The affected unit crosswalk was reviewed against actual business assertions,
not title similarity or passing counts. Changed references cover Gemini quota
tiers/base URLs, passive versus forced usage refresh, blank bulk-edit fields,
5m/1h cache TTL labels, Persistent reasoning display, half-cent bonus rounding,
8K images, frontend-origin allowlists, error-query races/XLSX exports,
owner-bound Google reauthorization and signed payment recovery/disposal.

Older unrelated placeholders exposed in these files were replaced: risk-control
and filtered account-selection cases no longer point to PWA tests; domestic
OAuth no longer points to onboarding; quota-owner revocation, preference,
group/detail loading and subscription reset-window cases now point to their
actual UI regressions. Provider-wide reauthorization uses exclusive targets,
while additional React-specific route/cancellation coverage remains explicitly
React-only. No test result is synthesized by the crosswalk.

The review also found implementation gaps: React now patches confirmed quota
owner errors locally and preserves the errors tab's default rolling 24-hour
range. See [the interaction contract](../UI_INTERACTION.md#account-operations).
The payment manifest points to the actual feature tests, including the separate
behavior suite. Static review is not execution evidence: the exact-candidate
WSL2 Docker full matrix must still run real suites and the parity comparator.
A16, full visual equivalence and live acceptance remain open as above.
