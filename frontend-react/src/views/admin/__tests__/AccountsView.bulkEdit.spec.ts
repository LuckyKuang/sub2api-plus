import { createElement, type ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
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
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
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
    expect(await screen.findByRole('button', { name: 'Apply to all filtered accounts' })).toBeEnabled()
    expect(accountsAPI.list).toHaveBeenCalledTimes(1)
  })
  it('renders the created_at column by default', async () => {
    mount()
    await screen.findByText('Primary')
    expect(document.querySelector('td[data-field="created_at"]')).toHaveTextContent('2026')
  })
})
