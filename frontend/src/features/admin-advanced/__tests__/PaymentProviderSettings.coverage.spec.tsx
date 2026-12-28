import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentProviderSettings from '../settings/PaymentProviderSettings'
import { QueryClientProvider } from '@tanstack/react-query'
import { renderWithQuery } from '../testUtils'
import { deferred } from '@/features/user/__tests__/helpers'

const api = vi.hoisted(() => ({ request: vi.fn(), get: vi.fn(), toast: vi.fn() }))
vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  apiClient: { request: api.request, get: api.get },
}))
vi.mock('@/stores/app', () => {
  const useAppStore = Object.assign((selector: (state: { showToast: typeof api.toast }) => unknown) => selector({ showToast: api.toast }), {
    getState: () => ({ showToast: api.toast }),
  })
  return { useAppStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const baseProvider = {
  id: 1, provider_key: 'alipay', name: 'Official', config: { appId: 'app', privateKey: 'secret' }, supported_types: ['alipay'],
  enabled: true, payment_mode: '', refund_enabled: true, allow_user_refund: false, limits: '', sort_order: 0,
}
const easypayProvider = {
  id: 5, provider_key: 'easypay', name: 'Easy Pay', config: {
    pid: 'pid', pkey: 'pkey', apiBase: 'https://api.example', notifyUrl: 'https://callback.example/custom',
    easypayCustomMethods: JSON.stringify([{ type: ' custom ', upstreamType: ' UP ', displayName: ' Display ' }, { type: '', upstreamType: '', displayName: 'ignored' }]),
  }, supported_types: ['alipay'], enabled: true, payment_mode: 'qrcode', refund_enabled: true, allow_user_refund: true,
  limits: JSON.stringify({ alipay: { singleMin: 5, singleMax: 0 } }), sort_order: 0,
}

const click = (element: Element) => fireEvent.click(element)
const change = (element: Element, value: string) => fireEvent.change(element, { target: { value } })
const choose = async (label: string, option: string) => {
  click(screen.getByRole('combobox', { name: label }))
  click(await screen.findByRole('option', { name: option }))
}

beforeEach(() => {
  vi.resetAllMocks()
  api.get.mockResolvedValue({ data: [baseProvider] })
  api.request.mockImplementation(async () => ({ data: baseProvider }))
})

describe('payment provider create and edit boundaries', () => {
  it('creates a provider with normalized callbacks, custom methods, toggled options and filtered limits', async () => {
    api.get.mockResolvedValue({ data: [] })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['easypay', 'alipay', 'wxpay', 'stripe', 'airwallex']} />)
    click(await screen.findByText('admin.settings.payment.createProvider'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled()

    change(screen.getByLabelText('admin.settings.payment.providerName'), 'Easy Pay')
    expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled()

    // Custom methods are trimmed, lowercased and blank entries are dropped on save.
    click(screen.getByText('admin.settings.payment.addCustomMethod'))
    change(screen.getByLabelText('type'), 'card')
    change(screen.getByLabelText('upstreamType'), ' UP_Type ')
    change(screen.getByLabelText('displayName'), ' Credit Card ')
    click(screen.getByText('admin.settings.payment.addCustomMethod'))
    change(screen.getAllByLabelText('displayName')[1]!, 'ignored')

    const cardType = await screen.findByRole('checkbox', { name: 'payment.methods.card' })
    expect(cardType).not.toBeChecked()
    click(cardType)
    expect(cardType).toBeChecked()
    const wxpayType = screen.getByRole('checkbox', { name: 'payment.methods.wxpay' })
    click(wxpayType)
    expect(wxpayType).not.toBeChecked()

    const enabled = screen.getByRole('checkbox', { name: 'common.enabled' })
    click(enabled)
    expect(enabled).not.toBeChecked()
    click(enabled)
    expect(enabled).toBeChecked()

    const refund = screen.getByRole('checkbox', { name: 'admin.settings.payment.refundEnabled' })
    click(refund)
    const allowUserRefund = screen.getByRole('checkbox', { name: 'admin.settings.payment.allowUserRefund' })
    click(allowUserRefund)
    expect(allowUserRefund).toBeChecked()
    click(refund)
    expect(screen.queryByRole('checkbox', { name: 'admin.settings.payment.allowUserRefund' })).not.toBeInTheDocument()
    click(refund)
    click(screen.getByRole('checkbox', { name: 'admin.settings.payment.allowUserRefund' }))

    await choose('admin.settings.payment.paymentMode', 'admin.settings.payment.modePopup')
    change(screen.getByLabelText('PID'), 'new-pid')
    change(screen.getByLabelText('admin.settings.payment.field_pkey'), 'new-pkey')
    change(screen.getByLabelText('admin.settings.payment.field_apiBase'), 'https://api.new')
    await choose('admin.settings.payment.field_refundSuccessCode', '0')
    change(screen.getByLabelText('admin.settings.payment.field_cidAlipay (common.optional)'), 'alipay-channel')
    change(screen.getByLabelText('admin.settings.payment.field_cidWxpay (common.optional)'), 'wxpay-channel')
    change(screen.getByLabelText('admin.settings.payment.field_notifyUrl'), 'https://pay.example/custom')
    change(screen.getByLabelText('admin.settings.payment.field_returnUrl'), 'https://pay.example/payment/result')

    change(screen.getByLabelText('alipay singleMin'), '10')
    change(screen.getByLabelText('alipay singleMax'), '0')
    change(screen.getByLabelText('alipay dailyLimit'), '500')
    change(screen.getByLabelText('card singleMin'), '3')

    click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1))
    const call = api.request.mock.calls[0]![0]
    expect(call.url).toBe('/admin/payment/providers')
    expect(call.method).toBe('post')
    expect(call.data).toMatchObject({
      provider_key: 'easypay',
      name: 'Easy Pay',
      enabled: true,
      payment_mode: 'popup',
      refund_enabled: true,
      allow_user_refund: true,
      supported_types: ['alipay', 'card'],
      config: {
        pid: 'new-pid', pkey: 'new-pkey', apiBase: 'https://api.new', refundSuccessCode: '0',
        cidAlipay: 'alipay-channel', cidWxpay: 'wxpay-channel',
        notifyUrl: 'https://pay.example/custom/api/v1/payment/webhook/easypay',
        returnUrl: 'https://pay.example/payment/result',
        easypayCustomMethods: JSON.stringify([{ type: 'card', upstreamType: 'up_type', displayName: 'Credit Card' }]),
      },
    })
    expect(JSON.parse(call.data.limits)).toEqual({ alipay: { singleMin: 10, dailyLimit: 500 }, card: { singleMin: 3 } })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    expect(api.toast).not.toHaveBeenCalled()
  })

  it('edits an existing easypay provider, keeps callback paths and reports save failures', async () => {
    api.get.mockResolvedValue({ data: [easypayProvider] })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['easypay']} />)
    click(await screen.findByText('common.edit'))
    expect(screen.getByRole('combobox', { name: 'admin.settings.payment.providerKey' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByLabelText('type')[0]).toHaveValue(' custom ')
    expect(screen.getAllByLabelText('upstreamType')[0]).toHaveValue(' UP ')
    expect(screen.getByLabelText('alipay singleMin')).toHaveValue(5)
    expect(screen.getByLabelText('alipay singleMax')).toHaveValue(0)
    expect(screen.getByLabelText('admin.settings.payment.field_notifyUrl')).toHaveValue('https://callback.example/custom')
    expect(screen.getByLabelText('admin.settings.payment.field_returnUrl')).toHaveValue('')

    api.request.mockRejectedValueOnce(new Error('provider save failed'))
    click(screen.getByRole('button', { name: 'common.save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('provider save failed')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledTimes(1)

    api.request.mockRejectedValueOnce({})
    click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('admin.settings.payment.saveFailed'))

    api.request.mockResolvedValueOnce({ data: easypayProvider })
    click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.request).toHaveBeenCalledTimes(3))
    const call = api.request.mock.calls[2]![0]
    expect(call.url).toBe('/admin/payment/providers/5')
    expect(call.method).toBe('put')
    expect(call.data.config.notifyUrl).toBe('https://callback.example/custom/api/v1/payment/webhook/easypay')
    expect(call.data.config.easypayCustomMethods).toBe(JSON.stringify([{ type: 'custom', upstreamType: 'up', displayName: 'Display' }]))
    expect(JSON.parse(call.data.limits)).toEqual({ alipay: { singleMin: 5 } })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
  })

  it('handles unknown provider keys, cancels edits and falls back on malformed configuration', async () => {
    api.get.mockResolvedValueOnce({ data: [{ ...baseProvider, provider_key: 'custom', config: {}, limits: '{bad', supported_types: ['future'], name: 'Custom' }] })
    const view = renderWithQuery(<PaymentProviderSettings enabledTypes={['custom']} />)
    click(await screen.findByText('common.edit'))
    expect(screen.getByRole('combobox', { name: 'admin.settings.payment.providerKey' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByLabelText('admin.settings.payment.field_notifyUrl')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('admin.settings.payment.field_returnUrl')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'payment.methods.future' })).not.toBeInTheDocument()
    click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    view.unmount()

    api.get.mockResolvedValue({ data: [{ ...easypayProvider, config: { ...easypayProvider.config, easypayCustomMethods: '{bad' }, limits: JSON.stringify({ alipay: {} }) }] })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['easypay']} />)
    click(await screen.findByText('common.edit'))
    expect(screen.queryByLabelText('type')).not.toBeInTheDocument()
    expect(screen.getByLabelText('alipay singleMin')).toHaveValue(null)
    api.request.mockRejectedValueOnce(undefined)
    click(screen.getByRole('button', { name: 'common.save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('admin.settings.payment.saveFailed')
  })
})

describe('payment provider type switching', () => {
  it('switches provider keys, defaults payment modes, renders schemas and webhook hints', async () => {
    api.get.mockResolvedValue({ data: [] })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['easypay', 'alipay', 'wxpay', 'stripe', 'airwallex']} />)
    click(await screen.findByText('admin.settings.payment.createProvider'))
    const keySelect = () => screen.getByRole('combobox', { name: 'admin.settings.payment.providerKey' })
    const chooseKey = async (key: string) => {
      click(keySelect())
      click(await screen.findByRole('option', { name: key }))
    }

    await chooseKey('alipay')
    expect(screen.getByRole('combobox', { name: 'admin.settings.payment.paymentMode' })).toBeInTheDocument()
    expect(screen.getByLabelText('App ID')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_privateKey')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_publicKey')).toBeInTheDocument()
    expect(screen.queryByLabelText('admin.settings.payment.field_mpAppId')).not.toBeInTheDocument()
    await choose('admin.settings.payment.paymentMode', 'admin.settings.payment.modeRedirect')
    change(screen.getByLabelText('admin.settings.payment.field_notifyUrl'), 'https://notify.example')
    change(screen.getByLabelText('admin.settings.payment.field_returnUrl'), 'https://return.example/base')

    await chooseKey('stripe')
    expect(screen.queryByRole('combobox', { name: 'admin.settings.payment.paymentMode' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_secretKey')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_publishableKey')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_webhookSecret')).toBeInTheDocument()
    expect(screen.getByText('admin.settings.payment.stripeWebhookHint')).toBeInTheDocument()
    expect(screen.getByText(`${window.location.origin}/api/v1/payment/webhook/stripe`)).toBeInTheDocument()
    await choose('admin.settings.payment.field_currency', 'USD')

    await chooseKey('airwallex')
    expect(screen.getByLabelText('admin.settings.payment.field_clientId')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_apiKey')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_apiBase')).toHaveValue('https://api.airwallex.com/api/v1')
    expect(screen.getByLabelText('admin.settings.payment.field_countryCode')).toHaveValue('CN')
    expect(screen.getByLabelText('admin.settings.payment.field_accountId (common.optional)')).toBeInTheDocument()
    expect(screen.getByText('admin.settings.payment.airwallexWebhookHint')).toBeInTheDocument()
    await choose('admin.settings.payment.field_currency', 'HKD')

    await chooseKey('wxpay')
    expect(screen.getByLabelText('admin.settings.payment.field_mchId')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_apiV3Key')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_certSerial')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_publicKeyId')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_notifyUrl')).toBeInTheDocument()
    expect(screen.queryByLabelText('admin.settings.payment.field_returnUrl')).not.toBeInTheDocument()

    await chooseKey('easypay')
    expect(screen.getByLabelText('PID')).toBeInTheDocument()
    expect(screen.getByLabelText('admin.settings.payment.field_refundSuccessCode')).toHaveTextContent('1')
    expect(screen.getByRole('combobox', { name: 'admin.settings.payment.paymentMode' })).toHaveTextContent('admin.settings.payment.modeQRCode')

    change(screen.getByLabelText('admin.settings.payment.providerName'), 'Switched')
    click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const data = api.request.mock.calls[0]![0].data
    expect(data).toMatchObject({ provider_key: 'easypay', payment_mode: 'qrcode', supported_types: ['alipay', 'wxpay'] })
    expect(data.config).toEqual({ refundSuccessCode: '1', easypayCustomMethods: '[]' })
  })

  it('blocks closing while saving, ignores duplicate saves, and allows closing after a cancelled edit', async () => {
    const pending = deferred<{ data: typeof baseProvider }>()
    api.get.mockResolvedValueOnce({ data: [] }).mockResolvedValue({ data: [baseProvider] })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['alipay']} />)
    click(await screen.findByText('admin.settings.payment.createProvider'))
    change(screen.getByLabelText('admin.settings.payment.providerName'), 'Pending')
    api.request.mockReturnValueOnce(pending.promise)
    click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1))
    click(screen.getByRole('button', { name: 'common.save' }))
    expect(api.request).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeDisabled()
    click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    pending.resolve({ data: baseProvider })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))

    click(await screen.findByText('common.edit'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(3))
  })
})

describe('payment provider list operations', () => {
  const providers = [
    { ...baseProvider, id: 2, name: 'Second', sort_order: 2, provider_key: 'wxpay', enabled: true, refund_enabled: false },
    { ...baseProvider, id: 1, name: 'First', sort_order: 0, provider_key: 'alipay', enabled: true, refund_enabled: true, allow_user_refund: true },
    { ...baseProvider, id: 3, name: 'Third', sort_order: 1, provider_key: 'stripe', enabled: false, refund_enabled: false },
  ]

  it('renders query errors/empty states, sorted providers, disabled create and loading refreshes', async () => {
    api.get.mockResolvedValue({ data: [] })
    const view = renderWithQuery(<PaymentProviderSettings />)
    expect(await screen.findByText('admin.settings.payment.enableTypesFirst')).toBeInTheDocument()
    expect(screen.getByText('admin.settings.payment.createProvider').closest('button')).toBeDisabled()
    view.rerender(<QueryClientProvider client={view.client}><PaymentProviderSettings enabledTypes={['alipay']} /></QueryClientProvider>)
    expect(await screen.findByText('admin.settings.payment.noProviders')).toBeInTheDocument()
    expect(screen.getByText('admin.settings.payment.createProvider').closest('button')).toBeEnabled()

    api.get.mockRejectedValueOnce(new Error('list offline'))
    click(screen.getByRole('button', { name: 'common.refresh' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('list offline')
    api.get.mockRejectedValueOnce({})
    click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('errors.networkError'))

    const loading = deferred<{ data: typeof providers }>()
    api.get.mockReturnValueOnce(loading.promise)
    click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /common.refresh/ })).toHaveAttribute('aria-busy', 'true'))
    loading.resolve({ data: providers })
    await waitFor(() => expect(screen.getByText('First')).toBeInTheDocument())
    const order = screen.getAllByRole('heading', { level: 3 }).map(node => node.textContent)
    expect(order).toEqual(['First alipay', 'Third stripe', 'Second wxpay'])
  })

  it('toggles enabled/refund/user-refund fields with dependent payloads and reports failures', async () => {
    api.get.mockResolvedValue({ data: providers })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['alipay', 'stripe']} />)
    const firstCard = await screen.findByTestId('payment-provider-1')
    const firstEnabled = firstCard.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(firstEnabled.checked).toBe(true)
    click(firstEnabled)
    await waitFor(() => expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/1', method: 'put', data: { enabled: false } })))
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))

    const second = screen.getByTestId('payment-provider-2')
    const checkboxes = second.querySelectorAll('input[type="checkbox"]')
    expect(checkboxes[0]!.checked).toBe(false)
    click(checkboxes[0]!)
    await waitFor(() => expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/2', method: 'put', data: { enabled: false } })))

    const firstRefund = firstCard.querySelectorAll('input[type="checkbox"]')[1]!
    click(firstRefund)
    await waitFor(() => expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/1', method: 'put', data: { refund_enabled: false, allow_user_refund: false } })))

    const secondRefund = second.querySelectorAll('input[type="checkbox"]')[1]!
    click(secondRefund)
    await waitFor(() => expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/2', method: 'put', data: { refund_enabled: true } })))

    const firstAllow = firstCard.querySelectorAll('input[type="checkbox"]')[2]!
    click(firstAllow)
    await waitFor(() => expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/1', method: 'put', data: { allow_user_refund: false } })))

    api.request.mockRejectedValueOnce(new Error('toggle failed'))
    click(firstEnabled)
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'toggle failed'))
    api.request.mockRejectedValueOnce({})
    click(firstEnabled)
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'errors.networkError'))
  })

  it('reorders providers with disabled boundaries and rollback-free failure reporting', async () => {
    api.get.mockResolvedValue({ data: providers })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['alipay']} />)
    await screen.findByText('First')
    expect(screen.getByRole('button', { name: 'First up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Second down' })).toBeDisabled()

    click(screen.getByRole('button', { name: 'Third up' }))
    await waitFor(() => expect(api.request).toHaveBeenCalledTimes(3))
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/1', method: 'put', data: { sort_order: 1 } }))
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/3', method: 'put', data: { sort_order: 0 } }))
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/2', method: 'put', data: { sort_order: 2 } }))
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))

    api.request.mockClear()
    click(screen.getByRole('button', { name: 'Third down' }))
    await waitFor(() => expect(api.request).toHaveBeenCalledTimes(3))
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/3', method: 'put', data: { sort_order: 2 } }))
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/2', method: 'put', data: { sort_order: 1 } }))
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/1', method: 'put', data: { sort_order: 0 } }))

    api.request.mockRejectedValueOnce(new Error('order failed'))
    click(screen.getByRole('button', { name: 'Third up' }))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'order failed'))
    api.request.mockRejectedValue({})
    click(screen.getByRole('button', { name: 'Third up' }))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'errors.networkError'))
  })

  it('disables reorder controls while a save is pending', async () => {
    api.get.mockResolvedValue({ data: providers })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['alipay']} />)
    await screen.findByText('First')
    const pending = deferred<{ data: typeof baseProvider }>()
    api.request.mockReturnValue(pending.promise)
    click(screen.getByRole('button', { name: 'Third up' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Third up' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Third down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'First down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Second up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Third up' })).toBeDisabled()
    pending.resolve({ data: baseProvider })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Third up' })).toBeEnabled())
  })

  it('deletes only after confirmation, prevents duplicate confirm, and reports failures', async () => {
    api.get.mockResolvedValue({ data: [baseProvider] })
    renderWithQuery(<PaymentProviderSettings enabledTypes={['alipay']} />)
    const deletion = await screen.findByText('common.delete')
    click(deletion)
    expect(screen.getByText('admin.settings.payment.deleteProvider')).toBeInTheDocument()
    click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.request).not.toHaveBeenCalled()

    click(screen.getByText('common.delete'))
    const pending = deferred<{ data: typeof baseProvider }>()
    api.request.mockReturnValueOnce(pending.promise)
    click(screen.getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1))
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/1', method: 'delete' }))
    click(screen.getByRole('button', { name: 'common.confirm' }))
    expect(api.request).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'common.confirm' })).toBeDisabled()
    pending.resolve({ data: baseProvider })
    await waitFor(() => expect(screen.queryByText('admin.settings.payment.deleteProvider')).not.toBeInTheDocument())
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))

    api.request.mockRejectedValueOnce(new Error('delete failed'))
    click(screen.getByText('common.delete'))
    click(screen.getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'delete failed'))
    expect(screen.getByText('admin.settings.payment.deleteProvider')).toBeInTheDocument()
    api.request.mockRejectedValueOnce({})
    click(screen.getByRole('button', { name: 'common.cancel' }))
    click(screen.getByText('common.delete'))
    click(screen.getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'errors.networkError'))
  })
})
