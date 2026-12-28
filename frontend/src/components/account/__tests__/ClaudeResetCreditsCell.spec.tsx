import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ClaudeResetCreditsCell from '../ClaudeResetCreditsCell'
import type { Account } from '@/types'
const mocks = vi.hoisted(() => ({ get: vi.fn(), redeem: vi.fn() }))
vi.mock('@/api/admin/claudeResetCredits', () => ({ getClaudeResetCredits: mocks.get, redeemClaudeResetCredit: mocks.redeem }))
vi.mock('@/features/admin/hooks', () => ({ useAssistance: () => ({ readOnly: false }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key} ${Object.values(params).join(' ')}` : key }) }))
const account = { id: 1, platform: 'anthropic', type: 'oauth' } as Account
const credit = { label: 'Launch reset', resets_left: 1, expires_at: '2099-10-22T16:00:00Z', clears: ['five_hour', 'seven_day'], percent_used: {}, blocking: [], use_requires_limit: false, redeemable: true }
const snapshot = { eligible: true, available_count: 1, credits: [credit], fetched_at: '2026-09-25T00:00:00Z' }
beforeEach(() => { mocks.get.mockReset().mockResolvedValue(snapshot); mocks.redeem.mockReset().mockResolvedValue({ outcome: 'not_limited', replayed: false }) })
async function query() { fireEvent.click(screen.getByTestId('claude-reset-count')); await waitFor(() => expect(screen.getByTestId('claude-reset-count')).toBeEnabled()) }
async function redeem() { fireEvent.click(screen.getByTestId('claude-reset-redeem')); fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.accounts.claudeResetCredits.reset' })); await waitFor(() => expect(mocks.redeem).toHaveBeenCalled()); await act(async () => {}) }
describe('Claude reset credit parity', () => {
  it('queries only on explicit request and shows count and next expiry', async () => {
    render(<ClaudeResetCreditsCell account={account} />); expect(mocks.get).not.toHaveBeenCalled(); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled()
    await query(); expect(mocks.get).toHaveBeenCalledExactlyOnceWith(1); expect(screen.getByTestId('claude-reset-count')).toHaveTextContent('admin.accounts.claudeResetCredits.count1'); expect(screen.getByTestId('claude-reset-expiry')).toHaveAttribute('title', expect.stringContaining('Launch reset')); expect(mocks.redeem).not.toHaveBeenCalled()
  })
  it('counts held resets, prefers the next redeemable grant, and flags unusable resets', async () => {
    const view = render(<ClaudeResetCreditsCell account={account} />)
    mocks.get.mockResolvedValue({ ...snapshot, credits: [{ ...credit, label: 'Later', redeemable: false }, { ...credit, label: 'Next' }] }); await query()
    expect(screen.getByTestId('claude-reset-expiry')).toHaveAttribute('title', expect.stringContaining('Next')); expect(screen.queryByTestId('claude-reset-not-usable')).not.toBeInTheDocument()
    view.unmount(); mocks.get.mockResolvedValue({ ...snapshot, available_count: 0, credits: [{ ...credit, redeemable: false }] }); render(<ClaudeResetCreditsCell account={account} />); await query()
    expect(screen.getByTestId('claude-reset-not-usable')).toBeInTheDocument(); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled()
  })
  it('requires confirmation, counts windows after use, and cancels without a write', async () => {
    const view = render(<ClaudeResetCreditsCell account={account} />); await query(); fireEvent.click(screen.getByTestId('claude-reset-redeem'))
    const dialog = await screen.findByRole('dialog'); expect(dialog).toHaveTextContent('admin.accounts.claudeResetCredits.windows.fiveHour, admin.accounts.claudeResetCredits.windows.sevenDay 0'); fireEvent.click(screen.getByRole('button', { name: 'common.cancel' })); expect(mocks.redeem).not.toHaveBeenCalled(); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); view.unmount()
  })
  it('redeems once, reports success, refreshes status, and notifies the parent', async () => {
    const redeemed = vi.fn(); mocks.redeem.mockResolvedValue({ outcome: 'reset', cleared: [], replayed: false }); mocks.get.mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ...snapshot, available_count: 0, credits: [] })
    render(<ClaudeResetCreditsCell account={account} onRedeemed={redeemed} />); await query(); await redeem()
    expect(mocks.redeem).toHaveBeenCalledExactlyOnceWith(1, expect.stringMatching(/^claude-reset-1-/)); expect(mocks.get).toHaveBeenCalledTimes(2); expect(screen.getByTestId('claude-reset-feedback')).toHaveTextContent('outcome.reset'); expect(redeemed).toHaveBeenCalledOnce(); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled()
  })
  it('reuses the idempotency key after failure and rotates it after an answer', async () => {
    mocks.redeem.mockRejectedValueOnce({ status: 0, message: 'Network Error' }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem(); expect(screen.getByTestId('claude-reset-feedback')).toHaveTextContent('Network Error')
    await redeem(); expect(mocks.redeem.mock.calls[1][1]).toBe(mocks.redeem.mock.calls[0][1]); await redeem(); expect(mocks.redeem.mock.calls[2][1]).not.toBe(mocks.redeem.mock.calls[0][1])
  })
  it.each([['already_used', 'alreadyUsed'], ['cooldown', 'cooldown'], ['not_limited', 'notLimited'], ['ineligible', 'ineligible'], ['unknown', 'unknown']])('maps %s to %s and refreshes only known claims', async (outcome, label) => {
    mocks.redeem.mockResolvedValue({ outcome, replayed: false }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem()
    expect(screen.getByTestId('claude-reset-feedback')).toHaveTextContent(`outcome.${label}`); expect(mocks.get).toHaveBeenCalledTimes(outcome === 'unknown' ? 1 : 2)
  })
  it.each([['CLAUDE_RESET_UNRESOLVED', 'unknown'], ['CLAUDE_RESET_BUSY', 'busy'], ['IDEMPOTENCY_IN_PROGRESS', 'inProgress'], ['IDEMPOTENCY_RETRY_BACKOFF', 'retryBackoff'], ['CLAUDE_RESET_UPSTREAM_UNAVAILABLE', 'unavailable']])('maps refusal %s to %s', async (reason, label) => {
    mocks.redeem.mockRejectedValue({ status: 409, reason, message: 'secret-detail' }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem(); expect(screen.getByTestId('claude-reset-feedback')).toHaveTextContent(`outcome.${label}`)
  })
  it('fails closed on status errors and retries without leaking details', async () => {
    mocks.get.mockRejectedValueOnce(new Error('private-status-detail')); render(<ClaudeResetCreditsCell account={account} />); await query(); expect(screen.getByRole('alert')).toHaveTextContent('admin.accounts.claudeResetCredits.error'); expect(document.body).not.toHaveTextContent('private-status-detail'); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled(); await query(); expect(mocks.get).toHaveBeenCalledTimes(2)
  })
  it.each(['CLAUDE_RESET_BUSY', 'CLAUDE_RESET_NOT_AVAILABLE', 'CLAUDE_RESET_UNRESOLVED', 'CLAUDE_RESET_UPSTREAM_UNAVAILABLE'])('rotates the key after pre-claim refusal %s', async reason => {
    mocks.redeem.mockRejectedValueOnce({ status: 409, reason, message: 'x' }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem(); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled(); await query(); await redeem(); expect(mocks.redeem.mock.calls[1][1]).not.toBe(mocks.redeem.mock.calls[0][1])
  })
  it('reuses the key after an idempotency conflict', async () => {
    mocks.redeem.mockRejectedValueOnce({ status: 409, reason: 'IDEMPOTENCY_IN_PROGRESS', message: 'x' }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem(); await redeem(); expect(mocks.redeem.mock.calls[1][1]).toBe(mocks.redeem.mock.calls[0][1])
  })
  it('labels cleared windows and falls back to unknown raw window keys', async () => {
    mocks.redeem.mockResolvedValue({ outcome: 'reset', cleared: ['seven_day_overage_included', 'future_window'], replayed: false }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem(); expect(screen.getByTestId('claude-reset-feedback')).toHaveTextContent('sevenDayOverage, future_window')
  })
  it('falls back to failed for an empty refusal without refreshing', async () => {
    mocks.redeem.mockRejectedValueOnce({}); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem(); expect(screen.getByTestId('claude-reset-feedback')).toHaveTextContent('outcome.failed'); expect(mocks.get).toHaveBeenCalledTimes(1)
  })
  it('tells the operator to retry later after an explicit unavailable answer', async () => {
    mocks.redeem.mockResolvedValue({ outcome: 'unknown', reason: 'upstream_unavailable', replayed: false }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem(); expect(screen.getByTestId('claude-reset-feedback')).toHaveTextContent('outcome.unavailable'); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled(); expect(mocks.get).toHaveBeenCalledTimes(1)
  })
  it('requires a fresh status query after an unknown claim and a new confirmation', async () => {
    mocks.redeem.mockResolvedValueOnce({ outcome: 'unknown', reason: 'claim_unconfirmed', replayed: false }); render(<ClaudeResetCreditsCell account={account} />); await query(); await redeem()
    expect(screen.getByTestId('claude-reset-count')).not.toHaveTextContent('1'); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled(); fireEvent.click(screen.getByTestId('claude-reset-redeem')); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(mocks.redeem).toHaveBeenCalledOnce()
    await query(); await redeem(); expect(mocks.redeem.mock.calls[1][1]).not.toBe(mocks.redeem.mock.calls[0][1])
  })
  it('keeps pre-action content and discards responses after account/type changes', async () => {
    let resolve!: (value: unknown) => void; mocks.get.mockReturnValue(new Promise(yes => { resolve = yes })); const view = render(<ClaudeResetCreditsCell account={account} preActions={<button>local-query</button>} />); fireEvent.click(screen.getByTestId('claude-reset-count'))
    view.rerender(<ClaudeResetCreditsCell account={{ ...account, id: 2, type: 'setup-token' }} preActions={<button>local-query</button>} />); resolve(snapshot); await Promise.resolve()
    expect(screen.queryByTestId('claude-reset-count')).not.toBeInTheDocument(); expect(screen.getByText('local-query')).toBeInTheDocument(); expect(screen.queryByTestId('claude-reset-expiry')).not.toBeInTheDocument()
  })
  it('chooses the earliest parsed expiry across offsets and ignores missing or invalid dates', async () => {
    mocks.get.mockResolvedValue({ ...snapshot, available_count: 0, credits: [{ ...credit, expires_at: undefined, redeemable: false }, { ...credit, label: 'Bad', expires_at: 'not-a-date', redeemable: false }, { ...credit, label: 'Chicago', expires_at: '2026-10-31T20:00:00-05:00', redeemable: false }, { ...credit, label: 'Tokyo', expires_at: '2026-11-01T08:00:00+09:00', redeemable: false }] })
    render(<ClaudeResetCreditsCell account={account} />); await query(); expect(screen.getByTestId('claude-reset-expiry')).toHaveAttribute('title', expect.stringContaining('Tokyo')); expect(screen.getByTestId('claude-reset-expiry')).not.toHaveAttribute('title', expect.stringContaining('Chicago'))
  })
  it('discards late redemption feedback and refresh after the account changes', async () => {
    const redeemed = vi.fn(); let resolve!: (value: unknown) => void; mocks.redeem.mockReturnValue(new Promise(yes => { resolve = yes })); const view = render(<ClaudeResetCreditsCell account={account} onRedeemed={redeemed} />); await query(); fireEvent.click(screen.getByTestId('claude-reset-redeem')); fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.accounts.claudeResetCredits.reset' }))
    view.rerender(<ClaudeResetCreditsCell account={{ ...account, id: 2 }} onRedeemed={redeemed} />); resolve({ outcome: 'reset', cleared: ['five_hour'], replayed: false }); await Promise.resolve()
    expect(redeemed).not.toHaveBeenCalled(); expect(screen.queryByTestId('claude-reset-feedback')).not.toBeInTheDocument(); expect(mocks.get).toHaveBeenCalledTimes(1); expect(screen.getByTestId('claude-reset-count')).toBeEnabled(); expect(screen.getByTestId('claude-reset-count')).not.toHaveTextContent('1'); expect(screen.getByTestId('claude-reset-redeem')).toBeDisabled()
  })
  it('hides past or invalid cooldowns and leaves redemption available', async () => {
    mocks.get.mockResolvedValue({ ...snapshot, cooldown_until: '2000-01-01T00:00:00Z' }); render(<ClaudeResetCreditsCell account={account} />); await query(); expect(screen.queryByTestId('claude-reset-cooldown')).not.toBeInTheDocument(); expect(screen.getByTestId('claude-reset-redeem')).toBeEnabled()
    mocks.get.mockResolvedValueOnce({ ...snapshot, cooldown_until: 'not-a-date' }); await query(); expect(screen.queryByTestId('claude-reset-cooldown')).not.toBeInTheDocument(); expect(screen.getByTestId('claude-reset-redeem')).toBeEnabled()
  })
  it('discards in-flight responses when the same account changes type', async () => {
    let resolve!: (value: unknown) => void; mocks.get.mockReturnValue(new Promise(yes => { resolve = yes })); const view = render(<ClaudeResetCreditsCell account={account} />); fireEvent.click(screen.getByTestId('claude-reset-count'))
    view.rerender(<ClaudeResetCreditsCell account={{ ...account, type: 'setup-token' }} />); view.rerender(<ClaudeResetCreditsCell account={account} />); resolve(snapshot); await waitFor(() => expect(screen.getByTestId('claude-reset-count')).toBeEnabled())
    expect(screen.getByTestId('claude-reset-count')).not.toHaveTextContent('1'); expect(screen.queryByTestId('claude-reset-expiry')).not.toBeInTheDocument()
  })
})
