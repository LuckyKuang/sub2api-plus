import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OpsDashboardHeader from '../OpsDashboardHeader'

const api = vi.hoisted(() => ({ groups: vi.fn(), realtime: vi.fn(), disableRealtime: vi.fn() }))
const settings = { opsRealtimeMonitoringEnabled: true, setOpsRealtimeMonitoringEnabledLocal: api.disableRealtime }
vi.mock('@/api/admin', () => ({ adminAPI: { groups: { getAll: api.groups } } }))
vi.mock('@/api/admin/ops', () => ({ default: { getRealtimeTrafficSummary: api.realtime }, opsAPI: { getRealtimeTrafficSummary: api.realtime } }))
vi.mock('@/stores/adminSettings', () => {
  const useAdminSettingsStore = Object.assign((selector?: (state: typeof settings) => unknown) => selector ? selector(settings) : settings, { getState: () => settings })
  return { useAdminSettingsStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', exists: () => true, getResource: () => undefined } }))
vi.mock('@/components/common/DateTimePicker', () => ({
  DateTimePicker: ({ value, onChange, 'aria-label': label }: { value: string; onChange: (value: string) => void; 'aria-label': string }) => (
    <input aria-label={label} type="datetime-local" value={value} onChange={event => onChange(event.target.value)} />
  ),
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('TZ', 'Asia/Shanghai')
  api.groups.mockResolvedValue([])
  api.realtime.mockResolvedValue({ enabled: true, summary: null })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

async function openCustomRange(now: Date, onDates?: (...args: unknown[]) => void) {
  expect(now.getTimezoneOffset()).toBe(-480)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  render(<OpsDashboardHeader platform="" groupId={null} timeRange="1h" queryMode="auto" loading={false} lastUpdated={null} onUpdateCustomTimeRange={onDates} onUpdateTimeRange={vi.fn()} />)
  fireEvent.click(screen.getAllByRole('combobox')[2]!)
  fireEvent.click(await screen.findByRole('option', { name: 'admin.ops.timeRange.custom' }))
  await waitFor(() => expect(screen.getByLabelText('admin.ops.customTimeRange.startTime')).toBeInTheDocument())
}

describe('ops custom time range timezone', () => {
  it.each([
    [14, 23, '2026-10-09T13:23', '2026-10-09T14:23'],
    [0, 15, '2026-10-08T23:15', '2026-10-09T00:15'],
  ] as const)('prefills the previous local hour at %i:%i', async (hour, minute, start, end) => {
    await openCustomRange(new Date(2026, 9, 9, hour, minute))
    expect(screen.getByLabelText<HTMLInputElement>('admin.ops.customTimeRange.startTime').value).toBe(start)
    expect(screen.getByLabelText<HTMLInputElement>('admin.ops.customTimeRange.endTime').value).toBe(end)
  })

  it('submits the previous real hour without applying the timezone offset twice', async () => {
    const now = new Date(2026, 9, 9, 14, 23)
    const onDates = vi.fn()
    await openCustomRange(now, onDates)
    fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }))
    expect(onDates).toHaveBeenCalledWith(new Date(now.getTime() - 3600000).toISOString(), now.toISOString())
  })
})
