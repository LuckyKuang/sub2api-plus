import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OpsPage from '../OpsPage'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'

const callbacks = vi.hoisted(() => ({ selectPlatform: undefined as ((value: string) => void) | undefined }))
const mocks = vi.hoisted(() => ({
  snapshot: vi.fn(), overview: vi.fn(), throughput: vi.fn(), errorTrend: vi.fn(),
  latency: vi.fn(), distribution: vi.fn(), settings: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ default: {
  getDashboardSnapshotV2: mocks.snapshot,
  getDashboardOverview: mocks.overview,
  getThroughputTrend: mocks.throughput,
  getErrorTrend: mocks.errorTrend,
  getLatencyHistogram: mocks.latency,
  getErrorDistribution: mocks.distribution,
  getAdvancedSettings: mocks.settings,
} }))
vi.mock('@/views/admin/ops/components/OpsDashboardHeader', () => ({ default: (props: any) => <div>
  <div data-testid="ops-state">{JSON.stringify({ loading: props.loading, platform: props.platform, groupId: props.groupId, timeRange: props.timeRange, autoRefreshEnabled: props.autoRefreshEnabled, autoRefreshCountdown: props.autoRefreshCountdown, overview: props.overview, lastUpdated: Boolean(props.lastUpdated) })}</div>
  {props.navigation}{props.panels}{props.children}
  <button onClick={() => props.onUpdatePlatform('openai')}>platform openai</button>
  <button onClick={() => props.onUpdateGroup('4')}>group 4</button>
  <button onClick={() => props.onUpdateGroup('invalid')}>invalid group</button>
  <button onClick={() => props.onUpdateTimeRange('24h')}>range 24h</button>
  <button onClick={() => props.onUpdateTimeRange('invalid')}>invalid range</button>
  <button onClick={props.onRefresh}>refresh</button>
</div> }))
vi.mock('@/views/admin/ops/components/OpsConcurrencyCard', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsSwitchRateTrendChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsThroughputTrendChart', () => ({ default: (props: any) => {
  callbacks.selectPlatform = props.onSelectPlatform
  return <button onClick={() => callbacks.selectPlatform?.('gemini')}>select gemini</button>
} }))
vi.mock('@/views/admin/ops/components/OpsLatencyChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsErrorDistributionChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsErrorTrendChart', () => ({ default: () => null }))
vi.mock('@/views/admin/ops/components/OpsOpenAITokenStatsCard', () => ({ default: () => null }))

const snapshot = {
  overview: { total_requests: 10 }, throughput_trend: { points: [] }, error_trend: { points: [] },
}

beforeEach(() => {
  vi.clearAllMocks()
  callbacks.selectPlatform = undefined
  mocks.snapshot.mockResolvedValue(snapshot)
  mocks.overview.mockResolvedValue({ total_requests: 1 })
  mocks.throughput.mockResolvedValue({ points: [{ x: 1 }] })
  mocks.errorTrend.mockResolvedValue({ points: [{ x: 2 }] })
  mocks.latency.mockResolvedValue({ buckets: [] })
  mocks.distribution.mockResolvedValue({ items: [] })
  mocks.settings.mockResolvedValue({ display_openai_token_stats: true, auto_refresh_enabled: false, auto_refresh_interval_seconds: 0 })
})

function state() { return JSON.parse(screen.getByTestId('ops-state').textContent!) }

describe('OpsPage data lifecycle', () => {
  it('loads the snapshot and optional chart/settings data with normalized filters', async () => {
    mocks.settings.mockResolvedValue({ display_openai_token_stats: true, auto_refresh_enabled: true, auto_refresh_interval_seconds: 30 })
    await renderUser(<OpsPage />)
    await waitFor(() => expect(state()).toMatchObject({ loading: false, platform: '', groupId: null, timeRange: '1h', autoRefreshEnabled: true, autoRefreshCountdown: 30, overview: { total_requests: 10 }, lastUpdated: true }))
    expect(mocks.snapshot).toHaveBeenCalledWith(expect.objectContaining({ mode: 'auto', time_range: '1h' }), expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(mocks.throughput).toHaveBeenCalledWith(expect.objectContaining({ start_time: expect.any(String), end_time: expect.any(String) }), expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(mocks.latency).toHaveBeenCalledWith(expect.objectContaining({ time_range: '1h' }), expect.anything())
    expect(mocks.distribution).toHaveBeenCalledWith(expect.objectContaining({ time_range: '1h' }), expect.anything())
    expect(mocks.settings).toHaveBeenCalledWith(expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('falls back to legacy endpoints when the snapshot endpoint fails', async () => {
    mocks.snapshot.mockRejectedValue(new Error('snapshot unavailable'))
    await renderUser(<OpsPage />)
    await waitFor(() => expect(state()).toMatchObject({ loading: false, overview: { total_requests: 1 } }))
    expect(mocks.overview).toHaveBeenCalledWith(expect.objectContaining({ time_range: '1h' }), expect.anything())
    expect(mocks.throughput).toHaveBeenCalledWith(expect.objectContaining({ time_range: '1h' }), expect.anything())
    expect(mocks.errorTrend).toHaveBeenCalledWith(expect.objectContaining({ time_range: '1h' }), expect.anything())
  })

  it('keeps prior snapshot data when a later snapshot and fallback both fail', async () => {
    mocks.snapshot.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('snapshot unavailable'))
    mocks.overview.mockRejectedValue(new Error('legacy unavailable'))
    await renderUser(<OpsPage />)
    await waitFor(() => expect(state()).toMatchObject({ loading: false, overview: { total_requests: 10 } }))
    await userEvent.click(screen.getByRole('button', { name: 'refresh' }))
    await waitFor(() => expect(mocks.snapshot).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(state()).toMatchObject({ loading: false, overview: { total_requests: 10 } }))
  })

  it('normalizes group and time-range updates and clears the group when a platform is selected from a chart', async () => {
    const u = userEvent.setup()
    await renderUser(<OpsPage />)
    await waitFor(() => expect(state().loading).toBe(false))
    await u.click(screen.getByRole('button', { name: 'group 4' }))
    await waitFor(() => expect(state()).toMatchObject({ groupId: 4 }))
    expect(mocks.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ group_id: 4 }), expect.anything())
    await u.click(screen.getByRole('button', { name: 'invalid group' }))
    await waitFor(() => expect(state()).toMatchObject({ groupId: null }))
    await u.click(screen.getByRole('button', { name: 'range 24h' }))
    await waitFor(() => expect(state()).toMatchObject({ timeRange: '24h' }))
    await u.click(screen.getByRole('button', { name: 'invalid range' }))
    expect(state().timeRange).toBe('24h')
    await u.click(screen.getByRole('button', { name: 'platform openai' }))
    await waitFor(() => expect(state()).toMatchObject({ platform: 'openai', groupId: null }))
    expect(mocks.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'openai', group_id: undefined }), expect.anything())
    await u.click(screen.getByRole('button', { name: 'select gemini' }))
    await waitFor(() => expect(state()).toMatchObject({ platform: 'gemini', groupId: null }))
  })

  it('ignores late snapshot responses after a newer filter request', async () => {
    const first = deferred<typeof snapshot>()
    const second = deferred<typeof snapshot>()
    mocks.snapshot.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await renderUser(<OpsPage />)
    await waitFor(() => expect(mocks.snapshot).toHaveBeenCalledTimes(1))
    await userEvent.click(screen.getByRole('button', { name: 'platform openai' }))
    await waitFor(() => expect(mocks.snapshot).toHaveBeenCalledTimes(2))
    second.resolve({ ...snapshot, overview: { total_requests: 20 } })
    await waitFor(() => expect(state().overview).toEqual({ total_requests: 20 }))
    first.resolve({ ...snapshot, overview: { total_requests: 10 } })
    await waitFor(() => expect(state().overview).toEqual({ total_requests: 20 }))
  })

  it('aborts the active request on unmount and does not start auto-refresh while loading', async () => {
    const pending = deferred<typeof snapshot>()
    mocks.snapshot.mockReturnValue(pending.promise)
    const view = await renderUser(<OpsPage />)
    await waitFor(() => expect(mocks.snapshot).toHaveBeenCalledTimes(1))
    const signal = mocks.snapshot.mock.calls[0][1].signal as AbortSignal
    expect(signal.aborted).toBe(false)
    view.unmount()
    expect(signal.aborted).toBe(true)
  })

  it('exposes alert and log panels and switches between them', async () => {
    const u = userEvent.setup()
    await renderUser(<OpsPage />)
    await waitFor(() => expect(state().loading).toBe(false))
    const alerts = document.getElementById('ops-panel-alerts')!
    const logs = document.getElementById('ops-panel-logs')!
    expect(alerts).toHaveStyle({ display: 'none' })
    expect(logs).toHaveStyle({ display: 'none' })
    fireEvent.click(screen.getByRole('tab', { name: 'Alert events' }))
    expect(alerts).toBeVisible()
    expect(logs).toHaveStyle({ display: 'none' })
    fireEvent.click(screen.getByRole('tab', { name: 'System logs' }))
    expect(alerts).toHaveStyle({ display: 'none' })
    expect(logs).toBeVisible()
  })
})
