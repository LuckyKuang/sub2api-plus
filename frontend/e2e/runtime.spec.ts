import { expect, test } from '@playwright/test'

// Local dev has no backend. Cover configured guest navigation here and
// explicitly unavailable public settings below. External smoke checks keep
// using the target server's response. No guest navigation may post a reset.
test.beforeEach(async ({ page }) => {
  if (!process.env.SUB2API_E2E_BASE_URL) {
    await page.route('**/api/v1/settings/public*', route => route.fulfill({
      json: { code: 0, data: { site_name: 'Gateway', registration_enabled: true, password_reset_enabled: true } },
    }))
  }
})

test('public home renders and unknown routes recover', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/home')
  await expect(page.locator('#app')).not.toBeEmpty()
  await expect(page).toHaveTitle(/Sub2API|Gateway|Home/i)
  expect(errors).toEqual([])
  await page.goto('/definitely-not-a-route')
  await expect(page.getByText('404')).toBeVisible()
  await expect(page).toHaveURL(/\/definitely-not-a-route$/)
  await page.locator('main a[href="/home"]').click()
  await expect(page).toHaveURL(/\/home$/)
  expect(errors).toEqual([])
})

test('protected routes preserve the original destination', async ({ page }) => {
  await page.goto('/keys?group=7')
  await expect(page).toHaveURL(/\/login\?redirect=/)
  expect(new URL(page.url()).searchParams.get('redirect')).toBe('/keys?group=7')
  await expect(page.getByLabel(/email|password/i).first()).toBeVisible()
})

// A missing email, a missing token or both must block submission. The
// recovery link remains available without collecting a replacement password.
for (const [scenario, query] of [['both', ''], ['email', '?token=fixture'], ['token', '?email=sample%40example.test']]) {
  test(`guest can request a new reset link with ${scenario} missing`, async ({ page }) => {
    const writes: string[] = []
    page.on('request', request => {
      if (request.method() !== 'GET' && request.url().includes('/api/')) writes.push(request.method())
    })
    await page.goto('/reset-password' + query)
    await expect(page.locator('form button[type="submit"]')).toBeDisabled()
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await page.locator('form a[href="/forgot-password"]').click()
    await expect(page).toHaveURL(/\/forgot-password$/)
    expect(writes).toEqual([])
  })
}

test('unknown guest location stays intact when public settings fail', async ({ page }) => {
  await page.route('**/api/v1/settings/public*', route => route.fulfill({ status: 503, json: { code: 503, message: 'Unavailable' } }))
  await page.goto('/definitely-not-a-route?q=missing#guest')
  await expect(page.getByText('404')).toBeVisible()
  await expect(page).toHaveURL(/\/definitely-not-a-route\?q=missing#guest$/)
  await expect(page.locator('main a[href="/home"]')).toBeVisible()
})
