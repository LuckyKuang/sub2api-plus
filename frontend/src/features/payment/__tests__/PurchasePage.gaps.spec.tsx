import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PurchasePage from '../PurchasePage'
import { paymentAPI } from '@/api/payment'
import { getActiveSubscriptions } from '@/api/subscriptions'
import { useAppStore } from '@/stores/app'
import { useSubscriptionStore } from '@/stores/subscriptions'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getCheckoutInfo: vi.fn(), createOrder: vi.fn(), getConfig: vi.fn(), getOrder: vi.fn(), verifyOrder: vi.fn(), cancelOrder: vi.fn() } }))
vi.mock('@/api/subscriptions', () => ({ getActiveSubscriptions: vi.fn() }))
vi.mock('@/utils/device', async importOriginal => ({ ...await importOriginal<typeof import('@/utils/device')>(), isMobileDevice: () => false }))
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))

const alipay = { currency: 'CNY', daily_limit: 0, daily_used: 0, daily_remaining: 0, single_min: 0, single_max: 0, fee_rate: 0, available: true }
const plan = { id: 3, group_id: 9, group_platform: 'openai', name: 'Plan', description: 'desc', price: 10, validity_days: 30, validity_unit: 'day', features: [], for_sale: true, sort_order: 1 }
const checkout = {
  methods: { alipay },
  global_min: 0, global_max: 0,
  plans: [plan],
  balance_disabled: false, balance_recharge_multiplier: 1, subscription_usd_to_cny_rate: 0, recharge_fee_rate: 0, help_text: '', help_image_url: '', stripe_publishable_key: '',
}
const okOrder = { order_id: 7, amount: 20, pay_amount: 20, fee_rate: 0, expires_at: new Date(Date.now() + 600000).toISOString(), qr_code: 'qr', out_trade_no: 'trade', payment_mode: 'qrcode' }

function Location() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname + location.search}</output>
}
function mount(search = '/purchase') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><PurchasePage /><Location /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  useSubscriptionStore.setState({ activeSubscriptions: [], loaded: false, lastFetchedAt: null, loading: false })
  useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: true } as never })
  vi.mocked(getActiveSubscriptions).mockResolvedValue([])
  vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: checkout } as never)
  vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: okOrder } as never)
  vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'PENDING' } } as never)
  vi.mocked(paymentAPI.cancelOrder).mockResolvedValue({ data: {} } as never)
})

describe('PurchasePage empty states, active subscriptions and recovery', () => {
  it('renders unavailable billing, missing methods, no plans and active subscription details', async () => {
    useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: false } as never })
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, balance_disabled: true, plans: [] } } as never)
    const first = mount()
    expect(await screen.findByText('payment.billingUnavailable')).toBeInTheDocument()
    first.unmount()

    useSubscriptionStore.setState({ activeSubscriptions: [], loaded: false, lastFetchedAt: null, loading: false })
  useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: true } as never })
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, plans: [], methods: {} } } as never)
    const second = mount()
    expect(await screen.findByText('payment.noPlans')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'payment.tabTopUp' }))
    expect(await screen.findByText('payment.notAvailable')).toBeInTheDocument()
    second.unmount()

    const activeSubs = [
      { id: 1, group_id: 9, status: 'active', expires_at: new Date(Date.now() + 3 * 86400000).toISOString(), group: { id: 9, name: 'Team', platform: 'openai', rate_multiplier: 2, peak_rate_enabled: true, peak_start: '09:00', peak_end: '18:00', peak_rate_multiplier: 1.5, daily_limit_usd: 5, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null } },
      { id: 2, group_id: 10, status: 'active', expires_at: null, group: { id: 10, platform: 'anthropic', rate_multiplier: 1, daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null } },
    ]
    useSubscriptionStore.setState({ activeSubscriptions: [], loaded: false, lastFetchedAt: null, loading: false })
    vi.mocked(getActiveSubscriptions).mockResolvedValue(activeSubs as never)
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, plans: [plan] } } as never)
    mount()
    expect(await screen.findByText('Team')).toBeInTheDocument()
    expect(screen.getByText('payment.groupFallback')).toBeInTheDocument()
    expect(screen.getAllByText(/payment\.planCard\.unlimited/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('userSubscriptions.daysRemaining')).toBeInTheDocument()
    expect(screen.getByText('userSubscriptions.noExpiration')).toBeInTheDocument()
    expect(screen.getAllByText(/payment\.planCard\.peakRate/).length).toBeGreaterThanOrEqual(1)
  })

  it('clears recovery state when a restored payment is cancelled and returns to the previous tab', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify({
      orderId: 7, amount: 20, payAmount: 20, qrCode: 'qr', expiresAt: '2099-01-01T00:00:00Z', paymentType: 'alipay', payUrl: '', outTradeNo: 'trade',
      clientSecret: '', intentId: '', currency: 'CNY', countryCode: '', paymentEnv: '', orderType: 'balance', paymentMode: 'qrcode', resumeToken: 'tok', createdAt: 1,
    }))
    mount('/purchase?resume_token=tok')
    expect(await screen.findByText('payment.qr.scanAlipay')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'payment.qr.cancelOrder' }))
    await waitFor(() => expect(paymentAPI.cancelOrder).toHaveBeenCalledWith(7))
    expect(await screen.findByText('payment.qr.cancelled')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }))
    expect(await screen.findByRole('tab', { name: 'payment.tabTopUp' })).toBeInTheDocument()
  })
})

describe('PurchasePage provider launch routes and quote refresh', () => {
  it('opens Stripe and redirect payment windows for provider decisions', async () => {
    const popup = vi.spyOn(window, 'open').mockReturnValue({ closed: false } as never)
    vi.mocked(paymentAPI.createOrder).mockResolvedValueOnce({ data: { ...okOrder, client_secret: 'cs_1', resume_token: 'rt_1' } } as never)
    const first = mount()
    await screen.findByRole('tab', { name: 'payment.tabTopUp' })
    fireEvent.click(screen.getByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(await screen.findByTestId('quick-amount-20'))
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await waitFor(() => expect(popup).toHaveBeenCalledWith(expect.stringContaining('/payment/stripe?order_id=7&method=alipay&resume_token=rt_1'), 'paymentPopup', expect.any(String)))
    first.unmount()
    localStorage.clear()

    popup.mockClear()
    vi.mocked(paymentAPI.createOrder).mockResolvedValueOnce({ data: { ...okOrder, payment_mode: 'redirect', pay_url: 'https://pay.example/redirect' } } as never)
    const second = mount()
    await screen.findByRole('tab', { name: 'payment.tabTopUp' })
    fireEvent.click(screen.getByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(await screen.findByTestId('quick-amount-20'))
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await waitFor(() => expect(popup).toHaveBeenCalledWith('https://pay.example/redirect', 'paymentPopup', expect.any(String)))
    expect(second.getByTestId('location')).toHaveTextContent('/purchase')
  })

  it('refreshes quotes on focus and reports changed, missing and unchanged plans', async () => {
    const firstPlan = { ...plan, price: 10 }
    const secondPlan = { ...plan, price: 12 }
    vi.mocked(paymentAPI.getCheckoutInfo)
      .mockResolvedValueOnce({ data: { ...checkout, plans: [firstPlan] } } as never)
      .mockResolvedValueOnce({ data: { ...checkout, plans: [secondPlan] } } as never)
      .mockResolvedValueOnce({ data: { ...checkout, plans: [] } } as never)
      .mockResolvedValue({ data: { ...checkout, plans: [secondPlan] } } as never)
    mount('/purchase?tab=subscription')
    await screen.findByText('Plan')
    fireEvent.click(screen.getByRole('button', { name: 'payment.subscribeNow' }))
    expect(await screen.findByText('Plan')).toBeInTheDocument()
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('billingRates.changed')).toBeInTheDocument()

    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(3))
    expect(await screen.findByText('billingRates.unavailablePlan')).toBeInTheDocument()
    expect(await screen.findByText('payment.noPlans')).toBeInTheDocument()
  })
})
