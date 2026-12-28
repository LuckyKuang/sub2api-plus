import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import GrokQuotaProbeCell from '../GrokQuotaProbeCell'

const mocks = vi.hoisted(() => ({ queryQuota: vi.fn() }))
vi.mock('@/api/admin/grok', () => ({ default: { queryQuota: mocks.queryQuota } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => params?.percent == null ? key : `${key}:${params.percent}`,
  }),
}))

const account = (overrides: Partial<Account> = {}): Account => ({ id: 99, platform: 'grok', type: 'oauth', ...overrides }) as Account
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
async function probe() {
  fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.usageWindow.grokProbe' }))
  await act(async () => {})
  await waitFor(() => expect(screen.getByRole('button', { name: 'admin.accounts.usageWindow.grokProbe' })).toBeEnabled())
}

beforeEach(() => { mocks.queryQuota.mockReset() })

describe('GrokQuotaProbeCell', () => {
  it.each([
    [{ platform: 'openai' }],
    [{ type: 'apikey' }],
    [{ platform: 'grok', type: 'apikey' }],
  ])('renders nothing for unsupported account %j', overrides => {
    const view = render(<GrokQuotaProbeCell account={account(overrides as Partial<Account>)} />)
    expect(view.container).toBeEmptyDOMElement()
    expect(mocks.queryQuota).not.toHaveBeenCalled()
  })

  it('reports the weekly summary rounded and clamped, calls onProbed and surfaces probe_error', async () => {
    const onProbed = vi.fn()
    mocks.queryQuota.mockResolvedValue({
      source: 'hybrid_probe',
      billing: { period_type: 'weekly', usage_percent: 55.6 },
      probe_error: 'upstream returned 402 for probe model "grok-4.5"',
    })
    render(<GrokQuotaProbeCell account={account()} onProbed={onProbed} />)

    await probe()

    expect(mocks.queryQuota).toHaveBeenCalledExactlyOnceWith(99)
    expect(screen.getByText('admin.accounts.usageWindow.grokWeeklyUsage:56')).toBeVisible()
    expect(screen.getByText('upstream returned 402 for probe model "grok-4.5"')).toBeVisible()
    expect(onProbed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ billing: { period_type: 'weekly', usage_percent: 55.6 } }))
  })

  it.each([
    [180, 100],
    [-5, 0],
    [null, null],
  ])('bounds weekly usage_percent %s to %s without inventing a summary', async (percent, expected) => {
    mocks.queryQuota.mockResolvedValue({
      billing: { period_type: 'WEEKLY', usage_percent: percent },
      probe_error: 'long-error-' + 'x'.repeat(100),
    })
    render(<GrokQuotaProbeCell account={account()} />)
    await probe()

    if (expected == null) expect(screen.queryByText(/grokWeeklyUsage/)).not.toBeInTheDocument()
    else expect(screen.getByText(`admin.accounts.usageWindow.grokWeeklyUsage:${expected}`)).toBeVisible()
    const truncated = screen.getByText(/^long-error-/)
    expect(truncated).toHaveTextContent('...')
    expect(truncated).toHaveAttribute('title', expect.stringContaining('x'.repeat(100)))
  })

  it('hides the summary in compact mode while retaining the error and probe', async () => {
    mocks.queryQuota.mockResolvedValue({ billing: { period_type: 'weekly', usage_percent: 40 } })
    render(<GrokQuotaProbeCell account={account()} compact />)
    await probe()

    expect(screen.queryByText(/grokWeeklyUsage/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'admin.accounts.usageWindow.grokProbe' })).toBeVisible()
  })

  for (const scenario of [
    { label: 'message', failure: new Error('message-error'), expected: 'message-error' },
    { label: 'reason', failure: { reason: 'reason-error' }, expected: 'reason-error' },
    { label: 'data message', failure: { response: { data: { message: 'data-message' } } }, expected: 'data-message' },
    { label: 'data error', failure: { response: { data: { error: 'data-error' } } }, expected: 'data-error' },
    { label: 'fallback', failure: {}, expected: 'common.error' },
  ]) {
    it(`extracts a rejected probe error from ${scenario.label}`, async () => {
      mocks.queryQuota.mockRejectedValue(scenario.failure)
      render(<GrokQuotaProbeCell account={account()} />)
      await probe()

      expect(mocks.queryQuota).toHaveBeenCalledTimes(1)
      expect(screen.getByText(scenario.expected)).toBeVisible()
    })
  }

  it('ignores duplicate probe clicks while a request is pending', async () => {
    const pending = deferred<{ billing?: { period_type?: string; usage_percent?: number } }>()
    mocks.queryQuota.mockReturnValue(pending.promise)
    render(<GrokQuotaProbeCell account={account()} />)

    const button = screen.getByRole('button', { name: 'admin.accounts.usageWindow.grokProbe' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(mocks.queryQuota).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()

    pending.resolve({ billing: { period_type: 'weekly', usage_percent: 30 } })
    await waitFor(() => expect(button).toBeEnabled())
    expect(screen.getByText('admin.accounts.usageWindow.grokWeeklyUsage:30')).toBeVisible()
  })

  it('clears prior observation and error when the account changes', async () => {
    mocks.queryQuota.mockResolvedValueOnce({ billing: { period_type: 'weekly', usage_percent: 40 }, probe_error: 'old failure' })
    const view = render(<GrokQuotaProbeCell account={account()} />)
    await probe()
    expect(screen.getByText('old failure')).toBeVisible()

    mocks.queryQuota.mockResolvedValueOnce({ billing: { period_type: 'weekly', usage_percent: 10 } })
    view.rerender(<GrokQuotaProbeCell account={account({ id: 100 })} />)

    expect(screen.queryByText('old failure')).not.toBeInTheDocument()
    expect(screen.queryByText(/grokWeeklyUsage/)).not.toBeInTheDocument()
    await probe()
    expect(mocks.queryQuota).toHaveBeenLastCalledWith(100)
    expect(screen.getByText('admin.accounts.usageWindow.grokWeeklyUsage:10')).toBeVisible()
  })

  it('keeps billing data while exposing a failed Free quota fallback', async () => {
    const onProbed = vi.fn()
    mocks.queryQuota.mockResolvedValue({
      source: 'hybrid_probe',
      billing: { period_type: 'weekly', usage_percent: null },
      headers_observed: false,
      reset_supported: false,
      fetched_at: 1,
      probe_error: 'upstream returned 402 for probe model "grok-4.5"',
    })
    render(<GrokQuotaProbeCell account={account()} onProbed={onProbed} />)
    await probe()
    expect(screen.getByText('upstream returned 402 for probe model "grok-4.5"')).toBeVisible()
    expect(onProbed).toHaveBeenCalledWith(expect.objectContaining({
      billing: { period_type: 'weekly', usage_percent: null },
      probe_error: 'upstream returned 402 for probe model "grok-4.5"',
    }))
  })
})
