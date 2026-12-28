import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentResultPage from '../PaymentResultPage'
import { formatPaymentAmount } from '../paymentUtils'

const { refreshUser, fetchActiveSubscriptions, session } = vi.hoisted(() => ({
  refreshUser: vi.fn(), fetchActiveSubscriptions: vi.fn(), session: { authenticated: true },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: (selector: (state: { refreshUser: typeof refreshUser; isAuthenticated: boolean }) => unknown) => selector({ refreshUser, isAuthenticated: session.authenticated }) }))
vi.mock('@/stores/subscriptions', () => ({ useSubscriptionStore: (selector: (state: { fetchActiveSubscriptions: typeof fetchActiveSubscriptions }) => unknown) => selector({ fetchActiveSubscriptions }) }))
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
const orderFactory = (status: string, orderType = 'balance') => ({
  id: 42, user_id: 9, amount: 88, pay_amount: 88, fee_rate: 0, payment_type: 'alipay',
  out_trade_no: 'sub2_20260420abcd1234', status, order_type: orderType,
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
function NextResult({ to }: { to: string }) {
  const navigate = useNavigate()
  return <button onClick={() => navigate(to)}>Next checkout</button>
}
function mount(search: string, next?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><PaymentResultPage /><Location />{next && <NextResult to={next} />}</MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  for (const mock of Object.values(paymentAPI)) if (typeof mock === 'function') mock.mockReset()
  refreshUser.mockReset()
  refreshUser.mockResolvedValue(undefined)
  fetchActiveSubscriptions.mockReset().mockResolvedValue([])
  session.authenticated = true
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
    expect(screen.queryByText('payment.methods.alipay_direct')).not.toBeInTheDocument()
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
  })

  // Fulfillment contract (docs/PAYMENT.md): logged-in subscriptions refresh only
  // entitlements; anonymous results and failed profile refreshes remain successful.
  it.each([true, false])('refreshes a fulfilled subscription only when logged in (%s)', async authenticated => {
    session.authenticated = authenticated
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValueOnce({ data: { id: 7, status: 'COMPLETED', order_type: 'subscription', amount: 10, pay_amount: 10, currency: 'CNY' } } as never)
    const view = mount('/payment/result?resume_token=sub')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    await waitFor(() => expect(fetchActiveSubscriptions).toHaveBeenCalledTimes(authenticated ? 1 : 0))
    if (authenticated) expect(fetchActiveSubscriptions).toHaveBeenCalledWith(true)
    expect(refreshUser).not.toHaveBeenCalled()
    view.unmount()
  })

  it('keeps the successful result when refreshing the user balance fails', async () => {
    refreshUser.mockRejectedValueOnce(new Error('profile offline'))
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValueOnce({ data: { id: 8, status: 'COMPLETED', order_type: 'balance' } } as never)
    mount('/payment/result?resume_token=other')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    expect(screen.queryByText('payment.result.failed')).not.toBeInTheDocument()
    expect(fetchActiveSubscriptions).not.toHaveBeenCalled()
  })

  it('restores a matching local snapshot, rejects mismatched snapshots, and falls back to route order ids', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify(stored))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 8, status: 'FAILED' } } as never)
    const mismatch = mount('/payment/result?order_id=8')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(8)
    await waitFor(() => expect(localStorage.getItem('payment.recovery.current')).not.toBeNull())
    mismatch.unmount()

    localStorage.setItem('payment.recovery.current', JSON.stringify({ ...stored, orderId: 9, resumeToken: '' }))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 9, status: 'FAILED' } } as never)
    mount('/payment/result?out_trade_no=trade')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(9)
  })

  it('uses the route order id after a failed resume token and verifies public trade numbers', async () => {
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('bad')))
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockRejectedValueOnce(new Error('expired'))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 7, status: 'COMPLETED', order_type: 'balance' } } as never)
    const first = mount('/payment/result?resume_token=bad&order_id=7')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(7)
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBeNull()
    first.unmount()

    localStorage.setItem('payment.recovery.current', 'not-json')
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('unauth'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockRejectedValueOnce(new Error('missing'))
    mount('/payment/result?out_trade_no=trade&trade_status=SUCCESS&money=12.5&type=wxpay_direct')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(screen.getByText('trade')).toBeInTheDocument()
    expect(screen.getByText(/12\.50/)).toBeInTheDocument()
    expect(screen.getByText('payment.methods.wxpay')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).toBe('not-json')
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
    expect(refreshUser).not.toHaveBeenCalled()
    expect(localStorage.getItem('payment.recovery.current')).not.toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
    expect(refreshUser).toHaveBeenCalledTimes(1)
  })

  // Recovery identity boundary: legacy status alone cannot identify a checkout;
  // retain unrelated storage and never fetch or display the stored order.
  it('ignores a stale global recovery snapshot when legacy return markers do not identify the order', async () => {
    const snapshot = JSON.stringify(recoverySnapshotFactory('stale'))
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, snapshot)
    const view = mount('/payment/result?trade_status=TRADE_SUCCESS')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.resolveOrderPublicByResumeToken).not.toHaveBeenCalled()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    expect(screen.queryByText('sub2_20260420abcd1234')).not.toBeInTheDocument()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(snapshot)
    view.unmount()
  })

  // Legacy verification: authenticated success must not call the public fallback;
  // auth failure may use a minimal public payload without invented method rows.
  it('renders the minimal public out_trade_no verification result without payment_type', async () => {
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('auth required'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockResolvedValueOnce({ data: {
      out_trade_no: 'legacy-minimal', status: 'PAID', paid: true,
    } } as never)
    const view = mount('/payment/result?out_trade_no=legacy-minimal&trade_status=TRADE_SUCCESS')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(screen.getByText('legacy-minimal')).toBeInTheDocument()
    expect(screen.queryByText('payment.orders.paymentMethod')).not.toBeInTheDocument()
    expect(paymentAPI.verifyOrder).toHaveBeenCalledWith('legacy-minimal')
    expect(paymentAPI.verifyOrderPublic).toHaveBeenCalledWith('legacy-minimal')
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
    view.unmount()
  })

  it('prefers authenticated order verification before falling back to public lookup', async () => {
    vi.mocked(paymentAPI.verifyOrder).mockResolvedValueOnce({ data: orderFactory('COMPLETED') } as never)
    const view = mount('/payment/result?out_trade_no=auth-verify-123&trade_status=TRADE_SUCCESS')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.verifyOrder).toHaveBeenCalledWith('auth-verify-123')
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    view.unmount()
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
    ['FAILED', 'payment.result.failed'],
    ['REFUNDED', 'payment.result.failed'],
  ])('renders status %s with title %s', async (status, title) => {
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: orderFactory(status) } as never)
    const view = mount(`/payment/result?resume_token=r-${status}`)
    expect(await screen.findByText(title)).toBeInTheDocument()
    view.unmount()
  })

  // An unverified legacy return renders only return information, never a success
  // or balance refresh, and must preserve a different checkout's recovery data.
  // The existing payment currency contract defaults missing currency to CNY;
  // an unrelated USD checkout cannot supply this return's currency.
  it('renders legacy return info and preserves a different checkout recovery snapshot', async () => {
    const snapshot = JSON.stringify({ ...recoverySnapshotFactory('old'), currency: 'USD' })
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, snapshot)
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('auth unavailable'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockRejectedValueOnce(new Error('missing'))
    const view = mount('/payment/result?out_trade_no=legacy-trade&trade_status=WAIT&money=12.5&type=alipay_direct')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(screen.getByText('legacy-trade')).toBeInTheDocument()
    expect(screen.getByText('payment.orders.payAmount')).toBeInTheDocument()
    expect(screen.getByText('¥12.50')).toBeInTheDocument()
    expect(screen.queryByText('$12.50')).not.toBeInTheDocument()
    expect(screen.getByText('payment.methods.alipay')).toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(snapshot)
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
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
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

  it('continues through PAID and RECHARGING before refreshing the fulfilled balance once', async () => {
    vi.useFakeTimers()
    for (const status of ['PAID', 'RECHARGING', 'COMPLETED']) {
      vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValueOnce({ data: orderFactory(status) } as never)
    }
    mount('/payment/result?resume_token=paid')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(2)
    expect(refreshUser).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(3)
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(fetchActiveSubscriptions).not.toHaveBeenCalled()
  })

  // docs/PAYMENT.md recovery contract: signed identity wins over route hints;
  // failed lookups, query changes and disposal cannot borrow another checkout.
  it.each(['', '&order_id=99'])('polls the signed order ID after token failure instead of the route hint (%s)', async route => {
    vi.useFakeTimers()
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken)
      .mockResolvedValueOnce({ data: orderFactory('PAID') } as never)
      .mockRejectedValueOnce(new Error('token unavailable'))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: orderFactory('COMPLETED') } as never)
    const view = mount(`/payment/result?resume_token=signed${route}`)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledExactlyOnceWith(42)
    expect(screen.getByText('#42')).toBeInTheDocument()
    expect(screen.getByText('payment.status.completed')).toBeInTheDocument()
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(fetchActiveSubscriptions).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('does not use a local order ID when the initial signed lookup fails', async () => {
    const snapshot = JSON.stringify(recoverySnapshotFactory('failed'))
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, snapshot)
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockRejectedValueOnce(new Error('invalid token'))
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('auth unavailable'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockRejectedValueOnce(new Error('unavailable'))
    const view = mount('/payment/result?resume_token=failed')
    expect(await screen.findByText('payment.result.failed')).toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(snapshot)
    view.unmount()
  })

  it('discards the identified order and recovery snapshot when the result route changes', async () => {
    vi.useFakeTimers()
    const snapshot = JSON.stringify(recoverySnapshotFactory('first'))
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, snapshot)
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken)
      .mockResolvedValueOnce({ data: orderFactory('PENDING') } as never)
      .mockRejectedValueOnce(new Error('other token unavailable'))
    const view = mount('/payment/result?resume_token=first', '/payment/result?resume_token=second')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('#42')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next checkout' })); await vi.advanceTimersByTimeAsync(1) })
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('payment.result.failed')).toBeInTheDocument()
    expect(screen.queryByText('#42')).not.toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(snapshot)
    view.unmount()
  })

  it('ignores a previous route token response without clearing or refreshing the new checkout', async () => {
    vi.useFakeTimers()
    let finish!: (value: { data: ReturnType<typeof orderFactory> }) => void
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken)
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }) as never)
      .mockResolvedValueOnce({ data: { ...orderFactory('PENDING'), id: 99 } } as never)
      .mockRejectedValueOnce(new Error('new token unavailable'))
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { ...orderFactory('COMPLETED'), id: 99 } } as never)
    const view = mount('/payment/result?resume_token=first', '/payment/result?resume_token=second')
    const snapshot = JSON.stringify({ ...recoverySnapshotFactory('second'), orderId: 99 })
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, snapshot)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next checkout' })); await vi.advanceTimersByTimeAsync(1) })
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('#99')).toBeInTheDocument()
    await act(async () => { finish({ data: orderFactory('COMPLETED') }) })
    expect(screen.getByText('#99')).toBeInTheDocument()
    expect(screen.queryByText('#42')).not.toBeInTheDocument()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(snapshot)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledExactlyOnceWith(99)
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBeNull()
    view.unmount()
  })

  it('does not issue the identified-order fallback after unmount during a token poll', async () => {
    vi.useFakeTimers()
    let reject!: (error: Error) => void
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken)
      .mockResolvedValueOnce({ data: orderFactory('PAID') } as never)
      .mockReturnValueOnce(new Promise((_, fail) => { reject = fail }) as never)
    const view = mount('/payment/result?resume_token=unmount')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    view.unmount()
    await act(async () => { reject(new Error('token unavailable')) })
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
  })

  it('does not resurrect previous-route polling after an in-flight poll settles', async () => {
    vi.useFakeTimers()
    let finish!: (value: { data: ReturnType<typeof orderFactory> }) => void
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken)
      .mockResolvedValueOnce({ data: orderFactory('PENDING') } as never)
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }) as never)
      .mockResolvedValueOnce({ data: { ...orderFactory('PENDING'), id: 99 } } as never)
      .mockResolvedValueOnce({ data: { ...orderFactory('COMPLETED'), id: 99 } } as never)
    const view = mount('/payment/result?resume_token=first', '/payment/result?resume_token=second')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next checkout' })); await vi.advanceTimersByTimeAsync(1) })
    await act(async () => { finish({ data: orderFactory('PENDING') }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mock.calls.map(([token]) => token)).toEqual(['first', 'first', 'second', 'second'])
    expect(screen.getByText('#99')).toBeInTheDocument()
    expect(screen.queryByText('#42')).not.toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(refreshUser).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  // Recovery contract: either paid intermediate state survives a transient
  // lookup failure for either order type, refreshes only after fulfillment,
  // then stops polling. Disposal and bounded polling have separate cases below.
  it.each([
    ['PAID', 'balance', true],
    ['PAID', 'subscription', false],
    ['RECHARGING', 'balance', true],
    ['RECHARGING', 'subscription', false],
  ] as const)('keeps polling after a transient lookup failure while %s for a %s order', async (status, orderType, refreshBalance) => {
    vi.useFakeTimers()
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken)
      .mockResolvedValueOnce({ data: orderFactory(status, orderType) } as never)
      .mockRejectedValueOnce(new Error('temporary lookup failure'))
      .mockResolvedValueOnce({ data: orderFactory('COMPLETED', orderType) } as never)
    const view = mount('/payment/result?resume_token=paid')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(2)
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(fetchActiveSubscriptions).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(3)
    expect(refreshUser).toHaveBeenCalledTimes(refreshBalance ? 1 : 0)
    expect(fetchActiveSubscriptions).toHaveBeenCalledTimes(refreshBalance ? 0 : 1)
    if (!refreshBalance) expect(fetchActiveSubscriptions).toHaveBeenCalledWith(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(3)
    expect(refreshUser).toHaveBeenCalledTimes(refreshBalance ? 1 : 0)
    expect(fetchActiveSubscriptions).toHaveBeenCalledTimes(refreshBalance ? 0 : 1)
    view.unmount()
  })

  it('bounds polling for an order that stays in RECHARGING', async () => {
    vi.useFakeTimers()
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: orderFactory('RECHARGING') } as never)
    const view = mount('/payment/result?order_id=42')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(16)
    expect(refreshUser).not.toHaveBeenCalled()
    view.unmount()
  })

  it('does not clear another checkout when the previous result arrives late', async () => {
    let resolveOrder!: (value: { data: ReturnType<typeof orderFactory> }) => void
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockReturnValueOnce(new Promise(resolve => { resolveOrder = resolve }) as never)
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('first')))
    const view = mount('/payment/result?resume_token=first')
    const next = JSON.stringify({ ...recoverySnapshotFactory('second'), orderId: 99 })
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, next)
    await act(async () => { resolveOrder({ data: orderFactory('COMPLETED') }) })
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(next)
    view.unmount()
  })

  it('does not issue fallback public verification after leaving the page', async () => {
    let rejectVerify!: (error: Error) => void
    vi.mocked(paymentAPI.verifyOrder).mockReturnValueOnce(new Promise((_, reject) => { rejectVerify = reject }) as never)
    const view = mount('/payment/result?out_trade_no=late&trade_status=SUCCESS')
    await waitFor(() => expect(paymentAPI.verifyOrder).toHaveBeenCalledWith('late'))
    view.unmount()
    await act(async () => { rejectVerify(new Error('unauth')) })
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
  })

  it.each(['PENDING', 'COMPLETED'])('ignores a late %s response after leaving the page', async status => {
    vi.useFakeTimers()
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: orderFactory(status) } as never)
    const view = mount('/payment/result?resume_token=late')
    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(1)
    expect(refreshUser).not.toHaveBeenCalled()
  })

  it('ignores an in-flight polling response when the result page is unmounted', async () => {
    vi.useFakeTimers()
    const snapshot = JSON.stringify(recoverySnapshotFactory('first'))
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, snapshot)
    let complete!: (response: { data: ReturnType<typeof orderFactory> }) => void
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken)
      .mockResolvedValueOnce({ data: orderFactory('PENDING') } as never)
      .mockReturnValueOnce(new Promise(resolve => { complete = resolve }) as never)
    const view = mount('/payment/result?resume_token=first')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(2)
    view.unmount()
    await act(async () => { complete({ data: orderFactory('COMPLETED') }) })
    expect(refreshUser).not.toHaveBeenCalled()
    expect(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(snapshot)
  })
})
