import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'

const media = vi.hoisted(() => ({ isDesktop: true, ref: null as { value: boolean } | null }))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('@vueuse/core', async () => {
  const { ref } = await import('vue')
  const value = ref(media.isDesktop)
  media.ref = value
  return { useMediaQuery: () => media.ref! }
})

const {
  listAlertRules,
  createAlertRule,
  updateAlertRule,
  deleteAlertRule,
  getAllGroups,
  showError,
  showSuccess,
} = vi.hoisted(() => ({
  listAlertRules: vi.fn(),
  createAlertRule: vi.fn(),
  updateAlertRule: vi.fn(),
  deleteAlertRule: vi.fn(),
  getAllGroups: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))

vi.mock('@/api', () => ({ adminAPI: { groups: { getAll: getAllGroups } } }))
vi.mock('@/api/admin/ops', () => ({
  opsAPI: { listAlertRules, createAlertRule, updateAlertRule, deleteAlertRule },
}))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))

import OpsAlertRulesCard from '../OpsAlertRulesCard.vue'

enableAutoUnmount(afterEach)

const SelectStub = {
  props: ['modelValue', 'options'],
  emits: ['update:modelValue'],
  template: `<select :value="JSON.stringify(modelValue)" @change="$emit('update:modelValue', JSON.parse($event.target.value))"><option v-for="o in options" :key="String(o.value)" :value="JSON.stringify(o.value)">{{ o.label }}</option></select>`,
}

const BaseDialogStub = {
  props: ['show', 'title'],
  template: '<div v-if="show" class="dialog-stub" :data-title="title"><slot /><slot name="footer" /></div>',
}

const ConfirmDialogStub = {
  props: ['show', 'title', 'message'],
  emits: ['confirm', 'cancel'],
  template: '<div v-if="show" class="confirm-stub"><button class="confirm-ok" @click="$emit(\'confirm\')">ok</button><button class="confirm-cancel" @click="$emit(\'cancel\')">cancel</button></div>',
}

function rule(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    name: 'Error rate',
    description: 'desc',
    enabled: true,
    metric_type: 'error_rate',
    operator: '>',
    threshold: 1,
    window_minutes: 1,
    sustained_minutes: 2,
    severity: 'P1',
    cooldown_minutes: 10,
    notify_email: true,
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function mountCard() {
  return mount(OpsAlertRulesCard, {
    global: {
      stubs: {
        Select: SelectStub,
        BaseDialog: BaseDialogStub,
        ConfirmDialog: ConfirmDialogStub,
      },
    },
  })
}

describe('OpsAlertRulesCard crud and validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    media.isDesktop = true
    if (media.ref) media.ref.value = true
    listAlertRules.mockResolvedValue([rule()])
    createAlertRule.mockResolvedValue(rule())
    updateAlertRule.mockResolvedValue(rule())
    deleteAlertRule.mockResolvedValue(undefined)
    getAllGroups.mockResolvedValue([{ id: 3, name: 'Group Three' }])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('loads rules and groups, sorts newest first and renders desktop rows', async () => {
    listAlertRules.mockResolvedValue([
      rule({ id: 1, name: 'Older', description: '', updated_at: '' }),
      rule({ id: 2, name: 'Newer', enabled: false }),
    ])
    const wrapper = mountCard()
    await flushPromises()

    expect(listAlertRules).toHaveBeenCalledTimes(1)
    expect(getAllGroups).toHaveBeenCalledTimes(1)
    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Newer')
    expect(rows[0].text()).toContain('common.disabled')
    expect(rows[1].text()).toContain('Older')
    expect(rows[1].text()).toContain('common.enabled')
  })

  it('surfaces load and group failures without crashing', async () => {
    expectConsoleDiagnostic('error', '[OpsAlertRulesCard] Failed to load rules', { count: 2 })
    expectConsoleDiagnostic('error', '[OpsAlertRulesCard] Failed to load groups')
    listAlertRules.mockRejectedValue({ response: { data: { detail: 'rules failed' } } })
    getAllGroups.mockRejectedValue(new Error('groups failed'))
    const wrapper = mountCard()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('rules failed')
    expect(wrapper.text()).toContain('admin.ops.alertRules.empty')

    listAlertRules.mockRejectedValueOnce(new Error('network'))
    await wrapper.findAll('button').find((button) => button.text().includes('common.refresh'))!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.ops.alertRules.loadFailed')
  })

  it('validates required fields before saving', async () => {
    const wrapper = mountCard()
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text().includes('admin.ops.alertRules.create'))!.trigger('click')

    await wrapper.find('input[type="text"]').setValue('')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    expect(createAlertRule).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.ops.alertRules.validation.nameRequired')

    await wrapper.find('input[type="text"]').setValue('Rule')
    const selects = wrapper.findAllComponents(SelectStub)

    await selects[0].vm.$emit('update:modelValue', '')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    expect(showError).toHaveBeenLastCalledWith('admin.ops.alertRules.validation.metricRequired')

    await selects[0].vm.$emit('update:modelValue', 'group_available_accounts')
    expect(wrapper.text()).toContain('admin.ops.alertRules.hints.groupRequired')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    expect(showError).toHaveBeenLastCalledWith('admin.ops.alertRules.validation.groupIdRequired')

    await selects[2].vm.$emit('update:modelValue', 3)
    await selects[1].vm.$emit('update:modelValue', '')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    expect(showError).toHaveBeenLastCalledWith('admin.ops.alertRules.validation.operatorRequired')

    await selects[1].vm.$emit('update:modelValue', '>')
    const threshold = wrapper.find('input[type="number"]:not([min])')
    await threshold.setValue('')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    expect(showError).toHaveBeenLastCalledWith('admin.ops.alertRules.validation.thresholdRequired')

    await threshold.setValue('2')
    await selects[4].vm.$emit('update:modelValue', 2)
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    expect(showError).toHaveBeenLastCalledWith('admin.ops.alertRules.validation.windowRange')

    expect(createAlertRule).not.toHaveBeenCalled()
  })

  it('creates, edits and saves rules including failure paths', async () => {
    expectConsoleDiagnostic('error', '[OpsAlertRulesCard] Failed to save rule', { count: 3 })
    const wrapper = mountCard()
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text().includes('admin.ops.alertRules.create'))!.trigger('click')
    await wrapper.find('input[type="text"]').setValue('New rule')
    const selects = wrapper.findAllComponents(SelectStub)
    await selects[0].vm.$emit('update:modelValue', 'cpu_usage_percent')
    await selects[2].vm.$emit('update:modelValue', null)
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    await flushPromises()
    expect(createAlertRule).toHaveBeenCalledWith(expect.objectContaining({ name: 'New rule', metric_type: 'cpu_usage_percent' }))
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.alertRules.saveSuccess')

    createAlertRule.mockRejectedValueOnce({ response: { data: { detail: 'save failed' } } })
    await wrapper.findAll('button').find((button) => button.text().includes('admin.ops.alertRules.create'))!.trigger('click')
    await wrapper.find('input[type="text"]').setValue('Fail rule')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('save failed')

    createAlertRule.mockRejectedValueOnce(new Error('boom'))
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.ops.alertRules.saveFailed')

    await wrapper.findAll('button').find((button) => button.text() === 'common.cancel')!.trigger('click')
    expect(wrapper.find('.dialog-stub').exists()).toBe(false)

    await wrapper.findAll('tbody tr')[0].findAll('button').find((button) => button.text() === 'common.edit')!.trigger('click')
    expect(wrapper.find('.dialog-stub').exists()).toBe(true)
    expect(wrapper.find('.dialog-stub').attributes('data-title')).toBe('admin.ops.alertRules.editTitle')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    await flushPromises()
    expect(updateAlertRule).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Error rate' }))

    updateAlertRule.mockRejectedValueOnce(new Error('update failed'))
    await wrapper.findAll('tbody tr')[0].findAll('button').find((button) => button.text() === 'common.edit')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.ops.alertRules.saveFailed')
  })

  it('handles delete confirmation, cancel and failure paths', async () => {
    expectConsoleDiagnostic('error', '[OpsAlertRulesCard] Failed to delete rule', { count: 2 })
    const wrapper = mountCard()
    await flushPromises()
    const deleteButton = () => wrapper.findAll('tbody tr')[0].findAll('button').find((button) => button.text() === 'common.delete')!
    await deleteButton().trigger('click')
    expect(wrapper.find('.confirm-stub').exists()).toBe(true)
    await wrapper.get('.confirm-cancel').trigger('click')
    expect(wrapper.find('.confirm-stub').exists()).toBe(false)

    await deleteButton().trigger('click')
    await wrapper.get('.confirm-ok').trigger('click')
    await flushPromises()
    expect(deleteAlertRule).toHaveBeenCalledWith(1)
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.alertRules.deleteSuccess')

    deleteAlertRule.mockRejectedValueOnce({ response: { data: { detail: 'delete failed' } } })
    await deleteButton().trigger('click')
    await wrapper.get('.confirm-ok').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('delete failed')

    deleteAlertRule.mockRejectedValueOnce(new Error('offline'))
    await deleteButton().trigger('click')
    await wrapper.get('.confirm-ok').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.ops.alertRules.deleteFailed')
  })

  it('renders mobile cards and wires edit/delete actions', async () => {
    media.isDesktop = false
    if (media.ref) media.ref.value = false
    const wrapper = mountCard()
    await flushPromises()
    expect(wrapper.find('table').exists()).toBe(false)
    expect(wrapper.text()).toContain('desc')
    const edit = wrapper.findAll('button').find((button) => button.text() === 'common.edit')!
    await edit.trigger('click')
    expect(wrapper.find('.dialog-stub').exists()).toBe(true)
    await wrapper.findAll('button').find((button) => button.text() === 'common.delete')!.trigger('click')
    expect(wrapper.find('.confirm-stub').exists()).toBe(true)
  })

  it('handles empty group options and group metric selection state', async () => {
    expectConsoleDiagnostic('error', '[OpsAlertRulesCard] Failed to load groups')
    media.isDesktop = false
    if (media.ref) media.ref.value = false
    getAllGroups.mockRejectedValue(new Error('no groups'))
    listAlertRules.mockResolvedValue([rule({ filters: { group_id: '3' } })])
    const wrapper = mountCard()
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text() === 'common.edit')!.trigger('click')
    expect(wrapper.find('.dialog-stub').attributes('data-title')).toBe('admin.ops.alertRules.editTitle')
    const selects = wrapper.findAllComponents(SelectStub)
    await selects[0].vm.$emit('update:modelValue', 'group_available_accounts')
    expect(wrapper.text()).toContain('admin.ops.alertRules.hints.groupRequired')
  })
})
