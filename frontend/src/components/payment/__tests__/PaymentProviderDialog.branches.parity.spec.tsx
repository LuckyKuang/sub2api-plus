import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentProviderDialog from '../PaymentProviderDialog'
import type { ProviderInstance } from '@/types/payment'

const notices = vi.hoisted(() => ({ showError: vi.fn() }))
const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => notices }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
      const state = actual.useSetup(setup, props)
      setups.push(state)
      return state
    },
  }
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
// ToggleSwitch also uses useSetup; select the dialog's own state.
const state = () => setups.filter(candidate => typeof candidate.handleSave === 'function').at(-1)!

beforeEach(() => { vi.clearAllMocks(); setups.length = 0 })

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
    const { ref, save } = await mountDialog(provider)
    await act(async () => { ref.current!.loadProvider(provider); await Promise.resolve() })
    const s = state()

    const switches = () => screen.getAllByRole('switch')
    expect(switches()).toHaveLength(2)
    fireEvent.click(switches()[0]!)
    fireEvent.click(switches()[1]!)
    expect(s.form.enabled).toBe(false)
    expect(s.form.refund_enabled).toBe(true)
    expect(switches()).toHaveLength(3)
    fireEvent.click(switches()[2]!)
    expect(s.form.allow_user_refund).toBe(true)
    fireEvent.click(switches()[1]!)
    expect(s.form.refund_enabled).toBe(false)
    expect(s.form.allow_user_refund).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'admin.settings.payment.modePopup' }))
    expect(s.form.payment_mode).toBe('popup')
    fireEvent.click(screen.getByRole('button', { name: 'admin.settings.payment.modeQRCode' }))
    expect(s.form.payment_mode).toBe('qrcode')

    const alipayButton = screen.getByRole('button', { name: 'Alipay' })
    fireEvent.click(alipayButton)
    expect(s.form.supported_types).not.toContain('alipay')
    fireEvent.click(alipayButton)
    expect(s.form.supported_types).toContain('alipay')

    fireEvent.click(screen.getByRole('button', { name: 'admin.settings.payment.addCustomMethod' }))
    expect(s.easyPayCustomMethods).toHaveLength(1)
    const customInputs = screen.getAllByPlaceholderText('credit_card')
    fireEvent.change(customInputs[0]!, { target: { value: 'ldc' } })
    fireEvent.change(customInputs[1]!, { target: { value: 'epay' } })
    fireEvent.change(screen.getByPlaceholderText('admin.settings.payment.customMethodDisplayNamePlaceholder'), { target: { value: 'LDC' } })
    fireEvent.click(await screen.findByRole('button', { name: 'LDC' }))
    expect(s.form.supported_types).toContain('ldc')
    fireEvent.click(screen.getByRole('button', { name: 'common.delete' }))
    expect(s.easyPayCustomMethods).toHaveLength(0)

    const password = document.querySelector<HTMLInputElement>('input[type="password"]')!
    expect(password).not.toBeNull()
    const toggleVisibility = password.parentElement!.querySelector('button')!
    fireEvent.click(toggleVisibility)
    expect(document.querySelector<HTMLInputElement>('input[type="text"].pr-10')).not.toBeNull()

    const limitsToggle = screen.getByText('admin.settings.payment.limitsTitle').closest('button')!
    expect(s.limitsExpanded.value).toBe(false)
    fireEvent.click(limitsToggle)
    expect(s.limitsExpanded.value).toBe(true)
    fireEvent.click(limitsToggle)
    expect(s.limitsExpanded.value).toBe(false)
    fireEvent.click(limitsToggle)
    expect(s.limitsExpanded.value).toBe(true)
    const limitInputs = document.querySelectorAll<HTMLInputElement>('input[type="number"]')
    expect(limitInputs.length).toBeGreaterThanOrEqual(3)
    const firstLimitType = s.limitableTypes.value[0].value
    fireEvent.input(limitInputs[0]!, { target: { value: '10' } })
    expect(s.limits[firstLimitType].singleMin).toBe(10)
    fireEvent.input(limitInputs[1]!, { target: { value: '20' } })
    expect(s.limits[firstLimitType].singleMax).toBe(20)
    fireEvent.input(limitInputs[1]!, { target: { value: 'abc' } })
    expect(s.limits[firstLimitType].singleMax).toBeUndefined()
    fireEvent.input(limitInputs[2]!, { target: { value: '-5' } })
    expect(s.limits[firstLimitType].dailyLimit).toBeUndefined()
    fireEvent.input(limitInputs[2]!, { target: { value: '0' } })
    expect(s.limits[firstLimitType].dailyLimit).toBeUndefined()
    fireEvent.input(limitInputs[2]!, { target: { value: '5' } })
    expect(s.limits[firstLimitType].dailyLimit).toBe(5)

    await act(async () => { fireEvent.submit(providerForm()); await Promise.resolve() })
    expect(JSON.parse(save.mock.calls[0]![0].limits)).toEqual({ [firstLimitType]: { singleMin: 10, dailyLimit: 5 } })

    await act(async () => {
      s.form.provider_key = 'stripe'
      s.onKeyChange()
      await Promise.resolve()
    })
    expect(s.form.supported_types).toEqual(['card', 'alipay', 'wxpay', 'link'])
    expect(s.form.payment_mode).toBe('')
    expect(s.config.currency).toBe('CNY')
    expect(s.limits).toEqual({})
    expect(s.easyPayCustomMethods).toHaveLength(0)
  })

  it('renders alipay redirect mode, stripe limits and fallback type labels', async () => {
    const { ref } = await mountDialog()
    await act(async () => { ref.current!.reset('alipay'); await Promise.resolve() })
    expect(screen.getAllByRole('button').some(button => button.textContent === 'admin.settings.payment.modeRedirect')).toBe(true)
    fireEvent.click(screen.getAllByRole('button').find(button => button.textContent === 'admin.settings.payment.modeRedirect')!)
    expect(state().form.payment_mode).toBe('redirect')

    await act(async () => { ref.current!.reset('stripe'); await Promise.resolve() })
    expect(state().limitableTypes.value).toEqual([{ value: 'stripe', label: 'Stripe' }])
    await act(async () => { ref.current!.reset('unknown-provider'); await Promise.resolve() })
    expect(state().form.supported_types).toEqual([])
    expect(state().resolvedFields.value).toEqual([])
    expect(state().limitableTypes.value).toEqual([])
  })

  it('validates required fields, preserves edit-mode secrets and reports custom method errors', async () => {
    const { ref, save } = await mountDialog()
    const original = state()
    await act(async () => { ref.current!.reset('stripe'); await Promise.resolve() })
    await act(async () => { fireEvent.submit(providerForm()); await Promise.resolve() })
    await waitFor(() => expect(notices.showError).toHaveBeenLastCalledWith('admin.settings.payment.validationNameRequired'))
    expect(save).not.toHaveBeenCalled()

    await act(async () => { original.form.name = 'Stripe provider'; fireEvent.submit(providerForm()); await Promise.resolve() })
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

    await act(async () => {
      ref.current!.reset('easypay')
      original.form.name = 'EasyPay'
      original.config.pid = 'pid'
      original.config.apiBase = 'https://pay.example.com'
      original.easyPayCustomMethods.splice(0, original.easyPayCustomMethods.length)
      await Promise.resolve()
    })
    const errors: Array<[Record<string, string>, string]> = [
      [{ type: 'only-name', upstreamType: '', displayName: 'X' }, 'admin.settings.payment.validationEasyPayCustomMethodRequired'],
      [{ type: 'BAD TYPE', upstreamType: 'epay', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodTypeInvalid'],
      [{ type: 'ldc', upstreamType: 'BAD TYPE', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodUpstreamTypeInvalid'],
      [{ type: 'alipay', upstreamType: 'epay', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodReserved'],
      [{ type: 'wxpay_custom', upstreamType: 'epay', displayName: '' }, 'admin.settings.payment.validationEasyPayCustomMethodPrefixReserved'],
    ]
    for (const [method, message] of errors) {
      await act(async () => {
        original.easyPayCustomMethods.splice(0, original.easyPayCustomMethods.length, method)
        notices.showError.mockClear()
        fireEvent.submit(providerForm())
        await Promise.resolve()
      })
      await waitFor(() => expect(notices.showError).toHaveBeenLastCalledWith(message))
    }
    await act(async () => {
      original.easyPayCustomMethods.splice(0, original.easyPayCustomMethods.length,
        { type: 'ldc', upstreamType: 'epay', displayName: '' },
        { type: 'ldc', upstreamType: 'epay2', displayName: '' },
      )
      notices.showError.mockClear()
      fireEvent.submit(providerForm())
      await Promise.resolve()
    })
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
    const s = state()
    expect(s.form.payment_mode).toBe('popup')
    expect(s.notifyBaseUrl.value).toBe('https://notify.example.com')
    expect(s.returnBaseUrl.value).toBe('https://return.example.com')
    expect(s.easyPayCustomMethods).toEqual([{ type: 'ldc', upstreamType: 'epay', displayName: 'LDC' }])
    expect(s.limitsExpanded.value).toBe(true)

    await act(async () => {
      ref.current!.loadProvider(providerFactory({
        provider_key: 'easypay', payment_mode: 'bogus', supported_types: undefined as never,
        config: { customMethods: '{bad json', pid: 'pid' }, limits: '{bad json',
      }))
      await Promise.resolve()
    })
    expect(s.form.payment_mode).toBe('qrcode')
    expect(s.form.supported_types).toEqual([])
    expect(s.easyPayCustomMethods).toEqual([])
    expect(s.limitsExpanded.value).toBe(false)

    await act(async () => {
      ref.current!.loadProvider(providerFactory({ provider_key: 'alipay', payment_mode: 'redirect', config: {} }))
      await Promise.resolve()
    })
    expect(s.form.payment_mode).toBe('redirect')
    await act(async () => {
      ref.current!.loadProvider(providerFactory({ provider_key: 'alipay', payment_mode: 'popup', config: {} }))
      await Promise.resolve()
    })
    expect(s.form.payment_mode).toBe('')
    await act(async () => {
      ref.current!.loadProvider(providerFactory({ provider_key: 'airwallex', payment_mode: 'invalid', config: {} }))
      await Promise.resolve()
    })
    expect(s.form.payment_mode).toBe('')
    expect(s.resolvedFields.value.map((field: { key: string }) => field.key)).toContain('currency')
  })
})
