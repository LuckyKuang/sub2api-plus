import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import RedeemPage from '../RedeemPage'
import { renderUser, testSettings, testUser } from './helpers'

const mocks = vi.hoisted(() => ({ redeem: vi.fn(), history: vi.fn(), balances: vi.fn(), refresh: vi.fn() }))
vi.mock('@/api/redeem', () => ({
  redeemAPI: { redeem: mocks.redeem, getHistory: mocks.history, getGroupBalances: mocks.balances },
  default: { redeem: mocks.redeem, getHistory: mocks.history, getGroupBalances: mocks.balances },
}))
vi.mock('@/api/user', () => ({ userAPI: { getCurrentUser: mocks.refresh } }))

const item = (id: number, overrides: Record<string, unknown> = {}) => ({
  id, code: `CODE-${id}-abcdefgh`, type: 'balance', value: 5, status: 'used', used_by: 1,
  used_at: '2026-01-02T03:04:05Z', created_at: '2026-01-01T00:00:00Z', group_id: null, validity_days: 0,
  notes: '', group: null, ...overrides,
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  useAuthStore.setState({ user: testUser, refreshUser: vi.fn(async () => undefined) })
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, contact_info: 'support@example.test' } })
  mocks.history.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 })
  mocks.balances.mockResolvedValue([])
  mocks.redeem.mockResolvedValue({ message: 'Added $5', type: 'balance', value: 5, new_balance: 15 })
})
afterEach(() => { vi.restoreAllMocks() })

describe('RedeemPage coverage', () => {
  it('renders group balances, grants, contact guidance and every history entry type with pagination', async () => {
    const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
    mocks.balances.mockResolvedValueOnce([
      { group_id: 9, group_name: 'Team', available_balance: 12.5, grants: [
        { available_balance: 2.5, expires_at: '2030-01-01T00:00:00Z' },
        { available_balance: 10, expires_at: null },
      ] },
    ])
    mocks.history.mockResolvedValueOnce({
      items: [
        item(1),
        item(2, { type: 'balance', value: -2 }),
        item(3, { type: 'group_balance', value: 3, group: { id: 9, name: 'Team' }, balance_expires_at: '2030-01-01T00:00:00Z', notes: 'expires soon' }),
        item(4, { type: 'group_balance', value: 4, group: null, balance_expires_at: null }),
        item(5, { type: 'admin_balance', value: 5 }),
        item(6, { type: 'admin_balance', value: -6 }),
        item(7, { type: 'concurrency', value: 3 }),
        item(8, { type: 'admin_concurrency', value: -1 }),
        item(9, { type: 'admin_concurrency', value: 2 }),
        item(10, { type: 'subscription', value: 30, validity_days: 30, group: { id: 9, name: 'Pro' } }),
        item(11, { type: 'subscription', value: 12, validity_days: 0, group: null }),
        item(12, { type: 'unknown_type', value: 1 }),
      ],
      total: 40, page: 1, page_size: 20, pages: 2,
    })
    await renderUser(<RedeemPage />)
    expect(await screen.findByText('Team')).toBeInTheDocument()
    expect(screen.getByText('$12.50')).toBeInTheDocument()
    expect(Array.from(document.querySelectorAll('.group-balance-batch')).some(el => el.textContent?.includes('$2.50') && el.textContent?.includes('Expires:'))).toBe(true)
    expect(screen.getAllByText(/Never expires/).length).toBeGreaterThan(0)
    expect(screen.getByText('support@example.test')).toBeInTheDocument()
    expect((await screen.findAllByText('+$5.00')).length).toBeGreaterThan(0)
    expect(screen.getByText('$-2.00')).toBeInTheDocument()
    expect(screen.getAllByText('+$3.00').length).toBeGreaterThan(0)
    expect(screen.getByText('+3 requests')).toBeInTheDocument()
    expect(screen.getByText('-1 requests')).toBeInTheDocument()
    expect(screen.getAllByText('Admin Adjustment').length).toBeGreaterThan(0)
    expect(screen.getByText('30 days - Pro')).toBeInTheDocument()
    expect(screen.getByText('12 days')).toBeInTheDocument()
    expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0)
    expect(screen.getByText('expires soon')).toBeInTheDocument()
    expect(showToast).not.toHaveBeenCalled()

    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Go to page 2' })[0]!) })
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(2, 20))
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox', { name: 'Per page' }))
    })
    await act(async () => { fireEvent.click(await screen.findByRole('option', { name: '10' })) })
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 10))
  })

  it('renders group-balance, subscription and concurrency success details and warns when refresh fails', async () => {
    const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
    useAuthStore.setState({ user: testUser, refreshUser: vi.fn().mockRejectedValueOnce(new Error('refresh offline')).mockResolvedValue(undefined) })
    mocks.history.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 })
    mocks.redeem
      .mockResolvedValueOnce({ message: 'Group credited', type: 'group_balance', value: 5, group: { name: 'Team' }, balance_expires_at: '2030-01-01T00:00:00Z', new_balance: 20 })
      .mockResolvedValueOnce({ message: 'Subscription added', type: 'subscription', value: 30, validity_days: 30, group_name: 'Pro', new_concurrency: 4 })
      .mockResolvedValueOnce({ message: 'Concurrency added', type: 'concurrency', value: 2, new_concurrency: 5 })
      .mockResolvedValueOnce({ message: 'Permanent group', type: 'group_balance', value: 1, group: null, balance_expires_at: null })
    await renderUser(<RedeemPage />)
    const input = await screen.findByRole('textbox', { name: 'Redeem Code' })
    const submit = async (code: string) => {
      fireEvent.change(input, { target: { value: code } })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Redeem Code' })) })
    }
    await submit('GROUP')
    expect(await screen.findByText('Group credited')).toBeInTheDocument()
    expect(screen.getByText(/Group balance credited: \$5\.00/).closest('p')).toHaveTextContent('- Team')
    expect(screen.getByText(/New Balance/)).toHaveTextContent('20.00')
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('warning', 'Redeemed successfully, but failed to refresh account information.'))

    await submit('SUB')
    expect(await screen.findByText('Subscription added')).toBeInTheDocument()
    expect(screen.getByText(/Subscription Assigned/)).toHaveTextContent('Pro')
    expect(screen.getByText(/30 days/)).toBeInTheDocument()
    expect(screen.getByText(/New Concurrency/)).toHaveTextContent('4 requests')

    await submit('CONC')
    expect(await screen.findByText('Concurrency added')).toBeInTheDocument()
    expect(screen.getByText(/Added: 2 concurrent requests/)).toBeInTheDocument()

    await submit('PERM')
    expect(await screen.findByText('Permanent group')).toBeInTheDocument()
    expect(screen.getByText(/Never expires/)).toBeInTheDocument()
  })

  it('guards empty submissions, reports server failures and history load failures', async () => {
    const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
    mocks.redeem.mockRejectedValueOnce({ status: 400, reason: 'REDEEM_CODE_USED', message: 'used' })
    mocks.history.mockRejectedValueOnce(new Error('history offline'))
    await renderUser(<RedeemPage />)
    const form = document.querySelector('form')!
    await act(async () => { fireEvent.submit(form) })
    expect(showToast).toHaveBeenCalledWith('error', 'Please enter a redeem code')
    expect(mocks.redeem).not.toHaveBeenCalled()

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('error', 'Failed to load activity. Please try again.'))
    expect(screen.getByText('Your redemption history will appear here')).toBeInTheDocument()

    const input = screen.getByRole('textbox', { name: 'Redeem Code' })
    fireEvent.change(input, { target: { value: 'USED' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Redeem Code' })) })
    expect(await screen.findByRole('alert')).toHaveTextContent('This redeem code has already been used.')
    expect(showToast).toHaveBeenCalledWith('error', 'Redemption Failed')
  })
})
