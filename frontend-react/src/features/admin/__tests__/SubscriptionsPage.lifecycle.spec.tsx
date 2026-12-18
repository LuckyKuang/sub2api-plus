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
vi.mock('@/stores/app', () => {
  const state = { showToast: toast, cachedPublicSettings: { server_timezone: 'UTC' } }
  return { useAppStore: Object.assign((selector: (value: typeof state) => unknown) => selector(state), { getState: () => state }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))
vi.mock('@/components/common/DateTimePicker', () => ({ DateTimePicker: ({ value, onChange, 'aria-label': label }: { value: string; onChange: (value: string) => void; 'aria-label': string }) => <input aria-label={label} value={value} onChange={event => onChange(event.target.value)} /> }))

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
  // Vue contract: user, group and integer validity are required before any assignment write.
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

  // Vue contract: a negative adjustment is valid only while the resulting expiry remains in the future.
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

  // Vue parity: a daily reset must be midnight in the server timezone, not the browser timezone.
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
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'temporary failure'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(subscriptionsAPI.bulkAction).toHaveBeenCalledTimes(2))
    const first = subscriptionsAPI.bulkAction.mock.calls[0]!
    const retry = subscriptionsAPI.bulkAction.mock.calls[1]!
    expect(first[0]).toEqual({ subscription_ids: [1, 2], action: 'revoke', five_hour: true, daily: true, weekly: true, monthly: true })
    expect(retry[0]).toEqual(first[0])
    expect(retry[1]).toBe(first[1])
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
    expect(screen.getByText('admin.redeem.userPrefix')).toBeInTheDocument()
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
    await user.click(within(bulkDialog).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(subscriptionsAPI.bulkAction).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'extend', days: 45, subscription_ids: [1] }), expect.any(String)))
    expect(toast).toHaveBeenCalledWith('success', 'Bulk subscription action completed')
  })

  it('clears selection on sort and pagination, removes batch users and runs bulk quota resets', async () => {
    subscriptionsAPI.list.mockResolvedValue({ items: [row, secondRow], total: 45, page: 1, page_size: 20, pages: 3 })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    const checks = () => screen.getAllByRole('checkbox', { name: 'admin.subscriptions.bulk.selectSubscription' })
    await user.click(checks()[0]!)
    expect(document.querySelector('[data-test="subscription-bulk-actions"]')).toHaveTextContent('admin.subscriptions.bulk.selected')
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
    await user.click(within(bulkDialog).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(subscriptionsAPI.bulkAction).toHaveBeenLastCalledWith(expect.objectContaining({
      action: 'reset_quota', subscription_ids: [1], five_hour: true, daily: false, weekly: true, monthly: true,
    }), expect.any(String)))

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
})
