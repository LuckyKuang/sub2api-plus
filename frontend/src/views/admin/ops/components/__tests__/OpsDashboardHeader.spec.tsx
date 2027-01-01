import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsDashboardHeader from '../OpsDashboardHeader'
import type { OpsDashboardOverview } from '@/api/admin/ops'

// Requirement: realtime and group reads honor the selected scope; disabled realtime performs no
// upstream read; custom dates are committed before the range and cancellation changes nothing.
const api = vi.hoisted(() => ({ groups: vi.fn(), realtime: vi.fn(), disableRealtime: vi.fn() }))
const settings = { opsRealtimeMonitoringEnabled: true, setOpsRealtimeMonitoringEnabledLocal: api.disableRealtime }
vi.mock('@/api/admin', () => ({ adminAPI: { groups: { getAll: api.groups } } }))
vi.mock('@/api/admin/ops', () => ({ default: { getRealtimeTrafficSummary: api.realtime }, opsAPI: { getRealtimeTrafficSummary: api.realtime } }))
vi.mock('@/stores/adminSettings', () => {
  const useAdminSettingsStore = Object.assign((selector?: (state: typeof settings) => unknown) => selector ? selector(settings) : settings, { getState: () => settings })
  return { useAdminSettingsStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const overview: OpsDashboardOverview = {
  start_time: '', end_time: '', platform: '', health_score: 96, success_count: 95, error_count_total: 5,
  business_limited_count: 0, error_count_sla: 5, request_count_total: 100, request_count_sla: 100, token_consumed: 1234,
  sla: 0.95, error_rate: 0.05, upstream_error_rate: 0.01, upstream_error_count_excl_429_529: 1,
  upstream_429_count: 0, upstream_529_count: 0, qps: { current: 0, peak: 2, avg: 1 },
  tps: { current: 0, peak: 100, avg: 50 }, duration: {}, ttft: {},
}
const props = { overview, platform: '', groupId: null, timeRange: '1h', queryMode: 'auto', loading: false, lastUpdated: new Date('2026-12-17T10:00:00Z') }

beforeEach(() => {
  vi.clearAllMocks(); settings.opsRealtimeMonitoringEnabled = true
  api.groups.mockResolvedValue([{ id: 2, name: 'OpenAI group', platform: 'openai' }, { id: 3, name: 'Claude group', platform: 'anthropic' }])
  api.realtime.mockResolvedValue({ enabled: true, summary: { window: '1min', start_time: '', end_time: '', platform: '', group_id: null, qps: { current: 7.25, peak: 8, avg: 6 }, tps: { current: 12.5, peak: 14, avg: 10 } } })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

async function setPickerValue(triggerLabel: string, value: string) {
  fireEvent.click(screen.getByRole('button', { name: triggerLabel, exact: true }))
  const panel = await screen.findByRole('dialog', { name: 'Select date and time' })
  const [date, time = '00:00'] = value.split('T')
  const [hour, minute] = time.split(':')
  const target = new Date(`${date}T12:00:00`)
  const label = new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric' }).format(target)
  for (let step = 0; step < 36 && !within(panel).queryByRole('gridcell', { name: label }); step += 1) {
    const cells = Array.from(panel.querySelectorAll('[role="gridcell"]'))
    const middle = cells[Math.floor(cells.length / 2)]?.getAttribute('data-date')
    const shown = middle ? new Date(`${middle}T12:00:00`) : new Date()
    fireEvent.click(within(panel).getByRole('button', { name: target.getTime() < shown.getTime() ? 'Previous month' : 'Next month' }))
  }
  const day = within(panel).getByRole('gridcell', { name: label })
  fireEvent.click(day)
  fireEvent.change(within(panel).getByRole('spinbutton', { name: 'Hours' }), { target: { value: hour } })
  fireEvent.change(within(panel).getByRole('spinbutton', { name: 'Minutes' }), { target: { value: minute } })
  fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
}

describe('OpsDashboardHeader interactions', () => {
  it('scopes realtime reads and refreshes exactly once with the parent', async () => {
    const refresh = vi.fn()
    render(<OpsDashboardHeader {...props} platform="openai" groupId={2} onRefresh={refresh} />)
    await waitFor(() => expect(api.realtime).toHaveBeenCalledWith('1min', 'openai', 2))
    expect(screen.getByText('7.3')).toBeInTheDocument()
    expect(screen.getByText('12.5')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('ops-refresh'))
    await waitFor(() => expect(api.realtime).toHaveBeenCalledTimes(2))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps realtime values at zero and avoids the API when monitoring is disabled', async () => {
    settings.opsRealtimeMonitoringEnabled = false
    render(<OpsDashboardHeader {...props} />)
    expect(screen.getAllByText('0.0')).toHaveLength(6)
    expect(api.realtime).not.toHaveBeenCalled()
  })

  it('filters group choices by platform and clears an incompatible selected group', async () => {
    const updateGroup = vi.fn()
    const view = render(<OpsDashboardHeader {...props} onUpdateGroup={updateGroup} />)
    await waitFor(() => expect(api.groups).toHaveBeenCalled())
    view.rerender(<OpsDashboardHeader {...props} platform="openai" groupId={3} onUpdateGroup={updateGroup} />)
    await waitFor(() => expect(updateGroup).toHaveBeenCalledWith(null))
    fireEvent.click(screen.getAllByRole('combobox')[1]!)
    expect(await screen.findByRole('option', { name: 'OpenAI group' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Claude group' })).not.toBeInTheDocument()
  })

  it('commits custom dates before switching range and cancellation emits no filter changes', async () => {
    const updateRange = vi.fn(); const updateDates = vi.fn()
    render(<OpsDashboardHeader {...props} onUpdateTimeRange={updateRange} onUpdateCustomTimeRange={updateDates} />)
    fireEvent.click(screen.getAllByRole('combobox')[2]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.ops.timeRange.custom' }))
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(updateRange).not.toHaveBeenCalled(); expect(updateDates).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('combobox')[2]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.ops.timeRange.custom' }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.customTimeRange.startTime' }))
    const picker = await screen.findByRole('dialog', { name: 'Select date and time' })
    fireEvent.click(within(picker).getByRole('button', { name: 'Clear' }))
    fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }))
    expect(updateRange).not.toHaveBeenCalled(); expect(updateDates).not.toHaveBeenCalled()
    await setPickerValue('admin.ops.customTimeRange.startTime', '2026-12-17T09:00')
    await setPickerValue('admin.ops.customTimeRange.endTime', '2026-12-17T10:00')
    fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }))
    expect(updateDates).toHaveBeenCalledWith(new Date('2026-12-17T09:00').toISOString(), new Date('2026-12-17T10:00').toISOString())
    expect(updateRange).toHaveBeenCalledWith('custom')
    expect(updateDates.mock.invocationCallOrder[0]).toBeLessThan(updateRange.mock.invocationCallOrder[0]!)
  })

  it('shows idle rather than a health score and disables refresh during a read', () => {
    render(<OpsDashboardHeader {...props} overview={{ ...overview, qps: { current: 0, peak: 0, avg: 0 }, error_rate: 0 }} loading />)
    expect(screen.getAllByText('admin.ops.idleStatus')).toHaveLength(2)
    expect(screen.getByTestId('ops-refresh')).toBeDisabled()
    fireEvent.click(screen.getByTestId('ops-refresh'))
    expect(api.realtime).toHaveBeenCalledTimes(1)
  })

  it('keeps the group list usable after its read fails', async () => {
    api.groups.mockRejectedValueOnce(new Error('groups offline'))
    render(<OpsDashboardHeader {...props} />)
    await waitFor(() => expect(api.groups).toHaveBeenCalled())
    expect(screen.getByTestId('ops-refresh')).toBeEnabled()
    expect(screen.getByRole('heading', { name: 'admin.ops.title' })).toBeInTheDocument()
  })
})
