import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PurchasePage from '../PurchasePage'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getCheckoutInfo: vi.fn(), createOrder: vi.fn(), getConfig: vi.fn() } }))
vi.mock('@/api/subscriptions', () => ({ getActiveSubscriptions: vi.fn().mockResolvedValue([]) }))
import { paymentAPI } from '@/api/payment'

// Success/failure/cancellation/side effects: valid recharge writes one order;
// rapid duplicate clicks cannot duplicate writes; cancelling a pending quote
// confirmation invalidates it and prevents any order write.
const checkout = {
  methods: { alipay: { currency: 'CNY', daily_limit: 0, daily_used: 0, daily_remaining: 0, single_min: 0, single_max: 0, fee_rate: 0, available: true } },
  global_min: 0, global_max: 0,
  plans: [{ id: 3, group_id: 9, group_platform: 'openai', name: 'Plan', description: '', price: 10, validity_days: 30, validity_unit: 'day', features: [], for_sale: true, sort_order: 1 }],
  balance_disabled: false, balance_recharge_multiplier: 1, subscription_usd_to_cny_rate: 0, recharge_fee_rate: 0, help_text: '', help_image_url: '', stripe_publishable_key: '',
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/purchase']}><PurchasePage /></MemoryRouter></QueryClientProvider>)
}
describe('PurchasePage order-write boundaries', () => {
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: checkout } as never)
    vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: { order_id: 7, amount: 20, pay_amount: 20, fee_rate: 0, expires_at: new Date(Date.now() + 600000).toISOString(), qr_code: 'qr', out_trade_no: 'trade', payment_mode: 'qrcode' } } as never)
  })

  it('does not write an order outside the provider amount bounds', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { alipay: { ...checkout.methods.alipay, single_min: 25, single_max: 50 } } } } as never)
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '20' } })
    const button = screen.getByTestId('recharge-checkout-action')
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
    expect(screen.queryByText('payment.qr.expiresIn')).not.toBeInTheDocument()
  })

  it('keeps the selected recharge amount and reports a rejected order without showing a payment QR', async () => {
    vi.mocked(paymentAPI.createOrder).mockRejectedValueOnce(new Error('payment provider unavailable'))
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    expect(await screen.findByRole('alert')).toHaveTextContent('payment provider unavailable')
    expect(paymentAPI.createOrder).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('payment.qr.expiresIn')).not.toBeInTheDocument()
    expect(screen.getByTestId('quick-amount-20')).toHaveAttribute('aria-pressed', 'true')
  })

  it('creates exactly one order under rapid duplicate checkout clicks', async () => {
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    const button = screen.getByTestId('recharge-checkout-action')
    fireEvent.click(button); fireEvent.click(button)
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledTimes(1))
    expect(paymentAPI.createOrder).toHaveBeenCalledWith(expect.objectContaining({ amount: 20, order_type: 'balance', payment_type: 'alipay' }))
    expect(await screen.findByText('payment.qr.expiresIn')).toBeInTheDocument()
  })

  it('does not create an order when confirmation is cancelled while the quote is pending', async () => {
    let resolve!: (value: { data: typeof checkout }) => void
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: checkout } as never).mockImplementationOnce(() => new Promise(done => { resolve = done }))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'payment.subscribeNow' }))
    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    resolve({ data: checkout })
    await waitFor(() => expect(screen.queryByTestId('subscription-checkout-action')).not.toBeInTheDocument())
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  })

  it('shows a quote error instead of writing when the confirmed plan changed', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: checkout } as never).mockResolvedValueOnce({ data: { ...checkout, plans: [{ ...checkout.plans[0], price: 11 }] } } as never)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'payment.subscribeNow' }))
    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    expect(await screen.findByText('billingRates.changed')).toBeInTheDocument()
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  })
})
