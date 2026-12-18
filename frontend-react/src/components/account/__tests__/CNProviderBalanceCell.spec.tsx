import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CNProviderBalanceCell from '../CNProviderBalanceCell'
import type { Account } from '@/types'
const mocks = vi.hoisted(() => ({ queryBalance: vi.fn() }))
vi.mock('@/api/admin/cnProviders', () => ({ default: { queryBalance: mocks.queryBalance } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const account = { id: 7, platform: 'kimi', type: 'apikey', credentials: { account_mode: 'payg' }, extra: { kimi_balance: 12.5, kimi_balance_currency: 'CNY' } } as Account
const native = { id: 42, platform: 'deepseek', type: 'oauth', credentials: { account_mode: 'payg', oauth_provider: 'deepseek', oauth_region: 'cn' }, extra: { deepseek_balances: [{ currency: 'CNY', balance: 3 }, { currency: 'USD', balance: 4 }], deepseek_bonus_balances: [{ currency: 'CNY', balance: 2 }] } } as Account
beforeEach(() => mocks.queryBalance.mockReset())
const queryByTest = (id: string) => document.querySelector<HTMLElement>(`[data-test="${id}"]`)
const getByTest = (id: string) => {
  const element = queryByTest(id)
  if (!element) throw new Error(`missing [data-test="${id}"]`)
  return element
}
async function probe() { fireEvent.click(getByTest('cn-provider-balance-probe')); await waitFor(() => expect(getByTest('cn-provider-balance-probe')).toBeEnabled()) }
describe('CNProviderBalanceCell', () => {
  it('renders persisted balance as static text with an explicit query action', async () => {
    render(<CNProviderBalanceCell account={account} />)
    expect(mocks.queryBalance).not.toHaveBeenCalled()
    expect(getByTest('cn-provider-balance-value')).toHaveTextContent('CNY 12.50')
    expect(getByTest('cn-provider-balance-probe')).toHaveTextContent('admin.accounts.cnProviders.probe')
    mocks.queryBalance.mockResolvedValue({ success: true, balance: 12.5, currency: 'CNY' }); await probe()
    expect(mocks.queryBalance).toHaveBeenCalledExactlyOnceWith(7)
  })
  it('shows the low-balance badge from the snapshot marker', () => {
    render(<CNProviderBalanceCell account={{ ...account, extra: { kimi_balance: 0.4, kimi_balance_low: true } } as Account} />)
    expect(screen.getByText('admin.accounts.cnProviders.balanceLow')).toBeInTheDocument()
  })
  it('keeps the snapshot balance visible when a query fails', async () => {
    mocks.queryBalance.mockResolvedValue({ success: false, error: 'HTTP 401' }); render(<CNProviderBalanceCell account={account} />); await probe()
    expect(getByTest('cn-provider-balance-value')).toHaveTextContent('CNY 12.50')
    expect(screen.getByText('HTTP 401')).toBeInTheDocument()
  })
  it('shows persisted native recharge and bonus wallets separately without merging currencies or wallet kinds', () => {
    render(<CNProviderBalanceCell account={native} />)
    const normal = getByTest('cn-provider-balance-value'), bonus = getByTest('cn-provider-bonus-balance-value')
    expect(normal).toHaveTextContent('admin.accounts.cnProviders.normalBalance')
    expect(normal).toHaveTextContent('CNY 3.00 · USD 4.00'); expect(normal).not.toHaveTextContent('5.00')
    expect(bonus).toHaveTextContent('admin.accounts.cnProviders.bonusBalance'); expect(bonus).toHaveTextContent('CNY 2.00'); expect(bonus).not.toHaveTextContent('USD')
    expect(mocks.queryBalance).not.toHaveBeenCalled()
  })
  it('refreshes both native wallet kinds independently from the successful probe', async () => {
    mocks.queryBalance.mockResolvedValue({ success: true, balance: 10, currency: 'USD', balances: [{ currency: 'USD', balance: 10 }], bonus_balances: [{ currency: 'CNY', balance: 6 }, { currency: 'USD', balance: 1 }] })
    render(<CNProviderBalanceCell account={native} />); await probe()
    expect(getByTest('cn-provider-balance-value')).toHaveTextContent('USD 10.00')
    expect(getByTest('cn-provider-bonus-balance-value')).toHaveTextContent('CNY 6.00 · USD 1.00')
    expect(getByTest('cn-provider-balance-value')).not.toHaveTextContent('11.00')
  })
  it('keeps both valid wallet snapshots when the native probe is unknown', async () => {
    mocks.queryBalance.mockResolvedValue({ success: false, error: 'Account wallet unavailable' }); render(<CNProviderBalanceCell account={native} />); await probe()
    expect(getByTest('cn-provider-balance-value')).toHaveTextContent('CNY 3.00 · USD 4.00')
    expect(getByTest('cn-provider-bonus-balance-value')).toHaveTextContent('CNY 2.00')
    expect(screen.getByText('Account wallet unavailable')).toBeInTheDocument()
  })
  it('clears a previous bonus observation after a successful explicitly empty bonus response', async () => {
    mocks.queryBalance.mockResolvedValue({ success: true, balance: 9, currency: 'CNY', balances: [{ currency: 'CNY', balance: 9 }], bonus_balances: [] }); render(<CNProviderBalanceCell account={native} />); await probe()
    expect(getByTest('cn-provider-balance-value')).toHaveTextContent('CNY 9.00')
    expect(queryByTest('cn-provider-bonus-balance-value')).toBeNull()
  })
})
