import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18next from 'i18next'
import ChannelStatusV2View from '../channelStatus/ChannelStatusV2View'
import { deferred, renderUser } from './helpers'

const flags = vi.hoisted(() => ({ throughputHidden: false, rankingHidden: false }))
const matrixProps = vi.hoisted(() => ({ current: null as null | Record<string, any> }))
const trendProps = vi.hoisted(() => ({ current: null as null | Record<string, any> }))
const locationState = vi.hoisted(() => ({ search: '', navigate: null as unknown as ReturnType<typeof vi.fn> }))
vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useLocation: () => ({ pathname: '/', search: locationState.search, hash: '', state: null, key: 'default' }),
    useNavigate: () => locationState.navigate,
  }
})
vi.mock('@/utils/featureFlags', () => ({
  isChannelMonitorThroughputHidden: () => flags.throughputHidden,
  isChannelMonitorUserRankingHidden: () => flags.rankingHidden,
}))
vi.mock('@/features/channel-monitor-v2/RelayPulseMatrix', () => ({
  default: (props: Record<string, any>) => {
    matrixProps.current = props
    return <div data-testid="matrix" />
  },
}))
vi.mock('@/features/channel-monitor-v2/MonitorTrendChart', () => ({
  default: (props: Record<string, any>) => {
    trendProps.current = props
    return <div data-testid="trend-chart" />
  },
}))

const mocks = vi.hoisted(() => ({
  list: vi.fn(), detail: vi.fn(), dimensions: vi.fn(), snapshot: vi.fn(), matrix: vi.fn(), models: vi.fn(), errors: vi.fn(), users: vi.fn(), status: vi.fn(),
}))
vi.mock('@/api/channelMonitor', () => ({ channelMonitorUserAPI: { list: mocks.list, status: mocks.detail }, list: mocks.list, status: mocks.detail }))
vi.mock('@/api/channelMonitorV2', () => ({ getDimensions: mocks.dimensions, getSnapshot: mocks.snapshot, getMatrix: mocks.matrix, getModels: mocks.models, getErrors: mocks.errors, getUsers: mocks.users }))
vi.mock('@/api/channelMonitorV3', () => ({ getStatusSnapshot: mocks.status }))

const coverage = {
  requested_start: '2026-12-01T00:00:00Z', requested_end: '2026-12-01T00:30:00Z',
  coverage_start: '2026-12-01T00:00:00Z', data_through: '2026-12-01T00:30:00Z',
  computed_at: '2026-12-01T00:30:00Z', aggregation_lag_seconds: 0, coverage_complete: true, bucket_seconds: 60,
}
const metric = {
  success_requests: 9, error_requests: 1, request_count: 10, token_count: 100, rpm: 12, tpm: 600,
  error_rate: 0.1, cache_rate: 0.5, cache_rate_numerator: 50, cache_rate_denominator: 100,
  ttft: { sample_count: 10, p50_ms: 100, p90_ms: 200, p95_ms: 300, avg_ms: 150 },
  duration: { sample_count: 10, p50_ms: 200, p90_ms: 300, p95_ms: 400, avg_ms: 250 },
}
const health = { overall: 'warning', error_rate: 'warning', ttft: 'healthy', cache: 'unknown', score: 55, minimum_sample: 10 }
const v2Snapshot = (overrides: Record<string, unknown> = {}) => ({
  config: { refresh_interval_seconds: 300 }, coverage, metrics: metric, health, trend: [], ...overrides,
})
const platformRow = { platform: 'openai', metrics: metric, health, buckets: [] }
const groupRow = { ...platformRow, group_id: 7, group_name: 'Group Seven' }
const dims = {
  platforms: [
    { value: 'openai', label: 'OpenAI', request_count: 5 },
    { value: 'claude', label: 'Claude', request_count: 2 },
  ],
  groups: [
    { id: 1, name: 'Group A', platform: 'openai', request_count: 3 },
    { id: 2, name: '', platform: 'claude', request_count: 1 },
    { id: 3, name: 'No Platform', request_count: 1 },
  ],
  models: [],
}

function setLocation(search = '') {
  locationState.search = search
  locationState.navigate = vi.fn()
}
function bodyText() {
  return document.body.textContent || ''
}
function statCard(label: string) {
  return Array.from(document.querySelectorAll('.stat-card')).find(card => card.textContent?.includes(label))!
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
  flags.throughputHidden = false
  flags.rankingHidden = false
  localStorage.clear()
  setLocation('')
  mocks.dimensions.mockResolvedValue(dims)
  mocks.snapshot.mockResolvedValue(v2Snapshot())
  mocks.matrix.mockResolvedValue({ coverage, group_by: 'platform', items: [platformRow] })
  mocks.models.mockResolvedValue({ coverage, items: [] })
  mocks.errors.mockResolvedValue({ coverage, items: [] })
  mocks.users.mockResolvedValue({ coverage, items: [] })
})
afterEach(() => {
  vi.restoreAllMocks()
  setLocation('')
})

describe('ChannelStatusV2 behavior branches', () => {
  it('shows loading placeholders, empty states, hidden flags, trend loading and helper branches', async () => {
    flags.throughputHidden = true
    flags.rankingHidden = true
    setLocation('?tab=users')
    const intervals: Array<{ cb: () => void; ms: number }> = []
    const setIntervalSpy = vi.spyOn(window, 'setInterval').mockImplementation(((cb: TimerHandler, ms?: number) => {
      intervals.push({ cb: cb as () => void, ms: ms ?? 0 })
      return 4321
    }) as unknown as typeof window.setInterval)
    const refreshTimer = () => intervals.filter(interval => interval.ms >= 1000).at(-1)!
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval').mockImplementation((() => {}) as unknown as typeof window.clearInterval)
    const snapshotPending = deferred<any>()
    const matrixPending = deferred<any>()
    const modelsPending = deferred<any>()
    mocks.snapshot.mockReturnValueOnce(snapshotPending.promise)
    mocks.matrix.mockReturnValueOnce(matrixPending.promise)
    mocks.models.mockReturnValueOnce(modelsPending.promise)
    const view = await renderUser(<ChannelStatusV2View />)
    await waitFor(() => expect(document.querySelectorAll('.animate-pulse').length).toBeGreaterThanOrEqual(4))
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Models', 'Error reasons'])
    expect(screen.queryByRole('tab', { name: 'User ranking' })).not.toBeInTheDocument()
    expect(bodyText()).toContain('Loading...')

    await act(async () => {
      snapshotPending.resolve(v2Snapshot())
      matrixPending.resolve({ coverage, group_by: 'platform', items: [platformRow] })
    })
    await waitFor(() => expect(screen.getByTestId('matrix')).toBeInTheDocument())
    await waitFor(() => expect(bodyText()).toContain('Loading...'))
    await act(async () => { modelsPending.resolve({ coverage, items: [] }) })
    await waitFor(() => expect(bodyText()).toContain('No data to display'))
    expect(bodyText()).toContain('Try changing the time range or filters')
    expect(mocks.users).not.toHaveBeenCalled()
    expect(matrixProps.current?.rows).toEqual([platformRow])
    await waitFor(() => expect(screen.getByTitle('Refresh')).toBeEnabled())

    const modelRows = [
      { platform: 'openai', model: 'no-health', metrics: metric },
      { platform: 'openai', model: 'healthy-string', metrics: metric, health: 'healthy' },
      { platform: 'openai', model: 'scored', metrics: metric, health },
      { platform: 'openai', model: 'critical', metrics: metric, health: { overall: 'critical', minimum_sample: 1 } },
    ]
    mocks.snapshot.mockResolvedValueOnce(v2Snapshot({
      coverage: { ...coverage, coverage_complete: false, bootstrap: { active: true, progress_percent: 10 } },
    }))
    mocks.matrix.mockResolvedValueOnce({ coverage, group_by: 'platform_group', items: [platformRow] })
    mocks.models.mockResolvedValueOnce({ coverage, items: modelRows })
    fireEvent.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(bodyText()).toContain('Building historical monitor data'))
    expect(bodyText()).toContain('passive aggregation silently fills')
    await waitFor(() => expect(document.querySelectorAll('tbody .status-dot')).toHaveLength(4))
    const dots = Array.from(document.querySelectorAll('tbody .status-dot')).map(dot => dot.getAttribute('class'))
    expect(dots).toContain('status-dot health-unknown')
    expect(dots).toContain('status-dot health-healthy')
    expect(dots.some(className => className?.includes('health-score'))).toBe(true)
    expect(dots).toContain('status-dot health-critical')
    expect(screen.getByText(/^Updated to .+/)).toBeInTheDocument()
    const ttftCard = statCard('First token P50')
    expect(ttftCard.getAttribute('title')).toContain('AVG 150ms')
    expect(ttftCard.getAttribute('title')).toContain('P90 200ms')
    expect(ttftCard.textContent).toContain('AVG 150ms')
    expect(ttftCard.textContent).toContain('P90 200ms')
    expect(refreshTimer().ms).toBe(10000)
    await waitFor(() => expect(screen.getByTitle('Refresh')).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: 'Line chart' }))
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument()
    expect(trendProps.current?.loading).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Pulse matrix' }))
    expect(screen.getByTestId('matrix')).toBeInTheDocument()

    mocks.errors.mockResolvedValueOnce({ coverage, items: [
      { category: 'content_policy', count: 5, rate: 0.5, ignored: false },
      { category: 'custom_unknown', count: 2, rate: 0.2, ignored: true },
    ] })
    fireEvent.click(screen.getByRole('tab', { name: 'Error reasons' }))
    expect(await screen.findByText('Content policy')).toBeInTheDocument()
    expect(screen.getByText('custom_unknown')).toBeInTheDocument()
    expect(screen.getByText('Ignored')).toBeInTheDocument()
    const unknownRow = screen.getByRole('button', { name: /custom_unknown/ })
    fireEvent.click(unknownRow)
    expect(await screen.findByText('Category rates only (sample messages are admin-only)')).toBeInTheDocument()
    fireEvent.click(unknownRow)
    expect(screen.queryByText('Category rates only (sample messages are admin-only)')).not.toBeInTheDocument()

    const originalExists = i18next.exists.bind(i18next)
    const existsSpy = vi.spyOn(i18next, 'exists').mockImplementation(((key: string | string[], options?: any) => {
      const first = Array.isArray(key) ? key[0] : key
      return first === 'channelMonitorV2.errorCategories.content_policy' ? false : originalExists(key as string, options)
    }) as typeof i18next.exists)
    mocks.errors.mockResolvedValueOnce({ coverage, items: [{ category: 'content_policy', count: 5, rate: 0.5, ignored: false }] })
    fireEvent.click(screen.getByTitle('Refresh'))
    expect(await screen.findByText('content_policy')).toBeInTheDocument()
    existsSpy.mockRestore()
    await waitFor(() => expect(screen.getByTitle('Refresh')).toBeEnabled())

    mocks.snapshot.mockResolvedValue(v2Snapshot())
    mocks.matrix.mockResolvedValue({ coverage, group_by: 'platform', items: [platformRow] })
    mocks.errors.mockResolvedValue({ coverage, items: [] })
    fireEvent.click(screen.getByRole('combobox', { name: 'Group by' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Platform' }))
    await waitFor(() => expect(matrixProps.current?.rows).toEqual([platformRow]))
    mocks.matrix.mockResolvedValueOnce({ coverage, group_by: 'platform_group', items: [platformRow, groupRow, { ...groupRow, group_id: 0 }] })
    fireEvent.click(screen.getByRole('combobox', { name: 'Group by' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Platform / Group' }))
    await waitFor(() => expect(matrixProps.current?.rows.map((row: any) => row.group_id)).toEqual([7]))
    mocks.matrix.mockResolvedValueOnce({ coverage, group_by: 'platform_group_model', items: [platformRow, groupRow] })
    fireEvent.click(screen.getByRole('combobox', { name: 'Group by' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Platform / Group / Model' }))
    await waitFor(() => expect(matrixProps.current?.rows.map((row: any) => row.group_id)).toEqual([7]))
    await waitFor(() => expect(bodyText()).not.toContain('Updating data'))

    const calls = mocks.snapshot.mock.calls.length
    await act(async () => {
      refreshTimer().cb()
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    await waitFor(() => expect(mocks.snapshot.mock.calls.length).toBe(calls + 1))
    await waitFor(() => expect(bodyText()).not.toContain('Updating data'))

    const pendingRefresh = deferred<any>()
    mocks.snapshot.mockReturnValueOnce(pendingRefresh.promise)
    fireEvent.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(mocks.snapshot.mock.calls.length).toBe(calls + 2))
    await act(async () => {
      refreshTimer().cb()
      await Promise.resolve()
    })
    expect(mocks.snapshot.mock.calls.length).toBe(calls + 2)
    await act(async () => { pendingRefresh.resolve(v2Snapshot()) })
    await waitFor(() => expect(bodyText()).not.toContain('Updating data'))
    expect(mocks.snapshot.mock.calls.length).toBe(calls + 2)
    view.unmount()

    flags.throughputHidden = false
    mocks.snapshot.mockResolvedValue(v2Snapshot({
      metrics: { ...metric, rpm: 1.234, tpm: 600, ttft: { sample_count: 0, p50_ms: null, p90_ms: null, p95_ms: null, avg_ms: null } },
    }))
    mocks.matrix.mockResolvedValue({ coverage, group_by: 'platform', items: [platformRow] })
    mocks.models.mockResolvedValue({ coverage, items: [] })
    const metricsView = await renderUser(<ChannelStatusV2View />)
    await waitFor(() => expect(document.querySelector('.stat-card[title="10"]')).not.toBeNull())
    expect(document.querySelector('.stat-card[title="1.23"]')).not.toBeNull()
    const missingTtft = statCard('First token P50')
    expect(missingTtft.getAttribute('title')).toBe('-')
    expect(missingTtft.querySelector('strong')?.textContent).toBe('-')
    expect(missingTtft.querySelector('strong')?.className).toContain('surface-muted')
    metricsView.unmount()
    setIntervalSpy.mockRestore()
    clearIntervalSpy.mockRestore()
  }, 15_000)
})
