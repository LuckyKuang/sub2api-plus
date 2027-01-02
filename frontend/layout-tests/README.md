# Frontend layout tests

The layout suite uses Playwright against the Vite development server and runs
only inside the repository validation container:

```bash
pnpm --dir frontend run test:layout
```

`playwright.config.ts` starts Vite on port 3001 unless
`SUB2API_LAYOUT_BASE_URL` is set. The specs in this directory cover shared
shell geometry, appearance and theme persistence, console surfaces, and route
parity behavior without backend accounts or external services. They complement
the runtime E2E checks and the real-service management suite.
