import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelStatusV1View from '../channelStatus/ChannelStatusV1View'
import ChannelStatusV2View from '../channelStatus/ChannelStatusV2View'
import ChannelStatusV3View from '../channelStatus/ChannelStatusV3View'
import { deferred, renderUser } from './helpers'
import { useAppStore } from '@/stores/app'
import type { StatusSnapshot } from '@/api/channelMonitorV3'
import type { MonitorDimensions } from '@/api/channelMonitorV2'

const mocks = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), dimensions: vi.fn(), snapshot: vi.fn(), matrix: vi.fn(), models: vi.fn(), errors: vi.fn(), users: vi.fn(), status: vi.fn() }))
vi.mock('@/api/channelMonitor', () => ({ channelMonitorUserAPI: { list: mocks.list, status: mocks.detail }, list: mocks.list, status: mocks.detail }))
vi.mock('@/api/channelMonitorV2', () => ({ getDimensions: mocks.dimensions, getSnapshot: mocks.snapshot, getMatrix: mocks.matrix, getModels: mocks.models, getErrors: mocks.errors, getUsers: mocks.users }))
vi.mock('@/api/channelMonitorV3', () => ({ getStatusSnapshot: mocks.status }))
vi.mock('@/utils/featureFlags', () => ({ isChannelMonitorThroughputHidden: () => false, isChannelMonitorUserRankingHidden: () => false, isChannelMonitorQuotaVisible: () => false }))

const monitor = { id: 1, name: 'Monitor', primary_model: 'gpt-test', primary_status: 'operational', availability_7d: 99 }
const detail = (availability: number) => ({ id: 1, models: [{ model: 'gpt-test', availability_15d: availability, availability_30d: availability }] })
const metric = { request_count: 10, error_rate: 0.1, cache_rate: 0.5, rpm: 2, tpm: 120, ttft: { sample_count: 10, p50_ms: 100, p90_ms: 200, p95_ms: 300, avg_ms: 150 } }
const health = { overall: 'healthy', error_rate: 'healthy', ttft: 'healthy', cache: 'healthy', score: 90, minimum_sample: 1 }
const coverage = { requested_start: '2026-01-01T00:00:00Z', requested_end: '2026-01-01T01:00:00Z', coverage_start: '2026-01-01T00:00:00Z', data_through: '2026-01-01T01:00:00Z', computed_at: '2026-01-01T01:00:00Z', aggregation_lag_seconds: 0, coverage_complete: true, bucket_seconds: 60 }
const snapshot = (status: 'normal' | 'outage' = 'normal'): StatusSnapshot => ({
  monitoring_enabled: true, current_through: '2026-01-01T01:00:17Z', current_window_start: '2026-01-01T00:55:17Z', current_window_end: '2026-01-01T01:00:17Z',
  summary: { status: status === 'normal' ? 'normal' : 'outage', normal: status === 'normal' ? 1 : 0, affected: status === 'normal' ? 0 : 1, unknown: 0, recovering: 0, active_events: 0 },
  platforms: [{ platform: 'openai', status, success_rate: status === 'normal' ? 1 : 0, ttft_p50_ms: 1000, last_request_at: '2026-01-01T01:00:00Z', timeline: [{ at: '2026-01-01T00:00:00Z', status }], models: [] }],
  incidents: [],
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  localStorage.setItem('channel-status-auto-refresh', JSON.stringify({ enabled: false, interval_seconds: 30 }))
  mocks.list.mockResolvedValue({ items: [monitor] })
  mocks.detail.mockResolvedValue(detail(90))
  mocks.dimensions.mockResolvedValue({ platforms: [{ value: 'openai', label: 'OpenAI' }], groups: [], models: [] })
  mocks.snapshot.mockResolvedValue({ config: { refresh_interval_seconds: 300 }, coverage, metrics: metric, health, trend: [] })
  mocks.matrix.mockResolvedValue({ coverage, group_by: 'platform_group', items: [] })
  mocks.models.mockResolvedValue({ items: [{ platform: 'openai', model: 'gpt-test', metrics: metric, health }] })
  mocks.errors.mockResolvedValue({ items: [] })
  mocks.users.mockResolvedValue({ items: [] })
  mocks.status.mockResolvedValue(snapshot())
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('channel status stale and cancellation requirements', () => {
  // Stale/cancellation: a newer reload aborts the old list read and a late rejection cannot report an error.
  it('ignores a superseded V1 list response and its cancellation error', async () => {
    vi.useFakeTimers()
    localStorage.setItem('channel-status-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 30 }))
    await renderUser(<ChannelStatusV1View />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Monitor')).toBeInTheDocument()
    const old = deferred<{ items: typeof monitor[] }>()
    mocks.list.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ items: [{ ...monitor, id: 2, name: 'Current monitor' }] })
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    // The silent auto-refresh read starts in the background without blocking the manual refresh.
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByTitle('Refresh'))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Current monitor')).toBeInTheDocument()
    expect(mocks.list.mock.calls[1][0].signal.aborted).toBe(true)
    await act(async () => old.reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    expect(screen.queryByText('Monitor')).not.toBeInTheDocument()
    expect(screen.getByText('Current monitor')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  })

  // Success: non-7d availability is cached, then refreshed from detail on manual reload.
  it('refreshes cached V1 15-day availability without changing the list window', async () => {
    await renderUser(<ChannelStatusV1View />)
    await screen.findByText('Monitor')
    fireEvent.click(screen.getByRole('tab', { name: '15 days' }))
    expect(await screen.findByText('90.00')).toBeInTheDocument()
    mocks.detail.mockResolvedValue(detail(98))
    fireEvent.click(screen.getByTitle('Refresh'))
    expect(await screen.findByText('98.00')).toBeInTheDocument()
    expect(mocks.detail).toHaveBeenCalledTimes(2)
    expect(mocks.list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('tab', { name: '15 days' })).toHaveAttribute('aria-selected', 'true')
  })

  // Stale: dimensions are range-scoped; an older catalog cannot pollute the new range's platform choices.
  it('ignores a stale V2 dimensions response after a range change', async () => {
    const old = deferred<MonitorDimensions>()
    mocks.dimensions.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ platforms: [{ value: 'gemini', label: 'Fresh Gemini' }], groups: [], models: [] })
    await renderUser(<ChannelStatusV2View />, '/?range=24h')
    await screen.findByText('gpt-test')
    fireEvent.click(screen.getByRole('button', { name: '7d' }))
    await waitFor(() => expect(mocks.dimensions).toHaveBeenCalledTimes(2))
    expect(mocks.dimensions.mock.calls[0][2].aborted).toBe(true)
    expect(mocks.dimensions.mock.calls[1][0]).toMatchObject({ range: '7d', platforms: [], groupIds: [], models: [] })
    await act(async () => old.resolve({ platforms: [{ value: 'anthropic', label: 'Stale Anthropic' }], groups: [], models: [] }))
    fireEvent.click(screen.getByRole('button', { name: 'Platform' }))
    expect(screen.getByRole('option', { name: /Fresh Gemini/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Stale Anthropic/ })).not.toBeInTheDocument()
  })

  // Success/side effects: drilling a model sends both exact filters once; clear restores the unfiltered request.
  it('drills a V2 model into platform and model filters and clears them', async () => {
    await renderUser(<ChannelStatusV2View />)
    fireEvent.click(await screen.findByText('gpt-test'))
    await waitFor(() => expect(mocks.models).toHaveBeenCalledTimes(2))
    expect(mocks.models.mock.calls[1][0]).toMatchObject({ platforms: ['openai'], models: ['gpt-test'], groupIds: [] })
    const clear = screen.getByRole('button', { name: 'Reset' })
    expect(clear).toBeEnabled()
    fireEvent.click(clear)
    await waitFor(() => expect(mocks.models).toHaveBeenCalledTimes(3))
    expect(mocks.models.mock.calls[2][0]).toMatchObject({ platforms: [], models: [], groupIds: [] })
  })

  // Stale: opening detail starts a reload; a later range reload supersedes it and owns the visible status.
  it('ignores a stale V3 detail refresh after a newer range request', async () => {
    const old = deferred<StatusSnapshot>()
    mocks.status.mockResolvedValueOnce(snapshot()).mockReturnValueOnce(old.promise).mockResolvedValueOnce(snapshot('outage'))
    await renderUser(<ChannelStatusV3View />)
    fireEvent.click((await screen.findByRole('heading', { name: 'OpenAI' })).closest('button') as HTMLElement)
    await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(2))
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(document.querySelector('.platform-card .status-badge')).toHaveTextContent('Service disruption'))
    await act(async () => old.resolve(snapshot('normal')))
    expect(document.querySelector('.platform-card .status-badge')).toHaveTextContent('Service disruption')
    expect(mocks.status.mock.calls[1][1].aborted).toBe(true)
  })

  // Cancellation: V3 aborts on unmount and removes the exact visibility listener it registered.
  it('aborts V3 work and removes its visibility listener on unmount', async () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const view = await renderUser(<ChannelStatusV3View />)
    await screen.findByRole('heading', { name: 'Service status' })
    await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(1))
    const call = add.mock.calls.filter(([name]) => name === 'visibilitychange').at(-1)!
    expect(call).toBeDefined()
    view.unmount()
    await waitFor(() => expect(mocks.status.mock.calls.at(-1)![1].aborted).toBe(true))
    expect(remove).toHaveBeenCalledWith('visibilitychange', call[1])
  })
})
