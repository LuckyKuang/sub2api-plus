import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import LegacyAccountStatsModal from '../AccountStatsModal.vue'
import AdminAccountStatsModal from '../../admin/account/AccountStatsModal.vue'

const { getStats, darkMode } = vi.hoisted(() => ({
  getStats: vi.fn(),
  darkMode: { value: false },
}))

vi.mock('@/api/admin', () => ({
  adminAPI: { accounts: { getStats } },
}))

vi.mock('@/composables/useDocumentDarkMode', () => ({
  useDocumentDarkMode: () => darkMode,
}))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('chart.js', () => ({
  Chart: { register: vi.fn() },
  CategoryScale: {},
  LinearScale: {},
  PointElement: {},
  LineElement: {},
  Title: {},
  Tooltip: {},
  Legend: {},
  Filler: {},
}))

vi.mock('vue-chartjs', async () => {
  const { defineComponent } = await import('vue')
  return {
    Line: defineComponent({
      name: 'ChartLine',
      props: { data: { type: Object, default: null }, options: { type: Object, default: null } },
      template: '<div data-testid="line-chart" />',
    }),
  }
})

const BaseDialogStub = defineComponent({
  name: 'BaseDialogStub',
  props: { show: Boolean, title: String },
  emits: ['close'],
  template: '<div v-if="show"><slot /><slot name="footer" /></div>',
})

const account = { id: 42, name: 'Primary account', status: 'active' } as never

const fullStats = () => ({
  history: [
    { label: '2026-01-01', actual_cost: 1, user_cost: 0.5, requests: 10 },
    { label: '2026-01-02', actual_cost: 2, user_cost: 1, requests: 20 },
  ],
  summary: {
    total_cost: 1500,
    total_user_cost: 2.5,
    total_standard_cost: 0.025,
    total_requests: 2_500_000,
    total_tokens: 2_000_000_000,
    avg_daily_cost: 0.005,
    avg_daily_user_cost: 0.02,
    avg_daily_requests: 1500,
    avg_daily_tokens: 2_500_000,
    avg_duration_ms: 1500,
    actual_days_used: 7,
    days: 30,
    today: { cost: 0.5, user_cost: 0.25, requests: 25, tokens: 1500 },
    highest_cost_day: { label: '2026-01-02', cost: 2, user_cost: 1, requests: 20 },
    highest_request_day: { label: '2026-01-02', cost: 2, user_cost: 1, requests: 20 },
  },
  models: [{ model: 'gpt-5', requests: 10 }],
  endpoints: [{ endpoint: '/v1/chat', requests: 10 }],
  upstream_endpoints: [{ endpoint: '/chat/completions', requests: 10 }],
})

const minimalStats = () => ({
  history: [],
  summary: {
    total_cost: 0,
    total_user_cost: 0,
    total_standard_cost: 0,
    total_requests: 0,
    total_tokens: 0,
    avg_daily_cost: 0,
    avg_daily_user_cost: 0,
    avg_daily_requests: 0,
    avg_daily_tokens: 0,
    avg_duration_ms: 250,
    actual_days_used: 0,
    days: 0,
  },
  models: [],
  endpoints: [],
  upstream_endpoints: [],
})

function mountModal(component: typeof LegacyAccountStatsModal, props: Record<string, unknown> = {}) {
  return mount(component, {
    props: { show: false, account: null, ...props },
    global: {
      stubs: {
        BaseDialog: BaseDialogStub,
        Icon: true,
        LoadingSpinner: { template: '<div data-testid="loading" />' },
        ModelDistributionChart: true,
        EndpointDistributionChart: true,
      },
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  darkMode.value = false
  getStats.mockResolvedValue(fullStats())
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe.each([
  ['account modal', LegacyAccountStatsModal],
  ['admin account modal', AdminAccountStatsModal],
])('%s usage statistics', (_name, component) => {
  it('loads 30-day stats when opened, formats summary values, and renders chart data and callbacks', async () => {
    const wrapper = mountModal(component, { account })
    expect(getStats).not.toHaveBeenCalled()

    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(getStats).toHaveBeenCalledWith(42, 30)
    expect(wrapper.text()).toContain('Primary account')
    expect(wrapper.text()).toContain('admin.accounts.last30DaysUsage')
    expect(wrapper.text()).toContain('$1.50K')
    expect(wrapper.text()).toContain('$2.50')
    expect(wrapper.text()).toContain('$0.025')
    expect(wrapper.text()).toContain('2.50M')
    expect(wrapper.text()).toContain('$0.0050')
    expect(wrapper.text()).toContain('1.50K')
    expect(wrapper.text()).toContain('2.00B')
    expect(wrapper.text()).toContain('$0.500')
    expect(wrapper.text()).toContain('1.50s')
    expect(wrapper.text()).toContain('25')
    expect(wrapper.text()).toContain('1.50K')

    const line = wrapper.findComponent({ name: 'ChartLine' })
    expect(line.exists()).toBe(true)
    const data = line.props('data') as { labels: string[]; datasets: Array<{ data: number[] }> }
    expect(data.labels).toEqual(['2026-01-01', '2026-01-02'])
    expect(data.datasets.map((dataset) => dataset.data)).toEqual([[1, 2], [0.5, 1], [10, 20]])

    const options = line.props('options') as any
    expect(options.plugins.tooltip.callbacks.label({ dataset: { label: 'usage.accountBilled (USD)' }, raw: 1.5 }))
      .toBe('usage.accountBilled (USD): $1.50')
    expect(options.plugins.tooltip.callbacks.label({ dataset: { label: 'admin.accounts.stats.requests' }, raw: 1500 }))
      .toBe('admin.accounts.stats.requests: 1.50K')
    expect(options.scales.y.ticks.callback(1500)).toBe('$1.50K')
    expect(options.scales.y1.ticks.callback(2500000)).toBe('2.50M')
    expect(options.scales.x.grid.color).toBe('#e5e5e5')
    expect(options.plugins.legend.labels.color).toBe('#525252')
  })

  it('uses dark theme chart colors when dark mode is active', async () => {
    darkMode.value = true
    const wrapper = mountModal(component, { account })
    await wrapper.setProps({ show: true })
    await flushPromises()
    const options = wrapper.findComponent({ name: 'ChartLine' }).props('options') as any
    expect(options.scales.x.grid.color).toBe('#404040')
    expect(options.plugins.legend.labels.color).toBe('#e5e5e5')
  })

  it('renders empty fallbacks and millisecond durations for missing summary fields', async () => {
    getStats.mockResolvedValueOnce(minimalStats())
    const wrapper = mountModal(component, { account })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.dashboard.noDataAvailable')
    expect(wrapper.text()).toContain('$0.0000')
    expect(wrapper.text()).toContain('250ms')
    expect(wrapper.findComponent({ name: 'ChartLine' }).exists()).toBe(false)
    expect(wrapper.text()).toContain('-')
  })

  it('shows loading while fetching and clears stats when closed', async () => {
    let resolveStats!: (value: unknown) => void
    getStats.mockReturnValueOnce(new Promise((resolve) => { resolveStats = resolve }))
    const wrapper = mountModal(component, { account })
    await wrapper.setProps({ show: true })
    expect(wrapper.get('[data-testid="loading"]').exists()).toBe(true)

    resolveStats(fullStats())
    await flushPromises()
    expect(wrapper.find('[data-testid="loading"]').exists()).toBe(false)

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true, account: null })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.accounts.stats.noData')
    expect(getStats).toHaveBeenCalledTimes(1)
  })

  it('clears stats and logs an error when loading fails, and skips loading without an account', async () => {
    getStats.mockRejectedValueOnce(new Error('stats unavailable'))
    const wrapper = mountModal(component, { account })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(console.error).toHaveBeenCalledWith('Failed to load account stats:', expect.any(Error))
    expect(wrapper.text()).toContain('admin.accounts.stats.noData')

    const noAccount = mountModal(component)
    await noAccount.setProps({ show: true })
    await flushPromises()
    expect(getStats).toHaveBeenCalledTimes(1)
    expect(noAccount.text()).toContain('admin.accounts.stats.noData')
    noAccount.unmount()
  })

  it('emits close from the footer action and renders non-active account headers', async () => {
    const wrapper = mountModal(component, { show: true, account: { id: 7, name: 'Paused account', status: 'disabled' } })
    await flushPromises()
    expect(wrapper.text()).toContain('Paused account')
    expect(wrapper.text()).toContain('disabled')

    const close = wrapper.findAll('button').find((button) => button.text() === 'common.close')
    expect(close).toBeDefined()
    await close!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
