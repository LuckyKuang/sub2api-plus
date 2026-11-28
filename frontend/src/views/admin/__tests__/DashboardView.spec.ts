import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

import type { DashboardStats } from '@/types'
import DashboardView from '../DashboardView.vue'

const { getSnapshotV2, getUserUsageTrend, getUserSpendingRanking, getUsageStats } = vi.hoisted(() => ({
  getSnapshotV2: vi.fn(),
  getUserUsageTrend: vi.fn(),
  getUserSpendingRanking: vi.fn(),
  getUsageStats: vi.fn(),
}))

vi.mock('vue-chartjs', () => ({
  Line: { name: 'Line', props: ['data', 'options'], template: '<div class="line-chart" />' }
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    dashboard: {
      getSnapshotV2,
      getUserUsageTrend,
      getUserSpendingRanking
    },
    usage: {
      getStats: getUsageStats,
    }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError: vi.fn()
  })
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: vi.fn()
  })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key
    })
  }
})

const formatLocalDate = (date: Date): string => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const createDashboardStats = (): DashboardStats => ({
  total_users: 20,
  today_new_users: 2,
  active_users: 5,
  hourly_active_users: 0,
  stats_updated_at: '',
  stats_stale: false,
  total_api_keys: 10,
  active_api_keys: 8,
  total_accounts: 6,
  normal_accounts: 5,
  error_accounts: 1,
  ratelimit_accounts: 0,
  overload_accounts: 0,
  total_requests: 100,
  total_input_tokens: 1000,
  total_output_tokens: 2000,
  total_cache_creation_tokens: 0,
  total_cache_read_tokens: 0,
  total_tokens: 3000,
  total_cost: 5,
  total_actual_cost: 4,
  today_requests: 12,
  today_input_tokens: 100,
  today_output_tokens: 200,
  today_cache_creation_tokens: 0,
  today_cache_read_tokens: 0,
  today_tokens: 300,
  today_cost: 1,
  today_actual_cost: 0.8,
  average_duration_ms: 420,
  uptime: 0,
  rpm: 15,
  tpm: 1200
})

const createUsageStats = () => ({
  total_requests: 42,
  total_input_tokens: 100,
  total_output_tokens: 900,
  total_cache_creation_tokens: 50,
  total_cache_read_tokens: 50,
  total_tokens: 1100,
  total_cost: 1.5,
  total_actual_cost: 1.2,
  total_account_cost: 0.9,
  average_duration_ms: 350,
  endpoints: [],
  upstream_endpoints: [],
  endpoint_paths: [],
})

const defaultStubs = {
  AppLayout: { template: '<div><slot /></div>' },
  LoadingSpinner: true,
  Icon: true,
  DateRangePicker: true,
  Select: true,
  RefreshControl: true,
  ModelDistributionChart: { template: '<div data-testid="model-chart" />' },
  GroupEndpointDistributionCard: { template: '<div data-testid="group-endpoint-chart" />' },
  TokenUsageTrend: { props: { fullWidth: Boolean, trendData: Array, loading: Boolean }, template: '<div data-testid="token-trend-chart" :data-full-width="String(Boolean(fullWidth))" />' },
}

enableAutoUnmount(afterEach)

describe('admin DashboardView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())

    getSnapshotV2.mockReset()
    getUserUsageTrend.mockReset()
    getUserSpendingRanking.mockReset()
    getUsageStats.mockReset()

    getSnapshotV2.mockResolvedValue({
      stats: createDashboardStats(),
      trend: [],
      models: [],
      groups: []
    })
    getUsageStats.mockResolvedValue(createUsageStats())
    getUserUsageTrend.mockResolvedValue({
      trend: [],
      start_date: '',
      end_date: '',
      granularity: 'hour'
    })
    getUserSpendingRanking.mockResolvedValue({
      ranking: [],
      total_actual_cost: 0,
      total_requests: 0,
      total_tokens: 0,
      start_date: '',
      end_date: ''
    })
  })

  it('renders a single unified overview card with 4 primary KPIs, 4 resource cards, paired distribution cards, and full-width token trend', async () => {
    const wrapper = mount(DashboardView, {
      attachTo: document.body,
      global: { stubs: defaultStubs },
    })
    await flushPromises()

    const overview = wrapper.get('[data-testid="admin-dashboard-overview"]')
    expect(overview.findAll('.dashboard-kpi-primary > .surface-subcard')).toHaveLength(4)
    expect(overview.findAll('.dashboard-kpi-resources > .surface-subcard')).toHaveLength(4)
    expect(wrapper.find('[data-testid="usage-overview-panel"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="model-chart"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="group-endpoint-chart"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="token-trend-chart"]').attributes('data-full-width')).toBe('true')
    expect(wrapper.text()).not.toContain('admin.dashboard.quickActions')

    const chart = wrapper.get('[data-testid="model-chart"]').element
    const toolbar = wrapper.get('.dashboard-toolbar').element
    expect(wrapper.get('.dashboard-user-trend').isVisible()).toBe(false)
    await wrapper.get('[role="tablist"] button:nth-child(2)').trigger('click')
    expect(wrapper.get('.dashboard-user-trend').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="model-chart"]').isVisible()).toBe(false)
    await wrapper.get('[role="tablist"] button:first-child').trigger('click')
    expect(wrapper.get('[data-testid="model-chart"]').element).toBe(chart)
    expect(wrapper.get('.dashboard-toolbar').element).toBe(toolbar)
    expect(getSnapshotV2).toHaveBeenCalledTimes(1)
    expect(getSnapshotV2).toHaveBeenCalledWith(expect.objectContaining({ include_group_stats: true }))
    expect(getUsageStats).toHaveBeenCalledTimes(1)
    expect(getUserUsageTrend).toHaveBeenCalledTimes(1)
  })

  it('switches user trend metrics and ignores a stale tokens response', async () => {
    let resolveTokens!: (value: any) => void
    getUserUsageTrend.mockImplementationOnce(() => new Promise(resolve => { resolveTokens = resolve }))
    getUserUsageTrend.mockResolvedValueOnce({ trend: [{ date: '2026-01-01', user_id: 2, username: 'spender', email: '', requests: 1, tokens: 10, cost: 5, actual_cost: 5 }] })
    const wrapper = mount(DashboardView, {
      global: { stubs: defaultStubs }
    })
    await flushPromises()
    expect(getUserUsageTrend).toHaveBeenCalledWith(expect.objectContaining({ metric: 'tokens', limit: 12 }))
    await wrapper.findAll('button').find(button => button.text() === 'admin.dashboard.actualSpending')!.trigger('click')
    expect(getUserUsageTrend).toHaveBeenCalledWith(expect.objectContaining({ metric: 'actual_cost', limit: 12 }))
    await flushPromises()
    const chart = wrapper.findComponent({ name: 'Line' })
    expect(chart.props('data').datasets[0].data).toEqual([5])
    expect(chart.props('options').scales.y.ticks.callback(5)).toBe('$5.00')
    resolveTokens({ trend: [{ date: '2026-01-01', user_id: 1, username: 'tokens', email: '', requests: 1, tokens: 100, cost: 1, actual_cost: 1 }] })
    await flushPromises()
    expect(chart.props('data').datasets[0].data).toEqual([5])
  })

  it('uses last 24 hours as default dashboard range', async () => {
    mount(DashboardView, {
      global: { stubs: { ...defaultStubs, Line: true } }
    })

    await flushPromises()

    const now = new Date()
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000)

    expect(getSnapshotV2).toHaveBeenCalledTimes(1)
    expect(getSnapshotV2).toHaveBeenCalledWith(expect.objectContaining({
      start_date: formatLocalDate(yesterday),
      end_date: formatLocalDate(now),
      granularity: 'hour',
      include_group_stats: true
    }))
    expect(getUsageStats).toHaveBeenCalledWith(expect.objectContaining({
      start_date: formatLocalDate(yesterday),
      end_date: formatLocalDate(now),
    }))
  })

  it('shows range token shares without prompt cache hit rate', async () => {
    const wrapper = mount(DashboardView, {
      global: { stubs: { ...defaultStubs, Line: true } }
    })

    await flushPromises()

    const text = wrapper.text()
    expect(text).not.toContain('Cache Hit Rate')
    expect(text).toContain('dashboard.input 9.1%')
    expect(text).toContain('dashboard.output 81.8%')
    expect(text).toContain('dashboard.cache 9.1%')
  })

  it('shows inline error with retry when usage range stats fail without blocking base stats', async () => {
    getUsageStats.mockRejectedValueOnce(new Error('range stats failed'))
    const wrapper = mount(DashboardView, {
      global: { stubs: { ...defaultStubs, Line: true } }
    })

    await flushPromises()

    const alert = wrapper.get('[data-testid="dashboard-usage-stats-error"]')
    expect(alert.text()).toContain('range stats failed')
    expect(wrapper.findAll('.dashboard-kpi-resources > .surface-subcard')).toHaveLength(4)

    getUsageStats.mockResolvedValueOnce(createUsageStats())
    await alert.get('button').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="dashboard-usage-stats-error"]').exists()).toBe(false)
    expect(getUsageStats).toHaveBeenCalledTimes(2)
  })
})
