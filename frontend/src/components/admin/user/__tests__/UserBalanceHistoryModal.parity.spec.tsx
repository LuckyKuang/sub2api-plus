import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UserBalanceHistoryModal from '../UserBalanceHistoryModal'

const mocks = vi.hoisted(() => ({ getHistory: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { users: { getUserBalanceHistory: mocks.getHistory } } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showError: mocks.showError }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, te: () => false, locale: { value: 'en' } }),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; count?: number; days?: number }) => options?.count !== undefined ? `${key}:${options.count}` : options?.days !== undefined ? `${key}:${options.days}` : options?.defaultValue ?? key,
  }),
}))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const makeUser = (overrides: Record<string, unknown> = {}) => ({
  id: 42, email: 'member@example.com', username: 'member', balance: 12.5, notes: 'VIP', created_at: '2026-01-01T00:00:00Z', ...overrides,
})
const historyItem = (overrides: Record<string, unknown> = {}) => ({
  id: 1, type: 'balance', value: 10, created_at: '2026-02-01T00:00:00Z', used_at: null, notes: '', code: 'CODE1234567890', ...overrides,
})
async function mountModal(props: Record<string, unknown> = {}) {
  const view = render(<UserBalanceHistoryModal show={false} user={makeUser()} {...props} />)
  view.rerender(<UserBalanceHistoryModal show user={makeUser()} {...props} />)
  await act(async () => {})
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getHistory.mockResolvedValue({ items: [historyItem()], total: 1, total_recharged: 100 })
})

describe('UserBalanceHistoryModal parity', () => {
  it('loads the first page on open with no type filter and shows the user summary', async () => {
    await mountModal()
    await waitFor(() => expect(mocks.getHistory).toHaveBeenCalledWith(42, 1, 15, undefined))
    const text = document.body.textContent ?? ''
    expect(text).toContain('member@example.com')
    expect(text).toContain('member')
    expect(text).toContain('admin.users.notes')
    expect(text).toContain('VIP')
    expect(text).toContain('$12.50')
    expect(text).toContain('$100.00')
    expect(text).toContain('redeem.balanceAddedRedeem')
    expect(text).toContain('+$10.00')
  })

  it('renders deletion and balance badges, notes truncation and admin adjustment marker', async () => {
    mocks.getHistory.mockResolvedValue({
      items: [
        historyItem({ id: 1, type: 'admin_balance', value: -5, notes: 'x'.repeat(80) }),
        historyItem({ id: 2, type: 'subscription', value: 30, validity_days: 30, group: { name: 'Pro' } }),
        historyItem({ id: 3, type: 'subscription', value: 7 }),
        historyItem({ id: 4, type: 'concurrency', value: 4 }),
        historyItem({ id: 5, type: 'admin_concurrency', value: -2 }),
        historyItem({ id: 6, type: 'affiliate_balance', value: 1 }),
        historyItem({ id: 7, type: 'unknown', value: 3 }),
      ],
      total: 7, total_recharged: 0,
    })
    await mountModal({ user: makeUser({ deleted_at: '2026-03-01T00:00:00Z', notes: '' }) })
    await waitFor(() => expect(mocks.getHistory).toHaveBeenCalled())
    const text = document.body.textContent ?? ''
    expect(text).toContain('admin.usage.userDeletedBadge')
    expect(text).toContain('redeem.balanceDeductedAdmin')
    expect(text).toContain('$-5.00')
    expect(text).toContain('redeem.adminAdjustment')
    expect(text).toContain(`${'x'.repeat(55)}...`)
    expect(text).not.toContain('x'.repeat(60))
    expect(text).toContain('30d - Pro')
    expect(text).toContain('7d')
    expect(text).toContain('+4')
    expect(text).toContain('-2')
    expect(text).toContain('redeem.balanceAddedAffiliate')
    expect(text).toContain('common.unknown')
    expect(text).toContain('CODE1234...')
  })

  it('reloads with the selected type filter and page updates', async () => {
    mocks.getHistory.mockResolvedValue({ items: [historyItem()], total: 16, total_recharged: 0 })
    await mountModal()
    await waitFor(() => expect(mocks.getHistory).toHaveBeenCalled())
    await click(screen.getByRole('combobox'))
    await click(await screen.findByRole('option', { name: 'admin.users.typeAdminBalance' }))
    await waitFor(() => expect(mocks.getHistory).toHaveBeenLastCalledWith(42, 1, 15, 'admin_balance'))
    await click(screen.getAllByRole('button', { name: 'Next page' })[0]!)
    await waitFor(() => expect(mocks.getHistory).toHaveBeenLastCalledWith(42, 2, 15, 'admin_balance'))
  })

  it('shows an empty state and hides pagination when no history exists', async () => {
    mocks.getHistory.mockResolvedValue({ items: [], total: 0, total_recharged: 0 })
    await mountModal()
    await waitFor(() => expect(screen.getByText('admin.users.noBalanceHistory')).toBeInTheDocument())
    expect(screen.queryAllByRole('button', { name: 'Next page' })).toHaveLength(0)
  })

  it('emits deposit and withdraw actions unless actions are hidden', async () => {
    const onDeposit = vi.fn()
    const onWithdraw = vi.fn()
    const view = render(<UserBalanceHistoryModal show={false} user={makeUser()} onDeposit={onDeposit} onWithdraw={onWithdraw} />)
    view.rerender(<UserBalanceHistoryModal show user={makeUser()} onDeposit={onDeposit} onWithdraw={onWithdraw} />)
    await act(async () => {})
    await click(screen.getByRole('button', { name: 'admin.users.deposit' }))
    await click(screen.getByRole('button', { name: 'admin.users.withdraw' }))
    expect(onDeposit).toHaveBeenCalledTimes(1)
    expect(onWithdraw).toHaveBeenCalledTimes(1)
    view.unmount()

    await mountModal({ hideActions: true })
    expect(document.body.textContent).not.toContain('admin.users.deposit')
    expect(document.body.textContent).not.toContain('admin.users.withdraw')
  })

  it('keeps the modal usable when history loading fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getHistory.mockRejectedValueOnce(new Error('history unavailable'))
    await mountModal()
    await waitFor(() => expect(screen.getByText('admin.users.noBalanceHistory')).toBeInTheDocument())
    expect(error).toHaveBeenCalled()
  })

  it('does not fetch history without a user on open', async () => {
    await mountModal({ user: null })
    expect(mocks.getHistory).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('member@example.com')
  })
})
