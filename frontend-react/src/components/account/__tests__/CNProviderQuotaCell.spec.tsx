import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CNProviderQuotaCell from '../CNProviderQuotaCell'
import type { Account } from '@/types'
const mocks = vi.hoisted(() => ({ queryQuota: vi.fn() }))
vi.mock('@/api/admin/cnProviders', () => ({ default: { queryQuota: mocks.queryQuota } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values ? `${key} ${Object.values(values).join(' ')}` : key, i18n: { language: 'en-US' } }) }))
const account = { id: 7, platform: 'zhipu', type: 'apikey', credentials: { account_mode: 'coding' }, extra: { zhipu_5h_used_percent: 0, zhipu_weekly_used_percent: 27, zhipu_5h_reset_at: '2026-08-18T12:30:00+08:00', zhipu_weekly_reset_at: '2026-08-22T00:00:00+08:00', zhipu_usage_updated_at: new Date().toISOString() } } as Account
const step: Account = { ...account, id: 42, type: 'oauth', platform: 'stepfun', credentials: { account_mode: 'payg', oauth_provider: 'stepfun' }, oauth_credential_owner: 'first', extra: { stepfun_usage_updated_at: new Date().toISOString(), stepfun_5h_unlimited: true, stepfun_weekly_used_percent: 28 } }
beforeEach(() => { mocks.queryQuota.mockReset() })
const queryByTest = (id: string) => document.querySelector<HTMLElement>(`[data-test="${id}"]`)
const getByTest = (id: string) => {
  const element = queryByTest(id)
  if (!element) throw new Error(`missing [data-test="${id}"]`)
  return element
}
const getAllByTest = (id: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-test="${id}"]`))
const tiers = () => getAllByTest('cn-provider-quota-tier')
const tierWidths = () => tiers().map(tier => (tier.querySelector('.console-data-mark') as HTMLElement).style.width)
async function probe() { fireEvent.click(getByTest('cn-provider-quota-probe')); await waitFor(() => expect(getByTest('cn-provider-quota-probe')).toBeEnabled()) }
describe('CNProviderQuotaCell', () => {
  it.each(['manual', 'auto'])('shows exact Step Plan API-key Credits without probing on mount in %s mode', async mode => {
    const value = { ...step, type: 'apikey', credentials: { base_url: 'https://api.stepfun.com/step_plan/v1', stepfun_usage_query: mode }, extra: { stepfun_usage_updated_at: '2026-12-01T10:00:00Z', stepfun_usage_error: true, stepfun_plan_usage: { family: 'token', quota_state: 'known', name: 'Token Plus', credits: [{ type: 'subscription', total: '9007199254740993', remaining: '983000000', remaining_percent: 67.5 }] } } } as Account
    render(<CNProviderQuotaCell account={value} />)
    expect(mocks.queryQuota).not.toHaveBeenCalled()
    expect(screen.getByText('Token Plus')).toBeInTheDocument()
    expect(screen.getByText(/9,007,199,254,740,993/)).toBeInTheDocument()
    expect(screen.getByText(/983,000,000/)).toBeInTheDocument()
    expect(screen.getByText(/32\.5%/)).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.cnProviders.stepfun.refreshFailed')).toBeInTheDocument()
    expect(!!queryByTest('cn-provider-quota-probe')).toBe(mode === 'manual')
    if (mode === 'manual') { mocks.queryQuota.mockResolvedValue({ success: false, error: 'HTTP 401' }); await probe(); expect(mocks.queryQuota).toHaveBeenCalledOnce(); expect(screen.getByText('HTTP 401')).toBeInTheDocument(); expect(screen.getByText(/983,000,000/)).toBeInTheDocument() }
  })
  it('renders StepFun Coding Plan windows and transitions to a persisted Token Plan', () => {
    const view = render(<CNProviderQuotaCell account={step} />)
    expect(getByTest('cn-provider-quota-unlimited')).toHaveTextContent('admin.accounts.cnProviders.unlimited')
    expect(getByTest('cn-provider-quota-tier')).toHaveTextContent('28%')
    view.rerender(<CNProviderQuotaCell account={{ ...step, extra: { stepfun_usage_updated_at: new Date().toISOString(), stepfun_plan_usage: { family: 'token', quota_state: 'known', unsupported_credits: true, credits: [{ type: 'subscription', remaining_percent: 76, resets_at_ms: 1793000000000 }, { type: 'topup', expires_at_ms: 1793600000000 }] } } }} />)
    expect(tiers()).toHaveLength(0); expect(queryByTest('cn-provider-quota-unlimited')).toBeNull()
    const credits = getAllByTest('stepfun-credit')
    expect(credits[0]).toHaveTextContent('76%'); expect(credits[0]).toHaveTextContent('admin.accounts.cnProviders.stepfun.resetsAt')
    expect(credits[0]!.querySelector('.h-1\\.5 > div')).toHaveStyle({ width: '76%' })
    expect(credits[1]).toHaveTextContent('—'); expect(credits[1]).toHaveTextContent('admin.accounts.cnProviders.stepfun.expiresAt')
    expect(screen.getByText('admin.accounts.cnProviders.stepfun.unsupportedCredits')).toBeInTheDocument()
    expect(mocks.queryQuota).not.toHaveBeenCalled()
  })
  it.each([['token', 'partial', 'creditsUnavailable'], ['token', 'known', 'noCredits'], ['none', 'known', 'noPlan']])('shows the StepFun %s %s availability after a manual query', async (family, quota_state, label) => {
    mocks.queryQuota.mockResolvedValue({ success: true, stepfun_plan: { family, quota_state } }); render(<CNProviderQuotaCell account={step} />); await probe()
    expect(screen.getByText(`admin.accounts.cnProviders.stepfun.${label}`)).toBeInTheDocument()
    expect(document.querySelectorAll('.h-1\\.5')).toHaveLength(0)
  })
  it('drops a pending StepFun Credit result when the OAuth owner changes on the same row', async () => {
    let resolve!: (value: unknown) => void; mocks.queryQuota.mockReturnValue(new Promise(yes => { resolve = yes }))
    const view = render(<CNProviderQuotaCell account={step} />); fireEvent.click(getByTest('cn-provider-quota-probe'))
    view.rerender(<CNProviderQuotaCell account={{ ...step, oauth_credential_owner: 'second', extra: {} }} />)
    resolve({ success: true, stepfun_plan: { family: 'token', quota_state: 'known', credits: [{ type: 'topup', remaining_percent: 60 }] } })
    await waitFor(() => expect(screen.getByText('admin.accounts.cnProviders.stepfun.noSnapshot')).toBeInTheDocument())
    expect(queryByTest('stepfun-credit')).toBeNull()
  })
  it('renders persisted tier rows without probing and probes only on the explicit action', async () => {
    mocks.queryQuota.mockResolvedValue({ success: true, tiers: [{ window: '5h', used_percent: 0, reset_at: '2026-08-18T12:30:00+08:00' }, { window: 'weekly', used_percent: 27, reset_at: '2026-08-22T00:00:00+08:00' }] })
    const { container } = render(<CNProviderQuotaCell account={account} />)
    expect(getByTest('cn-provider-quota')).toHaveClass('min-w-[220px]')
    expect(mocks.queryQuota).not.toHaveBeenCalled(); expect(tiers()).toHaveLength(2); expect(tiers()[0]).toHaveTextContent('0%'); expect(tiers()[1]).toHaveTextContent('27%')
    expect(getByTest('cn-provider-quota-probe')).toHaveTextContent('admin.accounts.cnProviders.probe')
    await probe(); expect(mocks.queryQuota).toHaveBeenCalledExactlyOnceWith(7)
    expect(container.querySelectorAll('.h-1\\.5')).toHaveLength(2)
  })
  it('renders replacement windows, clears them, and reacts to a new extra object without probing', () => {
    const view = render(<CNProviderQuotaCell account={account} />)
    view.rerender(<CNProviderQuotaCell account={{ ...account, extra: { ...account.extra, zhipu_5h_used_percent: 52, zhipu_weekly_used_percent: null, zhipu_monthly_used_percent: 81, zhipu_monthly_reset_at: '2026-12-01T00:00:00Z' } }} />)
    expect(tiers()).toHaveLength(2)
    expect(tiers()[0]).toHaveTextContent('admin.accounts.cnProviders.window5h')
    expect(tiers()[1]).toHaveTextContent('admin.accounts.cnProviders.windowMonthly')
    expect(tierWidths()).toEqual(['52%', '81%'])
    view.rerender(<CNProviderQuotaCell account={{ ...account, extra: { ...account.extra, zhipu_5h_used_percent: 63 } }} />)
    expect(tiers()[0]).toHaveTextContent('63%')
    view.rerender(<CNProviderQuotaCell account={{ ...account, extra: { ...account.extra, zhipu_5h_used_percent: null, zhipu_weekly_used_percent: null } }} />)
    expect(tiers()).toHaveLength(0); expect(mocks.queryQuota).not.toHaveBeenCalled()
  })
  it('keeps a manual result through unrelated refreshes, then adopts a changed or newer snapshot', async () => {
    mocks.queryQuota.mockResolvedValue({ success: true, tiers: [{ window: '5h', used_percent: 44 }] })
    const view = render(<CNProviderQuotaCell account={account} />); await probe()
    view.rerender(<CNProviderQuotaCell account={{ ...account, extra: { ...account.extra, unrelated_field: true } }} />)
    expect(tiers()[0]).toHaveTextContent('44%')
    view.rerender(<CNProviderQuotaCell account={{ ...account, extra: { ...account.extra, zhipu_5h_used_percent: 66 } }} />)
    expect(tiers()).toHaveLength(2)
    expect(tiers()[0]).toHaveTextContent('admin.accounts.cnProviders.window5h')
    expect(tiers()[1]).toHaveTextContent('admin.accounts.cnProviders.windowWeekly')
    expect(tierWidths()).toEqual(['66%', '27%'])
    expect(mocks.queryQuota).toHaveBeenCalledTimes(1)
    await probe()
    view.rerender(<CNProviderQuotaCell account={{ ...account, extra: { ...account.extra, zhipu_usage_updated_at: new Date(Date.now() + 1000).toISOString() } }} />)
    expect(tiers()).toHaveLength(2)
    expect(tierWidths()).toEqual(['0%', '27%'])
  })
  it('keeps the new account snapshot when the previous account probe finishes late', async () => {
    let resolve!: (value: unknown) => void; mocks.queryQuota.mockReturnValue(new Promise(yes => { resolve = yes }))
    const view = render(<CNProviderQuotaCell account={account} />); fireEvent.click(getByTest('cn-provider-quota-probe'))
    view.rerender(<CNProviderQuotaCell account={{ ...account, id: 8, extra: { ...account.extra, zhipu_5h_used_percent: 91 } }} />)
    expect(tiers()[0]).toHaveTextContent('91%')
    resolve({ success: true, tiers: [{ window: '5h', used_percent: 44 }] })
    await waitFor(() => expect(getByTest('cn-provider-quota-probe')).toBeEnabled())
    expect(tiers()[0]).toHaveTextContent('91%')
  })
  it('renders nothing for an account without a quota cell', () => {
    const view = render(<CNProviderQuotaCell account={{ ...account, platform: 'anthropic', type: 'oauth', extra: {} }} />)
    expect(view.container).toBeEmptyDOMElement()
    expect(mocks.queryQuota).not.toHaveBeenCalled()
  })
  it('labels monthly-code and Kimi monthly-total persisted windows', () => {
    const view = render(<CNProviderQuotaCell account={{ ...account, extra: { zhipu_monthly_code_used_percent: 12, zhipu_usage_updated_at: new Date().toISOString() } }} />)
    expect(tiers()).toHaveLength(1)
    expect(tiers()[0]).toHaveTextContent('admin.accounts.cnProviders.windowMonthlyCode')
    expect(tiers()[0]).toHaveTextContent('12%')
    view.unmount()
    render(<CNProviderQuotaCell account={{ ...account, platform: 'kimi', extra: { kimi_monthly_used_percent: 33, kimi_usage_updated_at: new Date().toISOString() } }} />)
    expect(tiers()).toHaveLength(1)
    expect(tiers()[0]).toHaveTextContent('admin.accounts.cnProviders.windowMonthlyTotal')
    expect(tiers()[0]).toHaveTextContent('33%')
  })
  it.each([
    { label: 'message', failure: new Error('network denied'), expected: 'network denied' },
    { label: 'reason', failure: { reason: 'reason-denied' }, expected: 'reason-denied' },
    { label: 'data message', failure: { response: { data: { message: 'data-message' } } }, expected: 'data-message' },
    { label: 'data error', failure: { response: { data: { error: 'data-error' } } }, expected: 'data-error' },
    { label: 'fallback', failure: {}, expected: 'common.error' },
  ])('extracts a rejected manual probe error from $label', async ({ failure, expected }) => {
    mocks.queryQuota.mockRejectedValueOnce(failure)
    render(<CNProviderQuotaCell account={account} />)
    await probe()
    expect(screen.getByText(expected)).toBeVisible()
    expect(tiers()).toHaveLength(2)
  })
  it('truncates long probe errors and replaces an empty failure with the generic error', async () => {
    mocks.queryQuota.mockRejectedValueOnce(new Error('e'.repeat(100)))
    render(<CNProviderQuotaCell account={account} />)
    await probe()
    const error = screen.getByText(`${'e'.repeat(80)}...`)
    expect(error).toHaveAttribute('title', 'e'.repeat(100))
    mocks.queryQuota.mockResolvedValueOnce({ success: false })
    await probe()
    expect(screen.getByText('common.error')).toBeVisible()
  })
  it('ignores duplicate probe clicks while a request is pending', async () => {
    let resolve!: (value: unknown) => void
    mocks.queryQuota.mockReturnValue(new Promise(yes => { resolve = yes }))
    render(<CNProviderQuotaCell account={account} />)
    const button = getByTest('cn-provider-quota-probe')
    fireEvent.click(button)
    fireEvent.click(button)
    expect(mocks.queryQuota).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    resolve({ success: true, tiers: [{ window: '5h', used_percent: 18 }] })
    await waitFor(() => expect(button).toBeEnabled())
    expect(tiers()[0]).toHaveTextContent('18%')
  })
  it('auto-probes missing, invalid and stale snapshots once per account within the debounce window', async () => {
    mocks.queryQuota.mockResolvedValue({ success: true, tiers: [{ window: '5h', used_percent: 10 }] })
    const stale = { ...account, id: 93101, extra: {} }
    const first = render(<CNProviderQuotaCell account={stale} />)
    await waitFor(() => expect(mocks.queryQuota).toHaveBeenCalledExactlyOnceWith(93101))
    expect(await screen.findByText('10%')).toBeVisible()
    first.unmount()
    const second = render(<CNProviderQuotaCell account={stale} />)
    await act(async () => {})
    expect(mocks.queryQuota).toHaveBeenCalledTimes(1)
    second.unmount()
    const invalid = { ...account, id: 93102, extra: { zhipu_usage_updated_at: 'not-a-date' } }
    const third = render(<CNProviderQuotaCell account={invalid} />)
    await waitFor(() => expect(mocks.queryQuota).toHaveBeenCalledWith(93102))
    third.unmount()
    const expired = { ...account, id: 93103, extra: { zhipu_usage_updated_at: '2020-01-01T00:00:00Z' } }
    render(<CNProviderQuotaCell account={expired} />)
    await waitFor(() => expect(mocks.queryQuota).toHaveBeenCalledWith(93103))
  })
  it('renders Step Plan metadata without inventing credits for a coding-family plan', async () => {
    mocks.queryQuota.mockResolvedValue({ success: true, stepfun_plan: { family: 'coding', quota_state: 'known', name: 'Coding Plan', expires_at_ms: 1793000000000 } })
    render(<CNProviderQuotaCell account={step} />)
    await probe()
    expect(screen.getByText('Coding Plan')).toBeVisible()
    expect(screen.getByText(/admin.accounts.cnProviders.stepfun.expiresAt/)).toBeVisible()
    expect(queryByTest('stepfun-credit')).toBeNull()
  })
  it('labels monthly windows per platform and renders StepFun plan expiry and credit amounts without a percentage', () => {
    const kimi = render(<CNProviderQuotaCell account={{ ...account, id: 5105, platform: 'kimi', extra: { kimi_usage_updated_at: new Date().toISOString(), kimi_monthly_used_percent: 20, kimi_monthly_code_used_percent: 30 } }} />)
    expect(tiers()).toHaveLength(2)
    expect(tiers()[0]).toHaveTextContent('admin.accounts.cnProviders.windowMonthlyTotal')
    expect(tiers()[1]).toHaveTextContent('admin.accounts.cnProviders.windowMonthlyCode')
    kimi.unmount()
    render(<CNProviderQuotaCell account={{ ...step, id: 5106, type: 'apikey', credentials: { base_url: 'https://api.stepfun.com/step_plan/v1', stepfun_usage_query: 'auto' }, extra: { stepfun_usage_updated_at: new Date().toISOString(), stepfun_plan_usage: { family: 'token', quota_state: 'known', name: 'Token Plus', expires_at_ms: 1793600000000, credits: [{ type: 'topup', remaining: '1000', total: '2000' }] } } }} />)
    expect(screen.getByText(/admin.accounts.cnProviders.stepfun.expiresAt/)).toBeVisible()
    expect(screen.getByText(/admin.accounts.cnProviders.stepfun.creditAmounts/)).toHaveTextContent('1,000')
    expect(screen.getByText(/admin.accounts.cnProviders.stepfun.creditAmounts/)).toHaveTextContent('2,000')
    expect(screen.queryByText(/admin.accounts.cnProviders.stepfun.usedPercent/)).toBeNull()
  })
})
