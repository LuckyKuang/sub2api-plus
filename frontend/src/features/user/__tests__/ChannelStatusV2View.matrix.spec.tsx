import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelStatusV2View from '../channelStatus/ChannelStatusV2View'
import { useAppStore } from '@/stores/app'
import { deferred, renderUser } from './helpers'

const matrixProps = vi.hoisted(() => ({ current: null as null | Record<string, any> }))
const locationState = vi.hoisted(() => ({ search: '', navigate: null as unknown as ReturnType<typeof vi.fn> }))
vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useLocation: () => ({ pathname: '/', search: locationState.search, hash: '', state: null, key: 'default' }),
    useNavigate: () => locationState.navigate,
  }
})
vi.mock('@/features/channel-monitor-v2/RelayPulseMatrix', () => ({
  default: (props: Record<string, any>) => {
    matrixProps.current = props
    return <div data-testid="matrix" data-dimension={props.dimensionKey} data-rows={JSON.stringify(props.rows)} data-view={JSON.stringify(props.viewState)} />
  },
}))
vi.mock('@/features/channel-monitor-v2/MonitorTrendChart', () => ({ default: () => <div data-testid="trend-chart" /> }))
vi.mock('@/utils/featureFlags', () => ({
  isChannelMonitorThroughputHidden: () => false,
  isChannelMonitorUserRankingHidden: () => false,
  isChannelMonitorQuotaVisible: () => false,
}))

const mocks = vi.hoisted(() => ({
  list: vi.fn(), detail: vi.fn(), dimensions: vi.fn(), snapshot: vi.fn(), matrix: vi.fn(), models: vi.fn(), errors: vi.fn(), users: vi.fn(), status: vi.fn(),
}))
vi.mock('@/api/channelMonitor', () => ({ channelMonitorUserAPI: { list: mocks.list, status: mocks.detail }, list: mocks.list, status: mocks.detail }))
vi.mock('@/api/channelMonitorV2', () => ({ getDimensions: mocks.dimensions, getSnapshot: mocks.snapshot, getMatrix: mocks.matrix, getModels: mocks.models, getErrors: mocks.errors, getUsers: mocks.users }))
vi.mock('@/api/channelMonitorV3', () => ({ getStatusSnapshot: mocks.status }))

const coverage = { requested_start: '2026-08-01T00:00:00Z', requested_end: '2026-08-01T00:18:00Z', coverage_start: '2026-08-01T00:00:00Z', data_through: '2026-08-01T00:18:00Z', computed_at: '2026-08-01T00:18:00Z', aggregation_lag_seconds: 0, coverage_complete: true, bucket_seconds: 60 }
const metric = { error_rate: 0.1, cache_rate: 0.5, rpm: 1, tpm: 60, ttft: { p50_ms: 100, p95_ms: 300, avg_ms: 150 } }
const platform = { platform: 'openai', metrics: metric, health: {}, buckets: [] }
const group = { ...platform, group_id: 7, group_name: 'group-seven' }
const matrixResponse = (groupBy: string, items: unknown[]) => ({ coverage, group_by: groupBy, items })

let nav: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
  localStorage.clear()
  nav = vi.fn()
  locationState.search = '?range=24h&group_by=platform'
  locationState.navigate = nav
  mocks.list.mockResolvedValue({ items: [] })
  mocks.detail.mockResolvedValue({ id: 1, models: [] })
  mocks.dimensions.mockResolvedValue({ platforms: [], groups: [], models: [] })
  mocks.snapshot.mockResolvedValue({ coverage, metrics: metric, health: {}, trend: [], config: { refresh_interval_seconds: 300 } })
  mocks.matrix.mockResolvedValue(matrixResponse('platform', [platform]))
  mocks.models.mockResolvedValue({ items: [] })
  mocks.errors.mockResolvedValue({ items: [] })
  mocks.users.mockResolvedValue({ items: [] })
  mocks.status.mockResolvedValue({})
})
afterEach(() => { vi.restoreAllMocks(); locationState.search = ''; locationState.navigate = vi.fn() })

describe('ChannelStatusV2 isolated activity layout', () => {
  // Acceptance: pinned controls and scrollable records occupy separate sibling
  // boxes, including after detail-tab/view reconstruction.
  it('keeps the toolbar outside the activity viewport through details and chart switches', async () => {
    await renderUser(<ChannelStatusV2View />)
    await screen.findByTestId('matrix')
    const toolbar = document.querySelector('.channel-monitor-toolbar')!
    const activity = screen.getByTestId('channel-status-activity')
    expect(toolbar.parentElement).toBe(activity.parentElement)
    expect(activity.contains(toolbar)).toBe(false)
    expect(toolbar.classList.contains('workspace-fixed')).toBe(true)
    expect(toolbar.classList.contains('workspace-shell')).toBe(true)
    expect(toolbar.classList.contains('sticky')).toBe(false)
    expect(activity.classList.contains('workspace-scroll')).toBe(true)

    const modelViewport = activity.querySelector('.record-table-scroll')!
    expect(modelViewport.classList.contains('monitor-tab-viewport')).toBe(true)
    expect(modelViewport.classList.contains('overflow-auto')).toBe(true)
    expect(modelViewport.parentElement?.classList.contains('overflow-auto')).toBe(false)

    fireEvent.click(screen.getByRole('tab', { name: 'User ranking' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'User ranking' })).toHaveAttribute('aria-selected', 'true'))
    expect(activity.querySelector('.record-table-scroll')?.classList.contains('monitor-tab-viewport')).toBe(true)

    fireEvent.click(screen.getByRole('tab', { name: 'Error reasons' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Error reasons' })).toHaveAttribute('aria-selected', 'true'))
    expect(activity.querySelector('.monitor-tab-viewport')?.classList.contains('overflow-auto')).toBe(true)
    expect(activity.querySelector('.record-table-scroll')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Line chart' }))
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument()
    expect(document.querySelector('.channel-monitor-toolbar')).toBe(toolbar)
    expect(screen.getByTestId('channel-status-activity')).toBe(activity)
  })
})

describe('ChannelStatusV2 matrix payload ownership', () => {
  it('keeps the old payload visible under its own grouping while the selected grouping request is pending', async () => {
    await renderUser(<ChannelStatusV2View />)
    await screen.findByTestId('matrix')
    expect(matrixProps.current?.rows).toEqual([platform])
    const previousDimension = matrixProps.current?.dimensionKey
    const pending = deferred<ReturnType<typeof matrixResponse>>()
    mocks.matrix.mockReturnValueOnce(pending.promise)
    fireEvent.click(screen.getByRole('combobox', { name: 'Group by' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Platform / Group' }))
    await waitFor(() => expect(mocks.matrix).toHaveBeenLastCalledWith(expect.anything(), 'platform_group', false, expect.any(AbortSignal)))
    expect(matrixProps.current?.rows).toEqual([platform])
    expect(matrixProps.current?.dimensionKey).toBe(previousDimension)
    await act(async () => pending.resolve(matrixResponse('platform_group', [platform, group])))
    await waitFor(() => expect(matrixProps.current?.rows).toEqual([group]))
    expect(matrixProps.current?.dimensionKey).not.toBe(previousDimension)
  })

  it('retains the previous matrix when the replacement grouping fails', async () => {
    const showError = vi.spyOn(useAppStore.getState(), 'showError')
    await renderUser(<ChannelStatusV2View />)
    await screen.findByTestId('matrix')
    mocks.matrix.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('combobox', { name: 'Group by' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Platform / Group / Model' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('offline'))
    expect(matrixProps.current?.rows).toEqual([platform])
    expect(String(nav.mock.calls.at(-1)?.[0])).toContain('group_by=platform_group_model')
  })

  it('owns the matrix viewport state across pulse/line reconstruction and ordinary refresh', async () => {
    await renderUser(<ChannelStatusV2View />)
    await screen.findByTestId('matrix')
    const viewport = { zoom: { span: 0.4, offset: 0.2 }, scrollTop: 7200, scrollLeft: 40, domainKey: matrixProps.current?.dimensionKey }
    act(() => { matrixProps.current?.onUpdateViewState(viewport) })
    fireEvent.click(screen.getByRole('button', { name: 'Line chart' }))
    expect(screen.queryByTestId('matrix')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pulse matrix' }))
    expect(matrixProps.current?.viewState).toEqual(viewport)
    const previousDimension = matrixProps.current?.dimensionKey
    fireEvent.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(mocks.matrix.mock.calls.length).toBeGreaterThan(1))
    expect(matrixProps.current?.viewState).toEqual(viewport)
    expect(matrixProps.current?.dimensionKey).toBe(previousDimension)
  })
})
