import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useAuthStore } from '@/stores/auth'
import RedeemPage from '../RedeemPage'
import { renderUser, testUser } from './helpers'

const mocks = vi.hoisted(() => ({ redeem: vi.fn(), history: vi.fn(), balances: vi.fn(), refresh: vi.fn() }))
vi.mock('@/api/redeem', () => ({ redeemAPI: { redeem: mocks.redeem, getHistory: mocks.history, getGroupBalances: mocks.balances }, default: { redeem: mocks.redeem, getHistory: mocks.history, getGroupBalances: mocks.balances } }))
vi.mock('@/api/user', () => ({ userAPI: { getCurrentUser: mocks.refresh } }))
beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ user: testUser, refreshUser: vi.fn(async () => undefined) })
  mocks.history.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }); mocks.balances.mockResolvedValue([])
  mocks.redeem.mockResolvedValue({ message: 'Added $5', type: 'balance', value: 5, new_balance: 15 })
})

// The input and the guidance region both mention redeem codes. A successful
// write renders both the server message and the credited amount. An uncertain
// result must not refresh history, and assistance keeps text selectable but
// read-only while disabling submission. Empty input must never submit.
describe('RedeemPage requirement scenarios', () => {
  it('success redeems the trimmed code, clears input, and refreshes history and balance', async () => {
    const u = userEvent.setup(); await renderUser(<RedeemPage />)
    const input = await screen.findByRole('textbox', { name: 'Redeem Code' })
    await u.type(input, '  CODE-123  '); await u.click(screen.getByRole('button', { name: 'Redeem Code' }))
    expect(await screen.findByText('Added $5')).toBeVisible()
    expect(screen.getByText('Added: $5.00')).toBeVisible()
    expect(mocks.redeem).toHaveBeenCalledWith('CODE-123')
    expect(input).toHaveValue('')
    await waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(2))
    expect(mocks.balances).toHaveBeenCalledTimes(2)
  })

  it('empty code causes no redemption write', async () => {
    const u = userEvent.setup(); await renderUser(<RedeemPage />)
    const button = await screen.findByRole('button', { name: 'Redeem Code' })
    expect(button).toBeDisabled(); await u.click(button)
    expect(mocks.redeem).not.toHaveBeenCalled()
  })

  it('network failure reports an uncertain outcome instead of claiming success', async () => {
    mocks.redeem.mockRejectedValue({ status: 0, message: 'Network Error' })
    const u = userEvent.setup(); await renderUser(<RedeemPage />)
    await u.type(await screen.findByRole('textbox', { name: 'Redeem Code' }), 'CODE')
    await u.click(screen.getByRole('button', { name: 'Redeem Code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/unknown|uncertain|result/i)
    expect(screen.queryByText(/Added:?\s*\$5/)).not.toBeInTheDocument()
    expect(mocks.history).toHaveBeenCalledTimes(1)
  })

  it('read-only assistance cannot redeem', async () => {
    const u = userEvent.setup(); await renderUser(<RedeemPage />)
    const input = await screen.findByRole('textbox', { name: 'Redeem Code' })
    act(() => { adminSupportContext.value = { userId: 99, actorId: 1 } })
    await waitFor(() => expect(input).toHaveAttribute('readonly'))
    expect(screen.getByRole('button', { name: 'Redeem Code' })).toBeDisabled()
    await u.type(input, 'CODE'); expect(input).toHaveValue(''); await u.click(screen.getByRole('button', { name: 'Redeem Code' }))
    expect(mocks.redeem).not.toHaveBeenCalled()
  })

  it('renders group balances with permanent and expiring batches', async () => {
    mocks.balances.mockResolvedValueOnce([{
      group_id: 5,
      group_name: 'GPT-5.2 旗舰池',
      available_balance: 35.5,
      grants: [
        { available_balance: 10, expires_at: '2026-12-31T06:59:40Z' },
        { available_balance: 25.5, expires_at: null },
      ],
    }])
    await renderUser(<RedeemPage />)
    const block = await screen.findByTestId('group-balance-list')
    expect(block).toHaveTextContent('GPT-5.2 旗舰池')
    expect(block).toHaveTextContent('$35.50')
    expect(block).toHaveTextContent('$25.50')
    expect(block).toHaveTextContent('Expires:')
    expect(block).toHaveTextContent('Never expires')
  })
})
