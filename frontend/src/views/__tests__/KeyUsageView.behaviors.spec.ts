import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

const appState = vi.hoisted(() => ({
  cachedPublicSettings: null as Record<string, unknown> | null,
  siteName: '',
  siteLogo: '',
  docUrl: '',
  publicSettingsLoaded: true,
  subscription: true,
}))
const appMocks = vi.hoisted(() => ({
  showInfo: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn(),
  fetchPublicSettings: vi.fn(),
}))
const localeState = vi.hoisted(() => ({ value: 'en' }))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
    locale: localeState,
  }),
}))
vi.mock('@/stores', () => ({
  useAppStore: () => ({
    get cachedPublicSettings() { return appState.cachedPublicSettings },
    get siteName() { return appState.siteName },
    get siteLogo() { return appState.siteLogo },
    get docUrl() { return appState.docUrl },
    get publicSettingsLoaded() { return appState.publicSettingsLoaded },
    fetchPublicSettings: appMocks.fetchPublicSettings,
    showInfo: appMocks.showInfo,
    showSuccess: appMocks.showSuccess,
    showError: appMocks.showError,
  }),
}))
vi.mock('@/utils/featureFlags', () => ({
  FeatureFlags: { subscription: 'subscription' },
  resolveFeatureFlag: () => appState.subscription,
}))
vi.mock('@/api/client', () => ({
  buildGatewayUrl: (path: string) => `https://gateway.example${path}`,
}))
enableAutoUnmount(afterEach)

import KeyUsageView from '../KeyUsageView.vue'

const stubs = {
  RouterLink: { template: '<a><slot /></a>' },
  LocaleSwitcher: true,
  Icon: true,
  DateTimePicker: {
    props: ['modelValue', 'type'],
    emits: ['update:modelValue'],
    template: '<input class="datetime-stub" :type="type || \'text\'" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const quotaResponse = (overrides: Record<string, unknown> = {}) => ({
  mode: 'quota_limited',
  isValid: true,
  status: 'active',
  quota: { limit: 100, used: 95, remaining: 5, unit: 'USD' },
  expires_at: '2099-01-01T00:00:00Z',
  days_until_expiry: 5,
  rate_limits: [
    { window: '5h', used: 1, limit: 2, reset_at: new Date(Date.now() + 2 * 3600000 + 5 * 60000).toISOString() },
    { window: '1d', used: 20, limit: 100, reset_at: new Date(Date.now() - 1000).toISOString() },
    { window: '7d', used: 3, limit: 4, reset_at: new Date(Date.now() + 3 * 86400000 + 4 * 3600000).toISOString() },
    { window: 'custom', used: 1, limit: 0, reset_at: null },
  ],
  usage: {
    today: {
      requests: 10, input_tokens: 100, output_tokens: 50, cache_creation_tokens: 25, cache_read_tokens: 25,
      total_tokens: 200, actual_cost: 0.5,
    },
    total: {
      requests: 20, input_tokens: 200, output_tokens: 100, cache_creation_tokens: 50, cache_read_tokens: 50,
      total_tokens: 400, actual_cost: 1.25,
    },
    rpm: 12,
    tpm: 345,
    average_duration_ms: 1234.5,
  },
  daily_usage: [
    {
      date: '2026-12-17', requests: 5, input_tokens: 50, output_tokens: 25,
      cache_read_tokens: 15, cache_write_tokens: 10, cost: 0.4, actual_cost: undefined,
    },
    {
      date: '2026-12-18', requests: 5, input_tokens: 50, output_tokens: 25,
      cache_read_tokens: 15, cache_write_tokens: 10, cost: 0.6, actual_cost: 0.55,
    },
  ],
  model_stats: [
    {
      model: 'gpt-5', requests: 8, input_tokens: 80, output_tokens: 40,
      cache_creation_tokens: 20, cache_read_tokens: 20, total_tokens: 160, actual_cost: 0.9,
    },
    {
      model: '', requests: 2, input_tokens: 20, output_tokens: 10,
      cache_creation_tokens: 5, cache_read_tokens: 5, total_tokens: 40, cost: 0.35,
    },
  ],
  ...overrides,
})

async function mountView() {
  return mount(KeyUsageView, { global: { stubs } })
}

type View = Record<string, any>

describe('KeyUsageView behavior coverage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    document.documentElement.classList.remove('dark')
    appState.cachedPublicSettings = {
      site_name: 'Cached Site', site_logo: '/cached.png', doc_url: 'https://docs.example', subscription_enabled: true,
    }
    appState.siteName = 'Store Site'
    appState.siteLogo = '/store.png'
    appState.docUrl = 'https://store.example'
    appState.publicSettingsLoaded = true
    appState.subscription = true
    localeState.value = 'en'
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 0))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('renders branding, toggles theme and key visibility, supports custom and preset ranges, daily and model tables', async () => {
    appState.publicSettingsLoaded = false
    const pending = deferred<Response>()
    const fetchMock = vi.fn().mockReturnValueOnce(pending.promise)
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = await mountView()
    await flushPromises()
    expect(appMocks.fetchPublicSettings).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('Cached Site')
    expect(wrapper.find('a[title="home.viewDocs"]').exists()).toBe(true)
    expect(wrapper.find('img').attributes('src')).toBe('/cached.png')

    await wrapper.get('button.theme-toggle').trigger('click')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('theme')).toBe('dark')
    expect(wrapper.find('button.theme-toggle').attributes('aria-label')).toBe('home.switchToLight')
    await wrapper.get('button.theme-toggle').trigger('click')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem('theme')).toBe('light')
    expect(wrapper.find('button.theme-toggle').attributes('aria-label')).toBe('home.switchToDark')

    const keyInput = wrapper.get('input')
    expect(keyInput.attributes('type')).toBe('password')
    const visibility = wrapper.findAll('button').find((button) => button.attributes('class')?.includes('absolute right-3'))!
    await visibility.trigger('click')
    expect(keyInput.attributes('type')).toBe('text')
    await visibility.trigger('click')
    expect(keyInput.attributes('type')).toBe('password')

    await keyInput.setValue(' sk-live ')
    await keyInput.trigger('keydown.enter')
    await flushPromises()
    expect(wrapper.text()).toContain('keyUsage.querying')
    expect(wrapper.find('.skeleton').exists()).toBe(true)
    await keyInput.trigger('keydown.enter')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending.resolve({ ok: true, json: async () => quotaResponse() } as Response)
    await flushPromises()
    await nextTick()

    const requestUrl = String(fetchMock.mock.calls[0][0])
    expect(requestUrl).toContain('https://gateway.example/v1/usage?')
    expect(requestUrl).toContain('days=30')
    expect(requestUrl).toContain('timezone=')
    expect(fetchMock).toHaveBeenCalledWith(requestUrl, { headers: { Authorization: 'Bearer sk-live' } })
    expect(appMocks.showSuccess).toHaveBeenCalledWith('keyUsage.querySuccess')
    expect(wrapper.text()).toContain('keyUsage.dateRangeToday')

    const text = wrapper.text()
    expect(text).toContain('keyUsage.quotaMode')
    expect(text).toContain('Active')
    expect(text).toContain('keyUsage.totalQuota')
    expect(text).toContain('keyUsage.limit5h')
    expect(text).toContain('keyUsage.limitDaily')
    expect(text).toContain('keyUsage.limit7d')
    expect(text).toContain('custom')
    expect(text).toContain('keyUsage.usedQuota (5H)')
    expect(text).toContain('keyUsage.usedQuota (D)')
    expect(text).toContain('keyUsage.usedQuota (7D)')
    expect(text).toContain('keyUsage.usedQuota (custom)')
    expect(text).toContain('keyUsage.resetNow')
    expect(text).toContain('keyUsage.expiresAt')
    expect(text).toContain('keyUsage.daysLeft:{"days":5}')
    expect(text).toContain('keyUsage.todayRequests')
    expect(text).toContain('keyUsage.avgDuration')
    expect(text).toContain('1235 ms')
    expect(text).toContain('12 / 345')
    expect(text).toContain('keyUsage.dailyDetail')
    expect(text).toContain('2026-12-17')
    expect(text).toContain('$0.40')
    expect(text).toContain('$0.55')
    expect(text).toContain('keyUsage.modelStats')
    expect(text).toContain('gpt-5')
    expect(text).toContain('$0.90')
    expect(text).toContain('$0.35')
    expect(wrapper.findAll('tbody tr')).toHaveLength(4)
    expect(wrapper.findAll('tbody td span').length).toBeGreaterThan(5)

    const buttons = () => wrapper.findAll('button')
    const preset = buttons().find((item) => item.text() === 'keyUsage.dateRange7d')!
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => quotaResponse({ daily_usage: [] }) } as Response)
    await preset.trigger('click')
    await flushPromises()
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/start_date=\d{4}-\d{2}-\d{2}&end_date=\d{4}-\d{2}-\d{2}&days=30/)
    expect(wrapper.text()).toContain('keyUsage.noDailyUsage')

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => quotaResponse({ daily_usage: 'not-array', model_stats: [] }) } as Response)
    await buttons().find((item) => item.text() === 'keyUsage.dateRange30d')!.trigger('click')
    await flushPromises()
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => quotaResponse({ daily_usage: [], model_stats: [] }) } as Response)
    await buttons().find((item) => item.text() === 'keyUsage.dateRangeToday')!.trigger('click')
    await flushPromises()
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('start_date=')
    expect(wrapper.find('table').exists()).toBe(false)

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => quotaResponse() } as Response)
    await buttons().find((item) => item.text() === 'keyUsage.dateRangeCustom')!.trigger('click')
    expect(wrapper.findAll('.datetime-stub')).toHaveLength(2)
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => quotaResponse() } as Response)
    await wrapper.findAll('.datetime-stub')[0].setValue('2026-12-01')
    await wrapper.findAll('.datetime-stub')[1].setValue('2026-12-18')
    await buttons().find((item) => item.text() === 'keyUsage.apply')!.trigger('click')
    await flushPromises()
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('start_date=2026-12-01&end_date=2026-12-18')

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => quotaResponse() } as Response)
    const daily7 = buttons().find((item) => item.text() === 'keyUsage.dateRange7d' && item.classes().includes('min-w-12'))!
    await daily7.trigger('click')
    await flushPromises()
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('days=7')
    const calls = fetchMock.mock.calls.length
    await buttons().find((item) => item.text() === 'keyUsage.dateRange7d' && item.classes().includes('min-w-12'))!.trigger('click')
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => quotaResponse() } as Response)
    await buttons().find((item) => item.text() === 'keyUsage.dateRange90d')!.trigger('click')
    await flushPromises()
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('days=90')
  })

  it('handles empty keys, error response shapes and network failures without showing results', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = await mountView()
    const keyInput = wrapper.get('input')
    await keyInput.trigger('keydown.enter')
    expect(appMocks.showInfo).toHaveBeenCalledWith('keyUsage.enterApiKey')
    expect(fetchMock).not.toHaveBeenCalled()

    await keyInput.setValue('sk-test')
    for (const [response, expected] of [
      [{ ok: false, status: 401, json: async () => ({ error: { message: 'bad jwt' } }) }, 'bad jwt'],
      [{ ok: false, status: 403, json: async () => ({ message: 'forbidden key' }) }, 'forbidden key'],
      [{ ok: false, status: 500, json: async () => { throw new Error('bad json') } }, 'keyUsage.queryFailed (500)'],
    ] as const) {
      fetchMock.mockResolvedValueOnce(response as unknown as Response)
      await keyInput.trigger('keydown.enter')
      await flushPromises()
      expect(appMocks.showError).toHaveBeenLastCalledWith(expected)
      expect(wrapper.text()).not.toContain('keyUsage.detailInfo')
    }

    fetchMock.mockRejectedValueOnce(new Error('network down'))
    await keyInput.trigger('keydown.enter')
    await flushPromises()
    expect(appMocks.showError).toHaveBeenLastCalledWith('network down')

    fetchMock.mockRejectedValueOnce('not-an-error')
    await keyInput.trigger('keydown.enter')
    await flushPromises()
    expect(appMocks.showError).toHaveBeenLastCalledWith('keyUsage.queryFailedRetry')

    const vm = wrapper.vm as View
    expect(vm.isQuerying).toBe(false)
    expect(vm.showResults).toBe(false)
  })

  it('renders wallet and subscription variants, plan statuses, expiry variants and disabled docs and subscription labels', async () => {
    appState.subscription = false
    appState.cachedPublicSettings = null
    appState.siteName = ''
    appState.siteLogo = ''
    appState.docUrl = ''
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        mode: 'wallet',
        isValid: true,
        status: 'active',
        balance: -1,
        planName: 'Pro Plan',
        expires_at: '2026-01-01T00:00:00Z',
        days_until_expiry: 0,
        remaining: 0,
        subscription: { five_hour_usage_usd: 9, five_hour_limit_usd: 10, daily_usage_usd: 0, daily_limit_usd: 0, weekly_usage_usd: 1, weekly_limit_usd: 2, monthly_usage_usd: 1, monthly_limit_usd: 4, expires_at: '2026-02-01T00:00:00Z' },
        usage: {
          today: { requests: null, input_tokens: null, output_tokens: null, cache_creation_tokens: null, cache_read_tokens: null, total_tokens: 0, actual_cost: null },
          total: { requests: null, input_tokens: null, output_tokens: null, cache_creation_tokens: null, cache_read_tokens: null, total_tokens: 0, actual_cost: null },
          rpm: 0, tpm: 0, average_duration_ms: 0,
        },
        daily_usage: [],
      }),
    })
    const wrapper = await mountView()
    expect(wrapper.text()).toContain('Sub2API Plus')
    expect(wrapper.find('a[href="https://docs.example"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('home.viewDocs')

    await wrapper.get('input').setValue('sk-wallet')
    await wrapper.get('input').trigger('keydown.enter')
    await flushPromises()
    await nextTick()
    const text = wrapper.text()
    expect(text).toContain('keyUsage.billingType')
    expect(text).not.toContain('keyUsage.subscriptionType')
    expect(text).toContain('Pro Plan')
    expect(text).toContain('keyUsage.usedQuota (5h)')
    expect(text).toContain('keyUsage.usedQuota (W)')
    expect(text).toContain('keyUsage.usedQuota (M)')
    expect(text).not.toContain('keyUsage.usedQuota (D)')
    expect(text).toContain('keyUsage.subscriptionExpires')
    expect(text).toContain('-')

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        mode: 'quota_limited', isValid: false, status: 'quota_exhausted',
        quota: { limit: 0, used: 0, remaining: 0 },
        expires_at: '2026-12-18T00:00:00Z', days_until_expiry: 0,
        usage: { today: {}, total: {}, rpm: 0, tpm: 0 },
        daily_usage: [],
      }),
    })
    await wrapper.get('input').trigger('keydown.enter')
    await flushPromises()
    expect(wrapper.text()).toContain('Quota Exhausted')
    expect(wrapper.text()).toContain('keyUsage.todayExpires')

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        mode: 'quota_limited', isValid: true, status: 'expired',
        quota: { limit: 10, used: 5, remaining: 1 },
        expires_at: '2020-01-01T00:00:00Z', days_until_expiry: -2,
        usage: { today: {}, total: {}, rpm: 0, tpm: 0 },
        daily_usage: [],
      }),
    })
    await wrapper.get('input').trigger('keydown.enter')
    await flushPromises()
    expect(wrapper.text()).toContain('Expired')

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        mode: 'quota_limited', isValid: true, status: 'mystery',
        quota: { limit: 10, used: 5, remaining: 5 },
        usage: { today: {}, total: {}, rpm: 0, tpm: 0 },
      }),
    })
    await wrapper.get('input').trigger('keydown.enter')
    await flushPromises()
    expect(wrapper.text()).toContain('mystery')
  })

  it('covers helpers for formatting, shares, ring offsets, grid classes, ranges and theme initialization', async () => {
    localStorage.setItem('theme', 'dark')
    const wrapper = await mountView()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(wrapper.vm).toHaveProperty('isDark', true)
    const vm = wrapper.vm as View

    expect(vm.usd(null)).toBe('-')
    expect(vm.usd(-0.1)).toBe('-')
    expect(vm.usd(2.5)).toBe('$2.50')
    expect(vm.fmtNum(null)).toBe('-')
    expect(vm.fmtNum(1234)).toBe('1,234')
    expect(vm.formatDate('')).toBe('-')
    expect(vm.formatDate('2026-05-19')).toContain('2026')
    localeState.value = 'zh'
    expect(vm.formatDate('2026-05-19')).toContain('2026')
    localeState.value = 'en'

    expect(vm.getUsageColor(95)).toBe('text-rose-500')
    expect(vm.getUsageColor(71)).toBe('text-amber-500')
    expect(vm.getUsageColor(50)).toBe('text-emerald-500')

    expect(vm.modelTokenShare(null, 100)).toBeNull()
    expect(vm.modelTokenShare(50, 100)).toBe('50.0%')
    expect(vm.dailyTokenShare({ input_tokens: 10, output_tokens: 10, cache_read_tokens: 10, cache_write_tokens: 10 }, 10)).toBe('25.0%')
    vm.resultData = { usage: { total: { total_tokens: 100 } } }
    expect(vm.totalTokenShare(25)).toBe('25.0%')
    expect(vm.totalTokenShare(null)).toBeNull()

    expect(vm.getRingOffset({ pct: 50 })).toBeCloseTo(2 * Math.PI * 68)
    vm.ringAnimated = true
    expect(vm.getRingOffset({ pct: 50, isBalance: true })).toBe(0)
    expect(vm.getRingOffset({ pct: 50 })).toBeCloseTo(Math.PI * 68)
    expect(vm.getRingOffset({ pct: 120 })).toBe(0)

    vm.resultData = null
    expect(vm.ringItems).toEqual([])
    expect(vm.detailRows).toEqual([])
    expect(vm.usageStatCells).toEqual([])
    vm.resultData = { mode: 'wallet', balance: 10 }
    expect(vm.ringGridClass).toContain('grid-cols-1 max-w-md')
    vm.resultData = {
      mode: 'quota_limited',
      rate_limits: [{ window: '5h', used: 1, limit: 2 }, { window: '7d', used: 1, limit: 2 }],
    }
    expect(vm.ringGridClass).toContain('md:grid-cols-2')
    vm.resultData = { mode: 'quota_limited', quota: { limit: 10, used: 1 }, rate_limits: [{ window: '5h', used: 1, limit: 2 }, { window: '7d', used: 1, limit: 2 }] }
    expect(vm.ringGridClass).toContain('lg:grid-cols-3')

    expect(vm.formatResetTime(null)).toBe('')
    expect(vm.formatResetTime(new Date(Date.now() - 1000).toISOString())).toBe('keyUsage.resetNow')
    expect(vm.formatResetTime(new Date(Date.now() + 5 * 60000 + 30 * 1000).toISOString())).toContain('m')
    expect(vm.formatResetTime(new Date(Date.now() + 2 * 3600000 + 10 * 60000).toISOString())).toContain('h')
    expect(vm.formatResetTime(new Date(Date.now() + 3 * 86400000 + 2 * 3600000).toISOString())).toContain('d')

    vm.currentRange = '7d'
    expect(vm.getDateParams()).toContain('days=30')
    vm.currentRange = '30d'
    expect(vm.getDateParams()).toContain('start_date=')
    vm.currentRange = 'custom'
    vm.dailyUsageDays = 90
    expect(vm.getDateParams()).not.toContain('start_date')
    vm.customStartDate = '2026-01-01'
    vm.customEndDate = '2026-01-02'
    expect(vm.getDateParams()).toContain('start_date=2026-01-01&end_date=2026-01-02&days=90')

    vm.setDailyUsageDays(90)
    await vm.setDateRange('custom')
    expect(vm.currentRange).toBe('custom')
  })

  it('initializes dark mode from prefers-color-scheme and sanitizes missing branding fallbacks', async () => {
    appState.cachedPublicSettings = null
    appState.siteName = 'Fallback Site'
    appState.siteLogo = ''
    appState.docUrl = ''
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    })
    const wrapper = await mountView()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(wrapper.text()).toContain('Fallback Site')
    expect(wrapper.find('img').attributes('src')).toBe('/logo.svg')
    expect(wrapper.find('a[href="https://github.com/luckykuang/sub2api-plus"]').exists()).toBe(true)
    await wrapper.setProps({})
    wrapper.unmount()
  })
})
