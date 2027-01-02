import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import ChannelStatusPage from '../ChannelStatusPage'
import { renderUser } from './helpers'

const flags = vi.hoisted(() => ({ mode: 'v3', enabled: true }))
const mocks = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), dimensions: vi.fn(), snapshot: vi.fn(), matrix: vi.fn(), models: vi.fn(), errors: vi.fn(), users: vi.fn(), status: vi.fn() }))
vi.mock('@/utils/featureFlags', () => ({
  isChannelMonitorRouteEnabled: () => flags.enabled,
  getChannelMonitorMode: () => flags.mode,
  getChannelMonitorRefreshIntervalSeconds: () => 60,
  isChannelMonitorThroughputHidden: () => false,
  isChannelMonitorUserRankingHidden: () => false,
  isChannelMonitorQuotaVisible: () => false,
}))
vi.mock('@/api/channelMonitor', () => ({ channelMonitorUserAPI: { list: mocks.list, status: mocks.detail }, list: mocks.list, status: mocks.detail }))
vi.mock('@/api/channelMonitorV2', () => ({ getDimensions: mocks.dimensions, getSnapshot: mocks.snapshot, getMatrix: mocks.matrix, getModels: mocks.models, getErrors: mocks.errors, getUsers: mocks.users }))
vi.mock('@/api/channelMonitorV3', () => ({ getStatusSnapshot: mocks.status }))

const platformSnapshot = () => ({
  monitoring_enabled: true, current_through: '2026-01-01T01:00:17Z', current_window_start: '2026-01-01T00:55:17Z', current_window_end: '2026-01-01T01:00:17Z',
  summary: { status: 'partial', normal: 0, affected: 1, unknown: 0, recovering: 0, active_events: 1 },
  platforms: [{ platform: 'openai', status: 'partial', success_rate: 0.9, ttft_p50_ms: 2000, last_request_at: '2026-01-01T01:00:00Z', timeline: [{ at: '2026-01-01T00:00:00Z', status: 'normal' }], models: [
    { group_id: 1, group_name: 'hidden group', model: 'gpt-test', status: 'normal', last_observed_at: '2026-01-01T01:00:09Z', observation_reason: 'observed', incident_phase: 'awaiting_data' },
    { source_kind: 'probe', group_id: null, group_name: 'hidden probe', model: 'gpt-test', status: 'outage' },
  ] }],
  incidents: [{ id: 'event-1', platform: 'openai', group_id: 1, group_name: 'hidden group', model: 'gpt-test', source_kind: 'request', severity: 'partial', phase: 'detected', started_at: '2026-01-01T00:30:00Z', updated_at: '2026-01-01T00:40:00Z', resolved_at: null, updates: [{ phase: 'detected', severity: 'partial', at: '2026-01-01T00:40:00Z' }] }],
})
const metric = { request_count: 10, error_rate: 0.1, cache_rate: 0.5, rpm: 2, tpm: 120, ttft: { sample_count: 10, p50_ms: 100, p90_ms: 200, p95_ms: 300, avg_ms: 150 } }
const health = { overall: 'healthy', error_rate: 'healthy', ttft: 'healthy', cache: 'healthy', score: 90, minimum_sample: 1 }
const coverage = { requested_start: '2026-01-01T00:00:00Z', coverage_start: '2026-01-01T00:00:00Z', data_through: '2026-01-01T01:00:00Z', computed_at: '2026-01-01T01:00:00Z', aggregation_lag_seconds: 0, coverage_complete: true, bucket_seconds: 60 }

beforeEach(() => {
  vi.clearAllMocks(); flags.mode = 'v3'; flags.enabled = true; localStorage.clear()
  mocks.status.mockResolvedValue(platformSnapshot())
  mocks.list.mockResolvedValue({ items: [] }); mocks.detail.mockResolvedValue({ models: [] })
  mocks.dimensions.mockResolvedValue({ platforms: [{ value: 'openai', label: 'OpenAI', request_count: 10 }], groups: [], models: [] })
  mocks.snapshot.mockResolvedValue({ config: { refresh_interval_seconds: 300 }, coverage, metrics: metric, health, trend: [], metrics_unused: null })
  mocks.matrix.mockResolvedValue({ coverage, group_by: 'platform', items: [{ platform: 'openai', metrics: metric, health, buckets: [{ bucket_start: '2026-01-01T00:00:00Z', metrics: metric, health }] }] })
  mocks.models.mockResolvedValue({ items: [{ platform: 'openai', model: 'gpt-test', metrics: metric, health }] })
  mocks.errors.mockResolvedValue({ items: [] }); mocks.users.mockResolvedValue({ items: [] })
})

describe('ChannelStatusPage port parity', () => {
  it('renders the V3 platform overview, observed cutoff and unresolved count', async () => {
    await renderUser(<ChannelStatusPage />)
    // The page title lives in the top bar; the body renders the live overview without a duplicate heading.
    expect(await screen.findByText('Some services are experiencing issues')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Service status' })).toBeNull()
    expect(screen.getByTestId('current-through')).toHaveTextContent('Last observed')
    expect(screen.getByText('1 unresolved incidents')).toBeInTheDocument()
    expect(document.querySelectorAll('.platform-card')).toHaveLength(1)
  })

  it('refreshes when opening platform details, combines request and probe observations and hides group names', async () => {
    const u = renderUser(<ChannelStatusPage />)
    await screen.findByText('Some services are experiencing issues')
    fireEvent.click(document.querySelector('.platform-card')!)
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(2))
    expect(within(dialog).getByText('Model status')).toBeInTheDocument()
    expect(within(dialog).getByText('gpt-test')).toBeInTheDocument()
    expect(within(dialog).getByTestId('current-window')).toHaveTextContent('Current observation window')
    const rows = dialog.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('Partial disruption')
    expect(document.body.textContent).not.toContain('hidden group')
    expect(document.body.textContent).not.toContain('hidden probe')
    void u
  })

  it('keeps records only in the incident tab and changes range/filter without duplicating the platform list', async () => {
    await renderUser(<ChannelStatusPage />)
    await screen.findByText('Some services are experiencing issues')
    expect(screen.queryByText(/OpenAI service issues/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('view-events'))
    expect(await screen.findByText('OpenAI service issues')).toBeInTheDocument()
    expect(screen.queryByText('Model status')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('hidden group')
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    await waitFor(() => expect(mocks.status).toHaveBeenLastCalledWith('7d', expect.anything()))
    expect(document.querySelectorAll('.platform-card')).toHaveLength(0)
  })

  it('clears the snapshot on refresh failure and shows the unavailable message', async () => {
    await renderUser(<ChannelStatusPage />)
    await screen.findByText('Some services are experiencing issues')
    mocks.status.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Service status is temporarily unavailable')
    expect(screen.queryByText('Some services are experiencing issues')).not.toBeInTheDocument()
  })

  it('clears a disabled selected platform and its open details after refresh', async () => {
    await renderUser(<ChannelStatusPage />)
    await screen.findByText('Some services are experiencing issues')
    fireEvent.click(document.querySelector('.platform-card')!)
    await screen.findByRole('dialog')
    mocks.status.mockResolvedValue({ ...platformSnapshot(), platforms: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    mocks.status.mockResolvedValue({ ...platformSnapshot(), platforms: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(document.querySelectorAll('.platform-card')).toHaveLength(0))
  })

  it('mounts nothing while the monitor is disabled and keeps mode dispatch', async () => {
    flags.enabled = false
    const { container } = await renderUser(<ChannelStatusPage />)
    expect(container.querySelector('.service-status')).toBeNull()
    cleanup()
    flags.enabled = true; flags.mode = 'v1'
    await renderUser(<ChannelStatusPage />)
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    cleanup()
    flags.mode = 'v2'
    await renderUser(<ChannelStatusPage />)
    await waitFor(() => expect(mocks.snapshot).toHaveBeenCalled())
  })
})
