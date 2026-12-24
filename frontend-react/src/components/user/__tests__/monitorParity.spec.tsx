import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import MonitorDetailDialog from '../MonitorDetailDialog'
import MonitorCard from '../monitor/MonitorCard'
import MonitorTimeline from '../monitor/MonitorTimeline'
import MonitorRunResultDialog from '@/components/admin/monitor/MonitorRunResultDialog'
import { status } from '@/api/channelMonitor'
import { isChannelMonitorQuotaVisible } from '@/utils/featureFlags'
import { renderUser } from '@/features/user/__tests__/helpers'
import type { UserMonitorView } from '@/api/channelMonitor'

vi.mock('@/api/channelMonitor', () => ({ status: vi.fn() }))
vi.mock('@/utils/featureFlags', () => ({ isChannelMonitorQuotaVisible: vi.fn() }))

const item: UserMonitorView = {
  id: 1, name: 'Channel', provider: 'openai', group_name: '', primary_model: 'model',
  primary_status: 'degraded', primary_first_text_ms: 75, primary_first_byte_ms: 17, primary_latency_ms: 6000,
  primary_ping_latency_ms: 3, availability_7d: 100, extra_models: [], timeline: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(isChannelMonitorQuotaVisible).mockReturnValue(false)
})

// docs/CHANNEL_MONITOR.md: first text, first byte, total duration and HEAD ping
// are independent measurements. Missing historical values stay missing.
describe('user monitor parity', () => {
  it('loads the requested detail and aligns all eleven timing and availability columns', async () => {
    vi.mocked(status).mockResolvedValue({ models: [{
      model: 'model-long-name', latest_status: 'up', latest_latency_ms: 123,
      availability_7d: 0.99, availability_15d: 0.95, availability_30d: 0.9,
      avg_latency_7d_ms: 150, latest_first_byte_ms: 17, latest_first_text_ms: 0,
      avg_first_text_7d_ms: 80, first_text_samples_7d: 2,
      avg_first_byte_7d_ms: 40, first_byte_samples_7d: 3,
    }] })
    await renderUser(<MonitorDetailDialog show monitorId={7} title="Channel details" />)
    const table = await screen.findByRole('table')
    expect(status).toHaveBeenCalledExactlyOnceWith(7)
    const headers = within(table).getAllByRole('columnheader')
    const cells = within(table).getAllByRole('cell')
    expect(headers).toHaveLength(11)
    expect(cells).toHaveLength(11)
    expect(table.className).toContain('record-table')
    expect(cells[0]).toHaveTextContent('model-long-name')
    expect(headers[2]).toHaveTextContent('Latest first text (ms)')
    expect(headers[3]).toHaveTextContent('Latest first byte (ms)')
    expect(headers[4]).toHaveTextContent('Latest total (ms)')
    expect(cells[2]).toHaveTextContent('0')
    expect(cells[3]).toHaveTextContent('17')
    expect(cells[4]).toHaveTextContent('123')
    expect(cells[8]).toHaveTextContent('80')
    expect(cells[8]).toHaveTextContent('2 text samples')
    expect(cells[9]).toHaveTextContent('40')
    expect(cells[9]).toHaveTextContent('3 successful measured samples')
    expect(cells[10]).toHaveTextContent('150')
  })

  it.each([
    { visible: false, snapshot: { source: 'cn_quota' as const, success: true, fetched_at: '2026-08-18T00:00:00Z' }, expected: false },
    { visible: true, snapshot: { source: 'cn_quota' as const, success: true, plan_level: 'kimi-plus', tiers: [{ window: 'daily' as const, label: 'requests', used_percent: 60 }], fetched_at: '2026-08-18T00:00:00Z' }, expected: true },
    { visible: true, snapshot: undefined, expected: false },
  ])('shows quota snapshots only when enabled and present (%#)', async ({ visible, snapshot, expected }) => {
    vi.mocked(isChannelMonitorQuotaVisible).mockReturnValue(visible)
    await renderUser(<MonitorCard item={{ ...item, primary_model: 'quota', latest_quota: snapshot }} window="7d" availabilityValue={100} countdownSeconds={0} />)
    expect(screen.queryByTestId('monitor-quota-view') !== null).toBe(expected)
    if (expected) expect(screen.getByText('kimi-plus')).toBeInTheDocument()
    expect(screen.getByText('Quota')).toBeInTheDocument()
  })

  it('keeps a real probe model name instead of the quota placeholder', async () => {
    await renderUser(<MonitorCard item={{ ...item, primary_model: 'claude-sonnet-4-5' }} window="7d" availabilityValue={100} countdownSeconds={0} />)
    expect(screen.getByText('claude-sonnet-4-5')).toBeInTheDocument()
    expect(screen.queryByText('Quota')).not.toBeInTheDocument()
  })

  it('labels independent card timings without mixing probe health into total latency', async () => {
    await renderUser(<MonitorCard item={item} window="7d" availabilityValue={100} countdownSeconds={0} />)
    expect(screen.getByText(/First text\s+75\s+ms/)).toBeInTheDocument()
    expect(screen.getByText(/First byte\s+17\s+ms/)).toBeInTheDocument()
    expect(screen.getByText('Total')).toBeInTheDocument()
    expect(screen.getByText('6000')).toBeInTheDocument()
    expect(screen.getByText('Endpoint PING')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('Degraded')).toBeInTheDocument()
  })

  it('shows independent byte and total timings in timeline tooltips and manual results', async () => {
    const point = { status: 'degraded' as const, first_byte_ms: 17, latency_ms: 6000, ping_latency_ms: 3, checked_at: '2026-10-12T00:00:00Z' }
    const view = await renderUser(<><MonitorTimeline buckets={[point]} countdownSeconds={0} length={1} /><MonitorRunResultDialog show results={[{ model: 'model', ...point, message: '' }]} /></>)
    const timedBar = view.container.querySelector('[title*="First byte"]')!
    expect(timedBar).toHaveAttribute('title', expect.stringContaining('First byte 17ms'))
    expect(timedBar).toHaveAttribute('title', expect.stringContaining('Total 6000ms'))
    expect(screen.getByText(/First byte\s+17\s+ms/)).toBeInTheDocument()
    expect(screen.getByText(/Total\s+6000\s+ms/)).toBeInTheDocument()
  })

  it('retains missing first-byte and first-text values in historical timeline entries', async () => {
    const view = await renderUser(<MonitorTimeline buckets={[{ status: 'operational', first_byte_ms: null, latency_ms: 123, ping_latency_ms: null, checked_at: '2026-10-12T00:00:00Z' }]} countdownSeconds={0} length={1} />)
    const timedBar = view.container.querySelector('[title*="First byte"]')!
    expect(timedBar).toHaveAttribute('title', expect.stringContaining('First byte -ms'))
    expect(timedBar).toHaveAttribute('title', expect.stringContaining('First text -ms'))
    expect(timedBar).toHaveAttribute('title', expect.stringContaining('Total 123ms'))
    expect(timedBar).not.toHaveAttribute('title', expect.stringContaining('First byte 123ms'))
  })
})
