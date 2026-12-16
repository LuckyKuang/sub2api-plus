import { createElement, type ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountsPage from '@/features/admin/AccountsPage'

const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getExportRequirements: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const proxiesAPI = vi.hoisted(() => ({ getAll: vi.fn() }))
const tlsAPI = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/proxies', () => ({ default: proxiesAPI }))
vi.mock('@/api/admin/tlsFingerprintProfile', () => ({ default: tlsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
const authState = vi.hoisted(() => ({
  user: { id: 99, role: 'admin' },
  token: 'test-token',
  isAuthenticated: true,
  isAdmin: true,
  isSimpleMode: false,
  runMode: 'standard'
}))
const appState = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
  showWarning: vi.fn(),
  showToast: vi.fn()
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: typeof authState) => unknown) => selector ? selector(authState) : authState,
    { getState: () => authState, subscribe: () => () => undefined }
  )
}))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined }
  )
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return createElement(QueryClientProvider, { client }, children)
}
const row = { id: 1, name: 'Primary', platform: 'openai', type: 'apikey', status: 'active', schedulable: true, priority: 0, rate_multiplier: 1.5, group_ids: [], notes: 'Keep me', created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear()
  accountsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  accountsAPI.getExportRequirements.mockResolvedValue({ step_up_required: false })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  proxiesAPI.getAll.mockResolvedValue([])
  tlsAPI.list.mockResolvedValue([])
})

const mount = () => render(createElement(AccountsPage), { wrapper })

// Success: server sorting uses a cancellable request. Explicitly hidden is preserved;
// older storage migrates scheduler score without changing priority.
describe('admin AccountsView priority column preferences', () => {
  it('shows priority as a sortable column for fresh preferences', async () => {
    mount()
    await screen.findByText('Primary')
    const user = userEvent.setup()
    const priority = () => within(screen.getByRole('columnheader', { name: 'admin.accounts.columns.priority' })).getByText('admin.accounts.columns.priority')
    expect(priority()).toBeVisible()
    await user.click(priority())
    await screen.findByText('Primary')
    await user.click(priority())
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ sort_by: 'priority', sort_order: 'desc' }), expect.objectContaining({ signal: expect.any(AbortSignal) })))
  })
  it('preserves an existing preference that explicitly hides priority', async () => {
    localStorage.setItem('account-hidden-columns','["priority","today_stats"]')
    localStorage.setItem('account-hidden-columns-version','scheduler-score-hidden-by-default')
    mount()
    await screen.findByText('Primary')
    expect(screen.queryByRole('columnheader', { name: 'admin.accounts.columns.priority' })).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('account-hidden-columns')!)).toEqual(['priority','today_stats'])
  })
  it('keeps priority visible while migrating older saved preferences', async () => {
    localStorage.setItem('account-hidden-columns','["today_stats"]')
    mount()
    await screen.findByText('Primary')
    expect(screen.getByRole('columnheader', { name: 'admin.accounts.columns.priority' })).toBeVisible()
    expect(JSON.parse(localStorage.getItem('account-hidden-columns')!)).toEqual(['today_stats','scheduler_score'])
  })
})
