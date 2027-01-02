import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentResultPage from '../PaymentResultPage'

const { refreshUser, fetchActiveSubscriptions, session } = vi.hoisted(() => ({
  refreshUser: vi.fn(), fetchActiveSubscriptions: vi.fn(), session: { authenticated: true },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: (selector: (state: { refreshUser: typeof refreshUser; isAuthenticated: boolean }) => unknown) => selector({ refreshUser, isAuthenticated: session.authenticated }) }))
vi.mock('@/stores/subscriptions', () => ({ useSubscriptionStore: (selector: (state: { fetchActiveSubscriptions: typeof fetchActiveSubscriptions }) => unknown) => selector({ fetchActiveSubscriptions }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), verifyOrder: vi.fn(), verifyOrderPublic: vi.fn(), resolveOrderPublicByResumeToken: vi.fn() } }))
import { paymentAPI } from '@/api/payment'

// Success/failure/boundary/side effects: a completed balance order refreshes the
// profile once; public verification is a read-only fallback; pending recovery is
// retained while terminal recovery is cleared.
function mount(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><PaymentResultPage /></MemoryRouter></QueryClientProvider>)
}
describe('PaymentResultPage resolution', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); refreshUser.mockResolvedValue(undefined); fetchActiveSubscriptions.mockReset().mockResolvedValue([]); session.authenticated = true })
  // Missing order: show the failure with a decorative icon, never a charge,
  // a raw text glyph or a request for an unknown order.
  it('renders an icon and localized status when no order was supplied', async () => {
    mount('/payment/result')
    const status = await screen.findByRole('heading', { name: 'payment.result.failed' })
    expect(status.parentElement?.textContent).toBe('payment.result.failed')
    expect(status.parentElement?.querySelector('svg')).toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
  })
  it('refreshes a completed balance profile once and clears terminal recovery', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify({ orderId: 7, amount: 20, payAmount: 20, qrCode: '', expiresAt: '2099-01-01', paymentType: 'alipay', payUrl: '', outTradeNo: 'trade', clientSecret: '', intentId: '', currency: 'CNY', countryCode: '', paymentEnv: '', orderType: 'balance', paymentMode: '', resumeToken: '', createdAt: 1 }))
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'COMPLETED', order_type: 'balance' } } as never)
    mount('/payment/result?order_id=7')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
  })
  it('uses public verification only after authenticated verification fails', async () => {
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValue(new Error('unauthorized'))
    vi.mocked(paymentAPI.verifyOrderPublic).mockResolvedValue({ data: { out_trade_no: 'trade', status: 'PAID', paid: true } } as never)
    mount('/payment/result?out_trade_no=trade&trade_status=SUCCESS')
    expect(await screen.findByText('payment.result.success')).toBeInTheDocument()
    expect(paymentAPI.verifyOrder).toHaveBeenCalledWith('trade')
    expect(paymentAPI.verifyOrderPublic).toHaveBeenCalledWith('trade')
    expect(refreshUser).not.toHaveBeenCalled()
  })
  it('retains recovery while the order is still pending', async () => {
    const snapshot = { orderId: 7, amount: 20, payAmount: 20, qrCode: '', expiresAt: '2099-01-01', paymentType: 'alipay', payUrl: '', outTradeNo: 'trade', clientSecret: '', intentId: '', currency: 'CNY', countryCode: '', paymentEnv: '', orderType: 'balance', paymentMode: '', resumeToken: '', createdAt: 1 }
    localStorage.setItem('payment.recovery.current', JSON.stringify(snapshot))
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'PENDING', order_type: 'balance' } } as never)
    const view = mount('/payment/result?order_id=7')
    expect(await screen.findByText('payment.result.processing')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).not.toBeNull()
    expect(paymentAPI.getOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByText('payment.result.success')).toBeNull()
    expect(screen.queryByText('payment.result.failed')).toBeNull()
    view.unmount()

    vi.clearAllMocks()
    localStorage.setItem('payment.recovery.current', JSON.stringify({ ...snapshot, orderId: 42, resumeToken: 'resume-42' }))
    vi.mocked(paymentAPI.resolveOrderPublicByResumeToken).mockResolvedValue({ data: { id: 42, status: 'PENDING', order_type: 'balance' } } as never)
    const resumed = mount('/payment/result?resume_token=resume-42&order_id=999&status=success')
    expect(await screen.findByText('payment.result.processing')).toBeInTheDocument()
    expect(paymentAPI.resolveOrderPublicByResumeToken).toHaveBeenCalledWith('resume-42')
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrder).not.toHaveBeenCalled()
    expect(paymentAPI.verifyOrderPublic).not.toHaveBeenCalled()
    expect(screen.queryByText('payment.result.success')).toBeNull()
    expect(screen.queryByText('payment.result.failed')).toBeNull()
    expect(localStorage.getItem('payment.recovery.current')).not.toBeNull()
    resumed.unmount()
  })
})
