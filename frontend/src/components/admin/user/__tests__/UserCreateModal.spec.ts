import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import UserCreateModal from '../UserCreateModal.vue'

const {
  createUser,
  showSuccess,
  showError,
  stepUpRun,
  isStepUpBlocked,
  isStepUpCancelled,
  stepUpBlockReason
} = vi.hoisted(() => ({
  createUser: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn(),
  stepUpRun: vi.fn((action: () => Promise<unknown>) => action()),
  isStepUpBlocked: vi.fn(() => false),
  isStepUpCancelled: vi.fn(() => false),
  stepUpBlockReason: vi.fn(() => '')
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    users: { create: createUser }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showSuccess, showError })
}))

vi.mock('@/composables/useStepUp', () => ({
  useStepUp: () => ({ run: stepUpRun }),
  isStepUpBlocked,
  isStepUpCancelled,
  stepUpBlockReason
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  }
})

const mountModal = async (show = false) => {
  const wrapper = mount(UserCreateModal, {
    props: { show },
    global: {
      stubs: {
        BaseDialog: {
          props: ['show', 'title', 'width'],
          emits: ['close'],
          template: '<div v-if="show"><slot /><slot name="footer" /></div>'
        },
        Select: {
          props: ['modelValue', 'options'],
          emits: ['update:modelValue'],
          template: '<select :value="modelValue"><option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option></select>'
        },
        Icon: true,
        TotpStepUpDialog: true
      }
    }
  })
  if (show) {
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
  } else {
    await flushPromises()
  }
  return wrapper
}

const fillRequired = async (wrapper: ReturnType<typeof mount>) => {
  const inputs = wrapper.findAll('input')
  await inputs[0].setValue('new@example.com')
  await inputs[1].setValue('secret-password')
}

describe('UserCreateModal', () => {
  beforeEach(() => {
    createUser.mockReset().mockResolvedValue({})
    showSuccess.mockReset()
    showError.mockReset()
    stepUpRun.mockReset().mockImplementation((action: () => Promise<unknown>) => action())
    isStepUpBlocked.mockReset().mockReturnValue(false)
    isStepUpCancelled.mockReset().mockReturnValue(false)
    stepUpBlockReason.mockReset().mockReturnValue('')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('generates a 16-character password from the documented safe alphabet', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const wrapper = await mountModal(true)

    const generate = wrapper.findAll('button').find(button => button.attributes('type') === 'button')!
    await generate.trigger('click')

    const password = (wrapper.findAll('input')[1].element as HTMLInputElement).value
    expect(password).toBe('A'.repeat(16))

    vi.spyOn(Math, 'random').mockReturnValue(0.999999)
    await generate.trigger('click')
    const lastChar = (wrapper.findAll('input')[1].element as HTMLInputElement).value[0]
    expect(lastChar).toBe('*')
  })

  it('creates a user with a numeric balance and closes after success', async () => {
    const wrapper = await mountModal(true)
    const inputs = wrapper.findAll('input')
    await inputs[0].setValue('new@example.com')
    await inputs[1].setValue('secret-password')
    await inputs[2].setValue('new-user')
    await inputs[3].setValue('12.5')
    await inputs[4].setValue('4')
    await inputs[5].setValue('30')

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(stepUpRun).toHaveBeenCalledTimes(1)
    expect(createUser).toHaveBeenCalledWith({
      email: 'new@example.com',
      password: 'secret-password',
      username: 'new-user',
      notes: '',
      role: 'user',
      concurrency: 4,
      rpm_limit: 30,
      balance: 12.5
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.users.userCreated')
    expect(wrapper.emitted('success')).toBeTruthy()
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('omits balance when it is blank or whitespace and resets the form after reopening', async () => {
    const wrapper = await mountModal(true)
    await fillRequired(wrapper)
    await wrapper.findAll('input')[3].setValue('   ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createUser).toHaveBeenCalledTimes(1)
    expect(createUser.mock.calls[0][0]).not.toHaveProperty('balance')

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect((wrapper.findAll('input')[0].element as HTMLInputElement).value).toBe('')
    expect((wrapper.findAll('input')[1].element as HTMLInputElement).value).toBe('')
  })

  it('prevents a duplicate create request while the first one is pending', async () => {
    let resolveCreate!: () => void
    createUser.mockReturnValueOnce(new Promise<void>(resolve => { resolveCreate = resolve }))
    const wrapper = await mountModal(true)
    await fillRequired(wrapper)
    const vm = wrapper.vm as any

    const first = vm.submit()
    await vm.submit()
    expect(createUser).toHaveBeenCalledOnce()

    resolveCreate()
    await first
    await flushPromises()
    expect(vm.loading).toBe(false)
  })

  it('silently ignores a cancelled step-up and keeps the form open', async () => {
    isStepUpCancelled.mockReturnValue(true)
    stepUpRun.mockRejectedValueOnce(new Error('cancelled'))
    const wrapper = await mountModal(true)
    await fillRequired(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(showError).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.emitted('success')).toBeUndefined()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
  })

  it.each([
    ['STEP_UP_ADMIN_API_KEY_FORBIDDEN', 'stepUp.adminApiKeyForbidden'],
    ['STEP_UP_TOTP_NOT_ENABLED', 'stepUp.notEnabled']
  ])('reports a blocked step-up reason %s', async (reason, message) => {
    isStepUpBlocked.mockReturnValue(true)
    stepUpBlockReason.mockReturnValue(reason)
    stepUpRun.mockRejectedValueOnce(new Error('blocked'))
    const wrapper = await mountModal(true)
    await fillRequired(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(showError).toHaveBeenCalledWith(message)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('shows the API error message or fallback and allows retry', async () => {
    createUser.mockRejectedValueOnce(new Error('email already exists'))
    const wrapper = await mountModal(true)
    await fillRequired(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('email already exists')
    expect(wrapper.emitted('close')).toBeUndefined()

    createUser.mockRejectedValueOnce({})
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.users.failedToCreate')

    createUser.mockResolvedValueOnce({})
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('success')).toBeTruthy()
  })
})
