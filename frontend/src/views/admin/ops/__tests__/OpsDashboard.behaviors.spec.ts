import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'

const routeBridge = vi.hoisted(() => ({ state: null as any }))
const routerReplace = vi.hoisted(() => vi.fn(async (location: unknown) => {
  const target = location as { query?: Record<string, unknown> }
  if (target.query) routeBridge.state.query = target.query as Record<string, any>
}))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const state = reactive({ query: {} as Record<string, any> })
  routeBridge.state = state
  return { useRoute: () => state, useRouter: () => ({ replace: routerReplace }) }
})
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
const interval = vi.hoisted(() => ({ cb: null as (() => void) | null, pause: vi.fn(), resume: vi.fn() }))
vi.mock('@vueuse/core', () => ({
  useDebounceFn: (fn: (...args: any[]) => any) => fn,
  useIntervalFn: (cb: () => void) => {
    interval.cb = cb
    return { pause: interval.pause, resume: interval.resume }
  },
}))
const stores = vi.hoisted(() => ({
  state: null as any,
  fetch: vi.fn(),
  showError: vi.fn(),
}))
vi.mock('@/stores', async () => {
  const { reactive } = await import('vue')
  const state = reactive({ opsMonitoringEnabled: true, opsRealtimeMonitoringEnabled: true, opsQueryModeDefault: 'auto' })
  stores.state = state
  return {
    useAdminSettingsStore: () => ({
      get opsMonitoringEnabled() { return state.opsMonitoringEnabled },
      get opsRealtimeMonitoringEnabled() { return state.opsRealtimeMonitoringEnabled },
      get opsQueryModeDefault() { return state.opsQueryModeDefault },
      fetch: stores.fetch,
      setOpsRealtimeMonitoringEnabledLocal: vi.fn(),
    }),
    useAppStore: () => ({ showError: stores.showError, showSuccess: vi.fn() }),
  }
})
enableAutoUnmount(afterEach)

const api = vi.hoisted(() => ({
  getAdvancedSettings: vi.fn(),
  getMetricThresholds: vi.fn(),
  getDashboardSnapshotV2: vi.fn(),
  getDashboardOverview: vi.fn(),
  getErrorTrend: vi.fn(),
  getThroughputTrend: vi.fn(),
  getLatencyHistogram: vi.fn(),
  getErrorDistribution: vi.fn(),
  getRealtimeTrafficSummary: vi.fn(),
  listAlertEvents: vi.fn(),
  listSystemLogs: vi.fn(),
  getSystemLogSinkHealth: vi.fn(),
  getRuntimeLogConfig: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ opsAPI: api }))
vi.mock('@/api', () => ({ adminAPI: { groups: { getAll: vi.fn().mockResolvedValue([]) } } }))

import OpsDashboard from '../OpsDashboard.vue'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const HeaderStub = defineComponent({
  name: 'OpsDashboardHeader',
  props: ['workspace', 'showOverview', 'overview', 'platform', 'groupId', 'timeRange', 'queryMode', 'loading', 'lastUpdated', 'thresholds', 'autoRefreshEnabled', 'autoRefreshCountdown', 'fullscreen', 'customStartTime', 'customEndTime'],
  emits: ['update:time-range', 'update:platform', 'update:group', 'update:query-mode', 'update:custom-time-range', 'refresh', 'open-request-details', 'open-error-details', 'open-settings', 'open-alert-rules', 'enter-fullscreen', 'exit-fullscreen'],
  template: '<div data-testid="header"><slot name="navigation" /><slot /><slot name="panels" /></div>',
})
const SettingsStub = defineComponent({
  name: 'OpsSettingsDialog',
  props: ['show'],
  emits: ['close', 'saved'],
  template: '<div class="settings-stub" />',
})
const AlertEventsStub = defineComponent({ name: 'OpsAlertEventsCard', props: ['workspace'], template: '<div data-testid="alert-events" />' })
const AppLayoutStub = defineComponent({ name: 'AppLayout', props: { workspace: Boolean }, template: '<main class="app-layout"><slot /></main>' })
const baseStubs = {
  AppLayout: AppLayoutStub,
  OpsDashboardHeader: HeaderStub,
  OpsDashboardSkeleton: { name: 'OpsDashboardSkeleton', template: '<div data-testid="skeleton" />' },
  OpsConcurrencyCard: true,
  OpsErrorDetailModal: true,
  OpsErrorDistributionChart: true,
  OpsErrorDetailsModal: true,
  OpsErrorTrendChart: true,
  OpsLatencyChart: true,
  OpsThroughputTrendChart: true,
  OpsSwitchRateTrendChart: true,
  OpsAlertEventsCard: AlertEventsStub,
  OpsOpenAITokenStatsCard: { name: 'OpsOpenAITokenStatsCard', template: '<div data-testid="token-stats" />' },
  OpsSystemLogTable: true,
  OpsRequestDetailsModal: true,
  OpsSettingsDialog: SettingsStub,
  OpsAlertRulesCard: true,
  BaseDialog: { props: ['show', 'title'], template: '<div v-if="show" class="base-dialog"><slot /></div>' },
  WorkspaceTabs: { props: ['modelValue', 'tabs'], template: '<div class="tabs-stub" />' },
}

function snapshotResponse() {
  return {
    overview: { qps: { current: 1, peak: 2, avg: 1 }, tps: { current: 1, peak: 2, avg: 1 } },
    throughput_trend: { points: [] },
    error_trend: { points: [] },
  }
}

async function mountDashboard() {
  const wrapper = mount(OpsDashboard, {
    global: {
      stubs: baseStubs,
      mocks: { $t: (key: string) => key },
    },
  })
  await flushPromises()
  return wrapper
}

type View = Record<string, any>

describe('OpsDashboard behavior coverage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    routeBridge.state.query = {}
    stores.state.opsMonitoringEnabled = true
    stores.state.opsRealtimeMonitoringEnabled = true
    stores.state.opsQueryModeDefault = 'auto'
    stores.fetch.mockResolvedValue(undefined)
    interval.cb = null
    api.getAdvancedSettings.mockResolvedValue({
      display_alert_events: true,
      display_openai_token_stats: true,
      auto_refresh_enabled: false,
      auto_refresh_interval_seconds: 30,
    })
    api.getMetricThresholds.mockResolvedValue({ sla_percent_min: 99 })
    api.getDashboardSnapshotV2.mockResolvedValue(snapshotResponse())
    api.getDashboardOverview.mockResolvedValue(snapshotResponse().overview)
    api.getThroughputTrend.mockResolvedValue({ points: [] })
    api.getErrorTrend.mockResolvedValue({ points: [] })
    api.getLatencyHistogram.mockResolvedValue(null)
    api.getErrorDistribution.mockResolvedValue(null)
    api.getRealtimeTrafficSummary.mockResolvedValue({ enabled: true, summary: null })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('applies deep-linked route query state, fullscreen mode and query defaults', async () => {
    routeBridge.state.query = {
      tr: '24h', platform: 'openai', group_id: '12', mode: 'preagg',
      fullscreen: '1', open_alert_rules: '1', alert_rule_id: '5',
      open_error_details: 'true', error_type: 'upstream',
    }
    const wrapper = await mountDashboard()
    const vm = wrapper.vm as View
    expect(stores.fetch).toHaveBeenCalled()
    expect(vm.timeRange).toBe('24h')
    expect(vm.platform).toBe('openai')
    expect(vm.groupId).toBe(12)
    expect(vm.queryMode).toBe('preagg')
    expect(vm.isFullscreen).toBe(true)
    expect(vm.showAlertRulesCard).toBe(true)
    expect(vm.showErrorDetails).toBe(true)
    expect(vm.errorDetailsType).toBe('upstream')
    expect(wrapper.findComponent(AppLayoutStub).exists()).toBe(false)
    expect(wrapper.findComponent(SettingsStub).exists()).toBe(false)
    expect(wrapper.findComponent(HeaderStub).props('fullscreen')).toBe(true)
    expect(wrapper.findComponent(HeaderStub).props('platform')).toBe('openai')
    expect(wrapper.findComponent(HeaderStub).props('groupId')).toBe(12)
    expect(wrapper.findComponent(HeaderStub).props('timeRange')).toBe('24h')
    expect(api.getDashboardSnapshotV2).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'openai', group_id: 12, time_range: '24h', mode: 'preagg' }),
      expect.any(Object),
    )

    wrapper.unmount()
    routeBridge.state.query = { tr: 'bad', mode: 'bad', group_id: 'bad', platform: ['first', 'second'], open_error_details: '0' }
    stores.state.opsQueryModeDefault = 'raw'
    const arrayQuery = await mountDashboard()
    expect((arrayQuery.vm as View).timeRange).toBe('1h')
    expect((arrayQuery.vm as View).platform).toBe('first')
    expect((arrayQuery.vm as View).groupId).toBeNull()
    expect((arrayQuery.vm as View).queryMode).toBe('raw')
    expect((arrayQuery.vm as View).showErrorDetails).toBe(false)
    expect((arrayQuery.vm as View).isFullscreen).toBe(false)

    arrayQuery.unmount()
    routeBridge.state.query = { mode: 'bad' }
    stores.state.opsQueryModeDefault = 'invalid'
    const fallback = await mountDashboard()
    expect((fallback.vm as View).queryMode).toBe('auto')
    fallback.unmount()
    routeBridge.state.query = { open_error_details: '1', error_type: 'request', group_id: '-3' }
    const requestError = await mountDashboard()
    expect((requestError.vm as View).errorDetailsType).toBe('request')
    expect((requestError.vm as View).groupId).toBeNull()
    requestError.unmount()
    routeBridge.state.query = { open_alert_rules: 'true', alert_rule_id: '0' }
    const alertRules = await mountDashboard()
    expect((alertRules.vm as View).showAlertRulesCard).toBe(true)
    alertRules.unmount()
    routeBridge.state.query = { tr: ['5m', '1h'] }
    const arrayTime = await mountDashboard()
    expect((arrayTime.vm as View).timeRange).toBe('5m')
  })

  it('handles toolbar changes, query synchronization, custom ranges, fullscreen and modal navigation', async () => {
    routeBridge.state.query = { keep: 'value' }
    const wrapper = await mountDashboard()
    const vm = wrapper.vm as View
    const header = wrapper.findComponent(HeaderStub)

    header.vm.$emit('update:time-range', 123)
    expect(vm.timeRange).toBe('1h')
    header.vm.$emit('update:time-range', 'bad')
    expect(vm.timeRange).toBe('1h')
    header.vm.$emit('update:time-range', '6h')
    await flushPromises()
    expect(vm.timeRange).toBe('6h')
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { keep: 'value', tr: '6h' } })

    header.vm.$emit('update:platform', false)
    expect(vm.platform).toBe('')
    header.vm.$emit('update:platform', 'claude')
    await flushPromises()
    expect(vm.platform).toBe('claude')
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { keep: 'value', tr: '6h', platform: 'claude' } })

    header.vm.$emit('update:group', null)
    expect(vm.groupId).toBeNull()
    header.vm.$emit('update:group', 0)
    expect(vm.groupId).toBeNull()
    header.vm.$emit('update:group', -2)
    expect(vm.groupId).toBeNull()
    header.vm.$emit('update:group', 9)
    expect(vm.groupId).toBe(9)
    header.vm.$emit('update:group', '10')
    expect(vm.groupId).toBe(10)
    header.vm.$emit('update:group', 'bad')
    expect(vm.groupId).toBeNull()
    header.vm.$emit('update:group', true)
    expect(vm.groupId).toBeNull()
    await flushPromises()
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { keep: 'value', tr: '6h', platform: 'claude' } })

    header.vm.$emit('update:query-mode', true)
    expect(vm.queryMode).toBe('auto')
    header.vm.$emit('update:query-mode', 'bad')
    expect(vm.queryMode).toBe('auto')
    header.vm.$emit('update:query-mode', 'raw')
    await flushPromises()
    expect(vm.queryMode).toBe('raw')
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { keep: 'value', tr: '6h', platform: 'claude', mode: 'raw' } })

    header.vm.$emit('update:time-range', 'custom')
    await flushPromises()
    header.vm.$emit('refresh')
    await flushPromises()
    expect(api.getDashboardSnapshotV2).toHaveBeenLastCalledWith(
      expect.objectContaining({ time_range: '1h', platform: 'claude', mode: 'raw' }),
      expect.any(Object),
    )
    header.vm.$emit('update:custom-time-range', '2026-12-18T01:00:00Z', '2026-12-18T02:00:00Z')
    header.vm.$emit('refresh')
    await flushPromises()
    expect(api.getDashboardSnapshotV2).toHaveBeenLastCalledWith(
      expect.objectContaining({ start_time: '2026-12-18T01:00:00Z', end_time: '2026-12-18T02:00:00Z' }),
      expect.any(Object),
    )

    vm.handleThroughputSelectPlatform('openai')
    expect(vm.platform).toBe('openai')
    expect(vm.groupId).toBeNull()
    vm.handleThroughputSelectPlatform(null)
    expect(vm.platform).toBe('')
    vm.handleThroughputSelectGroup(Number.NaN)
    expect(vm.groupId).toBeNull()
    vm.handleThroughputSelectGroup(4)
    expect(vm.groupId).toBe(4)
    await flushPromises()

    header.vm.$emit('open-request-details', { title: '', kind: 'success' })
    expect(vm.showRequestDetails).toBe(true)
    expect(vm.requestDetailsPreset.title).toBe('admin.ops.requestDetails.title')
    expect(vm.requestDetailsPreset.kind).toBe('success')
    expect(vm.showErrorDetails).toBe(false)
    vm.handleOpenRequestDetails()
    expect(vm.requestDetailsPreset.title).toBe('admin.ops.requestDetails.title')

    vm.openErrorDetails('upstream')
    expect(vm.showRequestDetails).toBe(false)
    expect(vm.showErrorDetails).toBe(true)
    expect(vm.errorDetailsType).toBe('upstream')
    vm.openError(8)
    expect(vm.selectedErrorId).toBe(8)
    expect(vm.detailReturnTarget).toBe('errorList')
    expect(vm.showErrorModal).toBe(true)
    expect(vm.showErrorDetails).toBe(false)
    vm.handleBackToList()
    expect(vm.showErrorDetails).toBe(true)
    expect(vm.showErrorModal).toBe(false)
    expect(vm.resumeListState).toBe(true)

    vm.handleOpenRequestDetails({ title: 'Custom' })
    vm.openError(9)
    expect(vm.detailReturnTarget).toBe('requestList')
    vm.handleBackToList()
    expect(vm.showRequestDetails).toBe(true)
    expect(vm.showErrorModal).toBe(false)

    vm.showRequestDetails = false
    vm.showErrorDetails = false
    vm.openError(10)
    expect(vm.detailReturnTarget).toBeNull()
    vm.handleBackToList()
    expect(vm.resumeListState).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(vm.resumeListState).toBe(false)

    header.vm.$emit('enter-fullscreen')
    await flushPromises()
    expect(vm.isFullscreen).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(vm.isFullscreen).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(vm.isFullscreen).toBe(false)
    vm.enterFullscreen()
    await flushPromises()
    expect(vm.isFullscreen).toBe(true)
    vm.exitFullscreen()
    await flushPromises()
    expect(vm.isFullscreen).toBe(false)

    routeBridge.state.query = { tr: '30m', platform: 'claude', group_id: '3' }
    await flushPromises()
    expect(vm.timeRange).toBe('30m')
    expect(vm.platform).toBe('claude')
    expect(vm.groupId).toBe(3)
    expect(api.getDashboardSnapshotV2).toHaveBeenCalled()
  })

  it('loads advanced settings, thresholds, auto refresh interval and settings dialog refreshes', async () => {
    expectConsoleDiagnostic('warn', '[OpsDashboard] Failed to load thresholds')
    expectConsoleDiagnostic('error', '[OpsDashboard] Failed to load dashboard advanced settings')
    api.getAdvancedSettings.mockResolvedValueOnce({
      display_alert_events: true,
      display_openai_token_stats: false,
      auto_refresh_enabled: true,
      auto_refresh_interval_seconds: 60,
    })
    api.getMetricThresholds.mockRejectedValueOnce(new Error('thresholds offline'))
    const wrapper = await mountDashboard()
    const vm = wrapper.vm as View
    expect(vm.metricThresholds).toBeNull()
    expect(vm.autoRefreshEnabled).toBe(true)
    expect(vm.autoRefreshIntervalMs).toBe(60000)
    expect(vm.autoRefreshCountdown).toBe(60)
    expect(interval.resume).toHaveBeenCalled()

    const cb = interval.cb!
    api.getDashboardSnapshotV2.mockClear()
    vm.autoRefreshEnabled = false
    cb()
    expect(api.getDashboardSnapshotV2).not.toHaveBeenCalled()
    vm.autoRefreshEnabled = true
    vm.autoRefreshCountdown = 3
    cb()
    expect(vm.autoRefreshCountdown).toBe(2)
    vm.loading = true
    cb()
    expect(vm.autoRefreshCountdown).toBe(2)
    vm.loading = false
    vm.autoRefreshCountdown = 0
    cb()
    await flushPromises()
    expect(api.getDashboardSnapshotV2).toHaveBeenCalled()
    expect(vm.autoRefreshCountdown).toBe(60)

    stores.state.opsMonitoringEnabled = false
    api.getDashboardSnapshotV2.mockClear()
    cb()
    expect(api.getDashboardSnapshotV2).not.toHaveBeenCalled()
    stores.state.opsMonitoringEnabled = true

    vm.autoRefreshEnabled = false
    await flushPromises()
    expect(interval.pause).toHaveBeenCalled()
    expect(vm.autoRefreshCountdown).toBe(0)
    vm.autoRefreshEnabled = true
    await flushPromises()
    expect(vm.autoRefreshCountdown).toBe(60)

    api.getAdvancedSettings.mockRejectedValueOnce(new Error('settings offline'))
    const header = wrapper.findComponent(HeaderStub)
    header.vm.$emit('open-settings')
    await flushPromises()
    expect(vm.showSettingsDialog).toBe(true)
    await wrapper.findComponent(SettingsStub).vm.$emit('close')
    await flushPromises()
    expect(vm.showSettingsDialog).toBe(false)
    expect(vm.showAlertEvents).toBe(true)
    expect(vm.showOpenAITokenStats).toBe(false)
    expect(vm.autoRefreshEnabled).toBe(false)
    expect(vm.autoRefreshIntervalMs).toBe(30000)
    expect(vm.autoRefreshCountdown).toBe(0)

    api.getAdvancedSettings.mockResolvedValue({
      display_alert_events: false,
      display_openai_token_stats: true,
      auto_refresh_enabled: false,
      auto_refresh_interval_seconds: 30,
    })
    api.getMetricThresholds.mockResolvedValue({ sla_percent_min: 98 })
    api.getDashboardSnapshotV2.mockClear()
    await wrapper.findComponent(SettingsStub).vm.$emit('saved')
    await flushPromises()
    expect(api.getMetricThresholds).toHaveBeenCalled()
    expect(api.getDashboardSnapshotV2).toHaveBeenCalled()
    expect(vm.showAlertEvents).toBe(false)
    expect(wrapper.findComponent(AlertEventsStub).exists()).toBe(false)
    expect(wrapper.text()).toContain('workspace.alerts')
    expect(wrapper.text()).toContain('common.disabled')
  })

  it('handles empty thresholds response and redirects when ops monitoring is disabled', async () => {
    api.getMetricThresholds.mockResolvedValueOnce(null)
    const wrapper = await mountDashboard()
    expect((wrapper.vm as View).metricThresholds).toBeNull()

    stores.state.opsMonitoringEnabled = false
    routerReplace.mockClear()
    api.getDashboardSnapshotV2.mockClear()
    const disabled = await mountDashboard()
    expect(routerReplace).toHaveBeenCalledWith('/admin/settings')
    expect(api.getDashboardSnapshotV2).not.toHaveBeenCalled()
    expect(disabled.findComponent(HeaderStub).exists()).toBe(false)
    expect(disabled.text()).not.toContain('workspace.opsMonitoring')
  })

  it('falls back to split endpoint error reports, ignores canceled responses and validates disabled errors', async () => {
    const wrapper = await mountDashboard()
    const vm = wrapper.vm as View
    stores.showError.mockClear()

    api.getDashboardSnapshotV2.mockRejectedValueOnce(new Error('snapshot down'))
    api.getDashboardOverview.mockRejectedValueOnce(new Error('overview down'))
    api.getThroughputTrend.mockRejectedValue(new Error('trend down'))
    api.getErrorTrend.mockRejectedValueOnce(new Error('error trend down'))
    api.getLatencyHistogram.mockRejectedValueOnce(new Error('latency down'))
    api.getErrorDistribution.mockRejectedValueOnce(new Error('distribution down'))
    await vm.fetchData()
    await flushPromises()
    await flushPromises()
    expect(stores.showError.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining([
      'overview down', 'trend down', 'error trend down', 'latency down', 'distribution down',
    ]))

    api.getThroughputTrend.mockResolvedValue({ points: [] })
    api.getDashboardSnapshotV2.mockRejectedValueOnce({ code: 'ERR_CANCELED' })
    api.getThroughputTrend.mockRejectedValueOnce({ code: 'ERR_CANCELED' })
    api.getLatencyHistogram.mockRejectedValueOnce({ code: 'ERR_CANCELED' })
    api.getErrorDistribution.mockRejectedValueOnce({ code: 'ERR_CANCELED' })
    stores.showError.mockClear()
    await vm.fetchData()
    await flushPromises()
    await flushPromises()
    expect(stores.showError).not.toHaveBeenCalled()

    expect(vm.isCanceledRequest(null)).toBe(false)
    expect(vm.isCanceledRequest({ code: 'ERR_CANCELED' })).toBe(true)
    expect(vm.isCanceledRequest({ code: 'OTHER' })).toBe(false)
    expect(vm.isOpsDisabledError(null)).toBe(false)
    expect(vm.isOpsDisabledError({ code: 1 })).toBe(false)
    expect(vm.isOpsDisabledError({ code: 'OPS_DISABLED' })).toBe(true)
    expect(vm.isOpsDisabledError({ code: 'OTHER' })).toBe(false)
    expect(vm.buildApiParams()).toMatchObject({ mode: 'auto', time_range: '1h' })
    vm.timeRange = 'custom'
    vm.customStartTime = null
    vm.customEndTime = null
    expect(vm.buildApiParams()).toMatchObject({ time_range: '1h' })
    expect(vm.buildApiParams()).not.toHaveProperty('start_time')
    vm.customStartTime = '2026-12-18T01:00:00Z'
    vm.customEndTime = '2026-12-18T02:00:00Z'
    expect(vm.buildApiParams()).toMatchObject({ start_time: '2026-12-18T01:00:00Z', end_time: '2026-12-18T02:00:00Z' })
    expect(vm.buildSwitchTrendParams()).toMatchObject({ mode: 'auto', start_time: expect.any(String), end_time: expect.any(String) })
  })

  it('shows initial loading, error banner, disables alert and token cards and cleans up listeners', async () => {
    const pending = deferred<ReturnType<typeof snapshotResponse>>()
    api.getDashboardSnapshotV2.mockReturnValueOnce(pending.promise)
    const wrapper = mount(OpsDashboard, {
      global: { stubs: baseStubs, mocks: { $t: (key: string) => key } },
    })
    await flushPromises()
    expect(wrapper.find('main.app-layout').exists()).toBe(true)
    expect(wrapper.find('[data-testid="skeleton"]').exists()).toBe(true)

    pending.resolve(snapshotResponse())
    await flushPromises()
    expect(wrapper.findComponent(HeaderStub).exists()).toBe(true)
    const vm = wrapper.vm as View
    vm.errorMessage = 'banner failure'
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('banner failure')
    vm.showAlertEvents = false
    vm.showOpenAITokenStats = false
    vm.activeTab = 'alerts'
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('common.disabled')
    vm.showOpenAITokenStats = true
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="token-stats"]').exists()).toBe(true)
    wrapper.unmount()
    routerReplace.mockClear()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(routerReplace).not.toHaveBeenCalled()
  })
})
