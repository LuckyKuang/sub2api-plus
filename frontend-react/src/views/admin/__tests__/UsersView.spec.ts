import { createElement, type ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UsersView from '@/features/admin/UsersView'

const usersAPI = vi.hoisted(() => ({ list: vi.fn(), delete: vi.fn(), batchUpdateLimits: vi.fn(), getPlatformQuotas: vi.fn() }))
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
  return createElement(QueryClientProvider, { client }, children)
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

const mount = () => render(createElement(UsersView), { wrapper })

// Confirm a snapshot across pages, keep failures and later selections, and cancel
// without writes. Sorting must request the server order and reset pagination.
const select = async (id: number) => {
  await screen.findByText(id + '@example.test')
  await userEvent.click(document.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')!)
}
const click = (name: string) => userEvent.click((name.startsWith('Go to page') ? within(document.querySelector<HTMLElement>('.pagination-pages')!) : screen).getByRole('button', { name }))
const remove = () => click('admin.users.bulkDelete.action')
const confirm = () => click('common.delete')
const cancel = () => click('Cancel')
const checked = () => document.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')!.checked
const sortBy = (key: string) => userEvent.click(document.querySelector<HTMLButtonElement>('th[data-field="' + key + '"] button')!)
async function usage(key = 'usage') {
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-test="usage-sort-trigger-' + key + '"]')!)
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-test="usage-sort-' + key + '-today"]')!)
  await screen.findByText('42@example.test')
}
describe('admin UsersView', () => {
  beforeEach(() => {
    usersAPI.list.mockImplementation(async (page: number) => ({
      items: [{ ...row, email: (page + 41) + '@example.test', id: page + 41 }], page, total: 21, pages: 2
    }))
  })
  it('cancels bulk deletion without deleting or clearing selected users', async () => {
    mount()
    expect(screen.queryByText('admin.users.bulkDelete.action')).toBeNull()
    await select(42)
    await remove()
    expect(screen.getByText('admin.users.bulkDelete.confirm')).toBeVisible()
    await cancel()
    expect(usersAPI.delete).not.toHaveBeenCalled()
    expect(checked()).toBe(true)
  })
  it.each([
    { failedIds: [] as number[], remaining: '', deleted: 2 },
    { failedIds: [43], remaining: '43', deleted: 1 },
    { failedIds: [42, 43], remaining: '42,43', deleted: 0 }
  ])('deletes across pages and retains failures: $remaining', async ({ failedIds, deleted }) => {
    usersAPI.delete.mockImplementation(async (id: number) => {
      if (failedIds.includes(id)) throw new Error('Cannot delete user')
    })
    mount()
    await select(42)
    await click('Go to page 2')
    await select(43)
    await remove()
    expect(usersAPI.delete).not.toHaveBeenCalled()
    await confirm()
    await waitFor(() => expect(usersAPI.delete.mock.calls).toEqual([[42],[43]]))
    if (deleted) {
      expect(toast).toHaveBeenCalledWith('admin.users.bulkDelete.success')
      expect(usersAPI.list.mock.lastCall?.[0]).toBe(1)
    }
    if (failedIds.length) expect(toast).toHaveBeenCalledWith('admin.users.bulkDelete.failed')
    expect(toast.mock.calls.map(([key]) => key)).toEqual([
      ...(deleted ? ['admin.users.bulkDelete.success'] : []),
      ...(failedIds.length ? ['admin.users.bulkDelete.failed'] : []),
    ])
    for (const id of [42,43]) {
      if (!screen.queryByText(id+'@example.test')) await click('Go to page '+(id-41))
      await screen.findByText(id+'@example.test')
      expect(checked()).toBe(failedIds.includes(id))
    }
  })
  it('deletes the confirmed selection while preserving users selected during deletion', async () => {
    let finish!: () => void
    usersAPI.delete.mockReturnValue(new Promise<void>(resolve => { finish = resolve }))
    mount()
    await select(42)
    await remove()
    await confirm()
    expect(screen.getByRole('button', { name: 'admin.users.bulkDelete.action' })).toBeDisabled()
    await click('Go to page 2')
    await select(43)
    finish()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.users.bulkDelete.success'))
    await screen.findByText('42@example.test')
    await click('Go to page 2')
    await screen.findByText('43@example.test')
    expect(checked()).toBe(true)
    expect(usersAPI.delete.mock.calls).toEqual([[42]])
  })
  it('shows active, used, and created activity columns in order and requests last_used_at sort', async () => {
    mount()
    await screen.findByText('42@example.test')
    const keys = Array.from(document.querySelectorAll('thead th'), th => th.getAttribute('data-field'))
    expect(keys.slice(-4,-1)).toEqual(['last_active_at','last_used_at','created_at'])
    expect(keys).not.toContain('last_login_at')
    await sortBy('last_used_at')
    await screen.findByText('42@example.test')
    await sortBy('last_used_at')
    expect(usersAPI.list).toHaveBeenLastCalledWith(1,20,expect.objectContaining({ sort_by: 'last_used_at', sort_order: 'desc' }),expect.anything())
  })
  it('requests global usage sorting and clears it when switching to last_used_at', async () => {
    localStorage.setItem('user-hidden-columns','[]')
    usersAPI.list.mockResolvedValue({ items: [{...row, id:42, email:'42@example.test'}, row], total: 2, pages: 1 })
    mount()
    await screen.findByText('42@example.test')
    await usage()
    expect(usersAPI.list.mock.lastCall?.[2]).toMatchObject({ sort_by:'usage_today', sort_order:'desc' })
    expect(document.querySelector('tbody tr')).toHaveTextContent('42@example.test')
    expect(localStorage.getItem('admin-users-usage-sort')).toContain('"key":"usage"')
    await sortBy('last_used_at')
    await screen.findByText('42@example.test')
    expect(localStorage.getItem('admin-users-usage-sort')).toBeNull()
    expect(usersAPI.list.mock.lastCall?.[2]).toMatchObject({ sort_by:'last_used_at' })
    expect(document.querySelector('tbody tr')).toHaveTextContent('42@example.test')
  })
  it('retains restored platform usage sorting across pages and resets the page on sort changes', async () => {
    localStorage.setItem('user-hidden-columns','["usage_openai"]')
    localStorage.setItem('admin-users-usage-sort','{"key":"usage_openai","metric":"total","order":"asc"}')
    mount()
    await screen.findByText('42@example.test')
    expect(usersAPI.list.mock.lastCall?.[2]).toMatchObject({ sort_by:'usage_openai_total',sort_order:'asc' })
    await click('Go to page 2')
    await screen.findByText('43@example.test')
    expect(usersAPI.list).toHaveBeenLastCalledWith(2,20,expect.objectContaining({sort_by:'usage_openai_total',sort_order:'asc'}), expect.anything())
    for (const [sort_by, sort_order] of [['usage_today','desc'],['usage_today','asc'],['created_at','desc']]) {
      await usage()
      expect(usersAPI.list).toHaveBeenLastCalledWith(1,20,expect.objectContaining({sort_by,sort_order}), expect.anything())
    }
    expect(localStorage.getItem('admin-users-usage-sort')).toBeNull()
  })
  it('closes the custom row action menu with Escape', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('42@example.test')
    await user.click(screen.getByRole('button', { name: 'common.more' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
  it('keeps selected user IDs across pages and clears them after a successful bulk update', async () => {
    usersAPI.batchUpdateLimits.mockResolvedValue({ affected: 2 })
    mount()
    await select(42)
    await click('Go to page 2')
    await select(43)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await click('admin.users.bulkLimits.action')
    await userEvent.click(screen.getByRole('switch', { name: 'admin.users.bulkLimits.enableConcurrency' }))
    await userEvent.type(screen.getByLabelText('admin.users.columns.concurrency'), '5')
    await click('admin.users.bulkLimits.apply')
    await waitFor(() => expect(usersAPI.batchUpdateLimits).toHaveBeenCalledWith(expect.objectContaining({user_ids:[42,43]})))
    expect(screen.queryByText('admin.users.bulkLimits.action')).toBeNull()
  })
})
