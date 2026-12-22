import { expect, test } from '@playwright/test'

// Configured home and failed configuration both need to fit the viewport.
// Check the settled home at phone and desktop boundaries, with no writes.
for (const width of [375, 768, 1000, 1023, 1024, 1440]) {
  test(`shell has no horizontal overflow at ${width}px`, async ({ page }) => {
    if (!process.env.SUB2API_LAYOUT_BASE_URL) {
      await page.route('**/api/v1/settings/public*', route => route.fulfill({ json: { code: 0, data: { site_name: 'Gateway' } } }))
    }
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/home')
    await expect(page.locator('#app')).not.toBeEmpty()
    if (!process.env.SUB2API_LAYOUT_BASE_URL) await expect(page.getByRole('heading', { name: 'Gateway' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })
}

for (const width of [375, 1440]) {
  test(`home remains usable without public settings at ${width}px`, async ({ page }) => {
    const writes: string[] = []
    page.on('request', request => { if (request.method() !== 'GET') writes.push(request.method()) })
    await page.route('**/api/v1/settings/public*', route => route.fulfill({ status: 503, json: { code: 503, message: 'Unavailable' } }))
    await page.setViewportSize({ width, height: 900 })
    const failedSettings = page.waitForResponse(response => response.url().includes('/settings/public') && response.status() === 503)
    await page.goto('/home')
    await failedSettings
    await expect(page.getByRole('link', { name: 'Get Started' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Get Started' })).toHaveAttribute('href', '/login')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    expect(writes).toEqual([])
  })
}
