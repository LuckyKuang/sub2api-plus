import type {
  CreateOrderRequest,
  CreateOrderResult,
  MethodLimit,
  OrderType,
  WechatJSAPIPayload,
  WechatOAuthInfo,
} from '@/types/payment'

export const PAYMENT_RECOVERY_STORAGE_KEY = 'payment.recovery.current'

const VISIBLE_METHOD_ALIASES: Record<string, string> = {
  alipay: 'alipay', alipay_direct: 'alipay', wxpay: 'wxpay', wxpay_direct: 'wxpay', stripe: 'stripe', airwallex: 'airwallex',
}
export type VisiblePaymentMethod = 'alipay' | 'wxpay' | 'stripe' | 'airwallex'
export type StripeVisibleMethod = 'alipay' | 'wechat_pay'
export type PaymentLaunchKind = 'qr_waiting' | 'alipay_deep_link' | 'redirect_waiting' | 'stripe_popup' | 'stripe_route' | 'airwallex_route' | 'wechat_oauth' | 'wechat_jsapi' | 'unhandled'

export interface PaymentRecoverySnapshot {
  orderId: number
  amount: number
  qrCode: string
  expiresAt: string
  paymentType: string
  payUrl: string
  outTradeNo: string
  clientSecret: string
  intentId: string
  currency: string
  countryCode: string
  paymentEnv: string
  payAmount: number
  orderType: OrderType | ''
  paymentMode: string
  resumeToken: string
  alipayMobilePrecreateDeepLink?: boolean
  createdAt: number
}

export interface PaymentLaunchContext {
  visibleMethod: string
  orderType: OrderType
  isMobile: boolean
  isWechatBrowser?: boolean
  forceQRCode?: boolean
  mobilePrecreateDeepLink?: boolean
  now?: number
  stripePopupUrl?: string
  stripeRouteUrl?: string
  airwallexRouteUrl?: string
}

export interface PaymentLaunchDecision {
  kind: PaymentLaunchKind
  paymentState: PaymentRecoverySnapshot
  recovery: PaymentRecoverySnapshot
  stripeMethod?: StripeVisibleMethod
  oauth?: WechatOAuthInfo
  jsapi?: WechatJSAPIPayload
}

export interface BuildCreateOrderPayloadInput {
  amount: number
  paymentType: string
  orderType: OrderType
  planId?: number
  origin?: string
  isMobile: boolean
  isWechatBrowser: boolean
  forceQRCode?: boolean
  mobilePrecreateDeepLink?: boolean
}

export function normalizeVisibleMethod(method: string): VisiblePaymentMethod | '' {
  return (VISIBLE_METHOD_ALIASES[method.trim()] || '') as VisiblePaymentMethod | ''
}

export function getVisibleMethods(methods: Record<string, MethodLimit>): Record<string, MethodLimit> {
  const visible: Record<string, MethodLimit> = {}
  Object.entries(methods).forEach(([type, limit]) => {
    const normalized = normalizeVisibleMethod(type) || type.trim()
    if (!normalized) return
    if (!visible[normalized] || type === normalized) visible[normalized] = { ...limit }
  })
  return visible
}

export function buildCreateOrderPayload(input: BuildCreateOrderPayloadInput): CreateOrderRequest {
  const visibleMethod = normalizeVisibleMethod(input.paymentType) || input.paymentType.trim()
  const normalizedOrigin = (input.origin || '').trim().replace(/\/+$/, '')
  const effectiveMobile = input.forceQRCode && !input.mobilePrecreateDeepLink && visibleMethod === 'alipay' ? false : input.isMobile
  const payload: CreateOrderRequest = {
    amount: input.amount,
    payment_type: visibleMethod,
    order_type: input.orderType,
    is_mobile: effectiveMobile,
    payment_source: visibleMethod === 'wxpay' && input.isWechatBrowser ? 'wechat_in_app_resume' : 'hosted_redirect',
  }
  if (input.planId) payload.plan_id = input.planId
  if (normalizedOrigin) payload.return_url = `${normalizedOrigin}/payment/result`
  return payload
}

export function createPaymentRecoverySnapshot(state: Omit<PaymentRecoverySnapshot, 'createdAt'>, now = Date.now()): PaymentRecoverySnapshot {
  return { ...state, createdAt: now }
}

export function decidePaymentLaunch(result: CreateOrderResult, context: PaymentLaunchContext): PaymentLaunchDecision {
  const visibleMethod = normalizeVisibleMethod(context.visibleMethod) || context.visibleMethod
  const baseState = createPaymentRecoverySnapshot({
    orderId: result.order_id,
    amount: result.amount,
    qrCode: result.qr_code || '',
    expiresAt: result.expires_at || '',
    paymentType: visibleMethod,
    payUrl: result.pay_url || '',
    outTradeNo: result.out_trade_no || '',
    clientSecret: result.client_secret || '',
    intentId: result.intent_id || '',
    currency: result.currency || '',
    countryCode: result.country_code || '',
    paymentEnv: result.payment_env || '',
    payAmount: result.pay_amount,
    orderType: context.orderType,
    paymentMode: (result.payment_mode || '').trim(),
    resumeToken: result.resume_token || '',
    alipayMobilePrecreateDeepLink: result.alipay_mobile_precreate_deep_link === true,
  }, context.now)

  if (visibleMethod === 'airwallex' && baseState.clientSecret && baseState.intentId) {
    if (!context.airwallexRouteUrl) return { kind: 'unhandled', paymentState: baseState, recovery: baseState }
    const paymentState = { ...baseState, payUrl: context.airwallexRouteUrl }
    return { kind: 'airwallex_route', paymentState, recovery: paymentState }
  }
  if (baseState.clientSecret) {
    const isStripeButton = visibleMethod === 'stripe'
    const stripeMethod: StripeVisibleMethod | undefined = isStripeButton ? undefined : visibleMethod === 'wxpay' ? 'wechat_pay' : 'alipay'
    const kind: PaymentLaunchKind = stripeMethod === 'alipay' && !context.isMobile ? 'stripe_popup' : 'stripe_route'
    const payUrl = kind === 'stripe_popup' ? context.stripePopupUrl || context.stripeRouteUrl || '' : context.stripeRouteUrl || context.stripePopupUrl || ''
    const paymentState = { ...baseState, payUrl }
    return { kind, paymentState, recovery: paymentState, stripeMethod }
  }
  if (result.result_type === 'oauth_required' && result.oauth?.authorize_url) return { kind: 'wechat_oauth', paymentState: baseState, recovery: baseState, oauth: result.oauth }
  const jsapiPayload = result.jsapi ?? result.jsapi_payload
  if (result.result_type === 'jsapi_ready' && jsapiPayload) return { kind: 'wechat_jsapi', paymentState: baseState, recovery: baseState, jsapi: jsapiPayload }
  if (visibleMethod === 'alipay' && context.isMobile && baseState.alipayMobilePrecreateDeepLink && baseState.qrCode) return { kind: 'alipay_deep_link', paymentState: baseState, recovery: baseState }
  const effectiveMobile = context.forceQRCode && !context.mobilePrecreateDeepLink && visibleMethod === 'alipay' ? false : context.isMobile
  const mode = baseState.paymentMode.toLowerCase()
  const prefersRedirect = mode === 'redirect' || mode === 'popup' || (effectiveMobile && !!baseState.payUrl)
  const prefersQr = mode === 'qrcode' || mode === 'native' || (!prefersRedirect && !!baseState.qrCode)
  if (visibleMethod === 'wxpay' && context.isWechatBrowser && baseState.payUrl && !baseState.qrCode) return { kind: 'redirect_waiting', paymentState: baseState, recovery: baseState }
  if (prefersRedirect && baseState.payUrl) return { kind: 'redirect_waiting', paymentState: baseState, recovery: baseState }
  if (prefersQr && baseState.qrCode) return { kind: 'qr_waiting', paymentState: baseState, recovery: baseState }
  if (baseState.payUrl) return { kind: 'redirect_waiting', paymentState: baseState, recovery: baseState }
  return { kind: 'unhandled', paymentState: baseState, recovery: baseState }
}

export function writePaymentRecoverySnapshot(storage: Pick<Storage, 'setItem'>, snapshot: PaymentRecoverySnapshot, key = PAYMENT_RECOVERY_STORAGE_KEY): void {
  storage.setItem(key, JSON.stringify(snapshot))
}
export function clearPaymentRecoverySnapshot(storage: Pick<Storage, 'removeItem'>, key = PAYMENT_RECOVERY_STORAGE_KEY): void {
  storage.removeItem(key)
}
export function readPaymentRecoverySnapshot(raw: string | null | undefined, options: { now?: number; resumeToken?: string } = {}): PaymentRecoverySnapshot | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as Partial<PaymentRecoverySnapshot>
    const stringFields = ['qrCode', 'expiresAt', 'paymentType', 'payUrl', 'clientSecret', 'paymentMode', 'resumeToken'] as const
    const numberFields = ['orderId', 'amount', 'payAmount', 'createdAt'] as const
    if (numberFields.some(k => typeof p[k] !== 'number' || !Number.isFinite(p[k])) || stringFields.some(k => typeof p[k] !== 'string')) return null
    if (['outTradeNo', 'intentId', 'currency', 'countryCode', 'paymentEnv'].some(k => p[k as keyof PaymentRecoverySnapshot] != null && typeof p[k as keyof PaymentRecoverySnapshot] !== 'string')) return null
    if (p.alipayMobilePrecreateDeepLink != null && typeof p.alipayMobilePrecreateDeepLink !== 'boolean') return null
    const expiresAt = Date.parse(p.expiresAt!)
    if (Number.isFinite(expiresAt) && expiresAt <= (options.now ?? Date.now())) return null
    if (options.resumeToken && p.resumeToken !== options.resumeToken) return null
    return {
      orderId: p.orderId!, amount: p.amount!, qrCode: p.qrCode!, expiresAt: p.expiresAt!, paymentType: p.paymentType!, payUrl: p.payUrl!,
      outTradeNo: p.outTradeNo || '', clientSecret: p.clientSecret!, intentId: p.intentId || '', currency: p.currency || '', countryCode: p.countryCode || '',
      paymentEnv: p.paymentEnv || '', payAmount: p.payAmount!, orderType: p.orderType === 'subscription' ? 'subscription' : 'balance',
      paymentMode: p.paymentMode!, resumeToken: p.resumeToken!, alipayMobilePrecreateDeepLink: p.alipayMobilePrecreateDeepLink === true, createdAt: p.createdAt!,
    }
  } catch { return null }
}

export function emptyPaymentState(): PaymentRecoverySnapshot {
  return { orderId: 0, amount: 0, qrCode: '', expiresAt: '', paymentType: '', payUrl: '', outTradeNo: '', clientSecret: '', intentId: '', currency: '', countryCode: '', paymentEnv: '', payAmount: 0, orderType: '', paymentMode: '', resumeToken: '', createdAt: 0 }
}
