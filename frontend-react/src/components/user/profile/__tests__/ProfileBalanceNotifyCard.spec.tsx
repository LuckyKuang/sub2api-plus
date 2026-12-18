import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProfileBalanceNotifyCard from '../ProfileBalanceNotifyCard'
import { userAPI } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'

vi.mock('@/api', () => ({ userAPI: { updateProfile: vi.fn(), toggleNotifyEmail: vi.fn(), sendNotifyEmailCode: vi.fn(), verifyNotifyEmail: vi.fn(), getProfile: vi.fn(), removeNotifyEmail: vi.fn() } }))

const props = { enabled: false, threshold: null, extraEmails: [], systemDefaultThreshold: 10, userEmail: '' }
const pendingRows = () => screen.queryAllByTestId('pending-notify-email')
const button = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ user: null })
  useAppStore.setState({ toasts: [] })
  vi.mocked(userAPI.getProfile).mockResolvedValue({ balance_notify_extra_emails: [] } as never)
})
afterEach(() => vi.useRealTimers())

// Requirement: toggles persist exactly the newly selected state and roll back on
// failure; email verification timers are lifecycle-owned and races remove only
// the entries whose requests completed.
describe('ProfileBalanceNotifyCard parity', () => {
  it.each([false, true])('saves the newly selected state once starting from %s', async enabled => {
    const updated = { balance_notify_enabled: !enabled }
    vi.mocked(userAPI.updateProfile).mockResolvedValue(updated as never)
    await renderUser(<ProfileBalanceNotifyCard {...props} enabled={enabled} />)
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(userAPI.updateProfile).toHaveBeenCalledExactlyOnceWith({ balance_notify_enabled: !enabled }))
    expect(useAuthStore.getState().user).toBe(updated)
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', String(!enabled))
  })

  it('restores the previous state when saving fails', async () => {
    vi.mocked(userAPI.updateProfile).mockRejectedValueOnce(new Error('save failed'))
    await renderUser(<ProfileBalanceNotifyCard {...props} />)
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false'))
    expect(useAppStore.getState().toasts.at(-1)?.message).toBe('save failed')
  })

  it('keeps a saved email enabled until the server accepts disabling it', async () => {
    const entry = { email: 'notify@example.test', verified: true, disabled: false }
    const pending = deferred<never>()
    vi.mocked(userAPI.toggleNotifyEmail).mockReturnValueOnce(pending.promise)
    await renderUser(<ProfileBalanceNotifyCard {...props} enabled extraEmails={[entry]} />)
    const toggle = screen.getByRole('switch', { name: entry.email })
    fireEvent.click(toggle)
    expect(userAPI.toggleNotifyEmail).toHaveBeenCalledExactlyOnceWith(entry.email, true)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await act(async () => pending.resolve({ balance_notify_extra_emails: [{ ...entry, disabled: true }] } as never))
    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it.each(['remove', 'unmount'] as const)('does not start a pending email timer after %s', async action => {
    vi.useFakeTimers()
    const interval = vi.spyOn(window, 'setInterval')
    const pending = deferred<never>()
    vi.mocked(userAPI.sendNotifyEmailCode).mockReturnValueOnce(pending.promise)
    const view = await renderUser(<ProfileBalanceNotifyCard {...props} enabled userEmail="" />)
    fireEvent.change(screen.getByRole('textbox', { name: '' }), { target: { value: 'new@example.com' } })
    fireEvent.click(button('Add'))
    fireEvent.click(button('Send Code'))
    if (action === 'remove') fireEvent.click(button('Remove'))
    else {
      view.unmount()
      act(() => { vi.advanceTimersByTime(0) })
    }
    interval.mockClear()
    await act(async () => pending.resolve(undefined as never))
    expect(interval).not.toHaveBeenCalled()
  })

  it('does not start a saved-email timer after unmount', async () => {
    vi.useFakeTimers()
    const interval = vi.spyOn(window, 'setInterval')
    const pending = deferred<never>()
    vi.mocked(userAPI.sendNotifyEmailCode).mockReturnValueOnce(pending.promise)
    const view = await renderUser(<ProfileBalanceNotifyCard {...props} enabled extraEmails={[{ email: 'saved@example.com', disabled: false, verified: false }]} />)
    fireEvent.click(button('Verify'))
    view.unmount()
    act(() => { vi.advanceTimersByTime(0) })
    interval.mockClear()
    await act(async () => pending.resolve(undefined as never))
    expect(interval).not.toHaveBeenCalled()
  })

  it.each([0, 1])('removes only verified emails when request %i finishes first', async first => {
    const emails = ['first@example.com', 'second@example.com', 'third@example.com']
    const requests = [deferred<never>(), deferred<never>()]
    vi.mocked(userAPI.verifyNotifyEmail).mockImplementation(email => requests[emails.indexOf(email)]!.promise)
    const u = userEvent.setup()
    await renderUser(<ProfileBalanceNotifyCard {...props} enabled userEmail="" />)
    for (const address of emails) {
      await u.type(screen.getByRole('textbox', { name: '' }), address)
      fireEvent.click(button('Add'))
    }
    for (const row of pendingRows()) fireEvent.click(within(row).getByRole('button', { name: 'Send Code' }))
    await waitFor(() => { for (const row of pendingRows()) expect(within(row).getByRole('textbox')).toBeInTheDocument() })
    for (const row of pendingRows()) fireEvent.change(within(row).getByRole('textbox'), { target: { value: '123456' } })
    for (const row of pendingRows().slice(0, 2)) fireEvent.click(within(row).getByRole('button', { name: 'Verify' }))
    expect(vi.mocked(userAPI.verifyNotifyEmail).mock.calls).toEqual(emails.slice(0, 2).map(address => [address, '123456']))
    await act(async () => requests[first]!.resolve(undefined as never))
    expect(pendingRows().map(row => row.querySelector('span')?.textContent)).toEqual(emails.filter((_, index) => index !== first))
    await act(async () => requests[1 - first]!.resolve(undefined as never))
    expect(pendingRows().map(row => row.querySelector('span')?.textContent)).toEqual([emails[2]])
    expect(within(pendingRows()[0]!).getByRole('textbox')).toHaveValue('123456')
    expect(userAPI.getProfile).toHaveBeenCalledTimes(2)
  })
})
