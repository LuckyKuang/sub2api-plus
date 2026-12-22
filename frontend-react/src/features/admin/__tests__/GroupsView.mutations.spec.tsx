import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '../GroupsView'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), delete: vi.fn(), create: vi.fn(), update: vi.fn(), getById: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getAllIncludingInactive: vi.fn(), getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn() }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: { list: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, page_size: 200, pages: 1 }) } }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en', availableLocales: [{ code: 'en', name: 'English' }] }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: typeof toast) => unknown) => selector({ showToast: toast.error, showError: toast.error, showSuccess: toast.success }), { getState: () => ({ showToast: toast.error, showError: toast.error, showSuccess: toast.success }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const alpha = { id: 1, name: 'Alpha', sort_order: 0, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01', billing_policy_version: 2 }
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
async function openDelete(user: ReturnType<typeof userEvent.setup>) {
  render(<GroupsView />, { wrapper })
  const row = (await screen.findByText('Alpha')).closest('tr') as HTMLElement
  await user.click(within(row).getByRole('button', { name: 'common.more' }))
  await user.click(await screen.findByRole('menuitem', { name: 'common.delete' }))
  return screen.getByRole('dialog')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  groupsAPI.list.mockResolvedValue({ items: [alpha], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([alpha])
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  groupsAPI.getById.mockResolvedValue(alpha)
  groupsAPI.delete.mockResolvedValue({ message: 'deleted' })
})

afterEach(() => vi.restoreAllMocks())

describe('GroupsView deletion and validation requirements', () => {
  // Success: delete the confirmed id, refresh once. Boundary: merely opening/canceling never writes.
  it('deletes only after confirmation and refreshes only after success', async () => {
    const user = userEvent.setup()
    const dialog = await openDelete(user)
    expect(groupsAPI.delete).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(groupsAPI.delete).not.toHaveBeenCalled()
    expect(groupsAPI.list).toHaveBeenCalledTimes(1)

    const row = screen.getByText('Alpha').closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'common.more' }))
    await user.click(await screen.findByRole('menuitem', { name: 'common.delete' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(groupsAPI.delete).toHaveBeenCalledExactlyOnceWith(1))
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(2))
    expect(toast.success).toHaveBeenCalledWith('admin.groups.groupDeleted')
  })

  // Failure: a forbidden delete keeps both record and confirmation recoverable, with no success refresh.
  it('retains the record and dialog after a forbidden deletion', async () => {
    groupsAPI.delete.mockRejectedValueOnce({ response: { data: { detail: 'Group still has accounts' } } })
    const user = userEvent.setup()
    const dialog = await openDelete(user)
    await user.click(within(dialog).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Group still has accounts'))
    expect(dialog).toBeInTheDocument()
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(groupsAPI.list).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()
  })

  // Boundary: whitespace is not a name and must not create a group or discard the draft.
  it('rejects a whitespace-only name before the create API', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.groups.form.name' }), '   ')
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    expect(toast.error).toHaveBeenCalledWith('admin.groups.nameRequired')
    expect(groupsAPI.create).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'admin.groups.form.name' })).toHaveValue('   ')
  })
})
