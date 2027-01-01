import { expect, test, type Page } from '@playwright/test'

// OpenSpec 3.10, 3.17, 5.13 and legacy product.css / HomeView / AuthLayout.
// Success: system palette and full/compact home. Failure: disabled or private plaza.
// Boundaries: saved choice vs OS, mobile widths, blank/custom content.
// Side effects: persist only manual changes, no form submit or premature plaza request.
async function settings(page: Page, overrides: Record<string, unknown> = {}) {
  const data = { site_name: 'Gateway', home_content: '', registration_enabled: true, ...overrides }
  await page.route('**/api/v1/settings/public*', route => route.fulfill({ json: { code: 0, data } }))
}

for (const [scheme, canvas, field] of [
  ['light', 'rgb(244, 245, 251)', 'rgb(255, 255, 255)'],
  ['dark', 'rgb(31, 31, 31)', 'rgb(36, 36, 36)'],
] as const) {
  test(`system ${scheme} palette applies to the login page before any user choice`, async ({ page }) => {
    await settings(page)
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/login')
    await expect(page.locator('#email')).toBeVisible()
    await expect(page.locator('body')).toHaveCSS('background-color', canvas)
    await expect(page.locator('#email')).toHaveCSS('background-color', field)
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull()
  })
}

test('home to login keeps the user theme and permits reversing it without submitting', async ({ page }) => {
  await settings(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/home')
  await expect(page.getByRole('heading', { name: 'Gateway' })).toBeVisible()
  await expect(page.getByText('One endpoint, every model')).toBeVisible()
  await page.getByRole('button', { name: 'Switch to Dark Mode' }).click()
  await page.getByRole('link', { name: 'Get Started' }).click()
  await page.reload()
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(31, 31, 31)')
  await page.locator('#email').fill('draft@example.test')
  await page.getByRole('button', { name: 'Switch to Light Mode' }).click()
  await expect(page.locator('#email')).toHaveValue('draft@example.test')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(244, 245, 251)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Switch to Dark Mode' })).toBeVisible()
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(244, 245, 251)')
})

test('compact home uses branding and omits the full landing content', async ({ page }) => {
  await settings(page, { compact_home_enabled: true, home_content: '   ', site_subtitle: 'Simple entry' })
  await page.goto('/home')
  await expect(page.getByRole('heading', { name: 'Gateway' })).toBeVisible()
  await expect(page.getByText('Simple entry')).toBeVisible()
  await expect(page.getByText('Supported AI Models')).toHaveCount(0)
})

for (const content of ['<h1>Custom welcome</h1>', 'https://example.test/landing']) {
  test(`custom home takes precedence over compact mode for ${content}`, async ({ page }) => {
    await settings(page, { compact_home_enabled: true, home_content: content })
    await page.route('https://example.test/**', route => route.fulfill({ body: 'Landing' }))
    await page.goto('/home')
    if (content.startsWith('<')) await expect(page.getByRole('heading', { name: 'Custom welcome' })).toBeVisible()
    else await expect(page.locator('iframe')).toHaveAttribute('src', content)
    await expect(page.getByText('Supported AI Models')).toHaveCount(0)
    await expect(page.locator('header')).toHaveCount(0)
  })
}

for (const enabled of [false, true]) {
  test(`plaza checks settings before requesting data (enabled=${enabled})`, async ({ page }) => {
    await settings(page, { model_plaza_enabled: enabled, model_plaza_require_auth: true })
    let requests = 0
    await page.route('**/api/v1/model-plaza*', route => { requests++; return route.fulfill({ status: 401 }) })
    await page.goto('/model-plaza?q=abc#pricing')
    await expect(page).toHaveURL(enabled ? /\/login\?redirect=%2Fmodel-plaza%3Fq%3Dabc%23pricing$/ : /\/home$/)
    expect(requests).toBe(0)
  })
}

// Shared SearchableSelect and AuthLayout. Opening a portalled menu must retain
// the dark palette and panel radius. Changing language preserves form state.
test('dark locale panel and password visibility work without losing the draft', async ({ page }) => {
  await settings(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/login')
  await page.locator('#password').fill('example')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(page.locator('#password')).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await expect(page.locator('#password')).toHaveAttribute('type', 'password')
  await page.getByRole('combobox', { name: 'English' }).click()
  const panel = page.getByRole('listbox')
  await expect(panel).toHaveCSS('border-radius', '18px')
  await expect(panel).toHaveCSS('background-color', 'rgba(36, 36, 36, 0.97)')
  await expect(panel.getByRole('option').first()).toHaveCSS('display', 'flex')
  await panel.getByRole('option', { name: /中文/ }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
  await expect(page.locator('#password')).toHaveValue('example')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(31, 31, 31)')
})

// legacy RegisterView, WechatCallbackView and KeyUsageView. A disabled registration
// explains the problem; a tokenless exchange never establishes a session. The
// blank usage form stays compact on phones; showing a draft must never initiate a request.
test('disabled registration has a branded subtitle and a warning, without a form', async ({ page }) => {
  await settings(page, { registration_enabled: false })
  await page.goto('/register')
  await expect(page.getByText('Sign up to start using Gateway')).toBeVisible()
  await expect(page.getByRole('alert').locator('svg')).toBeVisible()
  await expect(page.locator('form')).toHaveCount(0)
})

test('tokenless WeChat exchange does not establish a session', async ({ page }) => {
  await settings(page)
  await page.route('**/api/v1/auth/oauth/pending/exchange*', route => route.fulfill({ json: { code: 0, data: {} } }))
  await page.goto('/auth/wechat/callback')
  await expect(page).toHaveURL(/\/login\?redirect=%2Fprofile$/)
  await expect(page.locator('#email')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('auth_token'))).toBeNull()
})

for (const width of [375, 1440]) {
  test(`usage query is masked and fits the public layout at ${width}`, async ({ page }) => {
    await settings(page)
    await page.setViewportSize({ width, height: 850 })
    let requests = 0
    await page.route('**/v1/usage*', route => { requests++; return route.abort() })
    await page.goto('/key-usage')
    const field = page.getByLabel('API Key Usage', { exact: true })
    await expect(field).toHaveCSS('height', '44px')
    await expect(field).toHaveAttribute('type', 'password')
    await expect(page.getByRole('button', { name: 'Custom' })).toHaveCount(0)
    await field.fill('draft')
    await page.getByRole('button', { name: 'Show', exact: true }).click()
    await expect(field).toHaveAttribute('type', 'text')
    await expect(field).toHaveValue('draft')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(requests).toBe(0)
  })
}

// Enabled email registration and sign-in retain legacy action icons and the
// password hint. Navigating between forms must not send a submission.
test('auth forms show password guidance and the primary action icon', async ({ page }) => {
  await settings(page)
  await page.goto('/login')
  await expect(page.locator('form button[type=submit] svg')).toBeVisible()
  await page.goto('/register')
  await expect(page.getByPlaceholder('Create a strong password')).toBeVisible()
  await expect(page.getByText('At least 6 characters')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create Account' }).locator('svg')).toBeVisible()
})
