import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import type { AdminUser } from '@/types'
import UsersView from '../UsersView.vue'

const { listUsers, getUserGroupBalancesAvailable } = vi.hoisted(() => ({
  listUsers: vi.fn(),
  getUserGroupBalancesAvailable: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    users: {
      list: listUsers,
      getUserGroupBalancesAvailable,
      toggleStatus: vi.fn(),
      delete: vi.fn(),
      getPlatformQuotas: vi.fn().mockResolvedValue({ platform_quotas: [] })
    },
    groups: { getAll: vi.fn().mockResolvedValue([]), getAllIncludingInactive: vi.fn().mockResolvedValue([]) },
    dashboard: { getBatchUsersUsage: vi.fn().mockResolvedValue({ stats: {} }) },
    userAttributes: {
      listEnabledDefinitions: vi.fn().mockResolvedValue([]),
      getBatchUserAttributes: vi.fn().mockResolvedValue({ attributes: {} })
    }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  }
})

vi.mock('@/components/admin/user/UserGroupBalancesModal.vue', () => ({
  default: defineComponent({
    props: ['show', 'user'],
    emits: ['close'],
    template: '<div v-if="show" data-testid="group-balances-modal"><span data-test="modal-email">{{ user?.email }}</span><button data-test="close-group-balances" @click="$emit(\'close\')">close</button></div>'
  })
}))

const DataTableStub = defineComponent({
  props: ['data'],
  template: `
    <div>
      <div v-for="row in data" :key="row.id" data-testid="user-row">
        <slot name="cell-balance" :value="row.balance" :row="row" />
        <slot name="cell-actions" :row="row" />
      </div>
    </div>
  `
})

const userA: AdminUser = {
  id: 1, email: 'has-gb@example.com', username: 'u1', role: 'user', balance: 10, status: 'active', concurrency: 1, created_at: '2026-01-01T00:00:00Z'
} as unknown as AdminUser

const userB: AdminUser = {
  ...userA, id: 2, email: 'no-gb@example.com', username: 'u2'
}

const mountView = async () => {
  const wrapper = mount(UsersView, {
    attachTo: document.body,
    global: {
      stubs: {
        teleport: true,
        transition: false,
        AppLayout: { template: '<div><slot /></div>' },
        TablePageLayout: { template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>' },
        DataTable: DataTableStub,
        Pagination: true,
        UserCreateModal: true,
        UserEditModal: true,
        BulkEditUserModal: true,
        UserPlatformQuotaModal: true,
        UserApiKeysModal: true,
        UserAllowedGroupsModal: true,
        UserBalanceModal: true,
        UserBalanceHistoryModal: true,
        GroupReplaceModal: true,
        UserAttributesConfigModal: true,
        ConfirmDialog: true
      }
    }
  })
  await flushPromises()
  await new Promise(resolve => setTimeout(resolve, 80))
  await flushPromises()
  return wrapper
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  listUsers.mockResolvedValue({ items: [userA, userB], total: 2, page: 1, page_size: 20, pages: 1 })
  getUserGroupBalancesAvailable.mockResolvedValue([{ user_id: 1, available_balance: 12.5 }])
})

describe('UsersViewGroupBalances', () => {
  it('shows balance entry only for users with positive available group balance', async () => {
    const wrapper = await mountView()

    expect(getUserGroupBalancesAvailable).toHaveBeenCalledWith(expect.arrayContaining([1, 2]))
    expect(document.querySelectorAll('[data-test="open-group-balances"]')).toHaveLength(1)

    // 无可用分组余额的用户操作菜单也不显示分组余额项
    const triggers = document.querySelectorAll<HTMLButtonElement>('.action-menu-trigger')
    triggers[1].click()
    await flushPromises()
    expect(document.querySelectorAll('[data-test="menu-group-balances"]')).toHaveLength(0)

    triggers[0].click()
    await flushPromises()
    expect(document.querySelectorAll('[data-test="menu-group-balances"]')).toHaveLength(1)
    wrapper.unmount()
  })

  it('opens group balance modal from balance entry and closes it', async () => {
    const wrapper = await mountView()

    const btn = document.querySelector<HTMLButtonElement>('[data-test="open-group-balances"]')
    btn?.click()
    await flushPromises()

    expect(document.querySelector('[data-testid="group-balances-modal"]')).not.toBeNull()
    expect(document.querySelector('[data-test="modal-email"]')?.textContent).toBe('has-gb@example.com')

    document.querySelector<HTMLButtonElement>('[data-test="close-group-balances"]')?.click()
    await flushPromises()
    expect(document.querySelector('[data-testid="group-balances-modal"]')).toBeNull()
    wrapper.unmount()
  })

  it('hides entries when batch availability request fails', async () => {
    getUserGroupBalancesAvailable.mockRejectedValueOnce(new Error('unavailable'))
    const wrapper = await mountView()

    expect(document.querySelectorAll('[data-test="open-group-balances"]')).toHaveLength(0)
    wrapper.unmount()
  })
})
