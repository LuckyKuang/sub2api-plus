import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SubscriptionsPage from '../SubscriptionsPage'

const subscriptionsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn(), getProgress: vi.fn(), assign: vi.fn(), bulkAssign: vi.fn(), extend: vi.fn(), resetQuota: vi.fn(), revoke: vi.fn(), restore: vi.fn(), bulkAction: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const usersAPI = vi.hoisted(() => ({ list: vi.fn() }))
const usageAPI = vi.hoisted(() => ({ searchUsers: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/subscriptions', () => ({ default: subscriptionsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/users', () => ({ default: usersAPI }))
vi.mock('@/api/admin/usage', () => ({ default: usageAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
const publicSettings = vi.hoisted(() => ({ server_timezone: 'UTC' as string | undefined }))
vi.mock('@/stores/app', () => {
  const state = { showToast: toast, cachedPublicSettings: publicSettings }
  return { useAppStore: Object.assign((selector: (value: typeof state) => unknown) => selector(state), { getState: () => state }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string; id?: number }) => key === 'admin.redeem.userPrefix' ? `User #${options?.id}` : options?.defaultValue ?? key }) }))
vi.mock('@/components/common/DateTimePicker', () => ({ DateTimePicker: ({ value, onChange, 'aria-label': label, max }: { value: string; onChange: (value: string) => void; 'aria-label': string; max?: string }) => <input aria-label={label} value={value} max={max} onChange={event => onChange(event.target.value)} /> }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const group = { id: 3, name: 'Standard', platform: 'anthropic', subscription_type: 'subscription', status: 'active', rate_multiplier: 1, daily_limit_usd: 10, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null }
const row = { id: 1, user_id: 7, user: { id: 7, email: 'user@example.com', username: 'tester' }, group, status: 'active', daily_usage_usd: 2, weekly_usage_usd: 0, monthly_usage_usd: 0, five_hour_usage_usd: 0, expires_at: '2099-01-01T00:00:00Z', created_at: '2026-01-01' }
const secondRow = { ...row, id: 2, user_id: 8, user: { id: 8, email: 'second@example.com', username: 'second' } }

async function openAssign() {
  const user = userEvent.setup()
  render(<SubscriptionsPage />, { wrapper })
  await screen.findByText('user@example.com')
  await user.click(screen.getByRole('button', { name: 'admin.subscriptions.assignSubscription' }))
  return user
}
async function chooseGroup(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'admin.subscriptions.selectGroup' }))
  await user.click(await screen.findByRole('option', { name: /Standard/ }))
}
async function searchAndSelectAssignUser(user: ReturnType<typeof userEvent.setup>) {
  const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'user' } })
  await user.click(await screen.findByRole('button', { name: /user@example.com/ }))
}
function record(name: string) { return screen.getByText(name).closest('tr') as HTMLElement }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  publicSettings.server_timezone = 'UTC'
  subscriptionsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  subscriptionsAPI.getById.mockResolvedValue(row)
  subscriptionsAPI.getProgress.mockResolvedValue({ five_hour: null, daily: null, weekly: null, monthly: null })
  subscriptionsAPI.assign.mockResolvedValue(row)
  subscriptionsAPI.bulkAssign.mockResolvedValue({ success_count: 1, failed_count: 1, created_count: 1, reused_count: 0, subscriptions: [row], errors: ['second@example.com already has this subscription'] })
  subscriptionsAPI.extend.mockResolvedValue(row)
  subscriptionsAPI.resetQuota.mockResolvedValue(row)
  subscriptionsAPI.revoke.mockResolvedValue({ message: 'ok' })
  subscriptionsAPI.restore.mockResolvedValue(row)
  subscriptionsAPI.bulkAction.mockResolvedValue({ success_count: 1, failed_count: 1, results: [{ subscription_id: 1, success: true }, { subscription_id: 2, success: false, error: 'conflict' }] })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([group])
  usersAPI.list.mockResolvedValue({ items: [row.user, secondRow.user], total: 2, page: 1, page_size: 30, pages: 1 })
  usageAPI.searchUsers.mockResolvedValue([row.user, secondRow.user])
})

describe('subscription mutation requirements', () => {
  // legacy contract: user, group and integer validity are required before any assignment write.
  it.each(['0', '36501', '1.5'])('rejects assignment validity %s without writing', async value => {
    const user = await openAssign()
    await searchAndSelectAssignUser(user)
    await chooseGroup(user)
    fireEvent.change(within(screen.getByRole('dialog')).getByRole('spinbutton'), { target: { value } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.validityDaysRequired')
    expect(subscriptionsAPI.assign).not.toHaveBeenCalled()
    expect(subscriptionsAPI.bulkAssign).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it.each([1, 36500])('assigns at the validity boundary %i and refreshes the list', async days => {
    const user = await openAssign()
    await searchAndSelectAssignUser(user)
    await chooseGroup(user)
    fireEvent.change(within(screen.getByRole('dialog')).getByRole('spinbutton'), { target: { value: String(days) } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.assign).toHaveBeenCalledExactlyOnceWith({ user_id: 7, group_id: 3, validity_days: days }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(subscriptionsAPI.list).toHaveBeenCalledTimes(2)
  })

  // Partial success removes only completed users, reports failures, and permits a failed-only retry.
  it('keeps failed batch assignees selected and retries only those users', async () => {
    const user = await openAssign()
    await user.click(screen.getByRole('checkbox', { name: 'admin.subscriptions.batchAssign.enable' }))
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'user' } })
    await user.click(await screen.findByRole('button', { name: /user@example.com/ }))
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'second' } })
    usersAPI.list.mockResolvedValueOnce({ items: [secondRow.user], total: 1, page: 1, page_size: 30, pages: 1 })
    await user.click(await screen.findByRole('button', { name: /second@example.com/ }))
    await chooseGroup(user)
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    expect(await screen.findByRole('status')).toHaveTextContent('second@example.com already has this subscription')
    expect(screen.getByRole('status')).toHaveTextContent('admin.subscriptions.batchAssign.retryHint')
    expect(within(document.querySelector<HTMLElement>('[data-test="assign-users"]')!).getByText(/second@example.com/)).toBeInTheDocument()
    expect(within(document.querySelector<HTMLElement>('[data-test="assign-users"]')!).queryByText(/user@example.com/)).toBeNull()
    expect(subscriptionsAPI.list).toHaveBeenCalledTimes(2)
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.bulkAssign).toHaveBeenLastCalledWith({ user_ids: [8], group_id: 3, validity_days: 30 }))
  })

  // legacy contract: a negative adjustment is valid only while the resulting expiry remains in the future.
  it('accepts a negative day adjustment that preserves a future expiry', async () => {
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    fireEvent.change(await document.querySelector<HTMLInputElement>('[data-test="extend-days"]')!, { target: { value: '-1' } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.extend).toHaveBeenCalledExactlyOnceWith(1, { days: -1 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  // port parity: a daily reset must be midnight in the server timezone, not the browser timezone.
  it('rejects a non-midnight daily reset in the server timezone without writing', async () => {
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    await user.click(screen.getByRole('combobox', { name: 'admin.subscriptions.form.adjustMode' }))
    await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.expiryModeWindows' }))
    const reset = await screen.findByLabelText('admin.subscriptions.form.dailyReset')
    fireEvent.change(reset, { target: { value: '2028-12-31T12:00:00' } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.dailyResetMustBeMidnight')
    expect(subscriptionsAPI.extend).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it.each(['0', '36501', '1.5'])('rejects invalid adjustment %s and preserves the draft', async value => {
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    const days = await document.querySelector<HTMLInputElement>('[data-test="extend-days"]')!
    fireEvent.change(days, { target: { value } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.adjustOutOfRange')
    expect(subscriptionsAPI.extend).not.toHaveBeenCalled()
    expect(document.querySelector<HTMLInputElement>('[data-test="extend-days"]')!).toHaveValue(Number(value))
  })

  // A failed detail read falls back to all windows; past progress must not be echoed as a new reset.
  it('uses all quota windows after a detail failure and ignores stale reset progress', async () => {
    subscriptionsAPI.list.mockResolvedValue({ items: [{ ...row, group: undefined }], total: 1, page: 1, page_size: 20, pages: 1 })
    subscriptionsAPI.getById.mockRejectedValue(new Error('detail unavailable'))
    subscriptionsAPI.getProgress.mockResolvedValue({ daily: { resets_at: '2000-01-01T00:00:00Z' } })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'admin.subscriptions.resetQuota' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.subscriptions.resetQuotaTitle' })
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'admin.subscriptions.daily' })).toBeChecked())
    for (const name of ['fiveHour', 'daily', 'weekly', 'monthly']) expect(within(dialog).getByRole('checkbox', { name: `admin.subscriptions.${name}` })).toBeChecked()
    await user.click(within(dialog).getByRole('checkbox', { name: 'admin.subscriptions.daily' }))
    await user.click(within(dialog).getByRole('button', { name: 'admin.subscriptions.resetQuota' }))
    await waitFor(() => expect(subscriptionsAPI.resetQuota).toHaveBeenCalledExactlyOnceWith(1, { five_hour: true, daily: false, weekly: true, monthly: true }))
  })

  it('cancels revocation without writing and restores a revoked subscription', async () => {
    subscriptionsAPI.list.mockResolvedValue({ items: [row, { ...secondRow, status: 'revoked' }], total: 2, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('second@example.com')
    await user.click(within(record('user@example.com')).getByRole('button', { name: 'admin.subscriptions.revoke' }))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.subscriptions.revokeSubscription' })).getByRole('button', { name: 'common.cancel' }))
    expect(subscriptionsAPI.revoke).not.toHaveBeenCalled()
    await user.click(within(record('second@example.com')).getByRole('button', { name: 'admin.subscriptions.restore' }))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.subscriptions.restoreSubscription' })).getByRole('button', { name: 'admin.subscriptions.restore' }))
    await waitFor(() => expect(subscriptionsAPI.restore).toHaveBeenCalledExactlyOnceWith(2))
    expect(subscriptionsAPI.list).toHaveBeenCalledTimes(2)
  })

  // A retry of the same failed bulk request must retain its idempotency key; only successful IDs are cleared.
  it('retries a failed bulk action with the same idempotency key and retains failed selection', async () => {
    subscriptionsAPI.list.mockResolvedValue({ items: [row, secondRow], total: 2, page: 1, page_size: 20, pages: 1 })
    subscriptionsAPI.bulkAction.mockRejectedValueOnce(new Error('temporary failure')).mockResolvedValueOnce({ success_count: 1, failed_count: 1, results: [{ subscription_id: 1, success: true }, { subscription_id: 2, success: false, error: 'conflict' }] })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('second@example.com')
    for (const checkbox of screen.getAllByRole('checkbox', { name: 'admin.subscriptions.bulk.selectSubscription' })) await user.click(checkbox)
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="bulk-revoke"]')!)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'admin.subscriptions.bulk.confirm' }))
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('temporary failure'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'admin.subscriptions.bulk.retry' }))
    await waitFor(() => expect(subscriptionsAPI.bulkAction).toHaveBeenCalledTimes(2))
    const first = subscriptionsAPI.bulkAction.mock.calls[0]!
    const retry = subscriptionsAPI.bulkAction.mock.calls[1]!
    expect(first[0]).toEqual({ subscription_ids: [1, 2], action: 'revoke' })
    expect(retry[0]).toEqual(first[0])
    expect(retry[1]).toBe(first[1])
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' })).toBeEnabled())
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.querySelector<HTMLElement>('[data-test="subscription-bulk-actions"]')!).toHaveTextContent('admin.subscriptions.bulk.selected')
    expect(within(record('second@example.com')).getByRole('checkbox')).toBeChecked()
    expect(within(record('user@example.com')).getByRole('checkbox')).not.toBeChecked()
  })

  it('does not render an older user-search response after a newer search resolves', async () => {
    let resolveOld!: (value: typeof row.user[]) => void
    let resolveNew!: (value: typeof row.user[]) => void
    usageAPI.searchUsers.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve })).mockReturnValueOnce(new Promise(resolve => { resolveNew = resolve }))
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    const search = screen.getByRole('textbox', { name: 'admin.users.searchUsers' })
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: 'old' } })
    await waitFor(() => expect(usageAPI.searchUsers).toHaveBeenCalledWith('old'))
    fireEvent.change(search, { target: { value: 'new' } })
    await waitFor(() => expect(usageAPI.searchUsers).toHaveBeenCalledWith('new'))
    await act(async () => { resolveNew([secondRow.user]); await Promise.resolve() })
    expect(await screen.findByRole('button', { name: /second@example.com/ })).toBeInTheDocument()
    await act(async () => { resolveOld([row.user]); await Promise.resolve() })
    expect(screen.queryByRole('button', { name: /user@example.com/ })).toBeNull()
    expect(screen.getByRole('button', { name: /second@example.com/ })).toBeInTheDocument()
  })

  it('cancels a pending debounced user search on unmount', async () => {
    vi.useFakeTimers()
    const view = render(<SubscriptionsPage />, { wrapper })
    await act(async () => { await Promise.resolve() })
    fireEvent.change(screen.getByRole('textbox', { name: 'admin.users.searchUsers' }), { target: { value: 'pending' } })
    view.unmount()
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(usageAPI.searchUsers).not.toHaveBeenCalled()
  })
})

describe('subscription filters, guide, formatting and bulk controls', () => {
  it('applies filter selects and user search, clears the user filter, toggles mobile filters and opens the guide', async () => {
    const user = userEvent.setup()
    const originalWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 })
    try {
      render(<SubscriptionsPage />, { wrapper })
      await screen.findByText('user@example.com')
      const toggle = await screen.findByRole('button', { name: /common\.filters/ })
      await user.click(toggle)
      expect(toggle).toHaveAttribute('aria-expanded', 'true')
      fireEvent(window, new Event('resize'))
      const filterBar = document.querySelector('.filter-bar') as HTMLElement
      const combos = within(filterBar).getAllByRole('combobox')
      await user.click(combos[0]!)
      await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.status.expired' }))
      await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'expired' }))
      await user.click(combos[1]!)
      await user.click(await screen.findByRole('option', { name: 'Standard' }))
      await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ group_id: 3 }))
      await user.click(combos[2]!)
      const platformOptions = await screen.findAllByRole('option')
      await user.click(platformOptions[1]!)
      await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ platform: expect.any(String) }))

      const search = screen.getByRole('textbox', { name: 'admin.users.searchUsers' })
      await user.type(search, 'user')
      expect(await screen.findByRole('button', { name: /user@example\.com/ })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /user@example\.com/ }))
      await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ user_id: 7 }))
      const clearButton = document.querySelector('[data-filter-user-search] button') as HTMLButtonElement
      await user.click(clearButton)
      expect(search).toHaveValue('')

      await user.click(screen.getByTitle('admin.subscriptions.guide.showGuide'))
      expect(screen.getByText('admin.subscriptions.guide.title')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'admin.subscriptions.guide.step1.link' })).toHaveAttribute('href', '/admin/groups')
      await user.click(screen.getByRole('button', { name: 'common.close' }))
      expect(screen.queryByText('admin.subscriptions.guide.title')).not.toBeInTheDocument()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
    }
  })

  it('renders usage windows, statuses, expirations and fallback user labels across row boundaries', async () => {
    const now = Date.now()
    const fullGroup = { ...group, id: 3, five_hour_limit_usd: 5, daily_limit_usd: 10, weekly_limit_usd: 20, monthly_limit_usd: 30 }
    const rich = {
      ...row, id: 10, group: fullGroup, status: 'active',
      five_hour_usage_usd: 4.8, daily_usage_usd: 8, weekly_usage_usd: 5, monthly_usage_usd: 10,
      five_hour_window_start: new Date(now - 30 * 60 * 1000).toISOString(),
      daily_window_start: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      weekly_window_start: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
      monthly_window_start: null,
      starts_at: new Date(now - 60 * 60 * 1000).toISOString(), expires_at: new Date(now + 5 * 60 * 60 * 1000).toISOString(),
    }
    const soon = { ...row, id: 11, user: null, user_id: 99, status: 'expired', group: { ...group, daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null }, expires_at: new Date(now + 2 * 60 * 60 * 1000 + 15 * 60 * 1000).toISOString(), starts_at: null }
    const minutes = { ...row, id: 12, status: 'revoked', group: null, expires_at: new Date(now + 20 * 60 * 1000).toISOString(), daily_window_start: null }
    const past = { ...row, id: 13, status: 'suspended', group: { ...group, daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: 5 }, expires_at: new Date(now - 1000).toISOString(), five_hour_usage_usd: 0, five_hour_window_start: null }
    const days = { ...row, id: 14, status: 'expired', group: { ...group, daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null }, expires_at: new Date(now + 3 * 86400000).toISOString(), starts_at: null }
    const noExpiry = { ...row, id: 15, status: 'revoked', group: null, expires_at: null }
    subscriptionsAPI.list.mockResolvedValue({ items: [rich, soon, minutes, past, days, noExpiry], total: 6, page: 1, page_size: 20, pages: 1 })
    render(<SubscriptionsPage />, { wrapper })
    await screen.findAllByText('user@example.com')
    expect(screen.getAllByText(/\$5\.00/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('admin.subscriptions.unlimited').length).toBe(4)
    expect(screen.getAllByText('admin.subscriptions.resetInDaysHours').length).toBe(1)
    expect(screen.getAllByText('admin.subscriptions.resetInHoursMinutes').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('admin.subscriptions.quotaEndsInHoursMinutes')).toBeInTheDocument()
    expect(screen.getByText('admin.subscriptions.daysRemaining')).toBeInTheDocument()
    expect(screen.getAllByText('admin.subscriptions.hoursMinutesRemaining')).toHaveLength(2)
    expect(screen.getAllByText('admin.subscriptions.minutesRemaining')).toHaveLength(1)
    expect(screen.getByText('User #99')).toBeInTheDocument()
    expect(screen.getAllByText('admin.subscriptions.noExpiration').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('admin.subscriptions.windowNotActive').length).toBeGreaterThanOrEqual(1)
  })

  it('validates and submits single assignment, absolute and window adjustments, and reports action failures', async () => {
    const user = userEvent.setup()
    const first = render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'admin.subscriptions.assignSubscription' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.subscriptions.assignSubscription' })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.pleaseSelectUser')
    await searchAndSelectAssignUser(user)
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.pleaseSelectGroup')
    await chooseGroup(user)
    await user.click(within(dialog).getByRole('button', { name: 'admin.subscriptions.assign' }))
    await waitFor(() => expect(subscriptionsAPI.assign).toHaveBeenCalledExactlyOnceWith({ user_id: 7, group_id: 3, validity_days: 30 }))
    expect(toast).toHaveBeenCalledWith('success', 'admin.subscriptions.subscriptionAssigned')
    first.unmount()

    const second = render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    await user.click(screen.getByRole('combobox', { name: 'admin.subscriptions.form.adjustMode' }))
    await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.expiryModeAbsolute' }))
    fireEvent.change(screen.getByLabelText('admin.subscriptions.form.expiresAt'), { target: { value: '' } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.expiresAtRequired')
    fireEvent.change(screen.getByLabelText('admin.subscriptions.form.expiresAt'), { target: { value: '2000-01-01T00:00:00' } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.expiresAtMustBeFuture')
    fireEvent.change(screen.getByLabelText('admin.subscriptions.form.expiresAt'), { target: { value: '2099-01-01T00:00:00' } })
    await act(async () => { fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!) })
    await waitFor(() => expect(subscriptionsAPI.extend).toHaveBeenCalledWith(1, { expires_at: new Date('2099-01-01T00:00:00').toISOString() }))
    second.unmount()

    subscriptionsAPI.extend.mockRejectedValueOnce({ response: { data: { detail: 'adjust denied' } } })
    const third = render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    await user.click(screen.getByRole('combobox', { name: 'admin.subscriptions.form.adjustMode' }))
    await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.expiryModeWindows' }))
    await waitFor(() => expect(screen.getByLabelText('admin.subscriptions.form.dailyReset')).toBeInTheDocument())
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.resetTimeRequired')
    fireEvent.change(screen.getByLabelText('admin.subscriptions.form.dailyReset'), { target: { value: '2028-01-01T00:00:00' } })
    await act(async () => { fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!) })
    await waitFor(() => expect(subscriptionsAPI.extend).toHaveBeenLastCalledWith(1, { daily_reset_at: new Date('2028-01-01T00:00:00').toISOString() }))
    expect(toast).toHaveBeenCalledWith('error', 'adjust denied')
    third.unmount()
  })

  it('handles revoke/restore outcomes, reset-quota validation and bulk extend dialogs', async () => {
    subscriptionsAPI.list.mockResolvedValue({ items: [row, { ...secondRow, status: 'revoked' }], total: 2, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('second@example.com')
    await user.click(within(record('user@example.com')).getByRole('button', { name: 'admin.subscriptions.revoke' }))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.subscriptions.revokeSubscription' })).getByRole('button', { name: 'admin.subscriptions.revoke' }))
    await waitFor(() => expect(subscriptionsAPI.revoke).toHaveBeenCalledExactlyOnceWith(1))
    expect(toast).toHaveBeenCalledWith('success', 'admin.subscriptions.subscriptionRevoked')

    subscriptionsAPI.restore.mockRejectedValueOnce(new Error('restore offline'))
    await user.click(within(record('second@example.com')).getByRole('button', { name: 'admin.subscriptions.restore' }))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.subscriptions.restoreSubscription' })).getByRole('button', { name: 'admin.subscriptions.restore' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.failedToRestore'))

    await user.click(within(record('user@example.com')).getByRole('button', { name: 'admin.subscriptions.resetQuota' }))
    const resetDialog = await screen.findByRole('dialog', { name: 'admin.subscriptions.resetQuotaTitle' })
    await waitFor(() => expect(within(resetDialog).getByRole('checkbox', { name: 'admin.subscriptions.daily' })).toBeChecked())
    await user.click(within(resetDialog).getByRole('checkbox', { name: 'admin.subscriptions.daily' }))
    fireEvent.submit(document.querySelector<HTMLFormElement>('#reset-quota-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.selectResetWindow')
    await user.click(within(resetDialog).getByRole('checkbox', { name: 'admin.subscriptions.daily' }))
    await act(async () => { fireEvent.submit(document.querySelector<HTMLFormElement>('#reset-quota-form')!) })
    await waitFor(() => expect(subscriptionsAPI.resetQuota).toHaveBeenCalledExactlyOnceWith(1, { five_hour: false, daily: true, weekly: false, monthly: false }))
    expect(toast).toHaveBeenCalledWith('success', 'admin.subscriptions.quotaResetSuccess')

    const checks = screen.getAllByRole('checkbox', { name: 'admin.subscriptions.bulk.selectSubscription' })
    await user.click(checks[0]!)
    await user.click(screen.getByRole('button', { name: /admin\.subscriptions\.bulk\.extend/ }))
    const bulkDialog = await screen.findByRole('dialog', { name: /extend/ })
    fireEvent.change(within(bulkDialog).getByRole('spinbutton'), { target: { value: '45' } })
    await user.click(within(bulkDialog).getByRole('button', { name: 'admin.subscriptions.bulk.confirm' }))
    await waitFor(() => expect(subscriptionsAPI.bulkAction).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'extend', days: 45, subscription_ids: [1] }), expect.any(String)))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('success', 'Bulk subscription action completed'))
  })

  it('clears selection on sort and pagination, removes batch users and runs bulk quota resets', async () => {
    subscriptionsAPI.list.mockResolvedValue({ items: [row, secondRow], total: 45, page: 1, page_size: 20, pages: 3 })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    const checks = () => screen.getAllByRole('checkbox', { name: 'admin.subscriptions.bulk.selectSubscription' })
    await user.click(checks()[0]!)
    const bulkBar = document.querySelector('[data-test="subscription-bulk-actions"]')!
    expect(bulkBar).toHaveTextContent('admin.subscriptions.bulk.selected')
    expect(bulkBar.closest('.table-page-query')?.lastElementChild).toHaveClass('table-page-bulk')
    const statusHeader = screen.getByRole('columnheader', { name: 'Status' })
    await user.click(statusHeader)
    await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ sort_by: 'status' }))
    expect(document.querySelector('[data-test="subscription-bulk-actions"]')).toBeNull()

    await user.click(checks()[0]!)
    await user.click(screen.getAllByRole('button', { name: 'Go to page 2' })[0]!)
    await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[0]).toBe(2))
    expect(document.querySelector('[data-test="subscription-bulk-actions"]')).toBeNull()

    await user.click(checks()[0]!)
    await user.click(screen.getByRole('button', { name: /admin\.subscriptions\.bulk\.reset_quota/ }))
    const bulkDialog = await screen.findByRole('dialog', { name: /reset_quota/ })
    await user.click(within(bulkDialog).getByRole('checkbox', { name: 'admin.subscriptions.daily' }))
    await user.click(within(bulkDialog).getByRole('button', { name: 'admin.subscriptions.bulk.confirm' }))
    await waitFor(() => expect(subscriptionsAPI.bulkAction).toHaveBeenLastCalledWith(expect.objectContaining({
      action: 'reset_quota', subscription_ids: [1], five_hour: true, daily: false, weekly: true, monthly: true,
    }), expect.any(String)))
    await waitFor(() => expect(within(bulkDialog).getByRole('button', { name: 'common.close' })).toBeEnabled())
    await user.click(within(bulkDialog).getByRole('button', { name: 'common.close' }))

    await user.click(screen.getByRole('button', { name: 'admin.subscriptions.assignSubscription' }))
    const assignDialog = await screen.findByRole('dialog', { name: 'admin.subscriptions.assignSubscription' })
    await user.click(within(assignDialog).getByRole('checkbox'))
    const input = within(assignDialog).getByPlaceholderText('admin.usage.searchUserPlaceholder')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'user' } })
    await user.click(await within(assignDialog).findByRole('button', { name: /user@example\.com/ }))
    await waitFor(() => expect(assignDialog.querySelector('[data-test="assign-users"]')).not.toBeNull())
    const removeButton = within(assignDialog).getByRole('button', { name: 'admin.subscriptions.batchAssign.removeUser' })
    await user.click(removeButton)
    expect(assignDialog.querySelector('[data-test="assign-users"]')).toBeNull()
  })

  async function openAdjust(overrides: Record<string, unknown> = {}) {
    const planGroup = { ...group, five_hour_limit_usd: null, daily_limit_usd: 15, weekly_limit_usd: 75, monthly_limit_usd: 250 }
    subscriptionsAPI.list.mockResolvedValue({ items: [{ ...row, group: planGroup, ...overrides }], total: 1, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    await user.click(screen.getByRole('combobox', { name: 'admin.subscriptions.form.adjustMode' }))
    await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.expiryModeWindows' }))
    return user
  }
  const pad = (value: number) => String(value).padStart(2, '0')
  const toLocal = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`

  // Boundary: only windows configured by the plan are offered, capped by the subscription expiry.
  // Boundary: a plan with no quota windows offers no reset-time fields or write.
  it('reports a plan without any configurable reset time', async () => {
    await openAdjust({ group: { ...group, daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null } })
    expect(screen.getByText('admin.subscriptions.extendNoQuotaWindows')).toBeVisible()
    for (const window of ['daily', 'weekly', 'monthly', 'fiveHour']) expect(document.querySelector(`[aria-label="admin.subscriptions.form.${window}Reset"]`)).toBeNull()
    expect(subscriptionsAPI.extend).not.toHaveBeenCalled()
  })

  it('offers only the reset times the plan configures', async () => {
    await openAdjust()
    expect(document.querySelector('[aria-label="admin.subscriptions.form.fiveHourReset"]')).toBeNull()
    for (const window of ['daily', 'weekly', 'monthly']) expect(document.querySelector(`[aria-label="admin.subscriptions.form.${window}Reset"]`)).not.toBeNull()
    expect(document.querySelector('[aria-label="admin.subscriptions.form.weeklyReset"]')).toHaveAttribute('max')
  })

  // Boundary: a reset time at or beyond the subscription expiry is refused without writing.
  it('refuses a reset time beyond the subscription expiry', async () => {
    const user = await openAdjust({ expires_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString() })
    const beyond = new Date(Date.now() + 300 * 24 * 60 * 60 * 1000)
    fireEvent.change(document.querySelector('[aria-label="admin.subscriptions.form.weeklyReset"]')!, { target: { value: toLocal(beyond) } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.resetAfterExpiry')
    expect(subscriptionsAPI.extend).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(user).toBeDefined()
  })

  // Success: configured windows pre-fill only future reset anchors; stale/past anchors stay empty.
  it('pre-fills the reset time each configured window already has', async () => {
    const dailyReset = new Date(Date.now() + 6 * 60 * 60 * 1000); dailyReset.setMilliseconds(0)
    const monthlyReset = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000); monthlyReset.setMilliseconds(0)
    subscriptionsAPI.getProgress.mockResolvedValue({
      daily: { resets_at: dailyReset.toISOString() }, weekly: null, monthly: { resets_at: monthlyReset.toISOString() }, five_hour: null,
    })
    await openAdjust()
    const daily = document.querySelector<HTMLInputElement>('[aria-label="admin.subscriptions.form.dailyReset"]')!
    const monthly = document.querySelector<HTMLInputElement>('[aria-label="admin.subscriptions.form.monthlyReset"]')!
    const weekly = document.querySelector<HTMLInputElement>('[aria-label="admin.subscriptions.form.weeklyReset"]')!
    expect(new Date(daily.value).getTime()).toBe(dailyReset.getTime())
    expect(new Date(monthly.value).getTime()).toBe(monthlyReset.getTime())
    expect(weekly.value).toBe('')
  })

  // Cancellation: unfilled reset times are not sent in the adjustment request.
  it('keeps unfilled reset times untouched', async () => {
    await openAdjust()
    const monthlyReset = new Date(Date.now() + 5 * 60 * 60 * 1000); monthlyReset.setMilliseconds(0)
    fireEvent.change(document.querySelector('[aria-label="admin.subscriptions.form.monthlyReset"]')!, { target: { value: toLocal(monthlyReset) } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.extend).toHaveBeenCalledExactlyOnceWith(1, { monthly_reset_at: monthlyReset.toISOString() }))
  })

  // Boundary: an unedited anchor beyond expiry or with finer precision is never resubmitted.
  it('preserves unedited reset times even when they are beyond expiry or have finer precision', async () => {
    const dailyReset = new Date(Date.now() + 6 * 60 * 60 * 1000); dailyReset.setMilliseconds(123)
    const monthlyReset = new Date(Date.now() + 300 * 24 * 60 * 60 * 1000)
    subscriptionsAPI.getProgress.mockResolvedValue({ daily: { resets_at: dailyReset.toISOString() }, monthly: { resets_at: monthlyReset.toISOString() } })
    await openAdjust()
    const weeklyReset = new Date(Date.now() + 3 * 60 * 60 * 1000); weeklyReset.setMilliseconds(0)
    fireEvent.change(document.querySelector('[aria-label="admin.subscriptions.form.weeklyReset"]')!, { target: { value: toLocal(weeklyReset) } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.extend).toHaveBeenCalledExactlyOnceWith(1, { weekly_reset_at: weeklyReset.toISOString() }))
    expect(toast).not.toHaveBeenCalledWith('error', expect.anything())
  })

  // Failure boundary: unknown or unsupported server timezones defer daily midnight validation to the API.
  it.each([undefined, 'unsupported/timezone'])('defers daily midnight validation to the API when server timezone is %s', async timezone => {
    publicSettings.server_timezone = timezone
    await openAdjust()
    const reset = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    reset.setUTCHours(18, 15, 0, 0)
    fireEvent.change(document.querySelector('[aria-label="admin.subscriptions.form.dailyReset"]')!, { target: { value: toLocal(reset) } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.extend).toHaveBeenCalledExactlyOnceWith(1, { daily_reset_at: reset.toISOString() }))
    expect(toast).not.toHaveBeenCalledWith('error', expect.anything())
  })

  // Side effect: each adjustment direction submits only its own fields.
  it('keeps each adjustment direction from sending hidden fields', async () => {
    const user = await openAdjust()
    await user.click(screen.getByRole('combobox', { name: 'admin.subscriptions.form.adjustMode' }))
    await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.expiryModeDays' }))
    fireEvent.change(document.querySelector<HTMLInputElement>('[data-test="extend-days"]')!, { target: { value: '5' } })
    await user.click(screen.getByRole('combobox', { name: 'admin.subscriptions.form.adjustMode' }))
    await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.expiryModeWindows' }))
    expect(document.querySelector('[data-test="extend-days"]')).toBeNull()
    const weeklyReset = new Date(Date.now() + 3 * 60 * 60 * 1000); weeklyReset.setMilliseconds(0)
    fireEvent.change(document.querySelector('[aria-label="admin.subscriptions.form.weeklyReset"]')!, { target: { value: toLocal(weeklyReset) } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#extend-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.extend).toHaveBeenCalledExactlyOnceWith(1, { weekly_reset_at: weeklyReset.toISOString() }))
  })

  // Cancellation: filter user search debounces, selects a user and clears the active filter.
  it('debounces filter user search, selects a user and clears the active filter', async () => {
    usageAPI.searchUsers.mockResolvedValue([row.user])
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    const input = screen.getByPlaceholderText('admin.users.searchUsersShort')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '  user  ' } })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)) })
    expect(usageAPI.searchUsers).not.toHaveBeenCalled()
    await waitFor(() => expect(usageAPI.searchUsers).toHaveBeenCalledWith('user'), { timeout: 1500 })
    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-filter-user-search] button')).find(button => button.textContent?.includes('user@example.com'))!
    await act(async () => { fireEvent.click(option); await Promise.resolve() })
    await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ user_id: 7 }))
    expect(input).toHaveValue('user@example.com')
    const clear = document.querySelector<HTMLButtonElement>('[data-filter-user-search] button')!
    await act(async () => { fireEvent.click(clear); await Promise.resolve() })
    expect(input).toHaveValue('')
    await act(async () => { fireEvent.click(screen.getByTitle('common.refresh')); await Promise.resolve() })
    await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]?.user_id).toBeUndefined())
  })

  // Bulk selection: obsolete list responses are ignored and selections outside the visible rows are dropped.
  it('ignores an obsolete subscription list response without dropping the visible selection filter', async () => {
    let resolveFirst!: (value: unknown) => void
    let resolveSecond!: (value: unknown) => void
    const first = new Promise(resolve => { resolveFirst = resolve })
    const second = new Promise(resolve => { resolveSecond = resolve })
    subscriptionsAPI.list.mockReset()
    subscriptionsAPI.list.mockResolvedValueOnce({ items: [row, secondRow], total: 2, page: 1, page_size: 20, pages: 1 })
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second)
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getAllByRole('checkbox', { name: 'admin.subscriptions.bulk.selectSubscription' })[0]!)
    expect(document.querySelector('[data-test="subscription-bulk-actions"]')).not.toBeNull()
    const refresh = screen.getByTitle('common.refresh')
    await user.click(refresh)
    await waitFor(() => expect(subscriptionsAPI.list).toHaveBeenCalledTimes(2))
    await user.click(refresh)
    await waitFor(() => expect(subscriptionsAPI.list).toHaveBeenCalledTimes(3))
    expect(subscriptionsAPI.list.mock.calls[1]?.[3]?.signal.aborted).toBe(true)
    resolveSecond({ items: [secondRow], total: 1, page: 1, page_size: 20, pages: 1 })
    await waitFor(() => expect(screen.queryByText('user@example.com')).not.toBeInTheDocument())
    expect(await screen.findByText('second@example.com')).toBeInTheDocument()
    expect(document.querySelector('[data-test="subscription-bulk-actions"]')).toBeNull()
    resolveFirst({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(screen.getByText('second@example.com')).toBeInTheDocument()
    expect(screen.queryByText('user@example.com')).not.toBeInTheDocument()
    expect(toast).not.toHaveBeenCalledWith('error', expect.anything())
  })

  // Status gating: revoking only disables operations whose target status set is empty.
  it('disables operations that do not apply to the selected status', async () => {
    const revoked = { ...row, id: 3, status: 'revoked', user: { ...row.user, id: 9, email: 'revoked@example.com' } }
    subscriptionsAPI.list.mockResolvedValue({ items: [revoked], total: 1, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('revoked@example.com')
    await user.click(screen.getAllByRole('checkbox', { name: 'admin.subscriptions.bulk.selectSubscription' })[0]!)
    for (const action of ['extend', 'reset_quota', 'revoke']) {
      expect(screen.getByRole('button', { name: new RegExp(`admin\\.subscriptions\\.bulk\\.${action}`) })).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: /admin\.subscriptions\.bulk\.restore/ })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /admin\.subscriptions\.bulk\.restore/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'admin.subscriptions.bulk.confirm' })).toBeEnabled()
  })

  // Filtering clears the selection as well as pagination and sorting.
  it('clears selection when filters change', async () => {
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getAllByRole('checkbox', { name: 'admin.subscriptions.bulk.selectSubscription' })[0]!)
    expect(document.querySelector('[data-test="subscription-bulk-actions"]')).not.toBeNull()
    const filterBar = document.querySelector('.filter-bar') as HTMLElement
    await user.click(within(filterBar).getAllByRole('combobox')[0]!)
    await user.click(await screen.findByRole('option', { name: 'admin.subscriptions.status.expired' }))
    await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'expired' }))
    expect(document.querySelector('[data-test="subscription-bulk-actions"]')).toBeNull()
  })

  // Assignment search: current users are queried, trimmed and selected without using deleted-user history search.
  it('searches current users when assigning a subscription', async () => {
    usageAPI.searchUsers.mockResolvedValue([{ id: 14, email: 'deleted@example.com', deleted: true }])
    usersAPI.list.mockResolvedValue({ items: [row.user], total: 1, page: 1, page_size: 30, pages: 1 })
    const user = await openAssign()
    const search = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: '  example.com  ' } })
    await waitFor(() => expect(usersAPI.list).toHaveBeenCalledWith(1, 30, { search: 'example.com', sort_by: 'email', sort_order: 'asc' }), { timeout: 1500 })
    expect(usageAPI.searchUsers).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: /user@example.com/ })).toBeInTheDocument()
    expect(screen.queryByText(/deleted@example.com/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /user@example.com/ }))
    expect(search).toHaveValue('user@example.com')
  })

  // Assignment cancellation: editing the selected user's email clears the selection immediately.
  it.each(['another', ''])('clears the assignment user immediately when input changes to %j', async keyword => {
    const user = await openAssign()
    await searchAndSelectAssignUser(user)
    await chooseGroup(user)
    const search = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: keyword } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    expect(toast).toHaveBeenCalledWith('error', 'admin.subscriptions.pleaseSelectUser')
    expect(subscriptionsAPI.assign).not.toHaveBeenCalled()
    usersAPI.list.mockResolvedValue({ items: [secondRow.user], total: 1, page: 1, page_size: 30, pages: 1 })
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: 'second' } })
    await user.click(await screen.findByRole('button', { name: /second@example.com/ }))
    fireEvent.submit(document.querySelector<HTMLFormElement>('#assign-subscription-form')!)
    await waitFor(() => expect(subscriptionsAPI.assign).toHaveBeenCalledExactlyOnceWith({ user_id: 8, group_id: 3, validity_days: 30 }))
  })

  // History filter: deleted users returned by usage search stay selectable.
  it('keeps deleted users available when filtering subscription history', async () => {
    usageAPI.searchUsers.mockResolvedValue([{ id: 14, email: 'deleted@example.com', deleted: true }])
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    const input = screen.getByPlaceholderText('admin.users.searchUsersShort')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'deleted' } })
    await waitFor(() => expect(usageAPI.searchUsers).toHaveBeenCalledWith('deleted'), { timeout: 1500 })
    expect(usersAPI.list).not.toHaveBeenCalled()
    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-filter-user-search] button')).find(button => button.textContent?.includes('deleted@example.com'))!
    fireEvent.click(option)
    await waitFor(() => expect(subscriptionsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ user_id: 14 }))
  })

  // User links: the email links to that user's filtered usage records.
  it('renders the user email as a link to that user filtered usage records', async () => {
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    const link = screen.getByRole('link', { name: 'user@example.com' })
    expect(link).toHaveAttribute('href', '/admin/usage?user_id=7')
  })

  // Username mode fallback: a missing username uses the user ID for the same filtered usage link.
  it('uses the user ID label for the usage link when username mode has no username', async () => {
    localStorage.setItem('subscription-user-column-mode', 'username')
    subscriptionsAPI.list.mockResolvedValue({
      items: [{ ...row, id: 9, user_id: 42, user: { id: 42, email: 'reader@example.com', username: '' } }],
      total: 1, page: 1, page_size: 20, pages: 1,
    })
    render(<SubscriptionsPage />, { wrapper })
    const link = await screen.findByRole('link', { name: 'User #42' })
    expect(link).toHaveAttribute('href', '/admin/usage?user_id=42')
  })
})
