import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount } from '@vue/test-utils'

import type { AdminUser } from '@/types'
import UsersView from '../UsersView.vue'

const {
  listUsers,
  toggleStatus,
  deleteUser,
  showError,
  showSuccess,
  getAllGroups,
  getAllIncludingInactive,
  getPlatformQuotas,
  getBatchUsersUsage,
  listEnabledDefinitions,
  getBatchUserAttributes
} = vi.hoisted(() => ({
  listUsers: vi.fn(),
  toggleStatus: vi.fn(),
  deleteUser: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  getAllGroups: vi.fn(),
  getAllIncludingInactive: vi.fn(),
  getPlatformQuotas: vi.fn(),
  getBatchUsersUsage: vi.fn(),
  listEnabledDefinitions: vi.fn(),
  getBatchUserAttributes: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    users: {
      list: listUsers,
      toggleStatus,
      delete: deleteUser,
      getPlatformQuotas
    },
    groups: {
      getAll: getAllGroups,
      getAllIncludingInactive
    },
    dashboard: {
      getBatchUsersUsage
    },
    userAttributes: {
      listEnabledDefinitions,
      getBatchUserAttributes
    }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError,
    showSuccess
  })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: { count?: number; email?: string }) =>
        params?.count !== undefined
          ? `${key}:${params.count}`
          : params?.email !== undefined
            ? `${key}:${params.email}`
            : key
    })
  }
})

const createAdminUser = (overrides: Partial<AdminUser> = {}): AdminUser => ({
  id: 42,
  username: 'scoped-user',
  email: 'scoped@example.com',
  role: 'user',
  balance: 0,
  concurrency: 1,
  status: 'active',
  allowed_groups: [],
  balance_notify_enabled: false,
  balance_notify_threshold: null,
  balance_notify_extra_emails: [],
  created_at: '2026-04-17T00:00:00Z',
  updated_at: '2026-04-17T00:00:00Z',
  notes: '',
  last_active_at: '2026-04-16T02:00:00Z',
  last_used_at: '2026-04-17T02:00:00Z',
  current_concurrency: 0,
  ...overrides
})

const DataTableStub = {
  props: ['columns', 'data', 'selectedKeys'],
  emits: ['sort', 'update:selectedKeys'],
  template: `
    <div>
      <div data-test="columns">{{ columns.map(col => col.key).join(',') }}</div>
      <div data-test="row-order">{{ data.map(row => row.email).join(',') }}</div>
      <div data-test="selected-keys">{{ (selectedKeys || []).join(',') }}</div>
      <button data-test="sort-last-used" @click="$emit('sort', 'last_used_at', 'desc')">sort</button>
      <button
        v-for="row in data"
        :key="'select-' + row.id"
        :data-test="'select-' + row.id"
        @click="$emit('update:selectedKeys', Array.from(new Set([...(selectedKeys || []), row.id])))"
      >
        select
      </button>
      <template v-for="col in columns" :key="col.key">
        <slot :name="'header-' + col.key" :column="col" />
      </template>
      <div v-for="row in data" :key="row.id">
        <slot name="cell-last_used_at" :value="row.last_used_at" :row="row" />
      </div>
    </div>
  `
}

const PaginationStub = {
  emits: ['update:page'],
  template: '<button data-test="next-page" @click="$emit(\'update:page\', 2)">next</button>'
}

const BulkEditUserModalStub = {
  props: ['show', 'selectedIds'],
  emits: ['close', 'success'],
  template: `
    <div v-if="show" data-test="bulk-modal">
      <span data-test="bulk-modal-ids">{{ selectedIds.join(',') }}</span>
      <button data-test="bulk-success" @click="$emit('success', selectedIds.length)">success</button>
    </div>
  `
}

const mountBulkDeleteView = () => mount(UsersView, {
  global: {
    stubs: {
      AppLayout: { template: '<div><slot /></div>' },
      TablePageLayout: {
        template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>'
      },
      DataTable: DataTableStub,
      Pagination: PaginationStub,
      ConfirmDialog: {
        props: ['show', 'message'],
        emits: ['confirm', 'cancel'],
        template: `<div v-if="show" data-test="delete-dialog">
          <span>{{ message }}</span>
          <button data-test="confirm-delete" @click="$emit('confirm')">confirm</button>
          <button data-test="cancel-delete" @click="$emit('cancel')">cancel</button>
        </div>`
      },
      EmptyState: true,
      GroupBadge: true,
      Select: true,
      UserAttributesConfigModal: true,
      UserConcurrencyCell: true,
      UserCreateModal: true,
      UserEditModal: true,
      BulkEditUserModal: true,
      UserPlatformQuotaModal: true,
      UserApiKeysModal: true,
      UserAllowedGroupsModal: true,
      UserBalanceModal: true,
      UserBalanceHistoryModal: true,
      GroupReplaceModal: true,
      Icon: true,
      Teleport: true
    }
  }
})

describe('admin UsersView', () => {
  beforeEach(() => {
    vi.useRealTimers()
    localStorage.clear()

    listUsers.mockReset()
    toggleStatus.mockReset()
    deleteUser.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
    getAllGroups.mockReset()
    getAllIncludingInactive.mockReset()
    getPlatformQuotas.mockReset()
    getBatchUsersUsage.mockReset()
    listEnabledDefinitions.mockReset()
    getBatchUserAttributes.mockReset()

    listUsers.mockResolvedValue({
      items: [createAdminUser()],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1
    })
    getAllGroups.mockResolvedValue([])
    getAllIncludingInactive.mockResolvedValue([])
    getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
    getBatchUsersUsage.mockResolvedValue({ stats: {} })
    listEnabledDefinitions.mockResolvedValue([])
    getBatchUserAttributes.mockResolvedValue({ attributes: {} })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('cancels bulk deletion without deleting or clearing selected users', async () => {
    const wrapper = mountBulkDeleteView()
    await flushPromises()

    expect(wrapper.find('[data-test="bulk-delete-users"]').exists()).toBe(false)
    await wrapper.get('[data-test="select-42"]').trigger('click')
    await wrapper.get('[data-test="bulk-delete-users"]').trigger('click')
    expect(wrapper.get('[data-test="delete-dialog"]').text()).toContain('admin.users.bulkDelete.confirm:1')
    expect(deleteUser).not.toHaveBeenCalled()

    await wrapper.get('[data-test="cancel-delete"]').trigger('click')
    expect(wrapper.find('[data-test="delete-dialog"]').exists()).toBe(false)
    expect(deleteUser).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test="selected-keys"]').text()).toBe('42')
    wrapper.unmount()
  })

  it.each([
    { failedIds: [], remaining: '', deleted: 2 },
    { failedIds: [43], remaining: '43', deleted: 1 },
    { failedIds: [42, 43], remaining: '42,43', deleted: 0 }
  ])('deletes across pages and retains failures: $remaining', async ({ failedIds, remaining, deleted }) => {
    if (failedIds.length) expectConsoleDiagnostic('error', 'Error deleting user:', { count: failedIds.length })
    listUsers.mockImplementation(async (page: number) => ({
      items: [createAdminUser({ id: page === 2 ? 43 : 42 })],
      total: 2, page, page_size: 20, pages: 2
    }))
    deleteUser.mockImplementation(async (id: number) => {
      if (failedIds.includes(id)) throw new Error('Cannot delete user')
    })
    const wrapper = mountBulkDeleteView()
    await flushPromises()
    await wrapper.get('[data-test="select-42"]').trigger('click')
    await wrapper.get('[data-test="next-page"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="select-43"]').trigger('click')
    await wrapper.get('[data-test="bulk-delete-users"]').trigger('click')
    expect(deleteUser).not.toHaveBeenCalled()

    await wrapper.get('[data-test="confirm-delete"]').trigger('click')
    await flushPromises()

    expect(deleteUser.mock.calls).toEqual([[42], [43]])
    expect(wrapper.get('[data-test="selected-keys"]').text()).toBe(remaining)
    expect(wrapper.find('[data-test="delete-dialog"]').exists()).toBe(false)
    if (deleted) {
      expect(showSuccess).toHaveBeenCalledWith(`admin.users.bulkDelete.success:${deleted}`)
      expect(listUsers.mock.lastCall?.[0]).toBe(1)
    } else {
      expect(showSuccess).not.toHaveBeenCalled()
    }
    if (failedIds.length) expect(showError).toHaveBeenCalledWith(`admin.users.bulkDelete.failed:${failedIds.length}`)
    else expect(showError).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('deletes the confirmed selection while preserving users selected during deletion', async () => {
    listUsers.mockResolvedValue({
      items: [createAdminUser({ id: 42 }), createAdminUser({ id: 43 })],
      total: 2, page: 1, page_size: 20, pages: 1
    })
    let finishDelete!: () => void
    deleteUser.mockImplementation(() => new Promise<void>(resolve => { finishDelete = resolve }))
    const wrapper = mountBulkDeleteView()
    await flushPromises()
    await wrapper.get('[data-test="select-42"]').trigger('click')
    await wrapper.get('[data-test="bulk-delete-users"]').trigger('click')
    await wrapper.get('[data-test="confirm-delete"]').trigger('click')
    expect(wrapper.get('[data-test="bulk-delete-users"]').attributes('disabled')).toBeDefined()
    await (wrapper.vm as any).confirmBulkDelete()
    expect(deleteUser).toHaveBeenCalledTimes(1)
    await wrapper.get('[data-test="select-43"]').trigger('click')
    finishDelete()
    await flushPromises()

    expect(deleteUser.mock.calls).toEqual([[42]])
    expect(wrapper.get('[data-test="selected-keys"]').text()).toBe('43')
    wrapper.unmount()
  })

  it('issues one status change per pending action and keeps the user unchanged on failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = mountBulkDeleteView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      const user = createAdminUser()
      let rejectToggle!: (error: unknown) => void
      toggleStatus.mockReturnValueOnce(new Promise((_, reject) => { rejectToggle = reject }))
      const first = vm.handleToggleStatus(user)
      await vm.handleToggleStatus(user)
      expect(toggleStatus).toHaveBeenCalledOnce()
      expect(toggleStatus).toHaveBeenCalledWith(42, 'disabled')

      rejectToggle({ response: { data: { detail: 'cannot disable last admin' } } })
      await first
      expect(vm.users[0].status).toBe('active')
      expect(showError).toHaveBeenCalledWith('cannot disable last admin')
      expect(listUsers).toHaveBeenCalledTimes(1)
      expect(vm.userMutationPending).toBe(false)
    } finally {
      consoleError.mockRestore()
      wrapper.unmount()
    }
  })

  it('keeps a failed single deletion open and prevents a duplicate destructive request', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = mountBulkDeleteView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      const user = createAdminUser()
      vm.handleDelete(user)
      let rejectDelete!: (error: unknown) => void
      deleteUser.mockReturnValueOnce(new Promise((_, reject) => { rejectDelete = reject }))
      const first = vm.confirmDelete()
      await vm.confirmDelete()
      expect(deleteUser).toHaveBeenCalledOnce()
      expect(deleteUser).toHaveBeenCalledWith(42)

      rejectDelete({ response: { data: { detail: 'delete denied' } } })
      await first
      expect(vm.showDeleteDialog).toBe(true)
      expect(vm.deletingUser).toEqual(user)
      expect(vm.users).toHaveLength(1)
      expect(showError).toHaveBeenCalledWith('delete denied')
      expect(listUsers).toHaveBeenCalledTimes(1)
      expect(vm.userMutationPending).toBe(false)
    } finally {
      consoleError.mockRestore()
      wrapper.unmount()
    }
  })

  it('shows active, used, and created activity columns in order and requests last_used_at sort', async () => {
    const wrapper = mount(UsersView, {
      global: {
        stubs: {
          AppLayout: { template: '<div><slot /></div>' },
          TablePageLayout: {
            template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>'
          },
          DataTable: DataTableStub,
          Pagination: true,
          ConfirmDialog: true,
          EmptyState: true,
          GroupBadge: true,
          Select: true,
          UserAttributesConfigModal: true,
          UserConcurrencyCell: true,
          UserCreateModal: true,
          UserEditModal: true,
          BulkEditUserModal: BulkEditUserModalStub,
          UserPlatformQuotaModal: true,
          UserApiKeysModal: true,
          UserAllowedGroupsModal: true,
          UserBalanceModal: true,
          UserBalanceHistoryModal: true,
          GroupReplaceModal: true,
          Icon: true,
          Teleport: true
        }
      }
    })

    await flushPromises()

    const columns = wrapper.get('[data-test="columns"]').text()
    const visibleColumns = columns.split(',')
    expect(visibleColumns.slice(-4, -1)).toEqual(['last_active_at', 'last_used_at', 'created_at'])
    expect(visibleColumns).not.toContain('last_login_at')

    await wrapper.get('[data-test="sort-last-used"]').trigger('click')
    await flushPromises()

    expect(listUsers).toHaveBeenLastCalledWith(
      1,
      20,
      expect.objectContaining({
        sort_by: 'last_used_at',
        sort_order: 'desc'
      }),
      expect.any(Object)
    )
  })

  it('requests global usage sorting and clears it when switching to last_used_at', async () => {
    vi.useFakeTimers()
    localStorage.setItem('user-column-settings-version', '3')
    localStorage.setItem(
      'user-hidden-columns',
      JSON.stringify([
        'notes',
        'groups',
        'subscriptions',
        'concurrency',
        'usage_anthropic',
        'usage_openai',
        'usage_gemini',
        'usage_antigravity',
        'balance_platform_quota'
      ])
    )

    listUsers.mockResolvedValue({
      items: [
        createAdminUser({ id: 1, email: 'last-used-first@example.com' }),
        createAdminUser({ id: 2, email: 'usage-first@example.com' })
      ],
      total: 2,
      page: 1,
      page_size: 20,
      pages: 1
    })
    getBatchUsersUsage.mockResolvedValue({
      stats: {
        1: { user_id: 1, today_actual_cost: 1, total_actual_cost: 1, by_platform: [] },
        2: { user_id: 2, today_actual_cost: 9, total_actual_cost: 9, by_platform: [] }
      }
    })

    const wrapper = mount(UsersView, {
      global: {
        stubs: {
          AppLayout: { template: '<div><slot /></div>' },
          TablePageLayout: {
            template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>'
          },
          DataTable: DataTableStub,
          Pagination: true,
          ConfirmDialog: true,
          EmptyState: true,
          GroupBadge: true,
          Select: true,
          UserAttributesConfigModal: true,
          UserConcurrencyCell: true,
          UserCreateModal: true,
          UserEditModal: true,
          BulkEditUserModal: BulkEditUserModalStub,
          UserPlatformQuotaModal: true,
          UserApiKeysModal: true,
          UserAllowedGroupsModal: true,
          UserBalanceModal: true,
          UserBalanceHistoryModal: true,
          GroupReplaceModal: true,
          Icon: true,
          Teleport: true
        }
      }
    })

    await flushPromises()
    await vi.advanceTimersByTimeAsync(50)
    await flushPromises()

    expect(wrapper.get('[data-test="row-order"]').text()).toBe('last-used-first@example.com,usage-first@example.com')

    await wrapper.get('[data-test="usage-sort-trigger-usage"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="usage-sort-usage-today"]').trigger('click')
    await flushPromises()

    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ sort_by: 'usage_today', sort_order: 'desc' }), expect.any(Object))
    // Keep server order even when the asynchronously loaded page costs disagree.
    await vi.advanceTimersByTimeAsync(50)
    await flushPromises()
    expect(wrapper.get('[data-test="row-order"]').text()).toBe('last-used-first@example.com,usage-first@example.com')
    expect(localStorage.getItem('admin-users-usage-sort')).toContain('"key":"usage"')

    await wrapper.get('[data-test="sort-last-used"]').trigger('click')
    await flushPromises()

    expect(localStorage.getItem('admin-users-usage-sort')).toBeNull()
    expect(wrapper.get('[data-test="row-order"]').text()).toBe('last-used-first@example.com,usage-first@example.com')
    expect(listUsers).toHaveBeenLastCalledWith(
      1,
      20,
      expect.objectContaining({
        sort_by: 'last_used_at',
        sort_order: 'desc'
      }),
      expect.any(Object)
    )
  })

  it('retains restored platform usage sorting across pages and resets the page on sort changes', async () => {
    localStorage.setItem('user-column-settings-version', '3')
    localStorage.setItem('user-hidden-columns', JSON.stringify(['balance_platform_quota', 'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity']))
    localStorage.setItem('admin-users-usage-sort', JSON.stringify({ key: 'usage_openai', metric: 'total', order: 'asc' }))
    listUsers.mockResolvedValue({ items: [createAdminUser()], total: 45, page: 1, page_size: 20, pages: 3 })
    const wrapper = mountBulkDeleteView()
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ sort_by: 'usage_openai_total', sort_order: 'asc' }), expect.any(Object))
    await wrapper.get('[data-test="next-page"]').trigger('click')
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(2, 20, expect.objectContaining({ sort_by: 'usage_openai_total', sort_order: 'asc' }), expect.any(Object))
    await wrapper.get('[data-test="usage-sort-trigger-usage"]').trigger('click')
    await wrapper.get('[data-test="usage-sort-usage-today"]').trigger('click')
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ sort_by: 'usage_today', sort_order: 'desc' }), expect.any(Object))
    await wrapper.get('[data-test="usage-sort-trigger-usage"]').trigger('click')
    await wrapper.get('[data-test="usage-sort-usage-today"]').trigger('click')
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ sort_by: 'usage_today', sort_order: 'asc' }), expect.any(Object))
    await wrapper.get('[data-test="usage-sort-trigger-usage"]').trigger('click')
    await wrapper.get('[data-test="usage-sort-usage-today"]').trigger('click')
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ sort_by: 'created_at', sort_order: 'desc' }), expect.any(Object))
    expect(localStorage.getItem('admin-users-usage-sort')).toBeNull()
    wrapper.unmount()
  })

  it('keeps selected user IDs across pages and clears them after a successful bulk update', async () => {
    let refreshed = false
    listUsers.mockImplementation(async (page: number) => {
      const user = page === 2
        ? createAdminUser({
            id: 43,
            email: refreshed ? 'refreshed-page-two@example.com' : 'page-two@example.com'
          })
        : createAdminUser({ id: 42, email: 'page-one@example.com' })
      return {
        items: [user],
        total: 2,
        page,
        page_size: 20,
        pages: 2
      }
    })

    const wrapper = mount(UsersView, {
      global: {
        stubs: {
          AppLayout: { template: '<div><slot /></div>' },
          TablePageLayout: {
            template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>'
          },
          DataTable: DataTableStub,
          Pagination: PaginationStub,
          ConfirmDialog: true,
          EmptyState: true,
          GroupBadge: true,
          Select: true,
          UserAttributesConfigModal: true,
          UserConcurrencyCell: true,
          UserCreateModal: true,
          UserEditModal: true,
          BulkEditUserModal: BulkEditUserModalStub,
          UserPlatformQuotaModal: true,
          UserApiKeysModal: true,
          UserAllowedGroupsModal: true,
          UserBalanceModal: true,
          UserBalanceHistoryModal: true,
          GroupReplaceModal: true,
          Icon: true,
          Teleport: true
        }
      }
    })

    await flushPromises()

    expect(wrapper.find('[data-test="bulk-edit-limits"]').exists()).toBe(false)
    await wrapper.get('[data-test="select-42"]').trigger('click')
    expect(wrapper.get('[data-test="selected-keys"]').text()).toBe('42')
    expect(wrapper.find('[data-test="bulk-edit-limits"]').exists()).toBe(true)

    await wrapper.get('[data-test="next-page"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="selected-keys"]').text()).toBe('42')

    await wrapper.get('[data-test="select-43"]').trigger('click')
    expect(wrapper.get('[data-test="selected-keys"]').text()).toBe('42,43')

    await wrapper.get('[data-test="bulk-edit-limits"]').trigger('click')
    expect(wrapper.get('[data-test="bulk-modal-ids"]').text()).toBe('42,43')

    const callsBeforeSuccess = listUsers.mock.calls.length
    refreshed = true
    await wrapper.get('[data-test="bulk-success"]').trigger('click')
    await flushPromises()

    expect(listUsers.mock.calls.length).toBeGreaterThan(callsBeforeSuccess)
    expect(wrapper.get('[data-test="row-order"]').text()).toBe('refreshed-page-two@example.com')
    expect(wrapper.find('[data-test="bulk-edit-limits"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="selected-keys"]').text()).toBe('')
  })
})

const RichDataTableStub = {
  props: ['columns', 'data', 'selectedKeys'],
  emits: ['sort', 'update:selectedKeys'],
  template: `
    <div>
      <div data-test="columns">{{ columns.map(col => col.key).join(',') }}</div>
      <div data-test="row-order">{{ data.map(row => row.email).join(',') }}</div>
      <div data-test="selected-keys">{{ (selectedKeys || []).join(',') }}</div>
      <button data-test="sort-last-used" @click="$emit('sort', 'last_used_at', 'desc')">sort</button>
      <template v-for="col in columns" :key="col.key">
        <slot :name="'header-' + col.key" :column="col" />
      </template>
      <div v-for="row in data" :key="row.id" :data-test="'row-' + row.id">
        <template v-for="col in columns" :key="col.key">
          <div :data-test="'cell-' + col.key">
            <slot :name="'cell-' + col.key" :value="row[col.key]" :row="row" />
          </div>
        </template>
      </div>
    </div>
  `
}

const RichPaginationStub = {
  props: ['page', 'total', 'pageSize'],
  emits: ['update:page', 'update:pageSize'],
  template: `
    <div data-test="pagination">
      <button data-test="page-99" @click="$emit('update:page', 99)">page</button>
      <button data-test="page-size-50" @click="$emit('update:pageSize', 50)">size</button>
    </div>
  `
}

const SelectRichStub = {
  props: ['modelValue', 'options'],
  emits: ['update:modelValue', 'change'],
  template: '<div class="select-stub" />'
}

const modalStub = (testid: string) => ({
  props: ['show', 'user', 'operation', 'selectedIds', 'oldGroup', 'allGroups'],
  emits: ['close', 'success', 'deposit', 'withdraw'],
  template: `
    <div v-if="show" :data-test="'${testid}'">
      <span data-test="modal-email">{{ user?.email }}</span>
      <span data-test="modal-operation">{{ operation }}</span>
      <span data-test="modal-ids">{{ (selectedIds || []).join(',') }}</span>
      <button data-test="modal-close" @click="$emit('close')">close</button>
      <button data-test="modal-success" @click="$emit('success')">success</button>
      <button data-test="modal-deposit" @click="$emit('deposit')">deposit</button>
      <button data-test="modal-withdraw" @click="$emit('withdraw')">withdraw</button>
    </div>
  `
})

const ConfirmDialogStub = {
  props: ['show', 'title', 'message', 'danger', 'confirmText'],
  emits: ['confirm', 'cancel'],
  template: `
    <div v-if="show" data-test="confirm-dialog">
      <span data-test="confirm-message">{{ message }}</span>
      <button data-test="confirm-ok" @click="$emit('confirm')">ok</button>
      <button data-test="confirm-cancel" @click="$emit('cancel')">cancel</button>
    </div>
  `
}

function mountRichUsersView() {
  return mount(UsersView, {
    global: {
      stubs: {
        AppLayout: { template: '<div><slot /></div>' },
        TablePageLayout: {
          template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>'
        },
        DataTable: RichDataTableStub,
        Pagination: RichPaginationStub,
        ConfirmDialog: ConfirmDialogStub,
        EmptyState: true,
        GroupBadge: true,
        Select: SelectRichStub,
        UserAttributesConfigModal: modalStub('attributes-modal'),
        UserConcurrencyCell: true,
        PlatformUsageBreakdown: true,
        PlatformCostCell: true,
        UserPlatformQuotaCell: true,
        UserCreateModal: modalStub('create-modal'),
        UserEditModal: modalStub('edit-modal'),
        BulkEditUserModal: modalStub('bulk-edit-modal'),
        UserPlatformQuotaModal: modalStub('quota-modal'),
        UserApiKeysModal: modalStub('api-keys-modal'),
        UserAllowedGroupsModal: modalStub('allowed-groups-modal'),
        UserBalanceModal: modalStub('balance-modal'),
        UserBalanceHistoryModal: modalStub('balance-history-modal'),
        GroupReplaceModal: modalStub('group-replace-modal'),
        Icon: true
      }
    }
  })
}

const richWrappers: Array<ReturnType<typeof mount>> = []

function mountTrackedRichUsersView() {
  const wrapper = mountRichUsersView()
  richWrappers.push(wrapper)
  return wrapper
}

describe('admin UsersView interactions', () => {
  beforeEach(() => {
    vi.useRealTimers()
    localStorage.clear()
    listUsers.mockReset()
    toggleStatus.mockReset()
    deleteUser.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
    getAllGroups.mockReset().mockResolvedValue([])
    getAllIncludingInactive.mockReset().mockResolvedValue([])
    getPlatformQuotas.mockReset().mockResolvedValue({ platform_quotas: [] })
    getBatchUsersUsage.mockReset().mockResolvedValue({ stats: {} })
    listEnabledDefinitions.mockReset().mockResolvedValue([])
    getBatchUserAttributes.mockReset().mockResolvedValue({ attributes: {} })
    listUsers.mockResolvedValue({
      items: [createAdminUser()],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1
    })
  })

  afterEach(() => {
    while (richWrappers.length) richWrappers.pop()!.unmount()
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('edits and toggles non-admin users while forbidding status changes for admins', async () => {
    listUsers.mockResolvedValue({
      items: [
        createAdminUser({ id: 42, email: 'user@example.com', status: 'active' }),
        createAdminUser({ id: 43, email: 'admin@example.com', role: 'admin', status: 'active' }),
        createAdminUser({ id: 44, email: 'disabled@example.com', status: 'disabled' })
      ],
      total: 3,
      page: 1,
      page_size: 20,
      pages: 1
    })
    toggleStatus.mockResolvedValue({})
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()

    expect(wrapper.get('[data-test="row-43"]').text()).not.toContain('admin.users.disable')
    await wrapper.get('[data-test="row-42"]').findAll('button').find(button => button.text() === 'common.edit')!.trigger('click')
    expect(wrapper.get('[data-test="edit-modal"]').text()).toContain('user@example.com')
    await wrapper.get('[data-test="edit-modal"] [data-test="modal-close"]').trigger('click')
    expect(wrapper.find('[data-test="edit-modal"]').exists()).toBe(false)

    await wrapper.get('[data-test="row-42"]').findAll('button').find(button => button.text() === 'admin.users.disable')!.trigger('click')
    await flushPromises()
    expect(toggleStatus).toHaveBeenLastCalledWith(42, 'disabled')
    expect(showSuccess).toHaveBeenLastCalledWith('admin.users.userDisabled')

    await wrapper.get('[data-test="row-44"]').findAll('button').find(button => button.text() === 'admin.users.enable')!.trigger('click')
    await flushPromises()
    expect(toggleStatus).toHaveBeenLastCalledWith(44, 'active')
    expect(showSuccess).toHaveBeenLastCalledWith('admin.users.userEnabled')
    expect(listUsers.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('opens each menu action with the selected user and handles modal callbacks', async () => {
    listUsers.mockResolvedValue({
      items: [
        createAdminUser({ id: 42, email: 'user@example.com' }),
        createAdminUser({ id: 43, email: 'admin@example.com', role: 'admin' })
      ],
      total: 2,
      page: 1,
      page_size: 20,
      pages: 1
    })
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()
    const openMenu = async (id: number) => {
      await wrapper.get(`[data-test="row-${id}"]`).findAll('button')
        .find(button => button.text() === 'common.more')!.trigger('click')
    }
    const menuRoot = () => document.querySelector<HTMLElement>('.action-menu-content')!
    const menuButton = (label: string) =>
      Array.from(menuRoot().querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim() === label)!

    await openMenu(42)
    expect(menuRoot().textContent).toContain('admin.users.withdraw')
    menuButton('admin.users.apiKeys').click()
    await flushPromises()
    expect(wrapper.get('[data-test="api-keys-modal"]').text()).toContain('user@example.com')
    expect(document.querySelector('.action-menu-content')).toBeNull()
    await wrapper.get('[data-test="api-keys-modal"] [data-test="modal-close"]').trigger('click')
    expect(wrapper.find('[data-test="api-keys-modal"]').exists()).toBe(false)

    await openMenu(42)
    menuButton('admin.users.groups').click()
    await flushPromises()
    expect(wrapper.get('[data-test="allowed-groups-modal"]').text()).toContain('user@example.com')
    const callsBeforeSuccess = listUsers.mock.calls.length
    await wrapper.get('[data-test="allowed-groups-modal"] [data-test="modal-success"]').trigger('click')
    await flushPromises()
    expect(listUsers.mock.calls.length).toBeGreaterThan(callsBeforeSuccess)
    await wrapper.get('[data-test="allowed-groups-modal"] [data-test="modal-close"]').trigger('click')
    expect(wrapper.find('[data-test="allowed-groups-modal"]').exists()).toBe(false)

    await openMenu(42)
    menuButton('admin.users.deposit').click()
    await flushPromises()
    expect(wrapper.get('[data-test="balance-modal"] [data-test="modal-operation"]').text()).toBe('add')
    await wrapper.get('[data-test="balance-modal"] [data-test="modal-close"]').trigger('click')

    await openMenu(42)
    menuButton('admin.users.withdraw').click()
    await flushPromises()
    expect(wrapper.get('[data-test="balance-modal"] [data-test="modal-operation"]').text()).toBe('subtract')
    await wrapper.get('[data-test="balance-modal"] [data-test="modal-close"]').trigger('click')

    await openMenu(42)
    menuButton('admin.users.platformQuota.menuItem').click()
    await flushPromises()
    expect(wrapper.get('[data-test="quota-modal"]').text()).toContain('user@example.com')
    await wrapper.get('[data-test="quota-modal"] [data-test="modal-close"]').trigger('click')

    await openMenu(42)
    menuButton('admin.users.balanceHistory').click()
    await flushPromises()
    expect(wrapper.get('[data-test="balance-history-modal"]').text()).toContain('user@example.com')
    await wrapper.get('[data-test="balance-history-modal"] [data-test="modal-deposit"]').trigger('click')
    expect(wrapper.get('[data-test="balance-modal"] [data-test="modal-operation"]').text()).toBe('add')
    await wrapper.get('[data-test="balance-history-modal"] [data-test="modal-withdraw"]').trigger('click')
    expect(wrapper.get('[data-test="balance-modal"] [data-test="modal-operation"]').text()).toBe('subtract')
    await wrapper.get('[data-test="balance-modal"] [data-test="modal-close"]').trigger('click')
    expect(wrapper.find('[data-test="balance-modal"]').exists()).toBe(false)

    await openMenu(42)
    menuButton('common.delete').click()
    await flushPromises()
    expect(wrapper.get('[data-test="confirm-dialog"]').text()).toContain('user@example.com')
    await wrapper.get('[data-test="confirm-cancel"]').trigger('click')
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(false)

    await openMenu(42)
    menuButton('common.delete').click()
    await flushPromises()
    deleteUser.mockResolvedValueOnce(undefined)
    const callsBeforeDelete = listUsers.mock.calls.length
    await wrapper.get('[data-test="confirm-ok"]').trigger('click')
    await flushPromises()
    expect(deleteUser).toHaveBeenCalledWith(42)
    expect(showSuccess).toHaveBeenLastCalledWith('common.success')
    expect(listUsers.mock.calls.length).toBeGreaterThan(callsBeforeDelete)
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(false)

    await openMenu(43)
    expect(menuRoot().textContent).not.toContain('common.delete')
    await flushPromises()
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect(document.querySelector('.action-menu-content')).toBeNull()
  })

  it('toggles column visibility, refreshes dependent data and persists the choice', async () => {
    getBatchUsersUsage.mockResolvedValue({
      stats: { 42: { user_id: 42, today_actual_cost: 1, total_actual_cost: 2, by_platform: [] } }
    })
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()
    const columnButton = wrapper.findAll('button').find(button => button.text().includes('admin.users.columnSettings'))!
    await columnButton.trigger('click')
    const columnsMenu = columnButton.element.parentElement!
    const clickColumn = async (label: string) => {
      const target = Array.from(columnsMenu.querySelectorAll('button')).find(button => button.textContent?.includes(label))!
      ;(target as HTMLButtonElement).click()
      await flushPromises()
    }

    expect(wrapper.get('[data-test="columns"]').text()).not.toContain('notes')
    await clickColumn('admin.users.columns.notes')
    expect(wrapper.get('[data-test="columns"]').text()).toContain('notes')
    expect(JSON.parse(localStorage.getItem('user-hidden-columns')!)).not.toContain('notes')

    const loadCalls = listUsers.mock.calls.length
    await clickColumn('admin.users.columns.subscriptions')
    expect(listUsers.mock.calls.length).toBe(loadCalls + 1)

    await clickColumn('admin.users.columns.usage')
    expect(getBatchUsersUsage).toHaveBeenCalledWith([42])

    getAllGroups.mockResolvedValue([
      { id: 1, name: 'Exclusive One', status: 'active', is_exclusive: true, subscription_type: 'standard' },
      { id: 2, name: 'Public One', status: 'active', is_exclusive: false, subscription_type: 'standard' }
    ])
    await clickColumn('admin.users.columns.groups')
    expect(getAllGroups).toHaveBeenCalledTimes(1)
  })

  it('loads persisted filters and attribute columns with display formatting', async () => {
    vi.useFakeTimers()
    localStorage.setItem('user-column-settings-version', '3')
    localStorage.setItem('user-hidden-columns', JSON.stringify([
      'notes', 'groups', 'subscriptions', 'usage', 'concurrency',
      'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity',
      'balance_platform_quota'
    ]))
    localStorage.setItem('user-visible-filters', JSON.stringify(['role', 'status', 'group', 'apiKeyGroup', 'attr_3']))
    localStorage.setItem('user-filter-values', JSON.stringify({
      role: 'admin',
      status: 'disabled',
      group: 'VIP',
      apiKeyGroup: 5,
      attributes: { 3: 'foo' }
    }))
    listEnabledDefinitions.mockResolvedValue([
      {
        id: 1,
        name: 'Team',
        type: 'multi_select',
        enabled: true,
        options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]
      },
      {
        id: 2,
        name: 'Tier',
        type: 'select',
        enabled: true,
        options: [{ value: 'x', label: 'X-Ray' }]
      },
      { id: 3, name: 'Raw', type: 'text', enabled: true, options: [] }
    ])
    getBatchUserAttributes.mockResolvedValue({
      attributes: {
        42: { 1: '["a","b"]', 2: 'x', 3: 'plain' },
        43: { 1: 'not-json', 2: 'missing', 3: '' }
      }
    })
    listUsers.mockResolvedValue({
      items: [
        createAdminUser({ id: 42, email: 'user@example.com' }),
        createAdminUser({ id: 43, email: 'other@example.com' })
      ],
      total: 2,
      page: 1,
      page_size: 20,
      pages: 1
    })
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({
      role: 'admin',
      status: 'disabled',
      group_name: 'VIP',
      api_key_group_id: 5,
      attributes: { 3: 'foo' }
    }), expect.any(Object))
    expect(getAllGroups).toHaveBeenCalled()
    expect(getAllIncludingInactive).toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(50)
    await flushPromises()
    expect(getBatchUserAttributes).toHaveBeenCalledWith([42, 43])
    const row42 = wrapper.get('[data-test="row-42"]').text()
    expect(row42).toContain('Alpha, Beta')
    expect(row42).toContain('X-Ray')
    expect(row42).toContain('plain')
    const row43 = wrapper.get('[data-test="row-43"]').text()
    expect(row43).toContain('not-json')
    expect(row43).toContain('missing')
    expect(row43).toContain('-')

    const attrInput = wrapper.get('input[placeholder="Raw"]')
    await attrInput.setValue('bar')
    await attrInput.trigger('keyup.enter')
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({
      attributes: { 3: 'bar' }
    }), expect.any(Object))
  })

  it('migrates saved column settings and falls back to defaults on malformed storage', async () => {
    listUsers.mockResolvedValue({
      items: [createAdminUser()],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1
    })
    localStorage.setItem('user-column-settings-version', '1')
    localStorage.setItem('user-hidden-columns', JSON.stringify(['last_login_at', 'notes']))
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()
    const hidden = JSON.parse(localStorage.getItem('user-hidden-columns')!)
    expect(hidden).toContain('notes')
    expect(hidden).not.toContain('last_login_at')
    expect(hidden).toEqual(expect.arrayContaining([
      'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity', 'balance_platform_quota'
    ]))
    expect(localStorage.getItem('user-column-settings-version')).toBe('3')
    wrapper.unmount()

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.setItem('user-hidden-columns', '{broken')
    const fallback = mountTrackedRichUsersView()
    await flushPromises()
    expect(fallback.get('[data-test="columns"]').text()).not.toContain('notes')
    expect(consoleError).toHaveBeenCalled()
  })

  it('debounces search, clamps pagination and resets the page on page-size changes', async () => {
    vi.useFakeTimers()
    listUsers.mockResolvedValue({
      items: [createAdminUser()],
      total: 45,
      page: 1,
      page_size: 20,
      pages: 3
    })
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()
    const search = wrapper.get('input[type="text"]')
    await search.setValue('alice')
    await vi.advanceTimersByTimeAsync(299)
    expect(listUsers).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ search: 'alice' }), expect.any(Object))

    await wrapper.get('[data-test="page-99"]').trigger('click')
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(3, 20, expect.any(Object), expect.any(Object))

    await wrapper.get('[data-test="page-size-50"]').trigger('click')
    await flushPromises()
    expect(listUsers).toHaveBeenLastCalledWith(1, 50, expect.any(Object), expect.any(Object))
  })

  it('loads platform quotas in chunks, ignores rejected users and skips stale responses', async () => {
    vi.useFakeTimers()
    localStorage.setItem('user-column-settings-version', '3')
    localStorage.setItem('user-hidden-columns', JSON.stringify([
      'notes', 'groups', 'subscriptions', 'usage', 'concurrency',
      'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity'
    ]))
    const users = Array.from({ length: 7 }, (_, index) =>
      createAdminUser({ id: index + 1, email: `u${index + 1}@example.com` })
    )
    listUsers.mockResolvedValue({ items: users, total: 7, page: 1, page_size: 20, pages: 1 })
    getPlatformQuotas.mockImplementation(async (id: number) => {
      if (id === 2) throw new Error('quota unavailable')
      return { platform_quotas: [{ platform: 'openai', daily_limit_usd: id }] }
    })
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(50)
    await flushPromises()
    expect(getPlatformQuotas.mock.calls.map(call => call[0])).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect((wrapper.vm as any).platformQuotaStats[1]).toEqual([{ platform: 'openai', daily_limit_usd: 1 }])
    expect((wrapper.vm as any).platformQuotaStats[2]).toBeUndefined()

    const staleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getBatchUsersUsage.mockRejectedValueOnce(new Error('usage unavailable'))
    getBatchUserAttributes.mockRejectedValueOnce(new Error('attributes unavailable'))
    listEnabledDefinitions.mockResolvedValueOnce([{ id: 9, name: 'Team', type: 'text', enabled: true, options: [] }])
    localStorage.setItem('user-hidden-columns', JSON.stringify([]))
    const second = mountTrackedRichUsersView()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(50)
    await flushPromises()
    expect(staleError).toHaveBeenCalled()
    second.unmount()
  })

  it('aborts an older list request so stale results cannot overwrite newer rows', async () => {
    let resolveFirst!: (value: unknown) => void
    listUsers
      .mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ items: [createAdminUser({ id: 44, email: 'fresh@example.com' })], total: 1, page: 1, page_size: 20, pages: 1 })
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()
    await (wrapper.vm as any).loadUsers()
    await flushPromises()
    expect(wrapper.get('[data-test="row-order"]').text()).toBe('fresh@example.com')
    resolveFirst({ items: [createAdminUser({ id: 42, email: 'stale@example.com' })], total: 1, page: 1, page_size: 20, pages: 1 })
    await flushPromises()
    expect(wrapper.get('[data-test="row-order"]').text()).toBe('fresh@example.com')
  })

  it('covers filter helpers, usage sort cycling, selection labels and modal open/close handlers', async () => {
    const wrapper = mountBulkDeleteView()
    await flushPromises()
    const vm = wrapper.vm as any

    vm.attributeDefinitions = [
      { id: 1, name: 'Team', type: 'text', enabled: true, options: [] },
      { id: 2, name: 'Hidden', type: 'text', enabled: false, options: [] },
    ]
    expect(vm.filterableAttributes).toEqual([{ id: 1, name: 'Team', type: 'text', enabled: true, options: [] }])
    expect(vm.builtInFilters.map((item: any) => item.key)).toEqual(['role', 'status', 'group', 'apiKeyGroup'])
    expect(vm.getAttributeDefinition(1)).toMatchObject({ name: 'Team' })
    expect(vm.getAttributeDefinitionName(1)).toBe('Team')
    expect(vm.getAttributeDefinitionName(99)).toBe('99')
    vm.usageStats = { 42: { by_platform: [{ platform: 'openai', requests: 5 }] } }
    expect(vm.getPlatformUsage(42, 'openai')).toEqual({ platform: 'openai', requests: 5 })
    expect(vm.getPlatformUsage(42, 'claude')).toBeUndefined()

    listUsers.mockClear()
    vm.toggleUsageSortMenu('today')
    expect(vm.openUsageSortMenu).toBe('today')
    vm.toggleUsageSortMenu('today')
    expect(vm.openUsageSortMenu).toBeNull()
    vm.toggleUsageSort('today', 'today')
    expect(vm.usageSort).toEqual({ key: 'today', metric: 'today', order: 'desc' })
    expect(vm.isUsageSortActive('today', 'today')).toBe(true)
    expect(vm.getUsageSortOrder('today', 'today')).toBe('desc')
    vm.toggleUsageSort('today', 'today')
    expect(vm.usageSort).toEqual({ key: 'today', metric: 'today', order: 'asc' })
    vm.toggleUsageSort('today', 'today')
    expect(vm.usageSort).toBeNull()
    expect(vm.getUsageSortOrder('today', 'today')).toBeNull()
    vm.clearUsageSort()
    await flushPromises()
    expect(listUsers).toHaveBeenCalled()

    vm.handleSelectedKeysUpdate([1, '2', 2, 3])
    expect(vm.selectedIds).toEqual([1, 2, 3])
    expect(vm.getUserSelectionLabel(createAdminUser({ email: 'a@b.com' }))).toBe('admin.users.bulkLimits.selectUser:a@b.com')

    vm.expandedGroupUserId = null
    vm.toggleExpandedGroup(42)
    expect(vm.expandedGroupUserId).toBe(42)
    vm.toggleExpandedGroup(42)
    expect(vm.expandedGroupUserId).toBeNull()
    expect(vm.getDaysRemaining(new Date(Date.now() + 86400000 * 2).toISOString())).toBe(2)

    listEnabledDefinitions.mockResolvedValueOnce([{ id: 1, name: 'Team', type: 'text', enabled: true, options: [] }])
    vm.showAttributesModal = true
    listUsers.mockClear()
    await vm.handleAttributesModalClose()
    await flushPromises()
    expect(vm.showAttributesModal).toBe(false)
    expect(vm.attributeDefinitions).toHaveLength(1)
    expect(listUsers).toHaveBeenCalled()

    vm.showFilterDropdown = true
    vm.showColumnDropdown = true
    vm.openUsageSortMenu = 'today'
    vm.expandedGroupUserId = 42
    vm.handleClickOutside({ target: document.createElement('div') })
    expect(vm.showFilterDropdown).toBe(false)
    expect(vm.showColumnDropdown).toBe(false)
    expect(vm.openUsageSortMenu).toBeNull()
    expect(vm.expandedGroupUserId).toBeNull()

    vm.toggleBuiltInFilter('role')
    vm.filters.role = 'admin'
    vm.toggleBuiltInFilter('role')
    expect(vm.filters.role).toBe('')
    vm.toggleBuiltInFilter('group')
    expect(getAllGroups).toHaveBeenCalled()
    vm.toggleBuiltInFilter('apiKeyGroup')
    expect(getAllGroups).toHaveBeenCalled()
    vm.toggleBuiltInFilter('apiKeyGroup')
    expect(vm.filters.apiKeyGroup).toBeNull()
    vm.toggleAttributeFilter({ id: 1, name: 'Team', type: 'text', enabled: true, options: [] })
    expect(vm.visibleFilters.has('attr_1')).toBe(true)
    vm.updateAttributeFilter(1, 'core')
    expect(vm.activeAttributeFilters[1]).toBe('core')
    vm.applyFilter()
    await flushPromises()
    vm.toggleAttributeFilter({ id: 1, name: 'Team', type: 'text', enabled: true, options: [] })
    expect(vm.visibleFilters.has('attr_1')).toBe(false)

    const user = createAdminUser({ id: 42, email: 'a@b.com' })
    vm.handleEdit(user)
    expect(vm.showEditModal).toBe(true)
    vm.closeEditModal()
    expect(vm.showEditModal).toBe(false)
    vm.handleViewApiKeys(user)
    expect(vm.showApiKeysModal).toBe(true)
    vm.closeApiKeysModal()
    expect(vm.showApiKeysModal).toBe(false)
    vm.handleAllowedGroups(user)
    expect(vm.showAllowedGroupsModal).toBe(true)
    vm.closeAllowedGroupsModal()
    expect(vm.showAllowedGroupsModal).toBe(false)
    vm.expandedGroupUserId = 42
    vm.openGroupReplace(user, { id: 1, name: 'G' })
    expect(vm.showGroupReplaceModal).toBe(true)
    expect(vm.expandedGroupUserId).toBeNull()
    vm.closeGroupReplaceModal()
    expect(vm.showGroupReplaceModal).toBe(false)
    vm.handlePlatformQuota(user)
    expect(vm.showPlatformQuotaModal).toBe(true)

    vm.handleDeposit(user)
    expect(vm.balanceOperation).toBe('add')
    vm.closeBalanceModal()
    vm.handleWithdraw(user)
    expect(vm.balanceOperation).toBe('subtract')
    vm.closeBalanceModal()
    expect(vm.balanceUser).toBeNull()
    vm.handleBalanceHistory(user)
    expect(vm.showBalanceHistoryModal).toBe(true)
    vm.handleDepositFromHistory()
    expect(vm.showBalanceModal).toBe(true)
    vm.closeBalanceModal()
    vm.handleWithdrawFromHistory()
    expect(vm.balanceOperation).toBe('subtract')
    vm.closeBalanceModal()
    vm.handleBalanceHistory(user)
    vm.closeBalanceHistoryModal()
    expect(vm.balanceHistoryUser).toBeNull()

    vm.activeMenuId = 42
    vm.handleScroll()
    expect(vm.activeMenuId).toBeNull()

    vm.handleDelete(user)
    expect(vm.showDeleteDialog).toBe(true)
    deleteUser.mockResolvedValueOnce(undefined)
    await vm.confirmDelete()
    expect(deleteUser).toHaveBeenCalledWith(42)
    expect(vm.showDeleteDialog).toBe(false)
    deleteUser.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    vm.handleDelete(user)
    await vm.confirmDelete()
    expect(showError).toHaveBeenLastCalledWith('delete denied')
    wrapper.unmount()
  })

  it('opens group replacement and balance/quota modals from rendered table cells', async () => {
    localStorage.setItem('user-hidden-columns', JSON.stringify([
      'notes', 'usage', 'concurrency',
      'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity',
    ]))
    localStorage.setItem('user-column-settings-version', '3')
    getAllGroups.mockResolvedValue([
      { id: 1, name: 'Exclusive A', status: 'active', subscription_type: 'standard', is_exclusive: true, platform: 'openai' },
      { id: 2, name: 'Public A', status: 'active', subscription_type: 'standard', is_exclusive: false, platform: 'openai' },
    ])
    listUsers.mockResolvedValue({
      items: [
        createAdminUser({
          allowed_groups: [1],
          subscriptions: [{
            id: 9,
            expires_at: new Date(Date.now() + 86400000).toISOString(),
            group: { id: 2, name: 'Public A', platform: 'openai', subscription_type: 'standard' },
          }],
        } as Partial<AdminUser>),
        createAdminUser({ id: 43, email: 'plain@example.com', allowed_groups: [] }),
      ],
      total: 2,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    const wrapper = mountTrackedRichUsersView()
    await flushPromises()

    const groupsCell = wrapper.get('[data-test="cell-groups"]')
    expect(groupsCell.text()).toContain('admin.users.exclusiveLabel')
    expect(groupsCell.text()).toContain('admin.users.publicLabel')
    const exclusive = groupsCell.findAll('span').find(item => item.text().includes('admin.users.exclusiveLabel'))!
    await exclusive.trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).expandedGroupUserId).toBe(42)
    expect(groupsCell.text()).toContain('admin.users.clickToReplace')
    const replaceItem = groupsCell.findAll('div').filter(item => item.text() === 'Exclusive A').at(-1)!
    await replaceItem.trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).showGroupReplaceModal).toBe(true)
    expect(wrapper.find('[data-test="group-replace-modal"]').exists()).toBe(true)
    wrapper.get('[data-test="group-replace-modal"] [data-test="modal-close"]').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).showGroupReplaceModal).toBe(false)

    expect(wrapper.get('[data-test="cell-subscriptions"]').text()).not.toContain('admin.users.noSubscription')
    expect(wrapper.findAll('[data-test="cell-subscriptions"]')[1].text()).toContain('admin.users.noSubscription')

    const balanceCell = wrapper.get('[data-test="cell-balance"]')
    await balanceCell.findAll('button')[0].trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="balance-history-modal"]').exists()).toBe(true)
    wrapper.get('[data-test="balance-history-modal"] [data-test="modal-deposit"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="balance-modal"]').exists()).toBe(true)
    wrapper.get('[data-test="balance-modal"] [data-test="modal-close"]').trigger('click')
    await balanceCell.findAll('button')[1].trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="balance-modal"]').exists()).toBe(true)
    wrapper.get('[data-test="balance-modal"] [data-test="modal-close"]').trigger('click')

    await wrapper.get('[data-test="cell-balance_platform_quota"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="quota-modal"]').exists()).toBe(true)
  })
})