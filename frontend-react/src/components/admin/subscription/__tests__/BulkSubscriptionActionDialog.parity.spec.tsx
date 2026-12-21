import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SubscriptionBulkAction, SubscriptionBulkActionResult } from '@/api/admin/subscriptions'
import type { UserSubscription } from '@/types'
import BulkSubscriptionActionDialog, { type BulkSubscriptionActionDialogProps } from '../BulkSubscriptionActionDialog'

const mocks = vi.hoisted(() => ({ bulkAction: vi.fn() }))
vi.mock('@/api/admin/subscriptions', () => ({ default: { bulkAction: mocks.bulkAction } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key} ${JSON.stringify(params)}` : key,
  }),
}))

function subscription(id: number): UserSubscription {
  return {
    id,
    user_id: id,
    group_id: 8,
    status: 'active',
    user: { email: `user${id}@example.com` },
    group: { name: 'Subscription group' },
  } as UserSubscription
}

const successResult: SubscriptionBulkActionResult = {
  success_count: 2,
  failed_count: 0,
  results: [
    { subscription_id: 1, success: true },
    { subscription_id: 2, success: true },
  ],
}

let adminId = 100

function mountDialog(action: SubscriptionBulkAction = 'extend', subscriptions: UserSubscription[] = [subscription(1), subscription(2)]) {
  const onClose = vi.fn()
  const onCompleted = vi.fn()
  const props: Pick<BulkSubscriptionActionDialogProps, 'action' | 'subscriptions'> = { action, subscriptions }
  const view = render(<BulkSubscriptionActionDialog
    show
    action={props.action}
    subscriptions={props.subscriptions}
    onClose={onClose}
    onCompleted={onCompleted}
  />)
  const setProps = (next: Partial<Pick<BulkSubscriptionActionDialogProps, 'action' | 'subscriptions'>>) => {
    Object.assign(props, next)
    view.rerender(<BulkSubscriptionActionDialog
      show
      action={props.action}
      subscriptions={props.subscriptions}
      onClose={onClose}
      onCompleted={onCompleted}
    />)
  }
  return { ...view, onClose, onCompleted, setProps }
}

const form = () => document.querySelector<HTMLFormElement>('#bulk-subscription-action-form')!
const numberInput = () => document.querySelector<HTMLInputElement>('input[type="number"]')!
const footerButtons = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.modal-footer button'))

beforeEach(() => {
  mocks.bulkAction.mockReset()
  mocks.bulkAction.mockResolvedValue(successResult)
  localStorage.setItem('auth_user', JSON.stringify({ id: ++adminId }))
  sessionStorage.clear()
})

afterEach(() => { sessionStorage.clear() })

describe('BulkSubscriptionActionDialog', () => {
  it.each([30, -7, 36500, -36500])('submits whole-day adjustments of %s and shows target identities', async days => {
    const view = mountDialog()
    expect(document.body.textContent).toContain('user1@example.com')
    expect(document.body.textContent).toContain('Subscription group')
    fireEvent.change(numberInput(), { target: { value: String(days) } })
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(mocks.bulkAction).toHaveBeenCalledWith(
      { subscription_ids: [1, 2], action: 'extend', days },
      expect.any(String),
    ))
    expect(view.onCompleted).toHaveBeenCalledWith(successResult)
    expect(document.querySelector('button[type="submit"]')).toBeNull()
  })

  for (const { days, title } of [
    { days: 0, title: 'rejects invalid day value 0' },
    { days: 1.5, title: 'rejects invalid day value 1.5' },
    { days: 36501, title: 'rejects invalid day value 36501' },
    { days: -36501, title: 'rejects invalid day value -36501' },
    { days: '', title: 'rejects invalid day value ' },
  ]) {
    it(title, async () => {
      mountDialog()
      fireEvent.change(numberInput(), { target: { value: String(days) } })
      await act(async () => { fireEvent.submit(form()) })
      expect(document.body.textContent).toContain('admin.subscriptions.bulk.invalidDays')
      expect(mocks.bulkAction).not.toHaveBeenCalled()
    })
  }

  it('defaults to all quota windows and validates at least one selected window', async () => {
    mountDialog('reset_quota')
    const checkboxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    for (const checkbox of checkboxes) {
      expect(checkbox.checked).toBe(true)
      fireEvent.click(checkbox)
    }
    await act(async () => { fireEvent.submit(form()) })
    expect(mocks.bulkAction).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('admin.subscriptions.bulk.selectWindow')

    fireEvent.click(document.querySelector<HTMLInputElement>('input[name="weekly"]')!)
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(mocks.bulkAction).toHaveBeenCalledWith({
      subscription_ids: [1, 2], action: 'reset_quota', five_hour: false, daily: false, weekly: true, monthly: false,
    }, expect.any(String)))
  })

  it.each(['revoke', 'restore'] as const)('submits %s without unrelated parameters', async action => {
    mountDialog(action)
    expect(document.body.textContent).toContain(`admin.subscriptions.bulk.${action}Hint`)
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(mocks.bulkAction).toHaveBeenCalledWith({ subscription_ids: [1, 2], action }, expect.any(String)))
  })

  it.each([0, 101])('rejects a selection of %s subscriptions', async count => {
    mountDialog('revoke', Array.from({ length: count }, (_, index) => subscription(index + 1)))
    await act(async () => { fireEvent.submit(form()) })
    expect(mocks.bulkAction).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('prevents duplicate submits, parameter edits, and closing while submitting', async () => {
    let resolve!: (value: SubscriptionBulkActionResult) => void
    mocks.bulkAction.mockReturnValue(new Promise<SubscriptionBulkActionResult>(done => { resolve = done }))
    const view = mountDialog()
    await act(async () => {
      fireEvent.submit(form())
      fireEvent.submit(form())
    })
    expect(mocks.bulkAction).toHaveBeenCalledTimes(1)
    expect(numberInput()).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Close modal' })).toBeNull()
    expect(screen.getByRole('dialog')).not.toBeNull()
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(view.onClose).not.toHaveBeenCalled()

    await act(async () => { resolve(successResult) })
    await waitFor(() => expect(view.onCompleted).toHaveBeenCalledWith(successResult))
    expect(screen.getByRole('button', { name: 'Close modal' })).toBeInTheDocument()
  })

  it('shows partial failures and keeps the original target list after the parent refreshes', async () => {
    const partial: SubscriptionBulkActionResult = {
      success_count: 1,
      failed_count: 1,
      results: [{ subscription_id: 1, success: true }, { subscription_id: 2, success: false, error: 'Subscription is revoked' }],
    }
    mocks.bulkAction.mockResolvedValue(partial)
    const view = mountDialog('reset_quota')
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(view.onCompleted).toHaveBeenCalledWith(partial))
    view.setProps({ subscriptions: [subscription(2)] })
    expect(document.body.textContent).toContain('user1@example.com')
    expect(document.body.textContent).toContain('user2@example.com')
    expect(document.body.textContent).toContain('Subscription is revoked')
    expect(view.onCompleted).toHaveBeenCalledWith(partial)
    expect(footerButtons()).toHaveLength(1)
    await act(async () => { fireEvent.submit(form()) })
    expect(mocks.bulkAction).toHaveBeenCalledTimes(1)
    fireEvent.click(footerButtons()[0]!)
    expect(view.onClose).toHaveBeenCalledTimes(1)
  })

  it('retries an unknown outcome with the original payload and key, even when props change', async () => {
    mocks.bulkAction.mockRejectedValueOnce({ status: 0, message: 'Connection lost' })
    const view = mountDialog()
    fireEvent.change(numberInput(), { target: { value: '-7' } })
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(document.body.textContent).toContain('Connection lost'))
    expect(document.body.textContent).toContain('admin.subscriptions.bulk.retryHint')
    expect(numberInput()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Close modal' })).toBeInTheDocument()
    view.setProps({ action: 'revoke', subscriptions: [subscription(3)] })
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(view.onCompleted).toHaveBeenCalledWith(successResult))
    expect(mocks.bulkAction.mock.calls[1]).toEqual(mocks.bulkAction.mock.calls[0])
    expect(mocks.bulkAction.mock.calls[1]![0]).toEqual({ subscription_ids: [1, 2], action: 'extend', days: -7 })
  })

  it('retains a pending key across closing and reopening, then releases it on completion', async () => {
    mocks.bulkAction.mockRejectedValueOnce({ status: 503, message: 'Unavailable' })
    const first = mountDialog()
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(document.body.textContent).toContain('Unavailable'))
    fireEvent.click(document.querySelector<HTMLButtonElement>('.modal-footer button[type="button"]')!)
    expect(first.onClose).toHaveBeenCalledTimes(1)
    first.unmount()

    const retry = mountDialog('extend', [subscription(2), subscription(1)])
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(mocks.bulkAction).toHaveBeenCalledTimes(2))
    expect(mocks.bulkAction.mock.calls[1]).toEqual(mocks.bulkAction.mock.calls[0])
    retry.unmount()

    mountDialog()
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(mocks.bulkAction).toHaveBeenCalledTimes(3))
    expect(mocks.bulkAction.mock.calls[2]![1]).not.toBe(mocks.bulkAction.mock.calls[0]![1])
  })

  it('uses a new key after a definitive initial validation failure and allows correcting parameters', async () => {
    mocks.bulkAction.mockRejectedValueOnce({ status: 400, message: 'Invalid adjustment' })
    mountDialog()
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(document.body.textContent).toContain('Invalid adjustment'))
    expect(numberInput()).not.toBeDisabled()
    fireEvent.change(numberInput(), { target: { value: '7' } })
    await act(async () => { fireEvent.submit(form()) })
    await waitFor(() => expect(mocks.bulkAction).toHaveBeenCalledTimes(2))
    expect(mocks.bulkAction.mock.calls[1]![0].days).toBe(7)
    expect(mocks.bulkAction.mock.calls[1]![1]).not.toBe(mocks.bulkAction.mock.calls[0]![1])
  })

  it('keeps the pending key when a retry is rate limited after an unknown outcome', async () => {
    mocks.bulkAction.mockRejectedValueOnce({ status: 0 }).mockRejectedValueOnce({ status: 429 })
    mountDialog()
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await act(async () => { fireEvent.submit(form()) })
      await waitFor(() => expect(mocks.bulkAction).toHaveBeenCalledTimes(attempt + 1))
    }
    expect(mocks.bulkAction.mock.calls[1]).toEqual(mocks.bulkAction.mock.calls[0])
    expect(mocks.bulkAction.mock.calls[2]).toEqual(mocks.bulkAction.mock.calls[0])
  })
})
