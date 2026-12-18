import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import UserAllowedGroupsModal from '../UserAllowedGroupsModal.vue'

const { listGroups, updateUser, showSuccess, showError } = vi.hoisted(() => ({
  listGroups: vi.fn(),
  updateUser: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    groups: { list: listGroups },
    users: { update: updateUser }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showSuccess, showError })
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

const makeGroup = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  name: 'Exclusive A',
  platform: 'openai',
  rate_multiplier: 1.5,
  is_exclusive: true,
  status: 'active',
  subscription_type: 'standard',
  ...overrides
})

const makeUser = (overrides: Record<string, unknown> = {}) => ({
  id: 42,
  email: 'member@example.com',
  allowed_groups: [],
  group_rates: {},
  restrict_public_groups: false,
  ...overrides
})

const mountModal = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(UserAllowedGroupsModal, {
    props: {
      show: false,
      user: makeUser(),
      ...props
    },
    global: {
      stubs: {
        BaseDialog: {
          props: ['show', 'title'],
          emits: ['close'],
          template: '<div v-if="show"><slot /><slot name="footer" /></div>'
        },
        PlatformIcon: true
      }
    }
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

describe('UserAllowedGroupsModal', () => {
  beforeEach(() => {
    listGroups.mockReset().mockResolvedValue({
      items: [
        makeGroup(),
        makeGroup({ id: 2, name: 'Public B', platform: 'anthropic', is_exclusive: false, rate_multiplier: 1 }),
        makeGroup({ id: 3, name: 'Inactive', status: 'inactive' }),
        makeGroup({ id: 4, name: 'Subscription', subscription_type: 'subscription' })
      ]
    })
    updateUser.mockReset().mockResolvedValue({})
    showSuccess.mockReset()
    showError.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows only active standard groups and keeps public groups implicitly available without restriction', async () => {
    const wrapper = await mountModal()

    expect(listGroups).toHaveBeenCalledWith(1, 1000)
    const text = wrapper.text()
    expect(text).toContain('Exclusive A')
    expect(text).toContain('Public B')
    expect(text).not.toContain('Inactive')
    expect(text).not.toContain('Subscription')
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(2)

    await wrapper.get('button.btn-primary').trigger('click')
    await flushPromises()

    expect(updateUser).toHaveBeenCalledWith(42, {
      allowed_groups: [],
      restrict_public_groups: false,
      group_rates: undefined
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.users.groupConfigUpdated')
    expect(wrapper.emitted('success')).toBeTruthy()
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('saves selected exclusive and restricted public groups plus custom rates including cleared original rates', async () => {
    listGroups.mockResolvedValue({
      items: [
        makeGroup(),
        makeGroup({ id: 2, name: 'Public B', platform: 'anthropic', is_exclusive: false, rate_multiplier: 1 })
      ]
    })
    const wrapper = await mountModal({
      user: makeUser({ group_rates: { 1: 0.8, 2: 1.2 } })
    })

    const checkboxes = wrapper.findAll('input[type="checkbox"]')
    await checkboxes[0].trigger('change')
    await checkboxes[1].trigger('change')
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(3)
    await wrapper.findAll('input[type="checkbox"]')[1].trigger('change')
    await wrapper.findAll('input[type="checkbox"]')[1].trigger('change')

    const rateInputs = wrapper.findAll('input[type="number"]')
    await rateInputs[0].setValue('1.25')
    await rateInputs[1].setValue('')

    await wrapper.get('button.btn-primary').trigger('click')
    await flushPromises()

    expect(updateUser).toHaveBeenCalledWith(42, {
      allowed_groups: [1, 2],
      restrict_public_groups: true,
      group_rates: { 1: 1.25, 2: null }
    })
  })

  it('ignores non-numeric custom rates and restores implicit public availability when restriction is turned off', async () => {
    const wrapper = await mountModal({
      user: makeUser({ allowed_groups: [1, 2], restrict_public_groups: true })
    })

    const numberInput = wrapper.get('input[type="number"]')
    await numberInput.setValue('not-a-number')
    const restrictCheckbox = wrapper.findAll('input[type="checkbox"]')[1]
    await restrictCheckbox.trigger('change')
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(2)

    await wrapper.get('button.btn-primary').trigger('click')
    await flushPromises()

    expect(updateUser).toHaveBeenCalledWith(42, {
      allowed_groups: [1],
      restrict_public_groups: false,
      group_rates: undefined
    })
  })

  it('keeps the dialog open and reports no success when saving fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    updateUser.mockRejectedValueOnce(new Error('update denied'))
    const wrapper = await mountModal()
    const vm = wrapper.vm as any

    await wrapper.get('button.btn-primary').trigger('click')
    await flushPromises()

    expect(showSuccess).not.toHaveBeenCalled()
    expect(wrapper.emitted('success')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(vm.submitting).toBe(false)
    expect(consoleError).toHaveBeenCalled()
  })

  it('finishes loading with an empty state when groups cannot be loaded and emits close from the footer', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    listGroups.mockRejectedValueOnce(new Error('groups unavailable'))
    const wrapper = await mountModal()
    const vm = wrapper.vm as any

    expect(vm.loading).toBe(false)
    expect(wrapper.text()).toContain('common.noGroupsAvailable')

    await wrapper.findAll('button').find(button => button.text() === 'common.cancel')!.trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
    expect(consoleError).toHaveBeenCalled()
  })

  it.each(['', 'not-a-number'])('clears an existing custom rate when the input becomes %j', async value => {
    updateUser.mockResolvedValue({})
    const wrapper = await mountModal({ user: makeUser({ group_rates: { 1: 0.8 } }) })
    await wrapper.get('input[type="number"]').setValue(value)
    await wrapper.get('button.btn-primary').trigger('click')
    await flushPromises()

    expect(updateUser).toHaveBeenCalledWith(42, expect.objectContaining({ group_rates: { 1: null } }))
  })
})
