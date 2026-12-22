import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import type { OpsDashboardOverview } from '@/api/admin/ops'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
enableAutoUnmount(afterEach)

const storeState = vi.hoisted(() => ({ enabled: true, instance: null as any }))
vi.mock('@/stores', async () => {
  const { reactive } = await import('vue')
  const state = reactive({ enabled: storeState.enabled })
  storeState.instance = state
  return {
    useAdminSettingsStore: () => ({
      get opsRealtimeMonitoringEnabled() { return state.enabled },
      setOpsRealtimeMonitoringEnabledLocal: (value: boolean) => { state.enabled = value },
    }),
  }
})

const { getGroups, getRealtimeTrafficSummary } = vi.hoisted(() => ({
  getGroups: vi.fn(),
  getRealtimeTrafficSummary: vi.fn(),
}))
vi.mock('@/api', () => ({ adminAPI: { groups: { getAll: getGroups } } }))
vi.mock('@/api/admin/ops', () => ({ opsAPI: { getRealtimeTrafficSummary } }))

import OpsDashboardHeader from '../OpsDashboardHeader.vue'

const stubs = {
  Select: {
    props: ['modelValue', 'options'],
    emits: ['update:modelValue'],
    template: '<select class="select-stub" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="option in options" :key="String(option.value)" :value="option.value">{{ option.label }}</option></select>',
  },
  BaseDialog: {
    props: ['show', 'title'],
    template: '<div v-if="show" class="base-dialog"><slot /><slot name="footer" /></div>',
  },
  DateTimePicker: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input class="datetime-stub" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  HelpTooltip: true,
  Icon: true,
}

const baseOverview = (overrides: Partial<OpsDashboardOverview> = {}): OpsDashboardOverview => ({
  start_time: '2026-12-18T00:00:00Z',
  end_time: '2026-12-18T01:00:00Z',
  platform: '',
  health_score: 95,
  system_metrics: {
    id: 1, created_at: '2026-12-18T00:00:00Z', window_minutes: 60,
    cpu_usage_percent: 40, memory_used_mb: 1024, memory_total_mb: 4096, memory_usage_percent: 50,
    db_ok: true, redis_ok: true, db_max_open_conns: 100, redis_pool_size: 100,
    db_conn_active: 20, db_conn_idle: 30, db_conn_waiting: 0,
    redis_conn_total: 30, redis_conn_idle: 10, goroutine_count: 100,
    concurrency_queue_depth: 2, account_switch_count: 3,
  },
  job_heartbeats: [
    { job_name: 'aggregate', last_run_at: '2026-12-18T00:00:00Z', last_success_at: '2026-12-18T00:00:00Z', last_error_at: null, last_error: null, last_duration_ms: 120, last_result: 'ok', updated_at: '2026-12-18T00:00:00Z' },
  ],
  success_count: 90, error_count_total: 10, business_limited_count: 2, error_count_sla: 5,
  request_count_total: 1000, request_count_sla: 100,
  token_consumed: 5000,
  sla: 0.99, error_rate: 0.01, upstream_error_rate: 0.001,
  upstream_error_count_excl_429_529: 1, upstream_429_count: 2, upstream_529_count: 3,
  qps: { current: 10, peak: 20, avg: 12 },
  tps: { current: 30, peak: 60, avg: 40 },
  output_tps: { p5: 1, p10: 2, p50: 3, avg: 4, sample_count: 10 },
  duration: { p50_ms: 100, p90_ms: 200, p95_ms: 300, p99_ms: 400, avg_ms: 150, max_ms: 500 },
  ttft: { p50_ms: 100, p90_ms: 200, p95_ms: 300, p99_ms: 400, avg_ms: 150, max_ms: 500 },
  ...overrides,
})

const baseProps = {
  overview: baseOverview(),
  platform: '',
  groupId: null,
  timeRange: '1h',
  queryMode: 'auto',
  loading: false,
  lastUpdated: null,
  thresholds: null,
  autoRefreshEnabled: false,
  autoRefreshCountdown: undefined as number | undefined,
  fullscreen: false,
  workspace: false,
  showOverview: true,
  customStartTime: null,
  customEndTime: null,
}

function mountHeader(props: Record<string, unknown> = {}) {
  return mount(OpsDashboardHeader, {
    props: { ...baseProps, ...props },
    global: { stubs },
  })
}

type View = Record<string, any>

describe('OpsDashboardHeader behavior branches', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    storeState.enabled = true
    if (storeState.instance) storeState.instance.enabled = true
    getGroups.mockResolvedValue([
      { id: 1, name: 'OpenAI', platform: 'openai' },
      { id: 2, name: 'Claude', platform: 'claude' },
    ])
    getRealtimeTrafficSummary.mockResolvedValue({
      enabled: true,
      summary: {
        window: '1min', start_time: '', end_time: '', platform: '', group_id: null,
        qps: { current: 12.3, peak: 20.2, avg: 13.3 },
        tps: { current: 45.6, peak: 80.8, avg: 50.5 },
      },
    })
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('handles toolbar filters, custom range dialogs, refresh and header actions', async () => {
    const wrapper = mountHeader({ timeRange: 'custom', customStartTime: '2026-12-18T00:00:00Z', customEndTime: '2026-12-18T01:00:00Z' })
    await flushPromises()
    const vm = wrapper.vm as View
    expect(vm.timeRangeOptions.at(-1).label).toContain('admin.ops.timeRange.custom')
    expect(vm.timeRangeOptions.at(-1).label).toContain('12-18')
    expect(vm.availableRealtimeWindows).toEqual(['1min', '5min', '30min', '1h'])
    for (const [range, expected] of [
      ['5m', ['1min', '5min']],
      ['30m', ['1min', '5min', '30min']],
      ['24h', ['1min', '5min', '30min', '1h']],
      ['unexpected', ['1min', '5min', '30min', '1h']],
    ] as const) {
      await wrapper.setProps({ timeRange: range })
      expect((wrapper.vm as View).availableRealtimeWindows).toEqual(expected)
    }

    vm.handlePlatformChange(null)
    vm.handlePlatformChange('openai')
    expect(wrapper.emitted('update:platform')).toEqual([[''], ['openai']])
    for (const value of [null, '', true, 'bad-', '0', -1]) vm.handleGroupChange(value)
    vm.handleGroupChange(2)
    vm.handleGroupChange('3')
    expect(wrapper.emitted('update:group')).toEqual([[null], [null], [null], [null], [null], [null], [2], [3]])
    vm.handleQueryModeChange(null)
    vm.handleQueryModeChange('raw')
    expect(wrapper.emitted('update:queryMode')).toEqual([['auto'], ['raw']])

    vm.handleTimeRangeChange('')
    expect(wrapper.emitted('update:timeRange')).toEqual([['1h']])
    vm.handleTimeRangeChange('5m')
    expect(wrapper.emitted('update:timeRange')).toEqual([['1h'], ['5m']])
    vm.handleTimeRangeChange('custom')
    expect(vm.showCustomTimeRangeDialog).toBe(true)
    vm.customStartTimeInput = '2026-12-18T01:00:00'
    vm.customEndTimeInput = ''
    vm.handleCustomTimeRangeConfirm()
    expect(wrapper.emitted('update:customTimeRange')).toBeUndefined()
    vm.customEndTimeInput = '2026-12-18T02:00:00'
    vm.handleCustomTimeRangeConfirm()
    expect(wrapper.emitted('update:customTimeRange')).toEqual([[
      new Date('2026-12-18T01:00:00').toISOString(), new Date('2026-12-18T02:00:00').toISOString(),
    ]])
    expect(wrapper.emitted('update:timeRange')?.at(-1)).toEqual(['custom'])
    expect(vm.showCustomTimeRangeDialog).toBe(false)
    vm.handleTimeRangeChange('custom')
    vm.handleCustomTimeRangeCancel()
    expect(vm.showCustomTimeRangeDialog).toBe(false)

    vm.openDetails({ title: 'x' })
    expect(wrapper.emitted('openRequestDetails')).toEqual([[{ title: 'x' }]])
    vm.openErrorDetails('upstream')
    expect(wrapper.emitted('openErrorDetails')).toEqual([['upstream']])

    const beforeRefresh = getRealtimeTrafficSummary.mock.calls.length
    getRealtimeTrafficSummary.mockResolvedValueOnce({
      enabled: true,
      summary: { window: '1min', start_time: '', end_time: '', platform: '', group_id: null, qps: { current: 1, peak: 2, avg: 3 }, tps: { current: 4, peak: 5, avg: 6 } },
    })
    await wrapper.get('[data-testid="ops-refresh"]').trigger('click')
    await flushPromises()
    expect(getRealtimeTrafficSummary).toHaveBeenCalledTimes(beforeRefresh + 1)
    expect(wrapper.emitted('refresh')).toHaveLength(1)

    await wrapper.findAll('button').find((button) => button.attributes('title') === 'admin.ops.alertRules.title')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.attributes('title') === 'admin.ops.settings.title')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.attributes('title') === 'admin.ops.fullscreen.enter')!.trigger('click')
    expect(wrapper.emitted('openAlertRules')).toHaveLength(1)
    expect(wrapper.emitted('openSettings')).toHaveLength(1)
    expect(wrapper.emitted('enterFullscreen')).toHaveLength(1)

    const select = wrapper.findAll('select.select-stub')[0]
    await select.setValue('openai')
    expect(wrapper.emitted('update:platform')?.at(-1)).toEqual(['openai'])

    const full = mountHeader({ fullscreen: true, loading: true, lastUpdated: new Date('2026-12-18T00:00:00Z'), autoRefreshEnabled: true, autoRefreshCountdown: 0 })
    await flushPromises()
    expect(full.find('[data-testid="ops-refresh"]').exists()).toBe(false)
    expect(full.text()).not.toContain('admin.ops.ready')
    const ready = mountHeader({ loading: false, autoRefreshEnabled: true, autoRefreshCountdown: 0, lastUpdated: null })
    await flushPromises()
    expect(ready.text()).toContain('admin.ops.ready')
    expect(ready.text()).toContain('admin.ops.autoRefreshRemaining:{"seconds":0}')
    const noAuto = mountHeader({ loading: false, autoRefreshEnabled: false, autoRefreshCountdown: 3, lastUpdated: null })
    await flushPromises()
    expect(noAuto.text()).not.toContain('admin.ops.autoRefreshRemaining')
  })

  it('clears incompatible groups, handles group load failure and reacts to realtime settings and countdown', async () => {
    expectConsoleDiagnostic('error', '[OpsDashboardHeader] Failed to load groups')
    expectConsoleDiagnostic('error', '[OpsDashboardHeader] Failed to load realtime traffic summary')
    getGroups.mockRejectedValueOnce(new Error('groups down'))
    const wrapper = mountHeader({ platform: 'openai', groupId: 2 })
    await flushPromises()
    const vm = wrapper.vm as View
    expect(vm.groups).toEqual([])
    expect(vm.groupOptions).toEqual([{ value: null, label: 'common.all' }])

    const reactiveWrapper = mountHeader({ platform: 'claude', groupId: 2 })
    await flushPromises()
    const reactiveVm = reactiveWrapper.vm as View
    expect(reactiveVm.groupOptions).toEqual([
      { value: null, label: 'common.all' },
      { value: 2, label: 'Claude' },
    ])
    await reactiveWrapper.setProps({ platform: 'openai' })
    await nextTick()
    expect(reactiveWrapper.emitted('update:group')).toEqual([[null]])

    getRealtimeTrafficSummary.mockClear()
    storeState.instance.enabled = false
    await nextTick()
    expect((reactiveWrapper.vm as View).realtimeTrafficSummary).toMatchObject({ qps: { current: 0, peak: 0, avg: 0 } })
    storeState.instance.enabled = true
    await flushPromises()
    expect(getRealtimeTrafficSummary).toHaveBeenCalled()

    getRealtimeTrafficSummary.mockResolvedValueOnce({ enabled: false, summary: null })
    storeState.instance.enabled = true
    await reactiveWrapper.setProps({ timeRange: '5m' })
    await flushPromises()
    expect(storeState.instance.enabled).toBe(false)
    expect((reactiveWrapper.vm as View).realtimeTrafficSummary).toMatchObject({ qps: { current: 0, peak: 0, avg: 0 } })

    storeState.instance.enabled = true
    await nextTick()
    await flushPromises()
    getRealtimeTrafficSummary.mockClear()
    await reactiveWrapper.setProps({ autoRefreshEnabled: true, autoRefreshCountdown: 5, loading: false })
    await flushPromises()
    expect(getRealtimeTrafficSummary).not.toHaveBeenCalled()
    await reactiveWrapper.setProps({ autoRefreshCountdown: 0 })
    await flushPromises()
    expect(getRealtimeTrafficSummary).toHaveBeenCalledTimes(1)
    await reactiveWrapper.setProps({ autoRefreshCountdown: 1 })
    await reactiveWrapper.setProps({ loading: true, autoRefreshCountdown: 0 })
    await flushPromises()
    expect(getRealtimeTrafficSummary).toHaveBeenCalledTimes(1)
    await reactiveWrapper.setProps({ autoRefreshEnabled: false, loading: false })
    await flushPromises()
    expect(getRealtimeTrafficSummary).toHaveBeenCalledTimes(1)

    getRealtimeTrafficSummary.mockRejectedValueOnce(new Error('offline'))
    await reactiveWrapper.setProps({ autoRefreshEnabled: true, autoRefreshCountdown: 1 })
    await reactiveWrapper.setProps({ autoRefreshCountdown: 0 })
    await flushPromises()
    expect((reactiveWrapper.vm as View).realtimeTrafficSummary).toBeNull()
    expect((reactiveWrapper.vm as View).realtimeTrafficLoading).toBe(false)

    getRealtimeTrafficSummary.mockResolvedValueOnce({
      enabled: true,
      summary: { window: '1min', start_time: '', end_time: '', platform: '', group_id: null, qps: { current: 1, peak: 2, avg: 3 }, tps: { current: 4, peak: 5, avg: 6 } },
    })
    await (reactiveWrapper.vm as View).loadRealtimeTrafficSummary()
    await flushPromises()
    const loadingVm = reactiveWrapper.vm as View
    loadingVm.realtimeTrafficLoading = true
    await loadingVm.loadRealtimeTrafficSummary()
    expect(getRealtimeTrafficSummary).toHaveBeenCalledTimes(3)
    loadingVm.realtimeTrafficLoading = false
  })

  it('evaluates threshold helpers, health scoring, diagnosis and system metric helpers', async () => {
    const thresholds = {
      sla_percent_min: 99,
      ttft_p99_ms_max: 500,
      request_error_rate_percent_max: 5,
      upstream_error_rate_percent_max: 5,
    }
    const wrapper = mountHeader({ thresholds })
    await flushPromises()
    const vm = wrapper.vm as View
    expect(vm.getSLAThresholdLevel(null)).toBe('normal')
    expect(vm.getSLAThresholdLevel(99.05)).toBe('warning')
    expect(vm.getSLAThresholdLevel(99.5)).toBe('normal')
    expect(vm.getSLAThresholdLevel(98.9)).toBe('critical')
    expect(vm.getTTFTThresholdLevel(null)).toBe('normal')
    expect(vm.getTTFTThresholdLevel(399)).toBe('normal')
    expect(vm.getTTFTThresholdLevel(400)).toBe('warning')
    expect(vm.getTTFTThresholdLevel(500)).toBe('critical')
    expect(vm.getRequestErrorRateThresholdLevel(null)).toBe('normal')
    expect(vm.getRequestErrorRateThresholdLevel(3.9)).toBe('normal')
    expect(vm.getRequestErrorRateThresholdLevel(4)).toBe('warning')
    expect(vm.getRequestErrorRateThresholdLevel(5)).toBe('critical')
    expect(vm.getUpstreamErrorRateThresholdLevel(null)).toBe('normal')
    expect(vm.getUpstreamErrorRateThresholdLevel(3.9)).toBe('normal')
    expect(vm.getUpstreamErrorRateThresholdLevel(4)).toBe('warning')
    expect(vm.getUpstreamErrorRateThresholdLevel(5)).toBe('critical')
    expect(vm.getThresholdColorClass('critical')).toContain('red')
    expect(vm.getThresholdColorClass('warning')).toContain('yellow')
    expect(vm.getThresholdColorClass('normal')).toContain('green')
    const noThresholds = mountHeader({ thresholds: null })
    await flushPromises()
    expect((noThresholds.vm as View).getSLAThresholdLevel(99)).toBe('normal')
    expect((noThresholds.vm as View).getTTFTThresholdLevel(500)).toBe('normal')
    expect((noThresholds.vm as View).getRequestErrorRateThresholdLevel(5)).toBe('normal')
    expect((noThresholds.vm as View).getUpstreamErrorRateThresholdLevel(5)).toBe('normal')

    expect(vm.isSystemIdle).toBe(false)
    expect(vm.healthScoreColor).toBe('#10b981')
    expect(vm.healthScoreClass).toBe('text-green-500')
    await wrapper.setProps({ overview: baseOverview({ health_score: 75 }) })
    expect((wrapper.vm as View).healthScoreColor).toBe('#f59e0b')
    expect((wrapper.vm as View).healthScoreClass).toBe('text-yellow-500')
    await wrapper.setProps({ overview: baseOverview({ health_score: 40 }) })
    expect((wrapper.vm as View).healthScoreColor).toBe('#ef4444')
    expect((wrapper.vm as View).healthScoreClass).toBe('text-red-500')
    await wrapper.setProps({ overview: baseOverview({ health_score: undefined }) })
    expect((wrapper.vm as View).healthScoreColor).toBe('#9ca3af')
    expect((wrapper.vm as View).healthScoreClass).toBe('text-gray-400')
    await wrapper.setProps({ overview: baseOverview({ qps: { current: 0, peak: 0, avg: 0 }, error_rate: 0 }) })
    expect((wrapper.vm as View).isSystemIdle).toBe(true)
    expect((wrapper.vm as View).dashOffset).toBe(0)
    expect((wrapper.vm as View).diagnosisReport).toEqual([
      expect.objectContaining({ type: 'info', message: 'admin.ops.diagnosis.idle' }),
    ])
    await wrapper.setProps({ overview: null })
    expect((wrapper.vm as View).diagnosisReport).toEqual([])
    await wrapper.setProps({ overview: baseOverview(), fullscreen: true })
    expect((wrapper.vm as View).circleSize).toBe(140)
    expect((wrapper.vm as View).strokeWidth).toBe(10)

    await wrapper.setProps({
      overview: baseOverview({
        health_score: 50, ttft: { p99_ms: 900 },
        upstream_error_rate: 0.08, error_rate: 0.05, sla: 0.8,
        system_metrics: {
          id: 1, created_at: '', window_minutes: 60,
          db_ok: false, redis_ok: false, cpu_usage_percent: 95, memory_usage_percent: 96,
          db_conn_active: 10, db_conn_idle: 10, db_max_open_conns: 20, db_conn_waiting: 4,
          redis_conn_total: 90, redis_conn_idle: 10, redis_pool_size: 100,
          goroutine_count: 16000, concurrency_queue_depth: 8,
        },
      }),
    })
    const critical = (wrapper.vm as View).diagnosisReport as Array<{ type: string; message: string }>
    expect(critical.map((item) => item.message)).toEqual(expect.arrayContaining([
      'admin.ops.diagnosis.dbDown', 'admin.ops.diagnosis.redisDown',
      'admin.ops.diagnosis.cpuCritical:{"usage":"95.0"}', 'admin.ops.diagnosis.memoryCritical:{"usage":"96.0"}',
      'admin.ops.diagnosis.ttftHigh:{"ttft":"900"}', 'admin.ops.diagnosis.upstreamCritical:{"rate":"8.00"}',
      'admin.ops.diagnosis.errorHigh:{"rate":"5.00"}', 'admin.ops.diagnosis.slaCritical:{"sla":"80.00"}',
      'admin.ops.diagnosis.healthCritical:{"score":50}',
    ]))
    expect((wrapper.vm as View).goroutineStatus).toBe('critical')
    expect((wrapper.vm as View).dbUsagePercent).toBe(100)
    expect((wrapper.vm as View).redisUsagePercent).toBe(90)
    expect((wrapper.vm as View).dbMiddleLabel).toBe('FAIL')
    expect((wrapper.vm as View).redisMiddleLabel).toBe('FAIL')

    await wrapper.setProps({
      fullscreen: false,
      thresholds: null,
      overview: baseOverview({
        health_score: 70, ttft: { p99_ms: 600 }, upstream_error_rate: 0.03, error_rate: 0.01, sla: 0.95,
        system_metrics: {
          id: 1, created_at: '', window_minutes: 60,
          db_ok: true, redis_ok: true, cpu_usage_percent: 85, memory_usage_percent: 88,
          db_conn_active: 35, db_conn_idle: 30, db_max_open_conns: 100,
          redis_conn_total: 80, redis_conn_idle: 20, redis_pool_size: 100,
          goroutine_count: 9000, concurrency_queue_depth: 0,
        },
      }) as never,
    })
    const warning = (wrapper.vm as View).diagnosisReport as Array<{ message: string }>
    expect(warning.map((item) => item.message)).toEqual(expect.arrayContaining([
      'admin.ops.diagnosis.cpuHigh:{"usage":"85.0"}',
      'admin.ops.diagnosis.memoryHigh:{"usage":"88.0"}',
      'admin.ops.diagnosis.ttftHigh:{"ttft":"600"}',
      'admin.ops.diagnosis.upstreamHigh:{"rate":"3.00"}',
      'admin.ops.diagnosis.errorElevated:{"rate":"1.00"}',
      'admin.ops.diagnosis.slaLow:{"sla":"95.00"}',
      'admin.ops.diagnosis.healthLow:{"score":70}',
    ]))
    expect((wrapper.vm as View).goroutineStatus).toBe('warning')
    expect((wrapper.vm as View).dbMiddleLabel).toBe('65%')
    expect((wrapper.vm as View).redisMiddleLabel).toBe('80%')
    expect((wrapper.vm as View).dbMiddleClass).toContain('emerald')
    expect((wrapper.vm as View).redisMiddleClass).toContain('yellow')

    const healthy = mountHeader({ overview: baseOverview({ health_score: 95, error_rate: 0.001 }) })
    await flushPromises()
    const healthyVm = healthy.vm as View
    expect(healthyVm.diagnosisReport).toEqual([
      expect.objectContaining({ type: 'info', message: 'admin.ops.diagnosis.healthy' }),
    ])
    expect(healthyVm.goroutineStatus).toBe('ok')
    expect(healthyVm.redisMiddleLabel).toBe('30%')
    expect(healthyVm.dbMiddleLabel).toBe('50%')
    expect(healthyVm.dbMiddleClass).toContain('emerald')
    expect(healthyVm.redisMiddleClass).toContain('emerald')

    await healthy.setProps({
      overview: baseOverview({
        system_metrics: { id: 1, created_at: '', window_minutes: 1 },
        job_heartbeats: [
          null as never,
          { job_name: 'warn', updated_at: 'bad', last_error_at: '2026-12-18T02:00:00Z', last_success_at: '2026-12-18T01:00:00Z', last_error: 'failed', last_result: null },
        ],
      }),
    })
    const warnVm = healthy.vm as View
    expect(warnVm.cpuPercentValue).toBeNull()
    expect(warnVm.memPercentValue).toBeNull()
    expect(warnVm.dbMiddleLabel).toBe('admin.ops.noData')
    expect(warnVm.redisMiddleLabel).toBe('admin.ops.noData')
    expect(warnVm.goroutineStatus).toBe('unknown')
    expect(warnVm.jobsStatus).toBe('warn')
    expect(warnVm.jobsWarnCount).toBe(1)
    expect(warnVm.formatTimeShort(null)).toBe('-')
    expect(warnVm.formatTimeShort('bad')).toBe('-')
    expect(warnVm.formatTimeShort('2026-12-18T00:00:00Z')).not.toBe('-')
    expect(warnVm.jobsStatusLabel).toBe('common.warning')
    expect(warnVm.jobsStatusClass).toContain('yellow')
    expect(warnVm.goroutineStatusLabel).toBe('admin.ops.noData')

    await healthy.setProps({ overview: baseOverview({ job_heartbeats: [] }) })
    expect((healthy.vm as View).jobsStatus).toBe('unknown')
    await healthy.setProps({ overview: baseOverview({ job_heartbeats: [null as never] }) })
    expect((healthy.vm as View).jobsStatus).toBe('ok')
    expect((healthy.vm as View).jobsWarnCount).toBe(0)
    await healthy.setProps({ overview: baseOverview({ system_metrics: { id: 1, created_at: '', window_minutes: 1, db_ok: true, redis_ok: true } }) })
    expect((healthy.vm as View).dbMiddleLabel).toBe('admin.ops.ok')
    expect((healthy.vm as View).redisMiddleLabel).toBe('admin.ops.ok')
    expect((healthy.vm as View).dbMiddleClass).toContain('emerald')
    expect((healthy.vm as View).redisMiddleClass).toContain('emerald')
    await healthy.setProps({ overview: baseOverview({ system_metrics: { id: 1, created_at: '', window_minutes: 1, db_conn_active: 1, db_conn_idle: 1, db_max_open_conns: 0, redis_conn_total: 1, redis_conn_idle: 0, redis_pool_size: 0 } }) })
    expect((healthy.vm as View).dbUsagePercent).toBeNull()
    expect((healthy.vm as View).redisUsagePercent).toBeNull()
    expect((healthy.vm as View).dbMiddleLabel).toBe('admin.ops.noData')
    expect((healthy.vm as View).redisMiddleLabel).toBe('admin.ops.noData')

    await healthy.setProps({ overview: baseOverview({ system_metrics: { id: 1, created_at: '', window_minutes: 1, cpu_usage_percent: 97, memory_usage_percent: 97, db_conn_active: 95, db_conn_idle: 5, db_max_open_conns: 100, redis_conn_total: 95, redis_conn_idle: 5, redis_pool_size: 100, goroutine_count: 9000 } }) })
    expect((healthy.vm as View).cpuPercentClass).toContain('rose')
    expect((healthy.vm as View).memPercentClass).toContain('rose')
    expect((healthy.vm as View).dbMiddleLabel).toBe('100%')
    expect((healthy.vm as View).dbMiddleClass).toContain('rose')
    expect((healthy.vm as View).redisMiddleClass).toContain('rose')
  })

  it('renders overview metrics, system health, jobs and custom dialogs for healthy and degraded payloads', async () => {
    const wrapper = mountHeader({ thresholds: { sla_percent_min: 99, ttft_p99_ms_max: 500, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5 } })
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('admin.ops.title')
    expect(text).toContain('admin.ops.ready')
    expect(text).not.toContain('admin.ops.autoRefreshRemaining')
    expect(text).toContain('admin.ops.current')
    expect(text).toContain('12.3')
    expect(text).toContain('45.6')
    expect(text).toContain('20.2')
    expect(text).toContain('80.8')
    expect(text).toContain('13.3')
    expect(text).toContain('50.5')
    expect(text).toContain('admin.ops.sla')
    expect(text).toContain('99.000%')
    expect(text).toContain('1.00%')
    expect(text).toContain('0.10%')
    expect(text).toContain('admin.ops.jobs')
    expect(wrapper.find('[data-testid="ops-health-card"]').exists()).toBe(true)

    const wrapperVm = wrapper.vm as View
    wrapperVm.openJobsDetails()
    await nextTick()
    expect(wrapper.find('.base-dialog').exists()).toBe(true)
    expect(wrapper.text()).toContain('aggregate')
    expect(wrapper.text()).toContain('120ms')
    expect(wrapper.text()).toContain('admin.ops.ok')

    await wrapper.findAll('select.select-stub')[2].setValue('custom')
    await nextTick()
    expect(wrapper.findAll('.base-dialog')).toHaveLength(2)
    await wrapper.findAll('input.datetime-stub')[0].setValue('2026-12-18T01:00:00')
    await wrapper.findAll('input.datetime-stub')[1].setValue('2026-12-18T02:00:00')
    await wrapper.findAll('button').find((button) => button.text() === 'common.confirm')!.trigger('click')
    expect(wrapper.emitted('update:customTimeRange')).toHaveLength(1)

    const idle = mountHeader({ overview: baseOverview({ qps: { current: 0, peak: 0, avg: 0 }, error_rate: 0, health_score: undefined, sla: 0, request_count_sla: 0, upstream_error_rate: 0, ttft: {}, duration: {}, output_tps: null, system_metrics: null, job_heartbeats: [null as never] }) })
    await flushPromises()
    expect(idle.text()).toContain('admin.ops.idleStatus')
    expect(idle.text()).toContain('admin.ops.diagnosis.idle')
    expect(idle.text()).toContain('admin.ops.noData')

    await idle.setProps({
      overview: baseOverview({
        qps: { current: 0, peak: 0, avg: 0 },
        sla: 0.95, error_rate: 0.01, upstream_error_rate: 0.03, health_score: 70,
        ttft: { p99_ms: 600 },
        system_metrics: {
          id: 1, created_at: '', window_minutes: 60, cpu_usage_percent: 85, memory_usage_percent: 88,
          memory_used_mb: 1024, memory_total_mb: 4096, db_ok: true, redis_ok: true,
          db_conn_active: 35, db_conn_idle: 30, db_max_open_conns: 100, db_conn_waiting: 5,
          redis_conn_total: 80, redis_conn_idle: 20, redis_pool_size: 100,
          goroutine_count: 9000, concurrency_queue_depth: 3,
        },
        job_heartbeats: [
          { job_name: 'failing', updated_at: '2026-12-18T00:00:00Z', last_error_at: '2026-12-18T02:00:00Z', last_success_at: '2026-12-18T01:00:00Z', last_error: 'boom', last_result: null, last_duration_ms: null },
        ],
      }),
    })
    await nextTick()
    ;(idle.vm as View).openJobsDetails()
    await nextTick()
    const degradedText = idle.text()
    expect(degradedText).toContain('admin.ops.riskyStatus')
    expect(degradedText).toContain('admin.ops.diagnosis.cpuHigh')
    expect(degradedText).toContain('admin.ops.diagnosis.slaLow')
    expect(degradedText).toContain('boom')
    expect(degradedText).toContain('common.warning')
    expect(degradedText).toContain('admin.ops.lastError')
    expect(degradedText).toContain('admin.ops.result')
  })
})
