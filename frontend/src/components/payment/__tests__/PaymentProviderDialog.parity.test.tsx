import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentProviderDialog from '../PaymentProviderDialog'
import { STRIPE_SDK_API_VERSION } from '../providerConfig'
import type { ProviderInstance } from '@/types/payment'

const { messages, translate, notices } = vi.hoisted(() => {
  const messages: Record<string, string> = {
    'admin.settings.payment.providerConfig': 'Credentials',
    'admin.settings.payment.easypayCustomMethods': 'Custom EasyPay methods',
    'admin.settings.payment.easypayCustomMethodsHint': 'Add provider-specific EasyPay type values.',
    'admin.settings.payment.addCustomMethod': 'Add method',
    'admin.settings.payment.customMethodType': 'Payment type',
    'admin.settings.payment.customMethodUpstreamType': 'Upstream type',
    'admin.settings.payment.customMethodDisplayName': 'Display name',
    'admin.settings.payment.customMethodDisplayNamePlaceholder': '信用卡',
    'admin.settings.payment.paymentGuideTrigger': 'View payment guide',
    'admin.settings.payment.alipayGuideSummary': 'Desktop prefers QR precreate and falls back to cashier; mobile prefers WAP checkout.',
    'admin.settings.payment.wxpayGuideSummary': 'Desktop prefers Native QR; mobile routes to JSAPI or H5 based on browser context.',
    'admin.settings.payment.airwallexGuideSummary': 'Use Payment Acceptance read/write only.',
    'admin.settings.payment.stripeWebhookHint': 'Configure Stripe webhook.',
    'admin.settings.payment.stripeWebhookApiVersionHint': 'Use Stripe API version {version}.',
    'admin.settings.payment.airwallexWebhookHint': 'Select payment_intent.succeeded and use the latest stable API version.',
  }
  const translate = (key: string, params?: Record<string, string>) => {
    const message = messages[key] ?? key
    if (!params) return message
    return Object.entries(params).reduce((value, [name, replacement]) => value.replaceAll(`{${name}}`, replacement), message)
  }
  return { messages, translate, notices: { showError: vi.fn() } }
})
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('i18next', () => ({
  default: {
    t: (key: string, params?: Record<string, string>) => translate(key, params),
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) }))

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

async function mountDialog(editing: ProviderInstance | null = null) {
  const ref = createRef<DialogHandle>()
  const save = vi.fn()
  render(<PaymentProviderDialog ref={ref} {...baseProps} editing={editing} onSave={save} onClose={vi.fn()} />)
  await screen.findByRole('dialog')
  return { ref, save }
}

function providerForm() {
  return document.getElementById('provider-form') as HTMLFormElement
}

beforeEach(() => { vi.clearAllMocks() })

describe('PaymentProviderDialog EasyPay refund protocol', () => {
  it.each([undefined, '1', '0'])('loads and saves the refund success code %s', async storedCode => {
    const provider = providerFactory({
      provider_key: 'easypay', name: 'EasyPay', supported_types: ['alipay'],
      config: { pid: 'pid-1', apiBase: 'https://pay.example.com', ...(storedCode === undefined ? {} : { refundSuccessCode: storedCode }) },
    })
    const { ref, save } = await mountDialog(provider)
    await act(async () => { ref.current!.loadProvider(provider) })
    const hint = screen.getByText('admin.settings.payment.field_refundSuccessCodeHint').parentElement!
    const combobox = hint.querySelector('[role="combobox"]')!
    expect(combobox.querySelector('.select-value')!.textContent?.trim()).toBe(storedCode ?? '1')
    const selectedCode = storedCode === '0' ? '1' : '0'
    fireEvent.click(combobox)
    fireEvent.click(await screen.findByRole('option', { name: selectedCode }))
    await act(async () => { fireEvent.submit(providerForm()) })
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(save.mock.calls[0]![0].config.refundSuccessCode).toBe(selectedCode)
  })
})

describe('PaymentProviderDialog payment guide', () => {
  it('shows no payment guide for providers without a flow guide', async () => {
    await mountDialog()
    expect(document.body.textContent).not.toContain(messages['admin.settings.payment.alipayGuideSummary'])
    expect(document.body.textContent).not.toContain(messages['admin.settings.payment.wxpayGuideSummary'])
    expect(document.querySelector('button[aria-label="View payment guide"]')).toBeNull()
  })

  it.each([
    ['alipay', 'admin.settings.payment.alipayGuideSummary'],
    ['wxpay', 'admin.settings.payment.wxpayGuideSummary'],
    ['airwallex', 'admin.settings.payment.airwallexGuideSummary'],
  ])('shows the payment guide summary for %s', async (providerKey, summaryKey) => {
    const { ref } = await mountDialog()
    await act(async () => { ref.current!.reset(providerKey) })
    expect(document.body.textContent).toContain(messages[summaryKey])
    const trigger = document.querySelector('button[aria-label="View payment guide"]')
    expect(trigger).not.toBeNull()
    expect(trigger).not.toHaveAttribute('title')
  })

  it('shows Airwallex webhook event and API version guidance with the webhook URL', async () => {
    const { ref } = await mountDialog()
    await act(async () => { ref.current!.reset('airwallex') })
    expect(document.body.textContent).toContain(messages['admin.settings.payment.airwallexWebhookHint'])
    expect(document.body.textContent).toContain('/api/v1/payment/webhook/airwallex')
  })

  it('shows Stripe webhook API version guidance with the integrated SDK version', async () => {
    const { ref } = await mountDialog()
    await act(async () => { ref.current!.reset('stripe') })
    expect(document.body.textContent).toContain(messages['admin.settings.payment.stripeWebhookHint'])
    expect(document.body.textContent).toContain(`Use Stripe API version ${STRIPE_SDK_API_VERSION}.`)
    expect(document.body.textContent).toContain('/api/v1/payment/webhook/stripe')
  })

  it('emits an empty Airwallex accountId when the admin clears it', async () => {
    const provider = providerFactory({
      config: {
        clientId: 'cid_123', apiBase: 'https://api.airwallex.com/api/v1', countryCode: 'CN',
        currency: 'CNY', accountId: 'acct_123',
      },
    })
    const { ref, save } = await mountDialog(provider)
    await act(async () => { ref.current!.loadProvider(provider) })
    const accountIdInput = screen.getByDisplayValue('acct_123')
    fireEvent.change(accountIdInput, { target: { value: '' } })
    await act(async () => { fireEvent.submit(providerForm()) })
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(save.mock.calls[0]![0].config.accountId).toBe('')
  })

  it('rejects invalid EasyPay mapping usdt.trc20 to usdt.trc20', async () => {
    const provider = providerFactory({
      provider_key: 'easypay', name: 'EasyPay',
      config: {
        pid: 'pid-1', apiBase: 'https://pay.example.com',
        notifyUrl: 'https://example.com/api/v1/payment/webhook/easypay',
        returnUrl: 'https://example.com/payment/result',
      },
      supported_types: ['alipay', 'wxpay'], payment_mode: 'qrcode',
    })
    const { ref, save } = await mountDialog(provider)
    await act(async () => { ref.current!.loadProvider(provider) })
    fireEvent.click(screen.getByRole('button', { name: 'Add method' }))
    await screen.findAllByPlaceholderText('credit_card')
    fireEvent.change(screen.getAllByPlaceholderText('credit_card')[0]!, { target: { value: 'usdt.trc20' } })
    fireEvent.change(screen.getAllByPlaceholderText('credit_card')[1]!, { target: { value: 'usdt.trc20' } })
    fireEvent.change(screen.getByPlaceholderText('信用卡'), { target: { value: 'Custom payment' } })
    fireEvent.submit(providerForm())
    await waitFor(() => expect(notices.showError).toHaveBeenCalled())
    expect(save).not.toHaveBeenCalled()
  })
})
