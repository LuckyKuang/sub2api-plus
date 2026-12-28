# Frontend Architecture

## Runtime

The target frontend is a React 19 + TypeScript + Vite static SPA. It keeps the
existing Go `embed.FS` delivery contract, public-config injection, CSP nonce,
ETag, SPA fallback and hashed-asset caching. React Router owns client routing;
TanStack Query owns server state; Zustand owns cross-page client state.

During the temporary dual-SPA migration, `frontend/` (Vue) and
`frontend-react/` (React) are both production trees. Production builds emit
`backend/internal/web/dist/vue` and `backend/internal/web/dist/react`, with
Vite bases `/__frontend/vue/` and `/__frontend/react/`. Both routers keep `/` as
the history base, so public and business URLs do not change. The candidate must
not import Vue runtime, Vue Router, Pinia, Vue I18n or Vue SFC files. After
acceptance, React moves to `frontend/` and the Vue tree is removed.

`FrontendServer` owns one filesystem, HTML template and HTML cache per flavor.
It selects the request template in this order: a valid `sub2api_frontend_v2`
cookie whose variant exists, the persisted `frontend_default` setting whose
variant exists, then React (falling back to Vue only when the React bundle is
absent). The legacy `sub2api_frontend` cookie is ignored so existing browsers
move to the React default. HTML responses carry `X-Frontend-Flavor` and
`Vary: Cookie`. Namespaced assets are served only from their owning variant;
missing assets return 404 instead of falling through to the other SPA.

Forms are implemented as React components. Much of the candidate was ported
from Vue templates and currently uses the local compatibility layer in
`src/lib/vueCompat.ts` and `src/lib/vueCompatServices.ts`; new work should use
direct React state and effects unless it is repairing an existing port. Use
`src/components/common/DataTable.tsx` and `Pagination.tsx` for console tables.
Some screens still use the older record list in `features/admin/AdminUI.tsx`.
Track those conversions in the migration ledger.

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

Administrators select the personal override or global default from the
VersionBadge dropdown. `GET /api/v1/admin/settings/frontend` returns the
current selection, `POST /api/v1/admin/settings/frontend/preference` sets or
clears the versioned browser cookie, and `PUT /api/v1/admin/settings/frontend/default`
updates the persisted default. Cookie writes are HttpOnly, SameSite=Lax,
Path=/, and Secure on HTTPS. A personal override affects only that browser;
clearing it resumes the global default. React is the default for new installs
and for legacy persisted `frontend_default=vue` rows (migration 331); the Vue
switcher remains available during the dual-SPA rollback window.

For a separate static preview, each development server still uses `/` as its
base and proxies API calls to the backend. Production HTML references only
`/__frontend/<flavor>/` assets. Root static resources selected by cookie also
carry `Vary: Cookie`; HTML remains uncached and missing hashed assets return
404.

## Layers

- `src/main.tsx`: boot, initial theme and injected public settings.
- `src/app`: providers, error recovery and application shell.
- `src/router/index.tsx`: lazy routes, redirects and access guards.
- `src/api`: Axios transport, DTOs, errors, cancellation and auth headers.
- `src/features/<domain>`: pages, feature components, hooks and tests.
- `src/components/common`: shared accessible controls and table primitives.
- `src/styles`: migrated CSS variables, Tailwind layer and console tokens.
- `src/i18n`: dynamic English/Chinese resources and runtime helpers.

Shared modules must not import pages. Query keys include user, assistance
target, locale and relevant environment dimensions. Mutating requests do not
retry automatically. Effects cancel subscriptions, requests and timers on
cleanup, including React StrictMode remounts.

## Parity sources

The durable migration inventory is under
[`frontend-migration/inventory/`](frontend-migration/inventory/README.md).
Route ownership is recorded in
[`route-owners.md`](frontend-migration/inventory/route-owners.md), embedded
features in [`module-feature-map.md`](frontend-migration/inventory/module-feature-map.md),
and acceptance in [`acceptance-matrix.md`](frontend-migration/acceptance-matrix.md).

## Design system

Reuse the existing token ladder and Tailwind 3 configuration. Semantic tokens,
control heights, filter widths, surface opacity and radius roles remain owned by
the migrated stylesheets. Overlays use a single focus stack with Escape ordering,
focus restoration, scroll lock and `inert` handling. Tables use the shared record
card presentation, numbered pagination and one overflow action menu.

## Security boundaries

Authentication, assistance scope, compliance events, canonical content audit,
payment callbacks and plugin iframe bridges retain their existing ordering and
validation rules. No migration may move a side effect ahead of the ingress audit
boundary or persist sensitive content in query caches, logs or screenshots.
