import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UsersView from '../UsersView'

const usersAPI = vi.hoisted(() => ({ list: vi.fn(), getPlatformQuotas: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAll: vi.fn(), getAllIncludingInactive: vi.fn() }))
const dashboardAPI = vi.hoisted(() => ({ getBatchUsersUsage: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/userAttributes', () => ({ default: { listEnabledDefinitions: async () => [], getBatchUserAttributes: async () => ({ attributes: {} }) } }))
vi.mock('@/api/admin/users', () => ({ default: usersAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/dashboard', () => ({ default: dashboardAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showSuccess: toast, showError: toast }), { getState: () => ({ showToast: toast, showSuccess: toast, showError: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
const row = { id: 1, email: 'user@example.com', username: 'user', role: 'user', status: 'active', balance: 10, concurrency: 2, current_concurrency: 0, created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  usersAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getAll.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  usersAPI.getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
  dashboardAPI.getBatchUsersUsage.mockResolvedValue({ stats: { '1': { today_actual_cost: 1.25, total_actual_cost: 3.5, by_platform: [{ platform: 'openai', today_actual_cost: 1.25, total_actual_cost: 3.5 }] } } })
})

describe('admin user preference requirements', () => {
  it('restores validated sort, filter visibility, filter values and hidden columns', async () => {
    localStorage.setItem('admin-users-table-sort', JSON.stringify({ key: 'email', order: 'asc' }))
    localStorage.setItem('user-visible-filters', JSON.stringify(['role']))
    localStorage.setItem('user-filter-values', JSON.stringify({ role: 'admin', status: 'disabled' }))
    localStorage.setItem('user-hidden-columns', JSON.stringify(['role', 'status', 'balance', 'concurrency', 'created']))
    localStorage.setItem('user-column-settings-version', '3')
    render(<UsersView />, { wrapper })
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    expect(usersAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'email', sort_order: 'asc', role: 'admin' }), expect.anything())
    expect(screen.getByRole('combobox', { name: 'admin.users.columns.role' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'admin.users.columns.status' })).not.toBeInTheDocument()
    expect(screen.queryByText('admin.users.columns.role')).not.toBeInTheDocument()
  })

  it('persists column, sort and filter visibility changes without hiding forced columns', async () => {
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'admin.users.columnSettings' }))
    await user.click(within(screen.getByRole('button', { name: 'admin.users.columnSettings' }).parentElement!).getByRole('button', { name: 'admin.users.columns.role' }))
    expect(JSON.parse(localStorage.getItem('user-hidden-columns') || '[]')).toContain('role')
    expect(screen.getByText('admin.users.columns.user')).toBeInTheDocument()
    await user.click(within(document.querySelector('thead')!).getByRole('button', { name: 'admin.users.columns.user' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('admin-users-table-sort') || '{}')).toEqual({ key: 'email', order: 'asc' }))
    await user.click(screen.getByRole('button', { name: 'admin.users.columnSettings' }))
    await user.click(screen.getByRole('button', { name: 'admin.users.filterSettings' }))
    await user.click(within(screen.getByRole('button', { name: 'admin.users.filterSettings' }).parentElement!).getByRole('button', { name: 'admin.users.columns.role' }))
    expect(screen.getAllByRole('combobox', { name: 'admin.users.columns.role' })).toHaveLength(1)
    expect(JSON.parse(localStorage.getItem('user-visible-filters') || '[]')).toContain('role')
  })

  it('restores usage ordering and loads secondary usage only for visible columns', async () => {
    localStorage.setItem('admin-users-usage-sort', JSON.stringify({ key: 'usage_openai', metric: 'total', order: 'asc' }))
    localStorage.setItem('user-hidden-columns', JSON.stringify(['role', 'status', 'balance', 'concurrency', 'created', 'usage', 'usage_anthropic', 'usage_gemini', 'usage_antigravity']))
    localStorage.setItem('user-column-settings-version', '3')
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    expect(usersAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'usage_openai_total', sort_order: 'asc' }), expect.anything())
    await waitFor(() => expect(dashboardAPI.getBatchUsersUsage).toHaveBeenCalledWith([1]))
    expect(await screen.findAllByText('$1.2500')).not.toHaveLength(0)
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="usage-sort-trigger-usage_openai"]')!)
    await user.click(document.querySelector<HTMLButtonElement>('[data-test="usage-sort-usage_openai-today"]')!)
    expect(JSON.parse(localStorage.getItem('admin-users-usage-sort') || '{}')).toEqual({ key: 'usage_openai', metric: 'today', order: 'desc' })
  })

  it('falls back to defaults for corrupt preferences and applies new-column version migrations', async () => {
    localStorage.setItem('admin-users-table-sort', '{broken')
    localStorage.setItem('user-visible-filters', '{broken')
    localStorage.setItem('user-hidden-columns', JSON.stringify(['role']))
    localStorage.setItem('user-column-settings-version', '1')
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    expect(usersAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'created_at', sort_order: 'desc' }), expect.anything())
    expect(screen.queryByRole('combobox', { name: 'admin.users.columns.role' })).not.toBeInTheDocument()
    const hidden = JSON.parse(localStorage.getItem('user-hidden-columns') || '[]')
    expect(hidden).toEqual(expect.arrayContaining(['role', 'usage_anthropic', 'balance_platform_quota']))
    expect(localStorage.getItem('user-column-settings-version')).toBe('3')
  })
})

// Page selection: disabled before data, on failure or empty results; mixing
// selected and unselected rows is visible, and a second click clears the page.
// This is a local selection only; no refetch or server update.
describe('user page selection', () => {
  it('disables select-all while loading and after a failed read', async () => {
    usersAPI.list.mockRejectedValueOnce(new Error('unavailable'))
    render(<UsersView />, { wrapper })
    expect(screen.getByRole('checkbox')).toBeDisabled()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('unavailable'))
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })
  it('disables select-all for an empty page', async () => {
    usersAPI.list.mockResolvedValueOnce({ items: [], total: 0 })
    render(<UsersView />, { wrapper })
    await screen.findByText('admin.users.noUsersYet')
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })
  it('reports partial selection and toggles all visible rows without refetching', async () => {
    const user = userEvent.setup()
    usersAPI.list.mockResolvedValueOnce({ items: [row, { ...row, id: 2, email: 'other@example.test' }], total: 2 })
    render(<UsersView />, { wrapper })
    await screen.findByText('other@example.test')
    const [all, first, second] = screen.getAllByRole('checkbox')
    await user.click(first)
    expect(all).toBePartiallyChecked()
    await user.click(all)
    expect(first).toBeChecked()
    expect(second).toBeChecked()
    await user.click(all)
    expect(first).not.toBeChecked()
    expect(second).not.toBeChecked()
    expect(usersAPI.list).toHaveBeenCalledTimes(1)
  })
})
