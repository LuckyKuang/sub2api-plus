import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: 'list',
  // WSL2 cold Vite dependency scans can take over 30 seconds before the first navigation.
  timeout: 90_000,
  use: { baseURL: process.env.SUB2API_E2E_BASE_URL || 'http://127.0.0.1:3000', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.SUB2API_E2E_BASE_URL ? undefined : { command: 'pnpm dev', url: 'http://127.0.0.1:3000', reuseExistingServer: false, timeout: 120_000 },
})
