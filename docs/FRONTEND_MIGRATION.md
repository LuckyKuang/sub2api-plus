# Frontend Migration

## Source of truth

The migration is tracked by [`frontend-migration.json`](../frontend-migration.json),
the durable [ledger](frontend-migration/ledger.md), generated
[inventory](frontend-migration/inventory/README.md) and the schemas in
[`tools/frontend-migrate/schemas/`](../tools/frontend-migrate/schemas/).

`frontend-migration.json` has one record per tracked input in the frozen
historical `frontend/` tree. During the dual-tree phase the generator and its
contract tests also accept tracked `frontend-react/` inputs; final cutover
rewrites current targets while preserving historical Vue sources.
`pending` and `in-progress` records may point at planned targets.
`ported` requires a real target, contract arrays, tests and sanitized evidence.
`skipped` is limited to inputs with no product behavior or explicitly excluded
upstream differences and requires a reason and evidence.

## Accepted behavior differences

Two public routes retain their React behavior by decision on 2026-12-15.
Guests who visit an unknown URL see the 404 page at that URL. The Vue guard
redirects guests to sign-in. An invalid reset link offers a new link and shows
a disabled submit button with no password fields. Vue omits the submit button.
Keep the React assertions in `frontend-react/e2e/runtime.spec.ts` and
`frontend-react/src/features/auth/__tests__/authPages.test.tsx`.
Record these two differences separately in visual reviews.

## Workflow

1. Regenerate and verify the inventory against the frozen Vue tree.
2. Generate a dossier for the Vue page or module.
3. Resolve every unknown component, directive, composable and store through the
   mapping registry.
4. Create an unverified React scaffold and enumerate success, failure, boundary
   and side-effect scenarios.
5. Implement the React target and requirement-based tests.
6. Run focused checks in the platform validation container.
7. Render and inspect the page in a real browser at the required viewports,
   themes and languages.
8. Update the manifest and ledger together; only then mark the task complete.

## Upstream synchronization

Upstream Vue remains a reference input. Every synchronization records the exact
base/head pair and every added, modified or deleted frontend path in
`upstream-frontend-delta.json`. Each entry is migrated or explicitly skipped.
CI recomputes the trusted diff and rejects missing, duplicated, substituted,
pending or untested entries.

## Commands

The maintained tool entrypoints and their tests are documented in
[`tools/frontend-migrate/README.md`](../tools/frontend-migrate/README.md). Formal
checks run only in the repository validation container; see
[`FRONTEND_TESTING.md`](FRONTEND_TESTING.md).
