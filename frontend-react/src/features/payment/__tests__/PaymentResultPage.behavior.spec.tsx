import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentResultPage from '../PaymentResultPage'
import { formatPaymentAmount } from '../paymentUtils'

const { refreshUser } = vi.hoisted(() => ({ refreshUser: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: (selector: (state: { refreshUser: typeof refreshUser }) => unknown) => selector({ refreshUser }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), verifyOrder: vi.fn(), verifyOrderPublic: vi.fn(), resolveOrderPublicByResumeToken: vi.fn() } }))
import { paymentAPI } from '@/api/payment'
import { PAYMENT_RECOVERY_STORAGE_KEY } from '../paymentFlow'

// Requirement: result resolution prefers signed resume tokens, falls back to
// order/public verification, restores only a matching local recovery snapshot,
// refreshes balance profiles once after completion, and polls pending orders.
const stored = {
  orderId: 7, amount: 20, payAmount: 20, qrCode: '', expiresAt: '2099-01-01T00:00:00Z', paymentType: 'alipay',
  payUrl: '', outTradeNo: 'trade', clientSecret: '', intentId: '', currency: 'USD', countryCode: '', paymentEnv: '',
  orderType: 'balance', paymentMode: '', resumeToken: 'tok', createdAt: 1,
}
const orderFactory = (status: string) => ({
  id: 42, user_id: 9, amount: 88, pay_amount: 88, fee_rate: 0, payment_type: 'alipay',
  out_trade_no: 'sub2_20260420abcd1234', status, order_type: 'balance',
  created_at: '2026-04-20T12:00:00Z', expires_at: '2026-04-20T12:30:00Z', refund_amount: 0,
})
const recoverySnapshotFactory = (resumeToken: string) => ({
  orderId: 42, amount: 88, qrCode: '', expiresAt: '2099-01-01T00:10:00.000Z', paymentType: 'alipay',
  payUrl: 'https://pay.example.com/session/42', outTradeNo: 'sub2_20260420abcd1234', clientSecret: '',
  intentId: '', currency: '', countryCode: '', paymentEnv: '', payAmount: 88, orderType: 'balance',
  paymentMode: 'popup', resumeToken, createdAt: Date.UTC(2099, 0, 1, 0, 0, 0),
})
function Location() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}</output>
}
function mount(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><PaymentResultPage /><Location /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  for (const mock of Object.values(paymentAPI)) if (typeof mock === 'function') mock.mockReset()
  refreshUser.mockReset()
  refreshUser.mockResolvedValue(undefined)
})
afterEach(() => vi.useRealTimers())

describe('PaymentResultPage resolution behavior', () => {
  it('uses the signed resume token, renders fees/bonus/method and refreshes a completed balance once', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify(stored))
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: {
      id: 7, status: 'COMPLETED', order_type: 'balance', amount: 30, pay_amount: 33, fee_rate: 10, bonus_amount: 2,
      currency: 'USD', out_trade_no: 'trade', payment_type: 'alipay_direct',
    } } as never)
    mount('/payment/result?resume_token=tok')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledWith('tok')
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(screen.getByText('#7')).toBeInTheDocument()
    expect(screen.getByText('trade')).toBeInTheDocument()
    expect(screen.getAllByText(/30\.00/).length).toBeGreaterThan(0)
    expect(screen.getByText('$3.00')).toBeInTheDocument()
    expect(screen.getByText('+$2.00')).toBeInTheDocument()
    expect(screen.getAllByText('$30.00').length).toBeGreaterThan(1)
    expect(screen.getByText('payment.methods.alipay')).toBeInTheDocument()
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
  })

  it('does not refresh the profile for completed subscription orders and ignores refresh failures', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValueOnce({ data: { id: 7, status: 'PAID', order_type: 'subscription', amount: 10, pay_amount: 10, currency: 'CNY' } } as never)
    const first = mount('/payment/result?resume_token=sub')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(refreshUser).not.toHaveBeenCalled()
    first.unmount()

    refreshUser.mockRejectedValueOnce(new Error('profile offline'))
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValueOnce({ data: { id: 8, status: 'COMPLETED', order_type: 'balance' } } as never)
    mount('/payment/result?resume_token=other')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
  })

  it('restores a matching local snapshot, rejects mismatched snapshots, and falls back to route order ids', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify(stored))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 8, status: 'FAILED' } } as never)
    const mismatch = mount('/payment/result?order_id=8')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(8)
    await waitFor(() => expect(localStorage.getItem('payment.recovery.current')).toBeNull())
    mismatch.unmount()

    localStorage.setItem('payment.recovery.current', JSON.stringify({ ...stored, orderId: 9, resumeToken: '' }))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 9, status: 'FAILED' } } as never)
    mount('/payment/result?out_trade_no=trade')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(9)
  })

  it('uses the route order id after a failed resume token and verifies public trade numbers', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockRejectedValueOnce(new Error('expired'))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 7, status: 'COMPLETED', order_type: 'balance' } } as never)
    const first = mount('/payment/result?resume_token=bad&order_id=7')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(7)
    first.unmount()

    localStorage.setItem('payment.recovery.current', 'not-json')
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('unauth'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockRejectedValueOnce(new Error('missing'))
    mount('/payment/result?out_trade_no=trade&trade_status=SUCCESS&money=12.5&type=wxpay_direct')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(screen.getByText('trade')).toBeInTheDocument()
    expect(screen.getByText(/12\.50/)).toBeInTheDocument()
    expect(screen.getByText('payment.methods.wxpay')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
  })

  it('restores a snapshot matched by out_trade_no and verifies the public trade number', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify({ ...stored, resumeToken: '' }))
    vi.mocked(paymentAPI.getOrder).mockRejectedValueOnce(new Error('order unavailable'))
    vi.mocked(paymentAPI.verifyOrder).mockResolvedValueOnce({ data: { out_trade_no: 'trade', status: 'PAID', paid: true } } as never)
    mount('/payment/result?out_trade_no=trade')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.verifyOrder).toHaveBeenCalledWith('trade')
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(7)
  })

  it('polls a pending order until completion and clears recovery on terminal state', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify({ ...stored, resumeToken: '' }))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 7, status: 'PENDING', order_type: 'balance' } } as never)
      .mockResolvedValueOnce({ data: { id: 7, status: 'COMPLETED', order_type: 'balance' } } as never)
    vi.useFakeTimers()
    mount('/payment/result?order_id=7')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('payment.result.processing')).toBeInTheDocument()
    expect(screen.getByText('payment.result.processingHint')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
    expect(refreshUser).toHaveBeenCalledTimes(1)
  })

  // Requirement: bare out_trade_no values without legacy return markers or a
  // matching recovery snapshot must not trigger a public order lookup.
  it('does not use public out_trade_no verification for bare order numbers without legacy return markers', async () => {
    mount('/payment/result?out_trade_no=legacy-bare')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.verifyOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
  })

  // Requirement: a signed resume token resolves the order even when the local
  // recovery snapshot is missing; no order write occurs.
  it('resolves order by resume token when local recovery snapshot is missing', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: { id: 7, status: 'PAID', order_type: 'balance', amount: 30, pay_amount: 30, currency: 'USD' } } as never)
    mount('/payment/result?resume_token=resume-77')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledWith('resume-77')
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
  })

  // Requirement: amounts use the currency returned by the order API, not the
  // default payment currency.
  it('uses the currency returned by the order API when rendering amounts', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: {
      id: 7, status: 'PAID', order_type: 'balance', amount: 100, pay_amount: 103, fee_rate: 3, currency: 'HKD', out_trade_no: 'trade',
    } } as never)
    mount('/payment/result?resume_token=resume-hkd')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(screen.getAllByText('$100.00').length).toBeGreaterThan(0)
    expect(screen.getByText('$3.00')).toBeInTheDocument()
    expect(screen.getByText('$103.00')).toBeInTheDocument()
    expect(screen.queryByText('¥103.00')).not.toBeInTheDocument()
  })
})

describe('PaymentResultView rendering and recovery branches', () => {
  it('renders fee, bonus, credited amounts and subscription order rows', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: {
      ...orderFactory('COMPLETED'), amount: 90, pay_amount: 103, fee_rate: 3, bonus_amount: 5, order_type: 'subscription', payment_type: 'alipay',
    } } as never)
    let view = mount('/payment/result?resume_token=r1')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    const text = document.body.textContent || ''
    for (const expected of [
      'payment.orders.orderId', '#42', 'payment.orders.orderNo', 'sub2_20260420abcd1234',
      'payment.orders.baseAmount', 'payment.orders.fee', '(3%)', 'payment.orders.payAmount',
      'payment.orders.bonusAmount', '+$5.00', 'payment.orders.creditedAmount',
      'payment.orders.paymentMethod', 'payment.orders.status',
    ]) expect(text).toContain(expected)
    expect(refreshUser).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'payment.result.backToRecharge' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/purchase')
    view.unmount()
    view = mount('/payment/result?resume_token=r1')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'payment.result.viewOrders' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/orders')
    view.unmount()
  })

  it('renders balance credited amount and skips hidden optional fields', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: {
      ...orderFactory('RECHARGING'), amount: 88, pay_amount: 90, fee_rate: 0, payment_type: '', bonus_amount: -1,
    } } as never)
    const view = mount('/payment/result?resume_token=r2')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    const text = document.body.textContent || ''
    expect(text).toContain('$88.00')
    expect(text).toContain('payment.orders.creditedAmount')
    expect(text).not.toContain('payment.orders.fee')
    expect(text).not.toContain('payment.orders.bonusAmount')
    expect(text).not.toContain('payment.orders.paymentMethod')
    view.unmount()
  })

  it.each([
    ['CREATED', 'payment.result.processing'],
    ['PROCESSING', 'payment.result.processing'],
    ['REFUNDED', 'payment.result.failed'],
  ])('renders status %s with title %s', async (status, title) => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: orderFactory(status) } as never)
    const view = mount(`/payment/result?resume_token=r-${status}`)
    expect(await screen.findByText(title)).toBeInTheDocument()
    view.unmount()
  })

  it('renders legacy return info without optional money or payment type', async () => {
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('auth unavailable'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockRejectedValueOnce(new Error('missing'))
    const view = mount('/payment/result?out_trade_no=legacy-min&trade_status=WAIT&money=&type=')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    const text = document.body.textContent || ''
    expect(text).toContain('legacy-min')
    expect(text).not.toContain('payment.orders.payAmount')
    expect(text).not.toContain('payment.orders.paymentMethod')
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    view.unmount()
  })

  it('falls back from failed resume token to public trade verification then public endpoint', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockRejectedValueOnce(new Error('stale'))
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('auth'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockResolvedValueOnce({ data: { ...orderFactory('PAID'), payment_type: 'wxpay' } } as never)
    const view = mount('/payment/result?resume_token=stale-token&out_trade_no=legacy-trade&trade_status=OK')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledWith('stale-token')
    expect(paymentAPI.verifyOrder).toHaveBeenCalledWith('legacy-trade')
    expect(paymentAPI.verifyOrderPublic).toHaveBeenCalledWith('legacy-trade')
    expect(screen.getByText('payment.methods.wxpay')).toBeInTheDocument()
    view.unmount()
  })

  it('restores matching recovery snapshots with currency and out trade no', async () => {
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify({ ...recoverySnapshotFactory('old'), currency: 'usd' }))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: orderFactory('COMPLETED') } as never)
    const view = mount('/payment/result?out_trade_no=sub2_20260420abcd1234')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(42)
    expect(screen.getAllByText(formatPaymentAmount(88, 'USD', 'en')).length).toBeGreaterThan(0)
    await waitFor(() => expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBeNull())
    view.unmount()
  })

  it('ignores snapshots whose order id or trade number does not match the route', async () => {
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('old')))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: orderFactory('COMPLETED') } as never)
    const first = mount('/payment/result?order_id=99&trade_status=OK')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(99)
    first.unmount()

    vi.mocked(paymentAPI.getOrder).mockReset()
    vi.mocked(paymentAPI.verifyOrder).mockReset()
    vi.mocked(paymentAPI.verifyOrderPublic).mockReset()
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('old')))
    const second = mount('/payment/result?out_trade_no=other-trade')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).not.toBeNull()
    second.unmount()

    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('old')))
    const third = mount('/payment/result')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    third.unmount()
  })

  it('keeps polling pending orders until completion and clears timers on unmount', async () => {
    vi.useFakeTimers()
    vi.mocked(paymentAPI.getOrder)
      .mockResolvedValueOnce({ data: orderFactory('PENDING') } as never)
      .mockResolvedValueOnce({ data: orderFactory('PROCESSING') } as never)
      .mockResolvedValueOnce({ data: null } as never)
      .mockResolvedValueOnce({ data: orderFactory('COMPLETED') } as never)
    const view = mount('/payment/result?order_id=42')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('payment.result.processing')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(4)
    view.unmount()

    vi.mocked(paymentAPI.getOrder).mockReset()
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: orderFactory('PENDING') } as never)
    const pending = mount('/payment/result?order_id=42')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(1)
    pending.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(1)
  })

  it('stops polling pending orders after the maximum refresh attempts', async () => {
    vi.useFakeTimers()
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: orderFactory('PENDING') } as never)
    const view = mount('/payment/result?order_id=42')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    for (let i = 0; i < 20; i += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    }
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(16)
    view.unmount()
  })

  it('refreshes balances for completed public orders and polls after resume fallback', async () => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValueOnce({ data: {
      status: 'COMPLETED', out_trade_no: 'pub', amount: 1, pay_amount: 1,
    } } as never)
    const first = mount('/payment/result?resume_token=r3')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'payment.result.viewOrders' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/orders')
    first.unmount()

    vi.useFakeTimers()
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockRejectedValue(new Error('expired'))
    vi.mocked(paymentAPI.getOrder)
      .mockResolvedValueOnce({ data: orderFactory('PENDING') } as never)
      .mockResolvedValueOnce({ data: orderFactory('COMPLETED') } as never)
    const second = mount('/payment/result?resume_token=fallback&order_id=7')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('payment.result.processing')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(7)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    second.unmount()
  })
})
