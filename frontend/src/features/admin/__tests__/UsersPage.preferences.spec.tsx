import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UsersView from '../UsersView'

const usersAPI = vi.hoisted(() => ({ list: vi.fn(), getPlatformQuotas: vi.fn(), toggleStatus: vi.fn(), delete: vi.fn() }))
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
  usersAPI.toggleStatus.mockResolvedValue(undefined)
  usersAPI.delete.mockResolvedValue(undefined)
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
    expect(within(document.querySelector('thead')!).queryByText('admin.users.columns.role')).not.toBeInTheDocument()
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

// The users page owns the mutation contract: a status change or delete must
// refetch only after success, while bulk deletion continues past individual
// failures and reports both the deleted and failed counts.
describe('admin user mutations', () => {
  it.each([
    ['active', 'disabled', 'admin.users.userDisabled'],
    ['disabled', 'active', 'admin.users.userEnabled'],
  ] as const)('changes %s users to %s and refreshes after success', async (status, next, message) => {
    usersAPI.list.mockResolvedValueOnce({ items: [{ ...row, status }], total: 1, pages: 1 })
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: status === 'active' ? 'admin.users.disable' : 'admin.users.enable' }))
    await waitFor(() => expect(usersAPI.toggleStatus).toHaveBeenCalledExactlyOnceWith(1, next))
    await waitFor(() => expect(usersAPI.list).toHaveBeenCalledTimes(2))
    expect(toast).toHaveBeenCalledWith(message)
  })

  it('keeps the visible user unchanged when a status write fails', async () => {
    usersAPI.toggleStatus.mockRejectedValueOnce({ response: { data: { detail: 'status forbidden' } } })
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'admin.users.disable' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('status forbidden'))
    expect(screen.getByText('common.active')).toBeInTheDocument()
    expect(usersAPI.list).toHaveBeenCalledTimes(1)
  })

  it('does not offer disable or delete for an administrator', async () => {
    usersAPI.list.mockResolvedValueOnce({ items: [{ ...row, role: 'admin' }], total: 1, pages: 1 })
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    expect(screen.queryByRole('button', { name: 'admin.users.disable' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'common.more' }))
    expect(screen.queryByRole('menuitem', { name: 'common.delete' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'common.delete' })).not.toBeInTheDocument()
    expect(usersAPI.toggleStatus).not.toHaveBeenCalled()
    expect(usersAPI.delete).not.toHaveBeenCalled()
  })

  it('cancels deletion without writing, then deletes the confirmed user and refreshes', async () => {
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'common.more' }))
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    let confirmation = screen.getByRole('dialog', { name: 'admin.users.deleteUser' })
    await user.click(within(confirmation).getByRole('button', { name: 'Cancel' }))
    expect(usersAPI.delete).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'common.more' }))
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    confirmation = screen.getByRole('dialog', { name: 'admin.users.deleteUser' })
    expect(confirmation).toHaveTextContent('admin.users.deleteConfirm')
    await user.click(within(confirmation).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(usersAPI.delete).toHaveBeenCalledExactlyOnceWith(1))
    await waitFor(() => expect(usersAPI.list).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog', { name: 'admin.users.deleteUser' })).not.toBeInTheDocument()
  })

  it('keeps a user and its confirmation after a failed delete', async () => {
    usersAPI.delete.mockRejectedValueOnce({ response: { data: { detail: 'delete refused' } } })
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'common.more' }))
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.users.deleteUser' })).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('delete refused'))
    expect(screen.getByRole('dialog', { name: 'admin.users.deleteUser' })).toBeInTheDocument()
    expect(screen.getByText('user@example.com')).toBeInTheDocument()
    expect(usersAPI.list).toHaveBeenCalledTimes(1)
  })

  it('continues bulk deletion after one failure and reports the partial result', async () => {
    const second = { ...row, id: 2, email: 'second@example.com' }
    usersAPI.list.mockResolvedValueOnce({ items: [row, second], total: 2, pages: 1 })
    usersAPI.delete.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('second failed'))
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('second@example.com')
    await user.click(screen.getAllByRole('checkbox')[0])
    await user.click(document.querySelector<HTMLElement>('[data-test="bulk-delete-users"]')!)
    const confirmation = screen.getByRole('dialog', { name: 'admin.users.bulkDelete.title' })
    expect(confirmation).toHaveTextContent('admin.users.bulkDelete.confirm')
    await user.click(within(confirmation).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(usersAPI.delete).toHaveBeenNthCalledWith(1, 1))
    await waitFor(() => expect(usersAPI.delete).toHaveBeenNthCalledWith(2, 2))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.users.bulkDelete.success'))
    expect(toast).toHaveBeenCalledWith('admin.users.bulkDelete.failed')
    expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.anything(), expect.anything())
  })

  it('does not render an obsolete search response over the latest query', async () => {
    const old = deferredForUsers()
    usersAPI.list.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ items: [{ ...row, email: 'latest@example.com' }], total: 1, pages: 1 })
    render(<UsersView />, { wrapper })
    const search = screen.getByRole('textbox', { name: 'admin.users.searchUsers' })
    fireEvent.input(search, { target: { value: 'old' } })
    await waitFor(() => expect(usersAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ search: 'old' }), expect.anything()))
    fireEvent.input(search, { target: { value: 'latest' } })
    await waitFor(() => expect(usersAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ search: 'latest' }), expect.anything()))
    expect(await screen.findByText('latest@example.com')).toBeInTheDocument()
    await act(async () => { old.resolve({ items: [row], total: 1, pages: 1 }); await Promise.resolve() })
    expect(screen.getByText('latest@example.com')).toBeInTheDocument()
    expect(screen.queryByText('user@example.com')).not.toBeInTheDocument()
  })
})

function deferredForUsers() {
  let resolve!: (value: object) => void
  const promise = new Promise(res => { resolve = res })
  return { promise, resolve }
}
