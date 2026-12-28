import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountStatsModal from '../AccountStatsModal'
import type { Account, AccountUsageStatsResponse } from '@/types'
import { deferred } from '@/features/user/__tests__/helpers'

const api = vi.hoisted(() => ({ getStats: vi.fn() }))
const charts = vi.hoisted(() => ({
  line: [] as Array<{ data: Record<string, unknown>; options: Record<string, any> }>,
  models: [] as Array<Record<string, unknown>>,
  endpoints: [] as Array<Record<string, unknown>>,
}))
const dark = vi.hoisted(() => ({ state: { value: false } }))

vi.mock('@/api/admin', () => ({ adminAPI: { accounts: { getStats: api.getStats } } }))
vi.mock('@/lib/vueChartShim', async () => {
  const { forwardRef } = await import('react')
  return {
    Line: forwardRef(function LineMock(props: { data: Record<string, unknown>; options: Record<string, any> }, _ref: unknown) {
      charts.line.push(props)
      return <div data-testid="line-chart" />
    }),
  }
})
vi.mock('@/components/charts/ModelDistributionChart', () => ({
  ModelDistributionChart: (props: Record<string, unknown>) => { charts.models.push(props); return <div data-testid="model-chart" /> },
}))
vi.mock('@/components/charts/EndpointDistributionChart', () => ({
  EndpointDistributionChart: (props: Record<string, unknown>) => { charts.endpoints.push(props); return <div data-testid="endpoint-chart" /> },
}))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/vueCompatServices')>()),
  useDocumentDarkMode: () => dark.state,
}))
vi.mock('@/lib/vueCompat', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/vueCompat')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const account = { id: 7, name: 'Main account', status: 'active' } as Account
const stats: AccountUsageStatsResponse = {
  history: [{ date: '2026-12-01', label: 'Day 1', requests: 10, tokens: 100, cost: 1, actual_cost: 1250, user_cost: 12.5 }],
  summary: {
    days: 30, actual_days_used: 5, total_cost: 1250, total_user_cost: 12.5, total_standard_cost: 0.123,
    total_requests: 2_500_000, total_tokens: 2_000_000_000, avg_daily_cost: 0.0012, avg_daily_user_cost: 0.05,
    avg_daily_requests: 1500, avg_daily_tokens: 3_000_000, avg_duration_ms: 1500,
    today: { date: '2026-12-18', cost: 0.5, user_cost: 1.5, requests: 25, tokens: 4000 },
    highest_cost_day: { date: '2026-12-02', label: 'Best Cost', cost: 1001, user_cost: 0.009, requests: 20 },
    highest_request_day: { date: '2026-12-03', label: 'Best Requests', cost: 2001, user_cost: 2, requests: 3_000_001 },
  },
  models: [{ model: 'gpt-test' } as never],
  endpoints: [{ endpoint: '/v1/chat' } as never],
  upstream_endpoints: [{ endpoint: '/chat/completions' } as never],
}
const sparseStats: AccountUsageStatsResponse = {
  history: [],
  summary: {
    days: 30, actual_days_used: 0, total_cost: 0, total_user_cost: 0, total_standard_cost: 0,
    total_requests: 0, total_tokens: 0, avg_daily_cost: 0, avg_daily_user_cost: 0,
    avg_daily_requests: 0, avg_daily_tokens: 0, avg_duration_ms: 250,
    today: null, highest_cost_day: null, highest_request_day: null,
  },
  models: [], endpoints: [], upstream_endpoints: [],
}

function Harness({ initialAccount = account, onClose }: { initialAccount?: Account | null; onClose?: () => void }) {
  const [show, setShow] = useState(false)
  return <>
    <button onClick={() => setShow(true)}>open stats</button>
    <AccountStatsModal show={show} account={initialAccount} onClose={onClose ? () => { setShow(false); onClose() } : undefined} />
  </>
}

beforeEach(() => {
  vi.resetAllMocks()
  charts.line.length = 0
  charts.models.length = 0
  charts.endpoints.length = 0
  dark.state.value = false
  api.getStats.mockResolvedValue(stats)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('AccountStatsModal data lifecycle', () => {
  it('shows loading, renders formatted summaries/charts and reloads after closing instead of retaining stale stats', async () => {
    const pending = deferred<AccountUsageStatsResponse>()
    api.getStats.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(stats)
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    fireEvent.click(screen.getByText('open stats'))
    await waitFor(() => expect(api.getStats).toHaveBeenCalledWith(7, 30))
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.usageStatistics')).toBeInTheDocument()
    expect(screen.getByText('Main account')).toBeInTheDocument()
    expect(screen.getByText('active')).toHaveClass('bg-green-100/[0.15]')

    await act(async () => pending.resolve(stats))
    expect(await screen.findByText('$1.25K')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.stats.accumulatedCost').closest('p')).toHaveTextContent('$12.50')
    expect(screen.getByText('admin.accounts.stats.accumulatedCost').closest('p')).toHaveTextContent('$0.123')
    expect(screen.getByText('admin.accounts.stats.avgDailyCost').closest('.card')).toHaveTextContent('$0.0012')
    expect(screen.getByText('admin.accounts.stats.avgDailyCost').closest('.card')).toHaveTextContent('$0.050')
    expect(screen.getAllByText('$0.500')).toHaveLength(2)
    expect(screen.getByText('$1.00K')).toBeInTheDocument()
    expect(screen.getByText('$0.0090')).toBeInTheDocument()
    expect(screen.getByText('$2.00K')).toBeInTheDocument()
    expect(screen.getByText('$2.00')).toBeInTheDocument()
    expect(screen.getByText('2.50M')).toBeInTheDocument()
    expect(screen.getByText('1.50K')).toBeInTheDocument()
    expect(screen.getAllByText('3.00M')).toHaveLength(2)
    expect(screen.getByText('2.00B')).toBeInTheDocument()
    expect(screen.getAllByText('4.00K')).toHaveLength(2)
    expect(screen.getByText('1.50s')).toBeInTheDocument()
    expect(screen.getByText('Best Cost')).toBeInTheDocument()
    expect(screen.getByText('Best Requests')).toBeInTheDocument()
    expect(screen.getByText('5 / 30')).toBeInTheDocument()
    expect(screen.getByTestId('line-chart')).toBeInTheDocument()
    expect(screen.getByTestId('model-chart')).toBeInTheDocument()
    expect(screen.getAllByTestId('endpoint-chart')).toHaveLength(2)
    expect(charts.models[0]!.modelStats).toEqual(stats.models)
    expect(charts.endpoints[0]!.endpointStats).toEqual(stats.endpoints)
    expect(charts.endpoints[0]!.title).toBe('usage.inboundEndpoint')
    expect(charts.endpoints[1]!.endpointStats).toEqual(stats.upstream_endpoints)
    expect(charts.endpoints[1]!.title).toBe('usage.upstreamEndpoint')

    const chart = charts.line.at(-1)!
    expect(chart.data.labels).toEqual(['Day 1'])
    expect((chart.data.datasets as Array<{ data: number[] }>).map(dataset => dataset.data)).toEqual([[1250], [12.5], [10]])
    const options = chart.options
    expect(options.plugins.legend.labels.color).toBe('#525252')
    expect(options.scales.x.grid.color).toBe('#e5e5e5')
    expect(options.scales.y.ticks.callback('1250')).toBe('$1.25K')
    expect(options.scales.y1.ticks.callback('1500')).toBe('1.50K')
    const label = options.plugins.tooltip.callbacks.label
    expect(label({ dataset: { label: 'Account (USD)' }, raw: 1250 })).toBe('Account (USD): $1.25K')
    expect(label({ dataset: { label: 'Requests' }, raw: 1500 })).toBe('Requests: 1.50K')
    expect(label({ dataset: {}, raw: 25 })).toBe(': 25')

    fireEvent.click(screen.getByText('common.close'))
    expect(onClose).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    fireEvent.click(screen.getByText('open stats'))
    await waitFor(() => expect(api.getStats).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('$1.25K')).toBeInTheDocument()
  })

  it('handles sparse stats, null summaries and millisecond durations', async () => {
    api.getStats.mockResolvedValueOnce(sparseStats)
    render(<Harness />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('250ms')).toBeInTheDocument()
    expect(screen.getAllByText('-')).toHaveLength(2)
    expect(await screen.findByText('admin.dashboard.noDataAvailable')).toBeInTheDocument()
    expect(screen.queryByTestId('line-chart')).not.toBeInTheDocument()
    expect(screen.queryByText('admin.accounts.stats.noData')).not.toBeInTheDocument()
    expect(charts.line).toHaveLength(0)
    expect(charts.models[0]!.modelStats).toEqual([])
  })

  it('clears stats and reports no data after a load failure or a null account', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    api.getStats.mockRejectedValueOnce(new Error('stats offline'))
    const view = render(<Harness />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('admin.accounts.stats.noData')).toBeInTheDocument()
    expect(error).toHaveBeenCalledWith('Failed to load account stats:', expect.any(Error))
    expect(screen.queryByTestId('line-chart')).not.toBeInTheDocument()
    view.unmount()

    api.getStats.mockClear()
    render(<Harness initialAccount={null} />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('admin.accounts.stats.noData')).toBeInTheDocument()
    expect(api.getStats).not.toHaveBeenCalled()
  })

  it('renders dark chart colors, non-active status and emits close', async () => {
    dark.state.value = true
    const onClose = vi.fn()
    const inactive = { ...account, id: 9, name: 'Paused account', status: 'disabled' } as Account
    api.getStats.mockResolvedValueOnce(stats)
    render(<Harness initialAccount={inactive} onClose={onClose} />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('Paused account')).toBeInTheDocument()
    expect(screen.getByText('disabled')).toHaveClass('surface-inset')
    expect(screen.getByText('disabled')).not.toHaveClass('bg-green-100/[0.15]')
    const options = charts.line.at(-1)!.options
    expect(options.plugins.legend.labels.color).toBe('#e5e5e5')
    expect(options.scales.x.grid.color).toBe('#404040')
    expect(options.scales.y.grid.color).toBe('#404040')

    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('treats close as a no-op with no listener', async () => {
    api.getStats.mockResolvedValueOnce(stats)
    render(<Harness />)
    fireEvent.click(screen.getByText('open stats'))
    expect(await screen.findByText('$1.25K')).toBeInTheDocument()
    fireEvent.click(screen.getByText('common.close'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
