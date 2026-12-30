import type { ReactNode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OpsDashboardView from '../OpsDashboardView'

const ops = vi.hoisted(() => ({
  subscribeQPS: vi.fn(), getAdvancedSettings: vi.fn(), getDashboardSnapshotV2: vi.fn(), getConcurrencyStats: vi.fn(), getAccountAvailabilityStats: vi.fn(), getThroughputTrend: vi.fn(), getUserConcurrencyStats: vi.fn(),
  listRequestErrors: vi.fn(), listUpstreamErrors: vi.fn(), listErrorLogs: vi.fn(), listSystemLogs: vi.fn(),
  listAlertRules: vi.fn(), listAlertEvents: vi.fn(), getAlertRuntimeSettings: vi.fn(), getRuntimeLogConfig: vi.fn(),
  getMetricThresholds: vi.fn(), getLatencyHistogram: vi.fn(), getErrorTrend: vi.fn(), getErrorDistribution: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ default: ops, opsAPI: ops }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
const toast = vi.hoisted(() => vi.fn())
const adminSettings = vi.hoisted(() => ({ opsMonitoringEnabled: true, opsQueryModeDefault: 'auto', fetch: vi.fn() }))
vi.mock('@/stores/adminSettings', () => ({ useAdminSettingsStore: Object.assign((selector: (state: typeof adminSettings) => unknown) => selector(adminSettings), { getState: () => adminSettings }) }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>
}

// legacy OpsDashboard loads a snapshot and the configured refresh cadence.
// Disabled/failed settings must not open sockets or schedule refreshes.
// Prevent overlapping requests and abort unfinished dashboard reads on exit.
describe('Ops snapshot lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ops.getAdvancedSettings.mockResolvedValue({ auto_refresh_enabled: false })
    adminSettings.fetch.mockResolvedValue(undefined)
    adminSettings.opsMonitoringEnabled = true
    ops.getMetricThresholds.mockResolvedValue({})
    ops.getLatencyHistogram.mockResolvedValue({ buckets: [] })
    ops.getErrorTrend.mockResolvedValue({ points: [] })
    ops.getErrorDistribution.mockResolvedValue({ items: [] })
    ops.listRequestErrors.mockResolvedValue({ items: [], total: 0 })
    ops.listUpstreamErrors.mockResolvedValue({ items: [], total: 0 })
    ops.listErrorLogs.mockResolvedValue({ items: [], total: 0 })
    ops.listSystemLogs.mockResolvedValue({ items: [], total: 0 })
    ops.listAlertRules.mockResolvedValue({ items: [], total: 0 })
    ops.listAlertEvents.mockResolvedValue([])
    ops.getAlertRuntimeSettings.mockResolvedValue({})
    ops.getRuntimeLogConfig.mockResolvedValue({})
    ops.getDashboardSnapshotV2.mockResolvedValue({ overview: { request_count_total: 0, sla: 100, token_consumed: 0, qps: { current: 0 }, tps: { current: 0 }, ttft: {}, duration: {} }, throughput_trend: { points: [] }, error_trend: { points: [] } })
    ops.getThroughputTrend.mockResolvedValue({ points: [] })
    ops.getAccountAvailabilityStats.mockResolvedValue({ enabled: true, platform: {}, group: {}, account: {} })
    ops.getConcurrencyStats.mockResolvedValue({ enabled: false, platform: {}, group: {}, account: {} })
  })

  afterEach(async () => {
    if (vi.isFakeTimers()) await act(async () => { await vi.runOnlyPendingTimersAsync() })
    else await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    vi.useRealTimers()
  })

  it('loads once without opening a socket and aborts the snapshot on unmount', async () => {
    ops.getDashboardSnapshotV2.mockReturnValue(new Promise(() => {}))
    const view = render(<OpsDashboardView />, { wrapper })
    await waitFor(() => expect(ops.getDashboardSnapshotV2).toHaveBeenCalledTimes(1))
    const [params, { signal }] = ops.getDashboardSnapshotV2.mock.calls[0]
    expect(params.time_range).toBe('1h')
    expect(signal.aborted).toBe(false)
    expect(ops.subscribeQPS).not.toHaveBeenCalled()
    expect(screen.queryByText(/WebSocket:/)).toBeNull()
    view.unmount()
    await waitFor(() => expect(signal.aborted).toBe(true))
  })

  it('keeps snapshot access if settings fail and does not begin polling', async () => {
    ops.getAdvancedSettings.mockRejectedValue(new Error('offline'))
    vi.useFakeTimers()
    const view = render(<OpsDashboardView />, { wrapper })
    await act(() => vi.advanceTimersByTimeAsync(65000))
    expect(ops.getAdvancedSettings).toHaveBeenCalledOnce()
    expect(ops.getDashboardSnapshotV2).toHaveBeenCalledOnce()
    expect(ops.subscribeQPS).not.toHaveBeenCalled()
    view.unmount()
  })

  it('refreshes with the dashboard countdown and stops after cleanup', async () => {
    ops.getAdvancedSettings.mockResolvedValue({ auto_refresh_enabled: true, auto_refresh_interval_seconds: 5 })
    vi.useFakeTimers()
    const view = render(<OpsDashboardView />, { wrapper })
    // Flush each tick separately, including React commits between ticks.
    for (let tick = 0; tick < 4; tick++) await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(ops.getDashboardSnapshotV2).toHaveBeenCalledOnce()
    ops.getDashboardSnapshotV2.mockReturnValue(new Promise(() => {}))
    for (let tick = 0; tick < 15; tick++) await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(ops.getDashboardSnapshotV2).toHaveBeenCalledTimes(2)
    expect(ops.getConcurrencyStats).toHaveBeenCalledTimes(2)
    expect(ops.subscribeQPS).not.toHaveBeenCalled()
    view.unmount()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(ops.getDashboardSnapshotV2.mock.calls[1][1].signal.aborted).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(10000))
    expect(ops.getDashboardSnapshotV2).toHaveBeenCalledTimes(2)
  })

  // A large account inventory still opens by platform. User data is loaded
  // only after deliberately changing the dimension. Never mix the two.
  it('aggregates the platform view and requests user concurrency only on demand', async () => {
    const load = { current_in_use: 1, max_capacity: 9, waiting_in_queue: 0, load_percentage: 11 }
    ops.getConcurrencyStats.mockResolvedValue({
      enabled: true, platform: { openai: { platform: 'openai', ...load } }, group: {},
      account: Object.fromEntries(Array.from({ length: 1200 }, (_, id) => [id, { account_id: id, account_name: 'hidden-' + id, ...load }])),
    })
    ops.getUserConcurrencyStats.mockResolvedValue({ enabled: true, user: { 1: { user_id: 1, username: 'Sample user', ...load } } })
    render(<OpsDashboardView />, { wrapper })
    expect(await screen.findByText('OPENAI')).toBeVisible()
    expect(screen.queryByText(/hidden-/)).toBeNull()
    expect(ops.getUserConcurrencyStats).not.toHaveBeenCalled()
    const filter = ops.getThroughputTrend.mock.calls[0][0]
    expect(Date.parse(filter.end_time) - Date.parse(filter.start_time)).toBe(18000000)
    await act(async () => screen.getByTitle('admin.ops.concurrency.switchToUser').click())
    expect(await screen.findByText('Sample user')).toBeVisible()
    expect(screen.queryByText('OPENAI')).toBeNull()
    expect(ops.getUserConcurrencyStats).toHaveBeenCalledOnce()
    expect(ops.getConcurrencyStats).toHaveBeenCalledOnce()
  })
})
