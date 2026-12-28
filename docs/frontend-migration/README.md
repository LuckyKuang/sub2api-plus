# Frontend migration historical archive

This directory preserves the evidence from the Vue-to-React frontend migration.
The migration completed in stage 3: the production frontend is now the React
application in `frontend/`, and Vue sources, dependencies, tests and dual-tree
tooling have been removed.

Historical artifacts:

- `historical/frontend-migration.json` — pre-cutover Vue input-to-React mapping.
- `historical/frontend-unit-crosswalk.json` — reviewed Vue/React unit case crosswalk.
- `historical/upstream-frontend-delta.json` — historical upstream synchronization delta.
- `inventory/` — frozen pre-cutover inventory and feature matrix.
- `ledger.md` — durable migration task ledger and cutover evidence.
- `acceptance-matrix.md`, route/unit comparison reports and playbooks — review
  records from the migration period.

Historical Vue sources can be inspected through Git history or a temporary
worktree; do not merge them back into the production `frontend/` tree. The
archived tooling in `tools/frontend-migrate/` accepts `--root` so it can inspect
such a reference worktree.
