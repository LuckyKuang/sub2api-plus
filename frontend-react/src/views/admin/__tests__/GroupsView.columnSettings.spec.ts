import { createElement, type ReactNode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '@/features/admin/GroupsView'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn(), getAllIncludingInactive: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
const auth = vi.hoisted(() => ({ user: { id: 99 }, isSimpleMode: false }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => auth } }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return createElement(QueryClientProvider, { client }, children)
}
const row = { id: 4, name: 'Alpha', platform: 'openai', status: 'active', rate_multiplier: 1, account_count: 2, active_account_count: 1, created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear()
  groupsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  auth.isSimpleMode = false
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
})

const mount = () => render(createElement(GroupsView), { wrapper })

const fields = () => Array.from(document.querySelectorAll('thead th'), th => th.getAttribute('data-field'))
const defaults = ['name', 'platform', 'billing_type', 'rate_multiplier', 'is_exclusive', 'account_count', 'capacity', 'usage', 'status', 'actions']
const hidden = () => JSON.parse(localStorage.getItem('group-hidden-columns') || '[]')
async function ready() {
  mount()
  await screen.findByText('Alpha')
  return userEvent.setup()
}
// Success: exact column and spend order. Corrupt or forced keys cannot hide actions.
// Boundaries: simple mode and old preferences. Fetch only the visible summaries.
describe('admin GroupsView column settings', () => {
  it('does not call advanced group APIs or expose the exclusive filter in simple mode', async () => {
    auth.isSimpleMode = true
    await ready()
    expect(fields()).toEqual(['name', 'platform', 'account_count', 'status', 'actions'])
    expect(screen.queryByText('admin.groups.allGroups')).toBeNull()
    expect(groupsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ is_exclusive: undefined }), expect.anything())
    expect(groupsAPI.getUsageSummary).not.toHaveBeenCalled()
    expect(groupsAPI.getCapacitySummary).not.toHaveBeenCalled()
    expect(groupsAPI.getModelAllowlistCandidates).not.toHaveBeenCalled()
  })
  it('hides the id column by default while keeping other group columns visible', async () => {
    await ready()
    expect(fields()).toEqual(defaults)
    expect(hidden()).toEqual(['id'])
    expect(localStorage.getItem('group-column-settings-version')).toBe('2')
  })
  it('applies saved hidden columns on mount and ignores unknown keys', async () => {
    localStorage.setItem('group-hidden-columns', '["usage","capacity","removed_column","name","actions"]')
    localStorage.setItem('group-column-settings-version', '2')
    await ready()
    expect(fields()).toEqual(['name','id','platform','billing_type','rate_multiplier','is_exclusive','account_count','status','actions'])
  })
  it('auto-hides id for existing saved column prefs after version bump', async () => {
    localStorage.setItem('group-hidden-columns', '["usage"]')
    await ready()
    expect(fields()).toEqual(defaults.filter(key => key !== 'usage'))
    expect(hidden()).toEqual(['usage','id'])
  })
  it('toggles a column and persists hidden column keys', async () => {
    const user = await ready()
    await user.click(screen.getByRole('button', { name: 'admin.groups.columnSettings' }))
    await user.click(screen.getByRole('button', { name: 'admin.groups.columns.usage' }))
    expect(fields()).toEqual(defaults.filter(key => key !== 'usage'))
    expect(hidden()).toEqual(['id','usage'])
  })
  it('can show the id column from column settings', async () => {
    const user = await ready()
    await user.click(screen.getByRole('button', { name: 'admin.groups.columnSettings' }))
    await user.click(screen.getByRole('button', { name: 'admin.groups.columns.id' }))
    expect(fields()).toEqual(['name','id', ...defaults.slice(1)])
    expect(hidden()).toEqual([])
  })
  it('skips usage and capacity fetches until consuming columns are shown', async () => {
    localStorage.setItem('group-hidden-columns', '["billing_type","usage","capacity"]')
    const user = await ready()
    expect(groupsAPI.getUsageSummary).not.toHaveBeenCalled()
    expect(groupsAPI.getCapacitySummary).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'admin.groups.columnSettings' }))
    await user.click(screen.getByRole('button', { name: 'admin.groups.columns.usage' }))
    expect(groupsAPI.getUsageSummary).toHaveBeenCalledWith()
    expect(groupsAPI.getCapacitySummary).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'admin.groups.columns.capacity' }))
    expect(groupsAPI.getUsageSummary).toHaveBeenCalledTimes(1)
    expect(groupsAPI.getCapacitySummary).toHaveBeenCalledTimes(1)
  })
  it('renders yesterday usage between today and total', async () => {
    groupsAPI.getUsageSummary.mockResolvedValue([{ group_id: 4, today_cost: 1.25, yesterday_cost: 2.5, total_cost: 9.75 }])
    await ready()
    await waitFor(() => expect(document.querySelector('td[data-field="usage"]')?.textContent).toMatch(/admin\.groups\.usageToday\$1.25admin\.groups\.usageYesterday\$2.50admin\.groups\.usageTotal\$9.75/))
  })
})
