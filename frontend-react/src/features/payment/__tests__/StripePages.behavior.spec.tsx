import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StripePopupPage from '../StripePopupPage'
import StripePaymentPage from '../StripePaymentPage'

const hoisted = vi.hoisted(() => ({ loadStripe: vi.fn(), confirmPayment: vi.fn(), confirmAlipayPayment: vi.fn(), confirmWechatPayPayment: vi.fn(), mount: vi.fn(), destroy: vi.fn(), ready: vi.fn(), isMobile: vi.fn() }))
vi.mock('@stripe/stripe-js/pure', () => ({ loadStripe: hoisted.loadStripe }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), getConfig: vi.fn() } }))
vi.mock('@/utils/device', async importOriginal => ({ ...await importOriginal<typeof import('@/utils/device')>(), isMobileDevice: hoisted.isMobile }))
import { paymentAPI } from '@/api/payment'
import { usePaymentStore } from '@/stores/payment'

// Requirement: Stripe popup/page flows only trust opener messages from the same
// origin, confirm once per payment, show exact QR/success/error states, poll
// without overlapping, navigate/close once after 2 seconds, and clean up timers.
const snapshot = {
  orderId: 7, amount: 20, qrCode: '', expiresAt: '2099-01-01T00:00:00Z', paymentType: 'stripe', payUrl: '', outTradeNo: 'trade',
  clientSecret: 'secret', intentId: '', currency: 'HKD', countryCode: '', paymentEnv: '', payAmount: 20, orderType: 'balance',
  paymentMode: '', resumeToken: '', createdAt: 1,
}
function Location() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname + location.search}</output>
}
function send(source: unknown, data: unknown) {
  const event = new MessageEvent('message', { origin: window.location.origin, data })
  Object.defineProperty(event, 'source', { value: source })
  act(() => { window.dispatchEvent(event) })
}
function mountStripe(search = '/payment/stripe?order_id=7') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><StripePaymentPage /><Location /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  usePaymentStore.setState({ config: null, configLoading: false, configLoaded: false })
  Object.values(hoisted).forEach(mock => mock.mockReset())
  vi.mocked(paymentAPI.getOrder).mockReset()
  vi.mocked(paymentAPI.getConfig).mockReset()
  vi.useFakeTimers()
  localStorage.clear()
  hoisted.isMobile.mockReturnValue(false)
  Object.defineProperty(window, 'opener', { configurable: true, value: { postMessage: vi.fn() } })
  hoisted.loadStripe.mockResolvedValue({
    elements: vi.fn(() => ({ create: vi.fn(() => ({ mount: hoisted.mount, destroy: hoisted.destroy, on: vi.fn((event: string, callback: () => void) => { if (event === 'ready') hoisted.ready.mockImplementation(callback) }) })) })),
    confirmPayment: hoisted.confirmPayment, confirmAlipayPayment: hoisted.confirmAlipayPayment, confirmWechatPayPayment: hoisted.confirmWechatPayPayment,
  })
  hoisted.confirmPayment.mockResolvedValue({})
  hoisted.confirmAlipayPayment.mockResolvedValue({})
  hoisted.confirmWechatPayPayment.mockResolvedValue({ paymentIntent: { status: 'requires_payment_method' } })
  vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, pay_amount: 103, currency: 'HKD' } } as never)
  vi.mocked(paymentAPI.getConfig).mockResolvedValue({ data: { stripe_publishable_key: 'pk_test' } } as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'opener')
})

describe('StripePopupPage messages and polling behavior', () => {
  it('rejects malformed init payloads once and reports missing loadStripe or unknown methods', async () => {
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay&amount=12.30']}><StripePopupPage /></MemoryRouter>)
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 42, publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('payment.stripeMissingParams')
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(hoisted.loadStripe).not.toHaveBeenCalled()
  })

  it('handles empty credentials, loadStripe null and unknown methods', async () => {
    const empty = render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay']}><StripePopupPage /></MemoryRouter>)
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: '', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('payment.stripeMissingParams')
    empty.unmount()

    hoisted.loadStripe.mockResolvedValueOnce(null)
    const failed = render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay']}><StripePopupPage /></MemoryRouter>)
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('payment.stripeLoadFailed')
    failed.unmount()

    const unknown = render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=card&amount=12.30']}><StripePopupPage /></MemoryRouter>)
    expect(screen.getByText('¥12.30')).toBeInTheDocument()
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('payment.stripeMissingParams')
    unknown.unmount()
  })

  it('reports Alipay confirmation errors with fallback text and closes on the close button', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    hoisted.confirmAlipayPayment.mockResolvedValueOnce({ error: { message: '' } })
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay']}><StripePopupPage /></MemoryRouter>)
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('payment.result.failed')
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('renders WeChat QR, polls to success, ignores transient errors and closes after two seconds', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    hoisted.confirmWechatPayPayment.mockResolvedValueOnce({ paymentIntent: { status: 'requires_action' } })
    vi.mocked(paymentAPI.getOrder).mockRejectedValueOnce(new Error('transient')).mockResolvedValueOnce({ data: { status: 'PAID' } } as never)
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=wechat_pay&amount=5']}><StripePopupPage /></MemoryRouter>)
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(hoisted.confirmWechatPayPayment).toHaveBeenCalledWith('secret', { payment_method_options: { wechat_pay: { client: 'web' } } })
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByText('payment.result.success')).not.toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('reports WeChat errors and immediately succeeds when the intent already succeeded', async () => {
    const first = render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=wechat_pay']}><StripePopupPage /></MemoryRouter>)
    hoisted.confirmWechatPayPayment.mockResolvedValueOnce({ error: { message: 'wechat denied' } })
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('wechat denied')
    first.unmount()

    hoisted.confirmWechatPayPayment.mockResolvedValueOnce({ paymentIntent: { status: 'succeeded' } })
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=wechat_pay']}><StripePopupPage /></MemoryRouter>)
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
  })

  it('reports thrown Stripe initialization failures with the error message', async () => {
    hoisted.loadStripe.mockRejectedValueOnce(new Error('sdk offline'))
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay']}><StripePopupPage /></MemoryRouter>)
    send(window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('sdk offline')
  })
})

describe('StripePaymentPage confirmation behavior', () => {
  beforeEach(() => {
    vi.useRealTimers()
    localStorage.setItem('payment.recovery.current', JSON.stringify(snapshot))
  })

  it('reports order/config/init failures with their error message or fallback', async () => {
    vi.mocked(paymentAPI.getOrder).mockRejectedValueOnce(new Error('order offline'))
    const first = mountStripe()
    expect(await screen.findByRole('alert')).toHaveTextContent('order offline')
    expect(screen.getByRole('heading', { name: 'payment.stripeLoadFailed' })).toBeInTheDocument()
    first.unmount()

    hoisted.loadStripe.mockRejectedValueOnce(new Error('sdk failed'))
    const second = mountStripe()
    expect(await screen.findByRole('alert')).toHaveTextContent('sdk failed')
    second.unmount()

    hoisted.loadStripe.mockResolvedValueOnce(null)
    mountStripe()
    expect(await screen.findByRole('alert')).toHaveTextContent('payment.stripeLoadFailed')
  })

  it('reports Alipay confirmation failure fallback text', async () => {
    hoisted.confirmAlipayPayment.mockResolvedValueOnce({ error: { message: '' } })
    mountStripe('/payment/stripe?order_id=7&method=alipay')
    expect(await screen.findByRole('alert')).toHaveTextContent('payment.result.failed')
  })

  it('handles WeChat QR, polling, success and delayed navigation after two seconds', async () => {
    vi.useFakeTimers()
    Reflect.deleteProperty(window, 'opener')
    const qr = { paymentIntent: { status: 'requires_action', next_action: { wechat_pay_display_qr_code: { image_data_url: 'data:image/png;base64,AA==' } } } }
    hoisted.confirmWechatPayPayment.mockResolvedValueOnce(qr)
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 7, pay_amount: 103, currency: 'HKD' } } as never)
      .mockRejectedValueOnce(new Error('poll transient'))
      .mockResolvedValueOnce({ data: { id: 7, status: 'PAID' } } as never)
    mountStripe('/payment/stripe?order_id=7&method=wechat_pay')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByAltText('WeChat Pay QR')).toHaveAttribute('src', 'data:image/png;base64,AA==')
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.queryByText('payment.result.success')).not.toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?order_id=7&status=success')
  })

  it('falls back to navigating when the popup has no opener and reports WeChat/confirm errors', async () => {
    vi.useFakeTimers()
    Reflect.deleteProperty(window, 'opener')
    hoisted.confirmWechatPayPayment.mockResolvedValueOnce({ error: { message: 'wechat failed' } })
    const first = mountStripe('/payment/stripe?order_id=7&method=wechat_pay')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('wechat failed')
    first.unmount()

    hoisted.confirmWechatPayPayment.mockResolvedValueOnce({ paymentIntent: { status: 'requires_action' } })
    const second = mountStripe('/payment/stripe?order_id=7&method=wechat_pay')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('payment.result.failed')
    second.unmount()

    hoisted.confirmWechatPayPayment.mockResolvedValueOnce({ paymentIntent: { status: 'succeeded' } })
    const third = mountStripe('/payment/stripe?order_id=7&method=wechat_pay')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?order_id=7&status=success')
    third.unmount()
  })

  it('reports payment confirmation errors and thrown errors with fallback text', async () => {
    hoisted.confirmPayment.mockResolvedValueOnce({ error: { message: '' } })
    const first = mountStripe('/payment/stripe?order_id=7&method=card')
    await waitFor(() => expect(hoisted.mount).toHaveBeenCalled())
    act(() => hoisted.ready())
    fireEvent.click(screen.getByRole('button', { name: 'payment.stripePay' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('payment.result.failed')
    first.unmount()

    hoisted.confirmPayment.mockRejectedValueOnce(new Error('network down'))
    const second = mountStripe('/payment/stripe?order_id=7&method=card')
    await waitFor(() => expect(hoisted.mount).toHaveBeenCalledTimes(2))
    act(() => hoisted.ready())
    fireEvent.click(screen.getByRole('button', { name: 'payment.stripePay' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('network down')
    second.unmount()
  })
})
