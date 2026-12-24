import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount } from '@vue/test-utils'

import UserBalanceModal from '../UserBalanceModal.vue'

const { updateBalance, showSuccess, showError } = vi.hoisted(() => ({
  updateBalance: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    users: { updateBalance }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showSuccess, showError })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  }
})

const makeUser = (overrides: Record<string, unknown> = {}) => ({
  id: 42,
  email: 'member@example.com',
  balance: 10.5,
  ...overrides
})

const mountModal = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(UserBalanceModal, {
    props: {
      show: false,
      user: makeUser(),
      operation: 'add',
      ...props
    },
    global: {
      stubs: {
        BaseDialog: {
          props: ['show', 'title', 'width'],
          emits: ['close'],
          template: '<div v-if="show"><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

const findButton = (wrapper: ReturnType<typeof mount>, text: string) =>
  wrapper.findAll('button').find(button => button.text() === text)!

describe('UserBalanceModal', () => {
  beforeEach(() => {
    updateBalance.mockReset().mockResolvedValue({})
    showSuccess.mockReset()
    showError.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('deposits the entered amount with notes and closes after success', async () => {
    const wrapper = await mountModal()
    const amountInput = wrapper.get('input[type="number"]')
    await amountInput.setValue('2.5')
    await wrapper.get('textarea').setValue('manual top up')
    expect(wrapper.text()).toContain('$13.00')

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(updateBalance).toHaveBeenCalledWith(42, 2.5, 'add', 'manual top up')
    expect(showSuccess).toHaveBeenCalledWith('common.success')
    expect(showError).not.toHaveBeenCalled()
    expect(wrapper.emitted('success')).toBeTruthy()
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('withdraws the full balance and previews a zero balance without negative zero formatting', async () => {
    const wrapper = await mountModal({ operation: 'subtract' })
    await wrapper.findAll('button').find(button => button.text() === 'admin.users.withdrawAll')!.trigger('click')
    expect((wrapper.get('input[type="number"]').element as HTMLInputElement).value).toBe('10.5')
    expect(wrapper.text()).toContain('$0.00')

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(updateBalance).toHaveBeenCalledWith(42, 10.5, 'subtract', '')
  })

  it.each([
    ['0', 'admin.users.amountRequired'],
    ['-1', 'admin.users.amountRequired']
  ])('rejects a non-positive amount %s without calling the API', async (amount, errorKey) => {
    const wrapper = await mountModal()
    await wrapper.get('input[type="number"]').setValue(amount)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(updateBalance).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith(errorKey)
    expect(wrapper.emitted('success')).toBeUndefined()
  })

  it('rejects a withdrawal larger than the current balance', async () => {
    const wrapper = await mountModal({ operation: 'subtract' })
    await wrapper.get('input[type="number"]').setValue('10.51')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(updateBalance).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.users.insufficientBalance')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('shows the API failure detail and allows a retry', async () => {
    expectConsoleDiagnostic('error', 'Failed to update balance:')
    updateBalance.mockRejectedValueOnce({ response: { data: { detail: 'balance locked' } } })
    const wrapper = await mountModal()
    await wrapper.get('input[type="number"]').setValue('1')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(showError).toHaveBeenCalledWith('balance locked')
    expect(wrapper.emitted('success')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()

    updateBalance.mockResolvedValueOnce({})
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(updateBalance).toHaveBeenCalledTimes(2)
  })

  it('falls back to a generic error when the API rejects without details', async () => {
    expectConsoleDiagnostic('error', 'Failed to update balance:')
    updateBalance.mockRejectedValueOnce(new Error('network down'))
    const wrapper = await mountModal()
    await wrapper.get('input[type="number"]').setValue('1')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(showError).toHaveBeenCalledWith('common.error')
  })

  it('disables the confirm button while a request is in flight', async () => {
    let resolveUpdate!: () => void
    updateBalance.mockReturnValueOnce(new Promise<void>(resolve => { resolveUpdate = resolve }))
    const wrapper = await mountModal()
    await wrapper.get('input[type="number"]').setValue('1')
    const submit = wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    resolveUpdate()
    await submit
    await flushPromises()
  })

  it.each([
    [0, '0.00'],
    [1.5, '1.50'],
    [1.23456789, '1.23456789'],
    [1000000, '1000000.00']
  ])('formats balance %s as %s and resets state when reopened', async (balance, expected) => {
    const wrapper = await mountModal({ user: makeUser({ balance }) })
    expect(wrapper.text()).toContain(`$${expected}`)

    await wrapper.get('input[type="number"]').setValue('2')
    await wrapper.get('textarea').setValue('draft')
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()

    expect((wrapper.get('input[type="number"]').element as HTMLInputElement).value).toBe('0')
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('')
  })

  it('emits close from cancel and submits nothing when there is no user', async () => {
    const wrapper = await mountModal({ user: null })
    expect(wrapper.find('form').exists()).toBe(false)
    await findButton(wrapper, 'common.cancel').trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
    await (wrapper.vm as any).handleBalanceSubmit()
    expect(updateBalance).not.toHaveBeenCalled()
  })
})
