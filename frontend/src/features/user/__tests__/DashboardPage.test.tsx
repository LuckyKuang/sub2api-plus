import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDateLocalInput } from '@/utils/format'
import { useAuthStore } from '@/stores/auth'
import DashboardPage from '../DashboardPage'
import { renderUser, testUser } from './helpers'

const mocks = vi.hoisted(() => ({ stats: vi.fn(), trend: vi.fn(), models: vi.fn(), recent: vi.fn(), quotas: vi.fn(), balances: vi.fn() }))
vi.mock('@/api/usage', () => ({ usageAPI: { getDashboardStats: mocks.stats, getDashboardTrend: mocks.trend, getDashboardModels: mocks.models, getByDateRange: mocks.recent } }))
vi.mock('@/api/user', () => ({ getMyPlatformQuotas: mocks.quotas }))
vi.mock('@/api/redeem', () => ({ redeemAPI: { getGroupBalances: mocks.balances } }))
vi.mock('react-chartjs-2', () => ({ Line: () => null, Doughnut: () => null, Bar: () => null }))
vi.mock('chart.js', () => ({ Title: {}, ArcElement: {}, Chart: { register: vi.fn() }, CategoryScale: {}, LinearScale: {}, PointElement: {}, LineElement: {}, BarElement: {}, Tooltip: {}, Legend: {}, Filler: {} }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  useAuthStore.setState({ refreshUser: vi.fn().mockResolvedValue(undefined) })
  mocks.stats.mockResolvedValue({ total_requests: 0, today_requests: 0, total_tokens: 0, today_tokens: 0, total_actual_cost: 0, today_actual_cost: 0, average_duration_ms: 0, rpm: 0, tpm: 0, by_platform: [], timezone: 'UTC' })
  mocks.trend.mockResolvedValue({ trend: [] })
  mocks.models.mockResolvedValue({ models: [] })
  mocks.recent.mockResolvedValue({ items: [] })
  mocks.quotas.mockResolvedValue({ platform_quotas: [] })
  mocks.balances.mockResolvedValue([])
})

// The combined legacy menu exposes an independent enable button and interval
// choices. Restoring a preference must set the countdown, changing owners must
// restore defaults without saving, and choosing an interval while off must
// leave polling off. Writes are always scoped to the current account.
describe('Dashboard refresh preference requirements', () => {
  it('loads and saves the compatible scoped interval without a global key', async () => {
    localStorage.setItem('user-overview-refresh:7:self', JSON.stringify({ enabled: true, interval_seconds: 60 }))
    await renderUser(<DashboardPage />)
    expect(await screen.findByTestId('dashboard-charts-panel')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Auto refresh: 60s' })).toBeVisible()
    expect(JSON.parse(localStorage.getItem('user-overview-refresh:7:self') || '{}')).toEqual({ enabled: true, interval_seconds: 60 })
    expect(localStorage.getItem('user-overview-refresh')).toBeNull()
  })

  it('keeps each user preference isolated when the authenticated user changes', async () => {
    localStorage.setItem('user-overview-refresh:7:self', JSON.stringify({ enabled: true, interval_seconds: 120 }))
    await renderUser(<DashboardPage />)
    expect(await screen.findByRole('button', { name: 'Auto refresh: 120s' })).toBeVisible()
    act(() => useAuthStore.setState({ user: { ...testUser, id: 8 } }))
    const refresh = await screen.findByRole('button', { name: 'Auto refresh: 30s' })
    expect(localStorage.getItem('user-overview-refresh:8:self')).toBeNull()
    const u = userEvent.setup()
    await u.click(refresh)
    await u.click(screen.getByRole('button', { name: '30 seconds', pressed: true }))
    expect(JSON.parse(localStorage.getItem('user-overview-refresh:7:self') || '{}').interval_seconds).toBe(120)
    expect(JSON.parse(localStorage.getItem('user-overview-refresh:8:self') || '{}')).toEqual({ enabled: true, interval_seconds: 30 })
  })

  it('persists off and a newly selected interval as separate enabled and interval fields', async () => {
    const u = userEvent.setup()
    await renderUser(<DashboardPage />)
    const refresh = await screen.findByRole('button', { name: 'Auto refresh: 30s' })
    await u.click(refresh)
    await u.click(screen.getByRole('button', { name: 'Enable auto refresh', pressed: true }))
    expect(JSON.parse(localStorage.getItem('user-overview-refresh:7:self') || '{}')).toEqual({ enabled: false, interval_seconds: 30 })
    await u.click(screen.getByRole('button', { name: '120 seconds', pressed: false }))
    expect(JSON.parse(localStorage.getItem('user-overview-refresh:7:self') || '{}')).toEqual({ enabled: false, interval_seconds: 120 })
    await u.click(screen.getByRole('button', { name: 'Enable auto refresh', pressed: false }))
    expect(JSON.parse(localStorage.getItem('user-overview-refresh:7:self') || '{}')).toEqual({ enabled: true, interval_seconds: 120 })
  })
})

// DashboardView + UserDashboardStats: today's actual spend must not be
// replaced by lifetime or standard spend. With no activity, duration is
// unknown, charts show an empty state, and there are no empty quota cards.
// A failed fetch still offers Retry (console.spec); rendering is read-only.
describe('Dashboard overview', () => {
  it('distinguishes today’s actual charge from standard and lifetime amounts', async () => {
    mocks.stats.mockResolvedValue({ total_requests: 12, today_requests: 3, today_actual_cost: 0.125, today_cost: 2.5,
      total_actual_cost: 140, average_duration_ms: 1250, active_api_keys: 5, total_api_keys: 8 })
    await renderUser(<DashboardPage />)
    const cost = (await screen.findByText('Today Cost · Actual')).closest('[data-testid="kpi-card"]')!
    expect(cost).toHaveTextContent('$0.125')
    expect(cost).toHaveTextContent('Standard $2.5000')
    expect(cost).not.toHaveTextContent('$140')
    expect(screen.getByText('5 / 8')).toBeVisible()
    expect(screen.getByText('1.25s')).toBeVisible()
  })

  it('shows an empty dashboard and no statistics after a network failure', async () => {
    mocks.stats.mockRejectedValue(new Error('Network error'))
    await renderUser(<DashboardPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Network error')
    expect(screen.queryByTestId('dashboard-charts-panel')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dashboard-quotas-panel')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dashboard-recent-panel')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  })

  it('shows empty charts and no fake zero latency or empty quota panel', async () => {
    await renderUser(<DashboardPage />)
    await waitFor(() => expect(screen.getAllByText('No data available').length).toBeGreaterThanOrEqual(2))
    expect(screen.getByText('Avg Response').parentElement).toHaveTextContent('—')
    expect(screen.queryByText('Quota Usage')).not.toBeInTheDocument()
    expect(screen.queryByText('Per-platform Breakdown')).not.toBeInTheDocument()
  })

  // Approved UI audit: charts, platform quotas and recent usage are one page;
  // none of the three sections may be hidden behind a tab.
  it('shows charts, quotas and recent usage together with one summary and toolbar', async () => {
    mocks.stats.mockResolvedValue({
      total_requests: 12, today_requests: 3, today_actual_cost: 0.125, today_cost: 2.5,
      total_actual_cost: 140, average_duration_ms: 1250, active_api_keys: 5, total_api_keys: 8,
      total_tokens: 1000, today_tokens: 50, timezone: 'UTC', rpm: 1, tpm: 60, by_platform: [],
    })
    mocks.quotas.mockResolvedValue({ platform_quotas: [{ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2 }] })
    await renderUser(<DashboardPage />)
    const charts = await screen.findByTestId('dashboard-charts-panel')
    const quotas = screen.getByTestId('dashboard-quotas-panel')
    const recent = screen.getByTestId('dashboard-recent-panel')
    const activity = screen.getByTestId('dashboard-activity')
    const overview = screen.getByTestId('user-dashboard-overview')
    const toolbar = document.querySelector<HTMLElement>('.dashboard-toolbar')!
    await waitFor(() => expect(quotas.querySelector('[data-platform="openai"]')).toBeTruthy())
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
    expect(document.querySelectorAll('.dashboard-toolbar')).toHaveLength(1)
    expect(overview.contains(toolbar)).toBe(true)
    expect(screen.getAllByTestId('kpi-card').length).toBeGreaterThan(0)
    expect(overview.querySelector('[data-testid="dashboard-performance"]')).toBeTruthy()
    for (const panel of [overview, charts, quotas, recent]) expect(activity.contains(panel)).toBe(true)
    expect(recent).toHaveTextContent('Recent Usage')
    expect(document.body.textContent).not.toContain('dashboard.quickActions')
    expect(mocks.stats).toHaveBeenCalledTimes(1)
    expect(mocks.trend).toHaveBeenCalledTimes(1)
    expect(mocks.quotas).toHaveBeenCalledTimes(1)
  })

  it('defaults to today with hourly granularity and labels the time range filter', async () => {
    await renderUser(<DashboardPage />)
    await screen.findByTestId('dashboard-charts-panel')
    const today = formatDateLocalInput(new Date())
    expect(mocks.trend).toHaveBeenCalledWith(expect.objectContaining({ start_date: today, end_date: today, granularity: 'hour' }))
    expect(mocks.recent).toHaveBeenCalledWith(today, today)
    const toolbar = document.querySelector<HTMLElement>('.dashboard-toolbar')!
    expect(toolbar).toHaveTextContent('Time Range:')
    expect(toolbar).toHaveTextContent('Today')
    // Granularity lives on the trend card, not in the toolbar.
    expect(toolbar).not.toHaveTextContent('Granularity')
    expect(screen.getByText('Granularity')).toBeVisible()
  })

  it('syncs granularity with the selected date range and uses daily granularity for This Month', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 0, 2, 12, 0, 0))
    try {
      const u = userEvent.setup()
      await renderUser(<DashboardPage />)
      await screen.findByTestId('dashboard-charts-panel')
      const pickPreset = async (label: string) => {
        await u.click(document.querySelector<HTMLButtonElement>('.dashboard-toolbar .date-picker-trigger')!)
        await u.click(screen.getByRole('button', { name: label }))
        await u.click(screen.getByRole('button', { name: 'Apply' }))
      }
      // On the 2nd, This Month (1st..2nd) shares its days with Last 24 Hours;
      // choosing This Month still selects daily granularity.
      await pickPreset('This Month')
      await waitFor(() => expect(mocks.trend).toHaveBeenLastCalledWith(expect.objectContaining({
        start_date: '2026-01-01', end_date: '2026-01-02', granularity: 'day',
      })))
      expect(screen.getByRole('button', { name: 'This Month' })).toBeVisible()
      await pickPreset('Last 7 Days')
      await waitFor(() => expect(mocks.trend).toHaveBeenLastCalledWith(expect.objectContaining({
        start_date: '2025-12-27', end_date: '2026-01-02', granularity: 'day',
      })))
      await pickPreset('Today')
      await waitFor(() => expect(mocks.trend).toHaveBeenLastCalledWith(expect.objectContaining({
        start_date: '2026-01-02', end_date: '2026-01-02', granularity: 'hour',
      })))
    } finally {
      vi.useRealTimers()
    }
  })

  it('loads group balances and renders them in the overview', async () => {
    mocks.balances.mockResolvedValue([{
      group_id: 5,
      group_name: 'GPT-5.2 旗舰池',
      available_balance: 35.5,
      grants: [{ available_balance: 35.5, expires_at: null }],
    }])
    await renderUser(<DashboardPage />)
    expect(await screen.findByTestId('dashboard-group-balances')).toHaveTextContent('GPT-5.2 旗舰池')
    expect(screen.getByTestId('dashboard-group-balances')).toHaveTextContent('$35.50')
    expect(mocks.balances).toHaveBeenCalled()
  })
})
