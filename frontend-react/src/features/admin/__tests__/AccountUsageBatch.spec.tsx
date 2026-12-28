import { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import accountsAPI, { type BatchAccountUsageResponse } from '@/api/admin/accounts'
import type { Account, AccountUsageInfo } from '@/types'
import AccountUsageCell from '@/components/account/AccountUsageCell'
import { useAccountUsageBatch } from '../useAccountUsageBatch'

vi.mock('@/api/admin/accounts', () => ({ default: { getUsage: vi.fn(), getBatchUsage: vi.fn() } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/account/ClaudeResetCreditsCell', () => ({
  ClaudeResetCreditsCell: ({ onRedeemed }: { onRedeemed: () => void }) => <button onClick={onRedeemed}>Redeemed</button>,
}))

// Direct reads supersede the older batch on start, even if the direct read
// later fails. Retain the latest result across a remount. Never query again
// for unrelated changes or render stale data for a different account.
function Fixture({ row, visible = true }: { row: Account; visible?: boolean }) {
  const batch = useAccountUsageBatch([row], 'Failed')
  return <>
    {visible && <AccountUsageCell account={row} {...batch.props(row)} />}
    <button onClick={batch.refresh}>Refresh list</button>
  </>
}
function TwoFixture({ first, second }: { first: Account; second: Account }) {
  const batch = useAccountUsageBatch([first, second], 'Failed')
  return <>
    <AccountUsageCell account={first} {...batch.props(first)} />
    <AccountUsageCell account={second} {...batch.props(second)} />
    <button onClick={() => {
      const queue = batch.props(second).requestBatchedUsage
      queue?.(second, { force: true })
      queue?.(second)
    }}>Queue forced second</button>
  </>
}
const row = { id: 42, platform: 'anthropic', type: 'oauth', extra: {} } as Account
const sample = (value: number) => ({ five_hour: { utilization: value } } as AccountUsageInfo)
const response = (value: number) => ({ usage: { 42: sample(value) }, errors: {} })
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { resolve, reject, promise }
}

describe('admin AccountsView lite account list', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(min-width: 768px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }) as unknown as MediaQueryList)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each(['success', 'failure'])('retains an active quota read after an older batch %s', async outcome => {
    const slow = deferred<BatchAccountUsageResponse>()
    vi.mocked(accountsAPI.getBatchUsage).mockReturnValueOnce(slow.promise)
    vi.mocked(accountsAPI.getUsage).mockResolvedValueOnce(sample(54))
    const view = render(<StrictMode><Fixture row={row} /></StrictMode>)
    await waitFor(() => expect(accountsAPI.getBatchUsage).toHaveBeenCalledExactlyOnceWith([42], false))
    fireEvent.click(screen.getByText('Redeemed'))
    expect(await screen.findByText('54%')).toBeVisible()
    expect(accountsAPI.getUsage).toHaveBeenCalledExactlyOnceWith(42, 'active', true)
    await act(async () => {
      if (outcome === 'success') slow.resolve(response(21))
      else slow.reject(new Error('older batch failed'))
    })
    expect(screen.queryByText('21%')).toBeNull()
    expect(screen.queryByText('Failed')).toBeNull()
    expect(screen.getByText('54%')).toBeVisible()
    view.rerender(<StrictMode><Fixture row={row} visible={false} /></StrictMode>)
    view.rerender(<StrictMode><Fixture row={row} /></StrictMode>)
    expect(await screen.findByText('54%')).toBeVisible()
    expect(accountsAPI.getBatchUsage).toHaveBeenCalledOnce()
  })

  it('ignores an earlier batch that completes during an active probe, including a failed probe', async () => {
    const slow = deferred<BatchAccountUsageResponse>()
    const active = deferred<AccountUsageInfo>()
    vi.mocked(accountsAPI.getBatchUsage).mockReturnValueOnce(slow.promise)
    vi.mocked(accountsAPI.getUsage).mockReturnValueOnce(active.promise)
    const view = render(<Fixture row={row} />)
    await waitFor(() => expect(accountsAPI.getBatchUsage).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByText('Redeemed'))
    await act(async () => slow.resolve(response(21)))
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('21%')).toBeNull()
    await act(async () => active.reject(new Error('Unavailable')))
    expect(screen.getByText('common.error')).toBeVisible()
    expect(view.container.firstChild).toHaveAttribute('aria-busy', 'false')
    expect(screen.queryByText('21%')).toBeNull()
  })

  it('refreshes changed passive samples without force and ignores unrelated edits', async () => {
    vi.mocked(accountsAPI.getBatchUsage).mockResolvedValueOnce(response(21)).mockResolvedValueOnce(response(44))
    const view = render(<Fixture row={row} />)
    expect(await screen.findByText('21%')).toBeVisible()
    view.rerender(<Fixture row={{ ...row, current_concurrency: 3 }} />)
    view.rerender(<Fixture row={{ ...row, extra: { session_window_utilization: 0.44 } }} />)
    expect(await screen.findByText('44%')).toBeVisible()
    expect(accountsAPI.getBatchUsage).toHaveBeenCalledTimes(2)
    expect(accountsAPI.getBatchUsage).toHaveBeenLastCalledWith([42], false)
    expect(accountsAPI.getUsage).not.toHaveBeenCalled()
  })

  // A forced refresh can fail after a good reading. The matching account
  // keeps its observation until retry. Never turn failed data into a fresh
  // cache hit, a zero percentage or a snapshot on a different row.
  it('retains an OpenAI observation across a batch failure and replaces it on retry', async () => {
    const account = { ...row, platform: 'openai' } as Account
    vi.mocked(accountsAPI.getBatchUsage).mockResolvedValueOnce(response(21))
      .mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(response(0))
    render(<StrictMode><Fixture row={account} /></StrictMode>)
    expect(await screen.findByText('21%')).toBeVisible()
    fireEvent.click(screen.getByText('Refresh list'))
    expect(await screen.findByRole('alert')).toHaveTextContent('quotaRefreshFailedCached')
    expect(screen.getByText('21%')).toBeVisible()
    expect(accountsAPI.getBatchUsage).toHaveBeenLastCalledWith([42], true)
    fireEvent.click(screen.getByText('Refresh list'))
    expect(await screen.findByText('0%')).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('21%')).toBeNull()
    expect(accountsAPI.getBatchUsage).toHaveBeenCalledTimes(3)
    expect(accountsAPI.getUsage).not.toHaveBeenCalled()
  })

  it('reports unknown quota on another account and retries a failed batch on remount', async () => {
    const account = { ...row, platform: 'openai' } as Account
    const next = { ...account, id: 43 }
    vi.mocked(accountsAPI.getBatchUsage).mockResolvedValueOnce(response(21))
      .mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce({ usage: { 43: sample(33) }, errors: {} })
    const view = render(<Fixture row={account} />)
    expect(await screen.findByText('21%')).toBeVisible()
    view.rerender(<Fixture row={next} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('quotaRefreshFailedUnknown')
    expect(screen.queryByText('21%')).toBeNull()
    view.rerender(<Fixture row={next} visible={false} />)
    view.rerender(<Fixture row={next} />)
    expect(await screen.findByText('33%')).toBeVisible()
    expect(accountsAPI.getBatchUsage).toHaveBeenLastCalledWith([43], false)
    expect(accountsAPI.getBatchUsage).toHaveBeenCalledTimes(3)
  })

  it.each(['anthropic', 'openai'])('isolates forced %s batch calls from normal usage refreshes in the same tick', async platform => {
    // Refreshed OpenAI OAuth snapshots stay passive; forcing another account
    // cannot promote the passive request or duplicate the forced account.
    const first = { ...row, id: 42, platform, extra: platform === 'openai' ? { codex_usage_updated_at: '2026-12-24T00:00:00Z', codex_5h_used_percent: 10 } : {} } as Account
    const second = { ...first, id: 43 } as Account
    vi.mocked(accountsAPI.getBatchUsage).mockResolvedValueOnce({
      usage: { 42: sample(10), 43: sample(20) }, errors: {},
    }).mockResolvedValue({ usage: { 42: sample(35), 43: sample(40) }, errors: {} })
    const view = render(<TwoFixture first={first} second={second} />)
    await waitFor(() => expect(accountsAPI.getBatchUsage).toHaveBeenCalledWith([42, 43], false))
    vi.mocked(accountsAPI.getBatchUsage).mockClear()

    const changedFirst = { ...first, extra: platform === 'openai' ? { codex_usage_updated_at: '2026-12-24T00:05:00Z', codex_5h_used_percent: 35 } : { session_window_utilization: 0.35 } }
    view.rerender(<TwoFixture first={changedFirst} second={second} />)
    fireEvent.click(screen.getByText('Queue forced second'))
    await waitFor(() => expect(accountsAPI.getBatchUsage).toHaveBeenCalledTimes(2))
    expect(accountsAPI.getBatchUsage).toHaveBeenCalledWith([42], false)
    expect(accountsAPI.getBatchUsage).toHaveBeenCalledWith([43], true)
  })
})
