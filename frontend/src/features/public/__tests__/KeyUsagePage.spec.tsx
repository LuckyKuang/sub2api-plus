import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import KeyUsagePage from '../KeyUsagePage'
import { renderUser, testSettings } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const quotaResult = {
  mode: 'quota_limited', isValid: true, status: 'active', quota: { limit: 10, used: 1, remaining: 9, unit: 'USD' },
  usage: { today: { requests: 1, input_tokens: 10, output_tokens: 20, cache_creation_tokens: 0, cache_read_tokens: 0, total_tokens: 30, actual_cost: .01 }, total: { requests: 12, input_tokens: 100, output_tokens: 200, cache_creation_tokens: 10, cache_read_tokens: 30, total_tokens: 340, actual_cost: .12 }, rpm: 0, tpm: 0 },
  daily_usage: [{ date: '2026-05-19', requests: 12, input_tokens: 100, output_tokens: 200, cache_read_tokens: 30, cache_write_tokens: 10, total_tokens: 340, cost: .15, actual_cost: .12 }],
}
const walletResult = { mode: 'wallet', isValid: true, status: 'active', balance: 5.5, usage: { today: {}, total: {}, rpm: 0, tpm: 0 }, daily_usage: [] }
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => quotaResult })
  vi.stubGlobal('fetch', fetchMock)
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, subscription_enabled: true } })
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
async function query() {
  const u = userEvent.setup()
  await renderUser(<KeyUsagePage />)
  await u.type(await screen.getByLabelText('API Key Usage'), 'sk-test-key')
  await u.click(screen.getByRole('button', { name: 'Query' }))
  await screen.findByText('Daily Detail')
}

describe('KeyUsage daily detail and wallet labels', () => {
  it('renders every daily column, token count, cache read share and actual cost', async () => {
    await query()
    const table = screen.getByRole('table')
    for (const header of ['Date', 'Requests', 'Input Tokens', 'Output Tokens', 'Cache Read', 'Cache Write', 'Cost']) expect(within(table).getByRole('columnheader', { name: header })).toBeInTheDocument()
    const row = within(table).getByRole('row', { name: /2026-05-19/ })
    for (const value of ['12', '100', '200', '30', '10', '$0.12']) expect(row).toHaveTextContent(value)
    expect(screen.getByText('Total Cache Read / Total Tokens: 8.8%')).toBeInTheDocument()
    expect(table).not.toHaveTextContent('Cache Hit Rate')
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/v1/usage?'), expect.objectContaining({ headers: { Authorization: 'Bearer sk-test-key' } }))
  })

  it('uses the local calendar date for both bounds near midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 6, 13, 0, 30))
    await query()
    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.searchParams.get('start_date')).toBe('2026-07-13')
    expect(url.searchParams.get('end_date')).toBe('2026-07-13')
  })

  it.each([
    { enabled: true, label: 'Subscription Type', absent: 'Billing Type' },
    { enabled: false, label: 'Billing Type', absent: 'Subscription Type' },
  ])('labels the wallet row $label when subscriptions=$enabled', async ({ enabled, label, absent }) => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => walletResult })
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, subscription_enabled: enabled } })
    const u = userEvent.setup(); await renderUser(<KeyUsagePage />)
    await u.type(await screen.getByLabelText('API Key Usage'), 'sk-test-key')
    await u.click(screen.getByRole('button', { name: 'Query' }))
    expect(await screen.findByText(label)).toBeInTheDocument()
    expect(screen.queryByText(absent)).not.toBeInTheDocument()
    expect(screen.getByText('Wallet Balance')).toBeInTheDocument()
  })

  it('leaves no pending animation timers after unmount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const view = await renderUser(<KeyUsagePage />)
    await act(async () => { await Promise.resolve() })
    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(1200) })
    expect(vi.getTimerCount()).toBe(0)
  })
})
