import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsPage from '../GroupsPage'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getAllIncludingInactive: vi.fn(), updateSortOrder: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: { list: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, page_size: 200, pages: 1 }) } }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
const rows = [
  { id: 1, name: 'Alpha', sort_order: 0, platform: 'openai', status: 'active', rate_multiplier: 1, created_at: '2026-01-01' },
  { id: 2, name: 'Beta', sort_order: 1, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01' },
]

describe('group sort rollback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    groupsAPI.list.mockResolvedValue({ items: rows, total: 2, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getUsageSummary.mockResolvedValue([])
    groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  })

  it('restores the original server order when persistence fails', async () => {
    groupsAPI.updateSortOrder.mockRejectedValue(new Error('sort write failed'))
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    const beta = await screen.findByText('Beta')
    const record = beta.closest('article')!
    await user.click(within(record as HTMLElement).getByRole('button', { name: '↑' }))
    await waitFor(() => expect(groupsAPI.updateSortOrder).toHaveBeenCalledWith([{ id: 2, sort_order: 0 }, { id: 1, sort_order: 1 }]))
    await waitFor(() => {
      const records = screen.getAllByRole('article')
      expect(within(records[0]).getByText('Alpha')).toBeInTheDocument()
      expect(within(records[1]).getByText('Beta')).toBeInTheDocument()
    })
  })

  it('keeps the optimistic order after successful persistence', async () => {
    groupsAPI.updateSortOrder.mockResolvedValue({ message: 'ok' })
    groupsAPI.list.mockResolvedValue({ items: [rows[1], rows[0]], total: 2, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    const beta = await screen.findByText('Beta')
    await user.click(within(beta.closest('article') as HTMLElement).getByRole('button', { name: '↑' }))
    await waitFor(() => {
      const records = screen.getAllByRole('article')
      expect(within(records[0]).getByText('Beta')).toBeInTheDocument()
      expect(within(records[1]).getByText('Alpha')).toBeInTheDocument()
    })
  })
  // Success: move immediately, then refetch the active list once. Failure: restore
  // the captured page even if reload fails. Boundary: a pending save must not
  // replace other pages or leave the original order on screen until the response.
  it('shows the new order before the write resolves and refreshes the active list on success', async () => {
    let finish!: () => void
    const write = new Promise<void>(resolve => { finish = resolve })
    groupsAPI.updateSortOrder.mockReturnValueOnce(write)
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    const beta = await screen.findByText('Beta')
    await user.click(within(beta.closest('article')!).getByRole('button', { name: '↑' }))
    expect(within(screen.getAllByRole('article')[0]).getByText('Beta')).toBeVisible()
    expect(groupsAPI.list).toHaveBeenCalledTimes(1)
    groupsAPI.list.mockResolvedValueOnce({ items: [rows[1], rows[0]], total: 2, page: 1, page_size: 20, pages: 1 })
    finish()
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(2))
    expect(within(screen.getAllByRole('article')[0]).getByText('Beta')).toBeVisible()
  })
})
