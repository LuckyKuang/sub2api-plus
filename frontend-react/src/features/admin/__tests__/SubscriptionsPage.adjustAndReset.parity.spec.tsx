import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
})
