# Frontend Architecture

## Runtime

The production frontend is a React 19 + TypeScript + Vite static SPA built from
`frontend/` to `backend/internal/web/dist` with Vite base `/`. It keeps the
existing Go `embed.FS` delivery contract, public-config injection, CSP nonce,
ETag, SPA fallback and hashed-asset caching. React Router owns client routing;
TanStack Query owns server state; Zustand owns cross-page client state.

The production tree must not import Vue runtime, Vue Router, Pinia, Vue I18n or
Vue SFC files. Historical Vue sources remain available only through Git history
and the archived migration evidence under
[`frontend-migration/`](frontend-migration/README.md).

`FrontendServer` owns one embedded filesystem, HTML template and HTML cache at
`dist/` root. It serves static files directly from the root and returns the
React `index.html` for SPA routes. HTML responses carry no flavor header or
cookie-based `Vary`; the frontend switcher, `frontend_default` setting and
preference cookie APIs were removed in stage 2.

Forms are implemented as React components. Some ported screens still use the
local compatibility layer in `src/lib/vueCompat.ts` and
`src/lib/vueCompatServices.ts`; new work should use direct React state and
effects unless it is repairing an existing port. Use
`src/components/common/DataTable.tsx` and `Pagination.tsx` for console tables.
Some screens still use the older record list in `features/admin/AdminUI.tsx`.
Track those conversions in the historical migration ledger.

The Ops dashboard reads the snapshot and advanced refresh settings. It
refreshes the five-hour switch trend and concurrency on the same cadence.
The default concurrency view groups rows by platform. Platform and group
filters narrow that view to groups and accounts respectively. The user view
requests user concurrency only when selected. Opening this dashboard does
not start a QPS WebSocket subscription.

The account list queues eligible usage reads together on screens at least
768 px wide. Each row can supersede its part of a batch with a direct read.
A delayed batch must leave newer data and errors alone. When a batch
request fails, retain a matching observation with its failure warning and
allow retry. Never carry the previous account’s reading to a new row. A successful daily
statistics response can omit rows with zero use. Failed reads must remain
distinguishable from zero use. The priority control writes only the edited
row and drops pending changes when entering assistance.

The backup settings tab and standalone page use the same storage, schedule
and operation controls with `src/api/admin/backup.ts`. Each form saves
independently. Changing tabs preserves drafts. Storage reads only populate
editable fields and always leave the secret input empty. The global site
settings payload never includes the backup forms.

The MCP settings page queries the server URL and application grants
independently. A failed configuration read leaves the endpoint empty.
Successful revocation updates the selected grant in its scoped query
without refreshing unrelated user data.

## Theme and static serving

The document root carries `data-product-ui` so product tokens apply to the
app and portals. Before locale or settings requests, boot reads the saved
`theme` choice or the OS preference. Manual changes toggle the root `dark`
class and persist the choice. `utils/consoleAppearanceApply.ts` supplies both
palettes, card and mask opacity, and enables the configured background only
after the current image loads. Settings changes refresh the shared public state.

For a separate static preview, the React development server uses `/` as its
base and proxies API calls to the backend. Production HTML references root
`/assets/` files; HTML remains uncached and missing hashed assets fall back to
the SPA shell.

## Layers

- `src/main.tsx`: boot, initial theme and injected public settings.
- `src/app`: providers, error recovery and application shell.
- `src/router/index.tsx`: lazy routes, redirects and access guards.
- `src/api`: Axios transport, DTOs, errors, cancellation and auth headers.
- `src/features/<domain>`: pages, feature components, hooks and tests.
- `src/components/common`: shared accessible controls and table primitives.
- `src/styles`: migrated CSS variables, Tailwind v4 layer sources and console tokens.
- `src/i18n`: dynamic English/Chinese resources and runtime helpers.

Shared modules must not import pages. Query keys include user, assistance
target, locale and relevant environment dimensions. Mutating requests do not
retry automatically. Effects cancel subscriptions, requests and timers on
cleanup, including React StrictMode remounts.

## Historical migration sources

The pre-cutover Vue inventory, route ownership, feature matrix, acceptance
matrix and ledger are preserved as historical snapshots under
[`frontend-migration/`](frontend-migration/README.md). The current production
frontend is the single React tree in `frontend/`; the archived Vue paths are not
active source inputs.

## Design system

Reuse the existing token ladder and the CSS-first Tailwind v4 theme in
`src/style.css` (`tailwind-base.css`, `tailwind-components.css` and
`tailwind-utilities.css` preserve the v3 cascade order). The v3 sRGB palette,
preflight defaults, radius/shadow ladder and `space-y-*` sibling spacing are
pinned for equivalence; new component CSS that uses `@apply` outside the main
entrypoint must declare `@reference "../style.css"` (or the matching relative
path). Semantic tokens, control heights, filter widths, surface opacity and
radius roles remain owned by the migrated stylesheets. Overlays use a single
focus stack with Escape ordering, focus restoration, scroll lock and `inert`
handling. Tables use the shared record card presentation, numbered pagination
and one overflow action menu.

## Security boundaries

Authentication, assistance scope, compliance events, canonical content audit,
payment callbacks and plugin iframe bridges retain their existing ordering and
validation rules. No change may move a side effect ahead of the ingress audit
boundary or persist sensitive content in query caches, logs or screenshots.
