import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import KeyUsagePage, {
  usd, fmtNum, formatDate, getUsageColor, modelTokenShare, dailyTokenShare, totalTokenShare,
  getRingOffset, buildRingItems, buildDetailRows, buildUsageStatCells, buildRingGridClass,
  formatResetTime, buildDateParams,
} from '../KeyUsagePage'

const appState = vi.hoisted(() => ({
  cachedPublicSettings: null as Record<string, unknown> | null,
  siteName: '', siteLogo: '', publicSettingsLoaded: true, subscription: true,
}))
const appMocks = vi.hoisted(() => ({ showInfo: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), fetchPublicSettings: vi.fn() }))
const translate = vi.hoisted(() => (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key)

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) }))
vi.mock('@/stores/app', () => ({
  useAppStore: (selector?: (state: typeof appState & { fetchPublicSettings: typeof appMocks.fetchPublicSettings; showInfo: typeof appMocks.showInfo; showSuccess: typeof appMocks.showSuccess; showError: typeof appMocks.showError }) => unknown) => {
    const state = {
      get cachedPublicSettings() { return appState.cachedPublicSettings },
      get siteName() { return appState.siteName },
      get siteLogo() { return appState.siteLogo },
      get publicSettingsLoaded() { return appState.publicSettingsLoaded },
      fetchPublicSettings: appMocks.fetchPublicSettings,
      showInfo: appMocks.showInfo,
      showSuccess: appMocks.showSuccess,
      showError: appMocks.showError,
    }
    return selector ? selector(state) : state
  },
}))
vi.mock('@/utils/featureFlags', () => ({
  FeatureFlags: { subscription: 'subscription' },
  resolveFeatureFlag: () => appState.subscription,
}))
vi.mock('@/api/url', () => ({ buildGatewayUrl: (path: string) => `https://gateway.example${path}` }))
vi.mock('@/components/common', async () => ({
  ...(await import('@/components/common/primitives')),
  ...(await import('@/components/common/Select')),
}))
vi.mock('../components/LocaleButton', () => ({ LocaleButton: () => <div data-testid="locale" /> }))

const response = (overrides: Record<string, unknown> = {}) => ({
  mode: 'quota_limited', isValid: true, status: 'active',
  quota: { limit: 100, used: 95, remaining: 5, unit: 'USD' },
  expires_at: '2099-01-01T00:00:00Z', days_until_expiry: 5,
  rate_limits: [
    { window: '5h', used: 1, limit: 2, reset_at: new Date(Date.now() + 2 * 3600000 + 5 * 60000).toISOString() },
    { window: '1d', used: 20, limit: 100, reset_at: new Date(Date.now() - 1000).toISOString() },
    { window: '7d', used: 3, limit: 4, reset_at: new Date(Date.now() + 3 * 86400000 + 4 * 3600000).toISOString() },
    { window: 'custom', used: 1, limit: 0, reset_at: null },
  ],
  usage: {
    today: { requests: 10, input_tokens: 100, output_tokens: 50, cache_creation_tokens: 25, cache_read_tokens: 25, total_tokens: 200, actual_cost: 0.5 },
    total: { requests: 20, input_tokens: 200, output_tokens: 100, cache_creation_tokens: 50, cache_read_tokens: 50, total_tokens: 400, actual_cost: 1.25 },
    rpm: 12, tpm: 345, average_duration_ms: 1234.5,
  },
  daily_usage: [
    { date: '2026-12-17', requests: 5, input_tokens: 50, output_tokens: 25, cache_read_tokens: 15, cache_write_tokens: 10, cost: 0.4 },
    { date: '2026-12-18', requests: 5, input_tokens: 50, output_tokens: 25, cache_read_tokens: 15, cache_write_tokens: 10, cost: 0.6, actual_cost: 0.55 },
  ],
  model_stats: [
    { model: 'gpt-5', requests: 8, input_tokens: 80, output_tokens: 40, cache_creation_tokens: 20, cache_read_tokens: 20, total_tokens: 160, actual_cost: 0.9 },
    { model: '', requests: 2, input_tokens: 20, output_tokens: 10, cache_creation_tokens: 5, cache_read_tokens: 5, total_tokens: 40, cost: 0.35 },
  ],
  ...overrides,
})
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
const mount = () => render(<MemoryRouter><KeyUsagePage /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  document.documentElement.classList.remove('dark')
  appState.cachedPublicSettings = { site_name: 'Cached Site', site_logo: '/cached.png', doc_url: 'https://docs.example', subscription_enabled: true }
  appState.siteName = 'Store Site'; appState.siteLogo = '/store.png'; appState.publicSettingsLoaded = true; appState.subscription = true
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockReturnValue({ matches: false }) })
})
afterEach(() => {
  vi.unstubAllGlobals(); vi.useRealTimers()
  document.documentElement.classList.remove('dark')
})

describe('KeyUsageView behavior coverage', () => {
  it('renders branding, toggles theme and key visibility, supports custom and preset ranges, daily and model tables', async () => {
    appState.publicSettingsLoaded = false
    const pending = deferred<{ ok: boolean; status: number; json: () => Promise<unknown> }>()
    const fetchMock = vi.fn().mockReturnValueOnce(pending.promise)
    vi.stubGlobal('fetch', fetchMock)
    const view = mount()
    await waitFor(() => expect(appMocks.fetchPublicSettings).toHaveBeenCalledTimes(1))
    expect(view.container.textContent).toContain('Cached Site')
    expect(view.container.querySelector('a[title="home.viewDocs"]')).not.toBeNull()
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('/cached.png')

    const theme = view.container.querySelector('button.theme-toggle') as HTMLButtonElement
    fireEvent.click(theme)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('theme')).toBe('dark')
    await waitFor(() => expect(theme.getAttribute('aria-label')).toBe('home.switchToLight'))
    fireEvent.click(theme)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem('theme')).toBe('light')
    await waitFor(() => expect(theme.getAttribute('aria-label')).toBe('home.switchToDark'))

    const keyInput = view.container.querySelector('input#usage-key') as HTMLInputElement
    expect(keyInput.type).toBe('password')
    const visibility = Array.from(view.container.querySelectorAll('button')).find(button => button.className.includes('absolute right-3'))!
    fireEvent.click(visibility)
    expect(keyInput.type).toBe('text')
    fireEvent.click(visibility)
    expect(keyInput.type).toBe('password')

    fireEvent.change(keyInput, { target: { value: ' sk-live ' } })
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(view.container.textContent).toContain('keyUsage.querying')
    expect(view.container.querySelector('.skeleton')).not.toBeNull()
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => pending.resolve(ok(response())))
    await waitFor(() => expect(view.container.textContent).toContain('keyUsage.dailyDetail'))

    const requestUrl = String(fetchMock.mock.calls[0]![0])
    expect(requestUrl).toContain('https://gateway.example/v1/usage?')
    expect(requestUrl).toContain('days=30')
    expect(requestUrl).toContain('timezone=')
    expect(fetchMock).toHaveBeenCalledWith(requestUrl, { headers: { Authorization: 'Bearer sk-live' } })
    expect(appMocks.showSuccess).toHaveBeenCalledWith('keyUsage.querySuccess')
    expect(view.container.textContent).toContain('keyUsage.dateRangeToday')

    const text = view.container.textContent || ''
    for (const expected of [
      'keyUsage.quotaMode', 'Active', 'keyUsage.totalQuota', 'keyUsage.limit5h', 'keyUsage.limitDaily', 'keyUsage.limit7d', 'custom',
      'keyUsage.usedQuota (5H)', 'keyUsage.usedQuota (D)', 'keyUsage.usedQuota (7D)', 'keyUsage.usedQuota (custom)',
      'keyUsage.resetNow', 'keyUsage.expiresAt', 'keyUsage.daysLeft:{"days":5}', 'keyUsage.todayRequests', 'keyUsage.avgDuration',
      '1235 ms', '12 / 345', 'keyUsage.dailyDetail', '2026-12-17', '$0.40', '$0.55', 'keyUsage.modelStats', 'gpt-5', '$0.90', '$0.35',
    ]) expect(text).toContain(expected)
    expect(view.container.querySelectorAll('tbody tr')).toHaveLength(4)
    expect(view.container.querySelectorAll('tbody td span').length).toBeGreaterThan(5)

    const buttons = () => Array.from(view.container.querySelectorAll('button'))
    fetchMock.mockResolvedValueOnce(ok(response({ daily_usage: [] })))
    fireEvent.click(buttons().find(item => item.textContent === 'keyUsage.dateRange7d')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(String(fetchMock.mock.calls[1]![0])).toMatch(/start_date=\d{4}-\d{2}-\d{2}&end_date=\d{4}-\d{2}-\d{2}&days=30/)
    expect(view.container.textContent).toContain('keyUsage.noDailyUsage')

    fetchMock.mockResolvedValueOnce(ok(response({ daily_usage: 'not-array', model_stats: [] })))
    fireEvent.click(buttons().find(item => item.textContent === 'keyUsage.dateRange30d')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    fetchMock.mockResolvedValueOnce(ok(response({ daily_usage: [], model_stats: [] })))
    fireEvent.click(buttons().find(item => item.textContent === 'keyUsage.dateRangeToday')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('start_date=')
    expect(view.container.querySelector('table')).toBeNull()

    fetchMock.mockResolvedValueOnce(ok(response()))
    fireEvent.click(buttons().find(item => item.textContent === 'keyUsage.dateRangeCustom')!)
    const dateInputs = Array.from(view.container.querySelectorAll('input[type="date"]'))
    expect(dateInputs).toHaveLength(2)
    fetchMock.mockResolvedValueOnce(ok(response()))
    fireEvent.change(dateInputs[0]!, { target: { value: '2026-12-01' } })
    fireEvent.change(dateInputs[1]!, { target: { value: '2026-12-18' } })
    fireEvent.click(buttons().find(item => item.textContent === 'keyUsage.apply')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('start_date=2026-12-01&end_date=2026-12-18')

    fetchMock.mockResolvedValueOnce(ok(response()))
    const daily7 = buttons().find(item => item.textContent === 'keyUsage.dateRange7d' && item.className.includes('min-w-12'))!
    fireEvent.click(daily7)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6))
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('days=7')
    const calls = fetchMock.mock.calls.length
    fireEvent.click(daily7)
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    fetchMock.mockResolvedValueOnce(ok(response()))
    fireEvent.click(buttons().find(item => item.textContent === 'keyUsage.dateRange90d')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(calls + 1))
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('days=90')
  })

  it('handles empty keys, error response shapes and network failures without showing results', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const view = mount()
    const keyInput = view.container.querySelector('input#usage-key') as HTMLInputElement
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    expect(appMocks.showInfo).toHaveBeenCalledWith('keyUsage.enterApiKey')
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.change(keyInput, { target: { value: 'sk-test' } })
    for (const [reply, expected] of [
      [{ ok: false, status: 401, json: async () => ({ error: { message: 'bad jwt' } }) }, 'bad jwt'],
      [{ ok: false, status: 403, json: async () => ({ message: 'forbidden key' }) }, 'forbidden key'],
      [{ ok: false, status: 500, json: async () => { throw new Error('bad json') } }, 'keyUsage.queryFailed (500)'],
    ] as const) {
      fetchMock.mockResolvedValueOnce(reply)
      fireEvent.keyDown(keyInput, { key: 'Enter' })
      await waitFor(() => expect(appMocks.showError).toHaveBeenLastCalledWith(expected))
      expect(view.container.textContent).not.toContain('keyUsage.detailInfo')
    }
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    await waitFor(() => expect(appMocks.showError).toHaveBeenLastCalledWith('network down'))
    fetchMock.mockRejectedValueOnce('not-an-error')
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    await waitFor(() => expect(appMocks.showError).toHaveBeenLastCalledWith('keyUsage.queryFailedRetry'))
    expect(view.container.querySelector('.skeleton')).toBeNull()
    expect(view.container.textContent).not.toContain('keyUsage.detailInfo')
  })

  it('renders wallet and subscription variants, plan statuses, expiry variants and disabled docs and subscription labels', async () => {
    appState.subscription = false; appState.cachedPublicSettings = null; appState.siteName = ''; appState.siteLogo = ''
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValue(ok({
      mode: 'wallet', isValid: true, status: 'active', balance: -1, planName: 'Pro Plan',
      expires_at: '2026-01-01T00:00:00Z', days_until_expiry: 0, remaining: 0,
      subscription: { five_hour_usage_usd: 9, five_hour_limit_usd: 10, daily_usage_usd: 0, daily_limit_usd: 0, weekly_usage_usd: 1, weekly_limit_usd: 2, monthly_usage_usd: 1, monthly_limit_usd: 4, expires_at: '2026-02-01T00:00:00Z' },
      usage: { today: { requests: null, input_tokens: null, output_tokens: null, cache_creation_tokens: null, cache_read_tokens: null, total_tokens: 0, actual_cost: null }, total: { requests: null, input_tokens: null, output_tokens: null, cache_creation_tokens: null, cache_read_tokens: null, total_tokens: 0, actual_cost: null }, rpm: 0, tpm: 0, average_duration_ms: 0 },
      daily_usage: [],
    }))
    const view = mount()
    expect(view.container.textContent).toContain('Sub2API Plus')
    expect(view.container.querySelector('a[href="https://docs.example"]')).toBeNull()
    expect(view.container.textContent).not.toContain('home.viewDocs')
    const keyInput = view.container.querySelector('input#usage-key') as HTMLInputElement
    fireEvent.change(keyInput, { target: { value: 'sk-wallet' } })
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    await waitFor(() => expect(view.container.textContent).toContain('keyUsage.billingType'))
    const text = view.container.textContent || ''
    expect(text).not.toContain('keyUsage.subscriptionType')
    expect(text).toContain('Pro Plan')
    expect(text).toContain('keyUsage.usedQuota (5h)')
    expect(text).toContain('keyUsage.usedQuota (W)')
    expect(text).toContain('keyUsage.usedQuota (M)')
    expect(text).not.toContain('keyUsage.usedQuota (D)')
    expect(text).toContain('keyUsage.subscriptionExpires')
    expect(text).toContain('-')

    fetchMock.mockResolvedValueOnce(ok({
      mode: 'quota_limited', isValid: false, status: 'quota_exhausted', quota: { limit: 0, used: 0, remaining: 0 },
      expires_at: '2026-12-18T00:00:00Z', days_until_expiry: 0,
      usage: { today: {}, total: {}, rpm: 0, tpm: 0 }, daily_usage: [],
    }))
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    await waitFor(() => expect(view.container.textContent).toContain('Quota Exhausted'))
    expect(view.container.textContent).toContain('keyUsage.todayExpires')

    fetchMock.mockResolvedValueOnce(ok({
      mode: 'quota_limited', isValid: true, status: 'expired', quota: { limit: 10, used: 5, remaining: 1 },
      expires_at: '2020-01-01T00:00:00Z', days_until_expiry: -2, usage: { today: {}, total: {}, rpm: 0, tpm: 0 }, daily_usage: [],
    }))
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    await waitFor(() => expect(view.container.textContent).toContain('Expired'))

    fetchMock.mockResolvedValueOnce(ok({
      mode: 'quota_limited', isValid: true, status: 'mystery', quota: { limit: 10, used: 5, remaining: 5 }, usage: { today: {}, total: {}, rpm: 0, tpm: 0 },
    }))
    fireEvent.keyDown(keyInput, { key: 'Enter' })
    await waitFor(() => expect(view.container.textContent).toContain('mystery'))
  })

  it('covers helpers for formatting, shares, ring offsets, grid classes, ranges and theme initialization', async () => {
    localStorage.setItem('theme', 'dark')
    const view = mount()
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
    await waitFor(() => expect(view.container.querySelector('button.theme-toggle')?.getAttribute('aria-label')).toBe('home.switchToLight'))

    expect(usd(null)).toBe('-'); expect(usd(-0.1)).toBe('-'); expect(usd(2.5)).toBe('$2.50')
    expect(fmtNum(null)).toBe('-'); expect(fmtNum(1234)).toBe('1,234')
    expect(formatDate('')).toBe('-'); expect(formatDate('2026-05-19')).toContain('2026')
    expect(formatDate('2026-05-19', 'zh')).toContain('2026')
    expect(getUsageColor(95)).toBe('text-rose-500'); expect(getUsageColor(71)).toBe('text-amber-500'); expect(getUsageColor(50)).toBe('text-emerald-500')
    expect(modelTokenShare(null, 100)).toBeNull(); expect(modelTokenShare(50, 100)).toBe('50.0%')
    expect(dailyTokenShare({ input_tokens: 10, output_tokens: 10, cache_read_tokens: 10, cache_write_tokens: 10 }, 10)).toBe('25.0%')
    const totalData = { usage: { total: { total_tokens: 100 } } }
    expect(totalTokenShare(totalData, 25)).toBe('25.0%'); expect(totalTokenShare(totalData, null)).toBeNull()

    expect(getRingOffset({ pct: 50 }, false)).toBeCloseTo(2 * Math.PI * 68)
    expect(getRingOffset({ pct: 50, isBalance: true }, true)).toBe(0)
    expect(getRingOffset({ pct: 50 }, true)).toBeCloseTo(Math.PI * 68)
    expect(getRingOffset({ pct: 120 }, true)).toBe(0)

    const t = translate
    expect(buildRingItems(null, t)).toEqual([])
    expect(buildDetailRows(null, t, 'en', true)).toEqual([])
    expect(buildUsageStatCells(null, t)).toEqual([])
    expect(buildRingGridClass(buildRingItems({ mode: 'wallet', balance: 10 }, t))).toContain('grid-cols-1 max-w-md')
    expect(buildRingGridClass(buildRingItems({ mode: 'quota_limited', rate_limits: [{ window: '5h', used: 1, limit: 2 }, { window: '7d', used: 1, limit: 2 }] }, t))).toContain('md:grid-cols-2')
    expect(buildRingGridClass(buildRingItems({ mode: 'quota_limited', quota: { limit: 10, used: 1, remaining: 9 }, rate_limits: [{ window: '5h', used: 1, limit: 2 }, { window: '7d', used: 1, limit: 2 }] }, t))).toContain('lg:grid-cols-3')

    const now = new Date()
    expect(formatResetTime(null, now, t)).toBe('')
    expect(formatResetTime(new Date(now.getTime() - 1000).toISOString(), now, t)).toBe('keyUsage.resetNow')
    expect(formatResetTime(new Date(now.getTime() + 5 * 60000 + 30000).toISOString(), now, t)).toContain('m')
    expect(formatResetTime(new Date(now.getTime() + 2 * 3600000 + 10 * 60000).toISOString(), now, t)).toContain('h')
    expect(formatResetTime(new Date(now.getTime() + 3 * 86400000 + 2 * 3600000).toISOString(), now, t)).toContain('d')

    expect(buildDateParams('7d', '', '', 30, now, 'UTC')).toContain('days=30')
    expect(buildDateParams('30d', '', '', 30, now, 'UTC')).toContain('start_date=')
    expect(buildDateParams('custom', '', '', 90, now, 'UTC')).not.toContain('start_date')
    expect(buildDateParams('custom', '2026-01-01', '2026-01-02', 90, now, 'UTC')).toContain('start_date=2026-01-01&end_date=2026-01-02&days=90')

    const keyInput = view.container.querySelector('input#usage-key') as HTMLInputElement
    fireEvent.change(keyInput, { target: { value: 'sk-test' } })
    fireEvent.click(Array.from(view.container.querySelectorAll('button')).find(item => item.textContent === 'keyUsage.dateRangeCustom')!)
    expect(view.container.querySelectorAll('input[type="date"]')).toHaveLength(2)
  })

  it('initializes dark mode from prefers-color-scheme and sanitizes missing branding fallbacks', async () => {
    appState.cachedPublicSettings = null; appState.siteName = 'Fallback Site'; appState.siteLogo = ''
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockReturnValue({ matches: true }) })
    const view = mount()
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
    expect(view.container.textContent).toContain('Fallback Site')
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('/logo.svg')
    expect(view.container.querySelector('a[href="https://github.com/luckykuang/sub2api-plus"]')).not.toBeNull()
    view.unmount()
  })
})
