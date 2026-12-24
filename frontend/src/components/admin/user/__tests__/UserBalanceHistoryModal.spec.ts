import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount } from '@vue/test-utils'

import UserBalanceHistoryModal from '../UserBalanceHistoryModal.vue'

const { getHistory, showError } = vi.hoisted(() => ({
  getHistory: vi.fn(),
  showError: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    users: { getUserBalanceHistory: getHistory }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showError })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        params ? `${key}:${JSON.stringify(params)}` : key
    })
  }
})

const makeUser = (overrides: Record<string, unknown> = {}) => ({
  id: 42,
  email: 'member@example.com',
  username: 'member',
  balance: 12.5,
  notes: 'VIP',
  created_at: '2026-01-01T00:00:00Z',
  ...overrides
})

const historyItem = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  type: 'balance',
  value: 10,
  created_at: '2026-02-01T00:00:00Z',
  used_at: null,
  notes: '',
  code: 'CODE1234567890',
  ...overrides
})

const SelectStub = {
  props: ['modelValue', 'options'],
  emits: ['update:modelValue', 'change'],
  template: '<select :value="modelValue"><option v-for="o in options" :key="String(o.value)" :value="o.value">{{ o.label }}</option></select>'
}

const PaginationStub = {
  props: ['total', 'page', 'pageSize', 'embedded', 'disabled', 'showPageSizeSelector'],
  emits: ['update:page'],
  template: '<button data-test="next-page" @click="$emit(\'update:page\', 2)">next</button>'
}

const mountModal = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(UserBalanceHistoryModal, {
    props: {
      show: false,
      user: makeUser(),
      ...props
    },
    global: {
      stubs: {
        BaseDialog: {
          props: ['show', 'title', 'width', 'closeOnClickOutside', 'zIndex'],
          emits: ['close'],
          template: '<div v-if="show"><slot /></div>'
        },
        Select: SelectStub,
        Pagination: PaginationStub,
        Icon: true
      }
    }
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

describe('UserBalanceHistoryModal', () => {
  beforeEach(() => {
    getHistory.mockReset().mockResolvedValue({
      items: [historyItem()],
      total: 1,
      total_recharged: 100
    })
    showError.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('loads the first page on open with no type filter and shows the user summary', async () => {
    const wrapper = await mountModal()

    expect(getHistory).toHaveBeenCalledWith(42, 1, 15, undefined)
    expect(wrapper.text()).toContain('member@example.com')
    expect(wrapper.text()).toContain('member')
    expect(wrapper.text()).toContain('admin.users.notes')
    expect(wrapper.text()).toContain('VIP')
    expect(wrapper.text()).toContain('$12.50')
    expect(wrapper.text()).toContain('$100.00')
    expect(wrapper.text()).toContain('redeem.balanceAddedRedeem')
    expect(wrapper.text()).toContain('+$10.00')
  })

  it('renders deletion and balance badges, notes truncation and admin adjustment marker', async () => {
    getHistory.mockResolvedValue({
      items: [
        historyItem({ id: 1, type: 'admin_balance', value: -5, notes: 'x'.repeat(80) }),
        historyItem({ id: 2, type: 'subscription', value: 30, validity_days: 30, group: { name: 'Pro' } }),
        historyItem({ id: 3, type: 'subscription', value: 7 }),
        historyItem({ id: 4, type: 'concurrency', value: 4 }),
        historyItem({ id: 5, type: 'admin_concurrency', value: -2 }),
        historyItem({ id: 6, type: 'affiliate_balance', value: 1 }),
        historyItem({ id: 7, type: 'unknown', value: 3 })
      ],
      total: 7,
      total_recharged: 0
    })
    const wrapper = await mountModal({ user: makeUser({ deleted_at: '2026-03-01T00:00:00Z', notes: '' }) })

    const text = wrapper.text()
    expect(text).toContain('admin.usage.userDeletedBadge')
    expect(text).toContain('redeem.balanceDeductedAdmin')
    expect(text).toContain('$-5.00')
    expect(text).toContain('redeem.adminAdjustment')
    expect(text).toContain(`${'x'.repeat(55)}...`)
    expect(text).not.toContain('x'.repeat(60))
    expect(text).toContain('30d - Pro')
    expect(text).toContain('7d')
    expect(text).toContain('+4')
    expect(text).toContain('-2')
    expect(text).toContain('redeem.balanceAddedAffiliate')
    expect(text).toContain('common.unknown')
    expect(text).toContain('CODE1234...')
  })

  it('reloads with the selected type filter and page updates', async () => {
    getHistory.mockResolvedValue({ items: [historyItem()], total: 16, total_recharged: 0 })
    const wrapper = await mountModal()

    const select = wrapper.getComponent(SelectStub)
    select.vm.$emit('update:modelValue', 'admin_balance')
    select.vm.$emit('change')
    await flushPromises()
    expect(getHistory).toHaveBeenLastCalledWith(42, 1, 15, 'admin_balance')

    await wrapper.get('[data-test="next-page"]').trigger('click')
    await flushPromises()
    expect(getHistory).toHaveBeenLastCalledWith(42, 2, 15, 'admin_balance')
    expect((wrapper.vm as any).currentPage).toBe(2)
  })

  it('shows an empty state and hides pagination when no history exists', async () => {
    getHistory.mockResolvedValue({ items: [], total: 0, total_recharged: 0 })
    const wrapper = await mountModal()

    expect(wrapper.text()).toContain('admin.users.noBalanceHistory')
    expect(wrapper.find('[data-test="next-page"]').exists()).toBe(false)
  })

  it('emits deposit and withdraw actions unless actions are hidden', async () => {
    const wrapper = await mountModal()
    expect(wrapper.findAll('button').find(button => button.text().includes('admin.users.deposit'))).toBeDefined()
    await wrapper.findAll('button').find(button => button.text().includes('admin.users.deposit'))!.trigger('click')
    await wrapper.findAll('button').find(button => button.text().includes('admin.users.withdraw'))!.trigger('click')
    expect(wrapper.emitted('deposit')).toHaveLength(1)
    expect(wrapper.emitted('withdraw')).toHaveLength(1)
    wrapper.unmount()

    const hidden = await mountModal({ hideActions: true })
    expect(hidden.text()).not.toContain('admin.users.deposit')
    expect(hidden.text()).not.toContain('admin.users.withdraw')
  })

  it('keeps the modal usable when history loading fails', async () => {
    expectConsoleDiagnostic('error', 'Failed to load balance history:')
    getHistory.mockRejectedValueOnce(new Error('history unavailable'))
    const wrapper = await mountModal()
    const vm = wrapper.vm as any

    expect(vm.loading).toBe(false)
    expect(wrapper.text()).toContain('admin.users.noBalanceHistory')
  })

  it('does not fetch history without a user on open', async () => {
    const wrapper = await mountModal({ user: null })
    expect(getHistory).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('member@example.com')
  })
})
