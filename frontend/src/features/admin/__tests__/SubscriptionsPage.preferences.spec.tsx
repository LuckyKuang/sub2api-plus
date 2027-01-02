import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SubscriptionsPage from '../SubscriptionsPage'

const subscriptionsAPI = vi.hoisted(() => ({ list: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
vi.mock('@/api/admin/subscriptions', () => ({ default: subscriptionsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
const row = { id: 1, user_id: 7, user: { email: 'user@example.com', username: 'tester' }, group: { name: 'Standard' }, status: 'active', five_hour_usage_usd: 0, daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0, expires_at: '2027-01-01', created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  subscriptionsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
})

describe('subscription column preference requirements', () => {
  it('restores the user display mode and hidden columns', async () => {
    localStorage.setItem('subscription-user-column-mode', 'username')
    localStorage.setItem('subscription-hidden-columns', JSON.stringify(['group', 'usage']))
    render(<SubscriptionsPage />, { wrapper })
    expect(await screen.findByText('tester')).toBeInTheDocument()
    expect(screen.queryByText('Standard')).not.toBeInTheDocument()
    expect(screen.queryByText('Usage 5h / daily / weekly / monthly')).not.toBeInTheDocument()
    expect(screen.queryByText('user@example.com')).not.toBeInTheDocument()
  })

  it('persists mode changes and column toggles while keeping user and actions visible', async () => {
    const user = userEvent.setup()
    render(<SubscriptionsPage />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    await user.click(screen.getByRole('button', { name: 'Username' }))
    expect(localStorage.getItem('subscription-user-column-mode')).toBe('username')
    expect(await screen.findByText('tester')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Columns' })).getByRole('button', { name: 'Group' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('subscription-hidden-columns') || '[]')).toContain('group'))
    expect(screen.queryByText('Standard')).not.toBeInTheDocument()
    expect(screen.getByText('tester')).toBeInTheDocument()
  })

  it('uses defaults for corrupt hidden-column data', async () => {
    localStorage.setItem('subscription-hidden-columns', '{broken')
    render(<SubscriptionsPage />, { wrapper })
    expect(await screen.findByText('Standard')).toBeInTheDocument()
    expect(localStorage.getItem('subscription-hidden-columns')).toBe('[]')
  })
})
