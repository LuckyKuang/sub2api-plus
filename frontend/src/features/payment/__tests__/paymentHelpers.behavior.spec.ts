import { describe, expect, it, vi } from 'vitest'
import {
  ceilPaymentAmount, currencyFractionDigits, currencySymbol, formatPaymentAmount, normalizePaymentCurrency,
  openPaymentPopup, planValiditySuffix, roundPaymentAmount, sortMethods,
} from '../paymentUtils'
import { buildPaymentErrorToastMessage, describePaymentScenarioError, normalizePaymentMethodForDisplay, paymentMethodI18nKey, shouldFallbackToDesktopQr } from '../paymentUx'
import { hasWechatResumeQuery, parseWechatResumeRoute, stripWechatResumeQuery } from '../paymentWechatResume'
import { buildCreateOrderPayload, decidePaymentLaunch, emptyPaymentState, getVisibleMethods, readPaymentRecoverySnapshot } from '../paymentFlow'
import { extractBaseUrl, getAvailableTypes, resolveTypeLabel } from '../providerConfig'
import type { CreateOrderResult, MethodLimit, SubscriptionPlan } from '@/types/payment'

// Requirement: currency formatting and rounding are locale/currency safe,
// payment error classification preserves explicit gateway hints, WeChat resume
// parameters are validated without inventing amounts, and launch decisions
// route each provider result to a deterministic recovery state.
const limit = (patch: Partial<MethodLimit> = {}): MethodLimit => ({ daily_limit: 0, daily_used: 0, daily_remaining: 0, single_min: 0, single_max: 0, fee_rate: 0, available: true, ...patch })
const result = (patch: Partial<CreateOrderResult> = {}): CreateOrderResult => ({ order_id: 7, amount: 100, pay_amount: 100, fee_rate: 0, expires_at: '2099-01-01T00:00:00Z', ...patch })
const plan = (patch: Partial<SubscriptionPlan> = {}) => ({ id: 3, group_id: 9, name: 'Plan', description: '', price: 25, validity_days: 1, validity_unit: 'month', features: [], for_sale: true, sort_order: 1, ...patch }) as SubscriptionPlan

describe('paymentUtils currency, rounding and validity helpers', () => {
  it('normalizes valid/invalid currencies and symbols', () => {
    expect(normalizePaymentCurrency(' usd ')).toBe('USD')
    expect(normalizePaymentCurrency('')).toBe('CNY')
    expect(normalizePaymentCurrency('12')).toBe('CNY')
    expect(currencySymbol('EUR')).toBe('€')
    expect(currencySymbol('CHF')).toBe('CHF')
    expect(currencySymbol(null)).toBe('¥')
  })

  it('rounds and ceils with currency precision and safe non-finite boundaries', () => {
    expect(currencyFractionDigits('JPY')).toBe(0)
    expect(currencyFractionDigits('BAD')).toBe(2)
    expect(roundPaymentAmount(10.555, 'USD')).toBe(10.56)
    expect(ceilPaymentAmount(10.551, 'USD')).toBe(10.56)
    expect(roundPaymentAmount(Number.NaN, 'USD')).toBe(0)
    expect(ceilPaymentAmount(Number.POSITIVE_INFINITY, 'USD')).toBe(0)
    expect(formatPaymentAmount(12.5, 'USD', 'en-US')).toBe('$12.50')
    expect(formatPaymentAmount(Number.NaN, 'USD', 'en-US')).toBe('$0.00')
    expect(formatPaymentAmount(10, 'BAD', 'en-US')).toContain('0.00')
  })

  it('formats plan validity suffixes for per-month, week, month and day units', () => {
    const t = (key: string) => key
    expect(planValiditySuffix(plan({ validity_days: 1, validity_unit: 'months' }), t)).toBe('payment.perMonth')
    expect(planValiditySuffix(plan({ validity_days: 2, validity_unit: 'week' }), t)).toBe('2payment.weeks')
    expect(planValiditySuffix(plan({ validity_days: 3, validity_unit: 'month' }), t)).toBe('3payment.months')
    expect(planValiditySuffix(plan({ validity_days: 4, validity_unit: '' }), t)).toBe('4payment.days')
  })

  it('sorts known methods by display order and keeps unknown methods last', () => {
    expect(sortMethods([{ type: 'custom' }, { type: 'airwallex' }, { type: 'alipay' }, { type: 'stripe' }]).map(item => item.type)).toEqual(['alipay', 'stripe', 'airwallex', 'custom'])
  })

  it('opens the payment popup and falls back when the popup is closed', () => {
    const open = vi.spyOn(window, 'open').mockReturnValueOnce({ closed: false } as never).mockReturnValueOnce({ closed: true } as never)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    openPaymentPopup('https://pay.example')
    expect(open).toHaveBeenCalledWith('https://pay.example', 'paymentPopup', expect.stringContaining('width='))
    openPaymentPopup('https://pay.example')
    expect(open).toHaveBeenCalledTimes(2)
  })
})

describe('paymentUx error classification', () => {
  it('normalizes display aliases and unknown methods', () => {
    expect(normalizePaymentMethodForDisplay(' wechat ')).toBe('wxpay')
    expect(normalizePaymentMethodForDisplay(' WeChat_Pay ')).toBe('wxpay')
    expect(normalizePaymentMethodForDisplay(' stripe ')).toBe('stripe')
    expect(paymentMethodI18nKey('alipay_direct')).toBe('payment.methods.alipay')
    expect(buildPaymentErrorToastMessage('Failed')).toBe('Failed')
    expect(buildPaymentErrorToastMessage('Failed', 'Hint')).toBe('Failed Hint')
  })

  it('maps every WeChat and Alipay scenario code with desktop/mobile and browser-specific hints', () => {
    expect(describePaymentScenarioError({ reason: 'WECHAT_PAYMENT_MP_NOT_CONFIGURED' }, { paymentMethod: 'wxpay', isMobile: true, isWechatBrowser: true })).toEqual({ messageKey: 'payment.errors.wechatPaymentMpNotConfigured', hintKey: 'payment.errors.wechatSwitchBrowserHint' })
    expect(describePaymentScenarioError({ reason: 'WECHAT_PAYMENT_MP_NOT_CONFIGURED' }, { paymentMethod: 'wxpay', isMobile: false, isWechatBrowser: false })).toEqual({ messageKey: 'payment.errors.wechatPaymentMpNotConfigured', hintKey: 'payment.errors.wechatScanOnDesktopHint' })
    expect(describePaymentScenarioError({ reason: 'NO_AVAILABLE_INSTANCE' }, { paymentMethod: 'wxpay', isMobile: true, isWechatBrowser: false })).toEqual({ messageKey: 'payment.errors.wechatUnavailable', hintKey: 'payment.errors.wechatOpenInWeChatHint' })
    expect(describePaymentScenarioError(new Error('get_brand_wcpay_request:fail'), { paymentMethod: 'wechat_pay', isMobile: false, isWechatBrowser: false })).toEqual({ messageKey: 'payment.errors.wechatJsapiFailed', hintKey: 'payment.errors.wechatScanOnDesktopHint' })
    expect(describePaymentScenarioError({ message: 'weixinjsbridge is unavailable' }, { paymentMethod: 'wxpay', isMobile: true, isWechatBrowser: false })).toEqual({ messageKey: 'payment.errors.wechatJsapiUnavailable', hintKey: 'payment.errors.wechatOpenInWeChatHint' })
    expect(describePaymentScenarioError({ reason: 'PAYMENT_GATEWAY_ERROR' }, { paymentMethod: 'wxpay', isMobile: false, isWechatBrowser: false })).toEqual({ messageKey: 'payment.errors.wechatUnavailable', hintKey: 'payment.errors.wechatScanOnDesktopHint' })
    expect(describePaymentScenarioError({ reason: 'UNHANDLED_PAYMENT_SCENARIO' }, { paymentMethod: 'alipay', isMobile: true, isWechatBrowser: false })).toEqual({ messageKey: 'payment.errors.alipayMobileUnavailable', hintKey: 'payment.errors.alipayMobileOpenHint' })
    expect(describePaymentScenarioError('plain failure', { paymentMethod: 'alipay', isMobile: false, isWechatBrowser: false })).toBeNull()
    expect(describePaymentScenarioError({ reason: 'OTHER' }, { paymentMethod: 'custom', isMobile: false, isWechatBrowser: false })).toBeNull()
  })

  it('selects desktop QR fallback only for untried mobile WeChat/Alipay gateway failures', () => {
    expect(shouldFallbackToDesktopQr({ reason: 'WECHAT_H5_NOT_AUTHORIZED' }, 'wxpay', false, true)).toBe(true)
    expect(shouldFallbackToDesktopQr({ reason: 'WECHAT_H5_NOT_AUTHORIZED' }, 'wxpay', true, true)).toBe(false)
    expect(shouldFallbackToDesktopQr({ reason: 'WECHAT_H5_NOT_AUTHORIZED' }, 'wxpay', false, false)).toBe(false)
    expect(shouldFallbackToDesktopQr(new Error('WeixinJSBridge is unavailable'), 'wechat_pay', false, true)).toBe(true)
    expect(shouldFallbackToDesktopQr({ reason: 'PAYMENT_GATEWAY_ERROR' }, 'alipay', false, true)).toBe(true)
    expect(shouldFallbackToDesktopQr({ message: 'wechat_jsapi_unavailable' }, 'wxpay', false, true)).toBe(true)
    expect(shouldFallbackToDesktopQr({ reason: 'NO_AVAILABLE_INSTANCE' }, 'wxpay', false, true)).toBe(false)
    expect(shouldFallbackToDesktopQr({ reason: 'PAYMENT_GATEWAY_ERROR' }, 'stripe', false, true)).toBe(false)
    expect(shouldFallbackToDesktopQr(null, 'wxpay', false, true)).toBe(false)
  })
})

describe('paymentWechatResume parsing', () => {
  it('detects resume queries from array/string fields and returns null without markers', () => {
    expect(hasWechatResumeQuery({ wechat_resume: '1' })).toBe(true)
    expect(hasWechatResumeQuery({ wechat_resume_token: ['signed'] })).toBe(true)
    expect(hasWechatResumeQuery({ openid: 'open' })).toBe(true)
    expect(hasWechatResumeQuery({ tab: 'x' })).toBe(false)
    expect(parseWechatResumeRoute({ tab: 'x' }, [], 10)).toBeNull()
    expect(parseWechatResumeRoute({ wechat_resume: '1' }, [], 10)).toBeNull()
  })

  it('parses legacy openid routes, plan prices, aliases and missing/invalid plan ids', () => {
    expect(parseWechatResumeRoute({ openid: ['open'], payment_type: ['alipay_direct'], plan_id: '3', amount: '0' }, [plan({ id: 3, price: 25 })], 50)).toEqual({
      openid: 'open', paymentType: 'alipay', orderType: 'subscription', orderAmount: 25, planId: 3,
    })
    expect(parseWechatResumeRoute({ wechat_resume: '1', openid: 'open', plan_id: 'bad', amount: '12' }, [], 50)).toMatchObject({ orderType: 'balance', orderAmount: 12, planId: undefined })
    expect(parseWechatResumeRoute({ openid: 'open', order_type: 'subscription', plan_id: '9' }, [], 50)).toMatchObject({ orderType: 'subscription', orderAmount: 0, planId: 9 })
    expect(stripWechatResumeQuery({ wechat_resume: '1', state: 's', foo: 'bar' })).toEqual({ foo: 'bar' })
  })
})

describe('paymentFlow launch and snapshot boundaries', () => {
  it('filters empty visible method entries and preserves canonical limits', () => {
    const visible = getVisibleMethods({ ' ': limit(), alipay_direct: limit({ display_name: 'alias' }), wxpay: limit({ display_name: 'canonical' }) })
    expect(Object.keys(visible)).toEqual(['alipay', 'wxpay'])
    expect(getVisibleMethods({ wxpay: limit(), wxpay_direct: limit() }).wxpay).toBeDefined()
  })

  it('builds payload defaults without plan, origin or WeChat browser source', () => {
    expect(buildCreateOrderPayload({ amount: 10, paymentType: ' custom ', orderType: 'balance', isMobile: false, isWechatBrowser: false })).toEqual({
      amount: 10, payment_type: 'custom', order_type: 'balance', is_mobile: false, payment_source: 'hosted_redirect',
    })
    expect(buildCreateOrderPayload({ amount: 10, paymentType: 'wxpay_direct', orderType: 'balance', isMobile: true, isWechatBrowser: true, origin: 'https://x.test//' })).toMatchObject({ payment_type: 'wxpay', payment_source: 'wechat_in_app_resume', return_url: 'https://x.test/payment/result' })
  })

  it('routes OAuth, JSAPI, deep-link, redirect and QR outcomes', () => {
    const oauth = decidePaymentLaunch(result({ result_type: 'oauth_required', oauth: { authorize_url: 'https://oauth' } }), { visibleMethod: 'wxpay', orderType: 'balance', isMobile: true })
    expect(oauth.kind).toBe('wechat_oauth')
    expect(decidePaymentLaunch(result({ result_type: 'oauth_required' }), { visibleMethod: 'wxpay', orderType: 'balance', isMobile: true }).kind).toBe('unhandled')
    const jsapi = decidePaymentLaunch(result({ result_type: 'jsapi_ready', jsapi_payload: { appId: 'app' } }), { visibleMethod: 'wxpay', orderType: 'balance', isMobile: true })
    expect(jsapi.kind).toBe('wechat_jsapi')
    expect(jsapi.jsapi).toEqual({ appId: 'app' })
    expect(decidePaymentLaunch(result({ result_type: 'jsapi_ready' }), { visibleMethod: 'wxpay', orderType: 'balance', isMobile: true }).kind).toBe('unhandled')
    const deep = decidePaymentLaunch(result({ qr_code: 'qr', alipay_mobile_precreate_deep_link: true }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: true })
    expect(deep.kind).toBe('alipay_deep_link')
    expect(decidePaymentLaunch(result({ qr_code: 'qr', alipay_mobile_precreate_deep_link: true }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: false }).kind).toBe('qr_waiting')
    expect(decidePaymentLaunch(result({ pay_url: 'https://pay' }), { visibleMethod: 'wxpay', orderType: 'balance', isMobile: true, isWechatBrowser: true }).kind).toBe('redirect_waiting')
    expect(decidePaymentLaunch(result({ pay_url: 'https://pay', payment_mode: 'popup' }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: false }).kind).toBe('redirect_waiting')
    expect(decidePaymentLaunch(result({ qr_code: 'qr', payment_mode: 'qrcode' }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: false }).kind).toBe('qr_waiting')
    expect(decidePaymentLaunch(result({ pay_url: 'https://pay' }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: false }).kind).toBe('redirect_waiting')
    expect(decidePaymentLaunch(result({ client_secret: 'secret' }), { visibleMethod: 'stripe', orderType: 'balance', isMobile: false, stripeRouteUrl: '/stripe' })).toMatchObject({ kind: 'stripe_route', stripeMethod: undefined })
    expect(decidePaymentLaunch(result({ client_secret: 'secret' }), { visibleMethod: 'wxpay', orderType: 'balance', isMobile: false }).stripeMethod).toBe('wechat_pay')
    expect(decidePaymentLaunch(result({ client_secret: 'secret' }), { visibleMethod: 'alipay', orderType: 'balance', isMobile: true, stripeRouteUrl: '/stripe' }).paymentState.payUrl).toBe('/stripe')
  })

  it('rejects malformed snapshot shapes and accepts omitted optional fields', () => {
    const base = { ...emptyPaymentState(), orderId: 7, amount: 20, payAmount: 20, expiresAt: '2099-01-01T00:00:00Z', paymentType: 'alipay', createdAt: 1 }
    expect(readPaymentRecoverySnapshot(JSON.stringify(base))).toMatchObject({ orderId: 7, outTradeNo: '', intentId: '', currency: '', countryCode: '', paymentEnv: '', alipayMobilePrecreateDeepLink: false })
    expect(readPaymentRecoverySnapshot(JSON.stringify({ ...base, orderId: '7' }))).toBeNull()
    expect(readPaymentRecoverySnapshot(JSON.stringify({ ...base, outTradeNo: 42 }))).toBeNull()
    expect(readPaymentRecoverySnapshot(JSON.stringify({ ...base, alipayMobilePrecreateDeepLink: 'yes' }))).toBeNull()
  })
})

describe('providerConfig helpers', () => {
  it('resolves type labels and provider types with fallbacks', () => {
    const types = [{ value: 'alipay', label: 'Alipay' }, { value: 'wxpay', label: 'WeChat' }]
    expect(resolveTypeLabel('alipay', 'easypay', types, 'Redirect')).toEqual({ value: 'alipay', label: 'Alipay' })
    expect(resolveTypeLabel('unknown', 'easypay', types, 'Redirect')).toEqual({ value: 'unknown', label: 'unknown' })
    expect(getAvailableTypes('easypay', types, 'Redirect').map(item => item.value)).toEqual(['alipay', 'wxpay'])
    expect(getAvailableTypes('no-provider', types, 'Redirect')).toEqual([])
  })

  it('extracts base URLs from known callback paths and invalid URLs', () => {
    expect(extractBaseUrl('', '/api/v1/payment/webhook/easypay')).toBe('')
    expect(extractBaseUrl('https://api.example/api/v1/payment/webhook/easypay', '/api/v1/payment/webhook/easypay')).toBe('https://api.example')
    expect(extractBaseUrl('https://api.example/custom', '/api/v1/payment/webhook/easypay')).toBe('https://api.example')
    expect(extractBaseUrl('not a url', '/other')).toBe('not a url')
  })
})
