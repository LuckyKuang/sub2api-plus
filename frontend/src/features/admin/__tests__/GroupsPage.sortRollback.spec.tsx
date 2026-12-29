import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '../GroupsView'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn(), getAll: vi.fn(), updateSortOrder: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: { list: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, page_size: 200, pages: 1 }) } }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast }) }) }))
vi.mock('@/components/common/DraggableList', () => ({ DraggableList: ({ modelValue, onChange, children }: any) => <div><button type="button" onClick={() => onChange?.([...modelValue].reverse())}>Reverse order</button>{children}</div> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
const rows = [
  { id: 1, name: 'Alpha', sort_order: 0, platform: 'openai', status: 'active', rate_multiplier: 1, created_at: '2026-01-01' },
  { id: 2, name: 'Beta', sort_order: 1, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01' },
]

async function openSortDialog() {
  const user = userEvent.setup()
  render(<GroupsView />, { wrapper })
  await screen.findByText('Beta')
  await user.click(screen.getByRole('button', { name: 'admin.groups.sortOrder' }))
  const dialog = await screen.findByRole('dialog', { name: 'admin.groups.sortOrder' })
  await user.click(within(dialog).getByRole('button', { name: 'Reverse order' }))
  return { user, dialog }
}

const modalOrder = (dialog: HTMLElement) => Array.from(dialog.querySelectorAll('.cursor-grab')).map(item => item.textContent)

describe('group sort rollback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    groupsAPI.list.mockResolvedValue({ items: rows, total: 2, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAll.mockResolvedValue(rows)
    groupsAPI.getUsageSummary.mockResolvedValue([])
    groupsAPI.getCapacitySummary.mockResolvedValue([])
    groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
    groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  })

  it('restores the original server order when persistence fails', async () => {
    groupsAPI.updateSortOrder.mockRejectedValue(new Error('sort write failed'))
    const { user, dialog } = await openSortDialog()
    expect(modalOrder(dialog)[0]).toContain('Beta')
    await user.click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(groupsAPI.updateSortOrder).toHaveBeenCalledWith([{ id: 2, sort_order: 0 }, { id: 1, sort_order: 10 }]))
    await waitFor(() => expect(modalOrder(dialog)[0]).toContain('Alpha'))
    expect(toast).toHaveBeenCalledWith('admin.groups.failedToUpdateSortOrder')
    const records = document.querySelectorAll('tbody tr')
    expect(records[0]).toHaveTextContent('Alpha')
    expect(records[1]).toHaveTextContent('Beta')
  })

  it('keeps the persisted order after successful persistence', async () => {
    groupsAPI.updateSortOrder.mockResolvedValue({ message: 'ok' })
    groupsAPI.list.mockResolvedValueOnce({ items: rows, total: 2, page: 1, page_size: 20, pages: 1 })
      .mockResolvedValueOnce({ items: [rows[1], rows[0]], total: 2, page: 1, page_size: 20, pages: 1 })
    const { user, dialog } = await openSortDialog()
    await user.click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(2))
    const records = document.querySelectorAll('tbody tr')
    expect(records[0]).toHaveTextContent('Beta')
    expect(records[1]).toHaveTextContent('Alpha')
  })

  it('refreshes the active list after successful persistence', async () => {
    let finish!: () => void
    const write = new Promise<void>(resolve => { finish = resolve })
    groupsAPI.updateSortOrder.mockReturnValueOnce(write)
    const { user, dialog } = await openSortDialog()
    expect(modalOrder(dialog)[0]).toContain('Beta')
    expect(groupsAPI.list).toHaveBeenCalledTimes(1)
    groupsAPI.list.mockResolvedValueOnce({ items: [rows[1], rows[0]], total: 2, page: 1, page_size: 20, pages: 1 })
    await user.click(within(dialog).getByRole('button', { name: 'common.save' }))
    finish()
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(2))
    expect(document.querySelectorAll('tbody tr')[0]).toHaveTextContent('Beta')
  })
})
