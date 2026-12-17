import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '../GroupsView'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getAllIncludingInactive: vi.fn(), getById: vi.fn(), update: vi.fn(), duplicate: vi.fn(), getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: { list: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, page_size: 200, pages: 1 }) } }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en', availableLocales: [{ code: 'en', name: 'English' }] }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const alpha = { id: 1, name: 'Alpha', sort_order: 0, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01', billing_policy_version: 2 }
const beta = { ...alpha, id: 2, name: 'Beta' }
const response = (items: typeof alpha[]) => ({ items, total: items.length, page: 1, page_size: 20, pages: 1 })

beforeEach(() => {
  vi.clearAllMocks()
  groupsAPI.list.mockResolvedValue(response([alpha, beta]))
  groupsAPI.getAllIncludingInactive.mockResolvedValue([alpha, beta])
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  groupsAPI.getById.mockResolvedValue(alpha)
  groupsAPI.update.mockResolvedValue(alpha)
  groupsAPI.duplicate.mockResolvedValue({ ...alpha, id: 3, name: 'Alpha copy' })
})

describe('group asynchronous mutation requirements', () => {
  // Superseded reads are aborted and must not replace the latest search result.
  it('ignores an older search response after a newer search resolves', async () => {
    let resolveOld!: (value: ReturnType<typeof response>) => void
    groupsAPI.list.mockResolvedValueOnce(response([alpha, beta])).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve })).mockResolvedValueOnce(response([beta]))
    render(<GroupsView />, { wrapper })
    await screen.findByText('Beta')
    const search = screen.getByPlaceholderText('admin.groups.searchGroups')
    fireEvent.input(search, { target: { value: 'old' } })
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(2))
    fireEvent.input(search, { target: { value: 'new' } })
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(3))
    expect(groupsAPI.list.mock.calls[1]![3].signal.aborted).toBe(true)
    expect(screen.queryByText('Alpha')).toBeNull()
    await act(async () => { resolveOld(response([alpha])); await Promise.resolve() })
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.queryByText('Alpha')).toBeNull()
  })

  // Selecting another row invalidates the first detail read; its late response cannot edit the wrong group.
  it('ignores a stale edit-detail response after another group is selected', async () => {
    let resolveOld!: (value: typeof alpha) => void
    groupsAPI.getById.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve })).mockResolvedValueOnce(beta)
    render(<GroupsView />, { wrapper })
    await screen.findByText('Beta')
    const rows = screen.getAllByRole('button', { name: 'common.edit' })
    fireEvent.click(rows[0]!)
    fireEvent.click(rows[1]!)
    const name = await screen.findByRole('textbox', { name: 'admin.groups.form.name' })
    await waitFor(() => expect(name).toHaveValue('Beta'))
    await act(async () => { resolveOld(alpha); await Promise.resolve() })
    expect(name).toHaveValue('Beta')
  })

  // Duplicate is single-flight while pending; success refreshes once, and a second click cannot duplicate again.
  it('prevents concurrent duplicate writes and refreshes after the single success', async () => {
    let finish!: (value: typeof alpha) => void
    groupsAPI.duplicate.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Beta')
    const duplicate = screen.getAllByTestId('group-duplicate')[0]!
    await user.click(duplicate)
    expect(duplicate).toBeDisabled()
    await user.click(duplicate)
    expect(groupsAPI.duplicate).toHaveBeenCalledExactlyOnceWith(1)
    expect(groupsAPI.list).toHaveBeenCalledTimes(1)
    await act(async () => { finish({ ...alpha, id: 3, name: 'Alpha copy' }); await Promise.resolve() })
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(2))
    expect(toast).toHaveBeenCalledWith('admin.groups.duplicateSuccess')
  })

  // A billing revision conflict keeps the edited draft open and forbids a blind retry/refetch.
  it('retains the edit draft after a billing revision conflict without refreshing', async () => {
    groupsAPI.getById.mockResolvedValue({ ...alpha, billing_policy_version: 4 })
    groupsAPI.update.mockRejectedValueOnce(Object.assign(new Error('conflict'), { reason: 'GROUP_CONFIGURATION_CHANGED' }))
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Beta')
    await user.click(screen.getAllByRole('button', { name: 'common.edit' })[0]!)
    const name = await screen.findByRole('textbox', { name: 'admin.groups.form.name' })
    await user.clear(name)
    await user.type(name, 'Conflicted draft')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('billingRates.editConflict'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(name).toHaveValue('Conflicted draft')
    expect(groupsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Conflicted draft', expected_billing_policy_version: 4 }))
    expect(groupsAPI.list).toHaveBeenCalledTimes(1)
  })

  // Failure: unavailable details cannot initialize a default-filled editor or submit a write.
  it('does not open an editor from defaults when detail loading fails', async () => {
    groupsAPI.getById.mockRejectedValueOnce(new Error('offline'))
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Beta')
    await user.click(screen.getAllByRole('button', { name: 'common.edit' })[0]!)
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.groups.failedToLoad'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(groupsAPI.update).not.toHaveBeenCalled()
  })
})
