import { createElement, type ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountsPage from '@/features/admin/AccountsPage'

const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getExportRequirements: vi.fn(), bulkUpdate: vi.fn() }))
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
  accountsAPI.bulkUpdate.mockResolvedValue({ success: 1, failed: 0 })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  proxiesAPI.getAll.mockResolvedValue([])
  tlsAPI.list.mockResolvedValue([])
})

const mount = () => render(createElement(AccountsPage), { wrapper })

// Success: late inactive groups resolve without reloading. Empty lookup stays blank.
// Filtered edit must not inherit a selection or write on open. Creation dates are visible.
describe('admin AccountsView bulk edit scope', () => {
  it('renders lite account group IDs when the group catalog arrives without reloading accounts', async () => {
    let finish!: (groups: unknown[]) => void
    groupsAPI.getAllIncludingInactive.mockReturnValue(new Promise(resolve => { finish = resolve }))
    accountsAPI.list.mockResolvedValue({ items: [{ ...row, group_ids: [7] }], total: 1, pages: 1 })
    mount()
    await screen.findByText('Primary')
    expect(document.querySelector('td[data-field="groups"]')).not.toHaveTextContent('7')
    finish([{ id: 7, name: 'First visit inactive group', status: 'inactive' }])
    expect(await screen.findByText('First visit inactive group')).toBeVisible()
    expect(accountsAPI.list).toHaveBeenCalledTimes(1)
  })
  it('opens bulk edit in filtered-results mode from the bulk actions dropdown', async () => {
    mount()
    await screen.findByText('Primary')
    const edit = screen.getByRole('button', { name: 'admin.accounts.bulkEdit.submit' })
    expect(edit.closest('.filter-bar')).toBeNull()
    expect(edit.closest('.layout-section-fixed')).toBeTruthy()
    await userEvent.click(edit)
    const dialog = await screen.findByRole('dialog', { name: 'admin.accounts.bulkEdit.title' })
    expect(within(dialog).getByRole('button', { name: 'admin.accounts.bulkEdit.submit' })).toBeEnabled()
    expect(accountsAPI.list).toHaveBeenCalledTimes(2)
    expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 100, expect.objectContaining({ lite: '1', sort_by: 'name', sort_order: 'asc' }))
    await userEvent.click(within(dialog).getByLabelText('common.status'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'admin.accounts.bulkEdit.submit' }))
    await waitFor(() => expect(accountsAPI.bulkUpdate).toHaveBeenCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ sort_by: 'name', sort_order: 'asc' }),
      status: 'active',
    })))
  })
  it('renders the created_at column by default', async () => {
    mount()
    await screen.findByText('Primary')
    expect(document.querySelector('td[data-field="created_at"]')).toHaveTextContent('2026')
  })
})
