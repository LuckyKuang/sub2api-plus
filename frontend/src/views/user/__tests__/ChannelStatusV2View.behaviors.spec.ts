import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import type { MonitorCoverage, MonitorDimensions, MonitorErrorRow, MonitorMatrixResponse, MonitorSnapshot, MonitorUserRow } from '@/api/channelMonitorV2'

const state = vi.hoisted(() => ({
  isAdmin: false,
  throughputHidden: false,
  rankingHidden: false,
  teAvailable: true,
}))
const navigation = vi.hoisted(() => ({ query: {} as Record<string, unknown>, replace: vi.fn() }))
const showError = vi.hoisted(() => vi.fn())

vi.mock('vue-router', () => ({ useRoute: () => ({ query: navigation.query }), useRouter: () => ({ replace: navigation.replace }) }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
    te: () => state.teAvailable,
    locale: { value: 'en' },
  }),
}))
vi.mock('@/composables/useUserView', () => ({ useUserView: () => ({ get isAdmin() { return state.isAdmin } }) }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError }) }))
vi.mock('@/utils/featureFlags', () => ({
  isChannelMonitorThroughputHidden: () => state.throughputHidden,
  isChannelMonitorUserRankingHidden: () => state.rankingHidden,
}))
vi.mock('@/utils/apiError', () => ({
  extractApiErrorMessage: (error: unknown, fallback: string) => (error as { message?: string })?.message || fallback,
}))
vi.mock('@/api/channelMonitorV2', () => ({
  getDimensions: vi.fn(), getSnapshot: vi.fn(), getMatrix: vi.fn(), getModels: vi.fn(), getErrors: vi.fn(), getUsers: vi.fn(),
}))
enableAutoUnmount(afterEach)

import * as api from '@/api/channelMonitorV2'
import ChannelStatusV2View from '../ChannelStatusV2View.vue'

const coverage: MonitorCoverage = {
  requested_start: '2026-12-01T00:00:00Z', requested_end: '2026-12-01T00:30:00Z',
  coverage_start: '2026-12-01T00:00:00Z', data_through: '2026-12-01T00:30:00Z',
  computed_at: '2026-12-01T00:30:00Z', aggregation_lag_seconds: 0, coverage_complete: true, bucket_seconds: 60,
}
const metric = {
  success_requests: 9, error_requests: 1, request_count: 10, token_count: 100, rpm: 12, tpm: 600,
  error_rate: 0.1, cache_rate: 0.5, cache_rate_numerator: 50, cache_rate_denominator: 100,
  ttft: { sample_count: 10, p50_ms: 100, p90_ms: 200, p95_ms: 300, avg_ms: 150 },
  duration: { sample_count: 10, p50_ms: 200, p90_ms: 300, p95_ms: 400, avg_ms: 250 },
}
const health = {
  overall: 'warning', error_rate: 'warning', ttft: 'healthy', cache: 'unknown', score: 55,
  minimum_sample: 10,
}
const snapshot = (overrides: Record<string, unknown> = {}): MonitorSnapshot => ({
  config: { refresh_interval_seconds: 300 } as MonitorSnapshot['config'],
  coverage,
  metrics: metric as MonitorSnapshot['metrics'],
  health: health as MonitorSnapshot['health'],
  trend: [],
  ...overrides,
})
const platformRow = { platform: 'openai', metrics: metric, health, buckets: [] }
const groupRow = { ...platformRow, group_id: 7, group_name: 'Group Seven' }
const matrixResponse = (groupBy: MonitorMatrixResponse['group_by'], items: MonitorMatrixResponse['items']) => ({ coverage, group_by: groupBy, items })

const MatrixStub = defineComponent({
  name: 'RelayPulseMatrix',
  props: ['rows', 'coverage', 'dimensionKey', 'viewState', 'healthMode', 'showThroughput'],
  emits: ['update:viewState'],
  setup: () => () => h('div', { 'data-testid': 'matrix' }),
})
const AppLayoutStub = defineComponent({
  name: 'AppLayout',
  props: { workspace: Boolean },
  template: '<main><slot /></main>',
})

function mountView() {
  return mount(ChannelStatusV2View, {
    global: {
      stubs: {
        AppLayout: AppLayoutStub,
        RelayPulseMatrix: MatrixStub,
        MonitorTrendChart: { name: 'MonitorTrendChart', props: ['trend', 'coverage', 'loading'], template: '<div data-testid="trend-chart" />' },
        MonitorRankBadge: true,
        MetricCell: true,
        LoadingSpinner: true,
      },
    },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const dims: MonitorDimensions = {
  platforms: [
    { value: 'openai', label: 'OpenAI', request_count: 5 },
    { value: 'claude', label: 'Claude', request_count: 2 },
  ],
  groups: [
    { id: 1, name: 'Group A', platform: 'openai', request_count: 3 },
    { id: 2, name: '', platform: 'claude', request_count: 1 },
    { id: 3, name: 'No Platform', request_count: 1 },
  ],
  models: [
    { value: 'gpt-5', label: 'GPT-5', platform: 'openai', request_count: 3 },
    { value: 'claude-4', label: 'openai / Claude 4', platform: 'openai', request_count: 1 },
    { value: 'any-model', label: 'Any Model', request_count: 1 },
  ],
}

type View = Record<string, any>

describe('ChannelStatusV2 behavior branches', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    state.isAdmin = false
    state.throughputHidden = false
    state.rankingHidden = false
    state.teAvailable = true
    navigation.query = {}
    api.getDimensions.mockResolvedValue(dims)
    api.getSnapshot.mockResolvedValue(snapshot())
    api.getMatrix.mockResolvedValue(matrixResponse('platform', [platformRow]))
    api.getModels.mockResolvedValue({
      coverage,
      items: [
        { platform: 'openai', model: 'gpt-5', metrics: metric, health },
        { platform: 'openai', model: '__other__', metrics: metric, health: 'healthy' as never },
      ],
    } as never)
    api.getErrors.mockResolvedValue({ coverage, items: [] } as never)
    api.getUsers.mockResolvedValue({ coverage, items: [] } as never)
  })

  it('parses route filters, cascades dimension options, prunes stale selections, clears filters and drills into models', async () => {
    navigation.query = {
      range: '24h', platform: 'openai,claude', group: '1,2,bad', model: 'gpt-5,old',
      tab: 'models', group_by: 'platform_group', health_mode: 'ttft', trend_view: 'line',
    }
    api.getMatrix.mockResolvedValue(matrixResponse('platform_group', [platformRow as never, groupRow, { ...groupRow, group_id: 0 }]))
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as View

    expect(api.getDimensions).toHaveBeenCalledWith(
      { range: '24h', platforms: [], groupIds: [], models: [] }, false, expect.any(AbortSignal),
    )
    expect(api.getMatrix).toHaveBeenCalledWith(
      expect.objectContaining({ range: '24h', platforms: ['openai', 'claude'], groupIds: [1, 2], models: ['gpt-5'] }),
      'platform_group', false, expect.any(AbortSignal),
    )
    expect(navigation.replace).toHaveBeenCalledWith({
      query: expect.objectContaining({
        range: '24h', platform: 'openai,claude', group: '1,2', model: 'gpt-5',
        group_by: 'platform_group', health_mode: 'ttft', trend_view: 'line', tab: 'models',
      }),
    })
    expect(wrapper.getComponent({ name: 'MonitorTrendChart' }).exists()).toBe(true)
    await wrapper.findAll('button').find((button) => button.text() === 'channelMonitorV2.trendView.pulse')!.trigger('click')
    await flushPromises()
    const matrix = wrapper.getComponent(MatrixStub)
    expect(matrix.props('rows')).toEqual([groupRow])
    expect(matrix.props('dimensionKey')).toContain('platform_group')

    expect(vm.platformOptions).toEqual([
      { value: 'openai', label: 'OpenAI' },
      { value: 'claude', label: 'Claude' },
    ])
    vm.filter.platforms = []
    expect(vm.groupOptions).toEqual([
      { value: '1', label: 'openai / Group A' },
      { value: '2', label: 'claude / #2' },
      { value: '3', label: 'No Platform' },
    ])
    vm.filter.platforms = ['openai']
    expect(vm.groupOptions).toEqual([
      { value: '1', label: 'openai / Group A' },
      { value: '3', label: 'No Platform' },
    ])
    expect(vm.modelOptions).toEqual([
      { value: 'gpt-5', label: 'openai / GPT-5' },
      { value: 'claude-4', label: 'openai / Claude 4' },
      { value: 'any-model', label: 'Any Model' },
    ])
    expect(vm.hasDimensionFilter).toBe(true)

    vm.filter.groupIds = [1, 2, 99]
    vm.filter.models = ['gpt-5', 'old-model']
    await flushPromises()
    expect(vm.filter.groupIds).toEqual([1])
    expect(vm.filter.models).toEqual(['gpt-5'])
    vm.filter.platforms = []
    await flushPromises()
    vm.selectedGroupIds = ['1', 'bad', '0', '-1', '3.5']
    await flushPromises()
    expect(vm.filter.groupIds).toEqual([1])

    const clearButton = wrapper.findAll('button').find((button) => button.text() === 'channelMonitorV2.clearFilters')!
    expect(clearButton.attributes('disabled')).toBeUndefined()
    await clearButton.trigger('click')
    await flushPromises()
    expect(clearButton.attributes('disabled')).toBeDefined()
    expect(vm.filter.platforms).toEqual([])
    expect(vm.filter.groupIds).toEqual([])
    expect(vm.filter.models).toEqual([])
    expect(api.getMatrix).toHaveBeenLastCalledWith(expect.objectContaining({ platforms: [], groupIds: [], models: [] }), expect.anything(), false, expect.any(AbortSignal))

    const rangeButton = wrapper.findAll('button').find((button) => button.text() === 'channelMonitorV2.ranges.90m')!
    await rangeButton.trigger('click')
    await flushPromises()
    expect(api.getDimensions).toHaveBeenLastCalledWith(expect.objectContaining({ range: '90m' }), false, expect.any(AbortSignal))
    expect(navigation.replace).toHaveBeenLastCalledWith(expect.objectContaining({
      query: expect.objectContaining({ range: '90m' }),
    }))

    const modelRow = wrapper.findAll('tbody tr')[0]
    expect(modelRow.text()).toContain('openai')
    expect(modelRow.text()).toContain('gpt-5')
    expect(wrapper.text()).toContain('channelMonitorV2.otherModels')
    await modelRow.trigger('click')
    await flushPromises()
    expect(vm.filter.platforms).toEqual(['openai'])
    expect(vm.filter.models).toEqual(['gpt-5'])

    const trendButton = wrapper.findAll('button').find((button) => button.text() === 'channelMonitorV2.trendView.pulse')!
    await trendButton.trigger('click')
    expect(wrapper.findComponent(MatrixStub).exists()).toBe(true)
    const healthButton = wrapper.findAll('button').find((button) => button.text() === 'channelMonitorV2.healthMode.cache')!
    await healthButton.trigger('click')
    expect(navigation.replace).toHaveBeenLastCalledWith(expect.objectContaining({
      query: expect.objectContaining({ health_mode: 'cache', trend_view: undefined }),
    }))
  })

  it('renders bootstrap progress, partial coverage, admin error details, user ranking and toggles expanded errors', async () => {
    state.isAdmin = true
    state.teAvailable = false
    navigation.query = { tab: 'errors', range: 'bad', group_by: 'bad', health_mode: 'bad', trend_view: 'bad' }
    const bootstrapCoverage = {
      ...coverage, coverage_complete: false,
      bootstrap: { active: true, progress_percent: 45.6 },
    }
    api.getSnapshot.mockResolvedValueOnce(snapshot({ coverage: bootstrapCoverage }))
    const errors: MonitorErrorRow[] = [
      {
        category: 'content_policy', count: 6, rate: 0.6, ignored: true,
        details: [
          { platform: 'openai', model: 'gpt-5', status_code: 429, upstream_status_code: 502, message: 'blocked', count: 3 },
          { error_type: 'rate_limit', count: 2 },
          { count: 1 },
        ],
      },
      { category: 'unknown_category', count: 1, rate: 0.1, ignored: false, details: [] },
    ]
    api.getErrors.mockResolvedValueOnce({ coverage, items: errors } as never)
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as View

    expect(vm.filter.range).toBe('90m')
    expect(vm.matrixGroupBy).toBe('platform_group')
    expect(vm.healthMode).toBe('overall')
    expect(vm.trendView).toBe('pulse')
    expect(vm.bootstrapActive).toBe(true)
    expect(vm.bootstrapPercent).toBe(46)
    expect(wrapper.text()).toContain('channelMonitorV2.bootstrap.title')
    expect(wrapper.text()).toContain('channelMonitorV2.bootstrap.progress:{"percent":46}')
    expect(wrapper.text()).not.toContain('channelMonitorV2.partialCoverage')
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('46')

    const errorCards = wrapper.findAll('button.grid')
    expect(errorCards).toHaveLength(2)
    await errorCards[0].trigger('click')
    expect(wrapper.text()).toContain('openai')
    expect(wrapper.text()).toContain('gpt-5')
    expect(wrapper.text()).toContain('channelMonitorV2.errorDetail.http:{"code":429}')
    expect(wrapper.text()).toContain('channelMonitorV2.errorDetail.upstream:{"code":502}')
    expect(wrapper.text()).toContain('blocked')
    expect(wrapper.text()).toContain('rate_limit')
    expect(wrapper.text()).toContain('channelMonitorV2.errorDetail.noMessage')
    expect(wrapper.text()).toContain('×2')
    await errorCards[0].trigger('click')
    expect(wrapper.text()).not.toContain('blocked')
    await errorCards[1].trigger('click')
    expect(wrapper.text()).toContain('channelMonitorV2.errorDetail.empty')
    expect(wrapper.text()).toContain('channelMonitorV2.ignored')

    api.getSnapshot.mockResolvedValueOnce(snapshot({ coverage: { ...coverage, coverage_complete: false, bootstrap: undefined } }))
    api.getMatrix.mockResolvedValueOnce(matrixResponse('platform_group_model', [platformRow as never, groupRow]))
    await wrapper.get('button[title="common.refresh"]').trigger('click')
    await flushPromises()
    expect(vm.bootstrapActive).toBe(false)
    expect(wrapper.text()).toContain('channelMonitorV2.partialCoverage')
    expect(wrapper.findComponent(MatrixStub).props('rows')).toEqual([groupRow])

    api.getSnapshot.mockResolvedValueOnce(snapshot({ coverage: { ...coverage, data_through: '', bootstrap: { active: true, progress_percent: 120 } } }))
    await wrapper.get('button[title="common.refresh"]').trigger('click')
    await flushPromises()
    expect(vm.bootstrapPercent).toBe(100)
    expect(wrapper.text()).not.toContain('channelMonitorV2.updatedTo')
    expect(wrapper.text()).toContain('common.loading')

    const users: MonitorUserRow[] = [
      { rank: 1, display_label: 'alice', is_self: false, can_drilldown: true, metrics: metric as never },
      { rank: 2, display_label: 'me', is_self: true, can_drilldown: false, metrics: metric as never },
      { rank: 3, user_id: 9, display_label: 'bob', is_self: false, can_drilldown: false, metrics: metric as never },
    ]
    api.getUsers.mockResolvedValueOnce({ coverage, items: users } as never)
    const usersTab = wrapper.findAll('[role="tab"]').find((tab) => tab.text() === 'channelMonitorV2.tabs.users')!
    await usersTab.trigger('click')
    await flushPromises()
    const usersText = wrapper.text()
    expect(usersText).toContain('alice')
    expect(usersText).toContain('me')
    expect(usersText).toContain('channelMonitorV2.currentUser')
    expect(usersText).toContain('bob')
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
  })

  it('shows loading placeholders, empty states, hidden flags, trend loading and helper branches', async () => {
    state.isAdmin = false
    state.throughputHidden = true
    state.rankingHidden = true
    navigation.query = { tab: 'users' }
    const intervals: Array<{ cb: () => void; ms: number }> = []
    const setIntervalSpy = vi.spyOn(window, 'setInterval').mockImplementation(((cb: TimerHandler, ms?: number) => {
      intervals.push({ cb: cb as () => void, ms: ms ?? 0 })
      return 4321 as unknown as number
    }) as typeof window.setInterval)
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval').mockImplementation(() => {})
    const snapshotPending = deferred<MonitorSnapshot>()
    const matrixPending = deferred<MonitorMatrixResponse>()
    const modelsPending = deferred<{ coverage: MonitorCoverage; items: unknown[] }>()
    api.getSnapshot.mockReturnValueOnce(snapshotPending.promise)
    api.getMatrix.mockReturnValueOnce(matrixPending.promise)
    api.getModels.mockReturnValueOnce(modelsPending.promise)
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual([
      'channelMonitorV2.tabs.models', 'channelMonitorV2.tabs.errors',
    ])
    expect(wrapper.findAll('.animate-pulse').length).toBeGreaterThanOrEqual(4)
    expect(wrapper.text()).toContain('common.loading')
    expect(wrapper.text()).not.toContain('channelMonitorV2.tabs.users')

    snapshotPending.resolve(snapshot())
    matrixPending.resolve(matrixResponse('platform', [platformRow]))
    await flushPromises()
    expect(wrapper.text()).toContain('common.loading')
    modelsPending.resolve({ coverage, items: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('channelMonitorV2.empty.title')
    expect(wrapper.text()).toContain('channelMonitorV2.empty.description')

    const vm = wrapper.vm as View
    vm.activeTab = 'users'
    await flushPromises()
    expect(api.getUsers).not.toHaveBeenCalled()
    expect(vm.userRows).toEqual([])

    vm.activeTab = 'models'
    api.getModels.mockResolvedValueOnce({ coverage, items: [] })
    await flushPromises()
    vm.snapshot = snapshot({ coverage: { ...coverage, coverage_complete: false, bootstrap: { active: true, progress_percent: 10 } } })
    await flushPromises()
    expect(wrapper.text()).toContain('channelMonitorV2.bootstrap.title')
    expect(wrapper.text()).toContain('channelMonitorV2.bootstrap.description')

    const trendButton = wrapper.findAll('button').find((button) => button.text() === 'channelMonitorV2.trendView.line')!
    await trendButton.trigger('click')
    expect(wrapper.getComponent({ name: 'MonitorTrendChart' }).props('loading')).toBe(false)
    vm.trendView = 'pulse'
    await flushPromises()
    expect(vm.statusDot(undefined)).toBe('status-dot health-unknown')
    expect(vm.statusDot('healthy')).toBe('status-dot health-healthy')
    expect(vm.statusDot(health)).toContain('health-score')
    expect(vm.statusDot({ overall: 'critical', minimum_sample: 1 })).toBe('status-dot health-critical')
    expect(vm.errorLabel('content_policy')).toBe('channelMonitorV2.errorCategories.content_policy')
    state.teAvailable = false
    expect(vm.errorLabel('content_policy')).not.toBe('')
    vm.toggleError('x')
    expect(vm.expandedErrors.has('x')).toBe(true)
    vm.toggleError('x')
    expect(vm.expandedErrors.has('x')).toBe(false)
    expect(vm.exactRate(1.234)).toBe('1.23')
    expect(vm.exactTps(600)).toBe('10')
    expect(vm.formatMs(null)).toBe('-')
    expect(vm.formatTime('2026-12-18T00:00:00Z')).not.toBe('')
    expect(vm.ttftCellState('healthy', metric.ttft)).toBeDefined()
    expect(vm.latencyDetail(metric.ttft)).toBeDefined()
    expect(vm.latencyKpiSecondary(metric.ttft)).toBeDefined()
    expect(vm.matrixRows).toEqual([platformRow])
    vm.matrix = matrixResponse('platform_group', [platformRow as never, groupRow])
    expect(vm.matrixRows).toEqual([groupRow])
    vm.matrix = matrixResponse('platform_group_model', [platformRow as never, groupRow])
    expect(vm.matrixRows).toEqual([groupRow])

    api.getSnapshot.mockResolvedValue(snapshot())
    api.getMatrix.mockResolvedValue(matrixResponse('platform', [platformRow]))
    api.getModels.mockResolvedValue({ coverage, items: [] })
    vm.scheduleAutoRefresh()
    expect(intervals.at(-1)!.ms).toBe(10000)
    const calls = api.getSnapshot.mock.calls.length
    intervals.at(-1)!.cb()
    await flushPromises()
    expect(api.getSnapshot.mock.calls.length).toBe(calls + 1)
    vm.loading = true
    intervals.at(-1)!.cb()
    await flushPromises()
    expect(api.getSnapshot.mock.calls.length).toBe(calls + 1)
    vm.loading = false
    setIntervalSpy.mockRestore()
    clearIntervalSpy.mockRestore()
    wrapper.unmount()
  })

  it('ignores canceled requests and reports active refresh and tab errors', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as View
    api.getMatrix.mockRejectedValueOnce(new Error('offline'))
    await vm.reload(false)
    expect(showError).toHaveBeenLastCalledWith('offline')
    api.getMatrix.mockRejectedValueOnce(Object.assign(new Error('cancel'), { name: 'CanceledError' }))
    showError.mockClear()
    await vm.reload(true)
    expect(showError).not.toHaveBeenCalled()
    api.getMatrix.mockRejectedValueOnce(Object.assign(new Error('cancel2'), { name: 'CanceledError' }))
    await vm.reloadMetricsOnly(true)
    expect(showError).not.toHaveBeenCalled()

    api.getErrors.mockResolvedValueOnce({ coverage, items: [] })
    vm.activeTab = 'errors'
    await flushPromises()
    api.getErrors.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    showError.mockClear()
    await vm.loadTab()
    expect(showError).not.toHaveBeenCalled()
    api.getErrors.mockRejectedValueOnce(Object.assign(new Error('cancel'), { code: 'ERR_CANCELED' }))
    await vm.loadTab()
    expect(showError).not.toHaveBeenCalled()
    api.getErrors.mockRejectedValueOnce(new Error('tab failed'))
    await vm.loadTab()
    expect(showError).toHaveBeenLastCalledWith('tab failed')
  })
})
