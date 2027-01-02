# Frontend upstream sync baseline

Retained for periodic upstream Vue-to-React synchronization. The production
frontend is the React tree in `frontend/`; upstream `Wei-Shaw/sub2api` remains
a Vue reference input. Never merge upstream Vue sources into production
`frontend/`; inspect them in a temporary worktree instead.

- `historical/frontend-migration.json` — Vue input-to-React target mapping baseline.
- `historical/upstream-frontend-delta.json` — last recorded upstream frontend delta.

Tooling lives in [`tools/frontend-migrate/`](../../tools/frontend-migrate/README.md).
Earlier migration records remain available in Git history.
