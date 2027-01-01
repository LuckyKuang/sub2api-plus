import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsDashboardHeader from '../OpsDashboardHeader'
import type { OpsDashboardOverview } from '@/api/admin/ops'

const api = vi.hoisted(() => ({ groups: vi.fn(), realtime: vi.fn(), disableRealtime: vi.fn() }))
const settings = { opsRealtimeMonitoringEnabled: true, setOpsRealtimeMonitoringEnabledLocal: api.disableRealtime }
vi.mock('@/api/admin', () => ({ adminAPI: { groups: { getAll: api.groups } } }))
vi.mock('@/api/admin/ops', () => ({ default: { getRealtimeTrafficSummary: api.realtime }, opsAPI: { getRealtimeTrafficSummary: api.realtime } }))
vi.mock('@/stores/adminSettings', () => {
  const useAdminSettingsStore = Object.assign((selector?: (state: typeof settings) => unknown) => selector ? selector(settings) : settings, { getState: () => settings })
  return { useAdminSettingsStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string; count?: unknown }) => key === 'admin.ops.outputTpsSamples' ? `${key}:${options?.count}` : options?.defaultValue ?? key }) }))
vi.mock('i18next', () => ({ default: { t: (key: string, options?: { count?: unknown }) => key === 'admin.ops.outputTpsSamples' ? `${key}:${options?.count}` : key, resolvedLanguage: 'en', language: 'en', exists: () => true, getResource: () => undefined } }))

const richOverview: OpsDashboardOverview = {
  start_time: '', end_time: '', platform: '', health_score: 88,
  success_count: 900, error_count_total: 100, business_limited_count: 4, error_count_sla: 50,
  request_count_total: 1000, request_count_sla: 950, token_consumed: 12345,
  sla: 0.9405, error_rate: 0.02, upstream_error_rate: 0.045,
  upstream_error_count_excl_429_529: 12, upstream_429_count: 3, upstream_529_count: 4,
  qps: { current: 2, peak: 8, avg: 3.5 }, tps: { current: 5, peak: 20, avg: 9 },
  output_tps: { p5: 1.5, p10: 2.5, p50: 12.5, avg: null, sample_count: 100 },
  duration: { p50_ms: 100, p90_ms: 200, p95_ms: 300, p99_ms: 500, avg_ms: 120, max_ms: 900 },
  ttft: { p50_ms: 100, p90_ms: 500, p95_ms: 900, p99_ms: 1200, avg_ms: 200, max_ms: 2000 },
  system_metrics: {
    id: 1, created_at: '2026-12-17T00:00:00Z', window_minutes: 5,
    cpu_usage_percent: 91.5, memory_usage_percent: 86.2, memory_used_mb: 2048, memory_total_mb: 4096,
    db_ok: true, redis_ok: true, db_conn_active: 8, db_conn_idle: 2, db_conn_waiting: 1, db_max_open_conns: 100,
    redis_conn_total: 7, redis_conn_idle: 2, redis_pool_size: 10, goroutine_count: 9000, concurrency_queue_depth: 3,
  },
  job_heartbeats: [
    { job_name: 'ok-job', updated_at: 'not-a-date', last_duration_ms: 25, last_result: 'done', last_error: null, last_error_at: '2026-01-01T00:00:00Z', last_success_at: '2026-01-02T00:00:00Z' },
    { job_name: 'warn-job', updated_at: '2026-01-03T00:00:00Z', last_error: 'job failed', last_error_at: '2026-01-03T00:00:00Z', last_success_at: '2026-01-02T00:00:00Z', last_duration_ms: null },
    { job_name: 'new-job', updated_at: '2026-01-03T00:00:00Z', last_error_at: '2026-01-03T00:00:00Z', last_success_at: null },
  ],
}
const baseProps = { platform: '', groupId: null, timeRange: '1h', queryMode: 'auto', loading: false, lastUpdated: new Date('2026-12-17T10:00:00Z') }

function overview(overrides: Partial<OpsDashboardOverview> = {}): OpsDashboardOverview {
  return { ...richOverview, ...overrides }
}
function renderHeader(props: Record<string, unknown> = {}) {
  return render(<OpsDashboardHeader {...baseProps} overview={richOverview} {...props} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  settings.opsRealtimeMonitoringEnabled = true
  api.groups.mockResolvedValue([{ id: 2, name: 'OpenAI group', platform: 'openai' }, { id: 3, name: 'Claude group', platform: 'anthropic' }])
  api.realtime.mockResolvedValue({ enabled: true, summary: { window: '1min', start_time: '', end_time: '', platform: '', group_id: null, qps: { current: 7.25, peak: 8, avg: 6 }, tps: { current: 12.5, peak: 14, avg: 10 } } })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('OpsDashboardHeader metrics, thresholds and dialogs', () => {
  // Success: rich metrics render health, throughput, resource diagnostics and all detail callbacks.
  it('renders rich diagnostics, threshold states and dispatches every overview detail action', async () => {
    const openDetails = vi.fn(); const openErrors = vi.fn()
    renderHeader({ thresholds: { sla_percent_min: 95, ttft_p99_ms_max: 1000, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5 }, onOpenRequestDetails: openDetails, onOpenErrorDetails: openErrors })
    expect(screen.getByText('admin.ops.diagnosis.cpuCritical')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.memoryHigh')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.ttftHigh')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.upstreamHigh')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.errorElevated')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.slaLow')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.healthLow')).toBeInTheDocument()
    expect(screen.getByText('91.5%')).toBeInTheDocument()
    expect(screen.getByText('86.2%')).toBeInTheDocument()
    expect(screen.getByText('10%')).toBeInTheDocument()
    expect(screen.getByText('70%')).toBeInTheDocument()
    expect(screen.getAllByText('common.warning').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByTestId('output-tps-p50')).toHaveTextContent('12.5')
    expect(screen.getByTestId('output-tps-avg')).toHaveTextContent('—')

    const details = screen.getAllByRole('button', { name: 'admin.ops.requestDetails.details' })
    expect(details).toHaveLength(7)
    await act(async () => { fireEvent.click(details[0]!) })
    const jobsDialog = await screen.findByRole('dialog', { name: 'admin.ops.jobs' })
    expect(within(jobsDialog).getByText('warn-job')).toBeInTheDocument()
    expect(within(jobsDialog).getByText('25ms')).toBeInTheDocument()
    expect(within(jobsDialog).getByText('job failed')).toBeInTheDocument()
    expect(within(jobsDialog).getAllByText('-').length).toBeGreaterThanOrEqual(1)
    await act(async () => { fireEvent.click(within(jobsDialog).getByRole('button', { name: 'Close modal' })) })

    for (const index of [1, 2, 3, 4]) {
      await act(async () => { fireEvent.click(details[index]!) })
    }
    expect(openDetails.mock.calls.map((call) => call[0])).toEqual([
      { title: 'admin.ops.requestDetails.title' },
      { title: 'admin.ops.requestDetails.title', kind: 'error' },
      { title: 'admin.ops.latencyDuration', sort: 'duration_desc' },
      { title: 'admin.ops.ttftLabel', kind: 'success', sort: 'ttft_desc' },
    ])
    await act(async () => { fireEvent.click(details[5]!) })
    await act(async () => { fireEvent.click(details[6]!) })
    expect(openErrors.mock.calls.map((call) => call[0])).toEqual(['request', 'upstream'])
  })

  // Boundary: alternate resource thresholds, null metrics, critical rates and empty job data render safely.
  it('renders critical and empty metric boundaries without breaking the layout', () => {
    const critical = overview({
      health_score: 45,
      sla: 0.89, error_rate: 0.06, upstream_error_rate: 0.08, request_count_sla: 100,
      ttft: { p99_ms: 800 }, duration: {},
      output_tps: null,
      system_metrics: {
        id: 1, created_at: '', window_minutes: 5,
        cpu_usage_percent: 85, memory_usage_percent: 95, memory_used_mb: null, memory_total_mb: 4096,
        db_ok: true, redis_ok: true, db_conn_active: 95, db_conn_idle: 0, db_max_open_conns: 100,
        redis_conn_total: 95, redis_conn_idle: 0, redis_pool_size: 100, goroutine_count: 20000,
      },
      job_heartbeats: [],
      thresholds: {
        sla_percent_min: 95, ttft_p99_ms_max: 1000, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5,
      } as never,
    })
    const first = renderHeader({ overview: critical, thresholds: { sla_percent_min: 95, ttft_p99_ms_max: 1000, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5 } })
    expect(screen.getByText('admin.ops.diagnosis.cpuHigh')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.memoryCritical')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.upstreamCritical')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.errorHigh')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.slaCritical')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.healthCritical')).toBeInTheDocument()
    expect(screen.getAllByText('95%').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('common.critical')).toBeInTheDocument()
    expect(screen.getByTestId('output-tps-p50')).toHaveTextContent('—')
    first.unmount()

    const second = renderHeader({
      overview: overview({
        health_score: undefined,
        request_count_sla: 0,
        error_rate: 0, upstream_error_rate: 0,
        system_metrics: { id: 1, created_at: '', window_minutes: 5, db_ok: false, redis_ok: false, cpu_usage_percent: 70, memory_usage_percent: 50, db_conn_active: 80, db_conn_idle: 0, db_max_open_conns: 100, redis_conn_total: 60, redis_conn_idle: 0, redis_pool_size: 100, goroutine_count: 500 },
        job_heartbeats: null,
      }),
      thresholds: { sla_percent_min: 95, ttft_p99_ms_max: 1000, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5 },
    })
    expect(screen.getByText('admin.ops.diagnosis.dbDown')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.diagnosis.redisDown')).toBeInTheDocument()
    expect(screen.getAllByText('FAIL').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('admin.ops.ok')).toBeInTheDocument()
    expect(screen.queryByText('admin.ops.diagnosis.healthCritical')).not.toBeInTheDocument()
    expect(screen.queryByText('admin.ops.diagnosis.healthLow')).not.toBeInTheDocument()
    second.unmount()

    renderHeader({
      overview: overview({
        health_score: 99, sla: 0.99, error_rate: 0, upstream_error_rate: 0, ttft: {},
        system_metrics: { id: 1, created_at: '', window_minutes: 5, db_ok: true, redis_ok: true, db_conn_active: 75, db_conn_idle: 0, db_max_open_conns: 100, db_conn_waiting: 0, redis_conn_total: 65, redis_conn_idle: 0, redis_pool_size: 100, goroutine_count: 100 },
      }),
      thresholds: { sla_percent_min: 95, ttft_p99_ms_max: 1000, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5 },
    })
    expect(screen.getByText('admin.ops.diagnosis.healthy')).toBeInTheDocument()
    expect(screen.getByText('75%', { selector: 'div.font-black' })).toBeInTheDocument()
    expect(screen.getByText('65%', { selector: 'div.font-black' })).toBeInTheDocument()
    expect(screen.getByText('admin.ops.healthyStatus')).toBeInTheDocument()
  })
})

describe('OpsDashboardHeader controls and layout modes', () => {
  // Success: filter controls and toolbar actions emit their owning events; realtime windows reload.
  it('emits platform, group, range, toolbar actions and realtime window changes', async () => {
    const onPlatform = vi.fn(); const onGroup = vi.fn(); const onRange = vi.fn(); const onRefresh = vi.fn()
    const onAlertRules = vi.fn(); const onSettings = vi.fn(); const onFullscreen = vi.fn()
    renderHeader({ platform: 'openai', groupId: 2, onUpdatePlatform: onPlatform, onUpdateGroup: onGroup, onUpdateTimeRange: onRange, onRefresh, onOpenAlertRules: onAlertRules, onOpenSettings: onSettings, onEnterFullscreen: onFullscreen })
    await waitFor(() => expect(api.groups).toHaveBeenCalled())
    const combos = screen.getAllByRole('combobox')
    await act(async () => { fireEvent.click(combos[0]!) })
    const options = await screen.findAllByRole('option')
    await act(async () => { fireEvent.click(options[1]!) })
    expect(onPlatform).toHaveBeenCalledWith(expect.any(String))
    const fresh = screen.getAllByRole('combobox')
    await act(async () => { fireEvent.click(fresh[1]!) })
    await act(async () => { fireEvent.click(await screen.findByRole('option', { name: 'OpenAI group' })) })
    expect(onGroup).toHaveBeenLastCalledWith(2)
    await act(async () => { fireEvent.click(screen.getAllByRole('combobox')[1]!) })
    await act(async () => { fireEvent.click(await screen.findByRole('option', { name: 'common.all' })) })
    expect(onGroup).toHaveBeenLastCalledWith(null)
    await act(async () => { fireEvent.click(screen.getAllByRole('combobox')[2]!) })
    await act(async () => { fireEvent.click(await screen.findByRole('option', { name: 'admin.ops.timeRange.30m' })) })
    expect(onRange).toHaveBeenCalledWith('30m')
    await act(async () => { fireEvent.click(screen.getByTitle('admin.ops.alertRules.title')) })
    await act(async () => { fireEvent.click(screen.getByTitle('admin.ops.settings.title')) })
    await act(async () => { fireEvent.click(screen.getByTitle('admin.ops.fullscreen.enter')) })
    expect(onAlertRules).toHaveBeenCalledTimes(1)
    expect(onSettings).toHaveBeenCalledTimes(1)
    expect(onFullscreen).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('output-tps-samples')).toHaveTextContent('admin.ops.outputTpsSamples:100')
    await act(async () => { fireEvent.click(screen.getByTitle('common.refresh')) })
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1))
    expect(api.realtime.mock.calls.length).toBeGreaterThanOrEqual(2)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '5min' })) })
    await waitFor(() => expect(api.realtime).toHaveBeenLastCalledWith('5min', 'openai', 2))
  })

  // Boundary: fullscreen hides toolbar/detail controls, workspace and showOverview change layout, slots render.
  it('supports fullscreen, workspace, hidden overview, custom range labels and slots', async () => {
    const first = renderHeader({ fullscreen: true, workspace: true, showOverview: false, navigation: <div>nav-slot</div>, children: <div>child-slot</div>, panels: <div>panel-slot</div>, lastUpdated: null, autoRefreshEnabled: true, autoRefreshCountdown: 12, timeRange: 'custom', customStartTime: '2026-12-17T09:00:00Z', customEndTime: '2026-12-17T10:00:00Z' })
    expect(screen.queryByTitle('admin.ops.alertRules.title')).not.toBeInTheDocument()
    expect(screen.queryByTitle('admin.ops.settings.title')).not.toBeInTheDocument()
    expect(screen.queryByTitle('admin.ops.fullscreen.enter')).not.toBeInTheDocument()
    expect(screen.getByText('nav-slot')).toBeInTheDocument()
    expect(screen.getByText('child-slot')).toBeInTheDocument()
    expect(screen.getByText('panel-slot')).toBeInTheDocument()
    expect(screen.getByTestId('ops-panel-overview')).toHaveStyle({ display: 'none' })
    expect(document.querySelector('.workspace-body')).toBeInTheDocument()
    first.unmount()

    const second = renderHeader({ timeRange: 'custom', customStartTime: 'not-a-date', customEndTime: '2026-12-17T10:00:00Z', lastUpdated: null, autoRefreshEnabled: true, autoRefreshCountdown: 12 })
    expect(screen.getByText(/common\.unknown/)).toBeInTheDocument()
    expect(screen.getByText('admin.ops.autoRefreshRemaining')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getAllByRole('combobox')[2]!) })
    expect((await screen.findByRole('option', { name: /admin\.ops\.timeRange\.custom \(/ })).textContent).toContain('admin.ops.timeRange.custom (')
    second.unmount()

    renderHeader({ timeRange: '5m', loading: true })
    expect(screen.getByText('admin.ops.loadingText')).toBeInTheDocument()
    expect(screen.getByTestId('ops-refresh')).toBeDisabled()
    expect(console.error).not.toHaveBeenCalled()
  })

  // Boundary: disabled upstream realtime response disables monitoring; failures reset to zero and countdown triggers refresh.
  it('handles disabled and failed realtime summaries plus auto-refresh countdown boundaries', async () => {
    api.realtime.mockResolvedValueOnce({ enabled: false, summary: null })
    const first = renderHeader()
    await waitFor(() => expect(api.disableRealtime).toHaveBeenCalledWith(false))
    expect(screen.getAllByText('0.0').length).toBeGreaterThanOrEqual(2)
    first.unmount()

    api.disableRealtime.mockClear()
    api.realtime.mockRejectedValueOnce(new Error('realtime offline'))
    const second = renderHeader()
    await waitFor(() => expect(console.error).toHaveBeenCalledWith('[OpsDashboardHeader] Failed to load realtime traffic summary', expect.any(Error)))
    expect(screen.getAllByText('0.0').length).toBeGreaterThanOrEqual(2)
    second.unmount()

    api.realtime.mockClear()
    api.realtime.mockResolvedValue({ enabled: true, summary: { window: '1min', start_time: '', end_time: '', platform: '', group_id: null, qps: { current: 7.25, peak: 8, avg: 6 }, tps: { current: 12.5, peak: 14, avg: 10 } } })
    const view = renderHeader({ autoRefreshEnabled: true, autoRefreshCountdown: 5 })
    await waitFor(() => expect(api.realtime).toHaveBeenCalledTimes(1))
    view.rerender(<OpsDashboardHeader {...baseProps} overview={richOverview} autoRefreshEnabled autoRefreshCountdown={0} />)
    await waitFor(() => expect(api.realtime).toHaveBeenCalledTimes(2))
    expect(screen.getByText('7.3')).toBeInTheDocument()
  })

  // Output TPS: per-request percentiles and samples stay separate from the traffic TPS card.
  it('shows per-request P50, slower-tail percentiles and sample count separately from traffic TPS', () => {
    const view = renderHeader({
      overview: overview({
        tps: { current: 242.7, peak: 242.7, avg: 242.7 },
        output_tps: { p5: 2.35, p10: 3.7, p50: 55, avg: 277.75, sample_count: 4 },
      }),
    })
    const card = screen.getByTestId('output-tps-card')
    expect(within(card).getByTestId('output-tps-p50')).toHaveTextContent('55')
    expect(within(card).getByTestId('output-tps-p5')).toHaveTextContent('2.4')
    expect(within(card).getByTestId('output-tps-p10')).toHaveTextContent('3.7')
    expect(within(card).getByTestId('output-tps-avg')).toHaveTextContent('278')
    expect(card).toHaveTextContent('admin.ops.outputTpsSamples:4')
    expect(card).toHaveTextContent('tok/s (P50)')
    expect(card).not.toHaveTextContent('242.7')
    view.rerender(<OpsDashboardHeader {...baseProps} overview={overview({
      fullscreen: true,
      output_tps: { p5: 0.01, p10: 0.02, p50: 0.04, avg: 0.05, sample_count: 1 },
    } as Partial<OpsDashboardOverview>)} fullscreen />)
    expect(screen.getByTestId('output-tps-p50')).toHaveTextContent('0.04')
    expect(screen.getByTestId('output-tps-samples')).toHaveTextContent('admin.ops.outputTpsSamples:1')
  })

  // Boundary: missing output TPS snapshots render unavailable values instead of zero.
  it.each([
    undefined,
    null,
    { p5: null, p10: null, p50: null, avg: null, sample_count: 0 },
  ])('shows missing output TPS as unavailable, not zero: %s', outputTps => {
    renderHeader({ overview: overview({ output_tps: outputTps as OpsDashboardOverview['output_tps'] }) })
    for (const metric of ['p5', 'p10', 'p50', 'avg']) {
      expect(screen.getByTestId(`output-tps-${metric}`)).toHaveTextContent('—')
    }
    expect(screen.getByTestId('output-tps-samples')).toHaveTextContent(outputTps == null ? 'admin.ops.outputTpsSamples:—' : 'admin.ops.outputTpsSamples:0')
  })

  // Layout: the six system health cards sit inside the left column under the overview card.
  it('embeds the 6 system health cards inside the left column under the overview card', () => {
    renderHeader()
    const overviewCard = screen.getByTestId('ops-overview-card')
    const systemGrid = screen.getByTestId('ops-system-health-grid')
    expect(overviewCard.parentElement).toBe(systemGrid.parentElement)
    expect(systemGrid.querySelectorAll('.surface-subcard')).toHaveLength(6)
  })

  // Layout: workspace toolbar mirrors the admin Usage query card in two rows without
  // reordering the platform, group and time-range controls for keyboard/assistive tech.
  it('renders the workspace toolbar as a usage-style query card with stable filter order', async () => {
    renderHeader({ workspace: true, navigation: <div data-testid="ops-nav-slot">nav-slot</div> })
    const toolbar = screen.getByTestId('ops-toolbar')
    expect(toolbar).toHaveClass('ops-workspace-header')
    expect(within(toolbar).getByTestId('ops-nav-slot')).toBeInTheDocument()
    expect(within(toolbar).getByText('admin.ops.toolbar.platform')).toBeInTheDocument()
    expect(within(toolbar).getByText('admin.ops.toolbar.group')).toBeInTheDocument()
    expect(within(toolbar).getByText('admin.ops.toolbar.timeRange:')).toBeInTheDocument()
    expect(screen.getAllByRole('combobox').map(element => element.id)).toEqual([
      'ops-platform-filter',
      'ops-group-filter',
      'ops-time-range-filter',
    ])
    expect(within(toolbar).getByTestId('ops-refresh')).toBeInTheDocument()
    expect(within(toolbar).getByTitle('admin.ops.alertRules.title')).toBeInTheDocument()
    expect(within(toolbar).getByTitle('admin.ops.settings.title')).toBeInTheDocument()
    expect(within(toolbar).getByTitle('admin.ops.fullscreen.enter')).toBeInTheDocument()
    await waitFor(() => expect(api.groups).toHaveBeenCalled())
  })
})
