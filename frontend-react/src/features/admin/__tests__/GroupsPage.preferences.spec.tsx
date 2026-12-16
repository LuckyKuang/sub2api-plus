import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '../GroupsView'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn(), getAllIncludingInactive: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast }) }) }))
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
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
})

describe('group column preference requirements', () => {
  it('hides ID by default and records the current schema version', async () => {
    render(<GroupsView />, { wrapper })
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByText('admin.groups.columns.id')).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('group-hidden-columns') || '[]')).toEqual(['id'])
    expect(localStorage.getItem('group-column-settings-version')).toBe('2')
  })

  it('restores saved visibility and persists toggles without hiding name or actions', async () => {
    localStorage.setItem('group-hidden-columns', JSON.stringify(['platform']))
    localStorage.setItem('group-column-settings-version', '2')
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(document.querySelector('th[data-field="platform"]')).toBeNull()
    expect(document.querySelector('th[data-field="id"]')).not.toBeNull()
    await user.click(screen.getByRole('button', { name: 'admin.groups.columnSettings' }))
    await user.click(within(screen.getByRole('button', { name: 'admin.groups.columnSettings' }).parentElement!).getByRole('button', { name: 'admin.groups.columns.id' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('group-hidden-columns') || '[]')).toEqual(['platform', 'id']))
    expect(screen.getByText('Alpha')).toBeInTheDocument()
  })

  it('uses defaults for corrupt saved data', async () => {
    localStorage.setItem('group-hidden-columns', '{broken')
    render(<GroupsView />, { wrapper })
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByText('admin.groups.columns.id')).not.toBeInTheDocument()
  })
})
