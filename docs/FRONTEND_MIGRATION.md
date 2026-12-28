# Frontend Migration

## Historical snapshot

The Vue-to-React migration is complete. The repository now contains one React
frontend in `frontend/`; Vue sources, dependencies, tests and dual-tree tool
entrypoints were removed in stage 3. The migration records are retained as
historical snapshots for provenance:

- [`historical/frontend-migration.json`](frontend-migration/historical/frontend-migration.json)
- [`historical/frontend-unit-crosswalk.json`](frontend-migration/historical/frontend-unit-crosswalk.json)
- [`historical/upstream-frontend-delta.json`](frontend-migration/historical/upstream-frontend-delta.json)
- [`ledger.md`](frontend-migration/ledger.md), [`inventory/`](frontend-migration/inventory/README.md)
  and the route/unit comparison reports under `frontend-migration/`

These files record the pre-cutover Vue inputs and review evidence. They are not
active build inputs, and the current `frontend/` tree is React. Historical Vue
sources remain available through Git history (the commit before the stage-3
cutover) and temporary reference worktrees.

## Accepted behavior differences

Two public routes retain their React behavior by decision on 2026-12-15.
Guests who visit an unknown URL see the 404 page at that URL. An invalid reset
link offers a new link and shows a disabled submit button with no password
fields. Keep the React assertions in `frontend/e2e/runtime.spec.ts` and
`frontend/src/features/auth/__tests__/authPages.test.tsx`.

## Historical migration workflow

The archived migration tooling in `tools/frontend-migrate/` remains available
for provenance and upstream-reference analysis. To inspect a historical Vue
input, create a temporary worktree from Git history and point the tool at it:

```bash
git worktree add /tmp/sub2api-vue-reference <pre-cutover-sha>
python3 tools/frontend-migrate/dossier.py --root /tmp/sub2api-vue-reference \
  --vue frontend/src/views/user/KeysView.vue --output /tmp/keys.json
```

Never merge the reference tree back into the production `frontend/` directory.
Delete the temporary worktree after the analysis.

## Upstream synchronization

Upstream `Wei-Shaw/sub2api` remains a Vue reference input. Every synchronization
records the exact base/head pair and every added, modified or deleted upstream
frontend path. The delta analysis runs against a temporary reference checkout
of that upstream pair, and each entry is mapped to the current React tree in
`frontend/` or explicitly skipped with a reason and evidence. Historical delta
documents are preserved in
[`historical/upstream-frontend-delta.json`](frontend-migration/historical/upstream-frontend-delta.json)
and Git history.

## Commands

The maintained tool entrypoints and their tests are documented in
[`tools/frontend-migrate/README.md`](../tools/frontend-migrate/README.md). Formal
checks run only in the repository validation container; see
[`FRONTEND_TESTING.md`](FRONTEND_TESTING.md).
