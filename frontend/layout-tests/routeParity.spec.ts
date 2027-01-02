import { test, expect, type Page } from '@playwright/test'

// legacy router/index.ts, AppHeader and AppSidebar: correct public callbacks and
// translated titles, distinct portals and reversible collapse. Invalid reset
// links must offer recovery, not collect passwords. Disabled features must
// redirect before mounting. Legacy image redirects preserve unrelated query
// and fragment values and overwrite mode. No live backend writes.
async function fixture(page: Page, role?: 'admin' | 'user', settings = {}) {
  const profile = { id: 5, role, username: 'Sample', email: 'sample@example.test', balance: 4, status: 'active' }
  if (role) await page.addInitScript(user => {
    localStorage.setItem('auth_user', JSON.stringify(user))
    localStorage.setItem('auth_token', 'layout-fixture')
    for (const area of ['admin', 'user']) localStorage.setItem(`${area}_guide_${user.id}_${user.role}_v4_interactive`, 'true')
  }, profile)
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    const data = path.endsWith('/settings/public') ? { site_name: 'Gateway', ...settings }
      : path.endsWith('/admin/settings') ? { custom_menu_items: [] }
      : path.endsWith('/admin/payment/config') ? { enabled: true }
      : path.endsWith('/auth/me') ? profile : null
    return route.fulfill({ json: data ? { code: 0, data } : { code: 503, message: 'Fixture offline' } })
  })
}

test('management portal has its own navigation and collapsible groups', async ({ page }) => {
  await fixture(page, 'admin', { payment_enabled: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/admin/audit-logs')
  await expect(page).toHaveTitle('Audit Logs - Gateway')
  await expect(page.locator('.app-header h1')).toHaveText('Audit Logs')
  const sidebar = page.locator('aside')
  await expect(sidebar.locator('a[href="/keys"]')).toHaveCount(0)
  await sidebar.getByRole('button', { name: 'Orders', exact: true }).click()
  await expect(sidebar.locator('a[href="/admin/orders/plans"]')).toBeVisible()
  const navCard = page.locator('.sidebar-panel')
  await sidebar.getByRole('button', { name: 'Collapse' }).click()
  await expect(navCard).toHaveCSS('width', '64px')
  await sidebar.getByRole('button', { name: 'Expand' }).click()
  await expect(navCard).toHaveCSS('width', '240px')
  await page.getByRole('button', { name: 'User menu' }).click()
  await expect(page.getByText('sample@example.test', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'User menu' })).toBeFocused()
})

test('disabled subscriptions redirect before requesting user data', async ({ page }) => {
  await fixture(page, 'user', { subscription_enabled: false })
  let requests = 0
  await page.route('**/api/v1/subscriptions', route => { requests++; return route.abort() })
  await page.goto('/subscriptions')
  await expect(page).toHaveURL(/\/dashboard$/)
  expect(requests).toBe(0)
})

test('legacy image redirect preserves filters and fragment', async ({ page }) => {
  await fixture(page, 'user')
  await page.goto('/batch-image?filter=test&mode=ordinary#history')
  await expect(page).toHaveURL(/\/image-tasks\?filter=test&mode=batch#history$/)
})

test('invalid reset link provides a way to request a new link', async ({ page }) => {
  await fixture(page)
  await page.goto('/reset-password')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  await page.locator('a[href="/forgot-password"]').click()
  await expect(page.locator('a[href="/login"]')).toBeVisible()
})

test('public payment result does not require a session or show account navigation', async ({ page }) => {
  await fixture(page)
  await page.goto('/payment/result')
  await expect(page.getByRole('heading', { name: 'Payment Failed' })).toBeVisible()
  await expect(page).toHaveURL(/\/payment\/result$/)
  await expect(page.locator('.app-header')).toHaveCount(0)
})

// Success: the verified target supplies the read-only view. Boundary: the
// administrator and target have different names and balances. Never persist
// the target as the signed-in actor; a mismatched response must show no form.
test('assistance shows only the verified profile without replacing the actor', async ({ page }) => {
  await fixture(page, 'admin')
  await page.route(/\/admin\/support\/users\/\d+\/user\/profile(?:\?|$)/, route => route.fulfill({
    json: { code: 0, data: { id: 2, username: 'Target', role: 'user', email: 'target@example.test', balance: 19, concurrency: 3, status: 'active' } },
  }))
  await page.goto('/admin/support/users/2/profile')
  await expect(page.locator('main')).toContainText('target@example.test')
  await expect(page.locator('main')).not.toContainText('sample@example.test')
  await expect(page.locator('main')).toContainText('$19.00')
  await expect(page.getByRole('button', { name: 'Update Profile' })).toBeDisabled()
  // The top bar shows the page title, never the assistance target's name; the
  // read-only banner in the page carries the verified target identity.
  await expect(page.locator('.app-header')).toContainText('Profile')
  await expect(page.locator('.app-header')).not.toContainText('Target')
  await expect(page.locator('.app-header')).not.toContainText('Sample')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('auth_user')!).id)).toBe(5)
  await page.goto('/admin/support/users/3/profile')
  await expect(page.locator('main [role="alert"]')).toBeVisible()
  await expect(page.locator('main form')).toHaveCount(0)
})

// legacy LegalDocumentView, PendingOAuthCreateAccountForm and password recovery:
// login and recovery remain reachable when a document/link is missing;
// optional fields must follow public settings, including the default where
// email verification is enabled. No data may be posted on render or resize.
test('legal pages offer sign-in even when the requested document is missing', async ({ page }) => {
  await fixture(page, undefined, {login_agreement_documents:[{id:'policy', title:'Policy', content_md:'Test content'}]})
  await page.setViewportSize({ width: 375, height: 812 })
  for (const path of ['policy', 'missing']) {
    await page.goto('/legal/' + path)
    await expect(page.locator('header a[href="/login"]')).toBeVisible()
    await expect(page.locator('main h1')).toBeVisible()
    await expect(page.locator('main article')).toHaveCount(path === 'policy' ? 1 : 0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  }
  await page.locator('header a[href="/login"]').click()
  await expect(page).toHaveURL(/\/login$/)
})

for (const [verify, invite] of [[undefined, false],[false, true],[true,true]] as const) {
  test(`DingTalk completion: verify=${verify}, invite=${invite}`, async ({page}) => {
    const writes: string[] = []
    page.on('request', req => { if (req.method() !== 'GET') writes.push(req.method()) })
    await fixture(page, undefined, {email_verify_enabled:verify, invitation_code_enabled:invite})
    await page.goto('/auth/dingtalk/email-completion', { waitUntil:'networkidle' })
    await expect(page.locator('input[type=password]')).toHaveCount(1)
    await expect(page.locator('input[type=email]')).toHaveCount(1)
    await expect(page.locator('input[inputmode=numeric]')).toHaveCount(verify === false ? 0 : 1)
    await expect(page.locator('input[name=invitation_code]')).toHaveCount(invite ? 1 : 0)
    await expect(page.locator('button[type=submit]')).toBeDisabled()
    await page.setViewportSize({width:375,height:850})
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
    expect(writes).toEqual([])
  })
}

// Tour steps belong to the destination route and the creation dialog. Navigation
// must keep the current guide alive. Validation failure cannot advance a form
// step or dispatch a write. Escape dismisses only the guide and records its key.
test('the 17-step admin tour follows navigation and waits for a successful group creation', async ({ page }) => {
  const writes: string[] = []
  await fixture(page, 'admin')
  page.on('request', request => { if (request.method() !== 'GET') writes.push(request.method()) })
  await page.goto('/admin/audit-logs')
  await page.getByRole('button', { name: 'User menu' }).click()
  await page.getByRole('button', { name: 'Restart Onboarding Tour' }).click()
  const progress = page.locator('.driver-popover-progress-text')
  await expect(progress).toHaveText('1 of 17')
  await page.locator('.driver-popover-next-btn').click()
  await expect(progress).toHaveText('2 of 17')
  await page.locator('.driver-popover-next-btn').click()
  await expect(progress).toHaveText('3 of 17')
  await page.locator('#sidebar-group-manage').click()
  await expect(page).toHaveURL(/\/admin\/groups$/)
  await expect(progress).toHaveText('4 of 17')
  await page.locator('[data-tour="groups-create-btn"]').click()
  await expect(progress).toHaveText('5 of 17')
  for (const step of [6, 7, 8, 9]) {
    await page.locator('.driver-popover-next-btn').click()
    await expect(progress).toHaveText(step + ' of 17')
  }
  await page.locator('[data-tour="group-form-submit"]').click()
  await expect(progress).toHaveText('9 of 17')
  expect(await page.locator('[data-tour="group-form-name"]').evaluate(element => (element as HTMLInputElement).validity.valueMissing)).toBe(true)
  expect(writes).toEqual([])
  await page.keyboard.press('Escape')
  await expect(progress).toHaveCount(0)
  await expect(page.locator('[data-tour="group-form-name"]')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('admin_guide_5_admin_v4_interactive'))).toBe('true')
})

// An overflowing order list keeps controls and its real column headers outside
// the scrolling body. No duplicate focusable headers, state changes or writes
// are allowed on scroll, resize or across the mobile-card breakpoint.
test('orders keep header alignment through scrolling and card layout changes', async ({ page }) => {
  await fixture(page, 'user', { payment_enabled: true })
  const items = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1, status: 'PENDING', order_type: 'balance', amount: 12, pay_amount: 12,
    payment_type: 'alipay', created_at: '2026-01-01', out_trade_no: 'Order ' + (i + 1),
  }))
  const writes: string[] = []
  page.on('request', request => { if (request.method() !== 'GET') writes.push(request.method()) })
  await page.route('**/api/v1/payment/orders/my?*', route => route.fulfill({ json: { code: 0, data: { items, total: 45 } } }))
  await page.setViewportSize({ width: 1440, height: 700 })
  await page.goto('/orders')
  const rail = page.locator('.static-table-header-rail')
  const body = page.locator('[data-static-table-body-viewport]')
  await expect(rail).toBeVisible()
  await expect(page.getByRole('columnheader')).toHaveCount(9)
  const rect = await rail.boundingBox()
  const widths = (selector: string) => page.locator(selector).evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().width)))
  expect(await widths('.static-table-header-rail th')).toEqual(await widths('tbody tr:first-child td'))
  await body.evaluate(element => { element.scrollTop = 500 })
  expect(await body.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  expect(await rail.boundingBox()).toEqual(rect)
  await expect(page.locator('[data-test="user-orders-pagination"]')).toBeInViewport()
  await page.setViewportSize({ width: 375, height: 700 })
  await expect(rail).toHaveCount(0)
  await expect(page.locator('.record-cards')).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 700 })
  await expect(rail).toBeVisible()
  await expect(page.getByRole('columnheader')).toHaveCount(9)
  expect(writes).toEqual([])
})

// legacy SettingsView preserves the stack gap before General and Agreement on
// phones but not before Security. At 1024 the workspace controls the spacing.
// Switching tabs or resizing must not submit or overflow the page.
test('settings keep the first panel and save dock in the workspace at the desktop boundary', async ({ page }) => {
  const writes: string[] = []
  page.on('request', req => { if (req.method() !== 'GET') writes.push(req.method()) })
  await fixture(page, 'admin')
  await page.setViewportSize({ width: 1023, height: 900 })
  await page.goto('/admin/settings')
  const body = page.locator('[data-test=settings-body-scroll]')
  const first = body.locator(':scope > :visible').first()
  await expect(first).toBeVisible()
  for (const width of [1023, 768, 375, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const tab of ['general', 'agreement', 'security']) {
      await page.locator('#settings-tab-' + tab).click()
      await expect(body).toHaveAttribute('aria-labelledby', 'settings-tab-' + tab)
      await expect(first).toBeVisible()
      await expect(first).toHaveCSS('margin-top', width < 1024 && tab !== 'security' ? '24px' : '0px')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      if (tab === 'general') await expect(page.locator('[data-test=settings-save-bar]')).toBeInViewport()
    }
  }
  expect(writes).toEqual([])
})

// Desktop settings use a 200px sticky catalog card with a vertical tablist: tabs
// stack in one column, stay fully readable and never scroll horizontally.
for (const [locale, general] of [['en', 'General'], ['zh', '通用设置']] as const) {
  test(`settings catalog stacks vertically at desktop widths in ${locale}`, async ({ page }) => {
    await fixture(page, 'admin')
    await page.addInitScript(value => localStorage.setItem('sub2api_locale', value), locale)
    await page.goto('/admin/settings')
    await expect(page.locator('#settings-tab-general')).toContainText(general)
    expect(await page.locator('.settings-tab').count()).toBeGreaterThan(0)
    for (const width of [1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      const state = await page.evaluate(() => {
        const shell = document.querySelector('.settings-tabs-shell')!
        const scroller = document.querySelector('.settings-tabs-scroll')!
        const bounds = scroller.getBoundingClientRect()
        const tabs = Array.from(document.querySelectorAll<HTMLElement>('.settings-tab'))
        const rects = tabs.map(tab => tab.getBoundingClientRect())
        const labels = Array.from(document.querySelectorAll<HTMLElement>('.settings-tab-label'))
        return {
          shellWidth: Math.round(shell.getBoundingClientRect().width),
          clipped: rects.filter(rect => rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5).length,
          columns: new Set(rects.map(rect => Math.round(rect.left))).size,
          scrollOverflow: scroller.scrollWidth - scroller.clientWidth,
          truncated: labels.filter(label => label.scrollWidth > label.clientWidth + 1).length,
          orientation: scroller.getAttribute('aria-orientation'),
        }
      })
      expect(state.clipped, `clipped tabs at ${width}px (${locale})`).toBe(0)
      expect(state.columns, `stacked tabs at ${width}px (${locale})`).toBe(1)
      expect(state.scrollOverflow, `scrollable catalog at ${width}px (${locale})`).toBe(0)
      expect(state.truncated, `truncated labels at ${width}px (${locale})`).toBe(0)
      expect(state.orientation).toBe('vertical')
      if (width >= 1280) expect(state.shellWidth, `catalog width at ${width}px (${locale})`).toBe(200)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  })
}

// Both backup controls remain visible on narrow screens. A failed storage
// read must not hide the schedule or offer to overwrite storage with defaults.
// Retrying, changing a draft and switching tabs do not submit any changes.
test('backup settings keep drafts across tabs and retry their own read at all five widths', async ({ page }) => {
  await fixture(page, 'admin')
  const writes: string[] = []
  page.on('request', req => { if (req.method() !== 'GET') writes.push(req.method()) })
  let available = false
  await page.route('**/api/v1/admin/backups**', route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/s3-config') && !available) {
      return route.fulfill({ json: { code: 503, message: 'Unavailable' } })
    }
    const data = url.pathname.endsWith('/s3-config') ? { bucket: 'original' }
      : url.pathname.endsWith('/schedule') ? { enabled: false, retain_days: 7 } : { items: [] }
    return route.fulfill({ json: { code: 0, data } })
  })
  await page.goto('/admin/settings')
  const tab = page.locator('#settings-tab-backup')
  await tab.click()
  const backup = page.getByTestId('backup-page')
  await expect(backup.locator('#backup-retain_days')).toHaveValue('7')
  await expect(backup.getByTestId('save-backup-s3')).toHaveCount(0)
  available = true
  await backup.getByRole('alert').getByRole('button').click()
  const bucket = backup.locator('#backup-bucket')
  await expect(bucket).toHaveValue('original')
  await bucket.fill('unsaved')
  for (const width of [1440, 1024, 1023, 768, 375]) {
    await page.setViewportSize({ width, height: 900 })
    await page.locator('#settings-tab-general').click()
    await expect(backup).toBeHidden()
    await tab.click()
    await expect(bucket).toHaveValue('unsaved')
    await expect(backup.getByTestId('save-backup-s3')).toBeVisible()
    await expect(backup.getByTestId('save-backup-schedule')).toBeVisible()
    await expect(page.locator('[data-test=settings-save-bar]')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  expect(writes).toEqual([])
})

// legacy uses fixed-height plots and starts at platform granularity. Thousands
// of samples/accounts may not create a page per record. Verify the phone
// plot, desktop boundary and a read-only request drilldown with no sockets.
test('operations keep large traffic snapshots bounded at every workspace width', async ({ page }) => {
  await fixture(page, 'admin')
  const sockets: string[] = []
  const writes: string[] = []
  const requests: URL[] = []
  page.on('websocket', socket => { if (socket.url().includes('/ops/')) sockets.push(new URL(socket.url()).pathname) })
  page.on('request', req => { if (req.method() !== 'GET') writes.push(req.method()) })
  const load = { current_in_use: 10, max_capacity: 20, waiting_in_queue: 1, load_percentage: 50 }
  const points = Array.from({ length: 3600 }, (_, i) => ({
    bucket_start: new Date(Date.UTC(2026, 11, 14, 12, 0, i)).toISOString(),
    request_count: 2, qps: 2, tps: 1500, switch_count: 1, error_count_sla: 1,
    upstream_error_count_excl_429_529: 0, business_limited_count: 0,
  }))
  const accounts = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [i, { ...load, account_id: i, account_name: 'Example ' + i, group_id: 1 }]))
  await page.route('**/api/v1/admin/ops/**', route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/requests')) requests.push(url)
    const data = url.pathname.endsWith('/snapshot-v2') ? {
      throughput_trend: { points }, error_trend: { points }, overview: { tps: {}, ttft: {}, duration: {} },
    } : url.pathname.endsWith('/throughput-trend') ? { points }
      : url.pathname.endsWith('/concurrency') ? { enabled: true, platform: { openai: load }, group: {}, account: accounts }
        : url.pathname.endsWith('/account-availability') ? { enabled: true, platform: {}, group: {}, account: {} }
          : url.pathname.endsWith('/requests') ? { items: [], total: 0, pages: 1 }
            : { auto_refresh_enabled: false }
    return route.fulfill({ json: { code: 0, data } })
  })
  await page.setViewportSize({ width: 375, height: 900 })
  await page.goto('/admin/ops')
  await expect(page.getByTestId('ops-concurrency-card')).toContainText('OPENAI')
  await expect(page.locator('main canvas')).toHaveCount(3)
  await expect(page.getByTestId('ops-error-trend-plot')).toHaveCSS('height', '200px')
  for (const width of [375, 768, 1023, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(page.getByTestId('ops-concurrency-card')).toHaveCSS('height', '360px')
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(5000)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  expect(requests).toHaveLength(0)
  await page.getByTestId('throughput-chart-toolbar').getByText('Details').click()
  await expect(page.getByRole('dialog', { name: 'Request Details' })).toBeVisible()
  await expect.poll(() => requests.length).toBe(1)
  expect(requests[0].searchParams.get('sort')).toBe('created_at_desc')
  const start = Date.parse(requests[0].searchParams.get('start_time') || '')
  const end = Date.parse(requests[0].searchParams.get('end_time') || '')
  expect(Number.isFinite(start) && Number.isFinite(end)).toBe(true)
  expect(end - start).toBe(60 * 60 * 1000)
  expect(sockets).toEqual([])
  expect(writes).toEqual([])
})

// Null restriction arrays must render the key workspace. A long unavailable
// mode message wraps on phones and the active mode survives resize.
// Rendering and switching panels cannot submit a job or change a key.
test('mobile keys and read-only image modes remain usable with partial data', async ({ page }) => {
  await fixture(page, 'user')
  const writes: string[] = []
  page.on('request', req => { if (!['GET', 'HEAD'].includes(req.method()) && !req.url().includes('/usage/')) writes.push(req.method()) })
  const mode = { enabled: false, can_view: true, can_submit: false, reason: 'dependency_unavailable' }
  await page.route(/\/api\/v1\/image-tasks\/modes(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: { ordinary: mode, batch: mode } } }))
  await page.route(/\/api\/v1\/keys(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: {
    items: [{ id: 1, name: 'Mobile example', key: 'fixture-only', status: 'active', ip_whitelist: null, ip_blacklist: null }],
    total: 1, page: 1, page_size: 20, pages: 1,
  } } }))
  await page.setViewportSize({ width: 375, height: 900 })
  await page.goto('/keys')
  await expect(page.locator('main')).toContainText('Mobile example')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await page.goto('/batch-image')
  await expect(page.locator('[data-testid="image-task-panel"]:visible')).toHaveAttribute('data-mode', 'batch')
  await expect(page.getByTestId('image-tasks-readonly')).toContainText('temporarily unavailable')
  for (const width of [375, 768, 1023, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(page.getByTestId('image-task-mode-batch')).toHaveAttribute('aria-pressed', 'true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.getByTestId('image-task-mode-ordinary').click()
  await expect(page.locator('[data-testid="image-task-panel"]:visible')).toHaveAttribute('data-mode', 'ordinary')
  await expect(page.getByRole('button', { name: 'New Task' })).toBeDisabled()
  expect(writes).toEqual([])
})

// Entering Service status used to replace the whole console with a full-page
// spinner while the lazy page chunk and the monitor settings refresh loaded.
// The shell must stay mounted and the page renders inside its content area.
test('service status navigation keeps the console shell mounted', async ({ page }) => {
  await fixture(page, 'user', { channel_monitor_enabled: true, channel_monitor_mode: 'v3' })
  await page.route('**/api/v1/channel-monitor-v3/snapshot*', route => route.fulfill({ json: { code: 0, data: {
    monitoring_enabled: true, computed_at: '2026-12-30T00:00:00Z', data_through: null,
    summary: { status: 'normal', normal: 1, affected: 0, unknown: 0, recovering: 0, active_events: 0 },
    platforms: [], incidents: [],
  } } }))
  await page.goto('/dashboard')
  const monitor = page.locator('a[href="/monitor"]')
  await expect(monitor).toBeVisible()
  await page.evaluate(() => {
    const state = { lost: 0 }
    ;(window as unknown as { __shellWatch: typeof state }).__shellWatch = state
    const watch = () => {
      if (!document.querySelector('.app-layout')) state.lost += 1
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  })
  for (let round = 0; round < 2; round++) {
    await monitor.click()
    // The title moved to the top bar; the page body keeps the live overview copy.
    await expect(page.locator('main')).toContainText('Observed services are operational')
    await page.locator('a[href="/dashboard"]').first().click()
    await expect(page.locator('.app-layout')).toBeVisible()
  }
  expect(await page.evaluate(() => (window as unknown as { __shellWatch: { lost: number } }).__shellWatch.lost)).toBe(0)
})
