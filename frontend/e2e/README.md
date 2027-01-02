# Frontend E2E tests

The production React frontend uses Playwright for local runtime checks:

```bash
pnpm --dir frontend run test:e2e
```

`playwright.config.ts` starts the Vite development server on port 3000 unless
`SUB2API_E2E_BASE_URL` is set. `runtime.spec.ts` covers public navigation,
protected-route redirects, guest 404 recovery and password-reset safety with
controlled public-settings responses; no backend is required for the default
run.

Run browser validation inside the repository validation container. The separate
real Chromium seven-provider management suite is launched by
`python3 tools/run_seven_provider_browser.py` with disposable PostgreSQL/Redis
services and `SUB2API_E2E_ISOLATED=1`.
