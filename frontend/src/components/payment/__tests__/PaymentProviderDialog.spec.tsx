import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentProviderDialog from '../PaymentProviderDialog'
import type { ProviderInstance } from '@/types/payment'

// Requirement: provider writes require complete configuration, preserve stored secrets when
// fields are untouched, serialize only positive limits, and cannot enable user refunds alone.
const notices = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

type DialogHandle = { reset: (key: string) => void; loadProvider: (provider: ProviderInstance) => void }
const types = [{ value: 'alipay', label: 'Alipay' }, { value: 'wxpay', label: 'WeChat' }]
const baseProps = { show: true, saving: false, editing: null, allKeyOptions: types, enabledKeyOptions: types, allPaymentTypes: types, redirectLabel: 'Redirect' }
const easyPayProvider = { id: 4, name: 'EasyPay', provider_key: 'easypay', supported_types: ['alipay', 'wxpay'], enabled: true, payment_mode: 'qrcode', refund_enabled: false, allow_user_refund: false, config: { pid: 'merchant-1', pkey: 'stored-key', apiBase: 'https://gateway.example' }, limits: '' } as unknown as ProviderInstance

beforeEach(() => { vi.clearAllMocks() })

async function mount(extra: Record<string, unknown> = {}) {
  const ref = createRef<DialogHandle>()
  const save = vi.fn(); const close = vi.fn()
  render(<PaymentProviderDialog ref={ref} {...baseProps} {...extra} onSave={save} onClose={close} />)
  await screen.findByRole('dialog')
  return { ref, save, close }
}

function providerForm() {
  return document.getElementById('provider-form') as HTMLFormElement
}

describe('PaymentProviderDialog validation and payloads', () => {
  it('requires a name and required provider configuration before emitting a save', async () => {
    const { ref, save } = await mount()
    await act(async () => { ref.current!.reset('easypay') })
    fireEvent.submit(providerForm())
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.settings.payment.validationNameRequired'))
    expect(save).not.toHaveBeenCalled()
    fireEvent.change(providerForm().querySelectorAll<HTMLInputElement>('input:not([type="hidden"])')[0]!, { target: { value: 'EasyPay' } })
    await act(async () => { await Promise.resolve() })
    await waitFor(() => expect(providerForm().querySelector<HTMLInputElement>('input[type="text"]')).toHaveValue('EasyPay'))
    fireEvent.submit(providerForm())
    await waitFor(() => expect(notices.showError).toHaveBeenCalledTimes(2))
    expect(save).not.toHaveBeenCalled()
  })

  it('emits normalized callbacks, selected methods and positive limits without unsupported payment mode fields', async () => {
    const { ref, save } = await mount({ editing: easyPayProvider })
    await act(async () => { ref.current!.loadProvider(easyPayProvider) })
    fireEvent.change(screen.getByText('/api/v1/payment/webhook/easypay').parentElement!.querySelector('input')!, { target: { value: ' https://notify.example/// ' } })
    fireEvent.change(screen.getByText('/payment/result').parentElement!.querySelector('input')!, { target: { value: ' https://return.example/ ' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.settings.payment.limitsTitle' }))
    await screen.findAllByRole('spinbutton')
    fireEvent.input(document.querySelectorAll<HTMLInputElement>('input[type="number"]')[0]!, { target: { value: '5.5' } })
    fireEvent.input(document.querySelectorAll<HTMLInputElement>('input[type="number"]')[1]!, { target: { value: '-1' } })
    await act(async () => { fireEvent.submit(providerForm()) })
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      provider_key: 'easypay', name: 'EasyPay', payment_mode: 'qrcode', supported_types: ['alipay', 'wxpay'],
      config: expect.objectContaining({ pid: 'merchant-1', pkey: 'stored-key', notifyUrl: 'https://notify.example/api/v1/payment/webhook/easypay', returnUrl: 'https://return.example/payment/result' }),
      limits: JSON.stringify({ alipay: { singleMin: 5.5 } }),
    }))
    expect(save.mock.calls[0]![0].config.apiBase).toBe('https://gateway.example')
  })

  it('preserves stored secrets by omitting untouched sensitive fields in edit mode', async () => {
    const provider = { id: 4, name: 'Stored Stripe', provider_key: 'stripe', supported_types: ['card'], enabled: true, payment_mode: 'popup', refund_enabled: true, allow_user_refund: true, config: { publishableKey: 'pk_live', currency: 'USD' }, limits: '' } as unknown as ProviderInstance
    const { ref, save } = await mount({ editing: provider })
    await act(async () => { ref.current!.loadProvider(provider) })
    expect(screen.getByDisplayValue('pk_live')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'admin.settings.payment.modePopup' })).not.toBeInTheDocument()
    fireEvent.submit(providerForm())
    expect(save.mock.calls[0]![0]).toMatchObject({ payment_mode: '', allow_user_refund: true, config: { publishableKey: 'pk_live', currency: 'USD' } })
    expect(save.mock.calls[0]![0].config).not.toHaveProperty('secretKey')
    expect(save.mock.calls[0]![0].config).not.toHaveProperty('webhookSecret')
  })

  it('forces allow_user_refund off when refunds are disabled', async () => {
    const provider = { id: 4, name: 'Stripe', provider_key: 'stripe', supported_types: ['card'], enabled: true, payment_mode: '', refund_enabled: false, allow_user_refund: true, config: { publishableKey: 'pk', currency: 'USD' }, limits: '' } as unknown as ProviderInstance
    const { ref, save } = await mount({ editing: provider })
    await act(async () => { ref.current!.loadProvider(provider) })
    await waitFor(() => expect(providerForm().querySelector<HTMLInputElement>('input[type="text"]')).toHaveValue('Stripe'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('switch', { name: 'admin.settings.payment.allowUserRefund' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(notices.showError).not.toHaveBeenCalled()
    expect(save.mock.calls[0]![0]).toMatchObject({ refund_enabled: false, allow_user_refund: false })
  })

  it('serializes only complete custom EasyPay methods and adds their normalized type to supported methods', async () => {
    const { ref, save } = await mount({ editing: easyPayProvider })
    await act(async () => { ref.current!.loadProvider(easyPayProvider) })
    fireEvent.click(screen.getByRole('button', { name: 'admin.settings.payment.addCustomMethod' }))
    await screen.findAllByPlaceholderText('credit_card')
    fireEvent.change(screen.getAllByPlaceholderText('credit_card')[0]!, { target: { value: ' Corporate_Card ' } })
    fireEvent.change(screen.getAllByPlaceholderText('credit_card')[1]!, { target: { value: ' CCPAY ' } })
    await act(async () => { fireEvent.submit(providerForm()) })
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const payload = save.mock.calls[0]![0]
    expect(payload.supported_types).toEqual(['alipay', 'wxpay', 'corporate_card'])
    expect(JSON.parse(payload.config.customMethods)).toEqual([{ type: 'corporate_card', upstreamType: 'ccpay', displayName: '' }])
  })

  it.each([
    ['missing upstream', 'card', '', 'admin.settings.payment.validationEasyPayCustomMethodRequired'],
    ['reserved type', 'alipay', 'other', 'admin.settings.payment.validationEasyPayCustomMethodReserved'],
    ['reserved prefix', 'alipay_custom', 'other', 'admin.settings.payment.validationEasyPayCustomMethodPrefixReserved'],
    ['invalid upstream', 'card', 'bad type', 'admin.settings.payment.validationEasyPayCustomMethodUpstreamTypeInvalid'],
  ])('rejects %s custom methods without saving', async (_label, type, upstream, message) => {
    const { ref, save } = await mount({ editing: easyPayProvider })
    await act(async () => { ref.current!.loadProvider(easyPayProvider) })
    fireEvent.click(screen.getByRole('button', { name: 'admin.settings.payment.addCustomMethod' }))
    await screen.findAllByPlaceholderText('credit_card')
    fireEvent.change(screen.getAllByPlaceholderText('credit_card')[0]!, { target: { value: type } })
    fireEvent.change(screen.getAllByPlaceholderText('credit_card')[1]!, { target: { value: upstream } })
    fireEvent.submit(providerForm())
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith(message))
    expect(save).not.toHaveBeenCalled()
  })

  it('cancels without saving and disables save while the parent write is pending', async () => {
    const { ref, save, close } = await mount({ saving: true })
    await act(async () => { ref.current!.reset('easypay') })
    expect(screen.getByRole('button', { name: 'common.saving' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(close).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  })
})
