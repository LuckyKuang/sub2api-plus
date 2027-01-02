Sub2API Plus v0.2.33+custom.002

## Highlights

- Refresh the React console with a solid-color design system, rounded shell cards, inline labeled filters, consistent record tables, edge-inset columns and fixed bottom pagination.
- Redesign the user dashboard (model distribution left / token trend right, platform breakdown left / recent usage right with equal height and internal scrolling), default both dashboards to today with hourly granularity, move granularity controls onto the Token Usage Trend and Recent Usage (Top 12) cards, and link granularity to range presets so This Month selects daily.
- Add the admin group balance ledger endpoints (`GET /admin/users/:id/group-balances`, `POST /admin/users/group-balances/available`) with `users.balance.read` authorization and sensitive-read audit; add `subscription_plans.recommended` via migration 332 and expose it on public, checkout and admin plan APIs with an admin toggle.
- Improve the profile overview (64px avatar, full-width metric cards aligned with group balances), API key endpoint latency probing, collapsible subscription history, the settings save dock, operations fullscreen, sidebar hover states and light-theme border contrast.
- Codify the two-stage PR release flow (ordinary PRs merge to `main` first; `release/*` branches contain only release preparation metadata) and trim `UPSTREAM.md` to the most recent 10 release mappings.

## Changed

- Dark theme adopts WorkBuddy-style neutral surfaces (`#1f1f1f` canvas, `#242424` cards) while preserving custom background images; gradients are replaced with solid single-tone colors across buttons, charts, progress bars, logos and badges.
- The administrator dashboard granularity selectors live on the Token Usage Trend and Recent Usage (Top 12) cards and share one state; the user dashboard labels its date picker with "Time Range:" and follows the same preset linkage.
- API key endpoint rows show custom endpoint names in green, measure `/health` latency in the browser, show "Unreachable" only when the probe fails, and offer a refresh action.
- Subscription history is collapsed by default and expands into a compact row list with a buy-again action.
- Frontend dependency overrides updated for minimatch, ws and js-yaml advisories; stale `go.sum` entries removed by `go mod tidy`.

## Compatibility and migration

- Migration 331 switches the persisted legacy `frontend_default` value from Vue to React for existing deployments; an administrator may still set the global default back to Vue while the dual-SPA rollback window remains open.
- Migration 332 adds `subscription_plans.recommended` and marks the first for-sale plan (ordered by `sort_order`, then `id`) as recommended to preserve the previous first-card ribbon. Existing plans otherwise stay unmarked until an administrator enables the toggle.
- Use the normal forward-only database migration flow; back up the database before upgrading.

## Known issues

- None.

## Upstream baseline

Official release: v0.2.33
Official commit: efc24fdc0bc22376cb0c5652960c4637269155b9
