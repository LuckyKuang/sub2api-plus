import { act, fireEvent, render, screen } from '@testing-library/react'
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

// Vue AccountUsageCell for accounts without quota bars: compact units, distinct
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

  it.each(['anthropic', 'gemini'] as const)('asks the desktop batch manager to refresh %s without force', platform => {
    const queue = vi.fn()
    const view = render(<AccountUsageCell account={{ ...account, platform }} requestBatchedUsage={queue} />)
    queue.mockClear()
    view.rerender(<AccountUsageCell account={{ ...next, platform }} requestBatchedUsage={queue} />)
    expect(queue).toHaveBeenCalledExactlyOnceWith({ ...next, platform }, undefined)
    expect(getUsage).not.toHaveBeenCalled()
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
})
