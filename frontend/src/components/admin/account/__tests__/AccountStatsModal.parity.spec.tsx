import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountStatsModal from '../AccountStatsModal'
import type { Account, AccountUsageStatsResponse } from '@/types'
import { deferred } from '@/features/user/__tests__/helpers'

const api = vi.hoisted(() => ({ getStats: vi.fn() }))
const charts = vi.hoisted(() => ({ line: [] as Array<{ data: Record<string, any>; options: Record<string, any> }> }))
const dark = vi.hoisted(() => ({ state: { value: false } }))
vi.mock('@/api/admin', () => ({ adminAPI: { accounts: { getStats: api.getStats } } }))
vi.mock('@/lib/vueChartShim', async () => {
  const { forwardRef } = await import('react')
  return { Line: forwardRef(function LineMock(props: { data: Record<string, any>; options: Record<string, any> }, _ref: unknown) {
    charts.line.push(props)
    return <div data-testid="line-chart" />
  }) }
})
vi.mock('@/components/charts/ModelDistributionChart', () => ({ ModelDistributionChart: () => <div data-testid="model-chart" /> }))
vi.mock('@/components/charts/EndpointDistributionChart', () => ({ EndpointDistributionChart: () => <div data-testid="endpoint-chart" /> }))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/vueCompatServices')>()),
  useDocumentDarkMode: () => dark.state,
}))
vi.mock('@/lib/vueCompat', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/vueCompat')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const account = { id: 42, name: 'Primary account', status: 'active' } as Account
const fullStats = (): AccountUsageStatsResponse => ({
  history: [
    { date: '2026-01-01', label: '2026-01-01', actual_cost: 1, user_cost: 0.5, requests: 10 },
    { date: '2026-01-02', label: '2026-01-02', actual_cost: 2, user_cost: 1, requests: 20 },
  ],
  summary: {
    total_cost: 1500, total_user_cost: 2.5, total_standard_cost: 0.025, total_requests: 2_500_000,
    total_tokens: 2_000_000_000, avg_daily_cost: 0.005, avg_daily_user_cost: 0.02, avg_daily_requests: 1500,
    avg_daily_tokens: 2_500_000, avg_duration_ms: 1500, actual_days_used: 7, days: 30,
    today: { date: '2026-01-02', cost: 0.5, user_cost: 0.25, requests: 25, tokens: 1500 },
    highest_cost_day: { date: '2026-01-02', label: '2026-01-02', cost: 2, user_cost: 1, requests: 20 },
    highest_request_day: { date: '2026-01-02', label: '2026-01-02', cost: 2, user_cost: 1, requests: 20 },
  },
  models: [{ model: 'gpt-5', requests: 10 } as never],
  endpoints: [{ endpoint: '/v1/chat', requests: 10 } as never],
  upstream_endpoints: [{ endpoint: '/chat/completions', requests: 10 } as never],
})
const minimalStats = (): AccountUsageStatsResponse => ({
  history: [],
  summary: {
    total_cost: 0, total_user_cost: 0, total_standard_cost: 0, total_requests: 0, total_tokens: 0,
    avg_daily_cost: 0, avg_daily_user_cost: 0, avg_daily_requests: 0, avg_daily_tokens: 0,
    avg_duration_ms: 250, actual_days_used: 0, days: 0,
    today: null, highest_cost_day: null, highest_request_day: null,
  },
  models: [], endpoints: [], upstream_endpoints: [],
})

function Harness({ value = account, onClose }: { value?: Account | null; onClose?: () => void }) {
  const [show, setShow] = useState(false)
  return <>
    <button onClick={() => setShow(true)}>open stats</button>
    <AccountStatsModal show={show} account={value} onClose={onClose ? () => { setShow(false); onClose() } : undefined} />
  </>
}

beforeEach(() => {
  vi.resetAllMocks()
  charts.line.length = 0
  dark.state.value = false
  api.getStats.mockResolvedValue(fullStats())
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

function registerCases(_componentName: 'legacy' | 'admin') {
  it('loads 30-day stats when opened, formats summary values, and renders chart data and callbacks', async () => {
    render(<Harness />)
    expect(api.getStats).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('open stats'))
    await waitFor(() => expect(api.getStats).toHaveBeenCalledWith(42, 30))
    expect(screen.getByText('Primary account')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.last30DaysUsage')).toBeInTheDocument()
    for (const value of ['$1.50K', '$2.50', '$0.025', '2.50M', '$0.0050', '1.50K', '2.00B', '$0.500', '1.50s', '25']) {
      expect(document.body.textContent).toContain(value)
    }
    const chart = charts.line.at(-1)!
    expect(chart.data.labels).toEqual(['2026-01-01', '2026-01-02'])
    expect((chart.data.datasets as Array<{ data: number[] }>).map(dataset => dataset.data)).toEqual([[1, 2], [0.5, 1], [10, 20]])
    const options = chart.options
    expect(options.plugins.tooltip.callbacks.label({ dataset: { label: 'usage.accountBilled (USD)' }, raw: 1.5 })).toBe('usage.accountBilled (USD): $1.50')
    expect(options.plugins.tooltip.callbacks.label({ dataset: { label: 'admin.accounts.stats.requests' }, raw: 1500 })).toBe('admin.accounts.stats.requests: 1.50K')
    expect(options.scales.y.ticks.callback(1500)).toBe('$1.50K')
    expect(options.scales.y1.ticks.callback(2500000)).toBe('2.50M')
    expect(options.scales.x.grid.color).toBe('#e5e5e5')
    expect(options.plugins.legend.labels.color).toBe('#525252')
  })

  it('uses dark theme chart colors when dark mode is active', async () => {
    dark.state.value = true
    render(<Harness />)
    fireEvent.click(screen.getByText('open stats'))
    await screen.findByText('$1.50K')
    const options = charts.line.at(-1)!.options
    expect(options.scales.x.grid.color).toBe('#404040')
    expect(options.plugins.legend.labels.color).toBe('#e5e5e5')
  })

  it('renders empty fallbacks and millisecond durations for missing summary fields', async () => {
    api.getStats.mockResolvedValueOnce(minimalStats())
    render(<Harness />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('admin.dashboard.noDataAvailable')).toBeInTheDocument()
    expect(document.body.textContent).toContain('$0.0000')
    expect(screen.getByText('250ms')).toBeInTheDocument()
    expect(screen.queryByTestId('line-chart')).not.toBeInTheDocument()
    expect(document.body.textContent).toContain('-')
  })

  it('shows loading while fetching and clears stats when closed', async () => {
    const pending = deferred<AccountUsageStatsResponse>()
    api.getStats.mockReturnValueOnce(pending.promise).mockResolvedValue(fullStats())
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByRole('status')).toBeInTheDocument()
    await act(async () => pending.resolve(fullStats()))
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(screen.getByText('$1.50K')).toBeInTheDocument()
    fireEvent.click(screen.getByText('common.close'))
    expect(onClose).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('clears stats and logs an error when loading fails, and skips loading without an account', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    api.getStats.mockRejectedValueOnce(new Error('stats unavailable'))
    const failed = render(<Harness />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('admin.accounts.stats.noData')).toBeInTheDocument()
    expect(error).toHaveBeenCalledWith('Failed to load account stats:', expect.any(Error))
    failed.unmount()

    api.getStats.mockClear()
    render(<Harness value={null} />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('admin.accounts.stats.noData')).toBeInTheDocument()
    expect(api.getStats).not.toHaveBeenCalled()
  })

  it('emits close from the footer action and renders non-active account headers', async () => {
    const onClose = vi.fn()
    api.getStats.mockResolvedValueOnce(fullStats())
    render(<Harness value={{ id: 7, name: 'Paused account', status: 'disabled' } as Account} onClose={onClose} />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('Paused account')).toBeInTheDocument()
    expect(screen.getByText('disabled')).toBeInTheDocument()
    fireEvent.click(screen.getByText('common.close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
}

describe('account modal usage statistics', () => { registerCases('legacy') })
describe('admin account modal usage statistics', () => { registerCases('admin') })
