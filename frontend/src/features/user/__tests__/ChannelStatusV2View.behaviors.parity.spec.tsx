import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18next from 'i18next'
import ChannelStatusV2View from '../channelStatus/ChannelStatusV2View'
import { __setCompatLocation } from '@/lib/compatServices'
import { deferred, renderUser } from './helpers'

const flags = vi.hoisted(() => ({ throughputHidden: false, rankingHidden: false }))
const matrixProps = vi.hoisted(() => ({ current: null as null | Record<string, any> }))
const trendProps = vi.hoisted(() => ({ current: null as null | Record<string, any> }))
const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
      const state = actual.useSetup(setup, props)
      setups.push(state)
      return state
    },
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
  __setCompatLocation({ pathname: '/', search, hash: '' }, vi.fn())
}
function bodyText() {
  return document.body.textContent || ''
}
function state() {
  return setups.filter(candidate => typeof candidate.statusDot === 'function').at(-1)!
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
  setups.length = 0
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
    await waitFor(() => expect(bodyText()).toContain('Loading...'))
    await act(async () => { modelsPending.resolve({ coverage, items: [] }) })
    await waitFor(() => expect(bodyText()).toContain('No data to display'))
    expect(bodyText()).toContain('Try changing the time range or filters')

    const s = state()
    await act(async () => { s.activeTab.value = 'users'; await Promise.resolve() })
    expect(mocks.users).not.toHaveBeenCalled()
    expect(s.userRows.value).toEqual([])

    mocks.models.mockResolvedValueOnce({ coverage, items: [] })
    await act(async () => { s.activeTab.value = 'models'; await Promise.resolve() })
    await waitFor(() => expect(s.activeTab.value).toBe('models'))
    await act(async () => {
      s.snapshot.value = v2Snapshot({ coverage: { ...coverage, coverage_complete: false, bootstrap: { active: true, progress_percent: 10 } } })
      await Promise.resolve()
    })
    await waitFor(() => expect(bodyText()).toContain('Building historical monitor data'))
    expect(bodyText()).toContain('passive aggregation silently fills')

    fireEvent.click(screen.getByRole('button', { name: 'Line chart' }))
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument()
    expect(trendProps.current?.loading).toBe(false)
    await act(async () => { s.trendView.value = 'pulse'; await Promise.resolve() })

    expect(s.statusDot(undefined)).toBe('status-dot health-unknown')
    expect(s.statusDot('healthy')).toBe('status-dot health-healthy')
    expect(s.statusDot(health)).toContain('health-score')
    expect(s.statusDot({ overall: 'critical', minimum_sample: 1 })).toBe('status-dot health-critical')
    expect(s.errorLabel('content_policy')).toBe('Content policy')
    const existsSpy = vi.spyOn(i18next, 'exists').mockReturnValueOnce(false)
    expect(s.errorLabel('content_policy')).not.toBe('')
    existsSpy.mockRestore()
    s.toggleError('x')
    expect(s.expandedErrors.value.has('x')).toBe(true)
    s.toggleError('x')
    expect(s.expandedErrors.value.has('x')).toBe(false)
    expect(s.exactRate(1.234)).toBe('1.23')
    expect(s.exactTps(600)).toBe('10')
    expect(s.formatMs(null)).toBe('-')
    expect(s.formatTime('2026-12-18T00:00:00Z')).not.toBe('')
    expect(s.ttftCellState('healthy', metric.ttft)).toBeDefined()
    expect(s.latencyDetail(metric.ttft)).toBeDefined()
    expect(s.latencyKpiSecondary(metric.ttft)).toBeDefined()

    expect(s.matrixRows.value.map((row: any) => row.platform)).toEqual(['openai'])
    await act(async () => {
      s.matrix.value = { coverage, group_by: 'platform_group', items: [platformRow, groupRow, { ...groupRow, group_id: 0 }] }
      await Promise.resolve()
    })
    expect(s.matrixRows.value.map((row: any) => row.group_id)).toEqual([7])
    await act(async () => {
      s.matrix.value = { coverage, group_by: 'platform_group_model', items: [platformRow, groupRow] }
      await Promise.resolve()
    })
    expect(s.matrixRows.value.map((row: any) => row.group_id)).toEqual([7])

    mocks.snapshot.mockResolvedValue(v2Snapshot())
    mocks.matrix.mockResolvedValue({ coverage, group_by: 'platform', items: [platformRow] })
    mocks.models.mockResolvedValue({ coverage, items: [] })
    s.scheduleAutoRefresh()
    expect(intervals.at(-1)!.ms).toBe(10000)
    const calls = mocks.snapshot.mock.calls.length
    await act(async () => {
      intervals.at(-1)!.cb()
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    await waitFor(() => expect(mocks.snapshot.mock.calls.length).toBe(calls + 1))
    s.loading.value = true
    await act(async () => {
      intervals.at(-1)!.cb()
      await Promise.resolve()
    })
    expect(mocks.snapshot.mock.calls.length).toBe(calls + 1)
    setIntervalSpy.mockRestore()
    clearIntervalSpy.mockRestore()
    view.unmount()
  }, 15_000)
})
