import { chromium, expect } from '@playwright/test'

// Exercise real clicks against a production bundle. A failed optional read must
// stay inside its panel. No request may submit data, reach a live API or leave
// this origin. Cover all four locale/palette pairs with fresh browser storage.
const origin = new URL(process.argv[2]).origin
const user = { id: 1, role: 'admin', email: 'admin@example.test', username: 'Example', status: 'active' }
const settings = { site_name: 'Example', site_subtitle: 'Example site', model_plaza_enabled: true, risk_control_enabled: true, available_channels_enabled: true, available_channels_layout: 'both',
  table_page_size_options: [20], custom_menu_items: [], registration_email_suffix_whitelist: [] }
const empty = { items: [], total: 0, pages: 1, page_size: 20, page: 1 }
// Two authorized groups offer the same model at different rates. The page must
// merge the cards, retain both quotes, and not fetch again when changing views.
const catalog = {
  user_rate_status: 'loaded',
  groups: [1, 2].map(id => ({
    id, name: 'Group ' + id, platform: 'openai', rate_multiplier: 1,
    models: [{
      name: 'sample-model', offer_key: 'offer-' + id, source: { name: 'openai', description: '' }, platform: 'openai', billing_unit: 'token',
      price_status: 'resolved', pricing: { input_price: 0.000002, output_price: 0.00001, intervals: [] },
      rate_quote: { effective_multiplier: id - 1, base_multiplier: id - 1, platform_multiplier: 1, model_multiplier: 1, peak_multiplier: 1 },
    }],
  })),
}
const responses = {
  '/channels/available': catalog,
  '/announcements': [],
  '/usage': empty,
  '/keys': empty,
  '/groups/available': [],
  '/auth/me': user,
  '/settings/public': settings,
  '/subscriptions/active': [],
  '/admin/settings': settings,
  '/admin/settings/appearance': { background_url: '', light_mask: 30, dark_mask: 48, accent_color: '#14B8A6', card_transparency: 0 },
  '/admin/settings/email-templates': {},
  '/image-tasks/modes': { ordinary: { enabled: true, can_submit: true, can_view: true }, batch: { enabled: false, can_submit: false, can_view: false } },
  '/admin/image-tasks/settings': { ordinary_enabled: true, batch_enabled: false, storage_secret_configured: false, storage: { reuse_backup_s3: false, prefix: 'images/' } },
  '/admin/payment/providers': [],
  '/admin/backups/s3-config': { endpoint: '', region: 'auto', bucket: '', access_key_id: '', prefix: 'backups/', append_date_path: true, force_path_style: false },
  '/admin/backups/schedule': { enabled: false, cron_expr: '0 2 * * *', retain_days: 14, retain_count: 10 },
  '/admin/backups': { items: [] },
  '/admin/users': { ...empty, total:1, items:[{ ...user, role:'user', balance:10, concurrency:2, created_at:'2026-01-01' }] },
  '/admin/accounts': { ...empty, total:1, items:[{id:4,name:'Fixture account',platform:'openai',type:'apikey',group_ids:[7],status:'active',schedulable:true,concurrency:1,created_at:'2026-01-01'}] },
  '/admin/groups': { ...empty, total:1, items:[{id:7,name:'Example group',platform:'openai',status:'active',account_count:1,active_account_count:1,rate_multiplier:1}] },
  '/admin/groups/usage-summary': [{group_id:7,today_cost:1.25,yesterday_cost:2.5,total_cost:9.75}],
  '/admin/groups/capacity-summary': [],
  '/admin/user-attributes': [],
  '/admin/groups/all': [{id:7,name:'Example group',platform:'openai',status:'active'}],
  '/admin/proxies/all': [],
  '/admin/tls-fingerprint-profiles': empty,
  '/admin/prompt-audit/config': { enabled: false, endpoints: [], scanners: [], group_ids: [], all_groups: true },
  '/admin/prompt-audit/events': {},
  '/admin/prompt-audit/groups': [],
  '/admin/risk-control/config': { enabled: false, endpoints: [], thresholds: {}, blocked_keywords: [], group_ids: [],
    all_groups: true, mode: 'pre_block', text_api_mode: 'blocking', model_filter: { type: 'all', models: [] } },
}
async function check(browser, locale, colorScheme) {
  const zh = locale === 'zh-CN'
  const page = await browser.newPage({ locale, colorScheme, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  const errors = []
  const writes = []
  const reads = []
  const ranges = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text().split('\n')[0]) })
  await page.addInitScript(profile => {
    localStorage.setItem('auth_user', JSON.stringify(profile))
    localStorage.setItem('auth_token', 'layout-fixture')
    localStorage.setItem('admin_guide_1_admin_v4_interactive', 'true')
    localStorage.setItem('user_guide_1_admin_v4_interactive', 'true')
  }, user)
  await page.routeWebSocket(/.*/, ws => ws.close())
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    // This POST only reads today's counters. Intercept it here; no API traffic leaves the browser.
    if (request.method() === 'POST' && url.pathname === '/api/v1/admin/accounts/today-stats/batch') {
      return route.fulfill({json:{code:0,data:{stats:{4:{requests:5,cost:1.5,tokens:16}}}}})
    }
    if (request.method() !== 'GET') {
      writes.push(url.pathname)
      return route.abort()
    }
    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.replace(/^\/api\/v1/, '')
      if (path === '/usage') ranges.push([url.searchParams.get('start_date'), url.searchParams.get('end_date')])
      if (path === '/channels/available') reads.push(url.searchParams.get('model'))
      if (path === '/admin/settings/email-templates') return route.fulfill({ json: { code: 503, message: 'Fixture offline' } })
      return route.fulfill({ json: { code: 0, data: responses[path] ?? {} } })
    }
    // Ignore the server-injected live settings snapshot so the fixtures above
    // stay authoritative and no real deployment setting affects the checks.
    if (request.resourceType() === 'document') {
      const response = await route.fetch()
      const body = (await response.text()).replace(/<script\b[^>]*>\s*window\.__APP_CONFIG__=[\s\S]*?<\/script>/, '')
      return route.fulfill({ response, body })
    }
    return route.continue()
  })
  const click = (role, name) => page.getByRole(role, { name, exact: true }).click({ timeout: 5000 })
  const open = path => page.goto(origin + '/admin/' + path, { waitUntil: 'networkidle' })
  try {
    await open('risk-control')
    await click('button', zh ? '内容审计设置' : 'Moderation Settings')
    const dialog = page.getByRole('dialog')
    const tabs = dialog.getByRole('tab')
    await expect(tabs).toHaveCount(8)
    const labels = await tabs.allTextContents()
    expect(labels).toEqual(expect.arrayContaining(zh ? ['基础', '审计范围', '运行队列', '命中通知', '风险阈值', '关键词拦截', '会话封禁', '日志保留']
      : ['Basic', 'Scope', 'Runtime', 'Hit Notice', 'Risk Thresholds', 'Keyword Block', 'Session Block', 'Retention']))
    for (const tab of await tabs.all()) {
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(dialog).not.toContainText('admin.riskControl.')
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await open('settings')
    const site = page.getByLabel(zh ? '站点名称' : 'Site Name', { exact: true })
    await site.fill('Draft site', { timeout: 5000 })
    // Preview changes the palette locally. Leaving the tab must roll back its
    // effects without a save, while the two drafts survive navigation.
    const alpha = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--console-card-alpha'))
    await expect(page.locator('.appearance-sample-card')).toHaveCount(2)
    await page.locator('#console-appearance-transparency-number').fill('45')
    await expect.poll(alpha).toBe('0.55')
    await click('tab', zh ? '邮件设置' : 'Email')
    await expect.poll(alpha).toBe('1')
    await expect(page.getByText(zh ? '暂无可用的邮件模板事件或语言。' : 'No email template events or locales are available yet.', { exact: true })).toBeVisible()
    await click('tab', zh ? '通用设置' : 'General')
    await expect(site).toHaveValue('Draft site')
    await expect(page.locator('#console-appearance-transparency-number')).toHaveValue('45')
    // Wide tables: one shared header, a separate pager and a single menu per record.
    // Small screens: preserve the row and actions, collapse dense filters only.
    for (const path of ['users','groups','accounts']) {
      console.log('checking table', path)
      await open(path)
      const workspace = page.locator('main .table-page-layout').first()
      await expect(workspace.locator('thead')).toHaveCount(1)
      await expect(workspace.locator('tbody tr')).toHaveCount(1)
      await expect(workspace.locator('.table-page-pagination')).toBeVisible()
      await expect(workspace).not.toContainText(/(?:adminConsole|admin|common)\.[a-zA-Z]+/)
      if (path === 'groups') await expect(workspace.locator('td[data-field="usage"]')).toContainText('$2.50')
      if (path === 'accounts') {
        await expect(workspace.locator('td[data-field="groups"]')).toHaveText('Example group')
        // Successful batch without user_cost: show account billing only, never a fake zero.
        const usage = workspace.locator('td[data-field="usage"]')
        await expect(usage).toContainText('A $1.50')
        await expect(usage).not.toContainText('U $')
      }
      if (path === 'users') {
        await workspace.locator('td[data-field="actions"] .action-menu-trigger').click()
        await expect(page.locator('.action-menu-content')).toBeVisible()
      } else if (path === 'accounts') {
        await workspace.locator('td[data-field="actions"] .table-action-neutral').click()
        await expect(page.locator('.action-menu-content')).toBeVisible()
      } else {
        await workspace.locator('td[data-field="actions"] button[aria-haspopup="menu"]').click()
        await expect(page.getByRole('menu')).toBeVisible()
      }
      await page.keyboard.press('Escape')
      await expect(page.locator('.action-menu-content')).toHaveCount(0)
      await expect(page.getByRole('menu')).toHaveCount(0)
      await page.setViewportSize({width:1024,height:900})
      const viewport = workspace.locator('.record-table-scroll')
      await viewport.evaluate(el => { el.scrollLeft=80 })
      await expect.poll(() => viewport.locator('th:not(.sticky-col)').evaluateAll(headers => {
        const edge = document.querySelector('th.sticky-col-right').getBoundingClientRect().left
        return headers.every(cell => cell.getBoundingClientRect().right <= edge + 1 || cell.style.clipPath !== '')
      })).toBe(true)
      await page.setViewportSize({width:375,height:820})
      await expect(workspace.locator('.record-card-actions')).toBeVisible()
      await expect(workspace.locator('.record-card-fields')).toHaveCount(1)
      if (path !== 'users') {
        await expect(workspace.locator('.filter-field input')).toBeHidden()
        await workspace.locator('.mobile-filters-toggle').click()
        await expect(workspace.locator('.filter-field input')).toBeVisible()
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.setViewportSize({width:1440,height:900})
      await expect(workspace.locator('tbody tr')).toHaveCount(1)
    }
    await click('button', zh ? '添加账号' : 'Create Account')
    await expect(dialog.getByText(zh ? '加载模板失败' : 'Failed to load profiles')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await open('prompt-audit')
    await click('tab', zh ? '事件' : 'Events')
    await expect(page.getByText(zh ? '无法加载审计事件。' : 'Unable to load audit events.')).toBeVisible()
    await click('tab', zh ? '配置' : 'Configuration')
    await page.goto(origin + '/available-channels', { waitUntil: 'networkidle' })
    const card = page.locator('.catalog-model-card')
    await expect(card).toHaveCount(1)
    await expect(card).toContainText('$0–$2')
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.every(read => read === null)).toBe(true)
    reads.length = 0
    const trigger = page.getByRole('button', { name: zh ? '查看 sample-model 的全部报价详情' : 'View all quotes for sample-model' })
    await trigger.click()
    await dialog.getByRole('button', { name: 'Group 1', exact: true }).click({ timeout: 5000 })
    await expect(dialog.locator('.catalog-quote')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await click('button', zh ? '列表' : 'List')
    await expect(page.getByTestId('catalog-model-list')).toBeVisible()
    await page.setViewportSize({ width: 375, height: 812 })
    await trigger.click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await click('button', zh ? '卡片' : 'Cards')
    await expect(card).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(reads).toEqual(['sample-model', 'sample-model'])
    // The nested calendar must stay on screen and must not commit the
    // draft on Escape. Only applying the outer range may issue another read.
    await page.goto(origin + '/usage', { waitUntil: 'networkidle' })
    const range = page.locator('.date-picker-trigger')
    await expect(range).toContainText(zh ? '近24小时' : 'Last 24 Hours')
    expect(ranges).toHaveLength(1)
    expect(ranges[0].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date))).toBe(true)
    await range.click()
    const menu = page.locator('.date-picker-dropdown')
    const start = menu.getByRole('button', { name: zh ? '开始日期' : 'Start Date' })
    await start.click()
    const calendar = page.locator('.date-time-panel')
    await expect(calendar.getByRole('button', { name: zh ? '上个月' : 'Previous month' })).toBeVisible()
    const box = await calendar.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(375)
    expect(box.y + box.height).toBeLessThanOrEqual(812)
    await page.keyboard.press('Escape')
    await expect(start).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(range).toBeFocused()
    expect(ranges).toHaveLength(1)
    await page.setViewportSize({ width: 1440, height: 900 })
    await range.click()
    await menu.getByText(zh ? '近 7 天' : 'Last 7 Days', { exact: true }).click()
    expect(ranges).toHaveLength(1)
    await menu.getByText(zh ? '应用' : 'Apply', { exact: true }).click()
    await expect.poll(() => ranges.length).toBe(2)
    expect(ranges[1][0]).not.toBe(ranges[0][0])
    expect(ranges[1][1]).toBe(ranges[0][1])
    expect(await page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(colorScheme === 'dark')
    expect(errors).toEqual([])
    expect(writes).toEqual([])
    console.log(locale, colorScheme, 'admin, catalog and usage interaction checks passed')
  } finally {
    await page.close()
  }
}

const browser = await chromium.launch()
try {
  for (const locale of ['en-US', 'zh-CN']) {
    for (const theme of ['light', 'dark']) await check(browser, locale, theme)
  }
} finally {
  await browser.close()
}
