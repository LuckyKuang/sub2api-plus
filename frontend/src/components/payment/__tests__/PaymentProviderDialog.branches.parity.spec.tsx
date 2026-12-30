import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentProviderDialog from '../PaymentProviderDialog'
import type { ProviderInstance } from '@/types/payment'

const notices = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string, options?: { field?: string; version?: string; [k: string]: unknown }) => {
    if (key === 'admin.settings.payment.validationFieldRequired' && options?.field) return `admin.settings.payment.validationFieldRequired:${options.field}`
    if (key === 'admin.settings.payment.stripeWebhookApiVersionHint' && options?.version) return `admin.settings.payment.stripeWebhookApiVersionHint:${options.version}`
    return key
  } }),
}))

type DialogHandle = { reset: (key: string) => void; loadProvider: (provider: ProviderInstance) => void }
const allKeyOptions = [
  { value: 'easypay', label: 'EasyPay' }, { value: 'alipay', label: 'Alipay' },
  { value: 'wxpay', label: 'WeChat Pay' }, { value: 'stripe', label: 'Stripe' }, { value: 'airwallex', label: 'Airwallex' },
]
const enabledKeyOptions = allKeyOptions.filter(option => option.value !== 'stripe')
const allPaymentTypes = [{ value: 'alipay', label: 'Alipay' }, { value: 'wxpay', label: 'WeChat Pay' }]
const baseProps = { show: true, saving: false, editing: null, allKeyOptions, enabledKeyOptions, allPaymentTypes, redirectLabel: 'Redirect' }

function providerFactory(overrides: Partial<ProviderInstance> = {}): ProviderInstance {
  return {
    id: 1, provider_key: 'airwallex', name: 'Airwallex', config: {}, supported_types: ['airwallex'],
    enabled: true, payment_mode: '', refund_enabled: false, allow_user_refund: false, limits: '', sort_order: 0,
    ...overrides,
  }
}
async function mountDialog(editing: ProviderInstance | null = null, extra: Record<string, unknown> = {}) {
  const ref = createRef<DialogHandle>()
  const save = vi.fn()
  const view = render(<PaymentProviderDialog ref={ref} {...baseProps} {...extra} editing={editing} onSave={save} onClose={vi.fn()} />)
  await screen.findByRole('dialog', { name: editing ? 'admin.settings.payment.editProvider' : 'admin.settings.payment.createProvider' })
  return { ref, save, unmount: view.unmount }
}
function providerForm(last = false) {
  const forms = document.querySelectorAll<HTMLFormElement>('#provider-form')
  return (last ? forms[forms.length - 1] : forms[0])!
}
const isSelected = (button: Element | null) => !!button && button.className.includes('bg-primary-500')
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const inputAfterLabel = (prefix: string) => {
  const label = Array.from(document.querySelectorAll('label')).find(el => (el.textContent ?? '').trim().startsWith(prefix))
  if (!label) throw new Error(`label ${prefix} not found`)
  return label.parentElement!.querySelector('input') as HTMLInputElement
}
const chooseOption = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  await click(await screen.findByRole('option', { name }))
}

beforeEach(() => { vi.clearAllMocks() })

describe('PaymentProviderDialog controls and validation branches', () => {
  it('toggles switches, payment modes, supported types, custom methods, sensitive fields and limits', async () => {
    const provider = providerFactory({
      provider_key: 'easypay', name: 'EasyPay',
      config: {
        pid: 'pid-1', pkey: 'secret', apiBase: 'https://pay.example.com',
        notifyUrl: 'https://notify.example.com/api/v1/payment/webhook/easypay',
        returnUrl: 'https://return.example.com/payment/result', refundSuccessCode: '1',
      },
      supported_types: ['alipay', 'wxpay'], payment_mode: 'qrcode',
    })
    const { ref, save } = await mountDialog(null, { enabledKeyOptions: allKeyOptions })
    await act(async () => { ref.current!.loadProvider(provider); await Promise.resolve() })

    const switches = () => screen.getAllByRole('switch')
    expect(switches()).toHaveLength(2)
    await click(switches()[0]!)
    await click(switches()[1]!)
    expect(switches()[0]).toHaveAttribute('aria-checked', 'false')
    expect(switches()).toHaveLength(3)
    await click(switches()[2]!)
    expect(switches()[2]).toHaveAttribute('aria-checked', 'true')
    await click(switches()[1]!)
    expect(switches()).toHaveLength(2)
    expect(screen.queryByRole('switch', { name: 'admin.settings.payment.allowUserRefund' })).not.toBeInTheDocument()

    const modePopup = screen.getByRole('button', { name: 'admin.settings.payment.modePopup' })
    const modeQr = screen.getByRole('button', { name: 'admin.settings.payment.modeQRCode' })
    expect(isSelected(modeQr)).toBe(true)
    await click(modePopup)
    expect(isSelected(modePopup)).toBe(true)
    expect(isSelected(modeQr)).toBe(false)
    await click(modeQr)
    expect(isSelected(modeQr)).toBe(true)

    const alipayButton = screen.getByRole('button', { name: 'Alipay' })
    expect(isSelected(alipayButton)).toBe(true)
    await click(alipayButton)
    expect(isSelected(alipayButton)).toBe(false)
    await click(alipayButton)
    expect(isSelected(alipayButton)).toBe(true)

    await click(screen.getByRole('button', { name: 'admin.settings.payment.addCustomMethod' }))
    const customInputs = await screen.findAllByPlaceholderText('credit_card')
    expect(customInputs).toHaveLength(2)
    await change(customInputs[0]!, 'ldc')
    await change(customInputs[1]!, 'epay')
    await change(screen.getByPlaceholderText('admin.settings.payment.customMethodDisplayNamePlaceholder'), 'LDC')
    const ldcButton = await screen.findByRole('button', { name: 'LDC' })
    expect(isSelected(ldcButton)).toBe(false)
    await click(ldcButton)
    expect(isSelected(screen.getByRole('button', { name: 'LDC' }))).toBe(true)
    await click(screen.getByRole('button', { name: 'common.delete' }))
    expect(screen.queryAllByPlaceholderText('credit_card')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'LDC' })).not.toBeInTheDocument()

    const password = document.querySelector<HTMLInputElement>('input[type="password"]')!
    expect(password).not.toBeNull()
    const toggleVisibility = password.parentElement!.querySelector('button')!
    await click(toggleVisibility)
    expect(document.querySelector<HTMLInputElement>('input[type="text"].pr-10')).not.toBeNull()

    const limitsToggle = screen.getByText('admin.settings.payment.limitsTitle').closest('button')!
    const limitsPanel = limitsToggle.nextElementSibling as HTMLElement
    expect(limitsPanel.style.display).toBe('none')
    await click(limitsToggle)
    expect(limitsPanel.style.display).toBe('')
    await click(limitsToggle)
    expect(limitsPanel.style.display).toBe('none')
    await click(limitsToggle)
    expect(limitsPanel.style.display).toBe('')
    const limitInputs = document.querySelectorAll<HTMLInputElement>('input[type="number"]')
    expect(limitInputs.length).toBeGreaterThanOrEqual(3)
    await act(async () => { fireEvent.input(limitInputs[0]!, { target: { value: '10' } }) })
    await act(async () => { fireEvent.input(limitInputs[1]!, { target: { value: '20' } }) })
    await act(async () => { fireEvent.input(limitInputs[1]!, { target: { value: 'abc' } }) })
    await act(async () => { fireEvent.input(limitInputs[2]!, { target: { value: '-5' } }) })
    await act(async () => { fireEvent.input(limitInputs[2]!, { target: { value: '0' } }) })
    await act(async () => { fireEvent.input(limitInputs[2]!, { target: { value: '5' } }) })

    await act(async () => { fireEvent.submit(providerForm()); await Promise.resolve() })
    const payload = save.mock.calls[0]![0]
    expect(JSON.parse(payload.limits)).toEqual({ wxpay: { singleMin: 10, dailyLimit: 5 } })
    expect(payload).toMatchObject({
      provider_key: 'easypay', name: 'EasyPay', enabled: false, refund_enabled: false, allow_user_refund: false,
      payment_mode: 'qrcode', supported_types: ['wxpay', 'alipay'],
    })

    // Switching provider key resets modes, types, limits and custom methods.
    await chooseOption(screen.getAllByRole('combobox')[0]!, 'Stripe')
    expect(screen.queryByRole('button', { name: 'admin.settings.payment.modePopup' })).not.toBeInTheDocument()
    expect(isSelected(screen.getByRole('button', { name: 'Alipay' }))).toBe(true)
    expect(isSelected(screen.getByRole('button', { name: 'WeChat Pay' }))).toBe(true)
    expect(isSelected(screen.getByRole('button', { name: 'payment.methods.card' }))).toBe(true)
    expect(isSelected(screen.getByRole('button', { name: 'payment.methods.link' }))).toBe(true)
    expect(screen.getByText('CNY')).toBeInTheDocument()
    expect(screen.queryAllByPlaceholderText('credit_card')).toHaveLength(0)
    expect(screen.queryByText('admin.settings.payment.easypayCustomMethods')).not.toBeInTheDocument()
    const stripeLimitInputs = document.querySelectorAll<HTMLInputElement>('input[type="number"]')
    expect(stripeLimitInputs).toHaveLength(3)
    for (const input of Array.from(stripeLimitInputs)) expect(input.value).toBe('')
  })

  it('renders alipay redirect mode, stripe limits and fallback type labels', async () => {
    const { ref } = await mountDialog()
    await act(async () => { ref.current!.reset('alipay'); await Promise.resolve() })
    const redirectButton = screen.getAllByRole('button').find(button => button.textContent === 'admin.settings.payment.modeRedirect')!
    expect(redirectButton).toBeInTheDocument()
    await click(redirectButton)
    expect(isSelected(redirectButton)).toBe(true)

    await act(async () => { ref.current!.reset('stripe'); await Promise.resolve() })
    expect(screen.getByText('Stripe')).toBeInTheDocument()
    expect(document.querySelectorAll('input[type="number"]')).toHaveLength(3)

    await act(async () => { ref.current!.reset('unknown-provider'); await Promise.resolve() })
    expect(screen.queryByText('admin.settings.payment.supportedTypes')).not.toBeInTheDocument()
    expect(screen.queryByText('admin.settings.payment.limitsTitle')).not.toBeInTheDocument()
    expect(document.querySelectorAll('input[type="number"]')).toHaveLength(0)
    expect(document.querySelectorAll('#provider-form input[type="text"]')).toHaveLength(1)
  })

  it('validates required fields, preserves edit-mode secrets and reports custom method errors', async () => {
    const { ref, save } = await mountDialog()
    await act(async () => { ref.current!.reset('stripe'); await Promise.resolve() })
    await act(async () => { fireEvent.submit(providerForm()); await Promise.resolve() })
    await waitFor(() => expect(notices.showError).toHaveBeenLastCalledWith('admin.settings.payment.validationNameRequired'))
    expect(save).not.toHaveBeenCalled()

    await change(providerForm().querySelector<HTMLInputElement>('input[type="text"]')!, 'Stripe provider')
    await act(async () => { fireEvent.submit(providerForm()); await Promise.resolve() })
    await waitFor(() => expect(notices.showError.mock.calls.length).toBeGreaterThan(1))
    expect(save).not.toHaveBeenCalled()

    const stripeProvider = providerFactory({ provider_key: 'stripe', name: 'Stripe', config: { publishableKey: 'pk_test' }, supported_types: ['card'] })
    const stripeEdit = await mountDialog(stripeProvider)
    await act(async () => { stripeEdit.ref.current!.loadProvider(stripeProvider); await Promise.resolve() })
    await act(async () => { fireEvent.submit(providerForm(true)); await Promise.resolve() })
    const stripePayload = stripeEdit.save.mock.calls[0]![0]
    expect(stripePayload.config).toEqual({ publishableKey: 'pk_test', currency: 'CNY' })
    expect(stripePayload.config.secretKey).toBeUndefined()
    stripeEdit.unmount()

    await act(async () => { ref.current!.reset('easypay'); await Promise.resolve() })
    await change(providerForm().querySelector<HTMLInputElement>('input[type="text"]')!, 'EasyPay')
    await change(inputAfterLabel('PID'), 'pid')
    await change(inputAfterLabel('admin.settings.payment.field_apiBase'), 'https://pay.example.com')

    const errors: Array<[Record<string, string>, string]> = [
      [{ type: 'only-name', upstreamType: '', displayName: 'X' }, 'admin.settings.payment.validationEasyPayCustomMethodRequired'],
      [{ type: 'BAD TYPE', upstreamType: 'epay', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodTypeInvalid'],
      [{ type: 'ldc', upstreamType: 'BAD TYPE', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodUpstreamTypeInvalid'],
      [{ type: 'alipay', upstreamType: 'epay', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodReserved'],
      [{ type: 'wxpay_custom', upstreamType: 'epay', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodPrefixReserved'],
    ]
    for (const [method, message] of errors) {
      await click(screen.getByRole('button', { name: 'admin.settings.payment.addCustomMethod' }))
      const customInputs = await screen.findAllByPlaceholderText('credit_card')
      await change(customInputs[0]!, method.type)
      if (method.upstreamType) await change(customInputs[1]!, method.upstreamType)
      if (method.displayName) await change(screen.getByPlaceholderText('admin.settings.payment.customMethodDisplayNamePlaceholder'), method.displayName)
      notices.showError.mockClear()
      await act(async () => { fireEvent.submit(providerForm()); await Promise.resolve() })
      await waitFor(() => expect(notices.showError).toHaveBeenLastCalledWith(message))
      await click(screen.getByRole('button', { name: 'common.delete' }))
    }
    await click(screen.getByRole('button', { name: 'admin.settings.payment.addCustomMethod' }))
    await click(screen.getByRole('button', { name: 'admin.settings.payment.addCustomMethod' }))
    const duplicateInputs = await screen.findAllByPlaceholderText('credit_card')
    expect(duplicateInputs).toHaveLength(4)
    await change(duplicateInputs[0]!, 'ldc')
    await change(duplicateInputs[1]!, 'epay')
    await change(duplicateInputs[2]!, 'ldc')
    await change(duplicateInputs[3]!, 'epay2')
    notices.showError.mockClear()
    await act(async () => { fireEvent.submit(providerForm()); await Promise.resolve() })
    await waitFor(() => expect(notices.showError).toHaveBeenLastCalledWith('admin.settings.payment.validationEasyPayCustomMethodDuplicate'))
  })

  it('loads provider variants, callback bases, limits and invalid persisted values', async () => {
    const { ref } = await mountDialog()
    const easyPay = providerFactory({
      provider_key: 'easypay', name: 'EasyPay', payment_mode: 'popup', supported_types: ['alipay'],
      config: {
        pid: 'pid', apiBase: 'https://pay.example.com',
        notifyUrl: 'https://notify.example.com/api/v1/payment/webhook/easypay',
        returnUrl: 'https://return.example.com/payment/result',
        customMethods: JSON.stringify([{ type: 'ldc', upstreamType: 'epay', displayName: 'LDC' }]),
      },
      limits: JSON.stringify({ alipay: { singleMin: 10 } }),
    })
    await act(async () => { ref.current!.loadProvider(easyPay); await Promise.resolve() })
    expect(isSelected(screen.getByRole('button', { name: 'admin.settings.payment.modePopup' }))).toBe(true)
    expect(screen.getByText('/api/v1/payment/webhook/easypay').parentElement!.querySelector('input')).toHaveValue('https://notify.example.com')
    expect(screen.getByText('/payment/result').parentElement!.querySelector('input')).toHaveValue('https://return.example.com')
    expect(screen.getAllByDisplayValue('ldc')).toHaveLength(1)
    expect(screen.getAllByDisplayValue('epay')).toHaveLength(1)
    expect(screen.getAllByDisplayValue('LDC')).toHaveLength(1)
    const limitsToggle = screen.getByText('admin.settings.payment.limitsTitle').closest('button')!
    expect((limitsToggle.nextElementSibling as HTMLElement).style.display).toBe('')
    expect(document.querySelectorAll<HTMLInputElement>('input[type="number"]')[0]).toHaveValue(10)

    await act(async () => {
      ref.current!.loadProvider(providerFactory({
        provider_key: 'easypay', payment_mode: 'bogus', supported_types: undefined as never,
        config: { customMethods: '{bad json', pid: 'pid' }, limits: '{bad json',
      }))
      await Promise.resolve()
    })
    expect(isSelected(screen.getByRole('button', { name: 'admin.settings.payment.modeQRCode' }))).toBe(true)
    expect(isSelected(screen.getByRole('button', { name: 'Alipay' }))).toBe(false)
    expect(isSelected(screen.getByRole('button', { name: 'WeChat Pay' }))).toBe(false)
    expect(screen.queryAllByPlaceholderText('credit_card')).toHaveLength(0)
    expect(screen.queryByText('admin.settings.payment.limitsTitle')).not.toBeInTheDocument()

    await act(async () => {
      ref.current!.loadProvider(providerFactory({ provider_key: 'alipay', payment_mode: 'redirect', config: {} }))
      await Promise.resolve()
    })
    expect(isSelected(screen.getByRole('button', { name: 'admin.settings.payment.modeRedirect' }))).toBe(true)
    await act(async () => {
      ref.current!.loadProvider(providerFactory({ provider_key: 'alipay', payment_mode: 'popup', config: {} }))
      await Promise.resolve()
    })
    expect(isSelected(screen.getByRole('button', { name: 'admin.settings.payment.modeQRCode' }))).toBe(true)
    await act(async () => {
      ref.current!.loadProvider(providerFactory({ provider_key: 'airwallex', payment_mode: 'invalid', config: {} }))
      await Promise.resolve()
    })
    expect(screen.queryByRole('button', { name: 'admin.settings.payment.modeQRCode' })).not.toBeInTheDocument()
    expect(screen.getByText(/admin\.settings\.payment\.field_currency/)).toBeInTheDocument()
    expect(screen.getByText('CNY')).toBeInTheDocument()
  })
})
