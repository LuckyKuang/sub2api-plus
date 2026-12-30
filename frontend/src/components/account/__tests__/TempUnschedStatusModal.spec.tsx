import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, TempUnschedulableStatus } from '@/types'
import TempUnschedStatusModal from '../TempUnschedStatusModal'

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  recoverState: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: { accounts: { getTempUnschedulableStatus: mocks.getStatus, recoverState: mocks.recoverState } } }))
vi.mock('@/stores/app', () => {
  const state = { showError: mocks.showError, showSuccess: mocks.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key} ${Object.values(params).join(' ')}` : key }),
}))

const account = { id: 9, name: 'Temp account', platform: 'anthropic', type: 'oauth' } as Account
const baseState = {
  until_unix: 1_900_000_000,
  triggered_at_unix: 1_899_990_000,
  status_code: 529,
  matched_keyword: 'overloaded',
  rule_index: 2,
  error_message: 'upstream overloaded',
}
function activeStatus(overrides: Partial<NonNullable<TempUnschedulableStatus['state']>> = {}): TempUnschedulableStatus {
  return { active: true, state: { ...baseState, ...overrides } }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
async function openModal(modalAccount: Account | null = account) {
  const view = render(<TempUnschedStatusModal show={false} account={modalAccount} />)
  view.rerender(<TempUnschedStatusModal show account={modalAccount} />)
  await act(async () => {})
  return view
}
function button(text: string) {
  const found = screen.getAllByRole('button').find(item => item.textContent?.includes(text))
  if (!found) throw new Error(`missing button ${text}`)
  return found
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
  mocks.getStatus.mockReset(); mocks.recoverState.mockReset(); mocks.showError.mockReset(); mocks.showSuccess.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('TempUnschedStatusModal', () => {
  it('loads active status and renders the state details and threshold evidence', async () => {
    const until = Math.floor(Date.now() / 1000) + 2 * 3600 + 30 * 60
    const triggered = Math.floor(Date.now() / 1000) - 60
    mocks.getStatus.mockResolvedValue(activeStatus({
      until_unix: until, triggered_at_unix: triggered, status_code: 529, matched_keyword: 'overloaded', rule_index: 2,
      error_message: 'upstream overloaded', trigger_count: 3, trigger_threshold: 2, trigger_window_minutes: 10,
    }))
    await openModal()
    expect(mocks.getStatus).toHaveBeenCalledWith(account.id)
    expect(document.body).toHaveTextContent('Temp account')
    expect(document.body).toHaveTextContent('529')
    expect(document.body).toHaveTextContent('overloaded')
    expect(document.body).toHaveTextContent('admin.accounts.tempUnschedulable.ruleOrder')
    expect(Array.from(document.querySelectorAll('p')).some(p => p.textContent === '3')).toBe(true)
    expect(document.body).toHaveTextContent('upstream overloaded')
    expect(document.body).toHaveTextContent('admin.accounts.tempUnschedulable.multipleErrorTrigger 3 2 10')
    expect(screen.getByTestId('temp-unsched-trigger-evidence')).toHaveTextContent('multipleErrorTrigger')
    expect(button('admin.accounts.recoverState')).toBeEnabled()
  })

  it('renders every threshold evidence variant without the trigger banner for one observation', async () => {
    const cases = [
      [{ trigger_count: 2, trigger_threshold: 3 }, 'multipleErrorTriggerNoWindow 2 3'],
      [{ trigger_count: 2, trigger_window_minutes: 5 }, 'multipleErrorCountInWindow 2 5'],
      [{ trigger_count: 2 }, 'multipleErrorCount 2'],
    ] as const
    for (const [index, [overrides, expected]] of cases.entries()) {
      mocks.getStatus.mockResolvedValueOnce(activeStatus({ until_unix: Math.floor(Date.now() / 1000) + 1800, ...overrides }))
      const view = await openModal({ ...account, id: 100 + index })
      expect(screen.getByTestId('temp-unsched-trigger-evidence')).toHaveTextContent(expected)
      view.unmount()
    }
    mocks.getStatus.mockResolvedValueOnce(activeStatus({ ...baseState, trigger_count: 1 }))
    const single = await openModal({ ...account, id: 110 })
    expect(screen.queryByTestId('temp-unsched-trigger-evidence')).not.toBeInTheDocument()
    single.unmount()
  })

  it('formats remaining time boundaries and falls back for missing display fields', async () => {
    const now = Math.floor(Date.now() / 1000)
    const remainingCases: Array<[number, string]> = [
      [now + 30 * 60, 'remainingMinutes 30'],
      [now + 2 * 3600, 'remainingHours 2'],
      [now + 2 * 3600 + 5 * 60, 'remainingHoursMinutes 2 5'],
      [now - 1, 'notActive'],
    ]
    for (const [index, [until, expected]] of remainingCases.entries()) {
      mocks.getStatus.mockResolvedValueOnce(activeStatus({ until_unix: until }))
      const view = await openModal({ ...account, id: 200 + index })
      expect(document.body).toHaveTextContent(`admin.accounts.tempUnschedulable.${expected}`)
      view.unmount()
    }
    mocks.getStatus.mockResolvedValueOnce(activeStatus({
      until_unix: now + 900, triggered_at_unix: 0, status_code: 0 as unknown as number, matched_keyword: '', rule_index: -1, error_message: '',
    }))
    const missing = await openModal({ ...account, id: 210 })
    expect(document.body).toHaveTextContent('admin.accounts.tempUnschedulable.remainingMinutes 15')
    expect(Array.from(document.querySelectorAll('p')).filter(p => p.textContent === '-').length).toBeGreaterThanOrEqual(4)
    missing.unmount()

    mocks.getStatus.mockResolvedValueOnce({ active: false })
    const inactive = await openModal({ ...account, id: 211 })
    expect(document.body).toHaveTextContent('admin.accounts.tempUnschedulable.notActive')
    expect(button('admin.accounts.recoverState')).toBeDisabled()
    inactive.unmount()

    mocks.getStatus.mockResolvedValueOnce(activeStatus({ until_unix: now }))
    const expired = await openModal({ ...account, id: 212 })
    expect(document.body).toHaveTextContent('admin.accounts.tempUnschedulable.notActive')
    expect(button('admin.accounts.recoverState')).toBeDisabled()
    expired.unmount()
  })

  it('shows loading while pending, ignores a missing account, and reports load errors', async () => {
    const pending = deferred<TempUnschedulableStatus>()
    mocks.getStatus.mockReturnValueOnce(pending.promise)
    const view = render(<TempUnschedStatusModal show={false} account={account} />)
    view.rerender(<TempUnschedStatusModal show account={account} />)
    await act(async () => {})
    expect(document.querySelector('svg.animate-spin')).not.toBeNull()
    await act(async () => pending.resolve(activeStatus({ until_unix: Math.floor(Date.now() / 1000) + 600 })))
    expect(document.querySelector('svg.animate-spin')).toBeNull()
    view.unmount()

    mocks.getStatus.mockClear()
    const noAccount = await openModal(null)
    expect(mocks.getStatus).not.toHaveBeenCalled()
    noAccount.unmount()

    mocks.getStatus.mockRejectedValueOnce(new Error('status unavailable'))
    const failed = await openModal({ ...account, id: 301 })
    expect(mocks.showError).toHaveBeenCalledWith('status unavailable')
    expect(document.body).toHaveTextContent('admin.accounts.tempUnschedulable.notActive')
    failed.unmount()

    mocks.getStatus.mockRejectedValueOnce({})
    const fallback = await openModal({ ...account, id: 302 })
    expect(mocks.showError).toHaveBeenLastCalledWith('admin.accounts.tempUnschedulable.failedToLoad')
    fallback.unmount()
  })

  it('recovers the account once, blocks duplicate submits, and closes on success', async () => {
    mocks.getStatus.mockResolvedValue(activeStatus({ until_unix: Math.floor(Date.now() / 1000) + 600 }))
    const updated = { ...account, temp_unschedulable_until: null } as Account
    const pending = deferred<Account>()
    mocks.recoverState.mockReturnValueOnce(pending.promise)
    const onReset = vi.fn(), onClose = vi.fn()
    const view = render(<TempUnschedStatusModal show={false} account={account} onReset={onReset} onClose={onClose} />)
    view.rerender(<TempUnschedStatusModal show account={account} onReset={onReset} onClose={onClose} />)
    await act(async () => {})
    const recoverButton = button('admin.accounts.recoverState')
    fireEvent.click(recoverButton)
    fireEvent.click(recoverButton)
    expect(mocks.recoverState).toHaveBeenCalledTimes(1)
    expect(mocks.recoverState).toHaveBeenCalledWith(account.id)
    expect(recoverButton).toBeDisabled()
    await act(async () => pending.resolve(updated))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.accounts.recoverStateSuccess')
    expect(onReset).toHaveBeenCalledExactlyOnceWith(updated)
    expect(onClose).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('keeps the modal open when recovery fails and supports explicit close and hide reset', async () => {
    mocks.getStatus.mockResolvedValue(activeStatus({ until_unix: Math.floor(Date.now() / 1000) + 600 }))
    mocks.recoverState.mockRejectedValueOnce(new Error('recover refused'))
    const onReset = vi.fn(), onClose = vi.fn()
    const view = render(<TempUnschedStatusModal show={false} account={account} onReset={onReset} onClose={onClose} />)
    view.rerender(<TempUnschedStatusModal show account={account} onReset={onReset} onClose={onClose} />)
    await act(async () => {})
    fireEvent.click(button('admin.accounts.recoverState'))
    await act(async () => {})
    expect(mocks.showError).toHaveBeenCalledWith('recover refused')
    expect(onReset).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(button('admin.accounts.recoverState')).toBeEnabled()

    mocks.recoverState.mockRejectedValueOnce({})
    fireEvent.click(button('admin.accounts.recoverState'))
    await act(async () => {})
    expect(mocks.showError).toHaveBeenLastCalledWith('admin.accounts.recoverStateFailed')

    fireEvent.click(button('common.close'))
    expect(onClose).toHaveBeenCalledTimes(1)

    view.rerender(<TempUnschedStatusModal show={false} account={account} onReset={onReset} onClose={onClose} />)
    await act(async () => {})
    expect(document.body).not.toHaveTextContent('Temp account')
    view.rerender(<TempUnschedStatusModal show account={account} onReset={onReset} onClose={onClose} />)
    await act(async () => {})
    expect(mocks.getStatus).toHaveBeenCalledTimes(2)
    view.unmount()
  })
})
