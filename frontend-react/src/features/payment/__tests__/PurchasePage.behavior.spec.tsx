import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PurchasePage from '../PurchasePage'
import { paymentAPI } from '@/api/payment'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ isMobile: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getCheckoutInfo: vi.fn(), createOrder: vi.fn(), getConfig: vi.fn(), getOrder: vi.fn(), verifyOrder: vi.fn(), cancelOrder: vi.fn() } }))
vi.mock('@/api/subscriptions', () => ({ getActiveSubscriptions: vi.fn().mockResolvedValue([]) }))
vi.mock('@/utils/device', async importOriginal => ({ ...await importOriginal<typeof import('@/utils/device')>(), isMobileDevice: mocks.isMobile }))
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))

// Requirement: checkout computes quotes and fees from server limits, restores
// only valid recovery/resume routes, routes each provider decision to exactly
// one destination, never writes duplicate orders, and reports gateway errors
// with the correct user/admin guidance.
const alipay = { currency: 'CNY', daily_limit: 0, daily_used: 0, daily_remaining: 0, single_min: 0, single_max: 0, fee_rate: 0, available: true }
const checkout = {
  methods: { alipay },
  global_min: 0, global_max: 0,
  plans: [{ id: 3, group_id: 9, group_platform: 'openai', name: 'Plan', description: 'desc', price: 10, validity_days: 30, validity_unit: 'day', features: [], for_sale: true, sort_order: 1 }],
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

let toast: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  mocks.isMobile.mockReturnValue(false)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: true } as never })
  toast = vi.spyOn(useAppStore.getState(), 'showToast')
  vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: checkout } as never)
  vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: okOrder } as never)
  vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'PENDING' } } as never)

})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  Reflect.deleteProperty(window, 'WeixinJSBridge')
})

async function openRecharge() {
  mount()
  fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
  await screen.findByTestId('recharge-checkout-action-card')
  fireEvent.click(screen.getByTestId('quick-amount-20'))
}

describe('PurchasePage loading, errors and order error mapping', () => {
  it('shows a loading shell until checkout resolves and reports a failed checkout load', async () => {
    let resolve!: (value: { data: typeof checkout }) => void
    vi.mocked(paymentAPI.getCheckoutInfo).mockReturnValueOnce(new Promise(done => { resolve = done }) as never)
    const first = mount()
    expect(first.container.querySelector('.animate-spin')).toBeInTheDocument()
    await act(async () => resolve({ data: checkout }))
    expect(await screen.findByRole('tab', { name: 'payment.tabSubscribe' })).toBeInTheDocument()
    first.unmount()

    toast.mockClear()
    vi.mocked(paymentAPI.getCheckoutInfo).mockRejectedValueOnce(new Error('checkout offline'))
    mount()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'checkout offline'))
  })

  it('reports unhandled provider results and policy/pending/cancel-rate error codes', async () => {
    vi.mocked(paymentAPI.createOrder).mockResolvedValueOnce({ data: {} } as never)
    await openRecharge()
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    expect(await screen.findByRole('alert')).toHaveTextContent('payment.notAvailable')
    expect(screen.queryByText('payment.qr.scanAlipay')).not.toBeInTheDocument()

    for (const [reason, expected] of [['BILLING_POLICY_CHANGED', 'billingRates.changed'], ['TOO_MANY_PENDING', 'payment.errors.tooManyPending'], ['CANCEL_RATE_LIMITED', 'payment.errors.cancelRateLimited']] as const) {
      vi.mocked(paymentAPI.createOrder).mockRejectedValueOnce({ reason, metadata: { max: 3 } })
      fireEvent.click(screen.getByTestId('recharge-checkout-action'))
      expect(await screen.findByRole('alert')).toHaveTextContent(expected)
    }
  })

  it('maps WeChat gateway errors to the scenario message and hint in alert and toast', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { ...checkout.methods, wxpay: { ...alipay } } } } as never)
    vi.mocked(paymentAPI.createOrder).mockRejectedValueOnce({ reason: 'WECHAT_PAYMENT_MP_NOT_CONFIGURED' })
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByRole('button', { name: /payment\.methods\.wxpay/ }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    toast.mockClear()
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('payment.errors.wechatPaymentMpNotConfigured')
    expect(alert).toHaveTextContent('payment.errors.wechatScanOnDesktopHint')
    expect(toast).toHaveBeenCalledWith('error', 'payment.errors.wechatPaymentMpNotConfigured payment.errors.wechatScanOnDesktopHint')
  })
})

describe('PurchasePage recharge quotes, help and redeem shop', () => {
  it('renders bonus notice/help/redeem links, discount and fee rows, and amount boundaries', async () => {
    const rich = {
      ...checkout,
      methods: { alipay: { ...alipay, single_min: 20, single_max: 1000, fee_rate: 1 } },
      balance_recharge_multiplier: 2,
      recharge_fee_rate: 2,
      recharge_bonus_tiers: [{ min_amount: 100, bonus_percent: 20 }],
      recharge_bonus_mode: 'discount',
      recharge_bonus_notice: '**Promo** campaign',
      help_text: 'Need **help**',
      help_image_url: 'https://img.example/help.png',
      redeem_purchase_enabled: true,
      redeem_purchase_mode: 'iframe',
      redeem_purchase_url: 'https://shop.example',
    }
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: rich } as never)
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    expect(await screen.findByTestId('recharge-bonus-notice')).toHaveTextContent('Promo campaign')
    const helpImage = document.querySelector('img[src="https://img.example/help.png"]') as HTMLImageElement
    expect(helpImage).toBeTruthy()
    fireEvent.click(helpImage)
    expect(document.querySelectorAll('img[src="https://img.example/help.png"]').length).toBeGreaterThan(1)
    fireEvent.click(document.querySelector('.surface-overlay') as HTMLElement)
    expect(screen.getByRole('link', { name: 'featureExtensions.purchaseButton' })).toHaveAttribute('href', '/purchase/redeem-shop')
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '10' } })
    expect(screen.getByText('payment.amountNoMethod')).toBeInTheDocument()
    expect(screen.getByTestId('recharge-checkout-action')).toBeDisabled()
    fireEvent.click(screen.getByTestId('quick-amount-100'))
    expect(await screen.findByTestId('recharge-discount-row')).toBeInTheDocument()
    expect(screen.queryByTestId('recharge-bonus-row')).not.toBeInTheDocument()
    expect(screen.getByTestId('recharge-credited-row')).toBeInTheDocument()
    expect(screen.getByText(/payment\.fee \(2%\)/)).toBeInTheDocument()
    expect(screen.getByText('payment.actualPay')).toBeInTheDocument()
    expect(screen.getByTestId('recharge-checkout-action')).toBeEnabled()
  })

  it('uses an external redeem-shop link for new-tab mode', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, redeem_purchase_enabled: true, redeem_purchase_mode: 'new_tab', redeem_purchase_url: 'https://shop.example/open' } } as never)
    mount()
    const link = await screen.findByRole('link', { name: 'featureExtensions.purchaseButton' })
    expect(link).toHaveAttribute('href', 'https://shop.example/open')
    expect(link).toHaveAttribute('target', '_blank')
  })
})

describe('PurchasePage subscription confirmation and renewal modal', () => {
  const basePlan = { ...checkout.plans[0], price: 80, original_price: 100, currency: 'USD', validity_days: 1, validity_unit: 'month', description: 'Plan description', group_platform: 'antigravity', rate_multiplier: 2, peak_rate_enabled: true, peak_start: '14:00', peak_end: '18:00', peak_rate_multiplier: 1.5, daily_limit_usd: 5, weekly_limit_usd: 20, monthly_limit_usd: 80, five_hour_limit_usd: 2 }
  const unlimitedPlan = { ...basePlan, id: 4, name: 'Unlimited plan', daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null, description: '', original_price: 0, peak_rate_enabled: false }

  it('confirms a selected plan with fee rows, rate/limits and cancel returns to the plan list', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [basePlan], recharge_fee_rate: 2, methods: { alipay: { ...alipay, fee_rate: 2 } } } } as never)
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabSubscribe' }))
    fireEvent.click(screen.getByRole('button', { name: 'payment.subscribeNow' }))
    expect(screen.getByText('Plan')).toBeInTheDocument()
    expect(screen.getByText('Plan description')).toBeInTheDocument()
    expect(screen.getByText('14:00-18:00 ×1.5 (UTC+08:00)')).toBeInTheDocument()
    expect(screen.getByText('payment.planCard.dailyLimit')).toBeInTheDocument()
    expect(screen.getByText('payment.planCard.fiveHourLimit')).toBeInTheDocument()
    expect(screen.getByText('payment.fee (2%)')).toBeInTheDocument()
    expect(screen.getByTestId('subscription-checkout-action')).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(screen.getByRole('button', { name: 'payment.subscribeNow' })).toBeInTheDocument()
  })

  it('opens the renewal selection modal for a shared group, selects a plan and supports overlay close', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [basePlan, unlimitedPlan] } } as never)
    const view = mount('/purchase?tab=subscription&group=9')
    const modal = await screen.findByText('payment.selectPlan')
    expect(modal).toBeInTheDocument()
    const overlay = document.querySelector('.surface-overlay') as HTMLElement
    fireEvent.click(within(overlay).getAllByRole('button', { name: 'payment.subscribeNow' })[1])
    expect(await screen.findByText('Unlimited plan')).toBeInTheDocument()
    expect(screen.getByText('payment.planCard.unlimited')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'payment.subscribeNow' })[0])
    expect(screen.getByText('Plan description')).toBeInTheDocument()
    view.unmount()

    const second = mount('/purchase?tab=subscription&group=9')
    await screen.findByText('payment.selectPlan')
    fireEvent.click(document.querySelector('.surface-overlay') as HTMLElement)
    await waitFor(() => expect(screen.queryByText('payment.selectPlan')).not.toBeInTheDocument())
    expect(second.getByTestId('location')).toHaveTextContent('/purchase')
  })
})

describe('PurchasePage mobile fallback, WeChat resume and JSAPI', () => {
  it('falls back to desktop QR once for mobile WeChat gateway errors', async () => {
    mocks.isMobile.mockReturnValue(true)
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { wxpay: { ...alipay } } } } as never)
    vi.mocked(paymentAPI.createOrder).mockRejectedValueOnce({ reason: 'PAYMENT_GATEWAY_ERROR' }).mockResolvedValueOnce({ data: okOrder } as never)
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledTimes(2))
    expect(paymentAPI.createOrder.mock.calls[1][0]).toMatchObject({ payment_type: 'wxpay', is_mobile: false })
    expect(toast).toHaveBeenCalledWith('warning', 'payment.errors.mobilePaymentFallbackToQr')
    expect(await screen.findByText('payment.qr.scanWxpay')).toBeInTheDocument()
  })

  it('restores a matching recovery snapshot and removes invalid ones', async () => {
    localStorage.setItem('payment.recovery.current', JSON.stringify({ orderId: 7, amount: 20, payAmount: 20, qrCode: 'qr', expiresAt: '2099-01-01T00:00:00Z', paymentType: 'alipay', payUrl: '', outTradeNo: 'trade', clientSecret: '', intentId: '', currency: 'CNY', countryCode: '', paymentEnv: '', orderType: 'balance', paymentMode: 'qrcode', resumeToken: 'tok', createdAt: 1 }))
    const first = mount('/purchase?resume_token=tok')
    expect(await screen.findByText('payment.qr.scanAlipay')).toBeInTheDocument()
    expect(localStorage.getItem('payment.recovery.current')).not.toBeNull()
    first.unmount()

    localStorage.setItem('payment.recovery.current', '{broken')
    mount('/purchase')
    await waitFor(() => expect(screen.getByRole('tab', { name: 'payment.tabSubscribe' })).toBeInTheDocument())
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
  })

  it('strips WeChat resume query fields and creates the resume order with its token', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { wxpay: { ...alipay } }, plans: [] } } as never)
    mount('/purchase?wechat_resume=1&wechat_resume_token=signed&payment_type=wxpay&order_type=balance&tab=recharge')
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledTimes(1))
    expect(paymentAPI.createOrder.mock.calls[0][0]).toMatchObject({ amount: 0, payment_type: 'wxpay', order_type: 'balance', wechat_resume_token: 'signed', is_mobile: false })
    await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('wechat_resume'))
    expect(await screen.findByText('payment.qr.scanWxpay')).toBeInTheDocument()
  })

  it('creates legacy openid resume orders with the parsed amount', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { wxpay: { ...alipay } }, plans: [basePlanForResume()] } } as never)
    mount('/purchase?wechat_resume=1&openid=open&payment_type=wxpay&order_type=subscription&plan_id=3&amount=bad')
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledTimes(1))
    expect(paymentAPI.createOrder.mock.calls[0][0]).toMatchObject({ payment_type: 'wxpay', order_type: 'subscription', plan_id: 3, openid: 'open' })
  })

  it('handles WeChat JSAPI success and cancellation without duplicate writes', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { wxpay: { ...alipay } } } } as never)
    vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: { ...okOrder, result_type: 'jsapi_ready', jsapi: { appId: 'app' } } } as never)
    const invoke = vi.fn((_action: string, _payload: unknown, callback: (result: object) => void) => callback({ err_msg: 'get_brand_wcpay_request:ok' }))
    Object.defineProperty(window, 'WeixinJSBridge', { configurable: true, value: { invoke } })
    const first = mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('getBrandWCPayRequest', expect.any(Object), expect.any(Function)))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?'))
    first.unmount()

    invoke.mockImplementation((_action, _payload, callback) => callback({ err_msg: 'get_brand_wcpay_request:cancel' }))
    const second = mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('info', 'payment.qr.cancelled'))
    expect(second.getByTestId('location')).toHaveTextContent('/purchase')
    expect(paymentAPI.createOrder).toHaveBeenCalledTimes(2)
  })

  it('reports JSAPI gateway failures with the scenario hint after the bridge timeout', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, methods: { wxpay: { ...alipay } } } } as never)
    vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: { ...okOrder, result_type: 'jsapi_ready', jsapi: { appId: 'app' } } } as never)
    mount()
    fireEvent.click(await screen.findByRole('tab', { name: 'payment.tabTopUp' }))
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('recharge-checkout-action'))
    await act(async () => { await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    vi.useRealTimers()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('payment.errors.wechatJsapiUnavailable')
    expect(alert).toHaveTextContent('payment.errors.wechatOpenInWeChatHint')
  })
})

function basePlanForResume() {
  return { id: 3, group_id: 9, group_platform: 'openai', name: 'Plan', description: '', price: 25, validity_days: 30, validity_unit: 'day', features: [], for_sale: true, sort_order: 1 }
}
