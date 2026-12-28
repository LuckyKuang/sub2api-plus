import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useSubscriptionStore } from '@/stores/subscriptions'
import RedeemPage from '../RedeemPage'
import { renderUser, testUser } from './helpers'

const mocks = vi.hoisted(() => ({ redeem: vi.fn(), history: vi.fn(), balances: vi.fn() }))
vi.mock('@/api/redeem', () => ({
  redeemAPI: { redeem: mocks.redeem, getHistory: mocks.history, getGroupBalances: mocks.balances },
  default: { redeem: mocks.redeem, getHistory: mocks.history, getGroupBalances: mocks.balances },
}))

const historyPage = (items: unknown[] = [], total = 0) => ({ items, total, page: 1, page_size: 20, pages: 0 })
const historyItem = (id: number, overrides: Record<string, unknown> = {}) => ({
  id, code: 'REDEEM-CODE', type: 'balance', value: 20, status: 'used', used_at: '2026-03-08T00:00:00Z',
  created_at: '2026-03-08T00:00:00Z', ...overrides,
})
const desktop = () => document.querySelector<HTMLElement>('.pagination-desktop')!
const pagerButton = (name: string) => within(desktop()).getByRole('button', { name })
const selectValue = () => document.querySelector('.select-value')?.textContent

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  useAuthStore.setState({ user: testUser, refreshUser: vi.fn().mockResolvedValue(testUser) })
  useSubscriptionStore.setState({
    activeSubscriptions: [], loading: false, loaded: false, lastFetchedAt: null,
    fetchActiveSubscriptions: vi.fn().mockResolvedValue([]),
  })
  mocks.redeem.mockResolvedValue({ type: 'balance', value: 20, message: 'Code applied', new_balance: 30 })
  mocks.history.mockResolvedValue(historyPage())
  mocks.balances.mockResolvedValue([])
})

describe('RedeemPage refresh after redemption', () => {
  it.each(['balance', 'concurrency', 'subscription'])(
    'keeps a successful %s redemption when profile refresh fails', async (type) => {
      const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
      const fetchActive = vi.fn().mockResolvedValue([])
      useSubscriptionStore.setState({ fetchActiveSubscriptions: fetchActive })
      useAuthStore.setState({ user: testUser, refreshUser: vi.fn().mockRejectedValue({ status: 503, message: 'Service unavailable' }) })
      mocks.redeem.mockResolvedValue({ type, value: 20, message: 'Code applied' })
      mocks.history
        .mockResolvedValueOnce(historyPage())
        .mockResolvedValueOnce(historyPage([historyItem(1, { type })], 1))
      await renderUser(<RedeemPage />)
      await waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(1))
      const input = screen.getByRole('textbox', { name: 'Redeem Code' })
      fireEvent.change(input, { target: { value: ' REDEEM-CODE ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Redeem Code' }))

      expect(await screen.findByText('Code applied')).toBeInTheDocument()
      expect(mocks.redeem).toHaveBeenCalledWith('REDEEM-CODE')
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('warning', 'Redeemed successfully, but failed to refresh account information.'))
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('success', 'Code redeemed successfully!'))
      expect(showToast).not.toHaveBeenCalledWith('error', expect.anything())
      expect(screen.getByText('REDEEM-C...')).toBeInTheDocument()
      await waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(input).toHaveValue(''))
      expect(input).toBeEnabled()
      if (type === 'subscription') expect(fetchActive).toHaveBeenCalledWith(true)
      else expect(fetchActive).not.toHaveBeenCalled()
    }
  )

  it('pages on the server, changes size, and resets page and total after redeeming', async () => {
    mocks.history.mockResolvedValue(historyPage([], 101))
    await renderUser(<RedeemPage />)
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 20))
    expect(pagerButton('Previous page')).toBeDisabled()
    fireEvent.click(pagerButton('Next page'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(2, 20))
    fireEvent.click(pagerButton('Previous page'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 20))

    fireEvent.click(screen.getByRole('combobox', { name: 'Per page' }))
    fireEvent.click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 50))
    fireEvent.click(screen.getByRole('combobox', { name: 'Per page' }))
    fireEvent.click(await screen.findByRole('option', { name: '100' }))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 100))
    fireEvent.click(pagerButton('Next page'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(2, 100))
    expect(pagerButton('Next page')).toBeDisabled()

    mocks.history.mockResolvedValue(historyPage([], 102))
    fireEvent.change(screen.getByRole('textbox', { name: 'Redeem Code' }), { target: { value: 'NEW-CODE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Redeem Code' }))
    expect(await screen.findByText('Code applied')).toBeInTheDocument()
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 100))
    await waitFor(() => expect(desktop().textContent).toContain('102'))
    expect(pagerButton('Previous page')).toBeDisabled()
  })

  it('restores the loaded size and keeps rows and navigation usable after a size request fails', async () => {
    const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
    mocks.history.mockResolvedValue(historyPage([historyItem(1, { code: 'OLD-ROWS' })], 61))
    await renderUser(<RedeemPage />)
    expect(await screen.findByText('OLD-ROWS...')).toBeInTheDocument()
    fireEvent.click(pagerButton('Next page'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(2, 20))

    let rejectRequest!: (error: Error) => void
    mocks.history.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectRequest = reject }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Per page' }))
    fireEvent.click(await screen.findByRole('option', { name: '50' }))
    expect(mocks.history).toHaveBeenLastCalledWith(1, 50)
    expect(pagerButton('Next page')).toBeDisabled()
    rejectRequest(new Error('Network error'))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('error', 'Failed to load activity. Please try again.'))
    expect(selectValue()).toBe('20')
    expect(screen.getByText('OLD-ROWS...')).toBeInTheDocument()
    expect(desktop().textContent).toContain('61')
    expect(pagerButton('Previous page')).toBeEnabled()
    expect(pagerButton('Next page')).toBeEnabled()

    fireEvent.click(pagerButton('Next page'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(3, 20))
    await waitFor(() => expect(pagerButton('Next page')).toBeEnabled())
    fireEvent.click(screen.getByRole('combobox', { name: 'Per page' }))
    fireEvent.click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 50))
    await waitFor(() => expect(selectValue()).toBe('50'))
    expect(pagerButton('Previous page')).toBeDisabled()
  })

  it.each(['success', 'failure'])('ignores a stale history %s after a newer request succeeds', async (outcome) => {
    const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
    mocks.history.mockResolvedValueOnce(historyPage([historyItem(1, { code: 'OLD-ROWS' })], 61))
    await renderUser(<RedeemPage />)
    expect(await screen.findByText('OLD-ROWS...')).toBeInTheDocument()

    let resolveOld!: (value: unknown) => void
    let rejectOld!: (error: Error) => void
    mocks.history.mockImplementationOnce(() => new Promise((resolve, reject) => { resolveOld = resolve; rejectOld = reject }))
    fireEvent.click(pagerButton('Next page'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(2, 20))
    mocks.history.mockResolvedValue(historyPage([historyItem(2, { code: 'NEW-ROWS', value: 30 })], 61))
    fireEvent.change(screen.getByRole('textbox', { name: 'Redeem Code' }), { target: { value: 'NEW' } })
    fireEvent.click(screen.getByRole('button', { name: 'Redeem Code' }))
    expect(await screen.findByText('NEW-ROWS...')).toBeInTheDocument()
    if (outcome === 'success') resolveOld(historyPage([historyItem(3, { code: 'STALE-OLD' })], 99))
    else rejectOld(new Error('Stale network error'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 20))
    expect(screen.getByText('NEW-ROWS...')).toBeInTheDocument()
    expect(screen.queryByText('STALE-OL...')).not.toBeInTheDocument()
    expect(desktop().textContent).toContain('61')
    expect(selectValue()).toBe('20')
    expect(showToast).not.toHaveBeenCalledWith('error', 'Failed to load activity. Please try again.')
  })

  it('disables both paging buttons for empty history', async () => {
    await renderUser(<RedeemPage />)
    await waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(1))
    const pagers = document.querySelectorAll('.pagination-button')
    expect(pagers.length).toBeGreaterThan(0)
    for (const label of ['Previous page', 'Next page']) {
      for (const button of screen.getAllByRole('button', { name: label })) expect(button).toBeDisabled()
    }
  })

  it('keeps history navigation independent from the scrollable records and retains all guidance', async () => {
    mocks.history.mockResolvedValue(historyPage([], 61))
    await renderUser(<RedeemPage />)
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(1, 20))
    const guidance = document.querySelectorAll('.redeem-guide-card')
    expect(guidance).toHaveLength(4)
    expect(screen.getByText('Each code can only be used once')).toBeInTheDocument()
    const history = document.querySelector<HTMLElement>('.redeem-history')!
    const navigation = document.querySelector<HTMLElement>('.redeem-history-pagination nav')!
    expect(history.contains(navigation)).toBe(false)
    history.scrollTop = 120
    fireEvent.click(pagerButton('Next page'))
    await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(2, 20))
    expect(history.scrollTop).toBe(0)
    expect(mocks.redeem).not.toHaveBeenCalled()
  })

  it('preserves the existing subscription refresh warning after successful redemption', async () => {
    const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
    useSubscriptionStore.setState({ fetchActiveSubscriptions: vi.fn().mockRejectedValue(new Error('Network Error')) })
    mocks.redeem.mockResolvedValue({ type: 'subscription', value: 20, message: 'Code applied' })
    await renderUser(<RedeemPage />)
    await waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(1))
    fireEvent.change(screen.getByRole('textbox', { name: 'Redeem Code' }), { target: { value: 'SUB' } })
    fireEvent.click(screen.getByRole('button', { name: 'Redeem Code' }))
    expect(await screen.findByText('Code applied')).toBeInTheDocument()
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('warning', 'Redeemed successfully, but failed to refresh subscription status.'))
    expect(showToast).not.toHaveBeenCalledWith('error', expect.anything())
    expect(showToast).toHaveBeenCalledWith('success', 'Code redeemed successfully!')
    await waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(2))
  })
})
