import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import UserAttributesConfigModal from '../UserAttributesConfigModal.vue'

const { adminAPI, showError, showSuccess } = vi.hoisted(() => ({
  adminAPI: {
    userAttributes: {
      listDefinitions: vi.fn(), createDefinition: vi.fn(), updateDefinition: vi.fn(), deleteDefinition: vi.fn(),
    },
  },
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('vue-i18n', async () => ({
  ...await vi.importActual<typeof import('vue-i18n')>('vue-i18n'),
  useI18n: () => ({ t: (key: string) => key }),
}))
enableAutoUnmount(afterEach)

const BaseDialogStub = defineComponent({
  props: { show: Boolean, title: String },
  template: '<div v-if="show"><slot /><slot name="footer" /></div>',
})
const ConfirmStub = defineComponent({
  props: { show: Boolean },
  emits: ['confirm', 'cancel'],
  template: '<div v-if="show"><button data-test="confirm-delete" @click="$emit(\'confirm\')" /><button data-test="cancel-delete" @click="$emit(\'cancel\')" /></div>',
})
const SelectStub = defineComponent({
  props: ['modelValue', 'options'], emits: ['update:modelValue'], template: '<div class="select-stub" />',
})

const attribute = {
  id: 9, key: 'team', name: 'Team', type: 'multi_select' as const,
  description: 'Department', placeholder: 'Choose', required: true, enabled: false,
  options: [{ value: 'ops', label: 'Operations' }],
}
async function openModal() {
  const wrapper = mount(UserAttributesConfigModal, {
    props: { show: false },
    global: { stubs: { BaseDialog: BaseDialogStub, ConfirmDialog: ConfirmStub, Select: SelectStub, Icon: true } },
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}
function formInputs(wrapper: Awaited<ReturnType<typeof openModal>>) {
  return wrapper.get('#attribute-form').findAll('input')
}

describe('UserAttributesConfigModal', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    adminAPI.userAttributes.listDefinitions.mockResolvedValue([])
  })

  it('validates required fields and creates a select attribute before reloading', async () => {
    adminAPI.userAttributes.createDefinition.mockResolvedValue(attribute)
    adminAPI.userAttributes.listDefinitions.mockResolvedValueOnce([]).mockResolvedValueOnce([attribute])
    const wrapper = await openModal()
    await wrapper.get('button.btn-primary').trigger('click')
    await wrapper.get('#attribute-form').trigger('submit')
    expect(showError).toHaveBeenLastCalledWith('admin.users.attributes.keyRequired')
    await formInputs(wrapper)[0].setValue('team')
    await wrapper.get('#attribute-form').trigger('submit')
    expect(showError).toHaveBeenLastCalledWith('admin.users.attributes.nameRequired')
    await formInputs(wrapper)[1].setValue(' Team ')
    wrapper.findComponent(SelectStub).vm.$emit('update:modelValue', 'multi_select')
    await flushPromises()
    await wrapper.get('#attribute-form').trigger('submit')
    expect(showError).toHaveBeenLastCalledWith('admin.users.attributes.optionsRequired')
    await wrapper.findAll('button').find(button => button.text() === 'admin.users.attributes.addOption')!.trigger('click')
    const optionInputs = wrapper.findAll('.space-y-2 input')
    await optionInputs[0].setValue('ops')
    await optionInputs[1].setValue('Operations')
    await formInputs(wrapper)[4].setValue('')
    await wrapper.get('#attribute-form').trigger('submit')
    await flushPromises()

    expect(adminAPI.userAttributes.createDefinition).toHaveBeenCalledWith(expect.objectContaining({
      key: 'team', name: ' Team ', type: 'multi_select', options: [{ value: 'ops', label: 'Operations' }],
      description: undefined, placeholder: undefined,
    }))
    expect(adminAPI.userAttributes.updateDefinition).not.toHaveBeenCalled()
    expect(showSuccess).toHaveBeenCalledWith('admin.users.attributes.created')
    await vi.waitFor(() => expect(adminAPI.userAttributes.listDefinitions).toHaveBeenCalledTimes(2))
    expect(wrapper.find('#attribute-form').exists()).toBe(false)
    expect(wrapper.text()).toContain('Department')
  })

  it('keeps an edit draft on failure and updates an immutable key on retry', async () => {
    adminAPI.userAttributes.listDefinitions.mockResolvedValue([attribute])
    adminAPI.userAttributes.updateDefinition.mockRejectedValueOnce({ response: { data: { detail: 'conflict' } } }).mockResolvedValueOnce(attribute)
    const wrapper = await openModal()
    await wrapper.get('button[title="common.edit"]').trigger('click')
    expect(formInputs(wrapper)[0].element).toHaveProperty('disabled', true)
    await formInputs(wrapper)[1].setValue('Platform Team')
    const optionInputs = wrapper.findAll('.space-y-2 input')
    await optionInputs[0].setValue('support')
    await optionInputs[1].setValue('Support')
    await wrapper.get('#attribute-form').trigger('submit')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('conflict')
    expect(wrapper.find('#attribute-form').exists()).toBe(true)
    expect(adminAPI.userAttributes.listDefinitions).toHaveBeenCalledTimes(1)
    expect(formInputs(wrapper)[1].element).toHaveProperty('value', 'Platform Team')

    await wrapper.get('#attribute-form').trigger('submit')
    await flushPromises()
    expect(adminAPI.userAttributes.updateDefinition).toHaveBeenLastCalledWith(9, expect.objectContaining({
      key: 'team', name: 'Platform Team', options: [{ value: 'support', label: 'Support' }],
    }))
    expect(showSuccess).toHaveBeenCalledWith('admin.users.attributes.updated')
    expect(adminAPI.userAttributes.listDefinitions).toHaveBeenCalledTimes(2)
    expect(attribute.options).toEqual([{ value: 'ops', label: 'Operations' }])
  })

  it('does not delete on cancellation and preserves the confirmation after a delete failure', async () => {
    adminAPI.userAttributes.listDefinitions.mockResolvedValue([attribute])
    adminAPI.userAttributes.deleteDefinition.mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(undefined)
    const wrapper = await openModal()
    await wrapper.get('button[title="common.delete"]').trigger('click')
    await wrapper.get('[data-test="cancel-delete"]').trigger('click')
    expect(adminAPI.userAttributes.deleteDefinition).not.toHaveBeenCalled()
    expect(wrapper.find('[data-test="confirm-delete"]').exists()).toBe(false)

    await wrapper.get('button[title="common.delete"]').trigger('click')
    await wrapper.get('[data-test="confirm-delete"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.users.attributes.failedToDelete')
    expect(wrapper.find('[data-test="confirm-delete"]').exists()).toBe(true)
    expect(adminAPI.userAttributes.listDefinitions).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-test="confirm-delete"]').trigger('click')
    await flushPromises()
    expect(adminAPI.userAttributes.deleteDefinition).toHaveBeenCalledTimes(2)
    expect(adminAPI.userAttributes.deleteDefinition).toHaveBeenLastCalledWith(9)
    expect(showSuccess).toHaveBeenCalledWith('admin.users.attributes.deleted')
    expect(wrapper.find('[data-test="confirm-delete"]').exists()).toBe(false)
  })

  it('reports a load failure without leaving the loading state stuck', async () => {
    adminAPI.userAttributes.listDefinitions.mockRejectedValueOnce({ response: { data: { detail: 'forbidden' } } })
    const wrapper = await openModal()
    expect(showError).toHaveBeenCalledWith('forbidden')
    expect(wrapper.find('.animate-spin').exists()).toBe(false)
    expect(wrapper.text()).toContain('admin.users.attributes.noAttributes')
    expect(adminAPI.userAttributes.createDefinition).not.toHaveBeenCalled()
  })
})
