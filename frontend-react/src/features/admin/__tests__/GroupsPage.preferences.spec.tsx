import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsPage from '../GroupsPage'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getAllIncludingInactive: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
const row = { id: 4, name: 'Alpha', platform: 'openai', status: 'active', rate_multiplier: 1, account_count: 2, active_account_count: 1, created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear()
  groupsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
})

describe('group column preference requirements', () => {
  it('hides ID by default and records the current schema version', async () => {
    render(<GroupsPage />, { wrapper })
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByText('ID')).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('group-hidden-columns') || '[]')).toEqual(['id'])
    expect(localStorage.getItem('group-column-settings-version')).toBe('2')
  })

  it('restores saved visibility and persists toggles without hiding name or actions', async () => {
    localStorage.setItem('group-hidden-columns', JSON.stringify(['platform']))
    localStorage.setItem('group-column-settings-version', '2')
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(within(screen.getByRole('article')).queryByText('Platform')).not.toBeInTheDocument()
    expect(within(screen.getByRole('article')).getByText('ID')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    await user.click(screen.getByRole('button', { name: 'ID' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('group-hidden-columns') || '[]')).toEqual(['platform', 'id']))
    expect(screen.getByText('Alpha')).toBeInTheDocument()
  })

  it('uses defaults for corrupt saved data', async () => {
    localStorage.setItem('group-hidden-columns', '{broken')
    render(<GroupsPage />, { wrapper })
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByText('ID')).not.toBeInTheDocument()
  })
})
