import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GroupDistributionChart } from './GroupDistributionChart'
import { ModelDistributionChart } from './ModelDistributionChart'
import { EndpointDistributionChart } from './EndpointDistributionChart'
import { GroupEndpointDistributionCard } from './GroupEndpointDistributionCard'
import { TokenUsageTrend } from './TokenUsageTrend'
import { DailyRevenueChart } from '@/components/admin/payment/DailyRevenueChart'
import OpsLatencyChart from '@/views/admin/ops/components/OpsLatencyChart'
import { consoleCardAlpha } from '@/utils/consoleAppearanceState'

const mocks = vi.hoisted(() => ({
  getUserBreakdown: vi.fn(),
  charts: [] as Array<{ data: unknown; options: { plugins: { tooltip: Record<string, unknown> } } }>,
}))
vi.mock('@/api/admin/dashboard', () => ({ getUserBreakdown: mocks.getUserBreakdown, default: { getUserBreakdown: mocks.getUserBreakdown } }))
vi.mock('react-chartjs-2', () => {
  const Chart = ({ data, options }: { data: unknown; options: { plugins: { tooltip: Record<string, unknown> } } }) => {
    mocks.charts.push({ data, options })
    return <div data-testid="chart-data">{JSON.stringify(data)}</div>
  }
  return { Doughnut: Chart, Line: Chart, Bar: Chart }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => {
      if (key === 'admin.redeem.userPrefix') return `User #${values?.id}`
      return key
    },
  }),
}))

const usage = { requests: 7, total_tokens: 800, actual_cost: 1.25, account_cost: 2.5, cost: 3.75 }
const user = { user_id: 42, email: 'long-user-name@example.com', ...usage }
const distributionCases = [
  { name: 'model with account cost', Component: ModelDistributionChart, props: { modelStats: [{ model: 'model-a', ...usage }] }, accountCost: true, query: { model: 'model-a', model_source: 'requested' } },
  { name: 'model without account cost', Component: ModelDistributionChart, props: { modelStats: [{ model: 'model-a', ...usage }], showAccountCost: false }, accountCost: false, query: { model: 'model-a', model_source: 'requested' } },
  { name: 'group with account cost', Component: GroupDistributionChart, props: { groupStats: [{ group_id: 1, group_name: 'group-a', ...usage }] }, accountCost: true, query: { group_id: 1 } },
  { name: 'group without account cost', Component: GroupDistributionChart, props: { groupStats: [{ group_id: 1, group_name: 'group-a', ...usage }], showAccountCost: false }, accountCost: false, query: { group_id: 1 } },
  { name: 'endpoint', Component: EndpointDistributionChart, props: { endpointStats: [{ endpoint: '/v1/messages', ...usage }] }, accountCost: false, query: { endpoint: '/v1/messages', endpoint_type: 'inbound' } },
  { name: 'endpoint with account cost', Component: EndpointDistributionChart, props: { endpointStats: [{ endpoint: '/v1/messages', ...usage }], showAccountCost: true }, accountCost: true, query: { endpoint: '/v1/messages', endpoint_type: 'inbound' } },
] as const

beforeEach(() => { mocks.getUserBreakdown.mockReset(); mocks.charts.length = 0; consoleCardAlpha.value = 1; document.documentElement.classList.remove('dark') })
afterEach(() => { document.documentElement.classList.remove('dark'); vi.restoreAllMocks() })
const chartData = () => JSON.parse(screen.getByTestId('chart-data').textContent!) as { labels: string[]; datasets: Array<{ data: number[]; backgroundColor: string[] }> }
const tooltip = () => mocks.charts.at(-1)!.options.plugins.tooltip
const label = (name: string, raw: number, data: number[]) => (tooltip().callbacks as { label: (context: unknown) => string }).label({ label: name, raw, dataset: { data } })

describe.each(distributionCases)('$name expanded user breakdown', ({ Component, props, accountCost, query }) => {
  const mount = () => render(<Component {...props} startDate="2026-10-01" endDate="2026-10-08" />)
  it('renders labeled summary and user leaf cards, then collapses without a table', async () => {
    mocks.getUserBreakdown.mockResolvedValue({ users: [user] })
    mount()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    const card = screen.getByTestId('distribution-card'); const trigger = within(card).getByTestId('distribution-card-trigger')
    expect(within(trigger).getByText('800')).toBeInTheDocument()
    expect(within(trigger).getByText('100.0%')).toBeInTheDocument()
    const metrics = within(trigger).getAllByText(/^(admin\.dashboard\.)?(requests|actual|accountCost|standard)$/).map(element => element.textContent)
    expect(metrics).toEqual(['admin.dashboard.requests', 'admin.dashboard.actual', ...(accountCost ? ['admin.dashboard.accountCost'] : []), 'admin.dashboard.standard'])
    await userEvent.click(trigger)
    expect(mocks.getUserBreakdown).toHaveBeenCalledExactlyOnceWith({ start_date: '2026-10-01', end_date: '2026-10-08', ...query })
    const leaf = within(card).getByTestId('distribution-breakdown-item')
    expect(leaf).toHaveClass('dist-leaf')
    expect(within(leaf).getByText(user.email)).toBeInTheDocument()
    expect(within(leaf).getByText('800')).toBeInTheDocument()
    expect(within(leaf).getByText('100.0%')).toBeInTheDocument()
    expect(within(leaf).queryByText('admin.dashboard.accountCost')).toBe(accountCost ? within(leaf).getByText('admin.dashboard.accountCost') : null)
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../styles/distribution.css'), 'utf8')
    expect(css).toMatch(/\.dist-card\s*\{[^}]*border-radius: var\(--surface-radius-item\);[^}]*border: 1px solid var\(--surface-edge\)/)
    expect(css).toMatch(/\.dist-leaf\s*\{[^}]*border-radius: var\(--surface-radius-item\);[^}]*border: 1px solid var\(--surface-edge\)/)
    await userEvent.click(trigger)
    expect(within(card).queryByTestId('distribution-breakdown')).not.toBeInTheDocument()
    expect(card).not.toHaveTextContent(user.email)
  })

  it('shows loading and empty states inside the expanded card', async () => {
    let resolve!: (value: { users: typeof user[] }) => void
    mocks.getUserBreakdown.mockReturnValue(new Promise(done => { resolve = done }))
    mount()
    const card = screen.getByTestId('distribution-card'); const trigger = within(card).getByTestId('distribution-card-trigger')
    await userEvent.click(trigger)
    expect(within(card).getByTestId('distribution-breakdown-loading')).toBeInTheDocument()
    await act(async () => { resolve({ users: [] }) })
    expect(within(card).getByTestId('distribution-breakdown-empty')).toHaveTextContent('admin.dashboard.noDataAvailable')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

const stats = { requests: 10, total_tokens: 1000, actual_cost: 0.2, account_cost: 0.1, cost: 1 }
const recordCases = [
  { name: 'group', Component: GroupDistributionChart, props: { groupStats: [{ ...stats, group_id: 1, group_name: 'Group A' }, { ...stats, group_id: 2, group_name: 'Group B' }] } },
  { name: 'endpoint', Component: EndpointDistributionChart, props: { endpointStats: [{ ...stats, endpoint: '/v1/responses' }, { ...stats, endpoint: '/v1/messages' }] } },
  { name: 'model', Component: ModelDistributionChart, props: { modelStats: ['model-a', 'model-b'].map(model => ({ ...stats, model })) } },
] as const

describe.each(recordCases)('$name distribution record cards', ({ Component, props }) => {
  it('renders separate parent and leaf cards and expands only the selected record', async () => {
    let resolve!: (value: { users: typeof user[] }) => void
    mocks.getUserBreakdown.mockReturnValue(new Promise(done => { resolve = done }))
    render(<Component {...props} />)
    const cards = screen.getAllByTestId('distribution-card')
    expect(cards).toHaveLength(2)
    expect(document.querySelector('.record-group')).not.toBeInTheDocument()
    const trigger = within(cards[0]!).getByTestId('distribution-card-trigger')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    expect(cards[0]).toHaveClass('is-expanded')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(within(cards[0]!).getByTestId('distribution-breakdown-loading')).toBeInTheDocument()
    const users = [1, 2].map(user_id => ({ ...stats, user_id, email: `user${user_id}@example.com`, total_tokens: 500 }))
    await act(async () => { resolve({ users }) })
    const leaves = within(cards[0]!).getAllByTestId('distribution-breakdown-item')
    expect(leaves).toHaveLength(2)
    expect(leaves[0]).toHaveTextContent('user1@example.com')
    expect(leaves[1]).toHaveTextContent('user2@example.com')
    expect(leaves.every(leaf => leaf.classList.contains('dist-leaf'))).toBe(true)
    expect(within(cards[1]!).queryByTestId('distribution-breakdown')).not.toBeInTheDocument()
    await userEvent.click(trigger)
    expect(within(cards[0]!).queryByTestId('distribution-breakdown')).not.toBeInTheDocument()
  })

  it('shows an empty details response inside the expanded container', async () => {
    mocks.getUserBreakdown.mockResolvedValue({ users: [] })
    render(<Component {...props} />)
    const card = screen.getAllByTestId('distribution-card')[0]!
    await userEvent.click(within(card).getByTestId('distribution-card-trigger'))
    expect(within(card).getByTestId('distribution-breakdown-empty')).toHaveTextContent('admin.dashboard.noDataAvailable')
    expect(within(card).getByTestId('distribution-breakdown-empty')).toHaveClass('dist-leaf-empty')
  })
})

const modelStats = [
  { model: 'model-a', requests: 8, total_tokens: 1000, cost: 1.5, actual_cost: 0.2 },
  { model: 'model-b', requests: 3, total_tokens: 500, cost: 0.5, actual_cost: 1.4 },
]
const groupStats = [
  { group_id: 1, group_name: 'group-a', requests: 9, total_tokens: 1200, cost: 1.8, actual_cost: 0.1 },
  { group_id: 2, group_name: 'group-b', requests: 4, total_tokens: 600, cost: 0.7, actual_cost: 0.9 },
]

describe('distribution metric and ranking policy', () => {
  it('uses tokens and token ordering by default for models', () => {
    render(<ModelDistributionChart modelStats={modelStats} />)
    expect(chartData().labels).toEqual(['model-a', 'model-b'])
    expect(chartData().datasets[0]!.data).toEqual([1000, 500])
    expect(label('model-a', 1000, [1000, 500])).toBe('model-a: 1.00K (66.7%)')
  })

  it('uses actual cost and reorders model rows and tooltips', () => {
    render(<ModelDistributionChart modelStats={modelStats} metric="actual_cost" />)
    expect(chartData().labels).toEqual(['model-b', 'model-a'])
    expect(chartData().datasets[0]!.data).toEqual([1.4, 0.2])
    expect(screen.getAllByTestId('distribution-card')[0]).toHaveTextContent('model-b')
    expect(label('model-b', 1.4, [1.4, 0.2])).toBe('model-b: $1.40 (87.5%)')
  })

  it('hides account cost for user usage stats without that field', () => {
    render(<ModelDistributionChart modelStats={modelStats} showAccountCost={false} />)
    expect(screen.queryByText('admin.dashboard.accountCost')).not.toBeInTheDocument()
    expect(within(screen.getAllByTestId('distribution-card')[0]!).getAllByText(/^(admin\.dashboard\.)?(requests|actual|standard)$/)).toHaveLength(3)
  })

  it('uses dashboard user labels and a dedicated Others color and remainder', async () => {
    render(<ModelDistributionChart modelStats={[]} enableRankingView rankingItems={[
      { user_id: 1, email: 'alpha@example.com', username: 'alpha', actual_cost: 12, requests: 10, tokens: 1000 },
      { user_id: 2, email: 'beta@example.com', username: '   ', actual_cost: 8, requests: 6, tokens: 600 },
      { user_id: 3, email: '   ', username: '', actual_cost: 0, requests: 0, tokens: 0 },
    ]} rankingTotalActualCost={30} rankingTotalRequests={20} rankingTotalTokens={2000} />)
    await userEvent.click(screen.getByRole('button', { name: 'admin.dashboard.viewSpendingRanking' }))
    expect(chartData().labels).toEqual(['#1 alpha', '#2 beta@example.com', '#3 User #3', 'admin.dashboard.spendingRankingOther'])
    expect(chartData().datasets[0]!.data).toEqual([12, 8, 0, 10])
    expect(chartData().datasets[0]!.backgroundColor[3]).toBe('#94a3b8')
    expect(chartData().datasets[0]!.backgroundColor[3]).not.toBe(chartData().datasets[0]!.backgroundColor[0])
    const rows = screen.getAllByTestId('distribution-card')
    expect(rows).toHaveLength(4)
    expect(rows[0]).toHaveTextContent('alpha')
    expect(rows[0]).not.toHaveTextContent('alpha@example.com')
    expect(rows[1]).toHaveTextContent('beta@example.com')
    expect(rows[2]).toHaveTextContent('User #3')
    expect(rows[3]).toHaveTextContent('admin.dashboard.spendingRankingOther')
    expect(rows[3]).toHaveTextContent('$10.00')
    expect(rows[3]).toHaveTextContent('400')
  })

  it('uses group tokens by default', () => {
    render(<GroupDistributionChart groupStats={groupStats} />)
    expect(chartData().labels).toEqual(['group-a', 'group-b'])
    expect(chartData().datasets[0]!.data).toEqual([1200, 600])
    expect(label('group-a', 1200, [1200, 600])).toBe('group-a: 1.20K (66.7%)')
  })

  it('uses group actual cost and reorders rows', () => {
    render(<GroupDistributionChart groupStats={groupStats} metric="actual_cost" />)
    expect(chartData().labels).toEqual(['group-b', 'group-a'])
    expect(chartData().datasets[0]!.data).toEqual([0.9, 0.1])
    expect(label('group-b', 0.9, [0.9, 0.1])).toBe('group-b: $0.900 (90.0%)')
  })

  it('hides group account cost when unavailable', () => {
    render(<GroupDistributionChart groupStats={groupStats} showAccountCost={false} />)
    expect(screen.queryByText('admin.dashboard.accountCost')).not.toBeInTheDocument()
  })

  it('keeps token series without a cache hit rate dataset', () => {
    render(<TokenUsageTrend trendData={[{ date: '2026-05-08', requests: 1, input_tokens: 500, output_tokens: 100, cache_creation_tokens: 0, cache_read_tokens: 1500, total_tokens: 2100, cost: 0.01, actual_cost: 0.005 }]} />)
    expect(chartData().datasets.map(dataset => (dataset as unknown as { label: string }).label)).toEqual(['Input', 'Output', 'Cache Creation', 'Cache Read'])
  })

  it('defaults to groups and switches endpoint source and metric inline', async () => {
    render(<GroupEndpointDistributionCard workspace groupStats={[{ group_id: 1, group_name: 'default', requests: 3, total_tokens: 100, actual_cost: 0.5, account_cost: 0.4, cost: 0.6 }]}
      inboundEndpointStats={[{ endpoint: '/v1/messages', requests: 2, total_tokens: 80, actual_cost: 0.3, account_cost: 0.2, cost: 0.4 }]}
      upstreamEndpointStats={[{ endpoint: 'https://api.example.com', requests: 1, total_tokens: 50, actual_cost: 0.2, account_cost: 0.1, cost: 0.3 }]}
      endpointPathStats={[{ endpoint: '/messages', requests: 1, total_tokens: 40, actual_cost: 0.1, account_cost: 0.1, cost: 0.2 }]} />)
    expect(screen.getByRole('heading')).toHaveTextContent('admin.dashboard.groupDistribution')
    expect(screen.getByText('default')).toBeInTheDocument()
    expect(screen.queryByText('usage.inbound')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'admin.dashboard.viewEndpointDistribution' }))
    expect(screen.getByRole('heading')).toHaveTextContent('usage.endpointDistribution')
    expect(screen.getByText('/v1/messages')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'usage.upstream' }))
    expect(screen.getByText('https://api.example.com')).toBeInTheDocument()
    const cost = screen.getByRole('button', { name: 'admin.dashboard.metricActualCost' })
    await userEvent.click(cost)
    expect(cost).toHaveAttribute('aria-pressed', 'true')
    expect(chartData().datasets[0]!.data).toEqual([0.2])
  })
})

const tooltipCases = [
  { name: 'distribution', render: () => render(<GroupDistributionChart groupStats={groupStats} />) },
  { name: 'usage trend', render: () => render(<TokenUsageTrend trendData={[{ date: '2026-10-24', requests: 2, input_tokens: 40, output_tokens: 60, cache_creation_tokens: 0, cache_read_tokens: 0, total_tokens: 100, cost: 1, actual_cost: 1 }]} />) },
  { name: 'payment revenue', render: () => render(<DailyRevenueChart data={[{ date: '2026-10-24', amount: { USD: 10 }, count: 2 }]} />) },
  { name: 'latency histogram', render: () => render(<OpsLatencyChart latencyData={{ start_time: '2026-10-24T00:00:00Z', end_time: '2026-10-25T00:00:00Z', platform: 'openai', total_requests: 2, buckets: [{ range: '0-100ms', count: 2 }] }} loading={false} />) },
]

describe.each(tooltipCases)('$name mounted chart hover card', ({ render: renderChart }) => {
  it('follows published transparency and both themes live', async () => {
    renderChart()
    const light = { cornerRadius: 16, caretSize: 0, padding: 12, titleColor: '#221f1c', bodyColor: '#635e57', footerColor: '#221f1c', borderColor: 'rgba(120, 112, 102, 0.20)', borderWidth: 1 }
    const dark = { cornerRadius: 16, caretSize: 0, padding: 12, titleColor: '#f2f0ed', bodyColor: '#b8b3ac', footerColor: '#f2f0ed', borderColor: 'rgba(170, 162, 152, 0.22)', borderWidth: 1 }
    expect(tooltip()).toMatchObject({ ...light, backgroundColor: 'rgba(255, 255, 255, 1)' })
    act(() => { consoleCardAlpha.value = 0.55 })
    await waitFor(() => expect(tooltip()).toMatchObject({ ...light, backgroundColor: 'rgba(255, 255, 255, 0.55)' }))
    act(() => { consoleCardAlpha.value = 0 }); document.documentElement.classList.add('dark')
    await waitFor(() => expect(tooltip()).toMatchObject({ ...dark, backgroundColor: 'rgba(41, 38, 36, 0)' }))
    act(() => { consoleCardAlpha.value = 1 }); document.documentElement.classList.remove('dark')
    await waitFor(() => expect(tooltip()).toMatchObject({ ...light, backgroundColor: 'rgba(255, 255, 255, 1)' }))
  })
})
