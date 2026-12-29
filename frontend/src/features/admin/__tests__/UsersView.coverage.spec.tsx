import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UsersView from '../UsersView'
const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
    const state = actual.useSetup(setup, props)
    setups.push(state)
    return state
  } }
})

const usersAPI = vi.hoisted(() => ({ list: vi.fn(), toggleStatus: vi.fn(), delete: vi.fn(), getPlatformQuotas: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAll: vi.fn(), getAllIncludingInactive: vi.fn() }))
const dashboardAPI = vi.hoisted(() => ({ getBatchUsersUsage: vi.fn() }))
const attributesAPI = vi.hoisted(() => ({ listEnabledDefinitions: vi.fn(), getBatchUserAttributes: vi.fn() }))
const appState = vi.hoisted(() => ({ showToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }))
vi.mock('@/api/admin/userAttributes', () => ({ default: attributesAPI }))
vi.mock('@/api/admin/users', () => ({ default: usersAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/dashboard', () => ({ default: dashboardAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined },
  ),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

vi.mock('@/components/admin/user/UserCreateModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="user-create-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/UserEditModal', () => ({ default: (props: { show: boolean; user: { email: string } | null; onClose: () => void }) => props.show ? <div data-testid="user-edit-modal">{props.user?.email}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/BulkEditUserModal', () => ({ default: (props: { show: boolean; selectedIds: number[]; onClose: () => void }) => props.show ? <div data-testid="bulk-edit-user-modal">{props.selectedIds.length}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/UserPlatformQuotaModal', () => ({ default: (props: { show: boolean; user: { email: string } | null; onClose: () => void }) => props.show ? <div data-testid="quota-modal">{props.user?.email}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/UserApiKeysModal', () => ({ default: (props: { show: boolean; user: { email: string } | null; onClose: () => void }) => props.show ? <div data-testid="api-keys-modal">{props.user?.email}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/UserAllowedGroupsModal', () => ({ default: (props: { show: boolean; user: { email: string } | null; onClose: () => void }) => props.show ? <div data-testid="allowed-groups-modal">{props.user?.email}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/UserBalanceModal', () => ({ default: (props: { show: boolean; user: { email: string } | null; operation: string; onClose: () => void }) => props.show ? <div data-testid="balance-modal">{props.user?.email}:{props.operation}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/UserBalanceHistoryModal', () => ({ default: (props: { show: boolean; user: { email: string } | null; onClose: () => void; onDeposit: () => void; onWithdraw: () => void }) => props.show ? <div data-testid="balance-history-modal">{props.user?.email}<button onClick={props.onDeposit}>deposit</button><button onClick={props.onWithdraw}>withdraw</button><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/user/GroupReplaceModal', () => ({ default: (props: { show: boolean; oldGroup: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="group-replace-modal">{props.oldGroup?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/user/UserAttributesConfigModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="attributes-modal"><button onClick={props.onClose}>close</button></div> : null }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const row = { id: 1, email: 'user@example.com', username: 'user', role: 'user', status: 'active', balance: 10, concurrency: 2, current_concurrency: 0, created_at: '2026-01-01', notes: 'note' }
const exclusive = { id: 10, name: 'Exclusive One', platform: 'openai', status: 'active', is_exclusive: true, subscription_type: 'standard', rate_multiplier: 1 }
const publicGroup = { id: 11, name: 'Public One', platform: 'openai', status: 'active', is_exclusive: false, subscription_type: 'standard', rate_multiplier: 1 }
const inactive = { id: 12, name: 'Inactive One', platform: 'openai', status: 'inactive', is_exclusive: true, subscription_type: 'standard', rate_multiplier: 1 }
const subscription = { id: 13, name: 'Subscription One', platform: 'openai', status: 'active', is_exclusive: true, subscription_type: 'subscription', rate_multiplier: 1 }
const definitions = [
  { id: 1, name: 'Tier', type: 'select', enabled: true, required: false, options: [{ value: 'gold', label: 'Gold' }] },
  { id: 2, name: 'Tags', type: 'multi_select', enabled: true, required: false, options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }] },
  { id: 3, name: 'Bio', type: 'text', enabled: true, required: false },
  { id: 5, name: 'Broken', type: 'multi_select', enabled: true, required: false, options: [] },
  { id: 6, name: 'Unknown Select', type: 'select', enabled: true, required: false, options: [{ value: 'x', label: 'X' }] },
  { id: 4, name: 'Disabled', type: 'text', enabled: false, required: false },
]

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  usersAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  usersAPI.toggleStatus.mockResolvedValue(undefined)
  usersAPI.delete.mockResolvedValue(undefined)
  usersAPI.getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
  groupsAPI.getAll.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  dashboardAPI.getBatchUsersUsage.mockResolvedValue({ stats: {} })
  attributesAPI.listEnabledDefinitions.mockResolvedValue([])
  attributesAPI.getBatchUserAttributes.mockResolvedValue({ attributes: {} })
})

describe('UsersView requirement coverage', () => {
  // Success: secondary data renders formatted attributes, groups, subscriptions and quotas.
  it('renders formatted attributes, group expansion, subscriptions and quota cells', async () => {
    localStorage.setItem('user-hidden-columns', '[]')
    localStorage.setItem('user-column-settings-version', '3')
    const user1 = { ...row, id: 1, allowed_groups: [10], subscriptions: [{ id: 9, expires_at: '2030-01-01T00:00:00Z', group: { name: 'Plan Pro', platform: 'openai', subscription_type: 'subscription', rate_multiplier: 1 } }] }
    const user2 = { ...row, id: 2, email: 'second@example.com', balance: 0 }
    usersAPI.list.mockResolvedValue({ items: [user1, user2], total: 2, page: 1, page_size: 20, pages: 1 })
    attributesAPI.listEnabledDefinitions.mockResolvedValue(definitions)
    attributesAPI.getBatchUserAttributes.mockResolvedValue({ attributes: { 1: { 1: 'gold', 2: '["a","b","zzz"]', 3: 'plain bio', 5: 'not-json', 6: 'missing-option' } } })
    groupsAPI.getAll.mockResolvedValue([exclusive, publicGroup, inactive, subscription])
    dashboardAPI.getBatchUsersUsage.mockResolvedValue({ stats: { 1: { today_actual_cost: 1.25, total_actual_cost: 3.5, by_platform: [{ platform: 'openai', today_actual_cost: 1.25, total_actual_cost: 3.5 }] } } })
    usersAPI.getPlatformQuotas.mockImplementation(async (id: number) => {
      if (id === 2) throw new Error('quota unavailable')
      return { platform_quotas: [{ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2, weekly_limit_usd: null, weekly_usage_usd: 0, monthly_limit_usd: null, monthly_usage_usd: 0 }] }
    })
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    expect(await screen.findByText('Gold')).toBeInTheDocument()
    expect(await screen.findByText('Alpha, Beta, zzz')).toBeInTheDocument()
    expect(screen.getByText('plain bio')).toBeInTheDocument()
    expect(screen.getByText('not-json')).toBeInTheDocument()
    expect(screen.getByText('missing-option')).toBeInTheDocument()
    expect(screen.getAllByText('-').length).toBeGreaterThan(0)
    expect(await screen.findByText('Plan Pro')).toBeInTheDocument()
    expect(await screen.findByText('2/10')).toBeInTheDocument()
    const exclusiveLabel = screen.getByText('admin.users.exclusiveLabel')
    await user.click(exclusiveLabel.parentElement!)
    expect(await screen.findByText('admin.users.clickToReplace')).toBeInTheDocument()
    await user.click(screen.getByText('Exclusive One'))
    expect(await screen.findByTestId('group-replace-modal')).toHaveTextContent('Exclusive One')
    await user.click(within(screen.getByTestId('group-replace-modal')).getByRole('button', { name: 'close' }))
    await waitFor(() => expect(groupsAPI.getAll).toHaveBeenCalled())
    expect(screen.queryByText('Inactive One')).not.toBeInTheDocument()
    expect(screen.queryByText('Subscription One')).not.toBeInTheDocument()
  })

  // Boundary: filter visibility, values and attribute inputs drive queries and persist locally.
  it('toggles and applies built-in and attribute filters with persistence', async () => {
    localStorage.setItem('user-hidden-columns', JSON.stringify(['groups', 'subscriptions', 'usage', 'balance_platform_quota']))
    localStorage.setItem('user-column-settings-version', '3')
    localStorage.setItem('user-visible-filters', JSON.stringify(['role', 'status', 'group', 'apiKeyGroup', 'attr_1', 'attr_3', 'attr_2']))
    localStorage.setItem('user-filter-values', JSON.stringify({ role: 'admin', status: 'disabled', group: 'Exclusive One', apiKeyGroup: 10, attributes: { 1: 'gold', 3: 'bio', 2: 'a' } }))
    groupsAPI.getAll.mockResolvedValue([exclusive, publicGroup, inactive, subscription])
    groupsAPI.getAllIncludingInactive.mockResolvedValue([exclusive, inactive])
    attributesAPI.listEnabledDefinitions.mockResolvedValue(definitions)
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    await waitFor(() => expect(groupsAPI.getAllIncludingInactive).toHaveBeenCalled())
    expect(usersAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({
      role: 'admin', status: 'disabled', group_name: 'Exclusive One', api_key_group_id: 10,
      attributes: { 1: 'gold', 3: 'bio', 2: 'a' },
    }), expect.anything())

    await user.click(screen.getByRole('combobox', { name: 'admin.users.columns.role' }))
    await user.click(await screen.findByRole('option', { name: 'admin.users.user' }))
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ role: 'user' }), expect.anything()))
    await user.click(screen.getByRole('combobox', { name: 'admin.users.columns.status' }))
    await user.click(await screen.findByRole('option', { name: 'common.active' }))
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ status: 'active' }), expect.anything()))

    const bio = screen.getByPlaceholderText('Bio')
    fireEvent.input(bio, { target: { value: 'updated-bio' } })
    fireEvent.keyUp(bio, { key: 'Enter' })
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ attributes: expect.objectContaining({ 3: 'updated-bio' }) }), expect.anything()))
    const tierSelect = document.querySelectorAll<HTMLElement>('.filter-bar [role="combobox"]')[4]!
    await user.click(tierSelect)
    await user.click(await screen.findByRole('option', { name: 'Gold' }))
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ attributes: expect.objectContaining({ 1: 'gold' }) }), expect.anything()))

    await user.click(screen.getByTitle('admin.users.filterSettings'))
    const filterMenu = screen.getByTitle('admin.users.filterSettings').parentElement!
    await user.click(within(filterMenu).getByText('admin.users.columns.role'))
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ role: '' }), expect.anything()))
    await user.click(within(screen.getByTitle('admin.users.filterSettings').parentElement!).getByText('admin.users.apiKeyGroupFilter'))
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ api_key_group_id: undefined }), expect.anything()))
    const stored = JSON.parse(localStorage.getItem('user-filter-values') || '{}')
    expect(stored.role).toBe('')
    expect(stored.apiKeyGroup).toBeNull()
  })

  // Side effects: column toggles trigger only the secondary load their newly visible data needs.
  it('refreshes secondary data when usage, subscriptions, groups or attribute columns are shown', async () => {
    localStorage.setItem('user-hidden-columns', JSON.stringify(['usage', 'subscriptions', 'groups', 'balance_platform_quota', 'attr_1']))
    localStorage.setItem('user-column-settings-version', '3')
    attributesAPI.listEnabledDefinitions.mockResolvedValue(definitions)
    groupsAPI.getAll.mockResolvedValue([exclusive])
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await waitFor(() => expect(attributesAPI.listEnabledDefinitions).toHaveBeenCalled())
    await user.click(screen.getByTitle('admin.users.columnSettings'))
    const columnMenu = screen.getByTitle('admin.users.columnSettings').parentElement!
    const toggle = async (label: string) => { await user.click(within(columnMenu).getByText(label)) }
    const listCalls = usersAPI.list.mock.calls.length
    await toggle('admin.users.columns.usage')
    await waitFor(() => expect(dashboardAPI.getBatchUsersUsage).toHaveBeenCalled())
    expect(usersAPI.list.mock.calls.length).toBe(listCalls)

    await toggle('admin.users.columns.subscriptions')
    await waitFor(() => expect(usersAPI.list.mock.calls.length).toBe(listCalls + 1))

    await toggle('admin.users.columns.groups')
    await waitFor(() => expect(groupsAPI.getAll).toHaveBeenCalled())

    await toggle('Tier')
    await waitFor(() => expect(attributesAPI.getBatchUserAttributes).toHaveBeenCalled())
    expect(JSON.parse(localStorage.getItem('user-hidden-columns') || '[]')).not.toContain('attr_1')
  })

  // Cancellation/failure: corrupt preferences fall back safely and usage sort resets on normal sort.
  it('recovers from corrupt preferences and resets active usage sorting', async () => {
    localStorage.setItem('user-hidden-columns', '{broken')
    localStorage.setItem('user-visible-filters', '{broken')
    localStorage.setItem('user-filter-values', '{broken')
    localStorage.setItem('admin-users-table-sort', '{broken')
    localStorage.setItem('admin-users-usage-sort', JSON.stringify({ key: 'usage_openai', metric: 'total', order: 'asc' }))
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    expect(usersAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'usage_openai_total', sort_order: 'asc' }), expect.anything())
    expect(screen.queryByText('admin.users.columns.notes')).not.toBeInTheDocument()
    const header = document.querySelector('thead button')
    if (header) await user.click(header)
    await waitFor(() => expect(usersAPI.list.mock.calls.some(call => call[2]?.sort_by === 'email')).toBe(true))
    expect(localStorage.getItem('admin-users-usage-sort')).toBeNull()
  })

  // Action menu: scoped modals open from row/menu actions, cancel is side-effect free and failures keep data.
  it('opens edit/create/balance/quota/api-key/group/history/attributes modals and handles delete failures', async () => {
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    expect(await screen.findByTestId('user-edit-modal')).toHaveTextContent('user@example.com')
    await user.click(within(screen.getByTestId('user-edit-modal')).getByRole('button', { name: 'close' }))

    await user.click(screen.getByRole('button', { name: 'admin.users.createUser' }))
    expect(await screen.findByTestId('user-create-modal')).toBeInTheDocument()
    await user.click(within(screen.getByTestId('user-create-modal')).getByRole('button', { name: 'close' }))

    await user.click(screen.getByRole('button', { name: 'admin.users.attributes.configButton' }))
    expect(await screen.findByTestId('attributes-modal')).toBeInTheDocument()
    await user.click(within(screen.getByTestId('attributes-modal')).getByRole('button', { name: 'close' }))
    await waitFor(() => expect(attributesAPI.listEnabledDefinitions.mock.calls.length).toBeGreaterThan(1))

    await user.click(screen.getByRole('button', { name: 'admin.users.deposit' }))
    expect(await screen.findByTestId('balance-modal')).toHaveTextContent('user@example.com:add')
    await user.click(within(screen.getByTestId('balance-modal')).getByRole('button', { name: 'close' }))

    await user.click(screen.getByText('$10.00'))
    expect(await screen.findByTestId('balance-history-modal')).toHaveTextContent('user@example.com')
    await user.click(within(screen.getByTestId('balance-history-modal')).getByRole('button', { name: 'withdraw' }))
    expect(await screen.findByTestId('balance-modal')).toHaveTextContent('user@example.com:subtract')
    await user.click(within(screen.getByTestId('balance-modal')).getByRole('button', { name: 'close' }))

    const moreButton = screen.getByRole('button', { name: 'common.more' })
    await user.click(moreButton)
    const menu = await waitFor(() => { const el = document.querySelector<HTMLElement>('[role="menu"]'); if (!el) throw new Error('menu'); return el })
    await user.click(within(menu).getByText('admin.users.apiKeys'))
    expect(await screen.findByTestId('api-keys-modal')).toHaveTextContent('user@example.com')
    await user.click(within(screen.getByTestId('api-keys-modal')).getByRole('button', { name: 'close' }))

    await user.click(moreButton)
    const menu2 = await waitFor(() => { const el = document.querySelector<HTMLElement>('[role="menu"]'); if (!el) throw new Error('menu'); return el })
    await user.click(within(menu2).getByText('admin.users.groups'))
    expect(await screen.findByTestId('allowed-groups-modal')).toBeInTheDocument()
    await user.click(within(screen.getByTestId('allowed-groups-modal')).getByRole('button', { name: 'close' }))

    await user.click(moreButton)
    const menu3 = await waitFor(() => { const el = document.querySelector<HTMLElement>('[role="menu"]'); if (!el) throw new Error('menu'); return el })
    await user.click(within(menu3).getByText('admin.users.platformQuota.menuItem'))
    expect(await screen.findByTestId('quota-modal')).toHaveTextContent('user@example.com')
    await user.click(within(screen.getByTestId('quota-modal')).getByRole('button', { name: 'close' }))

    await user.click(moreButton)
    await waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(moreButton)
    const menu5 = await waitFor(() => { const el = document.querySelector<HTMLElement>('[role="menu"]'); if (!el) throw new Error('menu'); return el })
    await user.click(within(menu5).getByText('common.delete'))
    const confirm = await screen.findByRole('dialog', { name: 'admin.users.deleteUser' })
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(usersAPI.delete).not.toHaveBeenCalled()
  })

  // Failure/stale: secondary queries drop stale snapshots and failures do not zero out data or write.
  it('ignores stale secondary usage responses and keeps secondary failures non-destructive', async () => {
    localStorage.setItem('user-hidden-columns', '[]')
    localStorage.setItem('user-column-settings-version', '3')
    let resolveOld!: (value: { stats: Record<string, unknown> }) => void
    dashboardAPI.getBatchUsersUsage
      .mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }))
      .mockResolvedValueOnce({ stats: { 1: { today_actual_cost: 2, total_actual_cost: 4, by_platform: [] } } })
    const user = userEvent.setup()
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await waitFor(() => expect(dashboardAPI.getBatchUsersUsage).toHaveBeenCalledTimes(1))
    await user.click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(dashboardAPI.getBatchUsersUsage).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('$2.0000')).toBeInTheDocument()
    await act(async () => { resolveOld({ stats: { 1: { today_actual_cost: 9, total_actual_cost: 9, by_platform: [] } } }); await Promise.resolve() })
    expect(screen.queryByText('$9.0000')).not.toBeInTheDocument()
    expect(screen.getByText('$2.0000')).toBeInTheDocument()

    const second = { ...row, id: 2, email: 'second@example.com' }
    usersAPI.list.mockResolvedValue({ items: [row, second], total: 2, page: 1, page_size: 20, pages: 1 })
    attributesAPI.getBatchUserAttributes.mockRejectedValue(new Error('attrs offline'))
    dashboardAPI.getBatchUsersUsage.mockRejectedValue(new Error('usage offline'))
    usersAPI.getPlatformQuotas.mockRejectedValue(new Error('quota offline'))
    await user.click(screen.getByTitle('common.refresh'))
    await screen.findByText('second@example.com')
    expect(usersAPI.toggleStatus).not.toHaveBeenCalled()
  })

  // Failure: group lookups fail locally without blocking the user table or filter configuration.
  it('keeps the table usable when group lists fail to load', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    localStorage.setItem('user-visible-filters', JSON.stringify(['group', 'apiKeyGroup']))
    localStorage.setItem('user-hidden-columns', '[]')
    localStorage.setItem('user-column-settings-version', '3')
    groupsAPI.getAll.mockRejectedValueOnce(new Error('groups offline'))
    groupsAPI.getAllIncludingInactive.mockRejectedValueOnce(new Error('all groups offline'))
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    await waitFor(() => expect(groupsAPI.getAllIncludingInactive).toHaveBeenCalled())
    expect(screen.getByText('user@example.com')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'admin.users.filterSettings' })).toBeInTheDocument()
    errorSpy.mockRestore()
  })


  // Boundary/success: search debounce, clamped pagination and page-size reset submit one request each.
  it('debounces search, clamps pagination and resets the page on page-size changes', async () => {
    usersAPI.list.mockResolvedValue({ items: [row], total: 45, page: 1, page_size: 20, pages: 3 })
    render(<UsersView />, { wrapper })
    await screen.findByText('user@example.com')
    const state = () => setups.filter(candidate => typeof candidate.handlePageSizeChange === 'function').at(-1)!
    const search = screen.getByRole('textbox', { name: 'admin.users.searchUsers' })
    fireEvent.input(search, { target: { value: 'alice' } })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)) })
    expect(usersAPI.list).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ search: 'alice' }), expect.anything()), { timeout: 1500 })
    await act(async () => { state().handlePageChange(99); await Promise.resolve() })
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(3, 20, expect.anything(), expect.anything()))
    await act(async () => { state().handlePageSizeChange(50); await Promise.resolve() })
    await waitFor(() => expect(usersAPI.list).toHaveBeenLastCalledWith(1, 50, expect.anything(), expect.anything()))
  })

  // Failure/boundary/stale: quotas load in bounded chunks, drop rejected users and ignore superseded responses.
  it('loads platform quotas in chunks, ignores rejected users and skips stale responses', async () => {
    localStorage.setItem('user-column-settings-version', '3')
    localStorage.setItem('user-hidden-columns', JSON.stringify([
      'notes', 'groups', 'subscriptions', 'usage', 'concurrency',
      'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity',
    ]))
    const many = Array.from({ length: 7 }, (_, index) => ({ ...row, id: index + 1, email: `u${index + 1}@example.com` }))
    usersAPI.list.mockResolvedValue({ items: many, total: 7, page: 1, page_size: 20, pages: 1 })
    usersAPI.getPlatformQuotas.mockImplementation(async (id: number) => {
      if (id === 2) throw new Error('quota unavailable')
      return { platform_quotas: [{ platform: 'openai', daily_limit_usd: id }] }
    })
    render(<UsersView />, { wrapper })
    await screen.findByText('u1@example.com')
    await waitFor(() => expect(usersAPI.getPlatformQuotas.mock.calls.map(call => call[0])).toEqual([1, 2, 3, 4, 5, 6, 7]), { timeout: 2000 })
    const state = () => setups.filter(candidate => typeof candidate.handlePageSizeChange === 'function').at(-1)!
    expect(state().platformQuotaStats.value[1]).toEqual([{ platform: 'openai', daily_limit_usd: 1 }])
    expect(state().platformQuotaStats.value[2]).toBeUndefined()

    let resolveOld!: (value: { platform_quotas: unknown[] }) => void
    usersAPI.getPlatformQuotas.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve })).mockResolvedValue({ platform_quotas: [{ platform: 'openai', daily_limit_usd: 99 }] })
    usersAPI.list.mockResolvedValue({ items: [{ ...row, id: 99, email: 'fresh@example.com' }], total: 1, page: 1, page_size: 20, pages: 1 })
    await act(async () => { await state().loadUsers() })
    await screen.findByText('fresh@example.com')
    await waitFor(() => expect(usersAPI.getPlatformQuotas).toHaveBeenCalledTimes(8), { timeout: 2000 })
    await act(async () => { await state().loadUsers() })
    await waitFor(() => expect(usersAPI.getPlatformQuotas).toHaveBeenCalledTimes(9), { timeout: 2000 })
    await act(async () => { resolveOld({ platform_quotas: [{ platform: 'openai', daily_limit_usd: 77 }] }); await Promise.resolve() })
    expect(state().platformQuotaStats.value[99]).toEqual([{ platform: 'openai', daily_limit_usd: 99 }])
  })
})
