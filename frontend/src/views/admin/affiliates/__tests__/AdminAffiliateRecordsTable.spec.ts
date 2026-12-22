import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, shallowMount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import AdminAffiliateRecordsTable from '../AdminAffiliateRecordsTable.vue'
import AdminAffiliateInvitesView from '../AdminAffiliateInvitesView.vue'
import AdminAffiliateRebatesView from '../AdminAffiliateRebatesView.vue'
import AdminAffiliateTransfersView from '../AdminAffiliateTransfersView.vue'
import type { AffiliateInviteRecord, AffiliateTransferRecord, AffiliateUserOverview } from '@/api/admin/affiliates'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  listInviteRecords: vi.fn(),
  listRebateRecords: vi.fn(),
  listTransferRecords: vi.fn(),
  getUserOverview: vi.fn(),
  showError: vi.fn(),
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError: mocks.showError }) }))
vi.mock('@/utils/apiError', () => ({ extractI18nErrorMessage: (error: Error) => error.message }))
vi.mock('@/api/admin/affiliates', () => {
  const affiliatesAPI = {
    listInviteRecords: mocks.listInviteRecords,
    listRebateRecords: mocks.listRebateRecords,
    listTransferRecords: mocks.listTransferRecords,
    getUserOverview: mocks.getUserOverview,
  }
  return { affiliatesAPI, default: affiliatesAPI }
})

const DataTableStub = defineComponent({
  name: 'DataTable',
  props: { columns: { type: Array, default: () => [] }, data: { type: Array, default: () => [] }, loading: Boolean },
  emits: ['sort'],
  setup(props, { slots }) {
    return () => h('div', { class: 'records' }, (props.data as Record<string, unknown>[]).map((row, rowIndex) =>
      h('div', { class: 'record', key: rowIndex }, (props.columns as Array<{ key: string }>).map(column =>
        h('div', { class: `cell-${column.key}`, key: column.key }, [
          slots[`cell-${column.key}`]?.({ row, value: row[column.key] }) ?? String(row[column.key] ?? ''),
        ])
      ))
    ))
  },
})
const PaginationStub = defineComponent({
  name: 'Pagination',
  props: ['page', 'total', 'pageSize'],
  emits: ['update:page', 'update:pageSize'],
  template: '<div class="pagination" />',
})
const DateTimePickerStub = defineComponent({
  name: 'DateTimePicker',
  props: ['modelValue', 'type', 'title', 'ariaLabel'],
  emits: ['update:modelValue', 'change'],
  template: '<div class="date-picker" />',
})
const BaseDialogStub = defineComponent({
  name: 'BaseDialog',
  props: ['show', 'title'],
  emits: ['close'],
  template: '<section v-if="show" :data-dialog="title"><button class="close-dialog" @click="$emit(\'close\')">close</button><slot /></section>',
})

function mountTable(type: 'invites' | 'rebates' | 'transfers' = 'invites') {
  return mount(AdminAffiliateRecordsTable, {
    props: { type },
    global: { stubs: {
      AppLayout: { template: '<main><slot /></main>' },
      TablePageLayout: { template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>' },
      DataTable: DataTableStub,
      Pagination: PaginationStub,
      DateTimePicker: DateTimePickerStub,
      BaseDialog: BaseDialogStub,
      Icon: true,
      OrderStatusBadge: { props: ['status'], template: '<span>{{ status }}</span>' },
    } },
  })
}

function invite(overrides: Partial<AffiliateInviteRecord> = {}): AffiliateInviteRecord {
  return {
    inviter_id: 1, inviter_email: 'inviter@example.com', inviter_username: 'inviter',
    invitee_id: 2, invitee_email: 'invitee@example.com', invitee_username: 'invitee',
    aff_code: 'AFF1', successful: true, total_rebate: 12.5, created_at: '2026-01-02T03:04:05Z',
    ...overrides,
  }
}

function transfer(overrides: Partial<AffiliateTransferRecord> = {}): AffiliateTransferRecord {
  return {
    ledger_id: 1, user_id: 3, user_email: 'user@example.com', username: 'user', amount: 4.5,
    balance_after: null, available_quota_after: null, frozen_quota_after: null, history_quota_after: null,
    snapshot_available: false, created_at: '2026-01-02T03:04:05Z', ...overrides,
  }
}

function overview(userId: number, email: string): AffiliateUserOverview {
  return {
    user_id: userId, email, username: email.split('@')[0], aff_code: `AFF${userId}`, rebate_rate_percent: 12.5,
    invited_count: 4, successful_invitee_count: 3, rebated_invitee_count: 2, available_quota: 20, history_quota: 30,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function clickUser(wrapper: ReturnType<typeof mountTable>, email: string) {
  const button = wrapper.findAll('button').find(item => item.text() === email)
  expect(button).toBeDefined()
  await button!.trigger('click')
}

describe('admin affiliate route wrappers', () => {
  it.each([
    [AdminAffiliateInvitesView, 'invites'],
    [AdminAffiliateRebatesView, 'rebates'],
    [AdminAffiliateTransfersView, 'transfers'],
  ] as const)('passes the route record type to the shared table', (component, type) => {
    const wrapper = shallowMount(component, { global: { stubs: { AdminAffiliateRecordsTable: { name: 'AdminAffiliateRecordsTable', props: ['type'], template: '<div />' } } } })
    expect(wrapper.getComponent({ name: 'AdminAffiliateRecordsTable' }).props('type')).toBe(type)
  })
})

describe('AdminAffiliateRecordsTable', () => {
  beforeEach(() => {
    window.localStorage.clear()
    for (const mock of Object.values(mocks)) mock.mockReset()
    mocks.listInviteRecords.mockResolvedValue({ items: [], total: 0 })
    mocks.listRebateRecords.mockResolvedValue({ items: [], total: 0 })
    mocks.listTransferRecords.mockResolvedValue({ items: [], total: 0 })
    mocks.getUserOverview.mockResolvedValue(overview(1, 'overview@example.com'))
  })

  afterEach(() => { vi.useRealTimers() })

  it('loads invite records with normalized filters, sort and timezone and renders their cells', async () => {
    mocks.listInviteRecords.mockResolvedValue({ items: [invite()], total: 41 })
    const wrapper = mountTable()
    await flushPromises()

    expect(mocks.listInviteRecords).toHaveBeenCalledWith({
      page: 1, page_size: 20, search: undefined, start_at: undefined, end_at: undefined,
      sort_by: 'created_at', sort_order: 'desc', timezone: expect.any(String),
    })
    expect(wrapper.getComponent(DataTableStub).props('data')).toEqual([invite()])
    expect(wrapper.getComponent(PaginationStub).props()).toMatchObject({ page: 1, total: 41, pageSize: 20 })
    expect(wrapper.get('.cell-inviter').text()).toContain('inviter@example.com')
    expect(wrapper.get('.cell-aff_code').text()).toBe('AFF1')
    expect(wrapper.get('.cell-successful').text()).toBe('affiliate.invitees.successful')
  })

  it('uses the rebate endpoint and preserves existing rows while reporting a refresh failure', async () => {
    const wrapper = mountTable('rebates')
    await flushPromises()
    expect(mocks.listRebateRecords).toHaveBeenCalledOnce()
    mocks.listRebateRecords.mockRejectedValueOnce(new Error('rebates unavailable'))
    await wrapper.get('button[title="common.refresh"]').trigger('click')
    await flushPromises()

    expect(mocks.showError).toHaveBeenCalledWith('rebates unavailable')
    expect(wrapper.getComponent(DataTableStub).props('loading')).toBe(false)
    expect(wrapper.getComponent(DataTableStub).props('data')).toEqual([])
  })

  it('renders missing transfer snapshots as placeholders and opens the transfer user overview', async () => {
    mocks.listTransferRecords.mockResolvedValue({ items: [transfer()], total: 1 })
    mocks.getUserOverview.mockResolvedValue(overview(3, 'user@example.com'))
    const wrapper = mountTable('transfers')
    await flushPromises()

    expect(mocks.listTransferRecords).toHaveBeenCalledOnce()
    expect(wrapper.get('.cell-balance_after').text()).toBe('-')
    expect(wrapper.get('.cell-available_quota_after').text()).toBe('-')
    await clickUser(wrapper, 'user@example.com')
    await flushPromises()
    expect(mocks.getUserOverview).toHaveBeenCalledWith(3)
  })

  it.each([
    ['{bad json', 'created_at'],
    [JSON.stringify({ key: 'email', order: 'asc' }), 'created_at'],
    [JSON.stringify({ key: 'amount', order: 'sideways' }), 'amount'],
  ])('normalizes invalid persisted sort state', async (stored, expectedKey) => {
    window.localStorage.setItem('admin-affiliate-transfers-table-sort', stored)
    mountTable('transfers')
    await flushPromises()

    expect(mocks.listTransferRecords).toHaveBeenCalledWith(expect.objectContaining({
      sort_by: expectedKey, sort_order: 'desc',
    }))
  })

  it('applies a valid persisted sort and resets to page one after sorting', async () => {
    window.localStorage.setItem('admin-affiliate-transfers-table-sort', JSON.stringify({ key: 'amount', order: 'asc' }))
    const wrapper = mountTable('transfers')
    await flushPromises()
    expect(mocks.listTransferRecords).toHaveBeenLastCalledWith(expect.objectContaining({ sort_by: 'amount', sort_order: 'asc' }))

    wrapper.getComponent(DataTableStub).vm.$emit('sort', 'created_at', 'desc')
    await flushPromises()
    expect(mocks.listTransferRecords).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sort_by: 'created_at', sort_order: 'desc' }))
  })

  it('debounces search, trims it, combines date filters and resets pagination', async () => {
    vi.useFakeTimers()
    const wrapper = mountTable()
    await flushPromises()
    mocks.listInviteRecords.mockClear()

    await wrapper.get('input[type="text"]').setValue('  alice  ')
    await vi.advanceTimersByTimeAsync(299)
    expect(mocks.listInviteRecords).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.listInviteRecords).toHaveBeenCalledOnce()

    const pickers = wrapper.findAllComponents(DateTimePickerStub)
    pickers[0].vm.$emit('update:modelValue', '2026-01-01')
    pickers[0].vm.$emit('change')
    pickers[1].vm.$emit('update:modelValue', '2026-01-31')
    pickers[1].vm.$emit('change')
    await flushPromises()

    expect(mocks.listInviteRecords).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1, search: 'alice', start_at: '2026-01-01', end_at: '2026-01-31',
    }))
  })

  it('cancels a pending debounce and ignores a late failure after unmount', async () => {
    vi.useFakeTimers()
    const pending = deferred<{ items: never[]; total: number }>()
    mocks.listInviteRecords.mockReturnValueOnce(pending.promise)
    const wrapper = mountTable()
    await wrapper.get('input[type="text"]').setValue('later')
    wrapper.unmount()
    pending.reject(new Error('late failure'))
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()

    expect(mocks.listInviteRecords).toHaveBeenCalledOnce()
    expect(mocks.showError).not.toHaveBeenCalled()
  })

  it('keeps the newest page when an older request resolves later', async () => {
    const first = deferred<{ items: AffiliateInviteRecord[]; total: number }>()
    const second = deferred<{ items: AffiliateInviteRecord[]; total: number }>()
    mocks.listInviteRecords.mockResolvedValueOnce({ items: [], total: 21 }).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const wrapper = mountTable()
    await flushPromises()
    wrapper.getComponent(PaginationStub).vm.$emit('update:page', 2)
    await wrapper.get('button[title="common.refresh"]').trigger('click')
    second.resolve({ items: [invite({ invitee_email: 'new@example.com' })], total: 21 })
    await flushPromises()
    first.resolve({ items: [invite({ invitee_email: 'old@example.com' })], total: 99 })
    await flushPromises()

    expect(wrapper.getComponent(DataTableStub).props('data')).toEqual([invite({ invitee_email: 'new@example.com' })])
    expect(wrapper.getComponent(PaginationStub).props()).toMatchObject({ page: 2, total: 21 })
  })

  it('does not show a stale error or clear loading for the newest request', async () => {
    const first = deferred<{ items: AffiliateInviteRecord[]; total: number }>()
    const second = deferred<{ items: AffiliateInviteRecord[]; total: number }>()
    mocks.listInviteRecords.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const wrapper = mountTable()
    wrapper.getComponent(DataTableStub).vm.$emit('sort', 'total_rebate', 'asc')
    first.reject(new Error('stale'))
    await flushPromises()
    expect(wrapper.getComponent(DataTableStub).props('loading')).toBe(true)

    second.resolve({ items: [invite()], total: 1 })
    await flushPromises()
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(wrapper.getComponent(DataTableStub).props('loading')).toBe(false)
  })

  it('opens a user overview and renders its aggregate values', async () => {
    mocks.listInviteRecords.mockResolvedValue({ items: [invite()], total: 1 })
    mocks.getUserOverview.mockResolvedValue(overview(1, 'overview@example.com'))
    const wrapper = mountTable()
    await flushPromises()
    await clickUser(wrapper, 'inviter@example.com')
    await flushPromises()

    expect(mocks.getUserOverview).toHaveBeenCalledWith(1)
    const dialog = wrapper.get('[data-dialog="admin.affiliates.overview.title"]')
    expect(dialog.text()).toContain('overview@example.com')
    expect(dialog.text()).toContain('12.5%')
    expect(dialog.text()).toContain('$20.00')
  })

  it('closes the overview and reports a failed lookup', async () => {
    mocks.listInviteRecords.mockResolvedValue({ items: [invite()], total: 1 })
    mocks.getUserOverview.mockRejectedValue(new Error('overview forbidden'))
    const wrapper = mountTable()
    await flushPromises()
    await clickUser(wrapper, 'inviter@example.com')
    await flushPromises()

    expect(mocks.showError).toHaveBeenCalledWith('overview forbidden')
    expect(wrapper.find('[data-dialog="admin.affiliates.overview.title"]').exists()).toBe(false)
  })

  it('ignores an older overview response after another user is selected', async () => {
    mocks.listInviteRecords.mockResolvedValue({ items: [invite()], total: 1 })
    const first = deferred<AffiliateUserOverview>()
    const second = deferred<AffiliateUserOverview>()
    mocks.getUserOverview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const wrapper = mountTable()
    await flushPromises()
    await clickUser(wrapper, 'inviter@example.com')
    await clickUser(wrapper, 'invitee@example.com')
    second.resolve(overview(2, 'new@example.com'))
    await flushPromises()
    first.resolve(overview(1, 'old@example.com'))
    await flushPromises()

    const dialog = wrapper.get('[data-dialog="admin.affiliates.overview.title"]')
    expect(dialog.text()).toContain('new@example.com')
    expect(dialog.text()).not.toContain('old@example.com')
  })

  it('invalidates an in-flight overview when the dialog is closed', async () => {
    mocks.listInviteRecords.mockResolvedValue({ items: [invite()], total: 1 })
    const pending = deferred<AffiliateUserOverview>()
    mocks.getUserOverview.mockReturnValueOnce(pending.promise)
    const wrapper = mountTable()
    await flushPromises()
    await clickUser(wrapper, 'inviter@example.com')
    await wrapper.get('.close-dialog').trigger('click')
    pending.resolve(overview(1, 'late@example.com'))
    await flushPromises()

    expect(wrapper.find('[data-dialog="admin.affiliates.overview.title"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('late@example.com')
  })
})
