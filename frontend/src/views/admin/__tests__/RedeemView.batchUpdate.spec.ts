import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import Select from '@/components/common/Select.vue'
import { chooseSelect, openSelect } from '@/__tests__/helpers/select'

import RedeemView from '../RedeemView.vue'

const { listRedeemCodes, batchUpdateRedeemCodes, generateCodes, getPlans, getAllGroups, deleteRedeemCode, batchDeleteRedeemCodes, exportRedeemCodes, copyToClipboard, showSuccess, showError, showInfo } =
  vi.hoisted(() => ({
    listRedeemCodes: vi.fn(),
    batchUpdateRedeemCodes: vi.fn(),
    generateCodes: vi.fn(),
    getPlans: vi.fn(),
    getAllGroups: vi.fn(),
    deleteRedeemCode: vi.fn(),
    batchDeleteRedeemCodes: vi.fn(),
    exportRedeemCodes: vi.fn(),
    copyToClipboard: vi.fn(),
    showSuccess: vi.fn(),
    showError: vi.fn(),
    showInfo: vi.fn()
  }))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    redeem: {
      list: listRedeemCodes,
      generate: generateCodes,
      delete: deleteRedeemCode,
      batchDelete: batchDeleteRedeemCodes,
      batchUpdate: batchUpdateRedeemCodes,
      exportCodes: exportRedeemCodes
    },
    groups: {
      getAll: getAllGroups
    }
  }
}))

vi.mock('@/api/admin/payment', () => ({ adminPaymentAPI: { getPlans } }))

enableAutoUnmount(afterEach)

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showSuccess,
    showError,
    showInfo
  })
}))

vi.mock('@/composables/useClipboard', () => ({
  useClipboard: () => ({
    copyToClipboard
  })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key
    })
  }
})

const DataTableStub = {
  props: ['columns', 'data'],
  template: `
    <table>
      <thead>
        <tr>
          <th v-for="column in columns" :key="column.key">
            <slot :name="'header-' + column.key" :column="column">{{ column.label }}</slot>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in data" :key="row.id">
          <td v-for="column in columns" :key="column.key">
            <slot :name="'cell-' + column.key" :row="row" :value="row[column.key]">
              {{ row[column.key] }}
            </slot>
          </td>
        </tr>
      </tbody>
    </table>
  `
}

const SelectStub = {
  props: ['modelValue', 'options'],
  emits: ['update:modelValue', 'change'],
  setup(props: { options: Array<{ value: unknown; label: string }> }, { emit }: { emit: (event: string, ...args: unknown[]) => void }) {
    const onChange = (event: Event) => {
      const raw = (event.target as HTMLSelectElement).value
      const option = props.options.find((item) => String(item.value ?? '') === raw)
      const value = option ? option.value : raw
      emit('update:modelValue', value)
      emit('change', value, option ?? null)
    }
    return { onChange }
  },
  template: `
    <select v-bind="$attrs" :value="modelValue ?? ''" @change="onChange">
      <option v-for="option in options" :key="String(option.value ?? '')" :value="option.value ?? ''">
        {{ option.label }}
      </option>
    </select>
  `
}

function renderView() {
  return mount(RedeemView, { attachTo: document.body, global: { stubs: {
    AppLayout: { template: '<div><slot /></div>' },
    TablePageLayout: { template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>' },
    DataTable: DataTableStub, Pagination: true, ConfirmDialog: true,
    GroupBadge: true, GroupOptionItem: true, Icon: true, Teleport: true,
  } } })
}

const formSelects = (wrapper: VueWrapper<any>) => wrapper.findAllComponents(Select)
  .filter(select => wrapper.get('form').element.contains(select.element))
const withOption = (wrapper: VueWrapper<any>, label: string) => formSelects(wrapper)
  .find(select => select.props('options').some(option => String(option.label).includes(label)))!

async function choose(select: VueWrapper<any>, label: string) {
  const panel = await openSelect(select)
  const option = panel.findAll('[role="option"]').find(o => o.text().includes(label))!
  await chooseSelect(select, option.text())
  await flushPromises()
}

describe('admin RedeemView', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''

    listRedeemCodes.mockReset()
    batchUpdateRedeemCodes.mockReset()
    getAllGroups.mockReset()
    showSuccess.mockReset()
    showError.mockReset()
    showInfo.mockReset()
    generateCodes.mockReset()
    getPlans.mockReset()
    deleteRedeemCode.mockReset().mockResolvedValue({})
    batchDeleteRedeemCodes.mockReset().mockResolvedValue({ deleted: 2 })
    exportRedeemCodes.mockReset().mockResolvedValue(new Blob(['code'], { type: 'text/csv' }))
    copyToClipboard.mockReset().mockResolvedValue(true)
    generateCodes.mockResolvedValue([])
    getPlans.mockResolvedValue({ data: [{ id: 7, name: 'Frozen plan', price: 25, currency: 'USD', for_sale: false }] })

    listRedeemCodes.mockResolvedValue({
      items: [
        {
          id: 1,
          code: 'CODE-1',
          type: 'balance',
          value: 10,
          status: 'unused',
          used_by: null,
          used_at: null,
          created_at: '2026-01-01T00:00:00Z',
          expires_at: null
        },
        {
          id: 2,
          code: 'CODE-2',
          type: 'balance',
          value: 20,
          status: 'unused',
          used_by: null,
          used_at: null,
          created_at: '2026-01-01T00:00:00Z',
          expires_at: null
        }
      ],
      total: 2,
      page: 1,
      page_size: 20,
      pages: 1
    })
    batchUpdateRedeemCodes.mockResolvedValue({ updated: 1, message: 'ok' })
    getAllGroups.mockResolvedValue([])
  })

  it('defaults to no order and CNY, with an explicit balance currency choice', async () => {
    const wrapper = renderView()
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === 'admin.redeem.generateCodes')!.trigger('click')
    await flushPromises()
    const form = () => wrapper.get('form')
    const orderSelect = () => withOption(wrapper, 'featureExtensions.noOrder')
    expect(orderSelect().get('.select-value').text()).toBe('featureExtensions.noOrder')
    await choose(orderSelect(), 'featureExtensions.withOrder')
    const currency = withOption(wrapper, 'CNY')
    expect(currency.get('.select-value').text()).toBe('CNY')
    await choose(currency, 'USD')
    await form().trigger('submit')
    await flushPromises()
    expect(generateCodes).toHaveBeenCalledWith(1, 'balance', 10, undefined, undefined, undefined,
      { generate_order: true, order_currency: 'USD', order_plan_id: null })
  })

  it('generates a subscription from the selected plan without stale entitlement fields', async () => {
    const wrapper = renderView()
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === 'admin.redeem.generateCodes')!.trigger('click')
    await flushPromises()
    const form = () => wrapper.get('form')
    await choose(formSelects(wrapper)[0], 'admin.redeem.subscription')
    await choose(withOption(wrapper, 'featureExtensions.noOrder'), 'featureExtensions.withOrder')
    await choose(withOption(wrapper, 'Frozen plan'), 'Frozen plan')
    expect(form().text()).toContain('featureExtensions.planSnapshot')
    expect(form().text()).not.toContain('admin.redeem.validityDays')
    await form().trigger('submit')
    await flushPromises()
    expect(generateCodes).toHaveBeenCalledWith(1, 'subscription', 10, undefined, undefined, undefined,
      { generate_order: true, order_currency: 'CNY', order_plan_id: 7 })
  })

  it('clears the order option when changing to an unsupported code type', async () => {
    const wrapper = renderView()
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === 'admin.redeem.generateCodes')!.trigger('click')
    await flushPromises()
    const form = () => wrapper.get('form')
    await choose(withOption(wrapper, 'featureExtensions.noOrder'), 'featureExtensions.withOrder')
    await choose(formSelects(wrapper)[0], 'admin.redeem.concurrency')
    expect(form().text()).not.toContain('featureExtensions.generateOrder')
    await form().trigger('submit')
    await flushPromises()
    expect(generateCodes).toHaveBeenCalledWith(1, 'concurrency', 10, undefined, undefined, undefined,
      { generate_order: false, order_currency: 'CNY', order_plan_id: null })
  })

  it('rejects invalid affiliate principal boundaries and generates once while pending', async () => {
    const wrapper = renderView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.showGenerateDialog = true
      vm.generateForm.generate_order = true
      vm.generateForm.type = 'balance'
      for (const principal of ['0', '-1', '1.234', '1000000000000']) {
        vm.generateForm.affiliate_principal = principal
        await vm.handleGenerateCodes()
        expect(generateCodes).not.toHaveBeenCalled()
        expect(showError).toHaveBeenLastCalledWith('admin.redeem.affiliatePrincipalInvalid')
      }

      vm.generateForm.affiliate_principal = '999999999999.99'
      let resolveGenerate!: (codes: unknown[]) => void
      generateCodes.mockReturnValueOnce(new Promise(resolve => { resolveGenerate = resolve }))
      const first = vm.handleGenerateCodes()
      await vm.handleGenerateCodes()
      expect(generateCodes).toHaveBeenCalledOnce()
      expect(generateCodes.mock.calls[0][6]).toEqual(expect.objectContaining({
        affiliate_principal: 999999999999.99,
        affiliate_currency: 'CNY'
      }))

      resolveGenerate([{ id: 1, code: 'GENERATED-1' }])
      await first
      await flushPromises()
      expect(vm.showGenerateDialog).toBe(false)
      expect(vm.showResultDialog).toBe(true)
      expect(vm.generatedCodesText).toContain('GENERATED-1')
      expect(vm.generateForm.affiliate_principal).toBe('')
    } finally {
      wrapper.unmount()
    }
  })

  it('submits only checked fields for selected redeem codes', async () => {
    expectConsoleDiagnostic('error', 'Error batch updating codes:')
    const wrapper = mount(RedeemView, {
      attachTo: document.body,
      global: {
        stubs: {
          AppLayout: { template: '<div><slot /></div>' },
          TablePageLayout: {
            template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>'
          },
          DataTable: DataTableStub,
          Pagination: true,
          ConfirmDialog: true,
          Select: SelectStub,
          GroupBadge: true,
          GroupOptionItem: true,
          Icon: true,
          Teleport: true
        }
      }
    })

    await flushPromises()
    await wrapper.findAll('[data-test="select-code"]')[0].setValue(true)
    await wrapper.get('[data-test="batch-update-open"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-test="batch-field-status"]').setValue(true)
    await wrapper.get('[data-test="batch-status-select"]').setValue('disabled')
    await wrapper.get('[data-test="batch-field-notes"]').setValue(true)
    await wrapper.get('[data-test="batch-notes-input"]').setValue('maintenance')
    batchUpdateRedeemCodes.mockRejectedValueOnce(new Error('temporarily unavailable'))
    await wrapper.get('[data-test="batch-update-form"]').trigger('submit')
    await flushPromises()

    expect(batchUpdateRedeemCodes).toHaveBeenCalledWith([1], {
      status: 'disabled',
      notes: 'maintenance'
    })
    expect(showError).toHaveBeenCalledWith('admin.redeem.failedToBatchUpdate')
    expect(showSuccess).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test="batch-update-open"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-test="select-code"]')[0].element).toHaveProperty('checked', true)

    await wrapper.get('[data-test="batch-update-form"]').trigger('submit')
    await flushPromises()
    expect(batchUpdateRedeemCodes).toHaveBeenCalledTimes(2)
    expect(showSuccess).toHaveBeenCalledWith('admin.redeem.batchUpdateSuccess')
  })

  it('requires a selected code and at least one batch field before submitting', async () => {
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.openBatchUpdateDialog()
    expect(showInfo).toHaveBeenLastCalledWith('admin.redeem.selectCodesFirst')
    expect(vm.showBatchUpdateDialog).toBe(false)

    await wrapper.findAll('[data-test="select-code"]')[0].setValue(true)
    await wrapper.get('[data-test="batch-update-open"]').trigger('click')
    await flushPromises()
    expect(vm.showBatchUpdateDialog).toBe(true)
    await wrapper.get('[data-test="batch-update-form"]').trigger('submit')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.noBatchFieldsSelected')
    expect(batchUpdateRedeemCodes).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('submits cleared and custom expiry dates plus group assignments with validation', async () => {
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    await wrapper.findAll('[data-test="select-code"]')[0].setValue(true)
    await wrapper.get('[data-test="batch-update-open"]').trigger('click')
    await flushPromises()

    vm.batchUpdateForm.update_expires_at = true
    vm.batchUpdateForm.expires_mode = 'custom'
    vm.batchUpdateForm.expires_at_local = 'not-a-date'
    await wrapper.get('[data-test="batch-update-form"]').trigger('submit')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.expiryDateRequired')
    expect(batchUpdateRedeemCodes).not.toHaveBeenCalled()

    vm.batchUpdateForm.expires_at_local = '2026-08-09T12:30'
    vm.batchUpdateForm.update_group_id = true
    vm.batchUpdateForm.group_id = null
    await wrapper.get('[data-test="batch-update-form"]').trigger('submit')
    await flushPromises()
    const fields = batchUpdateRedeemCodes.mock.calls[0][1]
    expect(fields.group_id).toBeNull()
    expect(new Date(fields.expires_at).getTime()).toBe(new Date('2026-08-09T12:30').getTime())
    expect(vm.showBatchUpdateDialog).toBe(false)
    expect(vm.selectedCodeIds.size).toBe(0)

    await wrapper.findAll('[data-test="select-code"]')[0].setValue(true)
    await wrapper.get('[data-test="batch-update-open"]').trigger('click')
    await flushPromises()
    vm.batchUpdateForm.update_expires_at = true
    vm.batchUpdateForm.expires_mode = 'clear'
    await wrapper.get('[data-test="batch-update-form"]').trigger('submit')
    await flushPromises()
    expect(batchUpdateRedeemCodes).toHaveBeenLastCalledWith([1], { expires_at: null })
    wrapper.unmount()
  })

  it('validates group balance generation boundaries and sends group balance payloads', async () => {
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.showGenerateDialog = true
    vm.generateForm.type = 'subscription'
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.groupRequired')

    vm.generateForm.type = 'balance'
    vm.generateForm.balance_purpose = 'group'
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceGroupRequired')

    vm.generateForm.group_id = 7
    vm.generateForm.group_balance_validity_days = '36600'
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceValidityInvalid')

    vm.generateForm.group_balance_validity_days = '30'
    vm.generateForm.expiry_option = 'custom'
    vm.generateForm.custom_expiry_days = 0
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.expiryDaysRequired')
    expect(generateCodes).not.toHaveBeenCalled()

    vm.generateForm.custom_expiry_days = 7
    generateCodes.mockResolvedValueOnce([{ id: 1, code: 'GROUP-1' }])
    await vm.handleGenerateCodes()
    await flushPromises()
    expect(generateCodes).toHaveBeenCalledWith(1, 'group_balance', 10, 7, 30, 7, {
      generate_order: false,
      affiliate_principal: undefined,
      affiliate_currency: undefined,
      order_currency: 'CNY',
      order_plan_id: null
    })
    expect(vm.generatedCodesText).toContain('GROUP-1')
    expect(vm.showResultDialog).toBe(true)
    expect(vm.generateForm.expiry_option).toBe('never')
    wrapper.unmount()
  })

  it('handles generation failures without losing the dialog or leaking pending state', async () => {
    expectConsoleDiagnostic('error', 'Error generating codes:', { count: 2 })
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.showGenerateDialog = true
    generateCodes.mockRejectedValueOnce({ response: { data: { detail: 'quota denied' } } })
    await vm.handleGenerateCodes()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('quota denied')
    expect(vm.showGenerateDialog).toBe(true)
    expect(vm.generating).toBe(false)

    generateCodes.mockRejectedValueOnce(new Error('boom'))
    await vm.handleGenerateCodes()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.failedToGenerate')
    expect(vm.generating).toBe(false)
    wrapper.unmount()
  })

  it('copies and downloads generated codes, resets copied state and closes the result dialog', async () => {
    vi.useFakeTimers()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:redeem')
    URL.revokeObjectURL = vi.fn()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      const wrapper = renderView()
      await flushPromises()
      const vm = wrapper.vm as any
      vm.showResultDialog = true
      vm.generatedCodes = [{ id: 1, code: 'ONE' }, { id: 2, code: 'TWO' }]
      await wrapper.vm.$nextTick()
      expect(vm.generatedCodesText).toBe('ONE\nTWO')
      expect(vm.textareaHeight).toBe('72px')

      copyToClipboard.mockResolvedValueOnce(false)
      await vm.copyGeneratedCodes()
      expect(vm.copiedAll).toBe(false)
      copyToClipboard.mockResolvedValueOnce(true)
      await vm.copyGeneratedCodes()
      expect(copyToClipboard).toHaveBeenLastCalledWith('ONE\nTWO', 'admin.redeem.copied')
      expect(vm.copiedAll).toBe(true)
      await vi.advanceTimersByTimeAsync(1999)
      expect(vm.copiedAll).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(vm.copiedAll).toBe(false)

      vm.downloadGeneratedCodes()
      expect(clickSpy).toHaveBeenCalled()
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:redeem')

      vm.copiedAll = true
      vm.closeResultDialog()
      expect(vm.showResultDialog).toBe(false)
      expect(vm.generatedCodes).toEqual([])
      expect(vm.copiedAll).toBe(false)
      wrapper.unmount()
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
      clickSpy.mockRestore()
    }
  })

  it('exports filtered codes and reports export failures', async () => {
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:export')
    URL.revokeObjectURL = vi.fn()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      const wrapper = renderView()
      await flushPromises()
      const vm = wrapper.vm as any
      vm.filters.type = 'balance'
      vm.filters.status = 'unused'
      vm.searchQuery = 'CODE-1'
      await wrapper.findAll('button').find(button => button.text() === 'admin.redeem.exportCsv')!.trigger('click')
      await flushPromises()
      expect(exportRedeemCodes).toHaveBeenCalledWith({
        type: 'balance',
        status: 'unused',
        search: 'CODE-1',
        sort_by: 'id',
        sort_order: 'desc'
      })
      expect(clickSpy).toHaveBeenCalled()
      expect(showSuccess).toHaveBeenLastCalledWith('admin.redeem.codesExported')

      expectConsoleDiagnostic('error', 'Error exporting codes:', { count: 2 })
      exportRedeemCodes.mockRejectedValueOnce({ response: { data: { detail: 'export denied' } } })
      await wrapper.findAll('button').find(button => button.text() === 'admin.redeem.exportCsv')!.trigger('click')
      await flushPromises()
      expect(showError).toHaveBeenLastCalledWith('export denied')
      exportRedeemCodes.mockRejectedValueOnce(new Error('offline'))
      await wrapper.findAll('button').find(button => button.text() === 'admin.redeem.exportCsv')!.trigger('click')
      await flushPromises()
      expect(showError).toHaveBeenLastCalledWith('admin.redeem.failedToExport')
      wrapper.unmount()
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
      clickSpy.mockRestore()
    }
  })

  it('deletes a single unused code and handles failures', async () => {
    expectConsoleDiagnostic('error', 'Error deleting code:')
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    await wrapper.findAll('button').find(button => button.text() === 'common.delete')!.trigger('click')
    expect(vm.showDeleteDialog).toBe(true)
    expect(vm.deletingCode.id).toBe(1)
    await vm.confirmDelete()
    await flushPromises()
    expect(deleteRedeemCode).toHaveBeenCalledWith(1)
    expect(showSuccess).toHaveBeenLastCalledWith('admin.redeem.codeDeleted')
    expect(vm.showDeleteDialog).toBe(false)
    expect(listRedeemCodes.mock.calls.length).toBeGreaterThan(1)

    vm.handleDelete({ id: 2 })
    deleteRedeemCode.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    await vm.confirmDelete()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('delete denied')
    expect(vm.showDeleteDialog).toBe(true)
    wrapper.unmount()
  })

  it('deletes all unused codes with empty and failure outcomes', async () => {
    expectConsoleDiagnostic('error', 'Error deleting unused codes:')
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.filters.status = 'unused'
    await wrapper.vm.$nextTick()
    await wrapper.findAll('button').find(button => button.text() === 'admin.redeem.deleteAllUnused')!.trigger('click')
    expect(vm.showDeleteUnusedDialog).toBe(true)
    const callsBefore = listRedeemCodes.mock.calls.length
    await vm.confirmDeleteUnused()
    await flushPromises()
    expect(listRedeemCodes).toHaveBeenCalledWith(1, 1000, { status: 'unused' })
    expect(batchDeleteRedeemCodes).toHaveBeenCalledWith([1, 2])
    expect(showSuccess).toHaveBeenLastCalledWith('admin.redeem.codesDeleted')
    expect(vm.showDeleteUnusedDialog).toBe(false)
    expect(listRedeemCodes.mock.calls.length).toBeGreaterThan(callsBefore)

    vm.showDeleteUnusedDialog = true
    listRedeemCodes.mockResolvedValueOnce({ items: [], total: 0, pages: 0 })
    await vm.confirmDeleteUnused()
    await flushPromises()
    expect(showInfo).toHaveBeenLastCalledWith('admin.redeem.noUnusedCodes')
    expect(vm.showDeleteUnusedDialog).toBe(false)

    vm.showDeleteUnusedDialog = true
    batchDeleteRedeemCodes.mockRejectedValueOnce({ response: { data: { detail: 'batch denied' } } })
    await vm.confirmDeleteUnused()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('batch denied')
    expect(vm.showDeleteUnusedDialog).toBe(true)
    wrapper.unmount()
  })

  it('renders redeem row variants, selection, clipboard feedback, paging and sorting', async () => {
    const codeRows = [
      {
        id: 1, code: 'BAL-1', type: 'balance', value: 10, status: 'unused', used_by: null, used_at: null,
        created_at: '2026-01-01T00:00:00Z', expires_at: null,
        generate_order: true, order_amount: 12, order_currency: 'USD', order_plan_name: 'Plan X',
        affiliate_principal: 3, affiliate_currency: 'CNY',
      },
      {
        id: 2, code: 'GRP-1', type: 'group_balance', value: 25.5, status: 'used', used_by: 9, used_at: '2026-01-02T00:00:00Z',
        created_at: '2026-01-01T00:00:00Z', expires_at: '2026-02-01T00:00:00Z',
        group: { id: 1, name: 'Group A' }, balance_expires_at: '2026-03-01T00:00:00Z',
        user: { id: 9, email: 'u@test.com' },
      },
      {
        id: 3, code: 'GRP-2', type: 'group_balance', value: 5, status: 'expired', used_by: 8, used_at: null,
        created_at: '2026-01-01T00:00:00Z', expires_at: null,
        group: { id: 2, name: 'Group B' }, balance_expires_at: null,
      },
      {
        id: 4, code: 'SUB-1', type: 'subscription', value: 0, status: 'disabled', used_by: null, used_at: null,
        created_at: '2026-01-01T00:00:00Z', expires_at: '2026-02-01T00:00:00Z',
        group: { id: 3, name: 'Group C' }, validity_days: 0,
      },
      {
        id: 5, code: 'CON-1', type: 'concurrency', value: 4, status: 'unused', used_by: null, used_at: null,
        created_at: '2026-01-01T00:00:00Z', expires_at: null,
      },
    ]
    listRedeemCodes.mockResolvedValue({ items: codeRows, total: 5, page: 1, page_size: 20, pages: 1 })
    copyToClipboard.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    const wrapper = renderView()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('BAL-1')
    expect(text).toContain('featureExtensions.redeemOrder')
    expect(text).toContain('Plan X')
    expect(text).toContain('admin.redeem.affiliatePrincipal')
    expect(text).toContain('$10.00')
    expect(text).toContain('Group A')
    expect(text).toContain('admin.redeem.balanceExpiresAt')
    expect(text).toContain('admin.redeem.neverExpires')
    expect(text).toContain('Group B')
    expect(text).toContain('admin.redeem.days')
    expect(text).toContain('u@test.com')
    expect(text).toContain('admin.redeem.userPrefix')
    expect(text).toContain('-')

    const copyButtons = wrapper.findAll('tbody tr')[0].findAll('button')
    await copyButtons[0].trigger('click')
    await flushPromises()
    expect(copyToClipboard).toHaveBeenCalledWith('BAL-1', 'admin.redeem.copied')
    expect(copyButtons[0].attributes('title')).toBe('admin.redeem.copied')

    const rowCheckbox = wrapper.findAll('[data-test="select-code"]')[0]
    await rowCheckbox.setValue(true)
    await flushPromises()
    expect(wrapper.text()).toContain('admin.redeem.selectedCount')
    const selectAll = wrapper.get('[data-test="select-all-codes"]')
    await selectAll.setValue(true)
    await flushPromises()
    expect((wrapper.vm as any).selectedCount).toBe(5)
    await selectAll.setValue(false)
    await flushPromises()
    expect((wrapper.vm as any).selectedCount).toBe(0)

    const vm = wrapper.vm as any
    vi.useFakeTimers()
    vm.handleSearch()
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    expect(vm.pagination.page).toBe(1)
    vi.useRealTimers()
    vm.handlePageChange(2)
    vm.handlePageSizeChange(50)
    expect(vm.pagination.page).toBe(1)
    expect(vm.pagination.page_size).toBe(50)
    vm.handleSort('status', 'asc')
    await flushPromises()
    expect(vm.sortState).toEqual({ sort_by: 'status', sort_order: 'asc' })

    vm.filters.status = 'unused'
    await flushPromises()
    expect(wrapper.text()).toContain('admin.redeem.deleteAllUnused')
    wrapper.unmount()
  })

  it('handles search and loading races, load failures and abort on unmount', async () => {
    expectConsoleDiagnostic('error', 'Error loading redeem codes:')
    let resolveFirst!: (value: any) => void
    listRedeemCodes
      .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    const firstSignal = listRedeemCodes.mock.calls[0][3].signal as AbortSignal
    await vm.loadCodes()
    expect(firstSignal.aborted).toBe(true)
    resolveFirst({ items: [{ id: 9, code: 'OLD' }], total: 1, page: 1, page_size: 20, pages: 1 })
    await flushPromises()
    expect(vm.codes).toEqual([])

    listRedeemCodes.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    await vm.loadCodes()
    await flushPromises()
    expect(showError).not.toHaveBeenCalledWith('admin.redeem.failedToLoad')

    listRedeemCodes.mockRejectedValueOnce(Object.assign(new Error('cancelled'), { code: 'ERR_CANCELED' }))
    await vm.loadCodes()
    await flushPromises()
    expect(showError).not.toHaveBeenCalledWith('admin.redeem.failedToLoad')

    listRedeemCodes.mockRejectedValueOnce(new Error('load boom'))
    await vm.loadCodes()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.redeem.failedToLoad')

    listRedeemCodes.mockImplementationOnce(() => new Promise(() => {}))
    const pendingLoad = vm.loadCodes()
    const pendingSignal = listRedeemCodes.mock.calls.at(-1)![3].signal as AbortSignal
    wrapper.unmount()
    expect(pendingSignal.aborted).toBe(true)
    void pendingLoad
  })

  it('covers generation dialog branches, plan loading failures and expiry rules', async () => {
    expectConsoleDiagnostic('error', 'Error loading subscription groups:')
    getAllGroups.mockRejectedValue(new Error('groups failed'))
    getPlans.mockRejectedValueOnce(new Error('plans failed'))
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any

    await wrapper.findAll('button').find(b => b.text() === 'admin.redeem.generateCodes')!.trigger('click')
    await flushPromises()
    expect(vm.orderPlans).toEqual([])

    vm.generateForm.type = 'invitation'
    await flushPromises()
    expect(vm.generateForm.value).toBe(0)
    vm.generateForm.type = 'balance'
    await flushPromises()
    expect(vm.generateForm.value).toBe(10)
    vm.generateForm.type = 'subscription'
    await flushPromises()
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.groupRequired')
    vm.generateForm.generate_order = true
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('featureExtensions.selectPlan')

    vm.generateForm.generate_order = false
    vm.generateForm.group_id = 1
    vm.generateForm.expiry_option = 'custom'
    vm.generateForm.custom_expiry_days = 0
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.expiryDaysRequired')
    vm.generateForm.custom_expiry_days = NaN
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.expiryDaysRequired')

    vm.generateForm.type = 'balance'
    vm.generateForm.balance_purpose = 'group'
    await flushPromises()
    vm.generateForm.group_id = null
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceGroupRequired')
    vm.generateForm.group_id = 2
    vm.generateForm.group_balance_validity_days = 'abc'
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceValidityInvalid')
    vm.generateForm.group_balance_validity_days = '0'
    await vm.handleGenerateCodes()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceValidityInvalid')
    vm.generateForm.group_balance_validity_days = ''
    vm.generateForm.expiry_option = '7'
    generateCodes.mockResolvedValueOnce([{ id: 1, code: 'NEW' }])
    await vm.handleGenerateCodes()
    await flushPromises()
    expect(generateCodes).toHaveBeenLastCalledWith(
      1, 'group_balance', 10, 2, 0, 7,
      { generate_order: false, order_currency: 'CNY', order_plan_id: null },
    )

    vm.closeResultDialog()
    expect(vm.showResultDialog).toBe(false)
    vm.showResultDialog = true
    vm.generatedCodes = [{ id: 1, code: 'C1' }, { id: 2, code: 'C2' }]
    const url = { create: vi.fn().mockReturnValue('blob:u'), revoke: vi.fn() }
    vi.stubGlobal('URL', { createObjectURL: url.create, revokeObjectURL: url.revoke })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vm.downloadGeneratedCodes()
    expect(url.create).toHaveBeenCalled()
    expect(url.revoke).toHaveBeenCalledWith('blob:u')
    wrapper.unmount()
  })

  it('handles generation failure fallbacks and batch open with empty selection', async () => {
    expectConsoleDiagnostic('error', 'Error generating codes:', { count: 2 })
    expectConsoleDiagnostic('error', 'Error deleting code:')
    expectConsoleDiagnostic('error', 'Error deleting unused codes:')
    expectConsoleDiagnostic('error', 'Error exporting codes:')
    expectConsoleDiagnostic('error', 'Error batch updating codes:')
    const wrapper = renderView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.openBatchUpdateDialog()
    expect(showInfo).toHaveBeenCalledWith('admin.redeem.selectCodesFirst')

    vm.showGenerateDialog = true
    vm.generateForm.type = 'balance'
    vm.generateForm.balance_purpose = 'general'
    vm.generateForm.expiry_option = 'never'
    generateCodes.mockRejectedValueOnce({ response: { data: { detail: 'detail generate' } } })
    await vm.handleGenerateCodes()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('detail generate')
    generateCodes.mockRejectedValueOnce(new Error('no detail'))
    await vm.handleGenerateCodes()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.failedToGenerate')

    deleteRedeemCode.mockRejectedValueOnce(new Error('no detail'))
    showError.mockClear()
    await vm.confirmDelete()
    expect(showError).not.toHaveBeenCalled()
    vm.deletingCode = { id: 1 }
    await vm.confirmDelete()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.failedToDelete')

    batchDeleteRedeemCodes.mockRejectedValueOnce(new Error('no detail'))
    vm.showDeleteUnusedDialog = true
    await vm.confirmDeleteUnused()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.failedToDeleteUnused')

    exportRedeemCodes.mockRejectedValueOnce(new Error('no detail'))
    await vm.handleExportCodes()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.failedToExport')

    listRedeemCodes.mockResolvedValue({ items: [] })
    await wrapper.findAll('[data-test="select-code"]')[0].setValue(true)
    vm.batchUpdateForm.update_status = true
    batchUpdateRedeemCodes.mockRejectedValueOnce(new Error('no detail'))
    await vm.handleBatchUpdate()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.redeem.failedToBatchUpdate')

    vm.showGenerateDialog = false
    wrapper.unmount()
  })
})
