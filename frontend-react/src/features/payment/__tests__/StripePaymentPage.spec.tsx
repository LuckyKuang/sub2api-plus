import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import StripePaymentPage from '../StripePaymentPage'

const { loadStripe, confirmPayment, mount, destroy, ready } = vi.hoisted(() => ({ loadStripe: vi.fn(), confirmPayment: vi.fn(), mount: vi.fn(), destroy: vi.fn(), ready: vi.fn() }))
vi.mock('@stripe/stripe-js/pure', () => ({ loadStripe }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), getConfig: vi.fn() } }))
import { paymentAPI } from '@/api/payment'
import { usePaymentStore } from '@/stores/payment'

// Success/failure/boundary/cancellation: client secrets come only from a matching
// recovery snapshot; confirmPayment runs once with if_required; late completion
// after unmount is forbidden and the Stripe element is destroyed.
const snapshot = { orderId: 7, amount: 20, qrCode: '', expiresAt: '2099-01-01T00:00:00Z', paymentType: 'stripe', payUrl: '', outTradeNo: 'trade', clientSecret: 'secret', intentId: '', currency: 'CNY', countryCode: '', paymentEnv: '', payAmount: 20, orderType: 'balance', paymentMode: '', resumeToken: '', createdAt: 1 }
function mountPage(search = '/payment/stripe?order_id=7') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><StripePaymentPage /></MemoryRouter></QueryClientProvider>)
}
describe('StripePaymentPage confirmation lifecycle', () => {
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks()
    usePaymentStore.setState({ config: null, configLoading: false, configLoaded: false })
    localStorage.setItem('payment.recovery.current', JSON.stringify(snapshot))
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, pay_amount: 20, currency: 'CNY' } } as never)
    vi.mocked(paymentAPI.getConfig).mockResolvedValue({ data: { stripe_publishable_key: 'pk_test' } } as never)
    const element = { mount, destroy, on: vi.fn((event: string, callback: () => void) => { if (event === 'ready') ready.mockImplementation(callback) }) }
    loadStripe.mockResolvedValue({ elements: vi.fn(() => ({ create: vi.fn(() => element) })), confirmPayment })
    confirmPayment.mockResolvedValue({})
  })

  it('does not trust URL secrets or a snapshot for a different order', async () => {
    mountPage('/payment/stripe?order_id=8&client_secret=evil')
    expect(await screen.findByText('payment.stripeMissingParams')).toBeInTheDocument()
    expect(loadStripe).not.toHaveBeenCalled()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.getConfig).not.toHaveBeenCalled()
  })

  // Missing configuration must end initialization before invoking the SDK.
  // Unrecognized payment methods keep the generic form without auto-confirm.
  it('renders one in-page error card and skips the SDK when the public key is missing', async () => {
    vi.mocked(paymentAPI.getConfig).mockResolvedValueOnce({ data: {} } as never)
    const view = mountPage()
    expect(await screen.findByText('payment.stripeNotConfigured')).toBeVisible()
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('payment.stripeLoadFailed')
    expect(view.container.querySelector('main')).toBeNull()
    expect(loadStripe).not.toHaveBeenCalled()
  })

  it('initializes the generic form for an unknown popup method without confirming', async () => {
    mountPage('/payment/stripe?order_id=7&method=unknown')
    await waitFor(() => expect(mount).toHaveBeenCalledExactlyOnceWith('#stripe-payment-element'))
    expect(confirmPayment).not.toHaveBeenCalled()
    expect(paymentAPI.getOrder).toHaveBeenCalledExactlyOnceWith(7)
  })

  it('mounts the element and confirms once with if_required', async () => {
    mountPage()
    await waitFor(() => expect(mount).toHaveBeenCalledWith('#stripe-payment-element'))
    act(() => ready())
    const button = screen.getByRole('button', { name: 'payment.stripePay' })
    fireEvent.click(button); fireEvent.click(button)
    await waitFor(() => expect(confirmPayment).toHaveBeenCalledTimes(1))
    expect(confirmPayment).toHaveBeenCalledWith(expect.objectContaining({ redirect: 'if_required', confirmParams: { return_url: `${window.location.origin}/payment/result?order_id=7&status=success` } }))
  })

  it('surfaces confirmation failure without claiming success', async () => {
    confirmPayment.mockResolvedValue({ error: { message: 'declined' } })
    mountPage()
    await waitFor(() => expect(mount).toHaveBeenCalled())
    act(() => ready())
    fireEvent.click(screen.getByRole('button', { name: 'payment.stripePay' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('declined')
    expect(screen.queryByText('payment.result.success')).not.toBeInTheDocument()
  })

  it('destroys the element and ignores confirmation completion after unmount', async () => {
    let resolve!: (value: object) => void
    confirmPayment.mockReturnValue(new Promise(done => { resolve = done }))
    const view = mountPage()
    await waitFor(() => expect(mount).toHaveBeenCalled())
    act(() => ready())
    fireEvent.click(screen.getByRole('button', { name: 'payment.stripePay' }))
    view.unmount()
    await act(async () => { resolve({}) })
    expect(destroy).toHaveBeenCalledTimes(1)
  })
})

// Snapshot identity is required before reading an order. A late SDK, QR,
// or completed poll cannot submit, start a timer or navigate after leaving.
// A live completion redirects once, using the order currency for display.
describe('StripePaymentView', () => {
  const confirmAlipayPayment = vi.fn()
  const confirmWechatPayPayment = vi.fn()
  const elements = vi.fn()
  const sdk = { confirmAlipayPayment, confirmWechatPayPayment, elements }
  const qr = { paymentIntent: { status: 'requires_action', next_action: {
    wechat_pay_display_qr_code: { image_data_url: 'data:image/png;base64,AA==' },
  } } }
  const order = { data: { id: 7, pay_amount: 103, currency: 'HKD' } }
  function Location() {
    const location = useLocation()
    return <output data-testid="location">{location.pathname + location.search}</output>
  }
  function show(method: string) {
    return render(<MemoryRouter initialEntries={['/payment/stripe?order_id=7&method=' + method]}>
      <Location /><StripePaymentPage />
    </MemoryRouter>)
  }
  beforeEach(() => {
    vi.clearAllMocks()
    usePaymentStore.setState({ config: null, configLoading: false, configLoaded: false })
    localStorage.setItem('payment.recovery.current', JSON.stringify(snapshot))
    vi.mocked(paymentAPI.getOrder).mockResolvedValue(order as never)
    vi.mocked(paymentAPI.getConfig).mockResolvedValue({ data: { stripe_publishable_key: 'pk_test' } } as never)
    elements.mockReturnValue({ create: () => ({ mount, destroy, on: vi.fn() }) })
    confirmAlipayPayment.mockResolvedValue({})
    confirmWechatPayPayment.mockResolvedValue(qr)
    loadStripe.mockResolvedValue(sdk)
  })
  afterEach(() => { vi.useRealTimers(); localStorage.clear() })

  it('uses the client secret from the local snapshot of the same order', async () => {
    show('alipay')
    await waitFor(() => expect(confirmAlipayPayment).toHaveBeenCalledExactlyOnceWith(snapshot.clientSecret, expect.any(Object)))
    expect(paymentAPI.getOrder).toHaveBeenCalledExactlyOnceWith(7)
  })
  it('ignores a client secret supplied in the URL query', async () => {
    localStorage.clear()
    show('alipay&client_secret=ignored')
    expect(await screen.findByText('payment.stripeMissingParams')).toBeVisible()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(loadStripe).not.toHaveBeenCalled()
    expect(confirmAlipayPayment).not.toHaveBeenCalled()
  })
  it('rejects a snapshot that belongs to a different order', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify({ ...snapshot, orderId: 8 }))
    show('alipay')
    expect(await screen.findByText('payment.stripeMissingParams')).toBeVisible()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(confirmAlipayPayment).not.toHaveBeenCalled()
  })
  it.each(['alipay', 'wechat_pay', ''])('does not start %s payment after leaving during SDK loading', async method => {
    let resolveSDK!: (value: typeof sdk) => void
    loadStripe.mockReturnValueOnce(new Promise(resolve => { resolveSDK = resolve }))
    const view = show(method)
    await waitFor(() => expect(loadStripe).toHaveBeenCalledOnce())
    view.unmount()
    await act(async () => resolveSDK(sdk))
    expect(confirmAlipayPayment).not.toHaveBeenCalled()
    expect(confirmWechatPayPayment).not.toHaveBeenCalled()
    expect(elements).not.toHaveBeenCalled()
  })
  it('does not restart polling when a WeChat QR result arrives after leaving', async () => {
    let resolvePayment!: (value: typeof qr) => void
    confirmWechatPayPayment.mockReturnValueOnce(new Promise(resolve => { resolvePayment = resolve }))
    const view = show('wechat_pay')
    await waitFor(() => expect(confirmWechatPayPayment).toHaveBeenCalledOnce())
    vi.useFakeTimers()
    view.unmount()
    await act(async () => { resolvePayment(qr); await vi.advanceTimersByTimeAsync(3000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it.each([false, true])('handles a completed poll with page unmounted=%s', async unmounted => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    let resolvePoll!: (value: never) => void
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce(order as never).mockReturnValueOnce(new Promise(resolve => { resolvePoll = resolve }))
    const view = show('wechat_pay')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByAltText('WeChat Pay QR')).toBeVisible()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
    if (unmounted) view.unmount()
    await act(async () => {
      resolvePoll({ data: { id: 7, status: 'PAID' } } as never)
      await vi.advanceTimersByTimeAsync(2000)
    })
    if (!unmounted) expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?order_id=7&status=success')
    expect(vi.getTimerCount()).toBe(0)
  })
  it('本地恢复快照未记录币种时使用订单接口返回的 Stripe 币种展示金额', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify({ ...snapshot, currency: '' }))
    show('')
    expect(await screen.findByText('$103.00')).toBeVisible()
    expect(paymentAPI.getOrder).toHaveBeenCalledExactlyOnceWith(7)
    expect(loadStripe).toHaveBeenCalledExactlyOnceWith('pk_test')
  })
})
