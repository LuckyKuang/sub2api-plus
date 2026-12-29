import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PurchasePage from '../PurchasePage'
import { paymentAPI } from '@/api/payment'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { formatPaymentAmount } from '../paymentUtils'

const mocks = vi.hoisted(() => ({ isMobile: vi.fn() }))
const i18n = vi.hoisted(() => ({ t: vi.fn((key: string, _params?: Record<string, unknown>) => key) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: i18n.t, i18n: { language: 'en' } }) }))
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

const confirmPlan = (overrides: Record<string, unknown> = {}) => ({
  ...checkout.plans[0], name: 'Starter', description: '', price: 128, original_price: 0,
  validity_days: 30, validity_unit: 'day', group_name: 'OpenAI', ...overrides,
})

function confirmData(options: { checkout?: Record<string, unknown>; plan?: Record<string, unknown>; method?: Record<string, unknown> } = {}) {
  return {
    ...checkout,
    ...(options.checkout || {}),
    plans: [confirmPlan(options.plan)],
    methods: { alipay: { ...alipay, ...(options.method || {}) } },
  }
}

async function mountConfirm(options: Parameters<typeof confirmData>[0] = {}) {
  const data = confirmData(options)
  vi.mocked(paymentAPI.getCheckoutInfo).mockReset().mockResolvedValue({ data } as never)
  vi.mocked(paymentAPI.createOrder).mockReset().mockResolvedValue({ data: okOrder } as never)
  const view = mount('/purchase?tab=subscription&group=9')
  await screen.findByTestId('subscription-checkout-action')
  return { view, data }
}

async function mountPlanList(planCount: number) {
  const plans = Array.from({ length: planCount }, (_, index) => confirmPlan({ id: index + 1, name: `Plan ${index + 1}`, price: 10 + index, sort_order: index }))
  vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans } } as never)
  const view = mount('/purchase?tab=subscription')
  await screen.findByText('Plan 1')
  return view
}

describe('PurchasePage legacy help and plan grid parity', () => {
  it('renders headings, emphasis, links, and lists in payment help without starting checkout', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: {
      ...checkout, plans: [], methods: {}, help_text: '## Recharge help\n\n**Read first**\n\n- [Contact support](https://example.com/help)',
    } } as never)
    mount()
    const help = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('.markdown-body')
      expect(element).not.toBeNull()
      return element!
    })
    expect(help.querySelector('h2')).toHaveTextContent('Recharge help')
    expect(help.querySelector('strong')).toHaveTextContent('Read first')
    expect(help.querySelector('li a')).toHaveAttribute('href', 'https://example.com/help')
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  })

  it('keeps plain-text soft line breaks and the separate help image preview', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: {
      ...checkout, plans: [], methods: {}, help_text: 'First line\nSecond line', help_image_url: 'https://example.com/help.png',
    } } as never)
    mount()
    const help = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('.markdown-body')
      expect(element).not.toBeNull()
      return element!
    })
    expect(help.querySelector('p')?.textContent).toBe('First line\nSecond line')
    expect(help.querySelector('br')).toBeNull()
    const helpImage = document.querySelector('img[src="https://example.com/help.png"]') as HTMLImageElement
    fireEvent.click(helpImage)
    expect(document.querySelectorAll('img[src="https://example.com/help.png"]')).toHaveLength(2)
    fireEvent.click(document.querySelector('.surface-overlay') as HTMLElement)
    expect(document.querySelectorAll('img[src="https://example.com/help.png"]')).toHaveLength(1)
  })

  it('keeps image-only help without an empty Markdown container', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: {
      ...checkout, plans: [], methods: {}, help_text: '', help_image_url: 'https://example.com/help.png',
    } } as never)
    mount()
    const image = await waitFor(() => {
      const element = document.querySelector('img[src="https://example.com/help.png"]')
      expect(element).not.toBeNull()
      return element!
    })
    expect(image).toBeTruthy()
    expect(document.querySelector('.markdown-body')).toBeNull()
  })

  it.each([1, 3, 4, 8])('keeps all %i plans in a four-column desktop catalog with natural mobile rows', async (planCount) => {
    await mountPlanList(planCount)
    const grid = document.querySelector('.payment-plan-grid') as HTMLElement
    expect(grid).toBeTruthy()
    expect(Array.from(grid.classList)).toEqual(expect.arrayContaining(['grid', 'grid-cols-1', 'sm:grid-cols-2', 'lg:grid-cols-4']))
    const cards = grid.querySelectorAll('.subscription-plan-card')
    expect(cards).toHaveLength(planCount)
    expect(Array.from(cards).every(card => card.classList.contains('subscription-plan-catalog'))).toBe(true)
  })

  it('uses the selected payment method currency in both locale templates', async () => {
    i18n.t.mockClear()
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: {
      ...checkout, balance_recharge_multiplier: 0.5,
      methods: { stripe: { ...alipay, currency: 'USD' } },
      plans: [],
    } } as never)
    mount('/purchase?tab=recharge')
    await screen.findByTestId('quick-amount-10')
    fireEvent.click(screen.getByTestId('quick-amount-10'))
    await waitFor(() => expect(i18n.t).toHaveBeenCalledWith('payment.rechargeRatePreview', { currency: 'USD', usd: '0.50' }))
  })
})

describe('PurchasePage legacy subscription confirmation parity', () => {
  it('does not create an order after leaving during subscription quote refresh', async () => {
    const { view } = await mountConfirm()
    let resolveQuote!: (value: { data: typeof checkout }) => void
    vi.mocked(paymentAPI.getCheckoutInfo).mockReturnValueOnce(new Promise(resolve => { resolveQuote = resolve }) as never)
    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    await waitFor(() => expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(2))
    view.unmount()
    resolveQuote({ data: confirmData() as never })
    await act(async () => { await Promise.resolve() })
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  })

  it('ignores a cancelled quote failure after the same plan is reselected', async () => {
    await mountConfirm()
    let rejectQuote!: (error: Error) => void
    vi.mocked(paymentAPI.getCheckoutInfo).mockReturnValueOnce(new Promise((_resolve, reject) => { rejectQuote = reject }) as never)
    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    fireEvent.click(await screen.findByRole('button', { name: 'payment.subscribeNow' }))
    await screen.findByTestId('subscription-checkout-action')
    rejectQuote(new Error('stale quote request failed'))
    await act(async () => { await Promise.resolve() })
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the newer checkout quote when an earlier background refresh arrives after confirmation', async () => {
    const catalogModel = { offer_key: 'm', name: 'gpt', platform: 'openai', billing_unit: 'token', billing_mode: 'token', price_status: 'resolved', source: { name: 's', description: '' }, pricing: null, rate_quote: null }
    const catalog2 = { policy_version: 2, as_of: '2026-10-26T12:00:00Z', models: [catalogModel], platforms: ['openai'], rate_min: 1, rate_max: 2 }
    const catalog3 = { ...catalog2, policy_version: 3, rate_max: 4 }
    const initial = confirmData({ plan: { model_catalog: catalog2 } })
    const current = confirmData({ plan: { model_catalog: catalog3 } })
    vi.mocked(paymentAPI.getCheckoutInfo).mockReset().mockResolvedValue({ data: initial } as never)
    vi.mocked(paymentAPI.createOrder).mockReset().mockResolvedValue({ data: okOrder } as never)
    mount('/purchase?tab=subscription&group=9')
    await screen.findByTestId('subscription-checkout-action')
    expect(document.body.textContent).toContain('×1–×2')

    let resolveOldRefresh!: (value: { data: typeof checkout }) => void
    vi.mocked(paymentAPI.getCheckoutInfo)
      .mockReturnValueOnce(new Promise(resolve => { resolveOldRefresh = resolve }) as never)
      .mockResolvedValue({ data: current } as never)
    act(() => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    await waitFor(() => expect(screen.getByText('billingRates.changed')).toBeInTheDocument())
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('×1–×4')

    resolveOldRefresh({ data: initial })
    await act(async () => { await Promise.resolve() })
    expect(document.body.textContent).toContain('×1–×4')
    expect(document.body.textContent).not.toContain('×1–×2')

    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: current } as never)
    vi.mocked(paymentAPI.createOrder).mockRejectedValueOnce(new Error('test order stop'))
    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      plan_id: 3, expected_billing_policy_version: 3,
    })))
  })

  it('waits for the initial checkout before starting a background quote refresh', async () => {
    let resolveInitial!: (value: { data: typeof checkout }) => void
    vi.mocked(paymentAPI.getCheckoutInfo).mockReset()
      .mockReturnValueOnce(new Promise(resolve => { resolveInitial = resolve }) as never)
      .mockResolvedValue({ data: confirmData() } as never)
    mount('/purchase?tab=subscription')
    act(() => { window.dispatchEvent(new Event('focus')) })
    await act(async () => { await Promise.resolve() })
    expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(1)
    resolveInitial({ data: confirmData() as never })
    await screen.findByText('Starter')
    act(() => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(2))
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  })

  it('does not place an order when the plan refresh fails or the plan was removed', async () => {
    await mountConfirm()
    vi.mocked(paymentAPI.getCheckoutInfo).mockRejectedValueOnce(new Error('unavailable'))
    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    expect(await screen.findByText('billingRates.refreshFailed')).toBeInTheDocument()
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()

    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, plans: [] } } as never)
    fireEvent.click(screen.getByTestId('subscription-checkout-action'))
    expect(await screen.findByText('billingRates.unavailablePlan')).toBeInTheDocument()
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
    expect(screen.queryByTestId('subscription-checkout-action')).not.toBeInTheDocument()
  })

  it('shows converted CNY pay amount using the subscription rate, not the balance multiplier', async () => {
    await mountConfirm({
      checkout: { balance_recharge_multiplier: 0.14, subscription_usd_to_cny_rate: 7.15 },
      method: { currency: 'CNY' },
      plan: { price: 9.99, original_price: 12.99 },
    })
    const convertedPrice = formatPaymentAmount(71.43, 'CNY', 'en')
    const convertedOriginal = formatPaymentAmount(92.88, 'CNY', 'en')
    expect(document.body.textContent).toContain(convertedPrice)
    expect(document.body.textContent).toContain(convertedOriginal)
    expect(document.body.textContent).not.toContain(formatPaymentAmount(9.99, 'CNY', 'en'))
    expect(document.body.textContent).not.toContain(formatPaymentAmount(71.36, 'CNY', 'en'))
    expect(screen.getByTestId('subscription-checkout-action')).toHaveTextContent(convertedPrice)
  })

  it('keeps plan price when the subscription rate is not configured or payment currency is not CNY', async () => {
    const cny = await mountConfirm({
      checkout: { balance_recharge_multiplier: 0.14, subscription_usd_to_cny_rate: 0 },
      method: { currency: 'CNY' },
      plan: { price: 7.99 },
    })
    expect(document.body.textContent).toContain(formatPaymentAmount(7.99, 'CNY', 'en'))
    expect(document.body.textContent).not.toContain(formatPaymentAmount(57.07, 'CNY', 'en'))
    expect(document.body.textContent).not.toContain(formatPaymentAmount(57.13, 'CNY', 'en'))
    cny.view.unmount()

    await mountConfirm({
      checkout: { subscription_usd_to_cny_rate: 7.15 },
      method: { currency: 'USD' },
      plan: { price: 7.99, original_price: 9.99 },
    })
    expect(document.body.textContent).toContain(formatPaymentAmount(7.99, 'USD', 'en'))
    expect(document.body.textContent).toContain(formatPaymentAmount(9.99, 'USD', 'en'))
  })

  it('adds fee rate after CNY rate conversion to match backend pay_amount', async () => {
    await mountConfirm({
      checkout: { subscription_usd_to_cny_rate: 7.15, recharge_fee_rate: 2.5 },
      method: { currency: 'CNY' },
      plan: { price: 9.99 },
    })
    const convertedPrice = formatPaymentAmount(71.43, 'CNY', 'en')
    const fee = formatPaymentAmount(1.79, 'CNY', 'en')
    const total = formatPaymentAmount(73.22, 'CNY', 'en')
    expect(document.body.textContent).toContain(convertedPrice)
    expect(document.body.textContent).toContain(fee)
    expect(document.body.textContent).toContain(total)
    expect(screen.getByTestId('subscription-checkout-action')).toHaveTextContent(total)
  })
})

describe('PurchasePage legacy recovery, JSAPI and checkout tabs parity', () => {
  it('restores a custom EasyPay method as the selected payment method', async () => {
    vi.mocked(paymentAPI.cancelOrder).mockResolvedValue({ data: {} } as never)
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: {
      ...checkout,
      methods: {
        wxpay: { ...alipay },
        ldc: { ...alipay, display_name: 'LDC Pay' },
      },
    } } as never)
    localStorage.setItem('payment.recovery.current', JSON.stringify({
      orderId: 888, amount: 66, qrCode: 'ldc-qr', expiresAt: '2099-01-01T00:10:00.000Z', paymentType: 'ldc',
      payUrl: 'https://pay.example.com/ldc', outTradeNo: 'sub2_ldc_888', clientSecret: '', intentId: '', currency: '',
      countryCode: '', paymentEnv: '', payAmount: 66, orderType: 'balance', paymentMode: 'popup', resumeToken: '', createdAt: Date.now(),
    }))
    mount('/purchase')
    const cancel = await screen.findByRole('button', { name: 'payment.qr.cancelOrder' })
    fireEvent.click(cancel)
    await waitFor(() => expect(paymentAPI.cancelOrder).toHaveBeenCalledWith(888))
    fireEvent.click(await screen.findByRole('button', { name: 'common.confirm' }))
    const method = await screen.findByTitle('LDC Pay')
    expect(method).toHaveAttribute('aria-pressed', 'true')
  })

  it('clears a stale recovery snapshot before handling wechat resume callback params', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [], methods: {} } } as never)
    vi.mocked(paymentAPI.createOrder).mockRejectedValueOnce(new Error('resume failed'))
    localStorage.setItem('payment.recovery.current', JSON.stringify({
      orderId: 999, amount: 66, qrCode: 'stale-qr', expiresAt: '2099-01-01T00:10:00.000Z', paymentType: 'alipay',
      payUrl: 'https://pay.example.com/stale', outTradeNo: 'stale-out-trade-no', clientSecret: '', intentId: '', currency: '',
      countryCode: '', paymentEnv: '', payAmount: 66, orderType: 'balance', paymentMode: 'popup', resumeToken: '', createdAt: Date.UTC(2099, 0, 1),
    }))
    mount('/purchase?wechat_resume=1&wechat_resume_token=resume-token-123')
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledWith(expect.objectContaining({
      wechat_resume_token: 'resume-token-123',
    })))
    expect(await screen.findByRole('alert')).toHaveTextContent('resume failed')
    expect(toast).toHaveBeenCalledWith('error', 'resume failed')
    expect(screen.getByTestId('location')).not.toHaveTextContent('wechat_resume')
    expect(localStorage.getItem('payment.recovery.current')).toBeNull()
  })

  it('shows subscription on the left and recharge on the right', async () => {
    await mountPlanList(1)
    const tabs = screen.getAllByRole('tab').map(tab => tab.textContent)
    expect(tabs).toEqual(['payment.tabSubscribe', 'payment.tabTopUp'])
  })

  it('defaults to the subscription tab when no tab query is provided', async () => {
    await mountPlanList(1)
    const subscribe = screen.getByRole('tab', { name: 'payment.tabSubscribe' })
    expect(subscribe).toHaveAttribute('aria-selected', 'true')
    expect(subscribe.className).toContain('workspace-tab')
    expect(screen.getByRole('button', { name: 'payment.subscribeNow' })).toBeInTheDocument()
  })

  it('keeps the pinned tab card across switches and preserves the recharge draft without creating an order', async () => {
    await mountPlanList(4)
    const navigation = screen.getByRole('tablist')
    const activity = screen.getByTestId('payment-activity')
    expect(activity.classList.contains('workspace-scroll')).toBe(true)
    expect(navigation.parentElement).toBe(activity.parentElement)
    expect(activity.contains(navigation)).toBe(false)
    expect(Array.from(navigation.classList)).toEqual(expect.arrayContaining(['card', 'payment-tabs', 'workspace-tabs']))
    const subscribe = screen.getByRole('tab', { name: 'payment.tabSubscribe' })
    const recharge = screen.getByRole('tab', { name: 'payment.tabTopUp' })
    fireEvent.keyDown(subscribe, { key: 'ArrowRight' })
    await waitFor(() => expect(recharge).toHaveAttribute('aria-selected', 'true'))
    expect(screen.queryByRole('button', { name: 'payment.subscribeNow' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '50' } })
    const action = await screen.findByTestId('recharge-checkout-action-card')
    expect(action).toHaveTextContent(formatPaymentAmount(50, 'CNY', 'en'))
    expect(action.classList.contains('workspace-fixed')).toBe(true)
    expect(action.classList.contains('workspace-shell')).toBe(true)
    expect(action.parentElement).toBe(activity.parentElement)
    expect(activity.contains(action)).toBe(false)
    fireEvent.keyDown(recharge, { key: 'Home' })
    expect(subscribe).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('button', { name: 'payment.subscribeNow' })).toHaveLength(4)
    fireEvent.keyDown(subscribe, { key: 'End' })
    expect(screen.getByRole('textbox')).toHaveValue('50')
    expect(screen.getByRole('tablist')).toBe(navigation)
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  })

  it('keeps confirmation actions together and restores the catalog after cancelling without placing an order', async () => {
    await mountPlanList(4)
    fireEvent.click(screen.getAllByRole('button', { name: 'payment.subscribeNow' })[2])
    await screen.findByTestId('subscription-checkout-action')
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    const activity = screen.getByTestId('payment-activity')
    const action = screen.getByTestId('subscription-checkout-action-card')
    expect(action.parentElement).toBe(activity.parentElement)
    expect(activity.contains(action)).toBe(false)
    expect(action.classList.contains('workspace-fixed')).toBe(true)
    expect(action.classList.contains('workspace-shell')).toBe(true)
    expect(within(action).getAllByRole('button')).toHaveLength(2)
    fireEvent.click(within(action).getByRole('button', { name: 'common.cancel' }))
    expect(screen.getAllByRole('button', { name: 'payment.subscribeNow' })).toHaveLength(4)
    expect(screen.getByRole('tab', { name: 'payment.tabSubscribe' })).toHaveAttribute('aria-selected', 'true')
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  })

  it('keeps the top-up / subscribe switcher when subscription_enabled is absent (opt-out default)', async () => {
    useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00' } as never })
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [confirmPlan(), confirmPlan({ id: 4, name: 'Second' })] } } as never)
    mount()
    await screen.findAllByRole('button', { name: 'payment.subscribeNow' })
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['payment.tabSubscribe', 'payment.tabTopUp'])
    expect(screen.getAllByRole('button', { name: 'payment.subscribeNow' })).toHaveLength(2)
  })

  it('drops the subscribe tab, hides the switcher and ignores ?tab=subscription when subscriptions are disabled', async () => {
    useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: false } as never })
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [confirmPlan(), confirmPlan({ id: 4, name: 'Second' })] } } as never)
    mount('/purchase?tab=subscription')
    expect(await screen.findByText('payment.rechargeAccount')).toBeInTheDocument()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'payment.subscribeNow' })).not.toBeInTheDocument()
  })

  it('shows an unavailable notice instead of a doomed top-up form when balance recharge is disabled too', async () => {
    useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: false } as never })
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, balance_disabled: true, plans: [confirmPlan()] } } as never)
    mount('/purchase?tab=subscription')
    expect(await screen.findByText('payment.billingUnavailable')).toBeInTheDocument()
    expect(screen.queryByText('payment.rechargeAccount')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'payment.subscribeNow' })).not.toBeInTheDocument()
  })

  it('falls back from the subscribe tab to top-up when the flag flips off after mount', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [confirmPlan(), confirmPlan({ id: 4, name: 'Second' })] } } as never)
    mount()
    await screen.findAllByRole('button', { name: 'payment.subscribeNow' })
    act(() => { useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: false } as never }) })
    expect(await screen.findByText('payment.rechargeAccount')).toBeInTheDocument()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'payment.subscribeNow' })).not.toBeInTheDocument()
  })

  it('enters the subscribe tab when a subscription-only site turns subscriptions back on', async () => {
    useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: false } as never })
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, balance_disabled: true, plans: [confirmPlan(), confirmPlan({ id: 4, name: 'Second' })] } } as never)
    mount('/purchase?tab=subscription')
    expect(await screen.findByText('payment.billingUnavailable')).toBeInTheDocument()
    act(() => { useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: true } as never }) })
    expect(await screen.findAllByRole('button', { name: 'payment.subscribeNow' })).toHaveLength(2)
    expect(screen.queryByText('payment.billingUnavailable')).not.toBeInTheDocument()
    expect(screen.queryByText('payment.rechargeAccount')).not.toBeInTheDocument()
  })

  it('uses the protected iframe route and hides the card when disabled', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, redeem_purchase_enabled: true, redeem_purchase_url: 'https://shop.example/codes', redeem_purchase_mode: 'iframe' } } as never)
    const embedded = mount()
    const link = await screen.findByRole('link', { name: 'featureExtensions.purchaseButton' })
    expect(link).toHaveAttribute('href', '/purchase/redeem-shop')
    embedded.unmount()

    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValueOnce({ data: { ...checkout, redeem_purchase_enabled: false, redeem_purchase_url: 'https://shop.example/codes' } } as never)
    mount()
    await screen.findByRole('button', { name: 'payment.subscribeNow' })
    expect(screen.queryByRole('link', { name: 'featureExtensions.purchaseButton' })).not.toBeInTheDocument()
  })

  it('handles status panel success, settled, and done events for subscription payments', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      const refreshUser = vi.fn().mockResolvedValue(undefined)
      useAuthStore.setState({ refreshUser })
      const fetchSubs = vi.spyOn(useSubscriptionStore.getState(), 'fetchActiveSubscriptions').mockResolvedValue([])
      const snapshot = { orderId: 321, amount: 66, qrCode: 'qr-code', expiresAt: '2099-01-01T00:10:00.000Z', paymentType: 'wxpay', payUrl: '', outTradeNo: 'out-321', clientSecret: '', intentId: '', currency: 'CNY', countryCode: '', paymentEnv: '', payAmount: 66, orderType: 'subscription', paymentMode: 'qrcode', resumeToken: 'resume-321', createdAt: Date.now() }
      localStorage.setItem('payment.recovery.current', JSON.stringify(snapshot))
      vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [confirmPlan()] } } as never)
      vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 321, status: 'COMPLETED', out_trade_no: 'out-321', amount: 66, pay_amount: 66, currency: 'CNY' } } as never)
      const first = mount()
      await screen.findByRole('button', { name: 'payment.qr.cancelOrder' })
      await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?order_id=321'))
      expect(refreshUser).toHaveBeenCalled()
      expect(fetchSubs).toHaveBeenCalledWith(true)
      expect(localStorage.getItem('payment.recovery.current')).toBeNull()
      fireEvent.click(await screen.findByRole('button', { name: 'common.confirm' }))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'common.confirm' })).not.toBeInTheDocument())
      expect(screen.getByRole('button', { name: 'payment.subscribeNow' })).toBeInTheDocument()
      expect(paymentAPI.createOrder).not.toHaveBeenCalled()
      first.unmount()

      fetchSubs.mockClear()
      localStorage.setItem('payment.recovery.current', JSON.stringify(snapshot))
      vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 321, status: 'CANCELLED' } } as never)
      const second = mount()
      await screen.findByRole('button', { name: 'payment.qr.cancelOrder' })
      await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
      await waitFor(() => expect(screen.getByText('payment.qr.cancelled')).toBeInTheDocument())
      expect(localStorage.getItem('payment.recovery.current')).toBeNull()
      expect(screen.getByTestId('location')).not.toHaveTextContent('/payment/result')
      fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }))
      await waitFor(() => expect(screen.queryByText('payment.qr.cancelled')).not.toBeInTheDocument())
      expect(fetchSubs).toHaveBeenCalledWith(true)
      expect(screen.getByRole('button', { name: 'payment.subscribeNow' })).toBeInTheDocument()
      expect(paymentAPI.createOrder).not.toHaveBeenCalled()
      second.unmount()
    } finally {
      vi.useRealTimers()
    }
  }, 15_000)

  it('resumes WeChat openid payments for balance and subscription routes', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: checkout } as never)
    vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: { ...okOrder, payment_type: 'wxpay', qr_code: 'weixin://qr', out_trade_no: 'openid-out' } } as never)
    const first = mount('/purchase?wechat_resume=1&openid=openid-123&amount=25&payment_type=wxpay')
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledWith(expect.objectContaining({
      amount: 25, order_type: 'balance', payment_type: 'wxpay', openid: 'openid-123',
    })))
    await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('wechat_resume'))
    first.unmount()

    vi.mocked(paymentAPI.createOrder).mockClear()
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [confirmPlan({ id: 7, price: 128 })] } } as never)
    const second = mount('/purchase?wechat_resume=1&openid=openid-sub&order_type=subscription&plan_id=7')
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalledWith(expect.objectContaining({
      amount: 128, order_type: 'subscription', plan_id: 7, openid: 'openid-sub',
    })))
    second.unmount()
  }, 15_000)

  it('reports checkout load failures and resolves WeChat bridge readiness', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    vi.mocked(paymentAPI.getCheckoutInfo).mockRejectedValueOnce(new Error('checkout failed'))
    const failed = mount()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'checkout failed'))
    failed.unmount()

    toast.mockClear()
    vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: checkout } as never)
    vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: { ...okOrder, result_type: 'jsapi_ready', jsapi: { appId: 'app' } } } as never)
    const invoke = vi.fn((_action: string, _payload: unknown, callback: (result: object) => void) => callback({ err_msg: 'get_brand_wcpay_request:ok' }))
    const ready = mount('/purchase?wechat_resume=1&wechat_resume_token=resume-ready')
    await waitFor(() => expect(paymentAPI.createOrder).toHaveBeenCalled())
    await act(async () => {
      Object.defineProperty(window, 'WeixinJSBridge', { configurable: true, value: { invoke } })
      document.dispatchEvent(new Event('WeixinJSBridgeReady'))
    })
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('getBrandWCPayRequest', expect.any(Object), expect.any(Function)))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/payment/result'))
    ready.unmount()
  }, 15_000)
})

describe('PaymentView subscription refresh catch paths and Stripe popup', () => {
  it('swallows subscription refresh failures after payment success and done', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      const fetchSubs = vi.spyOn(useSubscriptionStore.getState(), 'fetchActiveSubscriptions').mockRejectedValue(new Error('refresh failed'))
      const snapshot = { orderId: 321, amount: 66, qrCode: 'qr-code', expiresAt: '2099-01-01T00:10:00.000Z', paymentType: 'wxpay', payUrl: '', outTradeNo: 'out-321', clientSecret: '', intentId: '', currency: 'CNY', countryCode: '', paymentEnv: '', payAmount: 66, orderType: 'subscription', paymentMode: 'qrcode', resumeToken: 'resume-321', createdAt: Date.now() }
      localStorage.setItem('payment.recovery.current', JSON.stringify(snapshot))
      vi.mocked(paymentAPI.getCheckoutInfo).mockResolvedValue({ data: { ...checkout, plans: [confirmPlan()] } } as never)
      vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 321, status: 'COMPLETED', out_trade_no: 'out-321', amount: 66, pay_amount: 66, currency: 'CNY' } } as never)
      const first = mount()
      await screen.findByRole('button', { name: 'payment.qr.cancelOrder' })
      fetchSubs.mockClear()
      toast.mockClear()
      await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/payment/result?order_id=321'))
      expect(fetchSubs).toHaveBeenCalledWith(true)
      expect(toast).not.toHaveBeenCalledWith('error', expect.anything())
      fireEvent.click(await screen.findByRole('button', { name: 'common.confirm' }))
      await waitFor(() => expect(fetchSubs).toHaveBeenCalledTimes(2))
      expect(fetchSubs).toHaveBeenLastCalledWith(true)
      expect(toast).not.toHaveBeenCalledWith('error', expect.anything())
      first.unmount()
    } finally {
      vi.useRealTimers()
    }
  }, 15_000)
})
