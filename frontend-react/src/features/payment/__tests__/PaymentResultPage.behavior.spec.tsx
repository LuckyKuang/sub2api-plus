import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentResultPage from '../PaymentResultPage'

const { refreshUser } = vi.hoisted(() => ({ refreshUser: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: (selector: (state: { refreshUser: typeof refreshUser }) => unknown) => selector({ refreshUser }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), verifyOrder: vi.fn(), verifyOrderPublic: vi.fn(), resolveOrderPublicByResumeToken: vi.fn() } }))
import { paymentAPI } from '@/api/payment'

// Requirement: result resolution prefers signed resume tokens, falls back to
// order/public verification, restores only a matching local recovery snapshot,
// refreshes balance profiles once after completion, and polls pending orders.
const stored = {
  orderId: 7, amount: 20, payAmount: 20, qrCode: '', expiresAt: '2099-01-01T00:00:00Z', paymentType: 'alipay',
  payUrl: '', outTradeNo: 'trade', clientSecret: '', intentId: '', currency: 'USD', countryCode: '', paymentEnv: '',
  orderType: 'balance', paymentMode: '', resumeToken: 'tok', createdAt: 1,
}
function mount(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><PaymentResultPage /></MemoryRouter></QueryClientProvider>)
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
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(localStorage.getItem('payment.recovery.current')).not.toBeNull()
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
