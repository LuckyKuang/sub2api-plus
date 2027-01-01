import { expect, test, type Page } from '@playwright/test'

// legacy AppLayout, console.css, nav locales, OpenSpec 3.10 and 3.17.
// Success: readable navigation and reversible theme. Failure: usage requests fail
// without escaping the page. Boundary: mobile drawer vs desktop sidebar.
// No real account, service writes or external provider calls in this layout fixture.
async function consoleFixture(page: Page, role: 'user' | 'admin') {
  const user = { id: 1, email: 'layout@example.test', username: 'Layout', role, status: 'active', balance: 0 }
  await page.addInitScript(profile => {
    localStorage.setItem('auth_user', JSON.stringify(profile))
    localStorage.setItem('auth_token', 'layout-fixture')
    for (const area of ['admin', 'user']) localStorage.setItem(`${area}_guide_${profile.id}_${profile.role}_v4_interactive`, 'true')
  }, user)
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    const data = path.endsWith('/settings/public') ? { site_name: 'Gateway' }
      : path.endsWith('/auth/me') ? user : null
    return route.fulfill({ json: data ? { code: 0, data } : { code: 503, message: 'Fixture offline' } })
  })
}

for (const width of [375, 1024]) {
  test(`admin navigation uses translated links and product colors at ${width}`, async ({ page }) => {
    await consoleFixture(page, 'admin')
    await page.setViewportSize({ width, height: 850 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/admin/announcements')
    await expect(page.getByRole('heading', { name: 'Announcements', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Create Announcement' }).first()).toBeVisible()
    await expect(page.locator('main')).not.toContainText(/admin\.announcements\.|common\./)
    // The offline fixture has no records, so no pager is rendered.
    await expect(page.getByRole('navigation', { name: 'Pagination' })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const toggle = page.getByRole('button', { name: 'Toggle menu' })
    if (width < 1024) await toggle.click()
    const nav = page.getByRole('navigation', { name: 'Navigation', exact: true })
    await expect(nav).not.toContainText('returned an object')
    await expect(nav.getByRole('link', { name: 'Accounts', exact: true })).toBeVisible()
    if (width < 1024) {
      await expect(page.getByRole('dialog', { name: 'Toggle menu' })).toHaveAttribute('id', 'app-navigation')
      await page.keyboard.press('Escape')
      await expect(toggle).toBeFocused()
      await expect(nav).toHaveCount(0)
      await toggle.click()
    }
    await page.getByRole('button', { name: 'Light Mode', exact: true }).click()
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(244, 245, 251)')
  })
}

test('failed dashboard queries render a retry without an unhandled rejection', async ({ page }) => {
  await consoleFixture(page, 'user')
  const errors: Error[] = []
  page.on('pageerror', error => errors.push(error))
  await page.goto('/dashboard')
  await expect(page.getByRole('button', { name: 'Retry' }).first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(errors).toEqual([])
})

// With multiple records, the table must group each record, avoid duplicated
// bulk controls, localize platform labels and contain long names on mobile.
// Rendering and resizing must not change the selection.
test('admin user records fit in cards with a single bulk selection control', async ({ page }) => {
  await consoleFixture(page, 'admin')
  const items = [1, 2].map(id => ({ id, email: 'example'.repeat(8) + id + '@example.test', username: 'Example', role: 'user', status: 'active', balance: 0, concurrency: 2, created_at: '2025-01-01' }))
  await page.route('**/api/v1/admin/users?*', route => route.fulfill({ json: { code: 0, data: { items, total: 300, pages: 15, page: 1, page_size: 20 } } }))
  await page.goto('/admin/users')
  await expect(page.getByText(items[0].email, { exact: true })).toBeVisible()
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 850 })
    const records = width < 768 ? page.locator('main .record-cards > .surface-card') : page.locator('main tbody tr.table-data-row')
    await expect(records).toHaveCount(2)
    if (width < 768) await expect(records.first()).toHaveCSS('border-radius', '18px')
    await expect(page.locator('main input[type=checkbox]')).toHaveCount(3)
    await expect(page.locator('main input:checked')).toHaveCount(0)
    await expect(page.locator('main')).not.toContainText('admin.users.')
    if (width >= 768) {
      // Table content keeps the 16px card gutter on both outer edges and the
      // checkbox-only cell centers its box with the row text.
      const alignment = await page.evaluate(() => {
        const table = document.querySelector('main table.record-table')!
        const head = table.querySelector('thead tr')!
        const row = table.querySelector('tbody tr.table-data-row')!
        const first = row.children[0] as HTMLElement
        const last = row.children[row.children.length - 1] as HTMLElement
        const center = (element: Element) => { const rect = element.getBoundingClientRect(); return (rect.top + rect.bottom) / 2 }
        const checkbox = row.querySelector('input[type="checkbox"]')!
        const headerCheckbox = head.querySelector('input[type="checkbox"]')!
        const textCell = row.children[1]!
        const leaf = Array.from(textCell.querySelectorAll('*')).find(element => (element.textContent || '').trim().length > 0 && element.children.length === 0) ?? textCell
        return {
          firstPaddingLeft: getComputedStyle(first).paddingLeft,
          lastPaddingRight: getComputedStyle(last).paddingRight,
          checkboxDisplay: getComputedStyle(checkbox).display,
          checkboxOffset: Math.abs(center(checkbox) - center(leaf)),
          checkboxColumnDelta: Math.abs(checkbox.getBoundingClientRect().x - headerCheckbox.getBoundingClientRect().x),
        }
      })
      expect(alignment.firstPaddingLeft).toBe('16px')
      expect(alignment.lastPaddingRight).toBe('16px')
      expect(alignment.checkboxDisplay).toBe('block')
      expect(alignment.checkboxOffset).toBeLessThanOrEqual(1)
      expect(alignment.checkboxColumnDelta).toBeLessThanOrEqual(1)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})
