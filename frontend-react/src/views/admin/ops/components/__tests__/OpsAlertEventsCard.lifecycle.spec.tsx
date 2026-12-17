import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import OpsAlertEventsCard from '../OpsAlertEventsCard'
import type { AlertEvent } from '../../types'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), silence: vi.fn(), resolve: vi.fn() }))
vi.mock('@/api/admin/ops', () => {
  const opsAPI = {
    listAlertEvents: mocks.list, getAlertEvent: mocks.detail,
    createAlertSilence: mocks.silence, updateAlertEventStatus: mocks.resolve,
  }
  return { default: opsAPI, opsAPI }
})

function alert(id: number, overrides: Partial<AlertEvent> = {}): AlertEvent {
  return {
    id, rule_id: 9, title: `Alert ${id}`, description: `Description ${id}`, severity: 'P1', status: 'firing',
    fired_at: '2026-07-16T10:00:00Z', created_at: '2026-07-16T10:00:00Z', email_sent: false,
    dimensions: { platform: 'openai', group_id: 2, region: 'us-east' }, metric_value: 8, threshold_value: 5,
    ...overrides,
  } as AlertEvent
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.list.mockResolvedValue([alert(1)])
  mocks.detail.mockResolvedValue(alert(1))
  mocks.silence.mockResolvedValue({})
  mocks.resolve.mockResolvedValue({})
})

describe('OpsAlertEventsCard list and action boundaries', () => {
  it('ignores a stale first page after a newer filter response', async () => {
    const first = deferred<AlertEvent[]>()
    const second = deferred<AlertEvent[]>()
    mocks.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await renderUser(<OpsAlertEventsCard />)
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1))
    const selects = screen.getAllByRole('combobox')
    fireEvent.click(selects[0])
    fireEvent.click(await screen.findByRole('option', { name: 'Last 5 minutes' }))
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
    expect(mocks.list.mock.calls[1][0]).toMatchObject({ time_range: '5m' })
    await act(async () => second.resolve([alert(2)]))
    expect(await screen.findByText('Alert 2')).toBeInTheDocument()
    await act(async () => first.resolve([alert(1)]))
    expect(screen.queryByText('Alert 1')).not.toBeInTheDocument()
    expect(screen.getByText('Alert 2')).toBeInTheDocument()
  })

  it('uses the last event cursor for one load-more request and stops after a short page', async () => {
    const u = userEvent.setup()
    const pending = deferred<AlertEvent[]>()
    mocks.list.mockResolvedValueOnce(Array.from({ length: 10 }, (_, i) => alert(i + 1))).mockReturnValueOnce(pending.promise).mockResolvedValueOnce([alert(11)])
    const { container } = await renderUser(<OpsAlertEventsCard />)
    await screen.findByText('Alert 10', {}, { timeout: 3000 })
    const scroller = container.querySelector('.overflow-y-auto') as HTMLElement
    fireEvent.scroll(scroller)
    fireEvent.scroll(scroller)
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
    expect(mocks.list.mock.calls[1][0]).toMatchObject({ before_id: 10, before_fired_at: '2026-07-16T10:00:00Z' })
    await act(async () => pending.resolve([alert(11)]))
    expect(await screen.findByText('Alert 11')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(3))
    expect(screen.getByText('Alert 11')).toBeInTheDocument()
  })

  it('keeps the selected row visible when detail loading fails and never issues an action', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.detail.mockRejectedValueOnce(new Error('detail forbidden'))
    const u = userEvent.setup()
    await renderUser(<OpsAlertEventsCard />)
    await u.click(await screen.findByText('Alert 1', {}, { timeout: 3000 }))
    await waitFor(() => expect(error).toHaveBeenCalled())
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Alert 1')).toBeInTheDocument()
    expect(mocks.silence).not.toHaveBeenCalled()
    expect(mocks.resolve).not.toHaveBeenCalled()
  })

  it('silences the selected rule/platform/group once under duplicate clicks and reports failure without success', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const pending = deferred<unknown>()
    mocks.silence.mockReturnValueOnce(pending.promise)
    const u = userEvent.setup()
    await renderUser(<OpsAlertEventsCard />)
    await u.click(await screen.findByText('Alert 1', {}, { timeout: 3000 }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByRole('button', { name: 'Apply' })
    const apply = within(dialog).getByRole('button', { name: 'Apply' })
    await u.dblClick(apply)
    expect(mocks.silence).toHaveBeenCalledTimes(1)
    expect(mocks.silence).toHaveBeenCalledWith(expect.objectContaining({ rule_id: 9, platform: 'openai', group_id: 2, region: 'us-east' }))
    const until = mocks.silence.mock.calls[0][0].until as string
    expect(new Date(until).getTime()).toBeGreaterThan(Date.now() + 59 * 60 * 1000)
    expect(success).not.toHaveBeenCalled()
    mocks.silence.mockRejectedValueOnce(new Error('silence denied'))
    await act(async () => pending.reject(new Error('silence denied')))
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(success).not.toHaveBeenCalled()
    expect(mocks.resolve).not.toHaveBeenCalled()
  })

  it('refreshes the list only after manual resolve succeeds and filters history to the same rule and dimensions', async () => {
    const u = userEvent.setup()
    mocks.detail.mockResolvedValueOnce(alert(1)).mockResolvedValueOnce(alert(1, { status: 'manual_resolved' }))
    await renderUser(<OpsAlertEventsCard />)
    await u.click(await screen.findByText('Alert 1', {}, { timeout: 3000 }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByRole('button', { name: 'Mark as Resolved' })
    expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 20, platform: 'openai', group_id: 2 }))
    await u.click(within(dialog).getByRole('button', { name: 'Mark as Resolved' }))
    await waitFor(() => expect(mocks.resolve).toHaveBeenCalledWith(1, 'manual_resolved'))
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(4))
    expect(mocks.list.mock.calls[3][0]).not.toHaveProperty('before_id')
  })

  it('does not refresh or claim success when manual resolve is forbidden', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    mocks.resolve.mockRejectedValueOnce(new Error('resolve forbidden'))
    const u = userEvent.setup()
    await renderUser(<OpsAlertEventsCard />)
    await u.click(await screen.findByText('Alert 1', {}, { timeout: 3000 }))
    const dialog = await screen.findByRole('dialog')
    await u.click(await within(dialog).findByRole('button', { name: 'Mark as Resolved' }))
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(mocks.list).toHaveBeenCalledTimes(2)
    expect(mocks.detail).toHaveBeenCalledTimes(1)
    expect(success).not.toHaveBeenCalled()
    expect(within(dialog).getAllByText('FIRING')).toHaveLength(2)
  })

  it('clears prior rows after a failed filtered load and does not expose load-more', async () => {
    vi.spyOn(useAppStore.getState(), 'showError')
    await renderUser(<OpsAlertEventsCard />)
    await screen.findByText('Alert 1', {}, { timeout: 3000 })
    mocks.list.mockRejectedValueOnce(new Error('filtered list unavailable'))
    const selects = screen.getAllByRole('combobox')
    fireEvent.click(selects[0])
    fireEvent.click(await screen.findByRole('option', { name: 'Last 5 minutes' }))
    expect(await screen.findByText('No alert events')).toBeInTheDocument()
    expect(screen.queryByText('Alert 1')).not.toBeInTheDocument()
  })
})
