import { expect, test, type Page } from '@playwright/test'

// openspec/changes/ui-ux-refactor (frontend-ui-ux-refactor spec).
// Requirement 1/2/3/4: every console route renders inside the rounded-card
// shell (sidebar container card 20px, top bar panel card 16px), page zones and
// business cards keep their 1px edge and soft shadow, and no route overflows
// horizontally at desktop or phone widths. Public/auth routes use the rounded
// card templates. The fixtures stay offline; no writes or external services.

const ADMIN = { id: 1, email: 'layout@example.test', username: 'Layout', role: 'admin', status: 'active', balance: 0 }
const USER = { ...ADMIN, role: 'user' }
const TARGET = { ...USER, id: 2, email: 'target@example.test', username: 'Target', balance: 19 }

const SETTINGS = {
  site_name: 'Gateway',
  site_subtitle: 'Gateway',
  registration_enabled: true,
  email_verify_enabled: false,
  password_reset_enabled: true,
  model_plaza_enabled: true,
  model_plaza_require_auth: false,
  payment_enabled: true,
  subscription_enabled: true,
  channel_monitor_enabled: true,
  channel_monitor_mode: 'v3',
  available_channels_enabled: true,
  affiliate_enabled: true,
  mcp_enabled: true,
  promo_code_enabled: true,
  risk_control_enabled: true,
  global_ip_access_control_enabled: true,
  plugin_management_enabled: true,
  model_quality_inspection_enabled: true,
  ops_monitoring_enabled: true,
  login_agreement_documents: [{ id: 'policy', title: 'Policy', content_md: 'Test content' }],
}

type Role = 'admin' | 'user' | 'public'

async function publicFixture(page: Page) {
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    const data = path.endsWith('/settings/public') ? SETTINGS : null
    return route.fulfill({ json: data ? { code: 0, data } : { code: 503, message: 'Fixture offline' } })
  })
}

async function authFixture(page: Page, role: 'admin' | 'user') {
  const profile = role === 'admin' ? ADMIN : USER
  await page.addInitScript(user => {
    localStorage.setItem('auth_user', JSON.stringify(user))
    localStorage.setItem('auth_token', 'layout-fixture')
    for (const area of ['admin', 'user']) localStorage.setItem(`${area}_guide_${user.id}_${user.role}_v4_interactive`, 'true')
  }, profile)
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    let data: unknown = null
    if (path.endsWith('/settings/public')) data = SETTINGS
    else if (path.endsWith('/auth/me')) data = profile
    else if (path.endsWith('/admin/settings')) data = { custom_menu_items: [] }
    else if (path.endsWith('/admin/payment/config')) data = { enabled: true }
    else if (path.endsWith('/admin/support/users/2/user/profile')) data = TARGET
    else if (path.startsWith('/api/v1/admin/support/users/2/')) data = { items: [], total: 0, pages: 1, page: 1, page_size: 20 }
    return route.fulfill({ json: data ? { code: 0, data } : { code: 503, message: 'Fixture offline' } })
  })
}

const CONTENT = 'main .card, main .surface-card, main .kpi-card, main .home-hero, .auth-stage, .home-hero, .home-page .card, main [role="alert"], main .empty-state, main table, main .state-card'

async function ready(page: Page) {
  await expect(page.locator('#app')).not.toBeEmpty()
  await expect(page.locator('main, .home-page').first()).toBeVisible()
  await expect(page.locator(CONTENT).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 })
}

async function visit(page: Page, path: string, role: Role) {
  if (role === 'public') await publicFixture(page)
  else await authFixture(page, role)
  await page.goto(path)
  await ready(page)
}

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
}

async function shellGeometry(page: Page) {
  return page.evaluate(() => {
    const read = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector)
      if (!element) return null
      const style = getComputedStyle(element)
      return { radius: style.borderRadius, border: style.borderTopWidth, shadow: style.boxShadow }
    }
    // Desktop: the aside is layout-transparent; its brand card (row 1) and nav
    // card (row 2) are the visible shell cards.
    return { sidebar: read('.sidebar-panel'), brand: read('.sidebar-header'), header: read('.app-header') }
  })
}

async function cardFrame(page: Page, selector: string) {
  return page.locator(selector).first().evaluate(element => {
    const style = getComputedStyle(element)
    return { radius: style.borderRadius, border: style.borderTopWidth, shadow: style.boxShadow }
  })
}

const ROUTES: Array<{ path: string; role: Role; mobile?: boolean }> = [
  // T5 public / auth
  { path: '/home', role: 'public', mobile: true },
  { path: '/model-plaza', role: 'public', mobile: true },
  { path: '/legal/policy', role: 'public', mobile: true },
  { path: '/key-usage', role: 'public', mobile: true },
  { path: '/setup', role: 'public', mobile: true },
  { path: '/login', role: 'public', mobile: true },
  { path: '/register', role: 'public', mobile: true },
  { path: '/forgot-password', role: 'public' },
  { path: '/reset-password', role: 'public' },
  { path: '/email-verify', role: 'public' },
  { path: '/payment/result', role: 'public', mobile: true },
  // T1-T3 user workspace
  { path: '/dashboard', role: 'user', mobile: true },
  { path: '/keys', role: 'user', mobile: true },
  { path: '/image-tasks', role: 'user', mobile: true },
  { path: '/usage', role: 'user', mobile: true },
  { path: '/redeem', role: 'user' },
  { path: '/affiliate', role: 'user' },
  { path: '/available-channels', role: 'user', mobile: true },
  { path: '/settings/mcp', role: 'user' },
  { path: '/profile', role: 'user', mobile: true },
  { path: '/subscriptions', role: 'user' },
  { path: '/purchase', role: 'user', mobile: true },
  { path: '/purchase/redeem-shop', role: 'user' },
  { path: '/orders', role: 'user' },
  { path: '/payment/qrcode', role: 'user' },
  { path: '/custom/1', role: 'user' },
  { path: '/monitor', role: 'user', mobile: true },
  // T1-T4/T8 admin console
  { path: '/admin/dashboard', role: 'admin', mobile: true },
  { path: '/admin/ops', role: 'admin' },
  { path: '/admin/audit-logs', role: 'admin', mobile: true },
  { path: '/admin/ip-access-control', role: 'admin' },
  { path: '/admin/users', role: 'admin', mobile: true },
  { path: '/admin/groups', role: 'admin', mobile: true },
  { path: '/admin/channels/pricing', role: 'admin' },
  { path: '/admin/channels/monitor', role: 'admin' },
  { path: '/admin/quality-inspection', role: 'admin' },
  { path: '/admin/subscriptions', role: 'admin' },
  { path: '/admin/accounts', role: 'admin', mobile: true },
  { path: '/admin/plugins', role: 'admin' },
  { path: '/admin/announcements', role: 'admin', mobile: true },
  { path: '/admin/proxies', role: 'admin' },
  { path: '/admin/redeem', role: 'admin' },
  { path: '/admin/promo-codes', role: 'admin' },
  { path: '/admin/settings', role: 'admin', mobile: true },
  { path: '/admin/risk-control', role: 'admin' },
  { path: '/admin/prompt-audit', role: 'admin' },
  { path: '/admin/usage', role: 'admin' },
  { path: '/admin/affiliates/invites', role: 'admin' },
  { path: '/admin/affiliates/rebates', role: 'admin' },
  { path: '/admin/affiliates/transfers', role: 'admin' },
  { path: '/admin/orders/dashboard', role: 'admin' },
  { path: '/admin/orders', role: 'admin' },
  { path: '/admin/orders/plans', role: 'admin' },
  { path: '/admin/support/users/2/profile', role: 'admin' },
]

for (const [width, height] of [[1440, 900], [375, 900]] as const) {
  test(`rounded shell cards frame the console at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await visit(page, '/admin/announcements', 'admin')
    const geometry = await shellGeometry(page)
    expect(geometry.sidebar).not.toBeNull()
    expect(geometry.sidebar!.radius).toBe('24px')
    expect(geometry.sidebar!.border).toBe('1px')
    expect(geometry.sidebar!.shadow).not.toBe('none')
    expect(geometry.brand).not.toBeNull()
    expect(geometry.brand!.radius).toBe('18px')
    expect(geometry.brand!.border).toBe('1px')
    expect(geometry.brand!.shadow).not.toBe('none')
    expect(geometry.header).not.toBeNull()
    expect(geometry.header!.radius).toBe('18px')
    expect(geometry.header!.border).toBe('1px')
    expect(geometry.header!.shadow).not.toBe('none')
    expect(await overflow(page)).toBeLessThanOrEqual(0)
  })
}

for (const width of [1440, 375] as const) {
  test(`every route renders card content without horizontal overflow at ${width}px`, async ({ page }) => {
    test.setTimeout(420_000)
    await page.setViewportSize({ width, height: 900 })
    const routes = width === 375 ? ROUTES.filter(route => route.mobile) : ROUTES
    for (const route of routes) {
      await visit(page, route.path, route.role)
      expect(await overflow(page), `${route.path} overflows at ${width}px`).toBeLessThanOrEqual(0)
      if (route.role !== 'public') {
        const geometry = await shellGeometry(page)
        expect(geometry.sidebar?.radius, `${route.path} sidebar card`).toBe('24px')
        expect(geometry.header?.radius, `${route.path} header card`).toBe('18px')
        expect(geometry.sidebar?.shadow, `${route.path} sidebar shadow`).not.toBe('none')
        if (width >= 1024) expect(geometry.brand?.radius, `${route.path} brand card`).toBe('18px')
      }
      await page.unroute('**/api/v1/**')
    }
  })
}

test('T1 list template renders page zones as rounded cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await authFixture(page, 'user')
  const items = [{ id: 1, name: 'Layout key', key: 'sk-fixture-only', status: 'active', ip_whitelist: null, ip_blacklist: null }]
  await page.route(/\/api\/v1\/keys(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: { items, total: 45, page: 1, page_size: 20, pages: 3 } } }))
  await page.goto('/keys')
  await expect(page.locator('main')).toContainText('Layout key')
  // Query and pagination bars are single-row cards: they take the container
  // radius (24px) so their corners match the rounded shell; the table card
  // keeps the content-card radius (18px). Transparent layout wrappers paint no
  // radius of their own, so they never clip child card corners.
  for (const zone of ['.table-page-query', '.table-page-pagination']) {
    const frame = await cardFrame(page, zone)
    expect(frame.radius, zone).toBe('24px')
    expect(frame.border, zone).toBe('1px')
    expect(frame.shadow, zone).not.toBe('none')
  }
  expect(await cardFrame(page, '.table-scroll-container')).toMatchObject({ radius: '18px', border: '1px' })
  expect(await cardFrame(page, '.app-main')).toMatchObject({ radius: '0px' })
  // The pager inside the pagination card is flattened; no card nests in a card.
  expect(await cardFrame(page, '.table-page-pagination .pagination-card')).toEqual({ radius: '0px', border: '0px', shadow: 'none' })
  expect(await page.locator('.table-page-layout .card .card').count()).toBe(0)
  expect(await cardFrame(page, '.filter-field .select-trigger')).toMatchObject({ radius: '14px' })
  expect(await cardFrame(page, '.filter-actions .btn')).toMatchObject({ radius: '14px' })
  // Selecting rows shows the bulk action bar attached to the bottom of the
  // query card (same surface, full-bleed row with a top divider), above the table.
  await page.getByRole('checkbox', { name: 'Select key Layout key' }).click()
  await expect(page.locator('.table-page-query .table-page-bulk .bulk-bar-card')).toBeVisible()
  expect(await cardFrame(page, '.table-page-query .table-page-bulk .bulk-bar-card')).toEqual({ radius: '0px', border: '0px', shadow: 'none' })
  expect(await page.locator('.table-page-layout > .table-page-bulk').count()).toBe(0)
  expect(await page.evaluate(() => {
    const query = document.querySelector('.table-page-query')!
    const bulk = query.querySelector('.table-page-bulk')!
    const scroll = document.querySelector('.layout-section-scrollable')!
    const qr = query.getBoundingClientRect()
    const br = bulk.getBoundingClientRect()
    const sr = scroll.getBoundingClientRect()
    return query.lastElementChild === bulk && qr.bottom - br.bottom <= 1.5 && sr.top >= br.bottom
  })).toBe(true)
})

test('T3 settings template keeps tab navigation and sections as cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await authFixture(page, 'admin')
  await page.goto('/admin/settings')
  await expect(page.locator('#settings-tab-general')).toBeVisible()
  const tabs = await cardFrame(page, '.settings-tabs-shell')
  expect(tabs.radius).toBe('24px')
  expect(tabs.border).toBe('1px')
  expect(tabs.shadow).not.toBe('none')
  const section = await cardFrame(page, '[data-test=settings-body-scroll] .card')
  expect(section.radius).toBe('18px')
  expect(section.border).toBe('1px')
  expect(section.shadow).not.toBe('none')
})

test('T5 homepage and auth use rounded card templates', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visit(page, '/home', 'public')
  const hero = await cardFrame(page, '.home-hero')
  expect(hero.radius).toBe('24px')
  expect(hero.border).toBe('1px')
  expect(hero.shadow).not.toBe('none')
  const bento = page.locator('.home-bento-card')
  await expect(bento).toHaveCount(6)
  expect(await cardFrame(page, '.home-bento-card')).toMatchObject({ radius: '18px', border: '1px' })
  expect((await cardFrame(page, '.home-cta')).radius).toBe('24px')
  expect((await cardFrame(page, '.home-footer')).radius).toBe('24px')
  // Brand logos render as bare marks without a frame, fill or radius.
  expect(await page.locator('.home-nav-logo').first().evaluate(element => {
    const style = getComputedStyle(element)
    return { border: style.borderTopWidth, radius: style.borderRadius, bg: style.backgroundColor, bgImage: style.backgroundImage }
  })).toEqual({ border: '0px', radius: '0px', bg: 'rgba(0, 0, 0, 0)', bgImage: 'none' })
  await page.unroute('**/api/v1/**')

  await visit(page, '/login', 'public')
  const stage = await cardFrame(page, '.auth-stage')
  expect(stage.radius).toBe('24px')
  expect(stage.border).toBe('1px')
  expect(stage.shadow).not.toBe('none')
  await expect(page.locator('.auth-brand')).toBeVisible()
  for (const selector of ['.auth-logo', '.auth-brand-mark']) {
    expect(await page.locator(selector).first().evaluate(element => {
      const style = getComputedStyle(element)
      return { border: style.borderTopWidth, radius: style.borderRadius, bg: style.backgroundColor }
    }), selector).toEqual({ border: '0px', radius: '0px', bg: 'rgba(0, 0, 0, 0)' })
  }
  expect(await cardFrame(page, '#email')).toMatchObject({ radius: '14px' })
  expect(await cardFrame(page, 'form button[type=submit]')).toMatchObject({ radius: '14px' })
  await page.setViewportSize({ width: 375, height: 900 })
  await expect(page.locator('.auth-brand')).toBeHidden()
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test('mobile layout keeps the card drawer and 18px record cards at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 })
  await authFixture(page, 'user')
  const items = [{ id: 1, name: 'Mobile key', key: 'sk-fixture-only', status: 'active', ip_whitelist: null, ip_blacklist: null }]
  await page.route(/\/api\/v1\/keys(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: { items, total: 1, page: 1, page_size: 20, pages: 1 } } }))
  await page.goto('/keys')
  await expect(page.locator('main')).toContainText('Mobile key')
  const card = page.locator('main .record-cards > .surface-card').first()
  await expect(card).toBeVisible()
  expect(await card.evaluate(element => getComputedStyle(element).borderRadius)).toBe('18px')
  const sidebar = page.locator('.sidebar')
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true')
  await page.getByRole('button', { name: 'Toggle menu' }).click()
  await expect(sidebar).not.toHaveAttribute('aria-hidden', 'true')
  // The drawer starts directly with the brand card (18px) above the nav card (24px):
  // no separate drawer header row or close button.
  await expect(page.locator('.sidebar-mobile-head')).toHaveCount(0)
  await expect(page.locator('.sidebar-mobile-close')).toHaveCount(0)
  expect(await page.locator('.sidebar-header').evaluate(element => element === element.parentElement?.firstElementChild)).toBe(true)
  expect(await page.locator('.sidebar-header').evaluate(element => getComputedStyle(element).borderRadius)).toBe('18px')
  expect(await page.locator('.sidebar-panel').evaluate(element => getComputedStyle(element).borderRadius)).toBe('24px')
  // User portal keeps the five-item bottom navigation with the current route highlighted.
  const bottomNav = page.locator('.mobile-bottom-nav')
  await expect(bottomNav).toBeVisible()
  await expect(bottomNav.locator('.mobile-bottom-nav-item')).toHaveCount(5)
  await expect(bottomNav.locator('[aria-current="page"]')).toContainText('API Keys')
  // Every destination paints an icon; the purchase glyph uses its own 1024-unit viewBox.
  const navIcons = bottomNav.locator('.mobile-bottom-nav-item svg')
  await expect(navIcons).toHaveCount(5)
  expect(await navIcons.evaluateAll(elements => elements.map(element => {
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }))).toEqual([true, true, true, true, true])
  await expect(bottomNav.locator('.mobile-bottom-nav-item[href="/purchase"] svg')).toHaveAttribute('viewBox', '0 0 1024 1024')
  await page.keyboard.press('Escape')
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true')
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test('admin console uses the drawer only and hides the mobile bottom navigation', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 })
  await authFixture(page, 'admin')
  await page.goto('/admin/announcements')
  await expect(page.locator('main')).toBeVisible()
  await expect(page.locator('.mobile-bottom-nav')).toHaveCount(0)
  await expect(page.locator('.app-header-title')).toBeVisible()
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test('dark theme and reduced motion keep card contrast and disable transitions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await visit(page, '/admin/settings', 'admin')
  const dark = await page.locator('[data-test=settings-body-scroll] .card').filter({ visible: true }).first().evaluate(element => {
    const style = getComputedStyle(element)
    const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(style.backgroundColor)
    const luminance = match ? (Number(match[1]) + Number(match[2]) + Number(match[3])) / 3 / 255 : 1
    return { luminance, border: style.borderTopWidth, shadow: style.boxShadow, transition: style.transitionDuration }
  })
  expect(dark.luminance).toBeLessThan(0.25)
  expect(dark.border).toBe('1px')
  expect(dark.shadow).not.toBe('none')
  const sidebarLink = await page.locator('.sidebar .sidebar-link').first().evaluate(element => getComputedStyle(element).transitionDuration)
  expect(sidebarLink).toBe('0.001s')
})

test('merged image-task query card, full-width redeem/profile and borderless plan cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await authFixture(page, 'user')
  let bothModes = false
  await page.route(/\/api\/v1\/image-tasks\/modes(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: bothModes
    ? { ordinary: { enabled: true, can_view: true, can_submit: true }, batch: { enabled: true, can_view: true, can_submit: true } }
    : { ordinary: { enabled: true, can_view: true, can_submit: true }, batch: { enabled: false, can_view: false, can_submit: false, reason: 'disabled' } } } }))
  await page.route(/\/api\/v1\/image-tasks\/filters(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: { platforms: [], models: [] } } }))
  await page.route(/\/api\/v1\/image-tasks(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: { object: 'list', data: [], has_more: false } } }))
  await page.goto('/image-tasks')
  // Single mode: the whole mode header row (title, ownership hint and read-only
  // badge) is not rendered; the query card is the plain filter card.
  await expect(page.locator('[data-testid="async-image-platform-filter"]')).toBeVisible()
  await expect(page.getByTestId('image-tasks-header')).toHaveCount(0)
  await expect(page.locator('.table-page-query-head')).toHaveCount(0)
  await expect(page.locator('.table-page-query--headed')).toHaveCount(0)
  expect(await cardFrame(page, '.table-page-query')).toMatchObject({ radius: '24px', border: '1px' })

  // Both modes: the shared tab switch rides the 60px header row inside the query card.
  bothModes = true
  await page.reload()
  const header = page.getByTestId('image-tasks-header')
  await expect(header).toBeVisible()
  const query = page.locator('.table-page-query--headed')
  await expect(query).toHaveCount(1)
  await expect(query.locator('.table-page-query-head [data-testid="image-tasks-header"]')).toHaveCount(1)
  await expect(page.getByTestId('image-task-mode-switcher')).toBeVisible()
  expect(await cardFrame(page, '.table-page-query--headed')).toMatchObject({ radius: '18px', border: '1px' })
  expect(await page.evaluate(() => {
    const head = document.querySelector('.table-page-query-head')!
    const tabs = document.querySelector('[data-testid="image-task-mode-switcher"]')!
    const style = getComputedStyle(head)
    return {
      headHeight: Math.round(head.getBoundingClientRect().height),
      padTop: style.paddingTop,
      padBottom: style.paddingBottom,
      borderBottom: style.borderBottomWidth,
      tabHeight: Math.round(tabs.getBoundingClientRect().height),
    }
  })).toEqual({ headHeight: 61, padTop: '12px', padBottom: '12px', borderBottom: '1px', tabHeight: 36 })
  // The sidebar brand logo is a bare icon: no frame, fill or radius.
  expect(await page.locator('.sidebar-logo').evaluate(element => {
    const style = getComputedStyle(element)
    return { border: style.borderTopWidth, radius: style.borderRadius, bgImage: style.backgroundImage }
  })).toEqual({ border: '0px', radius: '0px', bgImage: 'none' })

  for (const [path, selector] of [['/redeem', '.redeem-workspace'], ['/profile', '[data-testid="profile-shell"]']] as const) {
    await page.goto(path)
    await expect(page.locator(selector)).toBeVisible()
    const [mainWidth, contentWidth] = await page.evaluate(sel => [
      Math.round(document.querySelector('.app-main')!.getBoundingClientRect().width),
      Math.round(document.querySelector(sel)!.getBoundingClientRect().width),
    ], selector)
    expect(contentWidth, path).toBe(mainWidth)
  }

  await page.route(/\/api\/v1\/payment\/checkout-info(?:\?|$)/, route => route.fulfill({ json: { code: 0, data: {
    methods: {}, global_min: 1, global_max: 1000, balance_disabled: false, balance_recharge_multiplier: 1,
    subscription_usd_to_cny_rate: 0, recharge_fee_rate: 0, help_text: '', help_image_url: '', stripe_publishable_key: '',
    plans: [{ id: 1, group_id: 1, group_platform: 'openai', name: 'Plan', description: '', price: 10, original_price: 20, validity_days: 30, validity_unit: 'day', features: [], for_sale: true, recommended: true, sort_order: 1 }],
  } } }))
  await page.goto('/purchase')
  const plan = page.locator('.subscription-plan-card').first()
  await expect(plan).toBeVisible()
  expect(await plan.evaluate(element => {
    const style = getComputedStyle(element)
    return { border: style.borderTopWidth, rail: getComputedStyle(element, '::before').content }
  })).toEqual({ border: '0px', rail: 'none' })
  const badge = plan.locator('.plan-recommended-badge')
  await expect(badge).toBeVisible()
  await expect(badge.locator('.plan-recommended-text')).toHaveText(/推荐|Recommended/)
  expect(await badge.evaluate(element => {
    const text = element.querySelector('.plan-recommended-text')!
    const style = getComputedStyle(text)
    return {
      height: Math.round(element.getBoundingClientRect().height),
      fontSize: style.fontSize,
      fontStyle: style.fontStyle,
    }
  })).toEqual({ height: 24, fontSize: '14px', fontStyle: 'italic' })
})
