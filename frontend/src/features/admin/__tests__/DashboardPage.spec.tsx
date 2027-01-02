import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUsageStatsResponse } from '@/api/admin/usage'
import type { DashboardSnapshotV2Response, UserTrendResponse, UserSpendingRankingResponse } from '@/api/admin/dashboard'
import type { DashboardStats } from '@/types'
import DashboardPage from '../DashboardPage'

const mocks = vi.hoisted(() => ({
  getSnapshotV2: vi.fn(),
  getStats: vi.fn(),
  getUserUsageTrend: vi.fn(),
  getUserSpendingRanking: vi.fn(),
  showError: vi.fn(),
  navigate: vi.fn(),
  drawLine: vi.fn(),
}))

vi.mock('@/api/admin/dashboard', () => ({ default: {
  getSnapshotV2: mocks.getSnapshotV2,
  getUserUsageTrend: mocks.getUserUsageTrend,
  getUserSpendingRanking: mocks.getUserSpendingRanking,
} }))
vi.mock('@/api/admin/usage', () => ({ default: { getStats: mocks.getStats } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector: (state: { showError: ReturnType<typeof vi.fn> }) => unknown) => selector({ showError: mocks.showError }),
    { getState: () => ({ showError: mocks.showError }) },
  ),
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: Object.assign(
    (selector: (state: { user: { id: number } }) => unknown) => selector({ user: { id: 99 } }),
    { getState: () => ({ user: { id: 99 } }) },
  ),
}))
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('react-chartjs-2', () => ({
  Line: ({ data, options }: {
    data: { labels: string[]; datasets: Array<{ data: number[] }> }
    options: { scales: { y: { ticks: { callback: (value: number) => string } } } }
  }) => {
    mocks.drawLine(data, options)
    return <div data-testid="user-trend-chart" />
  },
}))
vi.mock('@/components/charts/ModelDistributionChart', () => ({
  ModelDistributionChart: ({ modelStats }: { modelStats: Array<{ model: string }> }) => (
    <div data-testid="model-chart">{modelStats.map(item => <span key={item.model}>{item.model}</span>)}</div>
  ),
}))
vi.mock('@/components/charts/GroupEndpointDistributionCard', () => ({
  GroupEndpointDistributionCard: ({ groupStats }: { groupStats: Array<{ group_id: number; group_name: string }> }) => (
    <div data-testid="group-endpoint-chart">{groupStats.map(item => <span key={item.group_id}>{item.group_name}</span>)}</div>
  ),
}))
vi.mock('@/components/charts/TokenUsageTrend', () => ({
  TokenUsageTrend: ({ trendData, granularityControl }: { trendData: Array<{ date: string }>; granularityControl?: ReactNode }) => (
    <div data-testid="token-trend-chart">{granularityControl}{trendData.map(item => <span key={item.date}>{item.date}</span>)}</div>
  ),
}))

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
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
  total_account_cost: 3,
  today_requests: 12,
  today_input_tokens: 100,
  today_output_tokens: 200,
  today_cache_creation_tokens: 0,
  today_cache_read_tokens: 0,
  today_tokens: 300,
  today_cost: 1,
  today_actual_cost: 0.8,
  today_account_cost: 0.7,
  average_duration_ms: 420,
  uptime: 0,
  rpm: 15,
  tpm: 1200,
})

const createUsageStats = (): AdminUsageStatsResponse => ({
  total_requests: 42,
  total_input_tokens: 100,
  total_output_tokens: 900,
  total_cache_creation_tokens: 50,
  total_cache_read_tokens: 50,
  total_cache_tokens: 100,
  total_tokens: 1100,
  total_cost: 1.5,
  total_actual_cost: 1.2,
  total_account_cost: 0.9,
  average_duration_ms: 350,
  endpoints: [],
  upstream_endpoints: [],
  endpoint_paths: [],
})

const createSnapshot = (overrides: Partial<DashboardSnapshotV2Response> = {}): DashboardSnapshotV2Response => ({
  generated_at: '2026-01-15T12:00:00Z',
  start_date: '2026-01-14',
  end_date: '2026-01-15',
  granularity: 'hour',
  stats: createDashboardStats(),
  trend: [{
    date: '2026-01-15T11:00:00Z', requests: 4, input_tokens: 100, output_tokens: 200,
    cache_creation_tokens: 50, cache_read_tokens: 50, total_tokens: 400, cost: 1, actual_cost: 0.8,
  }],
  models: [{
    model: 'model-a', requests: 4, input_tokens: 100, output_tokens: 200,
    cache_creation_tokens: 50, cache_read_tokens: 50, total_tokens: 400, cost: 1, actual_cost: 0.8,
  }],
  groups: [{ group_id: 7, group_name: 'group-a', requests: 4, total_tokens: 400, cost: 1, actual_cost: 0.8 }],
  ...overrides,
})

const createUserTrend = (overrides: Partial<UserTrendResponse> = {}): UserTrendResponse => ({
  trend: [], start_date: '2026-01-14', end_date: '2026-01-15', granularity: 'hour', ...overrides,
})

const createRanking = (): UserSpendingRankingResponse => ({
  ranking: [], total_actual_cost: 0, total_requests: 0, total_tokens: 0,
  start_date: '2026-01-14', end_date: '2026-01-15',
})

const renderDashboard = () => render(<DashboardPage />)

const flushRequests = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.getSnapshotV2.mockResolvedValue(createSnapshot())
  mocks.getStats.mockResolvedValue(createUsageStats())
  mocks.getUserUsageTrend.mockResolvedValue(createUserTrend())
  mocks.getUserSpendingRanking.mockResolvedValue(createRanking())
})

afterEach(() => {
  vi.useRealTimers()
})

describe('admin DashboardPage', () => {
  it('shows the loading skeleton, then one unified overview and all chart sections', async () => {
    // Success: pending reads expose loading; completion renders each section once.
    // Failure: no section is fabricated before the snapshot resolves.
    const snapshot = deferred<DashboardSnapshotV2Response>()
    const usage = deferred<AdminUsageStatsResponse>()
    mocks.getSnapshotV2.mockReturnValueOnce(snapshot.promise)
    mocks.getStats.mockReturnValueOnce(usage.promise)
    const view = renderDashboard()

    await waitFor(() => expect(mocks.getSnapshotV2).toHaveBeenCalledOnce())
    expect(screen.getByTestId('dashboard-overview-skeleton')).toBeVisible()
    expect(screen.queryByText('usage.totalRequests')).toBeNull()

    await act(async () => {
      snapshot.resolve(createSnapshot())
      usage.resolve(createUsageStats())
      await Promise.all([snapshot.promise, usage.promise])
    })

    expect(await screen.findByText('usage.totalRequests')).toBeVisible()
    expect(screen.getAllByTestId('admin-dashboard-overview')).toHaveLength(1)
    expect(screen.getByTestId('model-chart')).toHaveTextContent('model-a')
    expect(screen.getByTestId('group-endpoint-chart')).toHaveTextContent('group-a')
    expect(screen.getByTestId('token-trend-chart')).toHaveTextContent('2026-01-15T11:00:00Z')
    expect(screen.getByText(/admin.dashboard.recentUsage/)).toBeVisible()
    expect(screen.queryByText('admin.dashboard.quickActions')).toBeNull()
    expect(mocks.getSnapshotV2).toHaveBeenCalledWith(expect.objectContaining({
      include_stats: true, include_trend: true, include_model_stats: true,
      include_group_stats: true, include_users_trend: false,
    }))
    expect(mocks.getSnapshotV2).toHaveBeenCalledOnce()
    expect(mocks.getStats).toHaveBeenCalledOnce()
    expect(mocks.getUserUsageTrend).toHaveBeenCalledOnce()
    expect(mocks.getUserSpendingRanking).toHaveBeenCalledOnce()
    view.unmount()
  })

  it('distinguishes range metrics from today and lifetime totals and shows token shares', async () => {
    // Success: range, today, lifetime, actual, account and standard values stay distinct.
    // Boundary: zero cache hit rate is not replaced by an unrelated percentage.
    renderDashboard()
    await screen.findByText('usage.totalRequests')

    expect(screen.getByText('usage.totalRequests').closest('.kpi-card')).toHaveTextContent('42')
    expect(screen.getByText('admin.dashboard.todayLabel 12')).toBeVisible()
    expect(screen.getByText('admin.dashboard.cumulativeLabel 100')).toBeVisible()
    expect(screen.getByText('usage.totalTokens').closest('.kpi-card')).toHaveTextContent('1.10K')
    expect(screen.getByText('dashboard.input 9.1%')).toBeVisible()
    expect(screen.getByText('dashboard.output 81.8%')).toBeVisible()
    expect(screen.getByText('dashboard.cache 9.1%')).toBeVisible()
    expect(screen.queryByText(/cache hit rate/i)).toBeNull()
    expect(screen.getByText('$1.20')).toBeVisible()
    expect(screen.getByText('admin.dashboard.accountCost $0.900')).toBeVisible()
    expect(screen.getByText('admin.dashboard.standard $1.50')).toBeVisible()
    expect(screen.getByText('admin.dashboard.todayLabel $0.800')).toBeVisible()
    expect(screen.getByText('350ms')).toBeVisible()
    expect(screen.getByText('admin.dashboard.historicalAvg 420ms')).toBeVisible()

    expect(screen.getByText('admin.dashboard.apiKeys').closest('.kpi-card')).toHaveTextContent('10')
    expect(screen.getByText('8 common.active')).toBeVisible()
    expect(screen.getByText('admin.dashboard.accounts').closest('.kpi-card')).toHaveTextContent('6')
    expect(screen.getByText('5 common.active')).toBeVisible()
    expect(screen.getByText('1 common.error')).toBeVisible()
    expect(screen.getByText('admin.dashboard.users').closest('.kpi-card')).toHaveTextContent('20')
    expect(screen.getByText('+2 admin.dashboard.todayLabel')).toBeVisible()
    expect(screen.getByText('5 admin.dashboard.active')).toBeVisible()
    expect(screen.getByText('admin.dashboard.performance').closest('.kpi-card')).toHaveTextContent('15 RPM')
    expect(screen.getByText('1.20K TPM')).toBeVisible()
  })

  it('shows cache token breakdown values and keeps the hidden cache tooltip out of the layout', async () => {
    renderDashboard()
    await screen.findByText('usage.totalRequests')
    const popover = document.querySelector('.dashboard-cache-popover')
    expect(popover).toHaveTextContent('usage.cacheBreakdown')
    expect(popover).toHaveTextContent('usage.cacheCreationTokensLabel')
    expect(popover).toHaveTextContent('usage.cacheReadTokensLabel')
    expect(popover).toHaveTextContent('50')
    expect(popover).not.toHaveTextContent(/cache hit rate/i)
    expect(popover).toHaveClass('hidden')
    expect(popover).not.toHaveClass('opacity-0')
  })

  it('uses today and hourly granularity for the initial reads', async () => {
    // Boundary: the default range is today (midnight-to-now), not a rolling 24 hours.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0))
    renderDashboard()
    await flushRequests()

    expect(screen.getByText('usage.totalRequests')).toBeVisible()
    expect(mocks.getSnapshotV2).toHaveBeenCalledOnce()
    expect(mocks.getSnapshotV2).toHaveBeenCalledWith(expect.objectContaining({
      start_date: '2026-01-15', end_date: '2026-01-15', granularity: 'hour', include_group_stats: true,
    }))
    expect(mocks.getStats).toHaveBeenCalledWith({ start_date: '2026-01-15', end_date: '2026-01-15' })
    expect(mocks.getUserUsageTrend).toHaveBeenCalledWith(expect.objectContaining({
      start_date: '2026-01-15', end_date: '2026-01-15', granularity: 'hour', limit: 12, metric: 'tokens',
    }))
    expect(mocks.getUserSpendingRanking).toHaveBeenCalledWith({
      start_date: '2026-01-15', end_date: '2026-01-15', limit: 12,
    })
    expect(screen.getByRole('button', { name: 'dates.today' })).toBeVisible()
  })

  it('shows an empty overview without fake KPIs and an empty user trend after recovery', async () => {
    // Success: empty snapshots and empty user trends have distinct empty states.
    // Side effect: refresh retries the snapshot without changing the selected range.
    mocks.getSnapshotV2
      .mockResolvedValueOnce(createSnapshot({ stats: undefined, trend: [], models: [], groups: [] }))
      .mockResolvedValueOnce(createSnapshot({ trend: [], models: [], groups: [] }))
    renderDashboard()

    const emptyOverview = await screen.findByRole('heading', { name: 'common.noData' })
    expect(screen.queryByTestId('dashboard-overview-skeleton')).toBeNull()
    expect(screen.queryByText('usage.totalRequests')).toBeNull()
    fireEvent.click(within(emptyOverview.parentElement!).getByRole('button', { name: 'common.refresh' }))

    expect(await screen.findByText('admin.dashboard.noDataAvailable')).toBeVisible()
    expect(screen.queryByText('common.noData')).toBeNull()
    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(2)
    expect(mocks.getSnapshotV2).toHaveBeenLastCalledWith(expect.objectContaining({ include_stats: true }))
  })

  it('keeps a failed initial snapshot empty and recovers through its refresh action', async () => {
    // Failure: snapshot errors surface the dashboard error and no partial overview.
    // Success: retry after the auto-refresh backoff replaces the failed read and renders the base statistics.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getSnapshotV2.mockRejectedValueOnce(new Error('snapshot unavailable'))
    renderDashboard()

    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('admin.dashboard.failedToLoad'))
    expect(await screen.findByRole('heading', { name: 'common.noData' })).toBeVisible()
    expect(screen.queryByText('usage.totalRequests')).toBeNull()
    const retry = screen.getByRole('button', { name: 'inspection.retry' })
    expect(retry).toBeVisible()
    vi.setSystemTime(new Date(2026, 0, 15, 12, 5, 0))
    fireEvent.click(retry)

    expect(await screen.findByText('usage.totalRequests')).toBeVisible()
    expect(screen.getByText('admin.dashboard.apiKeys')).toBeVisible()
    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(2)
    expect(mocks.getSnapshotV2).toHaveBeenLastCalledWith(expect.objectContaining({ include_stats: true }))
  })

  it('ignores a late initial snapshot failure after unmount', async () => {
    // Cleanup: a rejected initial read cannot toast or log after the page is gone.
    const pending = deferred<DashboardSnapshotV2Response>()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getSnapshotV2.mockReturnValueOnce(pending.promise)
    const view = renderDashboard()
    await waitFor(() => expect(mocks.getSnapshotV2).toHaveBeenCalledOnce())

    view.unmount()
    await act(async () => {
      pending.reject(new Error('late initial snapshot failure'))
      await pending.promise.catch(() => {})
    })

    expect(mocks.showError).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('keeps base statistics when range usage fails and retries only that range read', async () => {
    // Failure: range usage errors are inline and do not hide resource statistics.
    // Side effect: retry bypasses the range cache but does not refetch the snapshot.
    mocks.getStats.mockRejectedValueOnce(new Error('range stats failed'))
    renderDashboard()

    const alert = await screen.findByTestId('dashboard-usage-stats-error')
    expect(alert).toHaveTextContent('range stats failed')
    expect(screen.getByText('admin.dashboard.apiKeys')).toBeVisible()
    expect(mocks.getSnapshotV2).toHaveBeenCalledOnce()
    expect(mocks.getStats).toHaveBeenCalledWith({ start_date: expect.any(String), end_date: expect.any(String) })

    fireEvent.click(within(alert).getByRole('button', { name: 'inspection.retry' }))

    await waitFor(() => expect(screen.queryByTestId('dashboard-usage-stats-error')).toBeNull())
    expect(screen.getByText('usage.totalRequests').closest('.kpi-card')).toHaveTextContent('42')
    expect(mocks.getSnapshotV2).toHaveBeenCalledOnce()
    expect(mocks.getStats).toHaveBeenCalledTimes(2)
    expect(mocks.getStats).toHaveBeenLastCalledWith({
      start_date: expect.any(String), end_date: expect.any(String), nocache: 1,
    })
  })

  it('applies a preset range, derives daily granularity, and allows an hourly override from the trend card control', async () => {
    // Success: range changes reach every range API without requesting base stats again.
    // Boundary: multi-day presets select day; the user can explicitly switch back to hour
    // from the granularity control hosted by the trend card, and the Top 12 card stays in sync.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0))
    renderDashboard()
    await flushRequests()
    expect(screen.getByText('usage.totalRequests')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'dates.today' }))
    const dialog = screen.getByRole('dialog', { name: 'dates.selectDateRange' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'dates.last7Days' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'dates.apply' }))

    await flushRequests()
    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(2)
    expect(mocks.getSnapshotV2).toHaveBeenLastCalledWith(expect.objectContaining({
      start_date: '2026-01-09', end_date: '2026-01-15', granularity: 'day', include_stats: false,
    }))
    expect(mocks.getStats).toHaveBeenLastCalledWith({ start_date: '2026-01-09', end_date: '2026-01-15' })
    expect(mocks.getUserUsageTrend).toHaveBeenLastCalledWith(expect.objectContaining({
      start_date: '2026-01-09', end_date: '2026-01-15', granularity: 'day', limit: 12, metric: 'tokens',
    }))
    expect(mocks.getUserSpendingRanking).toHaveBeenLastCalledWith({
      start_date: '2026-01-09', end_date: '2026-01-15', limit: 12,
    })

    // Both cards host a granularity control and share the same selection.
    const trendCard = screen.getByTestId('token-trend-chart')
    const top12Card = screen.getByText(/admin.dashboard.recentUsage/).closest('.dashboard-user-trend') as HTMLElement
    expect(within(trendCard).getByRole('combobox')).toHaveTextContent('admin.dashboard.day')
    expect(within(top12Card).getByRole('combobox')).toHaveTextContent('admin.dashboard.day')

    fireEvent.click(within(trendCard).getByRole('combobox'))
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'admin.dashboard.hour' }))

    await flushRequests()
    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(3)
    expect(mocks.getSnapshotV2).toHaveBeenLastCalledWith(expect.objectContaining({
      start_date: '2026-01-09', end_date: '2026-01-15', granularity: 'hour', include_stats: false,
    }))
    expect(mocks.getUserUsageTrend).toHaveBeenLastCalledWith(expect.objectContaining({
      start_date: '2026-01-09', end_date: '2026-01-15', granularity: 'hour', limit: 12, metric: 'tokens',
    }))
    expect(within(trendCard).getByRole('combobox')).toHaveTextContent('admin.dashboard.hour')
    expect(within(top12Card).getByRole('combobox')).toHaveTextContent('admin.dashboard.hour')
  })

  it('uses daily granularity when This Month spans a single day', async () => {
    // Boundary: on the 2nd, This Month (1st..2nd) shares its calendar days with
    // Last 24 Hours; choosing This Month must still select daily granularity.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 0, 2, 12, 0, 0))
    renderDashboard()
    await flushRequests()
    expect(screen.getByText('usage.totalRequests')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'dates.today' }))
    const dialog = screen.getByRole('dialog', { name: 'dates.selectDateRange' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'dates.thisMonth' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'dates.apply' }))
    await flushRequests()

    expect(screen.getByRole('button', { name: 'dates.thisMonth' })).toBeVisible()
    expect(mocks.getSnapshotV2).toHaveBeenLastCalledWith(expect.objectContaining({
      start_date: '2026-01-01', end_date: '2026-01-02', granularity: 'day', include_stats: false,
    }))
    expect(mocks.getUserUsageTrend).toHaveBeenLastCalledWith(expect.objectContaining({
      start_date: '2026-01-01', end_date: '2026-01-02', granularity: 'day', limit: 12, metric: 'tokens',
    }))
  })

  it('switches user trend metrics and ignores a stale tokens response', async () => {
    // Success: actual spending uses cost values and currency formatting.
    // Failure: a late tokens response cannot replace the newer metric selection.
    const tokens = deferred<UserTrendResponse>()
    mocks.getUserUsageTrend
      .mockReturnValueOnce(tokens.promise)
      .mockResolvedValueOnce(createUserTrend({
        trend: [{ date: '2026-01-15', user_id: 2, username: 'spender', email: '', requests: 1, tokens: 10, cost: 5, actual_cost: 5 }],
      }))
    renderDashboard()
    await screen.findByText('usage.totalRequests')
    expect(mocks.getUserUsageTrend).toHaveBeenCalledWith(expect.objectContaining({ metric: 'tokens', limit: 12 }))

    fireEvent.click(screen.getByRole('button', { name: 'admin.dashboard.actualSpending' }))
    expect(mocks.getUserUsageTrend).toHaveBeenCalledWith(expect.objectContaining({ metric: 'actual_cost', limit: 12 }))
    await waitFor(() => expect(mocks.drawLine).toHaveBeenCalled())
    expect(mocks.drawLine.mock.lastCall![0].datasets[0].data).toEqual([5])
    expect(mocks.drawLine.mock.lastCall![1].scales.y.ticks.callback(5)).toBe('$5.00')

    await act(async () => {
      tokens.resolve(createUserTrend({
        trend: [{ date: '2026-01-15', user_id: 1, username: 'tokens', email: '', requests: 1, tokens: 100, cost: 1, actual_cost: 1 }],
      }))
      await tokens.promise
    })
    expect(mocks.drawLine.mock.lastCall![0].datasets[0].data).toEqual([5])
  })

  it('refreshes manually and on cadence, then stops and ignores late work after unmount', async () => {
    // Success: manual refresh bypasses usage cache; cadence refresh repeats all reads.
    // Cleanup: unmount stops the timer and late failures cannot update or log after exit.
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0))
    const view = renderDashboard()
    await flushRequests()
    expect(mocks.getSnapshotV2).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'common.refresh' }))
    await flushRequests()
    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(2)
    expect(mocks.getStats).toHaveBeenCalledTimes(2)
    expect(mocks.getStats).toHaveBeenLastCalledWith(expect.objectContaining({ nocache: 1 }))

    await act(() => vi.advanceTimersByTimeAsync(30000))
    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(3)
    expect(mocks.getStats).toHaveBeenCalledTimes(3)
    expect(mocks.getUserUsageTrend).toHaveBeenCalledTimes(3)
    expect(mocks.getUserSpendingRanking).toHaveBeenCalledTimes(3)

    const pending = deferred<DashboardSnapshotV2Response>()
    mocks.getSnapshotV2.mockReturnValueOnce(pending.promise)
    await act(() => vi.advanceTimersByTimeAsync(30000))
    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(4)

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    view.unmount()
    await act(() => vi.advanceTimersByTimeAsync(60000))
    await act(async () => {
      pending.reject(new Error('late snapshot failure'))
      await pending.promise.catch(() => {})
    })

    expect(mocks.getSnapshotV2).toHaveBeenCalledTimes(4)
    expect(mocks.getStats).toHaveBeenCalledTimes(4)
    expect(mocks.getUserUsageTrend).toHaveBeenCalledTimes(4)
    expect(mocks.getUserSpendingRanking).toHaveBeenCalledTimes(4)
    expect(consoleError).not.toHaveBeenCalled()
  })
})
