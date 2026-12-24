import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { wheelScroll } from './wheel'
import { group, offer } from '../src/components/channels/__tests__/catalogFixtures'

// Acceptance source: the approved Chrome user-page audit requires fixed page
// chrome, independent record/card scrolling, aligned rounded panels, 10 invited
// users per page, and a single scrolling subscription list. These tests
// mount production views and intercept only their HTTP boundary; they never
// inject CSS or replacement DOM to obtain the expected geometry.
const user = {
  id: 9999, role: 'user', status: 'active', email: 'review@example.test', username: 'Reviewer',
  balance: 260, concurrency: 6, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
}

// Image-task proposal R1/R2: keyboard-operable mode cards fit narrow screens,
// share one layout, and disabled creation leaves existing history manageable.
test('image task cards fit phones and gate creation while preserving history', async ({ page }, info) => {
  const { theme, locale } = presentation(info)
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    let data: unknown = []
    if (path === '/api/v1/image-tasks/modes') data = {
      ordinary: { enabled: false, can_view: true, can_submit: false, reason: 'disabled' },
      batch: { enabled: true, can_view: true, can_submit: true },
    }
    else if (path === '/api/v1/image-tasks/filters') data = { platforms: ['unknown'], models: ['retired-image-model'] }
    else if (path === '/api/v1/image-tasks') data = { object: 'list', has_more: false, data: [{
      id: 'imgtask_history', task_id: 'imgtask_history', object: 'image.generation.task',
      model: 'retired-image-model', prompt_preview: 'Historical image', status: 'completed',
      created_at: 1790000000, expires_at: 1790086400, archive_status: 'unarchived', read_status: 'unarchived',
      thumbnail_urls: [], download_available: false,
    }] }
    else if (path === '/api/v1/keys') data = { items: [], pages: 1 }
    else if (path === '/api/v1/auth/me' || path === '/api/v1/user/profile') data = user
    await route.fulfill({ json: { code: 0, data } })
  })
  for (const width of [320, 359, 360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=image-tasks&product=1&theme=${theme}&locale=${locale}`)
    const ordinary = page.getByTestId('image-task-mode-ordinary')
    const batch = page.getByTestId('image-task-mode-batch')
    await expect(ordinary).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
    await expect(page.getByTestId('image-tasks-readonly')).toBeVisible()
    await expect(page.getByTestId('view-task-imgtask_history')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.image-task-embedded .btn-primary').first()).toBeDisabled()
    await expect(page.locator('.app-layout')).toHaveCount(1)
    const ordinaryBox = (await ordinary.boundingBox())!
    const batchBox = (await batch.boundingBox())!
    expect(ordinaryBox.x).toBeGreaterThanOrEqual(0)
    expect(batchBox.x + batchBox.width).toBeLessThanOrEqual(width)
    if (width < 360) {
      expect(batchBox.y).toBeGreaterThanOrEqual(ordinaryBox.y + ordinaryBox.height)
      expect(batchBox.x).toBe(ordinaryBox.x)
      expect(batchBox.width).toBe(ordinaryBox.width)
    } else {
      expect(batchBox.y).toBe(ordinaryBox.y)
      expect(batchBox.x).toBeGreaterThanOrEqual(ordinaryBox.x + ordinaryBox.width)
    }
    await batch.focus()
    await page.keyboard.press('Enter')
    await expect(batch).toHaveAttribute('aria-pressed', 'true')
    await ordinary.focus()
    await page.keyboard.press('Enter')
    await expect(ordinary).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('view-task-imgtask_history')).toBeVisible()
  }
})

test('ordinary image tasks show generation duration in table and card layouts', async ({ page }, info) => {
  const { theme, locale } = presentation(info)
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    let data: unknown = []
    if (path === '/api/v1/image-tasks/modes') data = {
      ordinary: { enabled: true, can_view: true, can_submit: false },
      batch: { enabled: false, can_view: false, can_submit: false },
    }
    else if (path === '/api/v1/image-tasks/filters') data = { platforms: [], models: [] }
    else if (path === '/api/v1/image-tasks') data = { object: 'list', has_more: false, data: [{
      id: 'imgtask_duration', task_id: 'imgtask_duration', object: 'image.generation.task',
      model: 'gpt-image-1', prompt_preview: 'Duration preview', status: 'completed',
      created_at: 1790000000, completed_at: 1790000065, expires_at: 1790086400,
      archive_status: 'unarchived', read_status: 'unarchived', thumbnail_urls: [], download_available: false,
    }] }
    else if (path === '/api/v1/keys') data = { items: [], pages: 1 }
    else if (path === '/api/v1/auth/me' || path === '/api/v1/user/profile') data = user
    await route.fulfill({ json: { code: 0, data } })
  })

  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=image-tasks&product=1&theme=${theme}&locale=${locale}`)
    await expect(page.getByTestId('view-task-imgtask_duration')).toBeVisible({ timeout: 60_000 })
    const durationLabel = locale === 'zh' ? '生图耗时' : 'Generation time'
    const durationHeading = page.locator('thead th[data-field="duration"]:visible')
    if (await durationHeading.count()) await expect(durationHeading).toHaveText(durationLabel)
    else await expect(page.locator('[data-field="duration"]:visible')).toContainText(durationLabel)
    await expect(page.locator('[data-testid="task-duration-imgtask_duration"]:visible')).toHaveText('1m 5s')
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  }
})

test('ordinary image tasks show complete thumbnails at each size', async ({ page }, info) => {
  const { theme, locale } = presentation(info)
  const previews = [
    { name: 'landscape', width: 256, height: 128 },
    { name: 'portrait', width: 128, height: 256 },
    { name: 'long', width: 32, height: 256 },
  ]
  const reads: string[] = []
  await page.route('https://storage.example.test/**', async route => {
    const path = new URL(route.request().url()).pathname
    reads.push(path)
    const [variant, name] = path.slice(1).split('/')
    const preview = previews.find(item => item.name === name)
    if (!preview) return route.abort()
    const scale = variant === 'large' ? 4 : 1
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${preview.width * scale}" height="${preview.height * scale}"><rect width="100%" height="100%" fill="green"/></svg>`,
    })
  })
  const task = {
    id: 'imgtask_preview', task_id: 'imgtask_preview', object: 'image.generation.task',
    model: 'image-model', status: 'completed', prompt_preview: 'Thumbnail sizes',
    created_at: 1790000000, expires_at: 1790086400, archive_status: 'archived',
    read_status: 'readable', requested_images: 3, actual_images: 3, download_available: true,
  }
  const urls = (variant: string) => previews.map(({ name }) => `https://storage.example.test/${variant}/${name}`)
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    let data: unknown = []
    if (path === '/api/v1/image-tasks/modes') data = {
      ordinary: { enabled: true, can_view: true, can_submit: false },
      batch: { enabled: false, can_view: false, can_submit: false },
    }
    else if (path === '/api/v1/image-tasks/filters') data = { platforms: [], models: [] }
    else if (path === '/api/v1/image-tasks') data = {
      object: 'list', has_more: false, data: [{ ...task, thumbnail_urls: urls('small') }],
    }
    else if (path === '/api/v1/image-tasks/imgtask_preview') data = { ...task, thumbnail_urls: urls('large') }
    else if (path === '/api/v1/keys') data = { items: [], pages: 1 }
    else if (path === '/api/v1/auth/me' || path === '/api/v1/user/profile') data = user
    await route.fulfill({ json: { code: 0, data } })
  })
  async function expectPreview(image: Locator, ratio: number) {
    await expect(image).toBeVisible({ timeout: 60_000 })
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(image).toHaveCSS('object-fit', 'contain')
    const box = (await image.boundingBox())!
    expect(box.width / box.height).toBeCloseTo(ratio, 2)
    return box.height
  }
  await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=image-tasks&product=1&theme=${theme}&locale=${locale}`)
  for (const preview of previews) {
    const height = await expectPreview(page.locator(`img[src$="/small/${preview.name}"]`), preview.width / preview.height)
    expect(height).toBeLessThanOrEqual(48)
  }
  expect(reads.sort()).toEqual(previews.map(({ name }) => '/small/' + name).sort())
  await page.getByTestId('view-task-imgtask_preview').click()
  for (const preview of previews) {
    const height = await expectPreview(page.locator(`img[src$="/large/${preview.name}"]`), preview.width / preview.height)
    expect(height).toBeGreaterThan(48)
  }
  expect(reads.sort()).toEqual(['small', 'large'].flatMap(variant => previews.map(({ name }) => `/${variant}/${name}`)).sort())
})

// docs/AVAILABLE_CHANNELS.md: real production list rows must fit 320px phones,
// render as a unified four-column directory on wide screens, and preserve
// quotes, toolbar layout switching, keyboard focus and cache.
test('available-channel list fits both themes and supports quote details, filtering and copying', async ({ page }, info) => {
  test.setTimeout(120_000)
  const { theme, locale } = presentation(info)
  const longName = 'model-00-' + 'long-id-'.repeat(16)
  const catalog = {
    groups: [
      group(1, Array.from({ length: 11 }, (_, index) => offer(index === 0 ? longName : `model-${String(index).padStart(2, '0')}`))),
      group(2, [offer('anthropic-model', { platform: 'anthropic' })]),
      group(3, [offer('model-01')]),
    ],
    user_rate_status: 'loaded',
  }
  let listReads = 0
  const writes: string[] = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET') writes.push(url.pathname)
    let data: unknown = []
    if (url.pathname === '/api/v1/channels/available') {
      expect(url.searchParams.get('view')).toBe('catalog')
      const modelQuery = url.searchParams.get('model')
      if (modelQuery) {
        data = {
          ...catalog,
          groups: catalog.groups
            .map(item => ({ ...item, models: item.models.filter(m => m.name.toLowerCase() === modelQuery.toLowerCase()) }))
            .filter(item => item.models.length > 0),
        }
      } else {
        listReads++
        for (const key of ['page', 'page_size', 'category', 'platform', 'search']) {
          expect(url.searchParams.has(key)).toBe(false)
        }
        data = catalog
      }
    } else if (url.pathname === '/api/v1/auth/me' || url.pathname === '/api/v1/user/profile') data = user
    await route.fulfill({ json: { code: 0, data } })
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { sessionStorage.setItem('copied-model', text) } } })
  })
  for (const width of [320, 768, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=channels&layout=list&product=1&theme=${theme}&locale=${locale}`)
    // The first production-view import on a WSL bind mount can be cold. Wait
    // for the page itself before applying the normal data/geometry assertions.
    await expect(page.getByTestId('catalog-results')).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId('catalog-heading')).toHaveCount(0)
    const filters = page.getByTestId('catalog-filters')
    await expect(filters.locator('.segmented-control')).toHaveCount(0)
    const list = page.getByTestId('catalog-model-list')
    await expect(list.locator('h3')).toHaveCount(12)
    await expect(page.locator('.pagination-card')).toHaveCount(0)

    const searchBox = (await filters.locator('input[type="search"]').boundingBox())!
    if (width >= 1024) {
      expect(searchBox.width).toBeGreaterThanOrEqual(220)
      expect(searchBox.width).toBeLessThanOrEqual(345)
    } else {
      expect(searchBox.width).toBeGreaterThan(160)
    }

    const geometry = await list.evaluate(element => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      clipped: [...element.querySelectorAll('.catalog-list-row')].some(row => row.scrollWidth > row.clientWidth + 1),
      headerVisible: getComputedStyle(element.querySelector('.catalog-dir-header')!).display !== 'none',
    }))
    expect(geometry.overflow).toBe(false)
    expect(geometry.clipped).toBe(false)
    expect(geometry.headerVisible).toBe(width === 1920)

    const lastModel = list.getByRole('heading', { name: 'model-10' })
    await lastModel.scrollIntoViewIfNeeded()
    await expect(lastModel).toBeInViewport()
    // Narrow layouts scroll the whole page. Desktop keeps the toolbar in view.
    if (width < 1024) await filters.scrollIntoViewIfNeeded()
    await expect(filters).toBeInViewport()

    // The entire row, including its prices and empty area, opens quote details.
    const row = list.locator('.catalog-list-row').first()
    await row.scrollIntoViewIfNeeded()
    const box = (await row.boundingBox())!
    await row.click({ position: { x: box.width - 8, y: box.height - 8 } })
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveAccessibleName('anthropic-model')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    await row.scrollIntoViewIfNeeded()
    const prices = row.locator('.catalog-price-val').first()
    await expect(prices).toContainText('$2')
    const priceBox = (await prices.boundingBox())!
    await page.mouse.click(priceBox.x + priceBox.width / 2, priceBox.y + priceBox.height / 2)
    await expect(page.getByRole('dialog')).toBeVisible()
    // Clicking the read-only dialog's backdrop is another supported close path.
    await page.getByRole('dialog').click({ position: { x: 1, y: 1 } })
    await expect(page.getByRole('dialog')).toBeHidden()
  }

  // Toolbar view switcher toggles card <-> list without extra catalog reads.
  await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=channels&layout=both&product=1&theme=${theme}&locale=${locale}`)
  await expect(page.locator('.catalog-model-card')).toHaveCount(12, { timeout: 60_000 })
  const readsBeforeToggle = listReads
  // docs/AVAILABLE_CHANNELS.md specifies the shared pressed-button switch.
  const viewSwitch = page.getByTestId('catalog-filters').locator('.segmented-control button[aria-pressed]')
  await expect(viewSwitch.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await viewSwitch.nth(0).click()
  await expect(viewSwitch.nth(0)).toHaveAttribute('aria-pressed', 'true')
  await viewSwitch.nth(1).click()
  await expect(viewSwitch.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(viewSwitch.nth(0)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.catalog-model-card')).toHaveCount(12)
  expect(listReads).toBe(readsBeforeToggle)
  await viewSwitch.nth(0).click()
  await expect(viewSwitch.nth(0)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('catalog-model-list')).toBeVisible()
  expect(listReads).toBe(readsBeforeToggle)

  await page.locator('input[type="search"]').fill('model-01')
  const list = page.getByTestId('catalog-model-list')
  await expect(list.locator('h3')).toHaveCount(1)
  expect(listReads).toBe(readsBeforeToggle)
  const trigger = list.locator('.catalog-list-open')
  await trigger.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAccessibleName('model-01')
  await expect(dialog.locator('.catalog-comparison tbody tr')).toHaveCount(2)
  await expect(dialog.locator('.catalog-quote')).toHaveCount(0)
  await dialog.locator('.catalog-comparison tbody tr').first().click()
  await expect(dialog.locator('.catalog-quote')).toHaveCount(1)
  await dialog.locator('.catalog-copy-model').click()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('copied-model'))).toBe('model-01')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Space')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Close modal' }).click()
  await expect(dialog).toBeHidden()
  await list.locator('.catalog-copy-model').click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('copied-model'))).toBe('model-01')
  expect(writes).toEqual([])
})
const invitees = Array.from({ length: 32 }, (_, index) => ({
  user_id: index + 1, email: `invitee-${index + 1}@example.test`, username: `Invitee ${String(index + 1).padStart(2, '0')}`,
  total_rebate: index + 1, created_at: '2026-10-01T12:00:00Z',
}))
const subscriptions = Array.from({ length: 28 }, (_, index) => ({
  id: index + 1, user_id: 9999, group_id: index + 1, status: 'active',
  starts_at: '2026-01-01T00:00:00Z', expires_at: '2099-12-31T00:00:00Z',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  daily_usage_usd: 2, weekly_usage_usd: 5, monthly_usage_usd: 10, five_hour_usage_usd: 1,
  daily_window_start: null, weekly_window_start: null, monthly_window_start: null, five_hour_window_start: null,
  group: {
    id: index + 1, name: `Audit plan ${String(index + 1).padStart(2, '0')}`, platform: 'openai',
    description: 'Monthly production-compatible subscription fixture', rate_multiplier: 1,
    status: 'active', is_exclusive: false, subscription_type: 'subscription',
    five_hour_limit_usd: 10, daily_limit_usd: 25, weekly_limit_usd: 125, monthly_limit_usd: 400,
    peak_rate_enabled: false,
  },
}))

async function interceptAuditAPI(page: Page) {
  const writes: string[] = []
  const historyRequests: Array<{ page: number; size: number }> = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET') writes.push(`${request.method()} ${url.pathname}`)
    let data: unknown = { items: [], total: 0, pages: 0, enabled: false }
    if (url.pathname === '/api/v1/redeem/history') {
      const current = Number(url.searchParams.get('page') || 1)
      const size = Number(url.searchParams.get('page_size') || 20)
      historyRequests.push({ page: current, size })
      const count = Math.min(size, Math.max(0, 61 - (current - 1) * size))
      data = { total: 61, page: current, page_size: size, pages: Math.ceil(61 / size), items: Array.from({ length: count }, (_, index) => {
        const id = (current - 1) * size + index + 1
        return { id, code: `R${String(id).padStart(6, '0')}-CODE`, type: 'balance', value: id, status: 'used',
          used_at: '2026-10-01T12:00:00Z', created_at: '2026-10-01T12:00:00Z', notes: `Redeemed record ${id}` }
      }) }
    } else if (url.pathname === '/api/v1/user/aff') {
      data = { user_id: 9999, aff_code: 'AUDIT-INVITE', inviter_id: null, aff_count: 32, aff_quota: 12.5,
        aff_frozen_quota: 2.5, aff_history_quota: 30, effective_rebate_rate_percent: 10, invitees }
    } else if (url.pathname === '/api/v1/redeem/group-balances') {
      data = [
        { group_id: 5, group_name: 'GPT-5.2 旗舰池', available_balance: 35.5, grants: [
          { available_balance: 10, expires_at: '2026-12-31T06:59:40Z' },
          { available_balance: 25.5, expires_at: null },
        ] },
        { group_id: 3, group_name: 'Claude Sonnet 4.5 官方池', available_balance: 5.25, grants: [
          { available_balance: 5.25, expires_at: '2026-12-26T06:59:40Z' },
        ] },
      ]
    } else if (url.pathname === '/api/v1/subscriptions') data = subscriptions
    else if (url.pathname === '/api/v1/subscriptions/active' || url.pathname === '/api/v1/subscriptions/progress') data = []
    else if (url.pathname === '/api/v1/subscriptions/summary') data = { active_count: 0, subscriptions: [] }
    else if (url.pathname === '/api/v1/image-tasks/modes') data = {
      ordinary: { enabled: false, can_submit: false, can_view: false, reason: 'disabled' },
      batch: { enabled: false, can_submit: false, can_view: false, reason: 'disabled' },
    }
    else if (url.pathname === '/api/v1/auth/me' || url.pathname === '/api/v1/user/profile') data = user
    else if (url.pathname === '/api/v1/settings/public') data = { contact_info: 'support@example.test' }
    await route.fulfill({ json: { code: 0, data } })
  })
  return { writes, historyRequests }
}

function presentation(info: TestInfo) {
  return { theme: info.project.use.colorScheme === 'dark' ? 'dark' : 'light', locale: info.project.use.locale?.startsWith('zh') ? 'zh' : 'en' }
}

async function openAuditPage(page: Page, name: string, info: TestInfo, width: number) {
  const { theme, locale } = presentation(info)
  await page.setViewportSize({ width, height: width === 2560 ? 1205 : 900 })
  await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=${name}&theme=${theme}&locale=${locale}`)
  await expect(page.locator('.app-layout-user.app-layout-workspace')).toBeVisible({ timeout: 60_000 })
}

async function assertFooterAtWorkspaceBottom(footer: Locator, anchor: Locator) {
  await expect(footer).toBeInViewport()
  const content = (await anchor.boundingBox())!
  const values = await footer.evaluate(footerElement => {
    const main = document.querySelector('.app-main') as HTMLElement
    const rect = footerElement.getBoundingClientRect()
    const box = main.getBoundingClientRect()
    const style = getComputedStyle(footerElement)
    return {
      left: rect.left, right: rect.right, bottom: rect.bottom - box.bottom,
      radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius].map(parseFloat),
      mainOverflow: main.scrollHeight - main.clientHeight,
      documentOverflow: document.documentElement.scrollWidth - innerWidth,
      hit: footerElement.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
    }
  })
  values.left -= content.x
  values.right -= content.x + content.width
  expect(Math.abs(values.left)).toBeLessThanOrEqual(1)
  expect(Math.abs(values.right)).toBeLessThanOrEqual(1)
  expect(Math.abs(values.bottom)).toBeLessThanOrEqual(1)
  expect(values.radius.every(radius => radius >= 12)).toBe(true)
  expect(values.mainOverflow).toBeLessThanOrEqual(1)
  expect(values.documentOverflow).toBeLessThanOrEqual(1)
  expect(values.hit).toBe(true)
}

async function assertEqualPairAndFourGuides(page: Page, pairSelector: string, guidesSelector: string) {
  const pair = await page.locator(pairSelector).evaluateAll(elements => elements.map(el => {
    const r = el.getBoundingClientRect()
    return { top: r.top, left: r.left, right: r.right, height: r.height, width: r.width }
  }))
  expect(pair).toHaveLength(2)
  expect(Math.abs(pair[0]!.top - pair[1]!.top)).toBeLessThanOrEqual(1)
  expect(Math.abs(pair[0]!.height - pair[1]!.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(pair[0]!.width - pair[1]!.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(pair[1]!.left - pair[0]!.right - 16)).toBeLessThanOrEqual(1)
  const guides = await page.locator(guidesSelector).evaluateAll(elements => elements.map(el => {
    const r = el.getBoundingClientRect()
    return { top: r.top, left: r.left, right: r.right, height: r.height }
  }))
  expect(guides).toHaveLength(4)
  expect(guides.every(rect => Math.abs(rect.top - guides[0]!.top) <= 1)).toBe(true)
  expect(guides.every(rect => Math.abs(rect.height - guides[0]!.height) <= 1)).toBe(true)
  expect(Math.abs(guides[0]!.left - pair[0]!.left)).toBeLessThanOrEqual(1)
  expect(Math.abs(guides[3]!.right - pair[1]!.right)).toBeLessThanOrEqual(1)
}

async function wheelBodyWithoutMovingFooter(page: Page, viewport: Locator, footer: Locator) {
  const originalFooter = await footer.boundingBox()
  await wheelScroll(page, viewport, 600)
  await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await footer.boundingBox()).toEqual(originalFooter)
}

// With order-based rebates both counts belong together, history must not
// wrap to a fifth card, and large counts must not collide on a narrow desktop.
test('affiliate invitation counts share a card and history stays in the desktop row', async ({ page }, info) => {
  const { writes } = await interceptAuditAPI(page)
  const detail = {
    user_id: 9999, aff_code: 'AUDIT-INVITE', aff_count: 0, successful_invitee_count: 0, order_required: true,
    aff_quota: 0, aff_frozen_quota: 0, aff_history_quota: 0, effective_rebate_rate_percent: 5, invitees: [],
  }
  await page.route(url => url.pathname === '/api/v1/user/aff', route => route.fulfill({ json: { code: 0, data: detail } }))
  await openAuditPage(page, 'affiliate', info, 2560)
  const cards = page.locator('.affiliate-stats > .card')
  await expect(cards).toHaveCount(4)
  const zh = presentation(info).locale === 'zh'
  await expect(cards.nth(1)).toContainText(zh ? '邀请人数' : 'Invited Users')
  await expect(cards.nth(1)).toContainText(zh ? '成功邀请人数' : 'Successful Invites')
  await expect(cards.last()).toContainText(zh ? '历史返利额度' : 'Historical Rebate Quota')
  for (const [width, height] of [[2560, 1205], [1440, 900], [1024, 900], [375, 812]]) {
    await page.setViewportSize({ width, height })
    const tops = await cards.evaluateAll(items => items.map(item => item.getBoundingClientRect().top))
    expect(new Set(tops).size).toBe(width >= 1024 ? 1 : 4)
    expect(await cards.nth(1).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  detail.aff_count = 12345
  detail.successful_invitee_count = 4507
  await openAuditPage(page, 'affiliate', info, 1024)
  const counts = cards.nth(1).locator('.tabular-nums')
  await expect(counts).toHaveText(['12,345', '4,507'])
  for (const height of [900, 1205]) {
    await page.setViewportSize({ width: 1024, height })
    expect(await counts.evaluateAll(values => values.every(value => value.scrollWidth <= value.clientWidth))).toBe(true)
  }
  expect(writes).toEqual([])
})

for (const width of [1440, 2560]) {
  test(`real redemption layout keeps equal cards, four guidance panels and fixed paging at ${width}px`, async ({ page }, info) => {
    const { writes, historyRequests } = await interceptAuditAPI(page)
    await openAuditPage(page, 'redeem', info, width)
    const root = page.locator('.redeem-workspace')
    const footer = page.locator('.redeem-history-pagination')
    await expect(page.getByText('Redeemed record 1', { exact: true })).toBeVisible()
    await expect(page.locator('.redeem-group-balances [data-testid="group-balance-item"]')).toHaveCount(2)
    expect(await page.locator('.redeem-balance-card').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await assertEqualPairAndFourGuides(page, '.redeem-top-row > .card', '.redeem-guide-grid > li')
    await assertFooterAtWorkspaceBottom(footer, root)
    await wheelBodyWithoutMovingFooter(page, page.locator('.redeem-history'), footer)
    const labels = presentation(info).locale === 'zh' ? { next: '下一页', previous: '上一页' } : { next: 'Next', previous: 'Previous' }
    await footer.getByRole('button', { name: labels.next, exact: true }).click()
    await expect(page.getByText('Redeemed record 21', { exact: true })).toBeVisible()
    await expect(page.getByText('Redeemed record 1', { exact: true })).toHaveCount(0)
    expect(historyRequests).toContainEqual({ page: 2, size: 20 })
    await expect.poll(() => page.locator('.redeem-history').evaluate(el => el.scrollTop)).toBe(0)
    await expect(footer.getByRole('button', { name: labels.previous, exact: true })).toBeEnabled()
    await assertFooterAtWorkspaceBottom(footer, root)
    expect(writes).toEqual([])
  })

  test(`real affiliate layout keeps its table independently scrollable with ten actual rows at ${width}px`, async ({ page }, info) => {
    const { writes } = await interceptAuditAPI(page)
    await openAuditPage(page, 'affiliate', info, width)
    // useStaticTableHeaders splits only a genuinely overflowing table. Keep the
    // wide width but use a laptop height so ten rows exercise that real path.
    await page.setViewportSize({ width, height: 900 })
    const root = page.locator('.affiliate-workspace')
    const footer = page.locator('.affiliate-pagination')
    const rows = page.locator('.affiliate-invitees table.record-table tbody tr')
    await expect(rows).toHaveCount(10)
    await expect(rows.first()).toContainText('Invitee 01')
    await assertEqualPairAndFourGuides(page, '.affiliate-top-row > .card', '.affiliate-guide-grid > li')
    await assertFooterAtWorkspaceBottom(footer, root)
    const body = page.locator('.affiliate-invitees-viewport')
    // At full height all ten compact rows fit. Constrain the table viewport to
    // activate the split header as soon as the records need to scroll.
    if (width === 2560) {
      await expect(rows.last()).toBeInViewport({ ratio: 1 })
      expect(await body.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0)
      await body.evaluate(element => {
        element.style.setProperty('max-height', '180px', 'important')
        element.style.setProperty('height', '180px', 'important')
        element.style.setProperty('flex', 'none', 'important')
        element.style.overflowY = 'auto'
      })
      await assertFooterAtWorkspaceBottom(footer, root)
    }
    // The production App.vue table adapter owns the header rail and native body.
    const viewport = page.locator('.affiliate-invitees [data-static-table-body-viewport]')
    await expect(viewport).toBeVisible()
    if (width === 2560) {
      await body.evaluate(element => {
        element.style.setProperty('--record-table-max-height', '260px', 'important')
        element.style.removeProperty('max-height')
        element.style.removeProperty('height')
        element.style.removeProperty('flex')
      })
      await expect.poll(() => page.locator('.affiliate-invitees .static-table-frame')
        .evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
      await page.locator('.affiliate-invitees .static-table-frame').evaluate(element => {
        element.style.setProperty('height', '260px', 'important')
      })
      await expect.poll(() => viewport.evaluate(element => element.clientHeight)).toBeGreaterThan(0)
    }
    const header = page.locator('.affiliate-invitees .static-table-header-rail')
    const usableBody = await viewport.evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
        twoRows: [...element.querySelectorAll('tbody tr')].slice(0, 2).reduce((height, row) => height + row.getBoundingClientRect().height, 0),
      }
    })
    expect(usableBody.height).toBeGreaterThanOrEqual(usableBody.twoRows)
    const frame = page.locator('.affiliate-invitees .static-table-frame')
    expect(await frame.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
    // The frame owns all four outer corners and shares the zone card's curve,
    // so scrolling the body never reveals a cut or mismatched corner.
    const zoneCard = page.locator('.affiliate-invitees')
    const [frameRadius, zoneRadius, viewportRadius] = await Promise.all([
      frame.evaluate(element => parseFloat(getComputedStyle(element).borderRadius)),
      zoneCard.evaluate(element => parseFloat(getComputedStyle(element).borderRadius)),
      viewport.evaluate(element => parseFloat(getComputedStyle(element).borderRadius)),
    ])
    expect(frameRadius).toBe(zoneRadius)
    expect(viewportRadius).toBe(0)
    const headerBefore = await header.boundingBox()
    await wheelBodyWithoutMovingFooter(page, viewport, footer)
    expect(await header.boundingBox()).toEqual(headerBefore)
    expect(await frame.evaluate(element => element.scrollTop)).toBe(0)
    const labels = presentation(info).locale === 'zh' ? { next: '下一页', pageFour: '跳转到第 4 页' } : { next: 'Next', pageFour: 'Go to page 4' }
    await footer.getByRole('button', { name: labels.next, exact: true }).click()
    await expect(rows).toHaveCount(10)
    await expect(rows.first()).toContainText('Invitee 11')
    await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBe(0)
    await footer.getByRole('button', { name: labels.pageFour, exact: true }).click()
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toContainText('Invitee 31')
    await expect(footer.getByRole('button', { name: labels.next, exact: true })).toBeDisabled()
    await assertFooterAtWorkspaceBottom(footer, root)
    expect(await page.locator('.affiliate-invitation button').count()).toBe(2)
    await expect(page.locator('.affiliate-transfer button')).toBeEnabled()
    expect(writes).toEqual([])
  })

  // All 28 cards must fit a four-column grid with no paging or clipping.
  // Scrolling to the last row keeps the heading fixed and performs no writes.
  test(`real subscriptions keep four columns and scroll to the last card without pagination at ${width}px`, async ({ page }, info) => {
    const { writes } = await interceptAuditAPI(page)
    const { theme, locale } = presentation(info)
    await page.setViewportSize({ width, height: width === 2560 ? 1205 : 900 })
    // Exercise full transparency: the scrollport must not clip its final cards
    // or reserve a blank strip between the cards and the fixed chrome.
    await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=subscriptions&theme=${theme}&locale=${locale}&alpha=0`)
    const header = page.getByTestId('subscriptions-heading')
    const cards = page.getByTestId('subscription-card')
    const frame = page.getByTestId('subscriptions-activity')
    const viewport = frame.locator('.user-card-scroll-viewport')
    await expect(cards).toHaveCount(28)
    await expect(cards.first()).toContainText('Audit plan 01')
    await expect(cards.last()).toContainText('Audit plan 28')
    await expect(page.locator('.subscriptions-page .pagination-container')).toHaveCount(0)
    const cardBoxes = await cards.evaluateAll(elements => elements.map(el => {
      const r = el.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top }
    }))
    expect(cardBoxes.slice(0, 4).every(rect => Math.abs(rect.top - cardBoxes[0]!.top) <= 1)).toBe(true)
    expect(cardBoxes[4]!.top).toBeGreaterThan(cardBoxes[0]!.top)
    expect(cardBoxes.slice(4, 8).every(rect => Math.abs(rect.top - cardBoxes[4]!.top) <= 1)).toBe(true)
    expect(cardBoxes[8]!.top).toBeGreaterThan(cardBoxes[4]!.top)
    const headingBox = (await header.boundingBox())!
    expect(Math.abs(cardBoxes[0]!.left - headingBox.x)).toBeLessThanOrEqual(1)
    // The scroll viewport widens itself by its scrollbar so the reserved gutter
    // never shrinks the cards; that re-measure settles a frame after the cards
    // appear, so wait for it and then compare the settled geometry.
    await expect.poll(async () => {
      const heading = (await header.boundingBox())!
      const rights = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().right))
      return Math.abs(rights[3]! - heading.x - heading.width)
    }).toBeLessThanOrEqual(1)
    const settled = await cards.evaluateAll(elements => elements.map(el => {
      const r = el.getBoundingClientRect()
      return { left: r.left, right: r.right }
    }))
    expect(Math.abs(settled[3]!.right - headingBox.x - headingBox.width)).toBeLessThanOrEqual(1)
    const frameBox = (await frame.boundingBox())!
    expect(Math.abs(frameBox.x - headingBox.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(frameBox.width - headingBox.width)).toBeLessThanOrEqual(1)
    expect(await viewport.evaluate(el => ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].every(property => parseFloat(getComputedStyle(el).getPropertyValue(property.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`))) >= 12))).toBe(true)
    const beforeHeader = await header.boundingBox()
    await wheelScroll(page, viewport, await viewport.evaluate(el => el.scrollHeight))
    await expect(cards.last()).toBeInViewport({ ratio: 0.99 })
    expect(await header.boundingBox()).toEqual(beforeHeader)
    expect(writes).toEqual([])
  })
}

// History follows all cards, even when both lists exceed nine. Long names
// must not overflow on phones. Reading the oldest row never triggers a write.
for (const width of [320, 1280]) {
  test(`subscription history follows all current cards without pagination at ${width}px`, async ({ page }, info) => {
    const { writes } = await interceptAuditAPI(page)
    const longName = `ExpiredPlan${'LongGroupLabel'.repeat(7)}`
    const historyRows = subscriptions.slice(0, 10).map((subscription, index) => ({
      ...subscription,
      status: 'expired',
      expires_at: `2026-03-${String(index + 1).padStart(2, '0')}T12:00:00Z`,
      group: { ...subscription.group, name: index === 9 ? longName : subscription.group.name },
    }))
    await page.route(url => url.pathname === '/api/v1/subscriptions', route => route.fulfill({
      json: { code: 0, data: [...historyRows, ...subscriptions.slice(-10)] },
    }))
    await openAuditPage(page, 'subscriptions', info, width)

    const cards = page.getByTestId('subscription-card')
    const history = page.getByTestId('subscription-history')
    const latestName = history.getByText(longName, { exact: true }).filter({ visible: true })
    const latestExpiry = history.locator('time[datetime="2026-03-10T12:00:00Z"]').filter({ visible: true })
    await expect(cards).toHaveCount(10)
    await expect(cards.last()).toContainText('Audit plan 28')
    await expect(latestName).toBeVisible()
    await expect(latestExpiry).toBeVisible()
    await expect(history.locator('time').filter({ visible: true })).toHaveCount(10)
    await expect(page.locator('.subscriptions-page .pagination-container')).toHaveCount(0)
    const lastCard = (await cards.last().boundingBox())!
    const historyBounds = (await history.boundingBox())!
    expect(historyBounds.y).toBeGreaterThanOrEqual(lastCard.y + lastCard.height)
    const nameBounds = (await latestName.boundingBox())!
    expect(nameBounds.x).toBeGreaterThanOrEqual(historyBounds.x)
    expect(nameBounds.x + nameBounds.width).toBeLessThanOrEqual(historyBounds.x + historyBounds.width + 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)

    const oldest = history.getByText('Audit plan 01', { exact: true }).filter({ visible: true })
    await oldest.scrollIntoViewIfNeeded()
    await expect(oldest).toBeInViewport()
    await expect(cards.last()).toContainText('Audit plan 28')
    expect(writes).toEqual([])
  })
}

// Acceptance source: the desktop page audit requires subscription titles to use
// the card's available width, with complete renewal actions below them and an
// unbroken expiration label. Long names must fit the current desktop grid.
for (const width of [1280, 1920]) {
  test(`desktop subscription titles use the available card width without squeezing their actions at ${width}px`, async ({ page }, info) => {
    const { writes } = await interceptAuditAPI(page)
    const longName = `DesktopSubscription${'LongPlanName'.repeat(8)}`
    await page.route(url => url.pathname === '/api/v1/subscriptions', route => route.fulfill({
      json: { code: 0, data: [{ ...subscriptions[0], group: {
        ...subscriptions[0]!.group, name: longName,
      } }] },
    }))
    await openAuditPage(page, 'subscriptions', info, width)
    const card = page.getByTestId('subscription-card')
    const renewLabel = presentation(info).locale === 'zh' ? '续费' : 'Renew'
    const renew = card.getByRole('button', { name: renewLabel })
    await expect(renew).toBeVisible()
    const geometry = await card.evaluate(element => {
      const heading = element.querySelector('h3')!
      const headingRect = heading.getBoundingClientRect()
      const button = element.querySelector('button')!
      const buttonRect = button.getBoundingClientRect()
      const header = heading.closest('.border-b')!
      const headerRect = header.getBoundingClientRect()
      const expiryRow = element.querySelector('[data-testid="subscription-expiration"]')!
      const label = expiryRow.firstElementChild!
      const labelRect = label.getBoundingClientRect()
      return {
        headerWidth: headerRect.width,
        titleWidth: headingRect.width,
        actionsBelowTitle: buttonRect.top >= headingRect.bottom,
        expiryLabelHeight: labelRect.height,
        expiryLabelLineHeight: parseFloat(getComputedStyle(label).lineHeight),
        actionHit: button.contains(document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2)),
        overflow: element.scrollWidth - element.clientWidth,
      }
    })
    expect(geometry.titleWidth).toBeGreaterThan(geometry.headerWidth - 64)
    expect(geometry.actionsBelowTitle).toBe(true)
    expect(geometry.expiryLabelHeight).toBeLessThanOrEqual(geometry.expiryLabelLineHeight + 1)
    expect(geometry.actionHit).toBe(true)
    expect(geometry.overflow).toBeLessThanOrEqual(1)
    expect(writes).toEqual([])
  })
}

// Acceptance source: the mobile page audit requires long user-controlled labels
// and order references to stay inside their cards, with fully reachable actions
// at both a narrow phone width and the reviewed 390px viewport. Checking only
// document overflow misses content clipped by overflow-hidden cards.
for (const width of [320, 390]) {
  test(`mobile subscription names and renewal actions remain inside their cards at ${width}px`, async ({ page }, info) => {
    const { writes } = await interceptAuditAPI(page)
    const longName = `MobileSubscription${'LongGroupName'.repeat(8)}`
    await page.route(url => url.pathname === '/api/v1/subscriptions', route => route.fulfill({
      json: { code: 0, data: [{ ...subscriptions[0], group: {
        ...subscriptions[0]!.group, name: longName, description: 'UnbrokenDescription'.repeat(8),
      } }] },
    }))
    await openAuditPage(page, 'subscriptions', info, width)
    const card = page.getByTestId('subscription-card')
    await expect(card).toHaveCount(1)
    await expect(card.getByRole('heading', { name: longName })).toBeVisible()
    const renewLabel = presentation(info).locale === 'zh' ? '续费' : 'Renew'
    const renew = card.getByRole('button', { name: renewLabel })
    await renew.scrollIntoViewIfNeeded()
    const bounds = await card.evaluate(element => {
      const cardRect = element.getBoundingClientRect()
      const heading = element.querySelector('h3')!
      const button = element.querySelector('button')!
      const headingRect = heading.getBoundingClientRect()
      const buttonRect = button.getBoundingClientRect()
      return {
        overflow: element.scrollWidth - element.clientWidth,
        headingOverflow: heading.scrollWidth - heading.clientWidth,
        headingInside: headingRect.left >= cardRect.left && headingRect.right <= cardRect.right,
        buttonInside: buttonRect.left >= cardRect.left && buttonRect.right <= cardRect.right,
        buttonHit: [0.15, 0.5, 0.85].every(position => button.contains(document.elementFromPoint(
          buttonRect.left + buttonRect.width * position, buttonRect.top + buttonRect.height / 2,
        ))),
        documentOverflow: document.documentElement.scrollWidth - innerWidth,
      }
    })
    expect(bounds.overflow).toBeLessThanOrEqual(1)
    expect(bounds.headingOverflow).toBeLessThanOrEqual(1)
    expect(bounds.headingInside).toBe(true)
    expect(bounds.buttonInside).toBe(true)
    expect(bounds.buttonHit).toBe(true)
    expect(bounds.documentOverflow).toBeLessThanOrEqual(1)
    await renew.click()
    await expect(page).toHaveURL(/\/purchase\?tab=subscription&group=1$/)
    expect(writes).toEqual([])
  })

  for (const resolved of [true, false]) {
    test(`mobile payment result keeps a long ${resolved ? 'resolved' : 'return'} order reference and actions reachable at ${width}px`, async ({ page }, info) => {
      await interceptAuditAPI(page)
      const reference = `MOBILE${'1234567890'.repeat(12)}`
      await page.route('**/api/v1/**/orders/verify', route => route.fulfill(resolved ? {
        json: { code: 0, data: { out_trade_no: reference, status: 'FAILED', paid: false } },
      } : { status: 404, json: { code: 404, message: 'Order not found' } }))
      const { theme, locale } = presentation(info)
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`/layout-tests/index.html?view=user-layout&auditPage=payment-result&theme=${theme}&locale=${locale}&out_trade_no=${reference}&trade_status=TRADE_CLOSED`)
      const orderReference = page.getByText(reference, { exact: true })
      await expect(orderReference).toBeVisible()
      const card = page.locator('.card').filter({ has: orderReference })
      expect(await card.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
      expect(await orderReference.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
      const actions = card.getByRole('button')
      await expect(actions).toHaveCount(2)
      for (const action of await actions.all()) {
        await action.scrollIntoViewIfNeeded()
        expect(await action.evaluate(element => {
          const rect = element.getBoundingClientRect()
          return rect.left >= 0 && rect.right <= innerWidth
            && element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
        })).toBe(true)
      }
      await actions.last().click()
      await expect(page).toHaveURL(/\/orders$/)
    })
  }
}


// API-key test acceptance: editable `hi` text prompts, the account connection
// test's image prompt, and the actual text/image result remain usable in the
// normal key page, including expanded model menus on phones and both themes.
test('API key tests show editable prompts and text or image results without overflowing the dialog', async ({ page }, info) => {
  await interceptAuditAPI(page)
  const fixtureGroup = { id: 99901, name: 'Test connection', platform: 'openai', status: 'active', rate_multiplier: 1 }
  await page.route(url => url.pathname === '/api/v1/keys', route => route.fulfill({ json: { code: 0, data: {
    items: [{ id: 99901, name: 'Prompt and image review', key: 'sk-browser-fixture', status: 'active',
      group_binding_mode: 'single', group_id: fixtureGroup.id, group: fixtureGroup,
      created_at: '2026-01-01T00:00:00Z' }], total: 1, pages: 1, page: 1, page_size: 20,
  } } }))
  await page.route(url => url.pathname === '/api/v1/groups/available', route => route.fulfill({ json: { code: 0, data: [fixtureGroup] } }))
  await page.route(url => url.pathname === '/api/v1/groups/rates', route => route.fulfill({ json: { code: 0, data: {} } }))
  await page.route(url => url.pathname === '/api/v1/usage/dashboard/api-keys-usage', route => route.fulfill({ json: { code: 0, data: { stats: {} } } }))
  const imageModel = 'illustration-' + 'public-model-alias-'.repeat(5)
  await page.route(url => url.pathname === '/api/v1/groups/99901/native-access', route => route.fulfill({ json: { code: 0, data: {
    endpoints: ['/v1/responses', '/v1/images/generations'], conversion_endpoints: [], models: [
      ...['gpt-5', ...Array.from({ length: 5 }, (_, index) => `text-fixture-${index}`)].map(name => ({
        name, platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: [],
      })),
      { name: imageModel, platform: 'openai', endpoints: ['/v1/images/generations'], conversion_endpoints: [], is_image: true },
    ],
  } } }))
  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII='
  const answer = 'Hello.\n<em>Show this as text.</em>\n' + 'long-output-'.repeat(45)
  const requests: Array<{ path: string; body: Record<string, unknown> }> = []
  for (const path of ['/v1/responses', '/v1/images/generations']) {
    await page.route(url => url.pathname === path, async route => {
      const request = route.request()
      expect(request.method()).toBe('POST')
      expect(request.headers().authorization).toBe('Bearer sk-browser-fixture')
      requests.push({ path, body: request.postDataJSON() })
      await route.fulfill({ json: path === '/v1/responses' ? { output_text: answer } : { data: [{ b64_json: image }] } })
    })
  }
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  for (const width of [375, 1440]) {
    await openAuditPage(page, 'keys', info, width)
    const before = requests.length
    await page.getByTestId('test-key-action').click()
    const dialog = page.getByRole('dialog')
    const prompt = dialog.locator('textarea#key-test-prompt')
    const trigger = dialog.locator('#key-test-model')
    await trigger.click()
    await page.getByRole('option', { name: 'gpt-5', exact: true }).click()
    await expect(prompt).toHaveValue('hi')
    expect(requests).toHaveLength(before)
    await prompt.fill('Say hello to the reviewer.')
    await page.getByTestId('key-test-start').click()
    await expect(page.getByTestId('key-test-output-text')).toHaveText(answer)
    expect(requests.slice(before)).toEqual([{ path: '/v1/responses', body: {
      model: 'gpt-5', input: 'Say hello to the reviewer.', stream: false, max_output_tokens: 128,
    } }])
    await expect(dialog.locator('em')).toHaveCount(0)
    expect(await dialog.locator('.modal-body').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await prompt.fill('hi')
    await expect(page.getByTestId('key-test-output-text')).toHaveCount(0)

    await trigger.click()
    const panel = page.locator(`#${await trigger.getAttribute('aria-controls')}`)
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('textbox')).toBeVisible()
    const menu = (await panel.boundingBox())!
    expect(menu.x).toBeGreaterThanOrEqual(0)
    expect(menu.x + menu.width).toBeLessThanOrEqual(width)
    expect(menu.y).toBeGreaterThanOrEqual(0)
    expect(menu.y + menu.height).toBeLessThanOrEqual(900)
    await panel.getByRole('option', { name: imageModel, exact: true }).click()
    await expect(prompt).toHaveValue('Generate a cute orange cat astronaut sticker on a clean pastel background.')
    await prompt.fill('Generate a blue cat sticker.')
    await page.getByTestId('key-test-start').click()
    const preview = page.getByTestId('key-test-output-image')
    await expect(preview).toHaveAttribute('src', `data:image/png;base64,${image}`)
    await expect.poll(() => preview.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    expect(requests).toHaveLength(before + 2)
    expect(requests.at(-1)).toMatchObject({ path: '/v1/images/generations', body: {
      model: imageModel, prompt: 'Generate a blue cat sticker.', n: 1,
    } })
    const bounds = (await preview.boundingBox())!
    const content = (await dialog.locator('.modal-content').boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(content.x)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(content.x + content.width)
    expect(await dialog.locator('.modal-body').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click()
  }
  expect(pageErrors).toEqual([])
})

// Audit feedback: the aggregate action must be as prominent as the ordinary
// creation action, and every selected group name must remain readable in place.
async function interceptAggregateKeyAPI(page: Page, saved = false) {
  await interceptAuditAPI(page)
  const keyWrites: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    // Bulk usage reads use POST; key configuration must remain unchanged until Save.
    if (request.method() !== 'GET' && /^\/api\/v1\/keys(?:\/|$)/.test(path)) keyWrites.push(`${request.method()} ${path}`)
  })
  const groups = [
    { id: 1, name: 'Claude 生产环境按量分组 · Production messages', platform: 'anthropic' },
    { id: 2, name: 'OpenAI-production-' + 'longscope'.repeat(10), platform: 'openai' },
    { id: 3, name: 'Gemini 按量分组 · Production generate content', platform: 'gemini' },
  ].map(item => ({ ...item, status: 'active', subscription_type: 'standard', rate_multiplier: 1 }))
  const items = saved ? [{ id: 99901, name: 'Saved aggregate colors', key: 'sk-browser-fixture', status: 'active', group_binding_mode: 'custom', group_id: null, aggregate_group_ids: [1, 2, 3], created_at: '2026-01-01T00:00:00Z' }] : []
  await page.route(url => url.pathname === '/api/v1/keys', route => route.fulfill({ json: { code: 0, data: { items, total: items.length, pages: saved ? 1 : 0, page: 1, page_size: 20 } } }))
  if (saved) {
    await page.route(url => url.pathname === '/api/v1/keys/99901', route => route.fulfill({ json: { code: 0, data: items[0] } }))
  }
  await page.route(url => url.pathname === '/api/v1/usage/dashboard/api-keys-usage', route => route.fulfill({ json: { code: 0, data: { stats: {} } } }))
  await page.route(url => url.pathname === '/api/v1/groups/available', route => route.fulfill({ json: { code: 0, data: groups } }))
  await page.route(url => url.pathname === '/api/v1/groups/rates', route => route.fulfill({ json: { code: 0, data: {} } }))
  await page.route(url => url.pathname === '/api/v1/channels/available', route => route.fulfill({ json: { code: 0, data: { groups: [], user_rate_status: 'loaded' } } }))
  return { keyWrites, groups }
}

test('aggregate key creation is as prominent as ordinary key creation', async ({ page }, info) => {
  await interceptAggregateKeyAPI(page)
  const appearance = (element: Element) => {
    const style = getComputedStyle(element)
    return { fill: style.backgroundColor, gradient: style.backgroundImage, border: style.borderColor, foreground: style.color }
  }
  // Primary actions must stay reachable when only query fields are collapsed.
  for (const width of [375, 768, 1440]) {
    await openAuditPage(page, 'keys', info, width)
    const aggregate = page.getByTestId('create-aggregate-key')
    const ordinary = page.locator('[data-tour="keys-create-btn"]')
    await expect(aggregate).toBeVisible()
    await expect(ordinary).toBeVisible()
    expect(await aggregate.evaluate(appearance)).toEqual(await ordinary.evaluate(appearance))
    if (width < 1024) {
      const toggle = page.locator('.mobile-filters-toggle')
      const search = page.locator('.filter-field input').first()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(search).toBeHidden()
      await toggle.click()
      await expect(search).toBeVisible()
      await toggle.click()
      await expect(search).toBeHidden()
      await expect(aggregate).toBeVisible()
      await expect(ordinary).toBeVisible()
    }
  }
})

test('aggregate group selections show every full name and keep the open menu clear of the growing field', async ({ page }, info) => {
  const { keyWrites, groups } = await interceptAggregateKeyAPI(page)
  const locale = presentation(info).locale
  for (const width of [375, 768, 1440]) {
    await openAuditPage(page, 'keys', info, width)
    await page.getByTestId('create-aggregate-key').click()
    await page.locator('#key-aggregate-mode').click()
    await page.getByRole('option', { name: locale === 'zh' ? '自定义分组' : 'Custom groups', exact: true }).click()
    const field = page.getByTestId('aggregate-key-fields')
    await expect(field).not.toContainText('Composite 和订阅分组继续使用原有 Key 入口。')
    await expect(field).not.toContainText('Composite and subscription groups use the original key flow.')
    const trigger = field.getByRole('button', { name: locale === 'zh' ? '选择按量分组' : 'Select pay-as-you-go groups', exact: true })
    await trigger.click()
    const panel = page.locator(`#${await trigger.getAttribute('aria-controls')}`)
    const colors = []
    for (const group of groups) {
      const checkbox = panel.getByRole('checkbox', { name: `${group.name} · ×1`, exact: true })
      const option = checkbox.locator('..').getByTestId('aggregate-group-option')
      const color = await option.evaluate(element => getComputedStyle(element).color)
      colors.push(color)
      await checkbox.check()
      await expect(trigger).toContainText(group.name)
      const badge = trigger.getByTestId('aggregate-selected-group').filter({ hasText: group.name })
      expect(await badge.evaluate(element => getComputedStyle(element).color)).toBe(color)
    }
    expect(new Set(colors).size).toBe(3)
    const expectFullSelection = async () => {
      await expect.poll(() => trigger.evaluate(element => {
        const label = element.querySelector('span')!
        const bounds = label.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(label)
        const field = element.getBoundingClientRect()
        const dialog = element.closest('.modal-content')!.getBoundingClientRect()
        return {
          allNamesFit: label.scrollWidth <= label.clientWidth + 1 && label.scrollHeight <= label.clientHeight + 1 && [...range.getClientRects()].every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1),
          fieldFitsDialog: field.left >= dialog.left && field.right <= dialog.right,
        }
      })).toEqual({ allNamesFit: true, fieldFitsDialog: true })
    }
    await expectFullSelection()
    await expect.poll(async () => {
      const menu = (await panel.boundingBox())!
      const anchor = (await trigger.boundingBox())!
      return menu.y + menu.height <= anchor.y || menu.y >= anchor.y + anchor.height
    }).toBe(true)
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expectFullSelection()
    await trigger.click()
    for (const group of groups) await expect(panel.getByRole('checkbox', { name: `${group.name} · ×1`, exact: true })).toBeChecked()
    await panel.getByRole('checkbox', { name: `${groups[1]!.name} · ×1`, exact: true }).uncheck()
    await expect(trigger).not.toContainText(groups[1]!.name)
    await expect(trigger).toContainText(groups[0]!.name)
    await expect(trigger).toContainText(groups[2]!.name)
    await page.keyboard.press('Escape')
    await expectFullSelection()
  }
  expect(keyWrites).toEqual([])
})

test('aggregate editing retains the ordinary key platform colors for saved group selections', async ({ page }, info) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const { keyWrites, groups } = await interceptAggregateKeyAPI(page, true)
  const locale = presentation(info).locale
  await openAuditPage(page, 'keys', info, 1440)
  // Read the existing ordinary-key option as the reference; no replacement
  // palette or class names in this test can define what "matches" means.
  await page.locator('[data-tour="keys-create-btn"]').click()
  await page.locator('[data-tour="key-form-group"]').click()
  const reference = page.getByRole('option').filter({ hasText: groups[0]!.name }).locator('.groupOptionItemBadge')
  await expect(reference).toBeVisible()
  const ordinaryColor = await reference.evaluate(element => getComputedStyle(element).color)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Close modal', exact: true }).click()

  // Row actions use the shared ActionMenu (AGENTS.md Console Shapes).
  await page.getByRole('button', { name: locale === 'zh' ? '更多' : 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: locale === 'zh' ? '编辑' : 'Edit', exact: true }).click()
  const field = page.getByTestId('aggregate-key-fields')
  const trigger = field.getByRole('button', { name: locale === 'zh' ? '选择按量分组' : 'Select pay-as-you-go groups', exact: true })
  await expect(trigger.getByTestId('aggregate-selected-group')).toHaveCount(3)
  const colors = []
  for (const group of groups) {
    const badge = trigger.getByTestId('aggregate-selected-group').filter({ hasText: group.name })
    colors.push(await badge.evaluate(element => getComputedStyle(element).color))
  }
  expect(colors[0]).toBe(ordinaryColor)
  expect(new Set(colors).size).toBe(3)
  await trigger.click()
  const panel = page.locator(`#${await trigger.getAttribute('aria-controls')}`)
  for (const [index, group] of groups.entries()) {
    const checkbox = panel.getByRole('checkbox', { name: `${group.name} · ×1`, exact: true })
    await expect(checkbox).toBeChecked()
    expect(await checkbox.locator('..').getByTestId('aggregate-group-option').evaluate(element => getComputedStyle(element).color)).toBe(colors[index])
  }
  await panel.getByRole('checkbox', { name: `${groups[1]!.name} · ×1`, exact: true }).uncheck()
  await expect(trigger.getByTestId('aggregate-selected-group')).toHaveCount(2)
  expect(keyWrites).toEqual([])
  expect(pageErrors).toEqual([])
})

// The user must be able to read and copy CLI configuration in either theme.
// Contrast is computed from the rendered production code and composited surface,
// independently of the classes chosen by the component.
for (const width of [1280, 1920]) for (const platform of ['openai', 'gemini']) {
  test(`API key instructions keep readable code and copy controls at ${width}px for ${platform}`, async ({ page }, info) => {
    await interceptAuditAPI(page)
    await page.route(url => url.pathname === '/api/v1/keys', route => route.fulfill({ json: { code: 0, data: {
      items: [{ id: 99901, name: 'Readability review key', key: 'sk-read-only-browser-fixture', status: 'active',
        created_at: '2026-01-01T00:00:00Z', group_id: 99901, group: {
          id: 99901, name: 'CLI readability review', platform, status: 'active', rate_multiplier: 1,
        } }], total: 1, pages: 1, page: 1, page_size: 20,
    } } }))
    await page.route(url => url.pathname === '/api/v1/usage/dashboard/api-keys-usage', route => route.fulfill({ json: { code: 0, data: { stats: {} } } }))
    await openAuditPage(page, 'keys', info, width)
    const accented = new URL(page.url())
    accented.searchParams.set('accent', '#ec4899')
    await page.goto(accented.href)
    const locale = presentation(info).locale
    await page.getByRole('button', { name: locale === 'zh' ? '使用密钥' : 'Use Key', exact: true }).click()
    const code = page.locator('.modal-body pre').first()
    await expect(code).toBeVisible()
    await expect(code).toContainText(platform === 'openai' ? 'model_provider' : 'GOOGLE_GEMINI_BASE_URL')
    const readContrast = () => code.evaluate(element => {
      type Color = [number, number, number, number]
      const pixel = document.createElement('canvas')
      pixel.width = pixel.height = 1
      const context = pixel.getContext('2d')!
      const parse = (value: string): Color => {
        context.clearRect(0, 0, 1, 1)
        context.fillStyle = value
        context.fillRect(0, 0, 1, 1)
        const rgba = context.getImageData(0, 0, 1, 1).data
        return [rgba[0]!, rgba[1]!, rgba[2]!, rgba[3]! / 255]
      }
      const over = (top: Color, bottom: Color): Color => {
        const alpha = top[3] + bottom[3] * (1 - top[3])
        return [0, 1, 2].map(i => (top[i]! * top[3] + bottom[i]! * bottom[3] * (1 - top[3])) / alpha).concat(alpha) as Color
      }
      const background = (target: Element): Color => {
        const ancestors: Element[] = []
        for (let current: Element | null = target; current; current = current.parentElement) ancestors.unshift(current)
        return ancestors.reduce((color, node) => over(parse(getComputedStyle(node).backgroundColor), color), [255, 255, 255, 1] as Color)
      }
      const luminance = (color: Color) => {
        const linear = color.slice(0, 3).map(value => { const channel = value / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4 })
        return .2126 * linear[0]! + .7152 * linear[1]! + .0722 * linear[2]!
      }
      const ratio = (target: Element) => {
        const bg = background(target), fg = over(parse(getComputedStyle(target).color), bg)
        const a = luminance(bg), b = luminance(fg)
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
      }
      const blocks = [...element.closest('.modal-body')!.querySelectorAll('pre')]
      const targets = blocks.flatMap(block => [block, ...block.querySelectorAll('span'), block.parentElement!.querySelector('button')!])
      return Math.min(...targets.filter(target => target.textContent?.trim()).map(ratio))
    })
    expect(await readContrast()).toBeGreaterThanOrEqual(4.5)
    const copy = code.locator('..').getByRole('button')
    await copy.hover()
    await copy.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => undefined))))
    expect(await readContrast()).toBeGreaterThanOrEqual(4.5)
    await copy.click()
    await expect(copy).toHaveText(locale === 'zh' ? '已复制' : 'Copied')
    await copy.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => undefined))))
    expect(await readContrast()).toBeGreaterThanOrEqual(4.5)
    await expect(copy).toHaveText(locale === 'zh' ? '已复制' : 'Copied')
  })
}
