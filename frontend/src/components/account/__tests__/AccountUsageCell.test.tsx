import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import accountsAPI from '@/api/admin/accounts'
import type { Account, AccountUsageInfo } from '@/types'
import AccountUsageCell from '../AccountUsageCell'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

vi.mock('@/api/admin/accounts', () => ({ default: { getUsage: vi.fn() } }))
vi.mock('../ClaudeResetCreditsCell', () => ({
  ClaudeResetCreditsCell: ({ onRedeemed }: { onRedeemed: () => void }) => <button onClick={onRedeemed}>Redeemed</button>,
}))

const keyAccount = { id: 42, platform: 'anthropic', type: 'apikey' } as Account

// legacy AccountUsageCell for accounts without quota bars: compact units, distinct
// billing amounts and labels. Pending and unavailable data must not imply zero.
// A missing optional user amount is not a free request. Rendering consumes the
// parent's batch snapshot; no per-row request or mutation.
describe('AccountUsageCell', () => {
  it('Key 账号会展示 today stats 徽章并带 A/U 提示', () => {
    const stats = Object.freeze({requests:1_000_000, tokens:1_000_000_000, cost:12.345, standard_cost:12.345, user_cost:6.789})
    render(<AccountUsageCell account={keyAccount} todayStats={stats} />)
    expect(screen.getByText('1.0M req')).toBeVisible()
    expect(screen.getByText('1.0B')).toBeVisible()
    expect(screen.getByTitle('usage.accountBilled')).toHaveTextContent('A $12.35')
    expect(screen.getByTitle('usage.userBilled')).toHaveTextContent('U $6.79')
  })
  it('Key 账号在 today stats loading 时显示骨架屏', () => {
    const {container} = render(<AccountUsageCell account={keyAccount} todayStats={null} todayStatsLoading />)
    expect(container.querySelector('.animate-pulse')).toBeVisible()
    expect(container).not.toHaveTextContent('$')
  })
  it('Key 账号在无 today stats 且无配额时显示兜底短横线', () => {
    const {container} = render(<AccountUsageCell account={keyAccount} todayStats={null} />)
    expect(container.textContent?.trim()).toBe('-')
  })
  it('distinguishes absent user billing from a zero cost and replaces stale values', () => {
    const stats = { requests:0, tokens:0, cost:0 }
    const {rerender} = render(<AccountUsageCell account={keyAccount} todayStats={{...stats, user_cost:0}} />)
    expect(screen.getByText('U $0.00')).toBeVisible()
    rerender(<AccountUsageCell account={keyAccount} todayStats={stats} />)
    expect(screen.queryByTitle('usage.userBilled')).toBeNull()
    expect(screen.getByText('A $0.00')).toBeVisible()
  })
})

// A new snapshot replaces the current one, including genuine zero. On
// failure keep known observations separate from unavailable percentages.
// Out-of-order I/O, account switches, offscreen rows and unchanged props
// must not produce extra reads, stale events or premature idle states.
describe('AccountUsageCell', () => {
  const getUsage = vi.mocked(accountsAPI.getUsage)
  const account = { ...keyAccount, type: 'oauth', extra: {} } as Account
  const next = { ...account, last_used_at: '2026-11-16T10:01:00Z' }
  const sample = (value: number) => ({
    five_hour: { utilization: value }, gemini_shared_daily: { utilization: value },
  } as AccountUsageInfo)
  function deferred() {
    let resolve!: (data: AccountUsageInfo) => void
    let reject!: (error: Error) => void
    const promise = new Promise<AccountUsageInfo>((yes, no) => { resolve = yes; reject = no })
    return { promise, resolve, reject }
  }
  function viewport(desktop: boolean) {
    vi.stubGlobal('matchMedia', () => ({ matches: desktop, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  }
  beforeEach(() => { getUsage.mockReset(); viewport(true) })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each(['anthropic', 'gemini'] as const)('retains the newest %s snapshot when passive responses finish out of order', async platform => {
    const older = deferred()
    const newer = deferred()
    const loaded = vi.fn()
    getUsage.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const view = render(<AccountUsageCell account={{ ...account, platform }} onUsageLoaded={loaded} />)
    view.rerender(<AccountUsageCell account={{ ...next, platform }} onUsageLoaded={loaded} />)
    expect(getUsage).toHaveBeenCalledTimes(2)
    await act(async () => newer.resolve(sample(54)))
    await act(async () => older.resolve(sample(21)))
    expect(screen.getByText('54%')).toBeVisible()
    expect(screen.queryByText('21%')).toBeNull()
    expect(loaded).toHaveBeenCalledExactlyOnceWith(sample(54))
  })

  it.each(['success', 'failure'])('keeps newer passive I/O busy after an older %s', async outcome => {
    const older = deferred()
    const newer = deferred()
    const loaded = vi.fn()
    getUsage.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const view = render(<AccountUsageCell account={account} onUsageLoaded={loaded} />)
    view.rerender(<AccountUsageCell account={next} onUsageLoaded={loaded} />)
    await act(async () => {
      if (outcome === 'success') older.resolve(sample(21))
      else older.reject(new Error('Unavailable'))
    })
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'true')
    expect(loaded).not.toHaveBeenCalled()
    expect(screen.queryByText('common.error')).toBeNull()
    await act(async () => newer.resolve(sample(54)))
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'false')
    expect(screen.queryByText('common.error')).toBeNull()
    expect(loaded).toHaveBeenCalledExactlyOnceWith(sample(54))
  })

  it('discards passive data from a previous account', async () => {
    const older = deferred()
    const newer = deferred()
    const loaded = vi.fn()
    getUsage.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const view = render(<AccountUsageCell account={account} onUsageLoaded={loaded} />)
    view.rerender(<AccountUsageCell account={{ ...account, id: 43 }} onUsageLoaded={loaded} />)
    expect(getUsage).toHaveBeenCalledTimes(2)
    expect(getUsage).toHaveBeenLastCalledWith(43, 'passive', false)
    await act(async () => newer.resolve(sample(54)))
    await act(async () => older.resolve(sample(21)))
    expect(loaded).toHaveBeenCalledExactlyOnceWith(sample(54))
    expect(screen.getByText('54%')).toBeVisible()
    expect(screen.queryByText('21%')).toBeNull()
  })

  it('keeps an active redemption refresh newer than an already pending passive read', async () => {
    const passive = deferred()
    const active = deferred()
    const loaded = vi.fn()
    getUsage.mockReturnValueOnce(passive.promise).mockReturnValueOnce(active.promise)
    const view = render(<AccountUsageCell account={account} onUsageLoaded={loaded} />)
    fireEvent.click(screen.getByText('Redeemed'))
    expect(getUsage).toHaveBeenLastCalledWith(42, 'active', true)
    await act(async () => active.resolve(sample(54)))
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'false')
    await act(async () => passive.resolve(sample(21)))
    expect(loaded).toHaveBeenCalledExactlyOnceWith(sample(54))
    expect(screen.getByText('54%')).toBeVisible()
  })

  it('settles a managed snapshot refresh after superseding a pending active probe', async () => {
    const active = deferred()
    getUsage.mockReturnValueOnce(active.promise)
    const props = { requestBatchedUsage: vi.fn(), onUsageLoaded: vi.fn(), batchedUsage: sample(21) }
    const view = render(<AccountUsageCell account={account} {...props} />)
    fireEvent.click(screen.getByText('Redeemed'))
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'true')
    view.rerender(<AccountUsageCell account={next} {...props} batchedUsageLoading />)
    view.rerender(<AccountUsageCell account={next} {...props} batchedUsage={sample(54)} />)
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'false')
    await act(async () => active.resolve(sample(99)))
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'false')
    expect(props.onUsageLoaded.mock.calls).toEqual([[sample(21)], [sample(54)]])
    expect(screen.getByText('54%')).toBeVisible()
  })

  it('retains the displayed quota while a newer passive snapshot read is pending', async () => {
    const newer = deferred()
    getUsage.mockResolvedValueOnce(sample(21)).mockReturnValueOnce(newer.promise)
    const view = render(<AccountUsageCell account={account} />)
    expect(await screen.findByText('21%')).toBeVisible()
    view.rerender(<AccountUsageCell account={next} />)
    expect(screen.getByText('21%')).toBeVisible()
    expect(view.container.querySelector('.animate-pulse')).toBeNull()
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'true')
    await act(async () => newer.resolve(sample(54)))
    expect(screen.getByText('54%')).toBeVisible()
  })

  it('keeps the current active probe through an unrelated account update', async () => {
    const active = deferred()
    getUsage.mockResolvedValueOnce(sample(21)).mockReturnValueOnce(active.promise)
    const view = render(<AccountUsageCell account={account} />)
    expect(await screen.findByText('21%')).toBeVisible()
    fireEvent.click(screen.getByText('Redeemed'))
    view.rerender(<AccountUsageCell account={{ ...account, current_concurrency: 3, updated_at: next.last_used_at }} />)
    expect(screen.getByText('21%')).toBeVisible()
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'true')
    await act(async () => active.resolve(sample(54)))
    expect(screen.getByText('54%')).toBeVisible()
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'false')
    expect(getUsage).toHaveBeenCalledTimes(2)
  })

  it.each(['anthropic', 'gemini', 'openai'] as const)('asks the desktop batch manager to refresh %s without force', platform => {
    const queue = vi.fn()
    const view = render(<AccountUsageCell account={{ ...account, platform }} requestBatchedUsage={queue} />)
    queue.mockClear()
    view.rerender(<AccountUsageCell account={{ ...next, platform }} requestBatchedUsage={queue} />)
    expect(queue).toHaveBeenCalledExactlyOnceWith({ ...next, platform }, undefined)
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('keeps force=true for explicit OpenAI OAuth manual refresh in batch mode', () => {
    const queue = vi.fn()
    const view = render(<AccountUsageCell account={{ ...account, platform: 'openai' }} requestBatchedUsage={queue} manualRefreshToken={0} />)
    queue.mockClear()
    view.rerender(<AccountUsageCell account={{ ...account, platform: 'openai' }} requestBatchedUsage={queue} manualRefreshToken={1} />)
    expect(queue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: account.id }), { force: true })
  })

  it('refetches Gemini usage when the account quota tier changes', async () => {
    const gemini = { ...account, id: 98210, platform: 'gemini', type: 'oauth', credentials: { oauth_type: 'google_one', tier_id: 'google_ai_pro' } } as Account
    getUsage.mockResolvedValue({ gemini_shared_daily: { utilization: 31 } })
    const view = render(<AccountUsageCell account={gemini} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledTimes(1))
    expect(getUsage).toHaveBeenLastCalledWith(gemini.id)
    view.rerender(<AccountUsageCell account={{ ...gemini, credentials: { ...gemini.credentials, tier_id: 'google_ai_ultra' } }} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledTimes(2))
    expect(getUsage).toHaveBeenLastCalledWith(gemini.id)
  })

  it.each([false, true])('sends one usage request when a relay Gemini base_url becomes the official one (batch %s)', async batch => {
    const queue = vi.fn()
    const relayAccount = (baseUrl: string) => ({
      ...account,
      id: 98220,
      platform: 'gemini',
      type: 'apikey',
      credentials: { base_url: baseUrl, tier_id: 'aistudio_free' },
    } as Account)
    const props = batch ? { requestBatchedUsage: queue } : {}
    const view = render(<AccountUsageCell account={relayAccount('https://relay.example')} {...props} />)
    const calls = () => (batch ? queue.mock.calls.length : getUsage.mock.calls.length)
    await act(async () => {})
    const before = calls()
    view.rerender(<AccountUsageCell account={relayAccount('https://generativelanguage.googleapis.com')} {...props} />)
    await act(async () => {})
    expect(calls() - before).toBe(1)
    if (!batch) expect(getUsage).toHaveBeenLastCalledWith(98220)
  })

  it.each([false, true])('sends no usage request when one relay Gemini base_url becomes another (batch %s)', async batch => {
    const queue = vi.fn()
    const relayAccount = (baseUrl: string) => ({
      ...account,
      id: 98230,
      platform: 'gemini',
      type: 'apikey',
      credentials: { base_url: baseUrl, tier_id: 'aistudio_free' },
    } as Account)
    const props = batch ? { requestBatchedUsage: queue } : {}
    const view = render(<AccountUsageCell account={relayAccount('https://relay.example')} {...props} />)
    const calls = () => (batch ? queue.mock.calls.length : getUsage.mock.calls.length)
    await act(async () => {})
    const before = calls()
    view.rerender(<AccountUsageCell account={relayAccount('https://relay2.example')} {...props} />)
    await act(async () => {})
    expect(calls()).toBe(before)
  })

  it.each(['anthropic', 'gemini'] as const)('defers mobile %s snapshot refresh until visible', async platform => {
    viewport(false)
    let notify!: IntersectionObserverCallback
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { notify = callback }
      observe() {}
      disconnect() {}
    })
    getUsage.mockResolvedValueOnce(sample(44)).mockResolvedValueOnce(sample(54))
    const view = render(<AccountUsageCell account={{ ...account, platform }} />)
    view.rerender(<AccountUsageCell account={{ ...next, platform }} />)
    expect(getUsage).not.toHaveBeenCalled()
    await act(async () => notify([{ isIntersecting: true }] as IntersectionObserverEntry[], {} as IntersectionObserver))
    expect(getUsage).toHaveBeenCalledExactlyOnceWith(...(platform === 'anthropic' ? [42, 'passive', false] : [42]))
    expect(screen.getByText('44%')).toBeVisible()
    view.rerender(<AccountUsageCell account={{ ...next, platform, last_used_at: '2026-11-16T10:02:00Z' }} />)
    expect(await screen.findByText('54%')).toBeVisible()
    expect(getUsage).toHaveBeenCalledTimes(2)
  })

  it('keeps cached Claude quota visible while a replacement batch is loading', () => {
    const props = { account, requestBatchedUsage: vi.fn(), batchedUsage: sample(21) }
    const view = render(<AccountUsageCell {...props} />)
    const quota = screen.getByText('21%')
    view.rerender(<AccountUsageCell {...props} batchedUsageLoading />)
    expect(screen.getByText('21%')).toBe(quota)
    expect(view.container.querySelector('.animate-pulse')).toBeNull()
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'true')
    view.rerender(<AccountUsageCell {...props} batchedUsage={sample(44)} />)
    expect(screen.getByText('44%')).toBe(quota)
    expect(getUsage).not.toHaveBeenCalled()
  })

  describe('Gemini quota policy details', () => {
    const geminiAccount = (overrides: Partial<Account>): Account => ({ ...keyAccount, platform: 'gemini', extra: {}, ...overrides } as Account)
    async function openTooltip(container: HTMLElement) {
      const trigger = container.querySelector<HTMLElement>('.help-tooltip-trigger')
      expect(trigger).not.toBeNull()
      await act(async () => { fireEvent.focus(trigger!) })
      const tooltip = screen.getByRole('tooltip')
      expect(tooltip).toBeVisible()
      return tooltip
    }

    it.each([
      [{ oauth_type: 'google_one', tier_id: 'google_ai_ultra' }, 'google one ultra', 'googleOne.channel', 'googleOne.limitsUltra', 'developers.google.com/gemini-code-assist/resources/quotas'],
      [{ oauth_type: 'google_one', tier_id: 'AI_PREMIUM' }, 'google one pro', 'googleOne.channel', 'googleOne.limitsPro', 'developers.google.com/gemini-code-assist/resources/quotas'],
      [{ oauth_type: 'code_assist', tier_id: 'gcp_enterprise' }, 'gcp enterprise', 'gcp.channel', 'gcp.limitsEnterprise', 'developers.google.com/gemini-code-assist/resources/quotas'],
      [{ oauth_type: 'code_assist', tier_id: '' }, 'gcp standard', 'gcp.channel', 'gcp.limitsStandard', 'developers.google.com/gemini-code-assist/resources/quotas'],
      [{ oauth_type: 'ai_studio', tier_id: 'aistudio_paid' }, 'client paid', 'aiStudio.channel', 'aiStudio.limitsPaid', 'ai.google.dev/pricing'],
    ] as const)('renders Gemini OAuth %j badge and readable policy details', async (credentials, label, channelKey, limitKey, docsUrl) => {
      getUsage.mockResolvedValue({ gemini_shared_daily: { utilization: 35, resets_at: '2026-12-19T00:00:00Z' } })
      const { container } = render(<AccountUsageCell account={geminiAccount({ id: 6200 + label.length, type: 'oauth', credentials: credentials as Account['credentials'] })} />)
      expect(await screen.findByText(label)).toBeVisible()
      const tooltip = await openTooltip(container)
      expect(tooltip).toHaveTextContent(`admin.accounts.gemini.quotaPolicy.rows.${channelKey}`)
      expect(tooltip).toHaveTextContent(`admin.accounts.gemini.quotaPolicy.rows.${limitKey}`)
      expect(tooltip.querySelector('a')?.getAttribute('href')).toContain(docsUrl)
    })

    it('Gemini 官方 API Key 保留 AI Studio 等级与模拟配额', async () => {
      getUsage.mockResolvedValue({ gemini_pro_daily: { utilization: 20, resets_at: '2026-10-11T07:00:00Z', remaining_seconds: 3600 } })
      const { container } = render(<AccountUsageCell account={geminiAccount({
        id: 4003,
        type: 'apikey',
        credentials: { base_url: 'https://generativelanguage.googleapis.com', api_key: 'AIza-official', tier_id: 'aistudio_paid' },
      })} />)
      expect(await screen.findByText('ai studio paid')).toBeVisible()
      const tooltip = await openTooltip(container)
      expect(tooltip).toHaveTextContent('admin.accounts.gemini.quotaPolicy.title')
      expect(tooltip).toHaveTextContent('admin.accounts.gemini.quotaPolicy.note')
      expect(tooltip).toHaveTextContent('admin.accounts.gemini.quotaPolicy.rows.aiStudio.channel')
      expect(tooltip).toHaveTextContent('admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsPaid')
      expect(tooltip.querySelector('a')?.getAttribute('href')).toContain('ai.google.dev/pricing')
      expect(document.body).toHaveTextContent('admin.accounts.gemini.quotaPolicy.simulatedNote')
      expect(getUsage).toHaveBeenCalledWith(4003)
    })
  })

  describe('OpenAI quota freshness', () => {
    const openAI = { ...account, platform: 'openai' } as Account
    const observedAt = '2026-11-11T03:33:55Z'
    const snapshot = {
      updated_at: observedAt, source: 'passive',
      seven_day: { utilization: 100, resets_at: null, remaining_seconds: 0 },
      five_hour: null, seven_day_sonnet: null,
    } as AccountUsageInfo

    it('marks a degraded HTTP 200 response as failed without hiding the last observation', async () => {
      getUsage.mockResolvedValueOnce({ ...snapshot, error_code: 'quota_refresh_failed', error: 'Could not refresh quota' })
      const view = render(<AccountUsageCell account={openAI} />)
      expect(await screen.findByRole('alert')).toHaveTextContent('quotaRefreshFailedCached')
      expect(screen.getByText('100%')).toBeVisible()
      expect(view.container.querySelector('time')).toHaveAttribute('datetime', observedAt)
    })

    it('shows a failed manual refresh and clears the warning only after a successful retry', async () => {
      const refreshedAt = '2026-11-12T15:08:56Z'
      getUsage.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('401')).mockResolvedValueOnce({
        ...snapshot, source: 'active', updated_at: refreshedAt,
        seven_day: { utilization: 0, resets_at: null, remaining_seconds: 0 },
      })
      const view = render(<AccountUsageCell account={openAI} />)
      const refresh = await screen.findByText('admin.accounts.usageWindow.activeQuery')
      fireEvent.click(refresh)
      expect(await screen.findByRole('alert')).toHaveTextContent('quotaRefreshFailedCached')
      expect(getUsage).toHaveBeenLastCalledWith(42, 'active', true)
      expect(screen.getByText('100%')).toBeVisible()
      expect(view.container.querySelector('time')).toHaveAttribute('datetime', observedAt)
      fireEvent.click(refresh)
      expect(await screen.findByText('0%')).toBeVisible()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(view.container.querySelector('time')).toHaveAttribute('datetime', refreshedAt)
    })

    it('shows batch refresh failure alongside the retained snapshot', () => {
      const view = render(<AccountUsageCell account={openAI} batchedUsage={snapshot} batchedUsageError="Failed" requestBatchedUsage={vi.fn()} />)
      expect(screen.getByRole('alert')).toHaveTextContent('quotaRefreshFailedCached')
      expect(view.container.querySelector('time')).toHaveAttribute('datetime', observedAt)
      expect(getUsage).not.toHaveBeenCalled()
    })

    it('shows local usage with an unknown percentage when no quota has been fetched', async () => {
      getUsage.mockResolvedValueOnce({
        ...snapshot, updated_at: null, error_code: 'quota_refresh_failed', error: 'Could not refresh quota',
        seven_day: { utilization: 0, utilization_unknown: true, resets_at: null, remaining_seconds: 0,
          window_stats: { requests: 2, tokens: 100, cost: 0, standard_cost: 0, user_cost: 0 } },
      })
      const view = render(<AccountUsageCell account={openAI} />)
      expect(await screen.findByRole('alert')).toHaveTextContent('quotaRefreshFailedUnknown')
      expect(view.container.querySelector('time')).toBeNull()
      expect(screen.getByText('2 req')).toBeVisible()
      expect(screen.getByText('—')).toBeVisible()
      expect(screen.queryByText('0%')).toBeNull()
      expect(screen.queryByText('usage.resetNow')).toBeNull()
    })
  })

  // legacy AccountUsageCell refresh boundaries: snapshot updates reuse the
  // passive/source contract and an unrelated prop change must not refetch.
  it.each([
    ['anthropic', 'oauth'],
    ['anthropic', 'setup-token'],
    ['gemini', 'oauth'],
    ['gemini', 'apikey'],
  ] as const)('refreshes %s %s snapshots without forcing upstream reads and reuses the new cache', async (platform, type) => {
    const id = 98200 + (platform === 'gemini' ? 10 : 0) + (type === 'oauth' ? 1 : 2)
    const initial = { five_hour: { utilization: 21 }, seven_day: { utilization: 31 }, gemini_shared_daily: { utilization: 31 } } as AccountUsageInfo
    const refreshed = { five_hour: { utilization: 44 }, seven_day: { utilization: 54 }, gemini_shared_daily: { utilization: 54 } } as AccountUsageInfo
    getUsage.mockResolvedValueOnce(initial).mockResolvedValueOnce(refreshed)
    const value = { ...account, id, platform, type, last_used_at: null, extra: {} } as Account
    const view = render(<AccountUsageCell account={value} />)
    expect(await screen.findByText(platform === 'anthropic' ? '21%' : '31%')).toBeVisible()
    expect(getUsage).toHaveBeenCalledTimes(1)
    const next = { ...value, last_used_at: platform === 'gemini' ? '2026-11-16T10:00:00Z' : null, extra: { passive_usage_7d_utilization: 0.54 } }
    view.rerender(<AccountUsageCell account={next} />)
    expect(await screen.findByText('54%')).toBeVisible()
    expect(getUsage).toHaveBeenCalledTimes(2)
    expect(getUsage).toHaveBeenLastCalledWith(...(platform === 'anthropic' ? [id, 'passive', false] : [id]))
    view.rerender(<AccountUsageCell account={{ ...next, updated_at: 'unrelated', current_concurrency: 3 }} />)
    await act(async () => {})
    expect(getUsage).toHaveBeenCalledTimes(2)
    expect(screen.getByText('54%')).toBeVisible()
  })

  // legacy AccountUsageCell stale active response: switching accounts while a
  // Claude redemption probe is in flight must not publish its result.
  it('discards an old account usage response triggered by Claude redemption', async () => {
    const initial = { source: 'passive', five_hour: { utilization: 12 } } as AccountUsageInfo
    const active = deferred()
    const loaded = vi.fn()
    getUsage.mockResolvedValueOnce(initial)
    const value = { ...account, id: 9901, platform: 'anthropic', type: 'oauth', extra: {} } as Account
    const view = render(<AccountUsageCell account={value} onUsageLoaded={loaded} />)
    expect(await screen.findByText('12%')).toBeVisible()
    getUsage.mockReturnValueOnce(active.promise)
    fireEvent.click(screen.getByText('Redeemed'))
    expect(getUsage).toHaveBeenLastCalledWith(9901, 'active', true)
    expect(loaded).toHaveBeenCalledTimes(1)
    getUsage.mockResolvedValueOnce({ source: 'passive', five_hour: { utilization: 5 } } as AccountUsageInfo)
    view.rerender(<AccountUsageCell account={{ ...value, id: 9902 }} onUsageLoaded={loaded} />)
    await act(async () => { active.resolve({ source: 'active', five_hour: { utilization: 99 } } as AccountUsageInfo) })
    expect(loaded).not.toHaveBeenCalledWith(expect.objectContaining({ five_hour: expect.objectContaining({ utilization: 99 }) }))
    expect(screen.queryByText('99%')).toBeNull()
  })
})
