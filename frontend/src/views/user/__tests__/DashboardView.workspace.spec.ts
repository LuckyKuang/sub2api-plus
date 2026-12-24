import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import DashboardView from '../DashboardView.vue'

const { getStats, getTrend, getModels, getRecent, getQuotas, getGroupBalances, refreshUser } = vi.hoisted(() => ({
  getStats: vi.fn(), getTrend: vi.fn(), getModels: vi.fn(), getRecent: vi.fn(), getQuotas: vi.fn(), getGroupBalances: vi.fn(), refreshUser: vi.fn(),
}))
vi.mock('@/api/usage', () => ({ usageAPI: {
  getDashboardStats: getStats, getDashboardTrend: getTrend, getDashboardModels: getModels, getByDateRange: getRecent,
} }))
vi.mock('@/api/user', () => ({ getMyPlatformQuotas: getQuotas }))
vi.mock('@/api/redeem', () => ({ redeemAPI: { getGroupBalances } }))
vi.mock('@/composables/useUserView', () => ({ useUserView: () => ({ user: { id: 7, balance: 5 }, isSimpleMode: false, refreshUser }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: { id: 7 } }) }))
vi.mock('vue-i18n', async original => ({ ...await original<typeof import('vue-i18n')>(), useI18n: () => ({ t: (key: string) => key }) }))

const stats = { today_requests: 12, timezone: 'Europe/Amsterdam' }
const quotas = [{ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2 }]
const summary = { props: ['section', 'stats', 'platformQuotas', 'groupBalances'], template: '<div :data-section="section">{{ stats.today_requests }}</div>' }
const charts = { props: ['showToolbar'], template: '<div data-testid="chart-content" />' }
enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  getStats.mockResolvedValue(stats)
  getTrend.mockResolvedValue({ trend: [] })
  getModels.mockResolvedValue({ models: [] })
  getRecent.mockResolvedValue({ items: [] })
  getQuotas.mockResolvedValue({ platform_quotas: quotas })
  getGroupBalances.mockResolvedValue([])
  refreshUser.mockResolvedValue({ id: 7, balance: 5 })
})
afterEach(() => { vi.useRealTimers() })

describe('user dashboard workspace', () => {
  // Approved UI audit: charts, platform quotas and recent usage are one page;
  // none of the three sections may be hidden behind a tab.
  it('shows charts, quotas and recent usage together with one summary and toolbar', async () => {
    const wrapper = mount(DashboardView, { attachTo: document.body, global: { stubs: {
      AppLayout: { template: '<div><slot /></div>' }, LoadingSpinner: true, DateRangePicker: true, Select: true, RefreshControl: true,
      UserDashboardStats: summary, UserDashboardCharts: charts, UserDashboardRecentUsage: { template: '<div />' },
    } } })
    await flushPromises()
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(0)
    expect(wrapper.findComponent(charts).props('showToolbar')).toBe(false)
    expect(wrapper.findAllComponents(summary)[1].props('platformQuotas')).toEqual(quotas)

    for (const panel of ['charts', 'quotas', 'recent']) {
      expect(wrapper.get(`[data-testid="dashboard-${panel}-panel"]`).isVisible()).toBe(true)
    }
    const overview = wrapper.get('[data-testid="user-dashboard-overview"]')
    expect(overview.classes()).toContain('card')
    expect(overview.element.contains(wrapper.get('.dashboard-toolbar').element)).toBe(true)
    expect(overview.element.contains(wrapper.get('[data-section="overview"]').element)).toBe(true)
    expect(wrapper.get('[data-section="overview"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-section="platforms"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="dashboard-quotas-panel"]').text()).not.toContain('workspace.platformsQuotas')
    expect(wrapper.get('[data-testid="chart-content"]').isVisible()).toBe(true)
    expect(wrapper.findAll('.dashboard-toolbar')).toHaveLength(1)
    const activity = wrapper.get('[data-testid="dashboard-activity"]')
    expect(activity.element.contains(overview.element)).toBe(true)
    for (const panel of ['charts', 'quotas', 'recent']) {
      expect(activity.element.contains(wrapper.get(`[data-testid="dashboard-${panel}-panel"]`).element)).toBe(true)
    }
    expect(wrapper.text()).not.toContain('dashboard.quickActions')
    expect(getStats).toHaveBeenCalledTimes(1)
    expect(getTrend).toHaveBeenCalledTimes(1)
    expect(getQuotas).toHaveBeenCalledTimes(1)
  })

  it('loads group balances and passes them to the overview stats', async () => {
    const balances = [{
      group_id: 5,
      group_name: 'GPT-5.2 旗舰池',
      available_balance: 35.5,
      grants: [{ available_balance: 35.5, expires_at: null }],
    }]
    getGroupBalances.mockResolvedValue(balances)
    const wrapper = mount(DashboardView, { attachTo: document.body, global: { stubs: {
      AppLayout: { template: '<div><slot /></div>' }, LoadingSpinner: true, DateRangePicker: true, Select: true, RefreshControl: true,
      UserDashboardStats: summary, UserDashboardCharts: charts, UserDashboardRecentUsage: { template: '<div />' },
    } } })
    await flushPromises()

    expect(getGroupBalances).toHaveBeenCalled()
    expect(wrapper.findAllComponents(summary)[0].props('groupBalances')).toEqual(balances)
  })
})
