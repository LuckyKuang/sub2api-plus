import { defineConfig, devices } from '@playwright/test'

const external = Boolean(process.env.SUB2API_E2E_BASE_URL)

export default defineConfig({
  testDir: '.',
  testMatch: external ? '**/*.spec.ts' : '**/runtime.spec.ts',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: 'list',
  // WSL2 cold Vite dependency scans can take over 30 seconds before the first navigation.
  timeout: external ? 120_000 : 90_000,
  ...(external ? { expect: { timeout: 15_000 }, outputDir: process.env.SUB2API_E2E_OUTPUT_DIR || '/tmp/sub2api-browser-results' } : {}),
  use: external
    ? {
        ...devices['Desktop Chrome'],
        baseURL: process.env.SUB2API_E2E_BASE_URL,
        viewport: { width: 1600, height: 1100 },
        locale: 'en-US',
        actionTimeout: 15_000,
        navigationTimeout: 20_000,
        // Real login and account forms contain fixture credentials. Do not retain
        // browser snapshots, traces, or videos containing them.
        trace: 'off',
        screenshot: 'off',
        video: 'off',
      }
    : {
        baseURL: 'http://127.0.0.1:3000',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
      },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: external ? undefined : { command: 'pnpm dev', url: 'http://127.0.0.1:3000', reuseExistingServer: false, timeout: 120_000 },
})
