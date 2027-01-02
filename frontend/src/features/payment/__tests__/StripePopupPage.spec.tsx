import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import StripePopupPage from '../StripePopupPage'

const { loadStripe, confirmAlipayPayment } = vi.hoisted(() => ({ loadStripe: vi.fn(), confirmAlipayPayment: vi.fn() }))
vi.mock('@stripe/stripe-js/pure', () => ({ loadStripe }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn() } }))
import { paymentAPI } from '@/api/payment'

// Boundary/security/cancellation: wrong origin/source and malformed messages are
// forbidden side effects; one valid INIT confirms once; unmount cancels polling.
describe('StripePopupPage trust and lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.clearAllMocks()
    loadStripe.mockResolvedValue({ confirmAlipayPayment })
    confirmAlipayPayment.mockResolvedValue({})
    Object.defineProperty(window, 'opener', { configurable: true, value: { postMessage: vi.fn() } })
  })
  afterEach(() => { vi.useRealTimers(); Reflect.deleteProperty(window, 'opener') })
  const send = (origin: string, source: unknown, data: unknown) => {
    const event = new MessageEvent('message', { origin, data })
    Object.defineProperty(event, 'source', { value: source })
    window.dispatchEvent(event)
  }

  // A popup shows the exact amount and optional order reference. With no amount
  // it shows only progress; neither initial state may start a payment.
  it('shows the amount and order while waiting for initialization', () => {
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&amount=12.30']}><StripePopupPage /></MemoryRouter>)
    expect(screen.getByText('¥12.30')).toBeVisible()
    expect(screen.getByText('payment.orders.orderId: 7')).toBeVisible()
    expect(screen.getByText('payment.stripePopup.redirecting')).toBeVisible()
    expect(loadStripe).not.toHaveBeenCalled()
  })
  it('does not show an order or duplicate payment title when the amount is missing', () => {
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7']}><StripePopupPage /></MemoryRouter>)
    expect(screen.getByRole('main').textContent).toBe('payment.stripePopup.redirecting')
    expect(loadStripe).not.toHaveBeenCalled()
  })
  it('ignores wrong origins, wrong sources and malformed credentials without loading the SDK', async () => {
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay']}><StripePopupPage /></MemoryRouter>)
    act(() => {
      send('https://evil.test', window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
      send(window.location.origin, {}, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
      send(window.location.origin, window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 42, publishableKey: 'key' })
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(loadStripe).not.toHaveBeenCalled()
    expect(window.opener?.postMessage).toHaveBeenCalledWith({ type: 'STRIPE_POPUP_READY' }, window.location.origin)
  })

  it('accepts one valid opener message and confirms exactly once', async () => {
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay']}><StripePopupPage /></MemoryRouter>)
    const message = { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' }
    send(window.location.origin, window.opener, message)
    send(window.location.origin, window.opener, message)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(loadStripe).toHaveBeenCalledTimes(1)
    expect(confirmAlipayPayment).toHaveBeenCalledTimes(1)
    expect(confirmAlipayPayment).toHaveBeenCalledWith('secret', { return_url: `${window.location.origin}/payment/result?order_id=7&status=success` })
  })

  it('times out only when initialization never arrives', async () => {
    render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=alipay']}><StripePopupPage /></MemoryRouter>)
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(screen.getByRole('alert')).toHaveTextContent('payment.stripePopup.timeout')
  })

  it('cancels polling on unmount and ignores a late paid response', async () => {
    loadStripe.mockResolvedValue({ confirmWechatPayPayment: vi.fn().mockResolvedValue({ paymentIntent: { status: 'processing' } }) })
    let resolve!: (value: { data: never }) => void
    vi.mocked(paymentAPI.getOrder).mockReturnValue(new Promise(done => { resolve = done }))
    const view = render(<MemoryRouter initialEntries={['/payment/stripe-popup?order_id=7&method=wechat_pay']}><StripePopupPage /></MemoryRouter>)
    send(window.location.origin, window.opener, { type: 'STRIPE_POPUP_INIT', clientSecret: 'secret', publishableKey: 'key' })
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    view.unmount()
    await act(async () => { resolve({ data: { status: 'PAID' } as never }); await vi.advanceTimersByTimeAsync(9000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(1)
  })
})
