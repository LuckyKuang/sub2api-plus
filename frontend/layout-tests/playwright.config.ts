import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'

if (process.platform !== 'linux' || process.env.SUB2API_IN_VALIDATION !== '1' || !existsSync('/etc/sub2api-validation')) throw new Error('Layout regressions must run inside the repository validation container')

export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: 'list',
  // WSL2 cold route compilation can exceed Playwright's default navigation/expect windows.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { baseURL: process.env.SUB2API_LAYOUT_BASE_URL || 'http://127.0.0.1:3001', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Playwright runs webServer commands from this config directory; pnpm needs --dir to
  // resolve the frontend package's binaries from there.
  webServer: process.env.SUB2API_LAYOUT_BASE_URL ? undefined : { command: 'pnpm --dir .. exec vite --port 3001', url: 'http://127.0.0.1:3001', reuseExistingServer: false, timeout: 120_000 },
})
