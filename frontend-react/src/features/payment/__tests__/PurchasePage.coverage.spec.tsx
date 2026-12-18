import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PurchasePage from '../PurchasePage'
import { paymentAPI } from '@/api/payment'
import { getActiveSubscriptions } from '@/api/subscriptions'
import { useAppStore } from '@/stores/app'
import { useSubscriptionStore } from '@/stores/subscriptions'

const auth = vi.hoisted(() => ({ refreshUser: vi.fn(), user: { id: 1, username: 'tester', balance: 25 } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getCheckoutInfo: vi.fn(), createOrder: vi.fn(), getConfig: vi.fn(), getOrder: vi.fn(), verifyOrder: vi.fn(), cancelOrder: vi.fn() } }))
vi.mock('@/api/subscriptions', () => ({ getActiveSubscriptions: vi.fn() }))
vi.mock('@/stores/auth', () => {
  const state = { user: auth.user, refreshUser: auth.refreshUser }
  const useAuthStore = (selector: (value: typeof state) => unknown) => selector(state)
  Object.assign(useAuthStore, { getState: () => state })
  return { useAuthStore }
})
vi.mock('@/utils/device', async importOriginal => ({ ...await importOriginal<typeof import('@/utils/device')>(), isMobileDevice: () => false }))
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))

const alipay = { currency: 'CNY', daily_limit: 0, daily_used: 0, daily_remaining: 0, single_min: 0, single_max: 0, fee_rate: 0, available: true }
const plan = { id: 3, group_id: 9, group_platform: 'openai', name: 'Plan', description: 'desc', price: 10, validity_days: 30, validity_unit: 'day', features: [], for_sale: true, sort_order: 1 }
const checkout = {
  methods: { alipay },
  global_min: 0, global_max: 0, plans: [plan],
  balance_disabled: false, balance_recharge_multiplier: 1, subscription_usd_to_cny_rate: 0, recharge_fee_rate: 0,
  help_text: '', help_image_url: '', stripe_publishable_key: '',
}
const okOrder = { order_id: 7, amount: 20, pay_amount: 20, fee_rate: 0, expires_at: new Date(Date.now() + 600000).toISOString(), qr_code: 'qr', out_trade_no: 'trade', payment_mode: 'qrcode', resume_token: 'rt' }

function Location() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname + location.search}</output>
}
function mount(search = '/purchase') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><PurchasePage /><Location /></MemoryRouter></QueryClientProvider>)
}
async function openRecharge() {
  mount()
  fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
  await screen.findByTestId('recharge-checkout-action-card')
  fireEvent.click(screen.getByTestId('quick-amount-20'))
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.mocked(paymentAPI.getCheckoutInfo).mockReset()
  vi.mocked(paymentAPI.createOrder).mockReset()
  vi.mocked(paymentAPI.getOrder).mockReset()
  vi.mocked(paymentAPI.cancelOrder).mockReset()
  vi.mocked(getActiveSubscriptions).mockReset()
  auth.refreshUser.mockReset()
  auth.refreshUser.mockResolvedValue(undefined)
  useSubscriptionStore.setState({ activeSubscriptions: [], loaded: false, lastFetchedAt: null, loading: false })
  useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: true } as never })
  vi.mocked(getActiveSubscriptions).mockResolvedValue([])
  vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: checkout } as never)
  vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: okOrder } as never)
  vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'PENDING' } } as never)
  vi.mocked(paymentAPI.cancelOrder).mockResolvedValue({ data: {} } as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'WeixinJSBridge')
})

describe('PurchasePage coverage', () => {
  it('settles a paid order, refreshes dependent state and navigates to the result route', async () => {
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'COMPLETED', out_trade_no: 'trade', amount: 20, pay_amount: 20, currency: 'CNY' } } as never)
    await openRecharge()
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('payment.qr.scanAlipay')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    vi.useRealTimers()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?order_id=7&out_trade_no=trade&resume_token=rt'))
    expect(auth.refreshUser).toHaveBeenCalledTimes(1)
    expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(2)
    expect(getActiveSubscriptions).toHaveBeenCalled()
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()

    const confirm = await screen.findByRole('button', { name: 'common.confirm' })
    fireEvent.click(confirm)
    expect(await screen.findByTestId('recharge-checkout-action-card')).toBeInTheDocument()
  })

  it('clears recovery and returns to recharge when the order expires before polling', async () => {
    vi.mocked(paymentAPI.createOrder).mockResolvedValueOnce({ data: { ...okOrder, expires_at: new Date(Date.now() - 1000).toISOString() } } as never)
    await openRecharge()
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    expect(await screen.findByText('payment.qr.expired')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }))
    expect(await screen.findByTestId('recharge-checkout-action-card')).toBeInTheDocument()
  })

  it('rejects subscription confirmation when the plan disappears, refresh fails or the method becomes unavailable', async () => {
    const scenarios: Array<{ refresh: () => void; error: string }> = [
      { refresh: () => { vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, plans: [] } } as never) }, error: 'billingRates.unavailablePlan' },
      { refresh: () => { vi.mocked(paymentAPI.getCheckoutInfo).mockRejectedValueOnce(new Error('offline')) }, error: 'billingRates.refreshFailed' },
      { refresh: () => { vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, methods: { alipay: { ...alipay, available: false } } } } as never) }, error: 'billingRates.changed' },
    ]
    for (const scenario of scenarios) {
      vi.mocked(paymentAPI.getCheckoutInfo).mockReset()
      vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: checkout } as never)
      scenario.refresh()
      paymentAPI.createOrder.mockClear()
      const view = mount('/purchase?tab=subscription')
      fireEvent.click(await screen.findByRole('button', { name: 'payment.subscribeNow' }))
      fireEvent.click(screen.getByTestId('subscription-checkout-action'))
      expect(await screen.findByText(scenario.error)).toBeInTheDocument()
      expect(paymentAPI.createOrder).not.toHaveBeenCalled()
      view.unmount()
    }
  })

  it('waits for a late WeChat bridge ready event and resumes JSAPI payment', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { wxpay: { ...alipay } } } } as never)
    vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: { ...okOrder, result_type: 'jsapi_ready', jsapi: { appId: 'app' } } } as never)
    const invoke = vi.fn((_action: string, _payload: unknown, callback: (result: object) => void) => callback({ err_msg: 'get_brand_wcpay_request:ok' }))
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalled())
    await act(async () => {
      Object.defineProperty(window, 'WeixinJSBridge', { configurable: true, value: { invoke } })
      document.dispatchEvent(new Event('WeixinJSBridgeReady'))
    })
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('getBrandWCPayRequest', expect.any(Object), expect.any(Function)))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?order_id=7'))
  })

  it('closes the renewal plan modal with its close button', async () => {
    const renewalCheckout = { ...checkout, plans: [plan, { ...plan, id: 4, name: 'Second plan' }] }
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: renewalCheckout } as never)
    mount('/purchase?tab=subscription&group=9')
    expect(await screen.findByText('payment.selectPlan')).toBeInTheDocument()
    const modal = screen.getByText('payment.selectPlan').closest('.glass-surface')!
    fireEvent.click(modal.querySelector('button.absolute')!)
    await waitFor(() => expect(screen.queryByText('payment.selectPlan')).not.toBeInTheDocument())
  })
})
