import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelStatusV1View from '../channelStatus/ChannelStatusV1View'
import ChannelStatusV2View from '../channelStatus/ChannelStatusV2View'
import ChannelStatusV3View from '../channelStatus/ChannelStatusV3View'
import { useAppStore } from '@/stores/app'
import { renderUser } from './helpers'

const flags = vi.hoisted(() => ({ throughputHidden: false, rankingHidden: false, quotaVisible: false }))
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
  isChannelMonitorQuotaVisible: () => flags.quotaVisible,
}))
vi.mock('react-chartjs-2', () => ({ Line: () => <div data-testid="trend-line" /> }))
vi.mock('chart.js', () => ({ Chart: { register: vi.fn() }, CategoryScale: {}, LinearScale: {}, PointElement: {}, LineElement: {}, Title: {}, Tooltip: {}, Legend: {}, Filler: {} }))

const mocks = vi.hoisted(() => ({
  list: vi.fn(), detail: vi.fn(), dimensions: vi.fn(), snapshot: vi.fn(), matrix: vi.fn(), models: vi.fn(), errors: vi.fn(), users: vi.fn(), status: vi.fn(),
}))
vi.mock('@/api/channelMonitor', () => ({ channelMonitorUserAPI: { list: mocks.list, status: mocks.detail }, list: mocks.list, status: mocks.detail }))
vi.mock('@/api/channelMonitorV2', () => ({ getDimensions: mocks.dimensions, getSnapshot: mocks.snapshot, getMatrix: mocks.matrix, getModels: mocks.models, getErrors: mocks.errors, getUsers: mocks.users }))
vi.mock('@/api/channelMonitorV3', () => ({ getStatusSnapshot: mocks.status }))

// Requirement: status views surface degraded/unavailable states without
// inventing healthy data, keep filters/ranges in query state, expose only
// permitted tabs/metrics, and derive V3 model/incident status from observations.
const metric = { request_count: 10, success_requests: 9, error_requests: 1, token_count: 1000, error_rate: 0.1, cache_rate: 0.5, cache_rate_numerator: 5, cache_rate_denominator: 10, rpm: 2, tpm: 120, ttft: { sample_count: 10, p50_ms: 100, p90_ms: 200, p95_ms: 300, avg_ms: 150 }, duration: { sample_count: 10, p50_ms: 500, p90_ms: 800, p95_ms: 900, avg_ms: 600 } }
const health = { overall: 'healthy', error_rate: 'healthy', ttft: 'healthy', cache: 'healthy', score: 90, minimum_sample: 1 }
const coverage = { requested_start: '2026-01-01T00:00:00Z', requested_end: '2026-01-01T01:00:00Z', coverage_start: '2026-01-01T00:00:00Z', data_through: '2026-01-01T01:00:00Z', computed_at: '2026-01-01T01:00:00Z', aggregation_lag_seconds: 0, coverage_complete: true, bucket_seconds: 60 }
const dims = {
  platforms: [{ value: 'openai', label: 'OpenAI', request_count: 5 }, { value: 'gemini', label: 'Gemini', request_count: 3 }, { value: 'anthropic', label: 'Anthropic', request_count: 2 }],
  groups: [{ id: 1, name: 'Alpha', platform: 'openai', request_count: 2 }, { id: 2, name: 'Beta', platform: 'anthropic', request_count: 1 }, { id: 3, name: 'Shared', request_count: 1 }],
  models: [{ value: 'gpt', label: 'gpt', platform: 'openai', request_count: 2 }, { value: 'claude', label: 'claude', platform: 'anthropic', request_count: 1 }, { value: 'm', label: 'openai / m', platform: 'openai', request_count: 1 }],
}
const v2Snapshot = (overrides: Record<string, unknown> = {}) => ({ config: { refresh_interval_seconds: 300 }, coverage, metrics: metric, health, trend: [{ bucket_start: '2026-01-01T00:00:00Z', metrics: metric, health }], ...overrides })
const v3Snapshot = (overrides: Record<string, unknown> = {}) => ({
  current_window_start: '2026-01-01T00:50:00Z', current_window_end: '2026-01-01T01:00:00Z', current_through: '2026-01-01T01:00:17Z',
  monitoring_enabled: true, computed_at: '', data_through: null,
  summary: { status: 'normal', normal: 1, affected: 0, unknown: 0, recovering: 0, active_events: 1 },
  platforms: [], incidents: [], ...overrides,
})
const monitor = (overrides: Record<string, unknown> = {}) => ({ id: 1, name: 'Alpha', provider: 'openai', group_name: 'G', primary_model: 'm', primary_status: 'operational', primary_first_text_ms: 10, primary_first_byte_ms: 5, primary_latency_ms: 100, primary_ping_latency_ms: 2, availability_7d: 99, extra_models: [], timeline: [], ...overrides })

let showError: ReturnType<typeof vi.spyOn>
let nav: ReturnType<typeof vi.fn>

function setLocation(search = '') {
  nav = vi.fn()
  locationState.search = search
  locationState.navigate = nav
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
  flags.throughputHidden = false; flags.rankingHidden = false; flags.quotaVisible = false
  localStorage.clear()
  localStorage.setItem('channel-status-auto-refresh', JSON.stringify({ enabled: false, interval_seconds: 30 }))
  mocks.list.mockResolvedValue({ items: [monitor()] })
  mocks.detail.mockResolvedValue({ id: 1, models: [{ model: 'm', latest_status: 'up', latest_latency_ms: 100, availability_7d: 0.99, availability_15d: 0.95, availability_30d: 0.9, avg_latency_7d_ms: 150, latest_first_byte_ms: 17, latest_first_text_ms: 0, avg_first_text_7d_ms: 80, first_text_samples_7d: 2, avg_first_byte_7d_ms: 40, first_byte_samples_7d: 3 }] })
  mocks.dimensions.mockResolvedValue(dims)
  mocks.snapshot.mockResolvedValue(v2Snapshot())
  mocks.matrix.mockResolvedValue({ coverage, group_by: 'platform_group', items: [] })
  mocks.models.mockResolvedValue({ items: [{ platform: 'openai', model: 'gpt', metrics: metric, health }] })
  mocks.errors.mockResolvedValue({ items: [] })
  mocks.users.mockResolvedValue({ items: [] })
  mocks.status.mockResolvedValue(v3Snapshot())
  setLocation('')
  showError = vi.spyOn(useAppStore.getState(), 'showError')
})
afterEach(() => { vi.restoreAllMocks(); setLocation('') })

describe('ChannelStatusV1View states and detail handling', () => {
  it('marks failed, error and non-operational monitors degraded and opens/closes the detail dialog', async () => {
    for (const status of ['failed', 'error', 'degraded']) {
      mocks.list.mockResolvedValue({ items: [monitor({ primary_status: status })] })
      const view = await renderUser(<ChannelStatusV1View />)
      await screen.findByText('Alpha')
      expect(screen.getByText('DEGRADED')).toBeInTheDocument()
      view.unmount()
    }
    mocks.list.mockResolvedValue({ items: [monitor()] })
    await renderUser(<ChannelStatusV1View />)
    await screen.findByText('Alpha')
    expect(screen.getByText('OPERATIONAL')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Alpha/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Alpha' })
    expect(await within(dialog).findByRole('table')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('reports list and detail failures and refreshes cached detail on window changes', async () => {
    mocks.list.mockRejectedValueOnce(new Error('list down'))
    const first = await renderUser(<ChannelStatusV1View />)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('list down'))
    first.unmount()

    showError.mockClear()
    await renderUser(<ChannelStatusV1View />)
    await screen.findByText('Alpha')
    mocks.detail.mockRejectedValueOnce(new Error('detail down'))
    fireEvent.click(screen.getByRole('tab', { name: '15 days' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('detail down'))
    expect(mocks.detail).toHaveBeenCalledWith(1)
    fireEvent.click(screen.getByRole('tab', { name: '30 days' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: '30 days' })).toHaveAttribute('aria-selected', 'true'))
  })

  it('aborts pending list work on unmount and ignores canceled failures', async () => {
    const pending = new Promise(() => undefined)
    mocks.list.mockReturnValueOnce(pending)
    const view = await renderUser(<ChannelStatusV1View />)
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const signal = mocks.list.mock.calls[0][0].signal as AbortSignal
    view.unmount()
    await waitFor(() => expect(signal.aborted).toBe(true))

    mocks.list.mockRejectedValueOnce({ code: 'ERR_CANCELED' })
    await renderUser(<ChannelStatusV1View />)
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
    expect(showError).not.toHaveBeenCalled()
  })
})

describe('channel monitor automatic detail refresh', () => {
  const v1Detail = (availability: number) => ({ id: 1, models: [{ model: 'm', latest_status: 'up', latest_latency_ms: 100, availability_7d: 0.99, availability_15d: availability, availability_30d: availability, avg_latency_7d_ms: 150, latest_first_byte_ms: 17, latest_first_text_ms: 0, avg_first_text_7d_ms: 80, first_text_samples_7d: 2, avg_first_byte_7d_ms: 40, first_byte_samples_7d: 3 }] })

  it.each(['new', 'disabled'])('preserves disabled automatic refresh for a %s user', async (state) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    if (state === 'disabled') localStorage.setItem('channel-status-auto-refresh', JSON.stringify({ enabled: false, interval_seconds: 30 }))
    await renderUser(<ChannelStatusV1View />)
    await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
    expect(mocks.list).toHaveBeenCalledTimes(1)
    expect(mocks.detail).not.toHaveBeenCalled()
  })

  it.each([
    ['fifteen', '15 days'],
    ['thirty', '30 days'],
  ])('refreshes the cached %s-day availability on timer ticks', async (_label, tab) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    localStorage.setItem('channel-status-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 30 }))
    mocks.detail.mockResolvedValue(v1Detail(90))
    await renderUser(<ChannelStatusV1View />)
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('tab', { name: tab }))
    expect(await screen.findByText('90.00')).toBeInTheDocument()
    mocks.detail.mockResolvedValue(v1Detail(98))
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(await screen.findByText('98.00')).toBeInTheDocument()
    expect(mocks.detail).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  })

  it('keeps the seven-day view on the list endpoint without extra detail requests', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    localStorage.setItem('channel-status-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 30 }))
    await renderUser(<ChannelStatusV1View />)
    expect(await screen.findByText('99.00')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    expect(mocks.detail).not.toHaveBeenCalled()
    expect(screen.getByText('99.00')).toBeInTheDocument()
  })
})

describe('channel monitor refresh interval', () => {
  async function enableInterval(seconds: number) {
    fireEvent.click(screen.getByTitle('Auto Refresh'))
    fireEvent.click(await screen.findByRole('button', { name: 'Enable auto refresh' }))
    fireEvent.click(screen.getByRole('button', { name: `${seconds} seconds` }))
  }

  it('refreshes at the selected interval on successive automatic refreshes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    await renderUser(<ChannelStatusV1View />)
    await act(async () => { await Promise.resolve() })
    await act(async () => { await enableInterval(120) })
    await act(async () => { await vi.advanceTimersByTimeAsync(119000) })
    expect(mocks.list).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(119000) })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(mocks.list).toHaveBeenCalledTimes(3)
  })

  it('preserves the selected interval after a manual refresh', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    await renderUser(<ChannelStatusV1View />)
    await act(async () => { await Promise.resolve() })
    await act(async () => { await enableInterval(120) })
    fireEvent.click(screen.getByTitle('Refresh'))
    await act(async () => { await Promise.resolve() })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(119000) })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(mocks.list).toHaveBeenCalledTimes(3)
  })
})

describe('ChannelStatusV2View query state, filters and tabs', () => {
  it('parses route filters, soft-prunes cascaded groups, syncs query state and clears filters', async () => {
    setLocation('?range=24h&platform=openai,gemini&group=1,2&model=gpt&group_by=platform_model&health_mode=success&trend_view=line&tab=errors')
    await renderUser(<ChannelStatusV2View />)
    await waitFor(() => expect(mocks.errors).toHaveBeenCalled())
    expect(mocks.dimensions).toHaveBeenCalledWith({ range: '24h', platforms: [], groupIds: [], models: [] }, false, expect.any(AbortSignal))
    await waitFor(() => expect(mocks.snapshot.mock.calls.at(-1)?.[0]).toMatchObject({ range: '24h', platforms: ['openai', 'gemini'], groupIds: [1], models: ['gpt'] }))
    expect(mocks.matrix).toHaveBeenCalledWith(expect.objectContaining({ range: '24h' }), 'platform_model', false, expect.any(AbortSignal))
    const synced = String(nav.mock.calls[0]?.[0])
    expect(synced).toContain('range=24h')
    expect(synced).toContain('platform=openai%2Cgemini')
    expect(synced).toContain('group=1')
    expect(synced).toContain('model=gpt')
    expect(synced).toContain('group_by=platform_model')
    expect(synced).toContain('health_mode=success')
    expect(synced).toContain('trend_view=line')
    expect(synced).toContain('tab=errors')
    expect(screen.getByRole('tab', { name: 'Error reasons' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('trend-line')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'First token' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Pulse matrix' }))
    fireEvent.click(screen.getByRole('button', { name: 'First token' }))
    await waitFor(() => expect(String(nav.mock.calls.at(-1)?.[0])).toContain('health_mode=ttft'))
    expect(String(nav.mock.calls.at(-1)?.[0])).not.toContain('trend_view=')
  }, 15_000)

  it('edits group-by, platform filter and clears dimensions through the toolbar', async () => {
    setLocation('?range=24h&tab=models')
    await renderUser(<ChannelStatusV2View />)
    await screen.findByText('gpt')
    const groupBy = screen.getByRole('combobox', { name: 'Group by' })
    fireEvent.click(groupBy)
    fireEvent.click(await screen.findByRole('option', { name: 'Platform / Group' }))
    await waitFor(() => expect(mocks.matrix.mock.calls.at(-1)?.[1]).toBe('platform_group'))
    const platformFilter = screen.getByRole('button', { name: 'Platform' })
    fireEvent.click(platformFilter)
    fireEvent.click(await screen.findByRole('option', { name: 'OpenAI' }))
    await waitFor(() => expect(mocks.snapshot.mock.calls.at(-1)?.[0]).toMatchObject({ platforms: ['openai'] }))
    expect(screen.getByRole('option', { name: 'Anthropic' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.snapshot.mock.calls.at(-1)?.[0]).toMatchObject({ platforms: [], groupIds: [], models: [] }))
  })

  it('expands admin-only error details, shows ignored badges and reports tab load failures', async () => {
    setLocation('?tab=errors')
    mocks.errors.mockResolvedValue({ items: [
      { category: 'content_policy', count: 5, rate: 0.5, ignored: true },
      { category: 'custom_new', count: 2, rate: 0.2, details: [{ platform: 'openai', model: 'gpt', status_code: 429, upstream_status_code: 503, message: 'slow down', count: 2 }] },
    ] })
    const view = await renderUser(<ChannelStatusV2View />)
    expect(await screen.findByText('Ignored')).toBeInTheDocument()
    expect(screen.getByText('Content policy')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /custom_new/ }))
    expect(await screen.findByText('Category rates only (sample messages are admin-only)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /custom_new/ }))
    expect(screen.queryByText('Category rates only (sample messages are admin-only)')).not.toBeInTheDocument()
    view.unmount()

    mocks.errors.mockRejectedValueOnce(new Error('errors down'))
    await renderUser(<ChannelStatusV2View />)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('errors down'))
    expect(await screen.findByText('No data to display')).toBeInTheDocument()
  })

  it('honors user-ranking visibility and renders current-user rows', async () => {
    setLocation('?tab=users')
    flags.rankingHidden = true
    const hidden = await renderUser(<ChannelStatusV2View />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    expect(screen.queryByRole('tab', { name: 'User ranking' })).not.toBeInTheDocument()
    expect(mocks.users).not.toHaveBeenCalled()
    hidden.unmount()

    flags.rankingHidden = false
    mocks.users.mockResolvedValue({ items: [{ user_id: 7, rank: 1, display_label: 'tester', is_self: true, can_drilldown: false, metrics: metric }] })
    mocks.models.mockClear()
    await renderUser(<ChannelStatusV2View />)
    expect(await screen.findByText('Current user')).toBeInTheDocument()
    expect(mocks.users).toHaveBeenCalled()
    expect(screen.getByRole('tab', { name: 'User ranking' })).toHaveAttribute('aria-selected', 'true')
  })

  it('renders bootstrap progress, hidden throughput and refresh/canceled-error handling', async () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval')
    flags.throughputHidden = true
    mocks.snapshot.mockResolvedValue(v2Snapshot({ coverage: { ...coverage, coverage_complete: false, bootstrap: { active: true, progress_percent: 45.6 } } }))
    mocks.models.mockResolvedValue({ items: [] })
    const view = await renderUser(<ChannelStatusV2View />)
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '46')
    expect(screen.getAllByText('46% complete').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Building historical monitor data').length).toBeGreaterThan(0)
    expect(setIntervalSpy.mock.calls.some(call => call[1] === 10000)).toBe(true)
    expect(screen.queryByRole('columnheader', { name: 'Tokens/s' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'RPM' })).not.toBeInTheDocument()
    const dimsBefore = mocks.dimensions.mock.calls.length
    fireEvent.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(mocks.dimensions.mock.calls.length).toBe(dimsBefore + 1))
    view.unmount()

    showError.mockClear()
    mocks.snapshot.mockRejectedValueOnce(new Error('load failed'))
    const failed = await renderUser(<ChannelStatusV2View />)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('load failed'))
    failed.unmount()

    showError.mockClear()
    mocks.snapshot.mockRejectedValueOnce({ name: 'CanceledError' })
    await renderUser(<ChannelStatusV2View />)
    await waitFor(() => expect(mocks.snapshot).toHaveBeenCalled())
    expect(showError).not.toHaveBeenCalled()
  }, 15_000)
})

describe('ChannelStatusV3View observations, incidents and filters', () => {
  const observation = (model: string, overrides: Record<string, unknown> = {}) => ({ group_id: 1, group_name: 'G', model, status: 'normal', source_kind: 'request', ...overrides })
  const platform = (name: string, status: string, models: unknown[], overrides: Record<string, unknown> = {}) => ({
    platform: name, status, success_rate: status === 'normal' ? 0.99 : null, ttft_p50_ms: status === 'normal' ? 800 : null,
    last_request_at: '2026-01-01T01:00:00Z', timeline: [{ at: '2026-01-01T01:00:00Z', status }], models, ...overrides,
  })
  const snapshotWithModels = () => v3Snapshot({
    platforms: [
      platform('openai', 'normal', [
        observation('m-stale', { status: 'unknown', observation_reason: 'stale', incident_phase: 'ongoing', last_observed_at: '2026-01-01T01:00:00Z' }),
        observation('m-stale', { status: 'degraded', source_kind: 'probe', observation_reason: 'observed' }),
        observation('m-outage', { status: 'outage', source_kind: 'probe' }),
        observation('m-partial', { status: 'partial' }),
        observation('m-partial', { status: 'normal' }),
        observation('m-recovering', { status: 'recovering', incident_phase: 'recovering' }),
        observation('m-normal', { status: 'normal' }),
        observation('m-unknown', { status: 'unknown' }),
        observation('m-insufficient', { status: 'insufficient' }),
        observation('m-insufficient', { status: 'unknown' }),
      ]),
      platform('anthropic', 'outage', []),
    ],
    incidents: [
      { id: 'e1', platform: 'openai', group_id: 1, source_kind: 'probe', group_name: 'G', model: 'm-outage', severity: 'outage', phase: 'ongoing', started_at: '2026-01-01T00:30:00Z', updated_at: '2026-01-01T00:55:00Z', resolved_at: null, updates: [{ phase: 'detected', severity: 'outage', at: '2026-01-01T00:30:00Z' }, { phase: 'ongoing', severity: 'outage', at: '2026-01-01T00:55:00Z' }] },
      { id: 'e2', platform: 'anthropic', group_id: null, source_kind: 'request', group_name: 'G', model: 'claude', severity: 'partial', phase: 'resolved', started_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:10:00Z', resolved_at: '2026-01-01T00:20:00Z', updates: [] },
    ],
  })

  it('aggregates model statuses, opens detail with sources/reasons/phases and jumps to filtered incidents', async () => {
    mocks.status.mockResolvedValue(snapshotWithModels())
    await renderUser(<ChannelStatusV3View />)
    expect(await screen.findByRole('heading', { name: 'OpenAI' })).toBeInTheDocument()
    expect(screen.getByTestId('current-through')).toHaveTextContent('Last observed')
    expect(screen.getAllByText('Service disruption').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('OpenAI').closest('button') as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'OpenAI' })
    await waitFor(() => expect(within(dialog).getByText('m-stale')).toBeInTheDocument())
    expect(within(dialog).getByText('Current observations are stale')).toBeInTheDocument()
    expect(within(dialog).getByText('No eligible observations in the last five minutes')).toBeInTheDocument()
    expect(within(dialog).getByText('Requests observed; insufficient samples')).toBeInTheDocument()
    expect(within(dialog).getAllByText('Active probe').length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText('Request traffic').length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText('Ongoing').length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText('Monitoring recovery').length).toBeGreaterThan(0)
    expect(within(dialog).getByTestId('current-window')).toBeInTheDocument()
    expect(within(dialog).getByText('Service disruption')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'View incidents' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByText('OpenAI channel disruption')).toBeInTheDocument()
    expect(screen.queryByText('Anthropic service issues')).not.toBeInTheDocument()
  }, 15_000)

  it('shows incidents, updates, source labels, platform filtering and summary recomputation', async () => {
    mocks.status.mockResolvedValue(snapshotWithModels())
    await renderUser(<ChannelStatusV3View />)
    await screen.findByRole('heading', { name: 'OpenAI' })
    fireEvent.click(screen.getByTestId('view-events'))
    const active = await screen.findByText('OpenAI channel disruption')
    expect(screen.getByText('Anthropic service issues')).toBeInTheDocument()
    expect(active.closest('details')).toHaveAttribute('open')
    expect(screen.getByText('Anthropic service issues').closest('details')).not.toHaveAttribute('open')
    expect(screen.getByText('Active probe · m-outage')).toBeInTheDocument()
    expect(screen.getByText('Request traffic · claude')).toBeInTheDocument()
    expect(screen.getByText('Issue detected')).toBeInTheDocument()

    const filter = screen.getByRole('combobox')
    fireEvent.click(filter)
    fireEvent.click(await screen.findByRole('option', { name: 'Anthropic' }))
    expect(screen.queryByText('OpenAI channel disruption')).not.toBeInTheDocument()
    expect(screen.getByText('Anthropic service issues')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Some platforms are experiencing a disruption' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Platforms' }))
    expect(screen.queryByText('OpenAI')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Anthropic' })).toBeInTheDocument()
    expect(screen.getAllByText('Service disruption').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'All platforms' }))
    expect(screen.getByText('OpenAI')).toBeInTheDocument()
  }, 15_000)

  it('reports load errors, retries on refresh/range changes, resets missing filters and handles empty states', async () => {
    mocks.status.mockRejectedValueOnce(new Error('offline'))
    const view = await renderUser(<ChannelStatusV3View />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Service status is temporarily unavailable. Please refresh later.')
    mocks.status.mockResolvedValue(snapshotWithModels())
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByRole('heading', { name: 'OpenAI' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'OpenAI' }))
    expect(screen.queryByRole('heading', { name: 'Anthropic' })).not.toBeInTheDocument()
    expect(screen.queryByText('Some services are responding slowly')).not.toBeInTheDocument()
    expect(screen.getByText('Observed services are operational')).toBeInTheDocument()
    const callsBefore = mocks.status.mock.calls.length
    mocks.status.mockResolvedValue(v3Snapshot({ platforms: [platform('anthropic', 'outage', [])], incidents: [] }))
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    await waitFor(() => expect(mocks.status.mock.calls.length).toBe(callsBefore + 1))
    expect(mocks.status).toHaveBeenLastCalledWith('7d', expect.any(AbortSignal))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Anthropic' })).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'OpenAI' })).not.toBeInTheDocument()
    view.unmount()

    mocks.status.mockResolvedValue(v3Snapshot({ monitoring_enabled: false, platforms: [], incidents: [] }))
    await renderUser(<ChannelStatusV3View />)
    expect(await screen.findByText('The administrator has disabled service status monitoring for all platforms.')).toBeInTheDocument()
    expect(screen.getAllByText('No monitoring platforms enabled').length).toBeGreaterThan(0)
  }, 15_000)

  // Approved layout: toolbar, summary and explanatory footer stay outside the
  // platform/event scrollports, including when switching tabs.
  it('keeps the fixed page cards outside both independently scrolling lists', async () => {
    mocks.status.mockResolvedValue(v3Snapshot({
      platforms: [platform('openai', 'partial', [observation('gpt-test', { status: 'partial' })])],
      incidents: [{ id: 'event-1', platform: 'openai', group_id: 1, group_name: 'G', model: 'gpt-test', source_kind: 'request', severity: 'partial', phase: 'detected', started_at: '2026-01-01T00:30:00Z', updated_at: '2026-01-01T00:40:00Z', resolved_at: null, updates: [{ phase: 'detected', severity: 'partial', at: '2026-01-01T00:40:00Z' }] }],
    }))
    await renderUser(<ChannelStatusV3View />)
    expect(await screen.findByRole('heading', { name: 'OpenAI' })).toBeInTheDocument()
    const grid = document.querySelector('.status-card-grid')!
    const footer = document.querySelector('.status-footer')!
    for (const selector of ['.status-heading', '.overview', '.status-toolbar', '.status-footer']) {
      const fixed = document.querySelector(selector)!
      expect(fixed).not.toBeNull()
      expect(fixed.classList.contains('workspace-fixed')).toBe(true)
      expect(grid.contains(fixed)).toBe(false)
    }
    expect(footer.querySelectorAll('.legend-dot')).toHaveLength(5)
    fireEvent.click(document.getElementById('v3-events-tab')!)
    const events = document.querySelector('.status-event-list')!
    await waitFor(() => expect(events.querySelectorAll('details')).toHaveLength(1))
    expect(events.contains(footer)).toBe(false)
    expect(document.querySelector('.status-footer')).toBe(footer)
    expect(document.querySelector('.status-events-panel > .workspace-fixed')?.textContent).toContain('Last 30 days')
  })

  // Combined observations retain the latest instant across timestamp offsets.
  it('selects the latest observation by instant across timestamp offsets', async () => {
    mocks.status.mockResolvedValue(v3Snapshot({
      platforms: [platform('openai', 'partial', [
        observation('gpt-test', { status: 'partial', last_observed_at: '2026-10-01T20:00:09+08:00' }),
        observation('gpt-test', { status: 'normal', source_kind: 'probe', group_id: null, group_name: '', last_observed_at: '2026-10-01T12:00:10Z' }),
      ])],
      incidents: [],
    }))
    await renderUser(<ChannelStatusV3View />)
    fireEvent.click((await screen.findByRole('heading', { name: 'OpenAI' })).closest('button') as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'OpenAI' })
    await waitFor(() => expect(dialog.querySelectorAll('tbody tr')).toHaveLength(1))
    const observed = dialog.querySelectorAll('tbody tr td')[2].textContent || ''
    expect(observed).toContain(':10')
    expect(observed).not.toContain(':09')
  })

  // docs/CHANNEL_MONITOR.md joint-observation rules: failed evidence must not
  // be masked; all known failures mean outage; absent evidence is not recovery.
  it.each([
    ['normal', 'normal', 'Operational'],
    ['normal', 'outage', 'Partial disruption'],
    ['outage', 'normal', 'Partial disruption'],
    ['outage', 'outage', 'Service disruption'],
    ['outage', 'unknown', 'Service disruption'],
    ['partial', 'normal', 'Partial disruption'],
    ['degraded', 'normal', 'Degraded performance'],
    ['degraded', 'recovering', 'Degraded performance'],
    ['recovering', 'normal', 'Monitoring recovery'],
    ['unknown', 'unknown', 'No recent data'],
    ['insufficient', 'unknown', 'Insufficient samples'],
    ['insufficient', 'insufficient', 'Insufficient samples'],
    ['insufficient', 'normal', 'Operational'],
  ])('shows %s requests and %s probes as one model with %s', async (request, probe, expected) => {
    mocks.status.mockResolvedValue(v3Snapshot({
      platforms: [platform('openai', 'partial', [
        observation('gpt-test', { status: request }),
        observation('gpt-test', { status: probe, source_kind: 'probe', group_id: null, group_name: 'probe name' }),
      ])],
      incidents: [],
    }))
    await renderUser(<ChannelStatusV3View />)
    fireEvent.click((await screen.findByRole('heading', { name: 'OpenAI' })).closest('button') as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'OpenAI' })
    await waitFor(() => expect(dialog.querySelectorAll('tbody tr')).toHaveLength(1))
    expect(dialog.querySelector('tbody .status-badge')?.textContent).toBe(expected)
  })

  it.each(['normal', 'recovering'])('shows recent %s independently from a historical incident awaiting evidence', async (healthyStatus) => {
    mocks.status.mockResolvedValue(v3Snapshot({
      platforms: [platform('openai', 'partial', [
        observation('gpt-test', { status: 'unknown', incident_phase: 'awaiting_data' }),
        observation('gpt-test', { status: healthyStatus, source_kind: 'probe', group_id: null, group_name: 'probe name' }),
      ])],
      incidents: [{ id: 'event-1', platform: 'openai', group_id: 1, group_name: 'G', model: 'gpt-test', source_kind: 'request', severity: 'partial', phase: 'awaiting_data', started_at: '2026-01-01T00:30:00Z', updated_at: '2026-01-01T00:40:00Z', resolved_at: null, updates: [] }],
    }))
    await renderUser(<ChannelStatusV3View />)
    fireEvent.click((await screen.findByRole('heading', { name: 'OpenAI' })).closest('button') as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'OpenAI' })
    await waitFor(() => expect(dialog.querySelectorAll('tbody tr')).toHaveLength(1))
    expect(dialog.querySelector('tbody .status-badge')?.textContent).toBe(healthyStatus === 'normal' ? 'Operational' : 'Monitoring recovery')
    expect(dialog.textContent).toContain('Awaiting new observations')
  })

  it('does not let resolved incidents or incidents on another scope change a healthy model', async () => {
    mocks.status.mockResolvedValue(v3Snapshot({
      platforms: [platform('openai', 'partial', [
        observation('gpt-test', { status: 'unknown' }),
        observation('gpt-test', { status: 'normal', source_kind: 'probe', group_id: null, group_name: 'probe name' }),
      ])],
      incidents: [
        { id: 'event-1', platform: 'openai', group_id: 1, group_name: 'G', model: 'gpt-test', source_kind: 'request', severity: 'partial', phase: 'resolved', started_at: '2026-01-01T00:30:00Z', updated_at: '2026-01-01T00:40:00Z', resolved_at: '2026-01-01T00:55:00Z', updates: [] },
        { id: 'other-scope', platform: 'openai', group_id: 2, group_name: 'Other', model: 'gpt-test', source_kind: 'request', severity: 'outage', phase: 'ongoing', started_at: '2026-01-01T00:30:00Z', updated_at: '2026-01-01T00:40:00Z', resolved_at: null, updates: [] },
      ],
    }))
    await renderUser(<ChannelStatusV3View />)
    fireEvent.click((await screen.findByRole('heading', { name: 'OpenAI' })).closest('button') as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'OpenAI' })
    await waitFor(() => expect(dialog.querySelectorAll('tbody tr')).toHaveLength(1))
    expect(dialog.querySelector('tbody .status-badge')?.textContent).toBe('Operational')
  })
})
