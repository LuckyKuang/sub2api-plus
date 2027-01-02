import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsDashboardView from '../OpsDashboardView'
import { deferred } from '@/features/user/__tests__/helpers'

// Requirement: disabled Ops redirects without reads; deep links scope the first fetch; obsolete
// snapshots are ignored; only one detail dialog is visible and back restores its source list.
const api = vi.hoisted(() => ({
  snapshot: vi.fn(), overview: vi.fn(), throughput: vi.fn(), errorTrend: vi.fn(), latency: vi.fn(), distribution: vi.fn(), advanced: vi.fn(), thresholds: vi.fn(),
}))
const runtime = vi.hoisted(() => ({
  replace: vi.fn(), fetch: vi.fn(), enabled: true, realtime: false,
}))
const notices = vi.hoisted(() => ({ showError: vi.fn() }))
const routeStore = vi.hoisted(() => {
  const state = { query: {} as Record<string, string>, listeners: new Set<() => void>() }
  return {
    set(query: Record<string, string>) { state.query = query; state.listeners.forEach(listener => listener()) },
    subscribe(listener: () => void) { state.listeners.add(listener); return () => { state.listeners.delete(listener) } },
    get() { return state.query },
  }
})
vi.mock('@/api/admin/ops', () => ({ default: {
  getDashboardSnapshotV2: api.snapshot, getDashboardOverview: api.overview, getThroughputTrend: api.throughput,
  getErrorTrend: api.errorTrend, getLatencyHistogram: api.latency, getErrorDistribution: api.distribution,
  getAdvancedSettings: api.advanced, getMetricThresholds: api.thresholds,
}, opsAPI: {
  getDashboardSnapshotV2: api.snapshot, getDashboardOverview: api.overview, getThroughputTrend: api.throughput,
  getErrorTrend: api.errorTrend, getLatencyHistogram: api.latency, getErrorDistribution: api.distribution,
  getAdvancedSettings: api.advanced, getMetricThresholds: api.thresholds,
} }))
vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  const React = await import('react')
  return {
    ...actual,
    useLocation: () => {
      const query = React.useSyncExternalStore(routeStore.subscribe, routeStore.get, routeStore.get)
      const search = new URLSearchParams(query).toString()
      return { pathname: '/admin/ops', search: search ? `?${search}` : '', hash: '', state: null, key: 'default' }
    },
    useNavigate: () => runtime.replace,
  }
})
vi.mock('@/stores/adminSettings', () => {
  const state = () => ({ opsMonitoringEnabled: runtime.enabled, opsQueryModeDefault: 'auto', fetch: runtime.fetch })
  const useAdminSettingsStore = Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), { getState: state })
  return { useAdminSettingsStore }
})
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/views/admin/ops/components/OpsDashboardSkeleton', () => ({ default: () => <div>dashboard skeleton</div> }))
vi.mock('@/views/admin/ops/components/OpsDashboardHeader', () => ({ default: (props: { loading: boolean; overview?: { health_score?: number }; onRefresh: () => void; onOpenRequestDetails: (preset?: Record<string, unknown>) => void; onOpenErrorDetails: (kind: string) => void; onUpdatePlatform: (v: unknown) => void; onUpdateTimeRange: (v: unknown) => void; onUpdateGroup: (v: unknown) => void; onUpdateQueryMode: (v: unknown) => void; onUpdateCustomTimeRange: (start: string, end: string) => void; onOpenSettings: () => void; onOpenAlertRules: () => void; onEnterFullscreen: () => void; onExitFullscreen: () => void; children?: React.ReactNode; navigation?: React.ReactNode; panels?: React.ReactNode }) => <div data-testid="dashboard-header">
  <div>header loading:{String(props.loading)} health:{props.overview?.health_score ?? 'none'}</div>
  <button onClick={props.onRefresh}>refresh dashboard</button>
  <button onClick={() => props.onOpenRequestDetails({ title: 'Requests', sort: 'ttft_desc' })}>open request list</button>
  <button onClick={() => props.onOpenErrorDetails('upstream')}>open upstream errors</button>
  <button onClick={() => props.onUpdatePlatform('openai')}>platform openai</button>
  <button onClick={() => props.onUpdatePlatform(null)}>platform null</button>
  <button onClick={() => props.onUpdateTimeRange('6h')}>time 6h</button>
  <button onClick={() => props.onUpdateTimeRange('bad')}>time bad</button>
  <button onClick={() => props.onUpdateTimeRange(null)}>time null</button>
  <button onClick={() => props.onUpdateTimeRange('custom')}>time custom</button>
  <button onClick={() => props.onUpdateCustomTimeRange('2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z')}>custom range</button>
  <button onClick={() => props.onUpdateGroup(7)}>group 7</button>
  <button onClick={() => props.onUpdateGroup(null)}>group null</button>
  <button onClick={() => props.onUpdateGroup(0)}>group zero</button>
  <button onClick={() => props.onUpdateGroup('9')}>group nine</button>
  <button onClick={() => props.onUpdateGroup('bad')}>group bad</button>
  <button onClick={() => props.onUpdateQueryMode('raw')}>mode raw</button>
  <button onClick={() => props.onUpdateQueryMode('bad')}>mode bad</button>
  <button onClick={() => props.onUpdateQueryMode(null)}>mode null</button>
  <button onClick={props.onOpenSettings}>open settings</button>
  <button onClick={props.onOpenAlertRules}>open alert rules</button>
  <button onClick={props.onEnterFullscreen}>enter fullscreen</button>
  <button onClick={props.onExitFullscreen}>exit fullscreen</button>
  {props.navigation}{props.panels}{props.children}
</div> }))
vi.mock('@/views/admin/ops/components/OpsConcurrencyCard', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsSwitchRateTrendChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsThroughputTrendChart', () => ({ default: (props: { onSelectPlatform: (value: string) => void; onSelectGroup: (value: number) => void; onOpenDetails: (preset: Record<string, unknown>) => void }) => <div>
  <button onClick={() => props.onSelectPlatform('anthropic')}>throughput platform</button>
  <button onClick={() => props.onSelectPlatform('')}>throughput platform empty</button>
  <button onClick={() => props.onSelectGroup(5)}>throughput group</button>
  <button onClick={() => props.onSelectGroup(0)}>throughput group zero</button>
  <button onClick={() => props.onSelectGroup(Number.NaN)}>throughput group nan</button>
  <button onClick={() => props.onOpenDetails({ title: '', kind: 'error', sort: 'duration_desc' })}>throughput details</button>
</div> }))
vi.mock('@/views/admin/ops/components/OpsLatencyChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsErrorDistributionChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsErrorTrendChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsOpenAITokenStatsCard', () => ({ default: () => <div data-testid="openai-token-stats" /> }))
vi.mock('@/views/admin/ops/components/OpsAlertEventsCard', () => ({ default: () => <div data-testid="alert-events-card" /> }))
vi.mock('@/views/admin/ops/components/OpsSystemLogTable', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsAlertRulesCard', () => ({ default: () => <div>alert rules card</div> }))
vi.mock('@/views/admin/ops/components/OpsSettingsDialog', () => ({ default: ({ show, onSaved }: { show: boolean; onSaved: () => void }) => show ? <div>settings dialog<button onClick={onSaved}>save settings</button></div> : null }))
vi.mock('@/views/admin/ops/components/OpsErrorDetailsModal', () => ({ default: (props: { show: boolean; errorType: string; resumeState: boolean; onUpdateShow: (show: boolean) => void; onOpenErrorDetail: (id: number) => void }) => props.show ? <div>
  <div>error list:{props.errorType}:resume:{String(props.resumeState)}</div>
  <button onClick={() => props.onOpenErrorDetail(9)}>open selected error</button>
  <button onClick={() => props.onUpdateShow(false)}>close error list</button>
</div> : null }))
vi.mock('@/views/admin/ops/components/OpsRequestDetailsModal', () => ({ default: (props: { modelValue: boolean; resumeState: boolean; preset?: { title?: string; kind?: string; sort?: string }; onUpdateModelValue: (show: boolean) => void; onOpenErrorDetail: (id: number) => void }) => props.modelValue ? <div>
  <div>request list:resume:{String(props.resumeState)}</div>
  <div>request preset:{props.preset?.title}:{props.preset?.kind}:{props.preset?.sort}</div>
  <button onClick={() => props.onOpenErrorDetail(9)}>open request error</button>
</div> : null }))
vi.mock('@/views/admin/ops/components/OpsErrorDetailModal', () => ({ default: (props: { show: boolean; errorId: number | null; backToList: boolean; onUpdateShow: (show: boolean) => void; onBack: () => void }) => props.show ? <div>
  <div>error detail:{props.errorId}:back:{String(props.backToList)}</div>
  <button onClick={props.onBack}>back to source list</button>
</div> : null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const overview = { health_score: 96, request_count_total: 1, token_consumed: 1, sla: 1, error_rate: 0, upstream_error_rate: 0, qps: { current: 1, peak: 1, avg: 1 }, tps: { current: 1, peak: 1, avg: 1 }, duration: {}, ttft: {} }
const throughput = { bucket: '1m', points: [] }
const errorTrend = { bucket: '1m', points: [] }

beforeEach(() => {
  vi.clearAllMocks(); routeStore.set({}); runtime.enabled = true
  runtime.fetch.mockResolvedValue(undefined); runtime.replace.mockResolvedValue(undefined)
  api.snapshot.mockResolvedValue({ generated_at: '', overview, throughput_trend: throughput, error_trend: errorTrend })
  api.overview.mockResolvedValue(overview); api.throughput.mockResolvedValue(throughput); api.errorTrend.mockResolvedValue(errorTrend)
  api.latency.mockResolvedValue({ start_time: '', end_time: '', platform: '', total_requests: 0, buckets: [] })
  api.distribution.mockResolvedValue({ total: 0, items: [] })
  api.advanced.mockResolvedValue({ display_alert_events: true, display_openai_token_stats: false, auto_refresh_enabled: false, auto_refresh_interval_seconds: 30 })
  api.thresholds.mockResolvedValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

function mocksSettingsOnSaved() { return undefined }
function containerFullscreen(container: HTMLElement) { return !!container.querySelector('.min-h-screen') }


describe('OpsDashboardView lifecycle', () => {
  it('redirects to settings and performs no dashboard reads when Ops monitoring is disabled', async () => {
    runtime.enabled = false
    render(<OpsDashboardView />)
    await waitFor(() => expect(runtime.replace).toHaveBeenCalledWith('/admin/settings', { replace: true }))
    expect(api.snapshot).not.toHaveBeenCalled()
    expect(api.overview).not.toHaveBeenCalled()
    expect(api.advanced).not.toHaveBeenCalled()
  })

  it('applies deep-link filters and mode before the initial snapshot request', async () => {
    routeStore.set({ tr: '30m', platform: 'openai', group_id: '3', mode: 'raw', open_error_details: '1', error_type: 'upstream' })
    render(<OpsDashboardView />)
    await waitFor(() => expect(api.snapshot).toHaveBeenCalledWith(expect.objectContaining({ time_range: '30m', platform: 'openai', group_id: 3, mode: 'raw' }), expect.objectContaining({ signal: expect.any(AbortSignal) })))
    expect(screen.getByText('error list:upstream:resume:false')).toBeInTheDocument()
  })

  it('falls back to the split reads when the snapshot endpoint fails and still renders the dashboard', async () => {
    api.snapshot.mockRejectedValueOnce(new Error('snapshot unsupported'))
    render(<OpsDashboardView />)
    await waitFor(() => expect(api.overview).toHaveBeenCalledTimes(1))
    expect(api.throughput).toHaveBeenCalledTimes(2)
    expect(api.errorTrend).toHaveBeenCalledTimes(1)
    expect(api.latency).toHaveBeenCalledTimes(1)
    expect(api.distribution).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('dashboard skeleton')).not.toBeInTheDocument()
    expect(screen.getByTestId('dashboard-header')).toHaveTextContent('header loading:false health:96')
    expect(notices.showError).not.toHaveBeenCalled()
  })

  it('keeps only the latest overview when an older snapshot resolves late', async () => {
    const pending = deferred<{ generated_at: string; overview: object; throughput_trend: object; error_trend: object }>()
    api.snapshot.mockReturnValueOnce(pending.promise)
    render(<OpsDashboardView />)
    await waitFor(() => expect(api.snapshot).toHaveBeenCalledTimes(1))
    act(() => { routeStore.set({ platform: 'openai' }) })
    await waitFor(() => expect(api.snapshot.mock.calls.length).toBeGreaterThanOrEqual(2))
    await act(async () => pending.resolve({ generated_at: '', overview: { ...overview, health_score: 1 }, throughput_trend: throughput, error_trend: errorTrend }))
    await waitFor(() => expect(screen.getByTestId('dashboard-header')).toHaveTextContent('header loading:false health:96'))
    expect(screen.getByTestId('dashboard-header')).not.toHaveTextContent('health:1')
  })

  it('returns from error detail to its source list without reopening a second dialog', async () => {
    render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    fireEvent.click(screen.getByRole('button', { name: 'open request list' }))
    expect(screen.getByText('request list:resume:false')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'open request error' }))
    expect(screen.getByText('error detail:9:back:true')).toBeInTheDocument()
    expect(screen.queryByText('request list:resume:false')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'back to source list' }))
    expect(screen.getByText('request list:resume:true')).toBeInTheDocument()
    expect(screen.queryByText('error detail:9:back:true')).not.toBeInTheDocument()
  })

  it('does not send an unsupported time_range=custom when dates are incomplete', async () => {
    routeStore.set({ tr: 'custom' })
    render(<OpsDashboardView />)
    await waitFor(() => expect(api.snapshot).toHaveBeenCalled())
    const params = api.snapshot.mock.calls[0]![0]
    expect(params.time_range).toBe('1h')
    expect(params).not.toHaveProperty('start_time')
    expect(params).not.toHaveProperty('end_time')
  })

  it('opens settings and alert rules, exits fullscreen on Escape and syncs filter changes to the route', async () => {
    render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    fireEvent.click(screen.getByRole('button', { name: 'open settings' }))
    expect(screen.getByText('settings dialog')).toBeInTheDocument()
    mocksSettingsOnSaved()
    fireEvent.click(screen.getByRole('button', { name: 'save settings' }))
    await waitFor(() => expect(api.snapshot.mock.calls.length).toBeGreaterThanOrEqual(2))
    fireEvent.click(screen.getByRole('button', { name: 'open alert rules' }))
    expect(await screen.findByText('alert rules card')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'enter fullscreen' }))
    expect(runtime.replace).toHaveBeenCalledWith('/admin/ops?fullscreen=1', { replace: true })
    fireEvent.click(screen.getByRole('button', { name: 'exit fullscreen' }))
    expect(runtime.replace).toHaveBeenLastCalledWith('/admin/ops', { replace: true })

    fireEvent.click(screen.getByRole('button', { name: 'platform openai' }))
    await waitFor(() => expect(runtime.replace).toHaveBeenLastCalledWith('/admin/ops?platform=openai', { replace: true }), { timeout: 1500 })
    act(() => { routeStore.set({ ...routeStore.get(), platform: 'gemini' }) })
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'gemini' }), expect.anything()))
  })

  it('exits fullscreen with Escape, switches workspace tabs and reports deferred panel failures', async () => {
    routeStore.set({ fullscreen: '1' })
    api.latency.mockRejectedValueOnce(new Error('latency down'))
    api.distribution.mockRejectedValueOnce(new Error('distribution down'))
    api.thresholds.mockRejectedValueOnce(new Error('thresholds down'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { container } = render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    expect(container.querySelector('.min-h-screen')).not.toBeNull()
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('latency down'))
    expect(notices.showError).toHaveBeenCalledWith('distribution down')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(runtime.replace).toHaveBeenCalledWith('/admin/ops', { replace: true })
    expect(screen.queryByText('settings dialog')).toBeNull()

    const alertsTab = screen.getByRole('tab', { name: 'workspace.alerts' })
    fireEvent.click(alertsTab)
    expect(screen.getByTestId('ops-panel-alerts')).not.toHaveStyle({ display: 'none' })
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.systemLogs' }))
    expect(screen.getByTestId('ops-panel-logs')).not.toHaveStyle({ display: 'none' })
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.opsMonitoring' }))
  })

  it('falls back when advanced settings fail and exposes open error details deep links', async () => {
    api.advanced.mockRejectedValueOnce(new Error('advanced offline'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    expect(api.snapshot).toHaveBeenCalled()
    expect(api.thresholds).toHaveBeenCalled()
    routeStore.set({ open_alert_rules: '1', open_error_details: 'true', error_type: 'upstream' })
    await waitFor(() => expect(screen.getByText('error list:upstream:resume:false')).toBeInTheDocument())
  })

  it('handles time, custom range, group, mode, platform and throughput callbacks with validation', async () => {
    render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    fireEvent.click(screen.getByRole('button', { name: 'time 6h' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '6h' }), expect.anything()))
    const after6h = api.snapshot.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'time bad' }))
    fireEvent.click(screen.getByRole('button', { name: 'time null' }))
    await act(async () => {})
    expect(api.snapshot.mock.calls.length).toBe(after6h)

    fireEvent.click(screen.getByRole('button', { name: 'custom range' }))
    fireEvent.click(screen.getByRole('button', { name: 'time custom' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({
      start_time: '2026-01-01T00:00:00Z', end_time: '2026-01-01T01:00:00Z',
    }), expect.anything()))
    expect(api.snapshot.mock.lastCall?.[0]).not.toHaveProperty('time_range')

    fireEvent.click(screen.getByRole('button', { name: 'group 7' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ group_id: 7 }), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'group null' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.not.objectContaining({ group_id: expect.anything() }), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'group nine' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ group_id: 9 }), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'group zero' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.not.objectContaining({ group_id: expect.anything() }), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'group bad' }))
    await act(async () => {})

    fireEvent.click(screen.getByRole('button', { name: 'mode raw' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'raw' }), expect.anything()))
    const beforeBadMode = api.snapshot.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'mode bad' }))
    fireEvent.click(screen.getByRole('button', { name: 'mode null' }))
    await act(async () => {})
    expect(api.snapshot.mock.calls.length).toBe(beforeBadMode)

    fireEvent.click(screen.getByRole('button', { name: 'platform null' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.not.objectContaining({ platform: expect.anything() }), expect.anything()))

    fireEvent.click(screen.getByRole('button', { name: 'throughput platform' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'anthropic' }), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'throughput group' }))
    await waitFor(() => expect(api.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'anthropic', group_id: 5 }), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'throughput group zero' }))
    await waitFor(() => expect(api.snapshot.mock.lastCall?.[0]).not.toEqual(expect.objectContaining({ group_id: expect.anything() })))
    fireEvent.click(screen.getByRole('button', { name: 'throughput group nan' }))
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'throughput platform empty' }))
    await waitFor(() => expect(api.snapshot.mock.lastCall?.[0]).not.toEqual(expect.objectContaining({ platform: expect.anything() })))

    fireEvent.click(screen.getByRole('button', { name: 'throughput details' }))
    expect(screen.getByText('request preset:admin.ops.requestDetails.title:error:duration_desc')).toBeInTheDocument()
  })

  it('hides alert events and shows OpenAI token stats according to advanced settings', async () => {
    api.advanced.mockResolvedValueOnce({ display_alert_events: false, display_openai_token_stats: true, auto_refresh_enabled: true, auto_refresh_interval_seconds: 45 })
    render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    expect(await screen.findByText('workspace.alerts · common.disabled')).toBeInTheDocument()
    expect(screen.queryByTestId('alert-events-card')).not.toBeInTheDocument()
    expect(screen.getByTestId('openai-token-stats')).toBeInTheDocument()
  })

  // Fullscreen: the browser Fullscreen API and the fullscreen query stay in
  // sync; the console shell hides through html.ops-fullscreen and a floating
  // control leaves fullscreen.
  it('requests browser fullscreen, toggles the shell-hiding class and exits from the floating button or fullscreenchange', async () => {
    const requestFullscreen = vi.fn().mockResolvedValue(undefined)
    const exitFullscreen = vi.fn().mockResolvedValue(undefined)
    let fullscreenElement: Element | null = null
    Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: requestFullscreen })
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreen })
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement })
    try {
      const view = render(<OpsDashboardView />)
      await screen.findByTestId('dashboard-header')
      fireEvent.click(screen.getByRole('button', { name: 'enter fullscreen' }))
      expect(requestFullscreen).toHaveBeenCalledWith({ navigationUI: 'hide' })
      expect(runtime.replace).toHaveBeenCalledWith('/admin/ops?fullscreen=1', { replace: true })

      act(() => { routeStore.set({ fullscreen: '1' }) })
      await waitFor(() => expect(document.documentElement.classList.contains('ops-fullscreen')).toBe(true))
      const exitButton = screen.getByTestId('ops-exit-fullscreen')
      expect(exitButton).toHaveTextContent('admin.ops.fullscreen.exit')

      // Browser-level exit (Escape or browser UI) also leaves page fullscreen.
      fullscreenElement = null
      act(() => { document.dispatchEvent(new Event('fullscreenchange')) })
      await waitFor(() => expect(runtime.replace).toHaveBeenLastCalledWith('/admin/ops', { replace: true }))

      // The floating control exits browser fullscreen and removes the query.
      fullscreenElement = document.documentElement
      fireEvent.click(exitButton)
      expect(exitFullscreen).toHaveBeenCalled()
      expect(runtime.replace).toHaveBeenLastCalledWith('/admin/ops', { replace: true })

      act(() => { routeStore.set({}) })
      await waitFor(() => expect(document.documentElement.classList.contains('ops-fullscreen')).toBe(false))
      view.unmount()
      expect(document.documentElement.classList.contains('ops-fullscreen')).toBe(false)
    } finally {
      delete (document.documentElement as unknown as Record<string, unknown>).requestFullscreen
      delete (document as unknown as Record<string, unknown>).exitFullscreen
      delete (document as unknown as Record<string, unknown>).fullscreenElement
    }
  })

  // Palette ownership: fullscreen entry/exit and route unmount keep the shared theme attribute consistent.
  it('retains the shared palette through fullscreen entry, exit and route unmount', async () => {
    const view = render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    expect(document.documentElement.hasAttribute('data-product-ui')).toBe(true)
    act(() => { routeStore.set({ fullscreen: '1' }) })
    await waitFor(() => expect(containerFullscreen(view.container)).toBe(true))
    expect(document.documentElement.hasAttribute('data-product-ui')).toBe(true)
    act(() => { routeStore.set({}) })
    await waitFor(() => expect(containerFullscreen(view.container)).toBe(false))
    expect(document.documentElement.hasAttribute('data-product-ui')).toBe(true)
    act(() => { routeStore.set({ fullscreen: '1' }) })
    view.unmount()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(document.documentElement.hasAttribute('data-product-ui')).toBe(false)
  })

  // Boundary: all three workspace tabs remain available with the disabled state when alert display is off.
  it('keeps the three tabs available and shows the disabled state when alert display is off', async () => {
    api.advanced.mockResolvedValueOnce({ display_alert_events: false, display_openai_token_stats: false, auto_refresh_enabled: false, auto_refresh_interval_seconds: 30 })
    render(<OpsDashboardView />)
    await screen.findByTestId('dashboard-header')
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.alerts' }))
    expect(screen.getByTestId('ops-panel-alerts')).toHaveTextContent('common.disabled')
    expect(screen.queryByTestId('alert-events-card')).not.toBeInTheDocument()
  })
})
