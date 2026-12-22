import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SubscriptionsPage from '../SubscriptionsPage'
import { formatDateTimeToMinute } from '@/utils/format'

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
const group = { id: 3, name: 'Standard', platform: 'anthropic', subscription_type: 'subscription', status: 'active', rate_multiplier: 1, daily_limit_usd: 15, weekly_limit_usd: 75, monthly_limit_usd: 250, five_hour_limit_usd: null }
const row = { id: 1, user_id: 7, user: { id: 7, email: 'user@example.com', username: 'tester' }, group: { ...group, id: undefined }, group_id: 3, status: 'active', daily_usage_usd: 2, weekly_usage_usd: 0, monthly_usage_usd: 0, five_hour_usage_usd: 0, expires_at: '2099-01-01T00:00:00Z', created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  publicSettings.server_timezone = 'UTC'
  subscriptionsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  subscriptionsAPI.getById.mockResolvedValue({ ...row, group })
  subscriptionsAPI.getProgress.mockResolvedValue({ five_hour: null, daily: null, weekly: null, monthly: null })
  subscriptionsAPI.extend.mockResolvedValue(row)
  groupsAPI.getAllIncludingInactive.mockResolvedValue([group])
  usersAPI.list.mockResolvedValue({ items: [row.user], total: 1, page: 1, page_size: 30, pages: 1 })
  usageAPI.searchUsers.mockResolvedValue([row.user])
})

describe('subscription adjust and reset dialogs', () => {
  it('falls back to all quota windows when progress loading fails', async () => {
    subscriptionsAPI.getProgress.mockRejectedValueOnce(new Error('progress unavailable'))
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    await waitFor(() => expect(subscriptionsAPI.getProgress).toHaveBeenCalledWith(1))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'admin.subscriptions.form.adjustMode' }))
    fireEvent.click(await screen.findByRole('option', { name: 'admin.subscriptions.expiryModeWindows' }))
    expect(await screen.findByLabelText('admin.subscriptions.form.dailyReset')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.subscriptions.form.monthlyReset')).toBeInTheDocument()
  })

  it('maps plan and subscription group options and marks expiring and expired subscriptions', async () => {
    const now = Date.now()
    const soonAt = new Date(now + 3 * 86400000).toISOString()
    const laterAt = new Date(now + 10 * 86400000).toISOString()
    const expiredAt = new Date(now - 86400000).toISOString()
    groupsAPI.getAllIncludingInactive.mockResolvedValue([
      { id: 1, name: 'Monthly', subscription_type: 'subscription', status: 'active', description: 'desc', platform: 'openai', rate_multiplier: 1.2 },
      { id: 2, name: 'One-time', subscription_type: 'one_time', status: 'active' },
      { id: 3, name: 'Disabled', subscription_type: 'subscription', status: 'disabled' },
    ])
    const rows = [
      { ...row, id: 1, user: { ...row.user, email: 'soon@example.com' }, expires_at: soonAt },
      { ...row, id: 2, user: { ...row.user, email: 'later@example.com' }, expires_at: laterAt },
      { ...row, id: 3, user: { ...row.user, email: 'expired@example.com' }, expires_at: expiredAt },
    ]
    subscriptionsAPI.list.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('soon@example.com')

    const filterCombos = () => Array.from(document.querySelectorAll<HTMLElement>('.filter-bar [role="combobox"]'))
    await user.click(filterCombos()[1]!)
    const groupList = await screen.findByRole('listbox')
    await within(groupList).findByRole('option', { name: 'Disabled' })
    expect(within(groupList).getAllByRole('option').map(option => option.querySelector('.select-option-label')?.textContent?.trim())).toEqual([
      'admin.subscriptions.allGroups', 'Monthly', 'One-time', 'Disabled',
    ])
    await user.click(filterCombos()[1]!)

    const rowFor = (email: string) => screen.getByText(email).closest('tr') as HTMLElement
    expect(within(rowFor('soon@example.com')).getByText(formatDateTimeToMinute(soonAt))).toHaveClass('text-orange-600')
    expect(within(rowFor('later@example.com')).getByText(formatDateTimeToMinute(laterAt))).not.toHaveClass('text-orange-600')
    expect(within(rowFor('expired@example.com')).getByText(formatDateTimeToMinute(expiredAt))).not.toHaveClass('text-orange-600')
    expect(within(rowFor('soon@example.com')).getByText('admin.subscriptions.daysRemaining')).toBeInTheDocument()
    expect(within(rowFor('later@example.com')).getByText('admin.subscriptions.daysRemaining')).toBeInTheDocument()
    expect(within(rowFor('expired@example.com')).queryByText('admin.subscriptions.daysRemaining')).toBeNull()

    await user.click(rowFor('soon@example.com').querySelector<HTMLButtonElement>('[data-test="adjust-subscription"]')!)
    const adjustDialog = await screen.findByRole('dialog')
    expect(adjustDialog).toHaveTextContent(/admin\.subscriptions\.remainingDays:\s*3/)
    await user.click(within(adjustDialog).getByRole('button', { name: 'common.cancel' }))

    await user.click(screen.getByRole('button', { name: 'admin.subscriptions.assignSubscription' }))
    const assignDialog = await screen.findByRole('dialog')
    await user.click(within(assignDialog).getByRole('combobox', { name: 'admin.subscriptions.selectGroup' }))
    const groupOptions = await screen.findByRole('listbox')
    await waitFor(() => expect(within(groupOptions).getAllByRole('option')).toHaveLength(1))
    expect(within(groupOptions).getByRole('option', { name: /Monthly/ })).toBeInTheDocument()
    expect(within(groupOptions).queryByRole('option', { name: /One-time/ })).toBeNull()
    expect(within(groupOptions).queryByRole('option', { name: /Disabled/ })).toBeNull()
  })

  it('formats reset times and daily usage windows across quota configurations', async () => {
    const now = Date.now()
    const dailyOnly = { ...group, five_hour_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, daily_limit_usd: 15 }
    const allLimits = { ...group, five_hour_limit_usd: 5, daily_limit_usd: 15, weekly_limit_usd: 75, monthly_limit_usd: 250 }
    const windowsRow = {
      ...row, id: 10, user: { ...row.user, email: 'windows@example.com' }, group: allLimits, starts_at: null,
      expires_at: new Date(now + 30 * 86400000).toISOString(),
      five_hour_window_start: new Date(now - 5 * 3600000 + 20 * 60000).toISOString(),
      daily_window_start: new Date(now - 2 * 3600000).toISOString(),
      weekly_window_start: new Date(now - 86400000).toISOString(),
      monthly_window_start: new Date(now - 86400000).toISOString(),
    }
    const badDateRow = {
      ...row, id: 11, user: { ...row.user, email: 'bad@example.com' }, group: dailyOnly, starts_at: null, expires_at: null,
      daily_window_start: 'bad-date',
    }
    const oneTimeMinutes = {
      ...row, id: 12, user: { ...row.user, email: 'minutes@example.com' }, group: dailyOnly,
      starts_at: new Date(now - 1000).toISOString(), expires_at: new Date(now + 20 * 60000).toISOString(), daily_window_start: new Date(now - 1000).toISOString(),
    }
    const oneTimeHours = {
      ...row, id: 13, user: { ...row.user, email: 'hours@example.com' }, group: dailyOnly,
      starts_at: new Date(now - 3600000).toISOString(), expires_at: new Date(now + 5 * 3600000).toISOString(), daily_window_start: new Date(now - 3600000).toISOString(),
    }
    const oneTimeDays = {
      ...row, id: 14, user: { ...row.user, email: 'days@example.com' }, group: dailyOnly,
      starts_at: new Date(now + 3600000).toISOString(), expires_at: new Date(now + 25 * 3600000).toISOString(), daily_window_start: new Date(now + 3600000).toISOString(),
    }
    const oneTimeExpired = {
      ...row, id: 15, user: { ...row.user, email: 'past@example.com' }, group: dailyOnly,
      starts_at: new Date(now - 7200000).toISOString(), expires_at: new Date(now - 1000).toISOString(), daily_window_start: new Date(now - 7200000).toISOString(),
    }
    const rows = [windowsRow, badDateRow, oneTimeMinutes, oneTimeHours, oneTimeDays, oneTimeExpired]
    subscriptionsAPI.list.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 20, pages: 1 })
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('windows@example.com')
    const rowFor = (email: string) => screen.getByText(email).closest('tr') as HTMLElement

    expect(within(rowFor('windows@example.com')).getByText('admin.subscriptions.resetInMinutes')).toBeInTheDocument()
    expect(within(rowFor('windows@example.com')).getByText('admin.subscriptions.resetInHoursMinutes')).toBeInTheDocument()
    expect(within(rowFor('windows@example.com')).getAllByText('admin.subscriptions.resetInDaysHours')).toHaveLength(2)
    expect(within(rowFor('bad@example.com')).getByText('admin.subscriptions.windowNotActive')).toBeInTheDocument()
    expect(within(rowFor('minutes@example.com')).getByText('admin.subscriptions.quotaEndsInMinutes')).toBeInTheDocument()
    expect(within(rowFor('hours@example.com')).getByText('admin.subscriptions.quotaEndsInHoursMinutes')).toBeInTheDocument()
    expect(within(rowFor('days@example.com')).getByText('admin.subscriptions.quotaEndsInDaysHours')).toBeInTheDocument()
    expect(within(rowFor('past@example.com')).getByText('admin.subscriptions.windowNotActive')).toBeInTheDocument()
  })
})
