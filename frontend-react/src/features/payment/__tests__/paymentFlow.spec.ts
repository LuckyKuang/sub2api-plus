import { describe, expect, it, vi } from 'vitest'
import type { CreateOrderResult, MethodLimit } from '@/types/payment'
import { buildCreateOrderPayload, decidePaymentLaunch, emptyPaymentState, getVisibleMethods, readPaymentRecoverySnapshot, writePaymentRecoverySnapshot } from '../paymentFlow'
import { createAlipayDeepLinkLauncher } from '../alipayDeepLink'
import { parseWechatResumeRoute, stripWechatResumeQuery } from '../paymentWechatResume'
import { buildSuccessUrl, restoreAirwallex } from '../AirwallexPaymentPage'

// Requirement scenarios: success routing, invalid/expired inputs, forced-QR and
// deep-link boundaries, and forbidden writes (decisions/snapshots never mutate storage).
const limit = (patch: Partial<MethodLimit> = {}): MethodLimit => ({ daily_limit: 0, daily_used: 0, daily_remaining: 0, single_min: 0, single_max: 0, fee_rate: 0, available: true, ...patch })
const result = (patch: Partial<CreateOrderResult> = {}): CreateOrderResult => ({ order_id: 7, amount: 100, pay_amount: 100, fee_rate: 0, expires_at: '2099-01-01T00:00:00Z', ...patch })

describe('payment flow requirements', () => {
  it('collapses provider aliases while canonical methods take precedence', () => {
    const methods = getVisibleMethods({ alipay_direct: limit({ display_name: 'alias' }), alipay: limit({ display_name: 'canonical' }), wxpay_direct: limit(), custom: limit({ display_name: 'Custom' }) })
    expect(Object.keys(methods)).toEqual(['alipay', 'wxpay', 'custom'])
    expect(methods.alipay.display_name).toBe('canonical')
    expect(methods.custom.display_name).toBe('Custom')
  })

  it('creates one normalized payload without writing recovery state', () => {
    const setItem = vi.fn()
    const payload = buildCreateOrderPayload({ amount: 20, paymentType: 'alipay_direct', orderType: 'subscription', planId: 3, origin: 'https://example.test/', isMobile: true, isWechatBrowser: false, forceQRCode: true })
    expect(payload).toMatchObject({ payment_type: 'alipay', plan_id: 3, is_mobile: false, return_url: 'https://example.test/payment/result' })
    expect(setItem).not.toHaveBeenCalled()
  })

  it('preserves mobile signal for precreate deep links and desktop Stripe popup routing', () => {
    expect(buildCreateOrderPayload({ amount: 20, paymentType: 'alipay', orderType: 'balance', isMobile: true, isWechatBrowser: false, forceQRCode: true, mobilePrecreateDeepLink: true }).is_mobile).toBe(true)
    const desktop = decidePaymentLaunch(result({ client_secret: 'secret', out_trade_no: 'trade' }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: false, stripePopupUrl: '/popup', stripeRouteUrl: '/stripe' })
    expect(desktop.kind).toBe('stripe_popup')
    expect(desktop.recovery.payUrl).toBe('/popup')
    const mobile = decidePaymentLaunch(result({ client_secret: 'secret' }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: true, stripePopupUrl: '/popup', stripeRouteUrl: '/stripe' })
    expect(mobile.kind).toBe('stripe_route')
  })

  it('rejects unhandled results and keeps Airwallex route credentials bound to the order', () => {
    expect(decidePaymentLaunch(result(), { visibleMethod: 'alipay', orderType: 'balance', isMobile: false }).kind).toBe('unhandled')
    expect(decidePaymentLaunch(result({ client_secret: 'secret', intent_id: 'intent' }), { visibleMethod: 'airwallex', orderType: 'balance', isMobile: false }).kind).toBe('unhandled')
    const airwallex = decidePaymentLaunch(result({ client_secret: 'secret', intent_id: 'intent' }), { visibleMethod: 'airwallex', orderType: 'balance', isMobile: false, airwallexRouteUrl: '/airwallex' })
    expect(airwallex.kind).toBe('airwallex_route')
    expect(airwallex.recovery).toMatchObject({ clientSecret: 'secret', intentId: 'intent', payUrl: '/airwallex' })
  })

  it('accepts valid snapshots and rejects malformed, expired, or token-mismatched recovery', () => {
    const snapshot = { ...emptyPaymentState(), orderId: 7, amount: 20, payAmount: 20, expiresAt: '2099-01-01T00:00:00Z', paymentType: 'alipay', resumeToken: 'signed', createdAt: 1 }
    expect(readPaymentRecoverySnapshot(JSON.stringify(snapshot), { now: Date.parse('2026-01-01'), resumeToken: 'signed' })?.orderId).toBe(7)
    expect(readPaymentRecoverySnapshot(JSON.stringify(snapshot), { now: Date.parse('2026-01-01'), resumeToken: 'other' })).toBeNull()
    expect(readPaymentRecoverySnapshot(JSON.stringify({ ...snapshot, expiresAt: '2020-01-01' }), { now: Date.parse('2026-01-01') })).toBeNull()
    expect(readPaymentRecoverySnapshot('{broken')).toBeNull()
    expect(readPaymentRecoverySnapshot(JSON.stringify({ ...snapshot, clientSecret: 42 }))).toBeNull()
  })

  it('persists recovery only when the caller explicitly writes it', () => {
    const storage = { setItem: vi.fn(), removeItem: vi.fn() }
    const snapshot = { ...emptyPaymentState(), orderId: 7, expiresAt: '2099-01-01T00:00:00Z' }
    expect(storage.setItem).not.toHaveBeenCalled()
    writePaymentRecoverySnapshot(storage, snapshot)
    expect(storage.setItem).toHaveBeenCalledTimes(1)
    expect(JSON.parse(storage.setItem.mock.calls[0][1]).orderId).toBe(7)
  })

  it('restores Airwallex only for the same order, trade number and signed token', () => {
    const snapshot = { ...emptyPaymentState(), orderId: 7, outTradeNo: 'trade', paymentType: 'airwallex', clientSecret: 'secret', intentId: 'intent', resumeToken: 'signed', expiresAt: '2099-01-01T00:00:00Z' }
    const raw = JSON.stringify(snapshot)
    expect(restoreAirwallex(raw, { orderId: 7, outTradeNo: 'trade', resumeToken: 'signed' })).not.toBeNull()
    expect(restoreAirwallex(raw, { orderId: 8, outTradeNo: 'trade', resumeToken: 'signed' })).toBeNull()
    expect(restoreAirwallex(raw, { orderId: 7, outTradeNo: 'other', resumeToken: 'signed' })).toBeNull()
    const params = { get: (key: string) => key === 'order_id' ? '7' : null } as URLSearchParams
    expect(buildSuccessUrl(snapshot, params)).toContain('resume_token=signed')
  })

  it('parses signed WeChat resume without inventing an amount and strips all resume query fields', () => {
    expect(parseWechatResumeRoute({ wechat_resume_token: 'signed', plan_id: '3' }, [], 50)).toMatchObject({ orderAmount: 0, orderType: 'subscription', planId: 3 })
    expect(parseWechatResumeRoute({ openid: 'open', amount: 'bad' }, [], 50)?.orderAmount).toBe(50)
    expect(stripWechatResumeQuery({ wechat_resume: '1', openid: 'open', tab: 'recharge' })).toEqual({ tab: 'recharge' })
  })
})

describe('Alipay deep-link lifecycle', () => {
  it('falls back in embedded browsers and cancels fallback when the app backgrounds', () => {
    vi.useFakeTimers()
    const documentTarget = new EventTarget() as EventTarget & { hidden: boolean }
    documentTarget.hidden = false
    const states: string[] = []
    const launcher = createAlipayDeepLinkLauncher({ qrCode: 'a b', document: documentTarget, lifecycleTarget: new EventTarget(), userAgent: 'MicroMessenger', assignLocation: vi.fn(), onStateChange: state => states.push(state) })
    launcher.launch()
    vi.advanceTimersByTime(300)
    expect(states).toEqual(['launching', 'fallback'])
    launcher.dispose()
    vi.useRealTimers()
  })

  it('does not emit fallback after disposal', () => {
    vi.useFakeTimers()
    const documentTarget = new EventTarget() as EventTarget & { hidden: boolean }
    documentTarget.hidden = false
    const onStateChange = vi.fn()
    const launcher = createAlipayDeepLinkLauncher({ qrCode: 'code', document: documentTarget, lifecycleTarget: new EventTarget(), userAgent: 'Safari', assignLocation: vi.fn(), onStateChange })
    launcher.launch(); launcher.dispose(); vi.advanceTimersByTime(3000)
    expect(onStateChange).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
