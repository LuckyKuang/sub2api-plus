import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpenAIQuotaResetCell from '../OpenAIQuotaResetCell'
import type { Account } from '@/types'
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), reset: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: { refreshOpenAIQuota: mocks.refresh, resetOpenAIQuota: mocks.reset } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => params?.time ? `${key}:${params.time}` : params?.count != null ? `${key}:${params.count}` : key }) }))
const account = (extra: Account['extra'] = {}, parent_account_id: number | null = null) => ({ id: 1, platform: 'openai', type: 'oauth', parent_account_id, extra }) as Account
const cached = (count: number, expiries: string[]) => account({ codex_reset_credit_snapshot: { available_count: count, credits: expiries.map(expires_at => ({ expires_at })) } })
const future = '2099-07-03T04:05:06Z', later = '2099-07-05T04:05:06Z'
const buttons = () => screen.getAllByRole('button')
beforeEach(() => { mocks.refresh.mockReset(); mocks.reset.mockReset() })
async function confirm() { fireEvent.click(buttons()[1]!); fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.accounts.openaiQuotaReset.reset' })) }
describe('OpenAIQuotaResetCell parity', () => {
  it('disables shadow reset and distinguishes need-query on a normal account', () => {
    const view = render(<OpenAIQuotaResetCell account={account({}, 100)} />); expect(buttons()[1]).toBeDisabled(); expect(buttons()[1]).toHaveAttribute('title', 'admin.accounts.openaiQuotaReset.resetTooltipShadow')
    view.rerender(<OpenAIQuotaResetCell account={account()} />); expect(buttons()[1]).toHaveAttribute('title', 'admin.accounts.openaiQuotaReset.resetTooltipNeedQuery')
  })
  it('hydrates cached credits without probing and drops expired credits while clamping the count', () => {
    const view = render(<OpenAIQuotaResetCell account={cached(2, [later, future])} />)
    expect(mocks.refresh).not.toHaveBeenCalled(); expect(screen.getByText('+1')).toBeInTheDocument(); expect(buttons()[1]).toBeEnabled()
    view.rerender(<OpenAIQuotaResetCell account={cached(1, ['2020-01-01T00:00:00Z'])} />); view.rerender(<OpenAIQuotaResetCell account={cached(1, ['2020-01-01T00:00:00Z'])} key="expired" />); expect(buttons()[1]).toBeDisabled(); expect(screen.queryByText(/expiresAt:/)).not.toBeInTheDocument()
    view.rerender(<OpenAIQuotaResetCell account={cached(3, ['2020-01-01T00:00:00Z', future])} />); expect(screen.getByText('1')).toBeInTheDocument(); expect(screen.queryByText('+1')).not.toBeInTheDocument()
  })
  it('collapses to the earliest expiry, expands all entries including invalid dates, and omits the toggle for one card', async () => {
    mocks.refresh.mockResolvedValue({ rate_limit_reset_credits: { available_count: 3, credits: [{ expires_at: later }, { expires_at: future }, { expires_at: 'not-a-date' }] }, fetched_at: 1, cache_persisted: true })
    const view = render(<OpenAIQuotaResetCell account={account()} />); fireEvent.click(buttons()[0]!); await waitFor(() => expect(screen.getByText('+2')).toBeInTheDocument())
    expect(screen.queryByText('not-a-date')).not.toBeInTheDocument(); expect(screen.getByTestId('reset-credit-expiry-toggle')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByTestId('reset-credit-expiry-toggle')); expect(screen.getByTestId('reset-credit-expiry-details')).toHaveTextContent('not-a-date'); expect(document.body).not.toHaveTextContent('undefined')
    mocks.refresh.mockResolvedValue({ rate_limit_reset_credits: { available_count: 1, credits: [{ expires_at: future }] }, fetched_at: 1, cache_persisted: true }); view.unmount(); render(<OpenAIQuotaResetCell account={account()} />); fireEvent.click(buttons()[0]!); await waitFor(() => expect(screen.getByText(/expiresAt:/)).toBeInTheDocument()); expect(screen.queryByTestId('reset-credit-expiry-toggle')).not.toBeInTheDocument()
  })
  it('keeps live credits and reset enabled when snapshot persistence fails', async () => {
    mocks.refresh.mockResolvedValue({ rate_limit_reset_credits: { available_count: 2 }, fetched_at: 1, cache_persisted: false }); render(<OpenAIQuotaResetCell account={account()} />); fireEvent.click(buttons()[0]!)
    await screen.findByText('admin.accounts.openaiQuotaReset.refreshCachePersistFailed'); expect(screen.getByText('2')).toBeInTheDocument(); expect(buttons()[1]).toBeEnabled()
  })
  it.each([[true, 'admin.accounts.openaiQuotaReset.resetSuccess'], [false, 'admin.accounts.openaiQuotaReset.resetCacheRefreshFailed']])('uses the reset response and returns the recovered account (cache=%s)', async (cache_refreshed, message) => {
    const recovered = account(); const updated = vi.fn(); mocks.reset.mockResolvedValue({ code: 'success', windows_reset: 1, cache_refreshed, quota: { rate_limit_reset_credits: { available_count: 0, credits: [] }, fetched_at: 1 }, account: recovered, warning_code: cache_refreshed ? undefined : 'reset_credit_cache_refresh_failed' })
    render(<OpenAIQuotaResetCell account={cached(1, [future])} onAccountUpdated={updated} />); await confirm()
    await waitFor(() => expect(mocks.reset).toHaveBeenCalledExactlyOnceWith(1)); expect(mocks.refresh).not.toHaveBeenCalled(); expect(screen.getByText(message)).toBeInTheDocument(); expect(updated).toHaveBeenCalledExactlyOnceWith(recovered)
    if (cache_refreshed) expect(screen.queryByText(/expiresAt:/)).not.toBeInTheDocument(); else expect(screen.getByText(/expiresAt:/)).toBeInTheDocument()
  })
  it('stops after account recovery failure without returning an account', async () => {
    const updated = vi.fn(); mocks.reset.mockResolvedValue({ code: 'success', windows_reset: 1, cache_refreshed: false, account_state_recovered: false, warning_code: 'account_state_recovery_failed' })
    render(<OpenAIQuotaResetCell account={cached(1, [future])} onAccountUpdated={updated} />); await confirm()
    await screen.findByText('admin.accounts.openaiQuotaReset.resetAccountRecoveryFailed'); expect(mocks.refresh).not.toHaveBeenCalled(); expect(updated).not.toHaveBeenCalled(); expect(buttons()[1]).toBeDisabled()
  })
  it.each([['checking', 'checking'], ['available', 'available'], ['resetting', 'resetting'], ['success', 'success'], ['no_credit', 'noCredit'], ['failed', 'failed']] as const)('renders automatic %s state without card identifiers', (status, label) => {
    render(<OpenAIQuotaResetCell account={account({ auto_reset_credit_enabled: true, codex_auto_reset_credit_state: { status, trigger_window: '5h', available_count: 1 } })} />)
    const state = screen.getByTestId('auto-reset-credit-state'); expect(state).toHaveTextContent(`admin.accounts.openaiQuotaReset.autoStatus.${label}`); expect(state).toHaveTextContent('5h'); expect(state).not.toHaveTextContent('credit_id')
  })
  it('hides historical automatic state when the switch is disabled', () => { render(<OpenAIQuotaResetCell account={account({ auto_reset_credit_enabled: false, codex_auto_reset_credit_state: { status: 'success', available_count: 1 } })} />); expect(screen.queryByTestId('auto-reset-credit-state')).not.toBeInTheDocument() })
})
