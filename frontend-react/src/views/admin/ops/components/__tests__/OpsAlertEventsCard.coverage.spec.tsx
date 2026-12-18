import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsAlertEventsCard from '../OpsAlertEventsCard'
import type { AlertEvent } from '../../types'

const api = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), silence: vi.fn(), resolve: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
let desktop = false
vi.mock('@/api/admin/ops', () => {
  const opsAPI = { listAlertEvents: api.list, getAlertEvent: api.detail, createAlertSilence: api.silence, updateAlertEventStatus: api.resolve }
  return { default: opsAPI, opsAPI }
})
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/vueCompatServices')>()),
  useMediaQuery: () => desktop,
  useAppStore: () => notices,
}))
vi.mock('@/lib/vueCompat', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/vueCompat')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key,
      te: () => false,
      locale: { value: 'en' },
    }),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const choose = async (index: number, option: string | RegExp) => {
  await click(screen.getAllByRole('combobox')[index]!)
  await click(await screen.findByRole('option', { name: option }))
}
const alert = (id: number, overrides: Partial<AlertEvent> = {}): AlertEvent => ({
  id, rule_id: 9, title: `Alert ${id}`, description: `Description ${id}`, severity: 'P1', status: 'firing',
  fired_at: '2026-07-16T10:00:00Z', created_at: '2026-07-16T10:00:00Z', email_sent: false,
  dimensions: { platform: 'openai', group_id: 2, region: 'us-east' }, metric_value: 8, threshold_value: 5,
  ...overrides,
} as AlertEvent)

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-07-16T12:00:00Z').getTime())
  desktop = false
  api.list.mockResolvedValue([alert(1)])
  api.detail.mockResolvedValue(alert(1))
  api.silence.mockResolvedValue({})
  api.resolve.mockResolvedValue({})
})

describe('OpsAlertEventsCard coverage', () => {
  it('builds severity, status, email and time range filters and omits empty filters', async () => {
    render(<OpsAlertEventsCard />)
    await waitFor(() => expect(api.list).toHaveBeenCalledWith({ limit: 10, time_range: '24h' }))
    await choose(1, 'P1')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ limit: 10, time_range: '24h', severity: 'P1' }))
    await choose(2, 'admin.ops.alertEvents.status.resolved')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ limit: 10, time_range: '24h', severity: 'P1', status: 'resolved' }))
    await choose(3, 'admin.ops.alertEvents.table.emailSent')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ limit: 10, time_range: '24h', severity: 'P1', status: 'resolved', email_sent: true }))
    await choose(3, 'admin.ops.alertEvents.table.emailIgnored')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ limit: 10, time_range: '24h', severity: 'P1', status: 'resolved', email_sent: false }))
    await choose(3, 'common.all')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ limit: 10, time_range: '24h', severity: 'P1', status: 'resolved' }))
    await choose(0, 'admin.ops.timeRange.5m')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ limit: 10, time_range: '5m', severity: 'P1', status: 'resolved' }))
  })

  it('deduplicates load-more while pending, stops on empty or short pages and ignores stale responses', async () => {
    const page = Array.from({ length: 10 }, (_, index) => alert(index + 1))
    let resolveMore!: (value: AlertEvent[]) => void
    api.list.mockResolvedValueOnce(page)
      .mockReturnValueOnce(new Promise<AlertEvent[]>(resolve => { resolveMore = resolve }))
      .mockResolvedValueOnce([alert(1)])
    const { container } = render(<OpsAlertEventsCard />)
    expect(await screen.findByText('Alert 10')).toBeInTheDocument()
    const scroller = container.querySelector('.overflow-y-auto') as HTMLElement
    fireEvent.scroll(scroller)
    fireEvent.scroll(scroller)
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
    expect(screen.getByText('admin.ops.alertEvents.loading')).toBeInTheDocument()
    await act(async () => resolveMore([]))
    await waitFor(() => expect(screen.queryByText('admin.ops.alertEvents.loading')).not.toBeInTheDocument())
    expect(container.querySelector('.py-3.text-center')).toHaveTextContent('-')
    fireEvent.scroll(scroller)
    await act(async () => {})
    expect(api.list).toHaveBeenCalledTimes(2)

    await click(screen.getByRole('button', { name: /common.refresh/ }))
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3))
    expect(await screen.findByText('Alert 1')).toBeInTheDocument()
  })

  it('stops loading more after a short page and reports a failed first page without rows', async () => {
    const page = Array.from({ length: 10 }, (_, index) => alert(index + 1))
    api.list.mockResolvedValueOnce(page).mockResolvedValueOnce([alert(11), alert(12)])
    const { container } = render(<OpsAlertEventsCard />)
    expect(await screen.findByText('Alert 10')).toBeInTheDocument()
    fireEvent.scroll(container.querySelector('.overflow-y-auto') as HTMLElement)
    expect(await screen.findByText('Alert 12')).toBeInTheDocument()
    expect(container.querySelector('.py-3.text-center')).toHaveTextContent('-')

    api.list.mockRejectedValueOnce({ response: { data: { detail: 'list denied' } } })
    await click(screen.getByRole('button', { name: /common.refresh/ }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('list denied'))
    expect(screen.getByText('admin.ops.alertEvents.empty')).toBeInTheDocument()
  })

  it('formats resolved durations, dimension value types and severity/status labels in mobile cards', async () => {
    api.list.mockResolvedValue([
      alert(1, { title: '', description: '', severity: 'p0', status: 'resolved', fired_at: '2026-07-16T10:00:00Z', resolved_at: '2026-07-16T10:00:30Z', dimensions: {} }),
      alert(2, { severity: 'critical', status: 'manual_resolved', fired_at: '2026-07-16T10:00:00Z', resolved_at: '2026-07-16T10:02:00Z', dimensions: { platform: 123, group_id: '', region: {} }, email_sent: true }),
      alert(3, { severity: 'warning', status: 'weird', fired_at: '2026-07-16T10:00:00Z', resolved_at: '2026-07-16T12:00:00Z', dimensions: { group_id: '4' } }),
      alert(4, { severity: 'info', status: undefined, fired_at: '2026-07-16T10:00:00Z', resolved_at: '2026-07-17T12:00:00Z', dimensions: { platform: true } }),
      alert(5, { severity: 'p3', status: '', fired_at: 'bad-date' }),
      alert(6, { severity: undefined, status: 'firing', fired_at: '2026-07-16T10:00:00Z', resolved_at: 'bad-date' }),
    ])
    render(<OpsAlertEventsCard />)
    expect(await screen.findByText('Alert 2')).toBeInTheDocument()
    expect(screen.getByText(/resolved 30s/)).toBeInTheDocument()
    expect(screen.getByText(/manualResolved 2m/)).toBeInTheDocument()
    expect(screen.getByText(/resolved 2h/)).toBeInTheDocument()
    expect(screen.getByText(/resolved 1d/)).toBeInTheDocument()
    expect(screen.getByText(/firing 2h/)).toBeInTheDocument()
    expect(screen.getByText('platform=123')).toBeInTheDocument()
    expect(screen.getByText('platform=true')).toBeInTheDocument()
    expect(screen.getByText('group_id=4')).toBeInTheDocument()
    expect(screen.getAllByText('-').length).toBeGreaterThan(0)
    expect(screen.getByText('WEIRD')).toBeInTheDocument()
    expect(screen.getAllByText('admin.ops.alertEvents.table.emailSent').length).toBeGreaterThan(0)
    expect(screen.getAllByText('admin.ops.alertEvents.table.emailIgnored').length).toBeGreaterThan(0)
  })

  it('renders desktop rows with platform fallbacks and opens history for the selected dimensions', async () => {
    desktop = true
    const first = alert(1, { severity: 'p2', status: 'firing', dimensions: { platform: '', group_id: 3 }, metric_value: undefined as unknown as number })
    api.list.mockResolvedValueOnce([first, alert(2, { severity: 'p3', status: 'resolved', dimensions: {}, email_sent: true })])
      .mockResolvedValueOnce([
        alert(3, { id: 3, rule_id: 9, dimensions: { platform: '', group_id: 3 } }),
        alert(4, { id: 4, rule_id: 10, dimensions: { platform: '', group_id: 3 } }),
        alert(5, { id: 5, rule_id: 9, dimensions: { platform: 'openai', group_id: 3 } }),
        alert(6, { id: 6, rule_id: 9, dimensions: { platform: '', group_id: 4 } }),
        alert(7, { id: 7, rule_id: 9, dimensions: { platform: '', group_id: 3 }, metric_value: undefined as unknown as number }),
      ])
    api.detail.mockResolvedValueOnce(first)
    render(<OpsAlertEventsCard />)
    expect(await screen.findByText('Alert 1')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.alertEvents.table.time')).toBeInTheDocument()
    expect(screen.getByTitle('admin.ops.alertEvents.table.emailIgnored')).toBeInTheDocument()
    await click(screen.getByText('Alert 1'))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('admin.ops.alertEvents.detail.historyTitle')
    await waitFor(() => expect(api.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 20, time_range: '7d', group_id: 3, status: '' })))
    expect(await within(dialog).findByText('8.00 / 5.00')).toBeInTheDocument()
    expect(within(dialog).queryByText('admin.ops.alertEvents.detail.historyEmpty')).not.toBeInTheDocument()
    expect(within(dialog).getAllByText('admin.ops.alertEvents.status.firing').length).toBeGreaterThan(0)

    await click(screen.getAllByRole('combobox').at(-1)!)
    await click(await screen.findByRole('option', { name: 'admin.ops.timeRange.30d' }))
    await waitFor(() => expect(api.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 20, time_range: '30d' })))
    await click(within(dialog).getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('silences for 24h and 7d windows and ignores empty detail history dimensions', async () => {
    api.detail.mockResolvedValueOnce(alert(1, { dimensions: { region: 'eu' } }))
    render(<OpsAlertEventsCard />)
    await click(await screen.findByText('Alert 1'))
    const dialog = await screen.findByRole('dialog')
    const silenceSelect = within(dialog).getAllByRole('combobox')[0]!
    await click(silenceSelect)
    await click(await screen.findByRole('option', { name: 'admin.ops.timeRange.24h' }))
    await click(within(dialog).getByRole('button', { name: 'common.apply' }))
    await waitFor(() => expect(api.silence).toHaveBeenCalledTimes(1))
    const firstUntil = new Date(api.silence.mock.calls[0][0].until).getTime()
    expect(firstUntil).toBeGreaterThanOrEqual(Date.parse('2026-07-17T12:00:00Z') - 1000)
    expect(api.silence.mock.calls[0][0]).toMatchObject({ platform: '', region: 'eu', reason: 'silence from UI (24h)' })
    expect(api.silence.mock.calls[0][0].group_id).toBeUndefined()

    await click(within(dialog).getAllByRole('combobox')[0]!)
    await click(await screen.findByRole('option', { name: 'admin.ops.timeRange.7d' }))
    await click(within(dialog).getByRole('button', { name: 'common.apply' }))
    await waitFor(() => expect(api.silence).toHaveBeenCalledTimes(2))
    expect(new Date(api.silence.mock.calls[1][0].until).getTime()).toBe(Date.parse('2026-07-23T12:00:00Z'))
  })
})
