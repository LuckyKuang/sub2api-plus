import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount } from '@vue/test-utils'

import GroupReplaceModal from '../GroupReplaceModal.vue'

const { replaceGroup, showSuccess, showError } = vi.hoisted(() => ({
  replaceGroup: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    users: { replaceGroup }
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

const allGroups = [
  { id: 1, name: 'Old', status: 'active', is_exclusive: true, subscription_type: 'standard', platform: 'openai' },
  { id: 2, name: 'Target', status: 'active', is_exclusive: true, subscription_type: 'standard', platform: 'anthropic' },
  { id: 3, name: 'Inactive', status: 'inactive', is_exclusive: true, subscription_type: 'standard', platform: 'openai' },
  { id: 4, name: 'Public', status: 'active', is_exclusive: false, subscription_type: 'standard', platform: 'openai' },
  { id: 5, name: 'Subscription', status: 'active', is_exclusive: true, subscription_type: 'subscription', platform: 'openai' }
]

const mountModal = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(GroupReplaceModal, {
    props: {
      show: false,
      user: { id: 42, email: 'member@example.com' },
      oldGroup: { id: 1, name: 'Old' },
      allGroups,
      ...props
    },
    global: {
      stubs: {
        BaseDialog: {
          props: ['show', 'title', 'width'],
          emits: ['close'],
          template: '<div v-if="show"><slot /><slot name="footer" /></div>'
        },
        Icon: true
      }
    }
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

const findButton = (wrapper: ReturnType<typeof mount>, text: string) =>
  wrapper.findAll('button').find(button => button.text().includes(text))!

describe('GroupReplaceModal', () => {
  beforeEach(() => {
    replaceGroup.mockReset().mockResolvedValue({ migrated_keys: 3 })
    showSuccess.mockReset()
    showError.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('offers only active exclusive standard groups other than the current group', async () => {
    const wrapper = await mountModal()

    expect(wrapper.text()).toContain('Old')
    expect(wrapper.text()).toContain('Target')
    expect(wrapper.text()).not.toContain('Inactive')
    expect(wrapper.text()).not.toContain('Public')
    expect(wrapper.text()).not.toContain('Subscription')
    expect(findButton(wrapper, 'admin.users.replaceGroupConfirm').attributes('disabled')).toBeDefined()
  })

  it('migrates keys after selecting a target group and closes after success', async () => {
    const wrapper = await mountModal()
    await wrapper.get('input[type="radio"]').setValue()
    const confirm = findButton(wrapper, 'admin.users.replaceGroupConfirm')
    expect(confirm.attributes('disabled')).toBeUndefined()

    await confirm.trigger('click')
    await flushPromises()

    expect(replaceGroup).toHaveBeenCalledWith(42, 1, 2)
    expect(showSuccess).toHaveBeenCalledWith('admin.users.replaceGroupSuccess:{"count":3}')
    expect(wrapper.emitted('success')).toBeTruthy()
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('shows no other groups when none are eligible and never calls the API', async () => {
    const wrapper = await mountModal({ allGroups: [allGroups[0], allGroups[2], allGroups[3]] })
    expect(wrapper.text()).toContain('admin.users.noOtherGroups')
    expect(wrapper.find('input[type="radio"]').exists()).toBe(false)
    await (wrapper.vm as any).handleReplace()
    expect(replaceGroup).not.toHaveBeenCalled()
  })

  it('keeps the dialog open and the selection intact when replacement fails', async () => {
    expectConsoleDiagnostic('error', 'Failed to replace group:')
    replaceGroup.mockRejectedValueOnce(new Error('migration failed'))
    const wrapper = await mountModal()
    await wrapper.get('input[type="radio"]').setValue()
    const confirm = findButton(wrapper, 'admin.users.replaceGroupConfirm')
    await confirm.trigger('click')
    await flushPromises()

    expect(showError).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()
    expect(wrapper.emitted('success')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(confirm.attributes('disabled')).toBeUndefined()
    expect((wrapper.vm as any).selectedGroupId).toBe(2)
  })

  it('disables duplicate submission while replacement is in flight and resets selection on reopen', async () => {
    let resolveReplace!: (value: { migrated_keys: number }) => void
    replaceGroup.mockReturnValueOnce(new Promise(resolve => { resolveReplace = resolve }))
    const wrapper = await mountModal()
    await wrapper.get('input[type="radio"]').setValue()
    const confirm = findButton(wrapper, 'admin.users.replaceGroupConfirm')
    await confirm.trigger('click')
    await flushPromises()
    expect(confirm.attributes('disabled')).toBeDefined()
    expect(confirm.text()).toContain('common.saving')

    resolveReplace({ migrated_keys: 1 })
    await flushPromises()

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect((wrapper.vm as any).selectedGroupId).toBeNull()
    expect(findButton(wrapper, 'admin.users.replaceGroupConfirm').attributes('disabled')).toBeDefined()
  })

  it('does nothing without an old group/user and emits close from cancel', async () => {
    const wrapper = await mountModal({ oldGroup: null })
    expect(wrapper.text()).not.toContain('admin.users.replaceGroupHint')
    await wrapper.findAll('button').find(button => button.text() === 'common.cancel')!.trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
    await (wrapper.vm as any).handleReplace()
    expect(replaceGroup).not.toHaveBeenCalled()
  })
})
