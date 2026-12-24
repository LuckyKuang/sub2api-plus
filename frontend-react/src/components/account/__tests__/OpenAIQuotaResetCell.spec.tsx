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
    expect(mocks.refresh).not.toHaveBeenCalled(); expect(screen.getByText('2')).toBeInTheDocument(); expect(screen.getByText(/expiresAt:/)).toBeInTheDocument(); expect(screen.getByText('+1')).toBeInTheDocument(); expect(buttons()[1]).toBeEnabled()
    view.rerender(<OpenAIQuotaResetCell account={cached(1, ['2020-01-01T00:00:00Z'])} />); view.rerender(<OpenAIQuotaResetCell account={cached(1, ['2020-01-01T00:00:00Z'])} key="expired" />); expect(buttons()[1]).toBeDisabled(); expect(buttons()[1]).toHaveAttribute('title', 'admin.accounts.openaiQuotaReset.resetTooltipNeedQuery'); expect(screen.queryByText(/expiresAt:/)).not.toBeInTheDocument()
    view.rerender(<OpenAIQuotaResetCell account={cached(3, ['2020-01-01T00:00:00Z', future])} />); expect(screen.getByText('1')).toBeInTheDocument(); expect(screen.queryByText('+1')).not.toBeInTheDocument()
  })
  it('collapses to the earliest expiry, expands all entries including invalid dates, and omits the toggle for one card', async () => {
    mocks.refresh.mockResolvedValue({ rate_limit_reset_credits: { available_count: 3, credits: [{ expires_at: later }, { expires_at: future }, { expires_at: 'not-a-date' }] }, fetched_at: 1, cache_persisted: true })
    const view = render(<OpenAIQuotaResetCell account={account()} />); fireEvent.click(buttons()[0]!); await waitFor(() => expect(screen.getByText('+2')).toBeInTheDocument())
    expect(screen.getByText(/expiresAt:/)).toBeInTheDocument()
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
    if (cache_refreshed) expect(screen.queryByText(/expiresAt:/)).not.toBeInTheDocument()
    else {
      expect(screen.getByText(/expiresAt:/)).toBeInTheDocument()
      expect(buttons()[1]).toBeDisabled()
      expect(buttons()[1]).toHaveAttribute('title', 'admin.accounts.openaiQuotaReset.resetTooltipNeedQuery')
      expect(buttons()[0]).not.toHaveTextContent('1')
    }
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
  it('patches the credential owner when the upstream quota token was revoked', async () => {
    const onAccountError = vi.fn()
    mocks.refresh.mockRejectedValueOnce({ reason: 'OPENAI_QUOTA_UPSTREAM_ERROR', message: 'token revoked', metadata: { account_error_id: '100' } })
    render(<OpenAIQuotaResetCell account={account({}, 100)} onAccountError={onAccountError} />)
    fireEvent.click(buttons()[0]!)
    await waitFor(() => expect(onAccountError).toHaveBeenCalledExactlyOnceWith({ id: 100, message: 'token revoked' }))
    expect(screen.getByText('admin.accounts.needsReauth')).toBeInTheDocument()
  })
  it('leaves the account untouched when the reported owner is a different account', async () => {
    const onAccountError = vi.fn()
    mocks.refresh.mockRejectedValueOnce({ reason: 'OPENAI_QUOTA_UPSTREAM_ERROR', message: 'token revoked', metadata: { account_error_id: '7' } })
    render(<OpenAIQuotaResetCell account={account({}, 100)} onAccountError={onAccountError} />)
    fireEvent.click(buttons()[0]!)
    await waitFor(() => expect(screen.getByText('token revoked')).toBeInTheDocument())
    expect(onAccountError).not.toHaveBeenCalled()
    expect(screen.queryByText('admin.accounts.needsReauth')).not.toBeInTheDocument()
  })
  it('renders nothing for a non-OpenAI OAuth account', () => {
    const view = render(<OpenAIQuotaResetCell account={{ ...account(), platform: 'anthropic' }} />)
    expect(view.container).toBeEmptyDOMElement()
  })
  it.each([
    { label: 'string count', snapshot: { available_count: '2', credits: [] } },
    { label: 'array snapshot', snapshot: [] },
    { label: 'missing snapshot fields', snapshot: {} },
  ])('ignores an invalid persisted snapshot ($label)', ({ snapshot }) => {
    render(<OpenAIQuotaResetCell account={account({ codex_reset_credit_snapshot: snapshot })} />)
    expect(buttons()[0]).toHaveAttribute('title', 'admin.accounts.openaiQuotaReset.countTooltipLoad')
    expect(buttons()[1]).toBeDisabled()
  })
  it('drops malformed cached credits and keeps valid future entries sorted before invalid dates', () => {
    render(<OpenAIQuotaResetCell account={account({ codex_reset_credit_snapshot: {
      available_count: 5,
      credits: [null, 'string', {}, { expires_at: '   ' }, { expires_at: future }, { expires_at: later }, { expires_at: 'not-a-date' }],
    } })} />)
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('+2')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('reset-credit-expiry-toggle'))
    expect(screen.getByTestId('reset-credit-expiry-details')).toHaveTextContent('not-a-date')
  })
  it('ignores an unsupported automatic-reset status or malformed state', () => {
    const view = render(<OpenAIQuotaResetCell account={account({ auto_reset_credit_enabled: true, codex_auto_reset_credit_state: { status: 'unknown', checked_at: '2026-01-01T00:00:00Z' } })} />)
    expect(screen.queryByTestId('auto-reset-credit-state')).not.toBeInTheDocument()
    view.rerender(<OpenAIQuotaResetCell account={account({ auto_reset_credit_enabled: true, codex_auto_reset_credit_state: 'broken' as never })} />)
    expect(screen.queryByTestId('auto-reset-credit-state')).not.toBeInTheDocument()
  })
  it('shows automatic-reset diagnostics with checked time and error code', () => {
    render(<OpenAIQuotaResetCell account={account({ auto_reset_credit_enabled: true, codex_auto_reset_credit_state: { status: 'failed', trigger_window: '7d', checked_at: '2026-01-02T03:04:05Z', error_code: 'upstream_403', available_count: 1 } })} />)
    const state = screen.getByTestId('auto-reset-credit-state')
    expect(state).toHaveTextContent('admin.accounts.openaiQuotaReset.autoStatus.failed')
    expect(state).toHaveTextContent('upstream_403')
    expect(state).toHaveTextContent(/01\/02/)
    expect(state.querySelector('.text-red-600')).toHaveAttribute('title', 'upstream_403')
  })
  it.each([
    { label: 'message', failure: new Error('network-down'), expected: 'network-down' },
    { label: 'reason', failure: { reason: 'reason-down' }, expected: 'reason-down' },
    { label: 'data message', failure: { response: { data: { message: 'data-message' } } }, expected: 'data-message' },
    { label: 'data error', failure: { response: { data: { error: 'data-error' } } }, expected: 'data-error' },
    { label: 'fallback', failure: {}, expected: 'common.error' },
  ])('extracts a query failure from $label and truncates long errors', async ({ failure, expected }) => {
    mocks.refresh.mockRejectedValueOnce(failure)
    render(<OpenAIQuotaResetCell account={account()} />)
    fireEvent.click(buttons()[0]!)
    expect(await screen.findByText(expected)).toBeVisible()
    expect(buttons()[0]).toBeEnabled()
  })
  it('truncates a long query failure while preserving the full title', async () => {
    mocks.refresh.mockRejectedValueOnce(new Error('q'.repeat(100)))
    render(<OpenAIQuotaResetCell account={account()} />)
    fireEvent.click(buttons()[0]!)
    const error = await screen.findByText(`${'q'.repeat(80)}\u2026`)
    expect(error).toHaveAttribute('title', 'q'.repeat(100))
  })
  it('prevents duplicate query writes while a refresh is pending', async () => {
    let resolve!: (value: unknown) => void
    mocks.refresh.mockReturnValue(new Promise(yes => { resolve = yes }))
    render(<OpenAIQuotaResetCell account={account()} />)
    const button = buttons()[0]!
    fireEvent.click(button)
    fireEvent.click(button)
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    resolve({ rate_limit_reset_credits: { available_count: 1, credits: [{ expires_at: future }] }, fetched_at: 1, cache_persisted: true })
    await waitFor(() => expect(button).toBeEnabled())
    expect(screen.getByText('1')).toBeInTheDocument()
  })
  it('reports account-state refresh warning after a reset without a fresh quota', async () => {
    mocks.reset.mockResolvedValue({ code: 'success', windows_reset: 2, cache_refreshed: false, warning_code: 'account_state_refresh_failed' })
    render(<OpenAIQuotaResetCell account={cached(1, [future])} />)
    await confirm()
    expect(await screen.findByText('admin.accounts.openaiQuotaReset.resetAccountRefreshFailed')).toBeVisible()
    expect(buttons()[1]).toBeDisabled()
  })
  it.each([
    { label: 'message', failure: new Error('reset-denied'), expected: 'reset-denied' },
    { label: 'reason', failure: { reason: 'reason-denied' }, expected: 'reason-denied' },
    { label: 'data message', failure: { response: { data: { message: 'data-message' } } }, expected: 'data-message' },
    { label: 'data error', failure: { response: { data: { error: 'data-error' } } }, expected: 'data-error' },
    { label: 'fallback', failure: {}, expected: 'common.error' },
  ])('extracts a reset failure from $label and keeps cached credits available', async ({ failure, expected }) => {
    const updated = vi.fn()
    mocks.reset.mockRejectedValueOnce(failure)
    render(<OpenAIQuotaResetCell account={cached(1, [future])} onAccountUpdated={updated} />)
    await confirm()
    expect(await screen.findByText(expected)).toBeVisible()
    expect(updated).not.toHaveBeenCalled()
    expect(buttons()[1]).toBeEnabled()
    expect(screen.getByText(/expiresAt:/)).toBeVisible()
  })
  it('clears prior refresh results and cached credits when switching accounts', async () => {
    mocks.refresh.mockRejectedValueOnce(new Error('old-account-error'))
    const view = render(<OpenAIQuotaResetCell account={cached(2, [future, later])} />)
    fireEvent.click(screen.getByTestId('reset-credit-expiry-toggle'))
    fireEvent.click(buttons()[0]!)
    expect(await screen.findByText('old-account-error')).toBeVisible()
    view.rerender(<OpenAIQuotaResetCell account={{ ...account({}, null), id: 2 }} />)
    await waitFor(() => expect(screen.queryByText('old-account-error')).not.toBeInTheDocument())
    expect(screen.queryByText(/expiresAt:/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('reset-credit-expiry-details')).not.toBeInTheDocument()
    expect(buttons()[0]).toHaveAttribute('title', 'admin.accounts.openaiQuotaReset.countTooltipLoad')
    view.rerender(<OpenAIQuotaResetCell account={{ ...cached(1, [future]), id: 3 }} />)
    await waitFor(() => expect(screen.getByText('1')).toBeInTheDocument())
    expect(screen.getByText(/expiresAt:/)).toBeVisible()
  })
})
