import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AffiliateRecordsPage from '../AffiliateRecordsPage'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ invites: vi.fn(), rebates: vi.fn(), transfers: vi.fn(), overview: vi.fn() }))
vi.mock('@/api/admin/affiliates', () => ({ default: {
  listInviteRecords: mocks.invites,
  listRebateRecords: mocks.rebates,
  listTransferRecords: mocks.transfers,
  getUserOverview: mocks.overview,
} }))

const empty = { items: [], total: 0 }
const overview = {
  user_id: 7, email: 'person@example.test', username: 'person', aff_code: 'AFF', rebate_rate_percent: 12.5,
  invited_count: 4, successful_invitee_count: 3, rebated_invitee_count: 2, available_quota: 20.5, history_quota: 30,
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.invites.mockResolvedValue(empty)
  mocks.rebates.mockResolvedValue(empty)
  mocks.transfers.mockResolvedValue(empty)
  mocks.overview.mockResolvedValue(overview)
})

describe('AffiliateRecordsPage requirements', () => {
  it('loads invite records and opens a user overview without exposing unrelated record types', async () => {
    mocks.invites.mockResolvedValue({ items: [{
      inviter_id: 1, inviter_email: 'inviter@example.test', inviter_username: 'inviter',
      invitee_id: 7, invitee_email: 'person@example.test', invitee_username: 'person',
      aff_code: 'AFF7', successful: true, total_rebate: 12.5, created_at: '2026-01-02T03:04:05Z',
    }], total: 1 })
    const u = userEvent.setup()
    await renderUser(<AffiliateRecordsPage type="invites" />)
    expect(await screen.findByText('AFF7')).toBeInTheDocument()
    expect(screen.getByText('$12.50')).toBeInTheDocument()
    expect(mocks.invites).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 20, sort_by: 'created_at', sort_order: 'desc' }))
    expect(mocks.rebates).not.toHaveBeenCalled()
    expect(mocks.transfers).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'person@example.test' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Affiliate User Overview')).toBeInTheDocument()
    expect(within(dialog).getByText('12.5%')).toBeInTheDocument()
    expect(within(dialog).getByText('$20.50')).toBeInTheDocument()
    expect(mocks.overview).toHaveBeenCalledWith(7)
  })

  it('renders rebate reversals, currency and payment status', async () => {
    mocks.rebates.mockResolvedValue({ items: [{
      order_id: 42, out_trade_no: 'order-42', inviter_id: 1, inviter_email: 'inviter@example.test', inviter_username: 'inviter',
      invitee_id: 7, invitee_email: 'person@example.test', invitee_username: 'person', order_amount: 100,
      pay_amount: 95, order_currency: 'CNY', rebate_amount: 10, reversed_amount: 2, payment_type: 'alipay',
      order_status: 'paid', created_at: '2026-01-02T03:04:05Z',
    }], total: 1 })
    await renderUser(<AffiliateRecordsPage type="rebates" />)
    expect(await screen.findByText('#42')).toBeInTheDocument()
    expect(screen.getByText('95.00 CNY')).toBeInTheDocument()
    expect(screen.getByText('Reversed USD 2.00')).toBeInTheDocument()
    expect(mocks.rebates).toHaveBeenCalledTimes(1)
  })

  it('renders nullable transfer balances without inventing zero values', async () => {
    mocks.transfers.mockResolvedValue({ items: [{
      user_id: 7, user_email: 'person@example.test', username: 'person', amount: 5,
      balance_after: null, available_quota_after: 0, frozen_quota_after: undefined, history_quota_after: 2,
      created_at: '2026-01-02T03:04:05Z',
    }], total: 1 })
    await renderUser(<AffiliateRecordsPage type="transfers" />)
    expect(await screen.findByText('$5.00')).toBeInTheDocument()
    expect(screen.getAllByText('-')).toHaveLength(2)
    expect(screen.getByText('$0.00')).toBeInTheDocument()
    expect(screen.getByText('$2.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'person@example.test' })).toBeInTheDocument()
  })

  it('restores only valid persisted sort state and falls back for corrupt or unknown keys', async () => {
    localStorage.setItem('admin-affiliate-invites-table-sort', JSON.stringify({ key: 'inviter', order: 'asc' }))
    await renderUser(<AffiliateRecordsPage type="invites" />)
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledWith(expect.objectContaining({ sort_by: 'inviter', sort_order: 'asc' })))
    localStorage.setItem('admin-affiliate-invites-table-sort', '{broken')
    const second = await renderUser(<AffiliateRecordsPage type="invites" />)
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(2))
    expect(mocks.invites).toHaveBeenLastCalledWith(expect.objectContaining({ sort_by: 'created_at', sort_order: 'desc' }))
    second.unmount()
    localStorage.setItem('admin-affiliate-invites-table-sort', JSON.stringify({ key: 'missing', order: 'asc' }))
    await renderUser(<AffiliateRecordsPage type="invites" />)
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(3))
    expect(mocks.invites).toHaveBeenLastCalledWith(expect.objectContaining({ sort_by: 'created_at', sort_order: 'desc' }))
  })

  it('debounces search, resets to the first page and ignores stale responses', async () => {
    const first = deferred<{ items: never[]; total: number }>()
    mocks.invites.mockReturnValueOnce(first.promise).mockResolvedValue({ items: [], total: 0 })
    await renderUser(<AffiliateRecordsPage type="invites" />)
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(1))
    const search = screen.getByPlaceholderText('Email, username, user ID, or order number')
    fireEvent.change(search, { target: { value: '  first  ' } })
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(2))
    expect(mocks.invites).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: 'first' }))
    fireEvent.change(search, { target: { value: 'second' } })
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(3))
    expect(mocks.invites).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: 'second' }))
    first.resolve({ items: [], total: 99 })
    await waitFor(() => expect(screen.queryByText('99')).not.toBeInTheDocument())
  })

  it('reports list and overview failures without retaining a stale overview', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.invites.mockRejectedValue(new Error('records offline'))
    const view = await renderUser(<AffiliateRecordsPage type="invites" />)
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('records offline')))
    expect(view.container).not.toHaveTextContent('records offline')
    view.unmount()

    mocks.invites.mockResolvedValue({ items: [{
      inviter_id: 1, inviter_email: 'inviter@example.test', invitee_id: 7, invitee_email: 'person@example.test',
      aff_code: 'AFF', successful: false, total_rebate: 0, created_at: null,
    }], total: 1 })
    mocks.overview.mockRejectedValue(new Error('overview offline'))
    await renderUser(<AffiliateRecordsPage type="invites" />)
    await userEvent.click(await screen.findByRole('button', { name: 'person@example.test' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('overview offline')))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  // Cancellation: unmounting clears a pending debounce and suppresses a late failure.
  it('cancels a pending debounce and ignores a late failure after unmount', async () => {
    const pending = deferred<{ items: never[]; total: number }>()
    mocks.invites.mockReturnValueOnce(pending.promise)
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const view = await renderUser(<AffiliateRecordsPage type="invites" />)
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(1))
    vi.useFakeTimers()
    try {
      fireEvent.change(screen.getByPlaceholderText('Email, username, user ID, or order number'), { target: { value: 'later' } })
      view.unmount()
      pending.reject(new Error('late failure'))
      await act(async () => { await vi.advanceTimersByTimeAsync(300); await Promise.resolve() })
      expect(mocks.invites).toHaveBeenCalledTimes(1)
      expect(error).not.toHaveBeenCalled()
    } finally { vi.useRealTimers() }
  })

  // Stale request: an older failure neither reports an error nor clears the newer loading state.
  it('does not show a stale error or clear loading for the newest request', async () => {
    const first = deferred<{ items: never[]; total: number }>()
    const second = deferred<{ items: Array<Record<string, unknown>>; total: number }>()
    mocks.invites.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    await renderUser(<AffiliateRecordsPage type="invites" />)
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(1))
    fireEvent.change(screen.getByPlaceholderText('Email, username, user ID, or order number'), { target: { value: 'new' } })
    await waitFor(() => expect(mocks.invites).toHaveBeenCalledTimes(2), { timeout: 1500 })
    await act(async () => { first.reject(new Error('stale')); await Promise.resolve() })
    expect(error).not.toHaveBeenCalled()
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull()
    await act(async () => {
      second.resolve({ items: [{
        inviter_id: 1, inviter_email: 'inviter@example.test', inviter_username: 'inviter',
        invitee_id: 7, invitee_email: 'person@example.test', invitee_username: 'person',
        aff_code: 'AFF-NEW', successful: true, total_rebate: 4, created_at: '2026-01-02T03:04:05Z',
      }], total: 1 })
      await Promise.resolve()
    })
    expect(await screen.findByText('AFF-NEW')).toBeInTheDocument()
    expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  })

  // Overview race: an older response cannot overwrite the newer selected user.
  it('ignores an older overview response after another user is selected', async () => {
    mocks.invites.mockResolvedValue({ items: [{
      inviter_id: 1, inviter_email: 'inviter@example.test', inviter_username: 'inviter',
      invitee_id: 7, invitee_email: 'person@example.test', invitee_username: 'person',
      aff_code: 'AFF', successful: true, total_rebate: 1, created_at: '2026-01-02T03:04:05Z',
    }], total: 1 })
    const first = deferred<typeof overview>()
    const second = deferred<typeof overview>()
    mocks.overview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await renderUser(<AffiliateRecordsPage type="invites" />)
    await screen.findByText('inviter@example.test')
    fireEvent.click(screen.getByRole('button', { name: 'inviter@example.test' }))
    fireEvent.click(screen.getByRole('button', { name: 'person@example.test' }))
    await act(async () => { second.resolve({ ...overview, user_id: 7, email: 'new@example.test', username: 'new' }); await Promise.resolve() })
    expect(await screen.findByText('new@example.test')).toBeInTheDocument()
    await act(async () => { first.resolve({ ...overview, user_id: 1, email: 'old@example.test', username: 'old' }); await Promise.resolve() })
    expect(screen.queryByText('old@example.test')).not.toBeInTheDocument()
    expect(screen.getByText('new@example.test')).toBeInTheDocument()
  })

  // Overview cancellation: closing the dialog invalidates an in-flight response.
  it('invalidates an in-flight overview when the dialog is closed', async () => {
    mocks.invites.mockResolvedValue({ items: [{
      inviter_id: 1, inviter_email: 'inviter@example.test', inviter_username: 'inviter',
      invitee_id: 7, invitee_email: 'person@example.test', invitee_username: 'person',
      aff_code: 'AFF', successful: true, total_rebate: 1, created_at: '2026-01-02T03:04:05Z',
    }], total: 1 })
    const pending = deferred<typeof overview>()
    mocks.overview.mockReturnValueOnce(pending.promise)
    await renderUser(<AffiliateRecordsPage type="invites" />)
    await screen.findByText('inviter@example.test')
    fireEvent.click(screen.getByRole('button', { name: 'inviter@example.test' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await act(async () => { pending.resolve({ ...overview, email: 'late@example.test' }); await Promise.resolve() })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('late@example.test')
  })
})
