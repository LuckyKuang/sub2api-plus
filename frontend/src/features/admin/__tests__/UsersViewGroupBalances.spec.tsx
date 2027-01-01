import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import type { AdminUser } from '@/types'
import UsersView from '../UsersView'

const usersAPI = vi.hoisted(() => ({
  list: vi.fn(),
  getUserGroupBalancesAvailable: vi.fn(),
  getPlatformQuotas: vi.fn(),
  toggleStatus: vi.fn(),
  delete: vi.fn()
}))
const groupsAPI = vi.hoisted(() => ({ getAll: vi.fn(), getAllIncludingInactive: vi.fn() }))
const dashboardAPI = vi.hoisted(() => ({ getBatchUsersUsage: vi.fn() }))

vi.mock('@/api/admin/users', () => ({ default: usersAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/dashboard', () => ({ default: dashboardAPI }))
vi.mock('@/api/admin/userAttributes', () => ({
  default: {
    listEnabledDefinitions: async () => [],
    getBatchUserAttributes: async () => ({ attributes: {} })
  }
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
vi.mock('@/stores/app', () => {
  const state = { showToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }
  return {
    useAppStore: Object.assign(
      (selector?: (s: typeof state) => unknown) => (selector ? selector(state) : state),
      { getState: () => state, subscribe: () => () => undefined }
    )
  }
})

vi.mock('@/components/common/DataTable', () => ({
  DataTable: ({ data, slots }: { data: AdminUser[]; slots?: Record<string, (args: { value: unknown; row: AdminUser }) => ReactNode> }) => (
    <div>
      {data.map(row => (
        <div key={row.id} data-testid="user-row">
          {slots?.['cell-balance']?.({ value: row.balance, row })}
          {slots?.['cell-actions']?.({ value: row, row })}
        </div>
      ))}
    </div>
  )
}))

vi.mock('@/components/admin/user/UserGroupBalancesModal', () => ({
  default: ({ show, user, onClose }: { show: boolean; user: AdminUser | null; onClose: () => void }) =>
    show ? <div data-testid="group-balances-modal"><span data-test="modal-email">{user?.email}</span><button data-test="close-group-balances" onClick={onClose}>close</button></div> : null
}))

vi.mock('@/components/admin/user/UserCreateModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/UserEditModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/BulkEditUserModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/UserPlatformQuotaModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/UserApiKeysModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/UserAllowedGroupsModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/UserBalanceModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/UserBalanceHistoryModal', () => ({ default: () => null }))
vi.mock('@/components/admin/user/GroupReplaceModal', () => ({ default: () => null }))
vi.mock('@/components/user/UserAttributesConfigModal', () => ({ default: () => null }))

const userA = {
  id: 1, email: 'has-gb@example.com', username: 'u1', role: 'user', balance: 10, status: 'active', concurrency: 1, created_at: '2026-01-01T00:00:00Z'
} as unknown as AdminUser

const userB: AdminUser = { ...userA, id: 2, email: 'no-gb@example.com', username: 'u2' }

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  usersAPI.list.mockResolvedValue({ items: [userA, userB], total: 2, page: 1, page_size: 20, pages: 1 })
  usersAPI.getUserGroupBalancesAvailable.mockResolvedValue([{ user_id: 1, available_balance: 12.5 }])
  usersAPI.getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
  groupsAPI.getAll.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  dashboardAPI.getBatchUsersUsage.mockResolvedValue({ stats: {} })
})

describe('UsersViewGroupBalances', () => {
  it('shows balance entry only for users with positive available group balance', async () => {
    render(<UsersView />, { wrapper })

    await waitFor(() => expect(document.querySelectorAll('[data-test="open-group-balances"]')).toHaveLength(1))
    expect(usersAPI.getUserGroupBalancesAvailable).toHaveBeenCalledWith(expect.arrayContaining([1, 2]))

    const triggers = document.querySelectorAll<HTMLButtonElement>('.action-menu-trigger')
    fireEvent.click(triggers[1])
    expect(document.querySelectorAll('[data-test="menu-group-balances"]')).toHaveLength(0)

    fireEvent.click(triggers[0])
    expect(document.querySelectorAll('[data-test="menu-group-balances"]')).toHaveLength(1)
  })

  it('opens group balance modal from balance entry and closes it', async () => {
    render(<UsersView />, { wrapper })

    await waitFor(() => expect(document.querySelectorAll('[data-test="open-group-balances"]')).toHaveLength(1))
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-test="open-group-balances"]')!)

    await waitFor(() => expect(document.querySelector('[data-testid="group-balances-modal"]')).not.toBeNull())
    expect(document.querySelector('[data-test="modal-email"]')?.textContent).toBe('has-gb@example.com')

    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-test="close-group-balances"]')!)
    await waitFor(() => expect(document.querySelector('[data-testid="group-balances-modal"]')).toBeNull())
  })

  it('hides entries when batch availability request fails', async () => {
    usersAPI.getUserGroupBalancesAvailable.mockRejectedValueOnce(new Error('unavailable'))
    render(<UsersView />, { wrapper })

    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 100))
    })
    expect(usersAPI.getUserGroupBalancesAvailable).toHaveBeenCalled()
    expect(document.querySelectorAll('[data-test="open-group-balances"]')).toHaveLength(0)
  })
})
