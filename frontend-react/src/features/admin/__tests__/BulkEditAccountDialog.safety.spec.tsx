import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BulkEditAccountDialog, { type BulkTarget } from '../BulkEditAccountDialog'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

const api = vi.hoisted(() => ({ bulkUpdate: vi.fn(), checkMixedChannelRisk: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/accounts', () => ({ default: api }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: typeof toast }) => unknown) => selector({ showToast: toast }), { getState: () => ({ showToast: toast }) }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const target: BulkTarget = { mode: 'selected', count: 2, ids: [1, 2], platforms: ['openai'] }
function dialog(overrides: Partial<Parameters<typeof BulkEditAccountDialog>[0]> = {}) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
    <BulkEditAccountDialog open onClose={vi.fn()} onSaved={vi.fn()} target={target} groups={[]} proxies={[]} {...overrides} />
  </QueryClientProvider>
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

beforeEach(() => {
  vi.clearAllMocks()
  setAdminSupportContext(null)
  api.bulkUpdate.mockResolvedValue({ success: 2, failed: 0, results: [] })
  api.checkMixedChannelRisk.mockResolvedValue({ has_risk: false })
})

describe('BulkEditAccountDialog mutation safety', () => {
  it('sends only enabled fields to selected IDs and exposes the server result', async () => {
    const user = userEvent.setup()
    render(dialog())
    await user.click(screen.getByRole('switch', { name: 'Enable Status' }))
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith({ account_ids: [1, 2], status: 'active' }))
    expect(api.checkMixedChannelRisk).not.toHaveBeenCalled()
    expect(await screen.findByText(/"success": 2/)).toBeInTheDocument()
    expect(toast).toHaveBeenCalledWith('success', 'Bulk account update completed')
  })

  it('uses the current filters instead of captured IDs for filtered targets', async () => {
    const filters = { platform: 'openai', status: 'active' }
    const user = userEvent.setup()
    render(dialog({ target: { mode: 'filtered', count: 20, filters } }))
    await user.click(screen.getByRole('switch', { name: 'Enable Concurrency' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Concurrency' }), { target: { value: '5' } })
    await user.click(screen.getByRole('button', { name: 'Apply to all filtered accounts' }))
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith({ filters, concurrency: 5 }))
    expect(api.bulkUpdate.mock.calls[0][0]).not.toHaveProperty('account_ids')
  })

  it('withholds all writes and duplicate checks while a required group risk check is pending', async () => {
    const check = deferred<{ has_risk: boolean }>()
    api.checkMixedChannelRisk.mockReturnValueOnce(check.promise)
    const user = userEvent.setup()
    render(dialog({ groups: [{ id: 3, name: 'Shared group', platform: 'openai' }] }))
    await user.click(screen.getByRole('switch', { name: 'Enable Groups' }))
    await user.click(screen.getByRole('checkbox', { name: 'Shared group' }))
    const apply = screen.getByRole('button', { name: 'Apply to 2 selected accounts' })
    await user.click(apply)
    expect(api.checkMixedChannelRisk).toHaveBeenCalledExactlyOnceWith({ platform: 'openai', group_ids: [3] })
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    expect(apply).toBeDisabled()
    fireEvent.click(apply)
    expect(api.checkMixedChannelRisk).toHaveBeenCalledTimes(1)
    await act(async () => { check.resolve({ has_risk: false }); await Promise.resolve() })
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith({ account_ids: [1, 2], group_ids: [3] }))
  })

  it('requires explicit confirmation after a risk warning and confirms the captured payload once', async () => {
    api.checkMixedChannelRisk.mockResolvedValue({ has_risk: true, message: 'mixed provider groups' })
    const user = userEvent.setup()
    render(dialog({ groups: [{ id: 3, name: 'Shared group', platform: 'openai' }] }))
    await user.click(screen.getByRole('switch', { name: 'Enable Groups' }))
    await user.click(screen.getByRole('checkbox', { name: 'Shared group' }))
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('mixed provider groups')
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    let confirmation = screen.getByRole('dialog', { name: 'Confirm mixed-channel group binding' })
    await user.click(within(confirmation).getByRole('button', { name: 'Cancel' }))
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    confirmation = screen.getByRole('dialog', { name: 'Confirm mixed-channel group binding' })
    await user.click(within(confirmation).getByRole('button', { name: 'Confirm and update' }))
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith({ account_ids: [1, 2], group_ids: [3], confirm_mixed_channel_risk: true }))
  })

  it('honors a server 409 warning without writing until confirmed', async () => {
    api.bulkUpdate.mockRejectedValueOnce({ status: 409, reason: 'mixed_channel_warning', message: 'server requires confirmation' })
    const user = userEvent.setup()
    render(dialog())
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('server requires confirmation')
    expect(api.bulkUpdate).toHaveBeenCalledTimes(1)
    const confirmation = screen.getByRole('dialog', { name: 'Confirm mixed-channel group binding' })
    await user.click(within(confirmation).getByRole('button', { name: 'Confirm and update' }))
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledTimes(2))
    expect(api.bulkUpdate.mock.calls[1][0]).toEqual({ account_ids: [1, 2], confirm_mixed_channel_risk: true })
  })

  it('withholds a bulk write when group validation fails', async () => {
    api.checkMixedChannelRisk.mockRejectedValueOnce(new Error('risk service unavailable'))
    const user = userEvent.setup()
    render(dialog({ groups: [{ id: 3, name: 'Shared group', platform: 'openai' }] }))
    await user.click(screen.getByRole('switch', { name: 'Enable Groups' }))
    await user.click(screen.getByRole('checkbox', { name: 'Shared group' }))
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('risk service unavailable')
    expect(api.bulkUpdate).not.toHaveBeenCalled()
  })

  it('blocks mutations in read-only assistance and resets a cancelled draft on reopen', async () => {
    setAdminSupportContext({ userId: 2, actorId: 99 })
    const user = userEvent.setup()
    const view = render(dialog())
    const apply = screen.getByRole('button', { name: 'Apply to 2 selected accounts' })
    expect(apply).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'Enable Status' })).toBeDisabled()
    fireEvent.click(apply)
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    view.unmount()
    setAdminSupportContext(null)
    const editable = render(dialog())
    await user.click(screen.getByRole('switch', { name: 'Enable Status' }))
    expect(screen.getByRole('switch', { name: 'Enable Status' })).toHaveAttribute('aria-checked', 'true')
    editable.rerender(dialog({ open: false }))
    editable.rerender(dialog())
    expect(screen.getByRole('switch', { name: 'Enable Status' })).toHaveAttribute('aria-checked', 'false')
    expect(api.bulkUpdate).not.toHaveBeenCalled()
  })
})
