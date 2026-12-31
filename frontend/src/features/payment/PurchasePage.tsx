import { useViewedUser } from '@/features/user/hooks/useViewedUser'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { paymentAPI } from '@/api/payment'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { extractApiErrorMessage, extractI18nErrorMessage } from '@/utils/apiError'
import { saleQuoteChanged, planRateLabel } from '@/utils/billingRate'
import { isMobileDevice } from '@/utils/device'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import { formatPeakRateWindow, hasPeakRate, serverTimezoneLabel } from '@/utils/peak-rate'
import { platformBadgeClass, platformBadgeLightClass, platformLabel, platformTextClass } from '@/utils/platformColors'
import { formatBalanceRechargeMultiplier, formatRechargeBonusNumber, normalizeRechargeBonusMode, normalizeRechargeBonusTiers, quoteRechargeBonus } from '@/utils/rechargeBonus'
import type { CheckoutInfoResponse, CreateOrderResult, OrderType, SubscriptionPlan } from '@/types/payment'
import { cx } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import { AmountInput } from '@/components/payment/AmountInput'
import { PaymentMethodSelector } from '@/components/payment/PaymentMethodSelector'
import { PlanModelCatalog } from '@/components/payment/PlanModelCatalog'
import { SubscriptionPlanCard } from '@/components/payment/SubscriptionPlanCard'
import { useSupportReadonly } from '@/hooks/useSupportReadonly'
import { useQuoteRefresh } from '@/hooks/useQuoteRefresh'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { isBuiltInAlipayMethod, isBuiltInWxpayMethod } from './paymentUtils'
import './purchase.css'
import { PaymentStatusPanel } from './components/PaymentStatusPanel'
import { buildCreateOrderPayload, decidePaymentLaunch, emptyPaymentState, getVisibleMethods, normalizeVisibleMethod, PAYMENT_RECOVERY_STORAGE_KEY, readPaymentRecoverySnapshot, writePaymentRecoverySnapshot, type PaymentRecoverySnapshot } from './paymentFlow'
import { currencyFractionDigits, DEFAULT_PAYMENT_CURRENCY, formatPaymentAmount, normalizePaymentCurrency, openPaymentPopup, paymentAmountFormat, planValiditySuffix, sortMethods } from './paymentUtils'
import { buildPaymentErrorToastMessage, describePaymentScenarioError, shouldFallbackToDesktopQr } from './paymentUx'
import { hasWechatResumeQuery, parseWechatResumeRoute, stripWechatResumeQuery } from './paymentWechatResume'
import '@/styles/announcement-markdown.css'

const AMOUNTS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
const USD_AMOUNT_FORMAT = { minimumFractionDigits: 2, maximumFractionDigits: 2 }
const EMPTY_CHECKOUT: CheckoutInfoResponse = { methods: {}, global_min: 0, global_max: 0, plans: [], balance_disabled: false, balance_recharge_multiplier: 1, subscription_usd_to_cny_rate: 0, recharge_fee_rate: 0, help_text: '', help_image_url: '', stripe_publishable_key: '' }

type Tab = 'recharge' | 'subscription'
interface WeixinBridge { invoke(action: string, payload: Record<string, unknown>, callback: (result: Record<string, unknown>) => void): void }
interface CreateOptions { openid?: string; wechatResumeToken?: string; paymentType?: string; isResume?: boolean; mobileQrFallbackAttempted?: boolean }

export default function PurchasePage() {
  const { t, i18n } = useTranslation()
  const rechargeActionRef = useSupportReadonly<HTMLButtonElement>()
  const subscriptionActionRef = useSupportReadonly<HTMLButtonElement>()
  const navigate = useNavigate()
  const location = useLocation()
  const query = location.search
  const user = useViewedUser()
  const refreshUser = useAuthStore(state => state.refreshUser)
  const settings = useAppStore(state => state.cachedPublicSettings)
  const toast = useAppStore(state => state.showToast)
  const [checkout, setCheckout] = useState(EMPTY_CHECKOUT)
  const [initialized, setInitialized] = useState(false)
  const [tab, setTab] = useState<Tab>('subscription')
  const [amount, setAmount] = useState<number | null>(null)
  const [method, setMethod] = useState('')
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null)
  const [payment, setPayment] = useState<PaymentRecoverySnapshot>(emptyPaymentState)
  const [paying, setPaying] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  const [renewGroup, setRenewGroup] = useState<number | null>(null)
  const [preview, setPreview] = useState('')
  const submitLock = useRef(false)
  const mounted = useRef(true)
  const initializedOnce = useRef(false)
  const saleRequest = useRef(0)
  const checkoutRequest = useRef(0)
  const checkoutRef = useRef(checkout)
  const selectedPlanRef = useRef(selectedPlan)
  const methodRef = useRef(method)
  checkoutRef.current = checkout
  selectedPlanRef.current = selectedPlan
  methodRef.current = method
  const activeSubscriptionList = useSubscriptionStore(state => state.activeSubscriptions)
  const fetchActiveSubscriptions = useSubscriptionStore(state => state.fetchActiveSubscriptions)
  const checkoutQuery = useQuery({ queryKey: ['payment', 'checkout', i18n.language], placeholderData: previous => previous, queryFn: async () => {
    const { data } = await paymentAPI.getCheckoutInfo()
    return { ...data, plans: (data.plans || []).map(plan => ({ ...plan, features: plan.features || [] })) }
  } })

  const subscriptionEnabled = resolveFeatureFlag(settings, FeatureFlags.subscription)
  const tabs = useMemo(() => [...(subscriptionEnabled ? [{ value: 'subscription' as const, label: t('payment.tabSubscribe') }] : []), ...(!checkout.balance_disabled ? [{ value: 'recharge' as const, label: t('payment.tabTopUp') }] : [])], [subscriptionEnabled, checkout.balance_disabled, t])
  const visibleMethods = useMemo(() => getVisibleMethods(checkout.methods), [checkout.methods])
  const enabledMethods = useMemo(() => sortMethods(Object.keys(visibleMethods).map(type => ({ type }))).map(row => row.type), [visibleMethods])
  const selectedLimit = visibleMethods[method]
  const selectedCurrency = normalizePaymentCurrency(selectedLimit?.currency)
  const multiplier = Number.isFinite(checkout.balance_recharge_multiplier) && checkout.balance_recharge_multiplier > 0 ? checkout.balance_recharge_multiplier : 1
  const rate = Number.isFinite(checkout.subscription_usd_to_cny_rate) && checkout.subscription_usd_to_cny_rate > 0 ? checkout.subscription_usd_to_cny_rate : 0
  const tiers = useMemo(() => normalizeRechargeBonusTiers(checkout.recharge_bonus_tiers), [checkout.recharge_bonus_tiers])
  const bonusMode = normalizeRechargeBonusMode(checkout.recharge_bonus_mode)
  const validAmount = amount ?? 0
  const digits = currencyFractionDigits(selectedCurrency)
  const round = (value: number) => Math.round(value * 10 ** digits) / 10 ** digits
  const ceil = (value: number) => Math.ceil(value * 10 ** digits) / 10 ** digits
  const quote = quoteRechargeBonus(tiers, validAmount, { multiplier, mode: bonusMode, currencyDigits: digits })
  const payBase = quote.payBase
  const discount = round(validAmount - payBase)
  const feeRate = checkout.recharge_fee_rate || 0
  const feeAmount = feeRate > 0 && payBase > 0 ? Math.ceil((payBase * feeRate / 100) * 100) / 100 : 0
  const totalAmount = feeAmount > 0 ? round(payBase + feeAmount) : payBase
  const subPayment = (price: number, currency = selectedCurrency) => round(rate > 0 && currency === DEFAULT_PAYMENT_CURRENCY ? price * rate : price)
  const subFee = (price: number) => feeRate > 0 && price > 0 ? ceil(price * feeRate / 100) : 0
  const subTotal = (price: number, currency = selectedCurrency) => { const base = subPayment(price, currency); return feeRate > 0 && base > 0 ? round(base + subFee(base)) : base }
  const subPaymentAmount = selectedPlan ? subPayment(selectedPlan.price) : 0
  const subFeeAmount = selectedPlan ? subFee(subPaymentAmount) : 0
  const subTotalAmount = selectedPlan ? subTotal(selectedPlan.price) : 0
  const format = (value: number) => formatPaymentAmount(value, selectedCurrency, i18n.language)
  const fits = (value: number, type: string) => { if (value <= 0) return true; const limit = visibleMethods[type]; return !!limit && !(limit.single_min > 0 && value < limit.single_min) && !(limit.single_max > 0 && value > limit.single_max) }
  const available = (type: string, value: number) => visibleMethods[type]?.available !== false && fits(value, type)
  const methodOptions = enabledMethods.map(type => ({ type, display_name: visibleMethods[type]?.display_name, fee_rate: visibleMethods[type]?.fee_rate ?? 0, available: available(type, payBase) }))
  const subMethodOptions = selectedPlan ? enabledMethods.map(type => ({ type, display_name: visibleMethods[type]?.display_name, fee_rate: visibleMethods[type]?.fee_rate ?? 0, available: available(type, subTotal(selectedPlan.price, normalizePaymentCurrency(visibleMethods[type]?.currency))) })) : []
  const showActualPay = feeRate > 0 || discount > 0
  const showBonusRow = quote.mode !== 'discount' && quote.bonus > 0
  const showCreditedBalance = multiplier !== 1 || quote.percent > 0
  const canRecharge = validAmount > 0 && available(method, payBase)
  const canSubscribe = !!selectedPlan && available(method, subTotalAmount)
  const amountError = validAmount <= 0 ? '' : !enabledMethods.some(type => fits(payBase, type)) ? t('payment.amountNoMethod') : selectedLimit && selectedLimit.single_min > 0 && payBase < selectedLimit.single_min ? t('payment.amountTooLow', { min: format(selectedLimit.single_min) }) : selectedLimit && selectedLimit.single_max > 0 && payBase > selectedLimit.single_max ? t('payment.amountTooHigh', { max: format(selectedLimit.single_max) }) : ''
  const globalMin = enabledMethods.length && !enabledMethods.some(type => visibleMethods[type].single_min <= 0) ? Math.min(...enabledMethods.map(type => visibleMethods[type].single_min)) : 0
  const globalMax = enabledMethods.length && !enabledMethods.some(type => visibleMethods[type].single_max <= 0) ? Math.max(...enabledMethods.map(type => visibleMethods[type].single_max)) : 0

  const choosePlan = useCallback((plan: SubscriptionPlan | null) => {
    saleRequest.current += 1
    setSelectedPlan(plan)
    setError('')
    setHint('')
  }, [])
  const clearRecovery = () => { if (typeof window !== 'undefined') localStorage.removeItem(PAYMENT_RECOVERY_STORAGE_KEY) }
  const resetPayment = () => { setPaying(false); setPayment(emptyPaymentState()); clearRecovery() }
  const persist = (snapshot: PaymentRecoverySnapshot) => { setPayment(snapshot); setPaying(true); writePaymentRecoverySnapshot(localStorage, snapshot) }
  const toResult = async (snapshot: PaymentRecoverySnapshot) => {
    const params = new URLSearchParams()
    if (snapshot.orderId) params.set('order_id', String(snapshot.orderId))
    if (snapshot.outTradeNo) params.set('out_trade_no', snapshot.outTradeNo)
    if (snapshot.resumeToken) params.set('resume_token', snapshot.resumeToken)
    navigate(`/payment/result?${params.toString()}`)
  }
  const onSettled = (outcome: string) => { if (outcome !== 'success') clearRecovery() }
  const onSuccess = () => {
    const completed = { ...payment }
    clearRecovery()
    void refreshUser().catch(() => undefined)
    void checkoutQuery.refetch().catch(() => undefined)
    void fetchActiveSubscriptions(true).catch(() => undefined)
    void toResult(completed)
  }
  const onDone = () => { const wasSubscription = payment.orderType === 'subscription'; resetPayment(); choosePlan(null); setTab(wasSubscription || checkout.balance_disabled ? 'subscription' : 'recharge'); if (wasSubscription) void fetchActiveSubscriptions(true).catch(() => undefined) }

  const buildRoutes = (result: CreateOrderResult, visibleMethod: string) => {
    const stripeMethod = visibleMethod === 'stripe' ? '' : visibleMethod === 'wxpay' ? 'wechat_pay' : 'alipay'
    const stripe = result.client_secret && visibleMethod !== 'airwallex' ? `/payment/stripe?order_id=${result.order_id}${stripeMethod ? `&method=${stripeMethod}` : ''}${result.resume_token ? `&resume_token=${encodeURIComponent(result.resume_token)}` : ''}` : ''
    const airwallex = result.client_secret && result.intent_id ? `/payment/airwallex?order_id=${result.order_id}${result.out_trade_no ? `&out_trade_no=${encodeURIComponent(result.out_trade_no)}` : ''}${result.resume_token ? `&resume_token=${encodeURIComponent(result.resume_token)}` : ''}` : ''
    return { stripe, airwallex }
  }
  const buildOAuthUrl = (authorizeUrl: string, orderAmount: number, orderType: OrderType, planId?: number) => {
    try {
      const target = new URL(authorizeUrl, window.location.origin)
      const redirect = new URL(target.searchParams.get('redirect') || '/purchase', window.location.origin)
      redirect.searchParams.set('payment_type', normalizeVisibleMethod(methodRef.current) || methodRef.current || 'wxpay')
      redirect.searchParams.set('order_type', orderType)
      if (planId) redirect.searchParams.set('plan_id', String(planId)); else redirect.searchParams.delete('plan_id')
      if (orderAmount > 0) redirect.searchParams.set('amount', String(orderAmount)); else redirect.searchParams.delete('amount')
      target.searchParams.set('redirect', `${redirect.pathname}${redirect.search}`)
      return target.toString()
    } catch { return authorizeUrl }
  }

  const createOrder = useCallback(async (orderAmount: number, orderType: OrderType, planId?: number, options: CreateOptions = {}) => {
    if (submitLock.current || !mounted.current) return
    submitLock.current = true
    setSubmitting(true); setError(''); setHint('')
    const requestType = normalizeVisibleMethod(options.paymentType || methodRef.current) || options.paymentType || methodRef.current
    const currentCheckout = checkoutRef.current
    const currentPlan = selectedPlanRef.current
    const isWechat = /MicroMessenger/i.test(navigator.userAgent)
    try {
      const payload = buildCreateOrderPayload({ amount: orderAmount, paymentType: requestType, orderType, planId, origin: window.location.origin, isMobile: isMobileDevice(), isWechatBrowser: isWechat, forceQRCode: !!currentCheckout.alipay_force_qrcode && normalizeVisibleMethod(requestType) === 'alipay', mobilePrecreateDeepLink: currentCheckout.alipay_mobile_precreate_deep_link === true })
      if (options.openid) payload.openid = options.openid
      if (options.wechatResumeToken) payload.wechat_resume_token = options.wechatResumeToken
      if (orderType === 'subscription' && planId != null && currentPlan?.id === planId && currentPlan.model_catalog) payload.expected_billing_policy_version = currentPlan.model_catalog.policy_version
      const { data: result } = await paymentAPI.createOrder(payload)
      if (!mounted.current) return
      const routes = buildRoutes(result, requestType)
      const decision = decidePaymentLaunch(result, { visibleMethod: requestType, orderType, isMobile: isMobileDevice(), isWechatBrowser: isWechat, forceQRCode: !!currentCheckout.alipay_force_qrcode && requestType === 'alipay', mobilePrecreateDeepLink: currentCheckout.alipay_mobile_precreate_deep_link === true, stripePopupUrl: routes.stripe, stripeRouteUrl: routes.stripe, airwallexRouteUrl: routes.airwallex })
      if (decision.kind === 'wechat_oauth' && decision.oauth?.authorize_url) { window.location.href = buildOAuthUrl(decision.oauth.authorize_url, orderAmount, orderType, planId); return }
      if (decision.kind === 'unhandled') { setError(t('payment.notAvailable')); return }
      persist(decision.recovery)
      if (decision.kind === 'stripe_popup') { openPaymentPopup(decision.paymentState.payUrl); return }
      if (decision.kind === 'stripe_route' || decision.kind === 'airwallex_route') { window.location.href = decision.paymentState.payUrl; return }
      if (decision.kind === 'redirect_waiting') { if (isMobileDevice()) window.location.href = decision.paymentState.payUrl; else openPaymentPopup(decision.paymentState.payUrl); return }
      if (decision.kind === 'wechat_jsapi' && decision.jsapi) {
        try {
          const jsapi = await invokeWechatJsapi(decision.jsapi as Record<string, unknown>)
          const message = String(jsapi.err_msg || '').toLowerCase()
          if (!mounted.current) return
          if (message.includes('cancel')) { toast('info', t('payment.qr.cancelled')); resetPayment() }
          else if (message && !message.includes('ok')) throw { reason: 'WECHAT_JSAPI_FAILED', message }
          else { const snapshot = { ...decision.paymentState }; resetPayment(); await toResult(snapshot) }
        } catch (err) {
          if (!mounted.current) return
          resetPayment()
          const fallback = await attemptMobileFallback(err, { orderAmount, orderType, planId, paymentType: requestType, attempted: options.mobileQrFallbackAttempted === true })
          if (!fallback) throw err
        }
      }
    } catch (err: unknown) {
      if (!mounted.current) return
      const reason = typeof err === 'object' && err && 'reason' in err ? err.reason : undefined
      if (reason === 'BILLING_POLICY_CHANGED') { setError(t('billingRates.changed')); setHint('') }
      else if (reason === 'TOO_MANY_PENDING') { const metadata = (err as { metadata?: { max?: number } }).metadata; setError(t('payment.errors.tooManyPending', { max: metadata?.max || '' })); setHint('') }
      else if (reason === 'CANCEL_RATE_LIMITED') { setError(t('payment.errors.cancelRateLimited')); setHint('') }
      else if (await attemptMobileFallback(err, { orderAmount, orderType, planId, paymentType: requestType, attempted: options.mobileQrFallbackAttempted === true })) return
      else {
        const descriptor = describePaymentScenarioError(err, { paymentMethod: requestType, isMobile: isMobileDevice(), isWechatBrowser: isWechat })
        let messageText = error
        let hintText = hint
        if (descriptor) { messageText = t(descriptor.messageKey); hintText = descriptor.hintKey ? t(descriptor.hintKey) : '' }
        else messageText = extractI18nErrorMessage(err, t, 'payment.errors', extractApiErrorMessage(err, t('payment.result.failed')))
        setError(messageText); setHint(hintText)
        toast('error', buildPaymentErrorToastMessage(messageText, hintText))
      }
    } finally { submitLock.current = false; if (mounted.current) setSubmitting(false) }
  // Checkout confirmation/state is intentionally read at submit time; callback identity changes must not lock users out.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, t])

  const attemptMobileFallback = async (err: unknown, context: { orderAmount: number; orderType: OrderType; planId?: number; paymentType: string; attempted: boolean }): Promise<boolean> => {
    if (!shouldFallbackToDesktopQr(err, context.paymentType, context.attempted, isMobileDevice())) return false
    try {
      const visibleMethod = normalizeVisibleMethod(context.paymentType) || context.paymentType
      const payload = buildCreateOrderPayload({ amount: context.orderAmount, paymentType: visibleMethod, orderType: context.orderType, planId: context.planId, origin: window.location.origin, isMobile: false, isWechatBrowser: false })
      const currentPlan = selectedPlanRef.current
      if (context.orderType === 'subscription' && context.planId != null && currentPlan?.id === context.planId && currentPlan.model_catalog) payload.expected_billing_policy_version = currentPlan.model_catalog.policy_version
      const { data } = await paymentAPI.createOrder(payload)
      if (!mounted.current) return false
      const routes = buildRoutes(data, visibleMethod)
      const decision = decidePaymentLaunch(data, { visibleMethod, orderType: context.orderType, isMobile: false, isWechatBrowser: false, stripePopupUrl: routes.stripe, stripeRouteUrl: routes.stripe })
      if (decision.kind !== 'qr_waiting' || !decision.paymentState.qrCode) return false
      setError(''); setHint(''); persist(decision.recovery); toast('warning', t('payment.errors.mobilePaymentFallbackToQr')); return true
    } catch { return false }
  }

  const confirmSubscribe = async () => {
    if (!selectedPlan || submitLock.current) return
    const previous = selectedPlan
    const previousPay = subTotalAmount
    const previousCurrency = selectedCurrency
    const request = ++saleRequest.current
    submitLock.current = true
    setSubmitting(true); setError(''); setHint('')
    try {
      const { data } = await paymentAPI.getCheckoutInfo()
      if (!mounted.current || request !== saleRequest.current || selectedPlan?.id !== previous.id) return
      checkoutRef.current = data
      setCheckout(data)
      const current = data.plans.find(plan => plan.id === previous.id)
      if (!current) { choosePlan(null); setError(t('billingRates.unavailablePlan')); return }
      const freshCurrency = normalizePaymentCurrency(data.methods[methodRef.current]?.currency)
      const freshDigits = currencyFractionDigits(freshCurrency)
      const freshRate = Number.isFinite(data.subscription_usd_to_cny_rate) && data.subscription_usd_to_cny_rate > 0 ? data.subscription_usd_to_cny_rate : 0
      const freshBase = Math.round((freshRate > 0 && freshCurrency === DEFAULT_PAYMENT_CURRENCY ? current.price * freshRate : current.price) * 10 ** freshDigits) / 10 ** freshDigits
      const freshFee = data.recharge_fee_rate > 0 && freshBase > 0 ? Math.ceil((freshBase * data.recharge_fee_rate / 100) * 10 ** freshDigits) / 10 ** freshDigits : 0
      const freshTotal = freshFee > 0 ? Math.round((freshBase + freshFee) * 10 ** freshDigits) / 10 ** freshDigits : freshBase
      const freshLimit = data.methods[methodRef.current]
      const freshAvailable = freshLimit?.available !== false && !(freshLimit?.single_min > 0 && freshTotal < freshLimit.single_min) && !(freshLimit?.single_max > 0 && freshTotal > freshLimit.single_max)
      selectedPlanRef.current = current
      setSelectedPlan(current)
      if (saleQuoteChanged(previous, current) || previousPay !== freshTotal || previousCurrency !== freshCurrency || !freshAvailable) { setError(t('billingRates.changed')); return }
    } catch { if (mounted.current && request === saleRequest.current) setError(t('billingRates.refreshFailed')); return }
    finally { submitLock.current = false; if (mounted.current) setSubmitting(false) }
    if (mounted.current && selectedPlan?.id === previous.id) await createOrder(previous.price, 'subscription', previous.id)
  }

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; saleRequest.current += 1; checkoutRequest.current += 1 } }, [])
  useEffect(() => {
    if (!checkoutQuery.data || initializedOnce.current) return
    initializedOnce.current = true
    checkoutRef.current = checkoutQuery.data
    setCheckout(checkoutQuery.data)
    const sorted = sortMethods(Object.keys(getVisibleMethods(checkoutQuery.data.methods)).map(type => ({ type })))
    if (sorted[0]) setMethod(sorted[0].type)
    const params = new URLSearchParams(query)
    if (!adminSupportContext.value) {
      if (hasWechatResumeQuery(Object.fromEntries(params))) localStorage.removeItem(PAYMENT_RECOVERY_STORAGE_KEY)
      const routeToken = params.get('resume_token') || params.get('wechat_resume_token') || undefined
      const restored = readPaymentRecoverySnapshot(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY), { resumeToken: routeToken })
      if (restored) {
        setPayment(restored); setPaying(true)
        const restoredMethod = normalizeVisibleMethod(restored.paymentType) || (getVisibleMethods(checkoutQuery.data.methods)[restored.paymentType] ? restored.paymentType : '')
        if (restoredMethod) setMethod(restoredMethod)
      } else localStorage.removeItem(PAYMENT_RECOVERY_STORAGE_KEY)
    }
    if (params.get('tab') === 'recharge' && !checkoutQuery.data.balance_disabled) setTab('recharge')
    else if (params.get('tab') === 'subscription' && subscriptionEnabled) {
      setTab('subscription')
      const group = Number(params.get('group'))
      if (group > 0) { const plans = checkoutQuery.data.plans.filter(plan => plan.group_id === group); if (plans.length === 1) setSelectedPlan(plans[0]); else if (plans.length > 1) setRenewGroup(group) }
    }
    const resume = adminSupportContext.value ? null : parseWechatResumeRoute(Object.fromEntries(params), checkoutQuery.data.plans, validAmount)
    if (resume) {
      methodRef.current = resume.paymentType
      setMethod(resume.paymentType)
      if (resume.orderType === 'balance' && resume.orderAmount > 0) setAmount(resume.orderAmount)
      if (resume.orderType === 'subscription' && resume.planId) {
        const plan = checkoutQuery.data.plans.find(item => item.id === resume.planId) ?? null
        selectedPlanRef.current = plan
        setSelectedPlan(plan)
      }
      const next = stripWechatResumeQuery(Object.fromEntries(params))
      const search = new URLSearchParams(next as Record<string, string>).toString()
      navigate(`${location.pathname}${search ? `?${search}` : ''}`, { replace: true })
      if (resume.wechatResumeToken) void createOrder(0, resume.orderType, resume.planId, { wechatResumeToken: resume.wechatResumeToken, paymentType: resume.paymentType, isResume: true })
      else if (resume.orderAmount > 0 && resume.openid) void createOrder(resume.orderAmount, resume.orderType, resume.planId, { openid: resume.openid, paymentType: resume.paymentType, isResume: true })
    }
    setInitialized(true)
    if (subscriptionEnabled) void fetchActiveSubscriptions().catch(() => undefined)
    // Initial route/recovery processing must happen exactly once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutQuery.data])
  // Locale changes only refresh translated display text; selected prices, methods,
  // recovery state and any draft stay untouched.
  useEffect(() => {
    if (!initializedOnce.current || !checkoutQuery.data) return
    const names = new Map(checkoutQuery.data.plans.map(plan => [plan.id, plan.group_name]))
    setCheckout(previous => ({ ...previous, plans: previous.plans.map(plan => names.has(plan.id) ? { ...plan, group_name: names.get(plan.id)! } : plan) }))
    setSelectedPlan(previous => previous && names.has(previous.id) ? { ...previous, group_name: names.get(previous.id)! } : previous)
  }, [checkoutQuery.data])
  useEffect(() => {
    if (!checkoutQuery.isError) return
    toast('error', extractI18nErrorMessage(checkoutQuery.error, t, 'payment.errors', t('common.error')))
    setInitialized(true)
  // Report each failed load once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutQuery.isError, checkoutQuery.errorUpdatedAt])
  // Refresh displayed request-time quotes while the page stays visible.
  useQuoteRefresh(async () => {
    if (!initializedOnce.current || paying || submitting) return
    const request = ++saleRequest.current
    const { data } = await paymentAPI.getCheckoutInfo()
    if (request !== saleRequest.current || !mounted.current) return
    const plans = (data.plans || []).map(plan => ({ ...plan, features: plan.features || [] }))
    setCheckout(previous => ({ ...previous, plans }))
    const current = selectedPlanRef.current
    if (current) {
      const updated = plans.find(plan => plan.id === current.id)
      if (!updated) { choosePlan(null); setError(t('billingRates.unavailablePlan')) }
      else if (saleQuoteChanged(current, updated)) { selectedPlanRef.current = updated; setSelectedPlan(updated); setError(t('billingRates.changed')) }
      else { selectedPlanRef.current = updated; setSelectedPlan(updated) }
    }
  })
  useEffect(() => { if (tabs.length && !tabs.some(item => item.value === tab)) { if (tab === 'subscription') choosePlan(null); setTab(tabs[0].value) } }, [tabs, tab, choosePlan])
  useEffect(() => {
    if (payBase <= 0 || fits(payBase, method)) return
    const next = enabledMethods.find(type => fits(payBase, type))
    if (next) setMethod(next)
  // fit reads live checkout limits; payBase/method changes are the relevant invalidation signals.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payBase, method, enabledMethods, visibleMethods])

  const paymentButtonClass = !method ? 'btn-primary' : isBuiltInAlipayMethod(method) ? 'btn-alipay' : isBuiltInWxpayMethod(method) ? 'btn-wxpay' : method === 'stripe' ? 'btn-stripe' : method === 'airwallex' ? 'btn-airwallex' : 'btn-primary'
  const selectedPlatform = selectedPlan?.group_platform || ''
  const planBadgeClass = platformBadgeClass(selectedPlatform)
  const planTextClass = platformTextClass(selectedPlatform)
  const renderedHelpText = checkout.help_text ? DOMPurify.sanitize(marked.parse(checkout.help_text || '', { async: false, gfm: true, breaks: false }) as string) : ''
  const renderedBonusNotice = (() => {
    const raw = (checkout.recharge_bonus_notice || '').trim()
    return raw ? DOMPurify.sanitize(marked.parse(raw, { async: false, gfm: true, breaks: true }) as string) : ''
  })()
  const activeSubs = activeSubscriptionList
  const selecting = !paying
  const showHelp = (checkout.help_text || checkout.help_image_url) && selecting && !selectedPlan
  const showRedeemShop = checkout.redeem_purchase_enabled && checkout.redeem_purchase_url && selecting && !selectedPlan
  const renewalPlans = renewGroup == null ? [] : checkout.plans.filter(plan => plan.group_id === renewGroup)

  if (!initialized) return <div className="payment-page workspace-page">
    <div className="card workspace-shell workspace-scroll items-center justify-center py-14">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-500 border-t-transparent" />
    </div>
  </div>

  return <div className="payment-page workspace-page">
    {/* Tab Switcher (hide during payment and subscription confirm) */}
    {tabs.length > 1 && selecting && !selectedPlan && <WorkspaceTabs className="workspace-shell payment-tabs" value={tab} tabs={tabs} label={`${t('payment.tabSubscribe')} / ${t('payment.tabTopUp')}`} onChange={setTab} />}
    <div className="workspace-shell workspace-scroll payment-activity" data-testid="payment-activity" tabIndex={0}>
      {error && <div role="alert" className="card workspace-shell border border-amber-300 p-3 text-sm text-amber-800 dark:border-amber-700 dark:text-amber-200">
        <p>{error}</p>
        {hint && <p className="mt-1">{hint}</p>}
      </div>}
      {/* Payment in progress (shared by recharge and subscription) */}
      {paying ? <PaymentStatusPanel {...payment} amount={payment.amount || undefined} payAmount={payment.payAmount || undefined} qrCode={payment.qrCode} expiresAt={payment.expiresAt} paymentType={payment.paymentType} payUrl={payment.payUrl || undefined} orderType={payment.orderType || undefined} currency={payment.currency || selectedCurrency} outTradeNo={payment.outTradeNo || undefined} mobileAlipayDeepLink={payment.alipayMobilePrecreateDeepLink} onDone={onDone} onSuccess={onSuccess} onSettled={onSettled} />
        : <>
          {/* Neither top-up nor subscriptions available */}
          {tabs.length === 0 ? <div className="card workspace-shell py-10 text-center">
            <p className="surface-muted">{t('payment.billingUnavailable')}</p>
          </div>
            : tab === 'recharge' ? <div className={validAmount > 0 && enabledMethods.length > 0 ? 'payment-layout' : 'payment-main'}>
              <div className="payment-main">
                {/* Recharge Account Card */}
                <div className="card workspace-shell bg-linear-to-br from-primary-500/[0.07] via-transparent to-cyan-500/[0.05] p-3.5 sm:p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-primary-500 to-primary-700 text-white shadow-lg shadow-primary-500/25"><Icon name="user" /></span>
                    <div className="min-w-0">
                      <p className="text-xs font-medium surface-muted">{t('payment.rechargeAccount')}</p>
                      <p className="mt-0.5 text-base font-semibold text-gray-900 dark:text-white">{user?.username || ''}</p>
                      <p className="mt-0.5 text-sm font-medium tabular-nums text-green-600 dark:text-green-400">{t('payment.currentBalance')}: {user?.balance?.toFixed(2) || '0.00'}</p>
                    </div>
                  </div>
                </div>
                {enabledMethods.length === 0 ? <div className="card workspace-shell state-card">
                  <p className="surface-muted">{t('payment.notAvailable')}</p>
                </div> : <>
                  <div className="card workspace-shell p-4">
                    {/* Recharge bonus campaign copy (admin Markdown, rendered only when set) */}
                    {renderedBonusNotice && <div className="mb-3.5 rounded-xl border border-amber-200 bg-amber-50/[0.15] px-3.5 py-2.5 text-sm leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100 [&_a]:font-medium [&_a]:underline [&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold [&_ol]:my-1 [&_ol]:ml-5 [&_ol]:list-decimal [&_p]:my-1 [&_strong]:font-semibold [&_ul]:my-1 [&_ul]:ml-5 [&_ul]:list-disc"
                      data-testid="recharge-bonus-notice" dangerouslySetInnerHTML={{ __html: renderedBonusNotice }} />}
                    <AmountInput value={amount} onChange={setAmount} amounts={AMOUNTS} min={globalMin} max={globalMax} bonusTiers={tiers} bonusMode={bonusMode} multiplier={multiplier} currency={selectedCurrency} />
                    {amountError && <p className="mt-2 text-xs text-amber-600 dark:text-amber-300">{amountError}</p>}
                  </div>
                  {enabledMethods.length >= 1 && <div className="card workspace-shell p-4">
                    <PaymentMethodSelector methods={methodOptions} selected={method} onSelect={setMethod} />
                  </div>}
                </>}
              </div>
              {enabledMethods.length > 0 && validAmount > 0 && <aside className="payment-side">
                <div className="card workspace-shell payment-summary p-4">
                  <div className="space-y-2 text-sm tabular-nums">
                    <div className="flex justify-between">
                      <span className="surface-muted">{t('payment.paymentAmount')}</span>
                      <span className={discount > 0 ? 'text-gray-400 line-through dark:text-gray-500' : 'text-gray-900 dark:text-white'}><NumberFlowValue value={validAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                    </div>
                    {discount > 0 && <div className="flex justify-between" data-testid="recharge-discount-row">
                      <span className="surface-muted">{t('payment.rechargeBonus.discountLabelWithPercent', { percent: formatRechargeBonusNumber(quote.percent) })}</span>
                      <span className="font-medium text-red-600 dark:text-red-400">-<NumberFlowValue value={discount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                    </div>}
                    {feeRate > 0 && <div className="flex justify-between">
                      <span className="surface-muted">{t('payment.fee')} ({feeRate}%)</span>
                      <span className="text-gray-900 dark:text-white"><NumberFlowValue value={feeAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                    </div>}
                    {showActualPay && <div className="flex justify-between border-t border-[var(--surface-edge)] pt-2">
                      <span className="font-medium surface-muted">{t('payment.actualPay')}</span>
                      <span className="text-lg font-bold text-primary-600 dark:text-primary-400"><NumberFlowValue value={totalAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                    </div>}
                    {showBonusRow && <div className={cx('flex justify-between', !showActualPay && 'border-t border-[var(--surface-edge)] pt-2')} data-testid="recharge-bonus-row">
                      <span className="surface-muted">{t('payment.rechargeBonus.amountLabelWithPercent', { percent: formatRechargeBonusNumber(quote.percent) })}</span>
                      <span className="font-medium text-red-600 dark:text-red-400"><NumberFlowValue value={quote.bonus} format={USD_AMOUNT_FORMAT} locales="en-US" prefix="+$" /></span>
                    </div>}
                    {showCreditedBalance && <div className={cx('flex justify-between', !showActualPay && !showBonusRow && 'border-t border-[var(--surface-edge)] pt-2')} data-testid="recharge-credited-row">
                      <span className="surface-muted">{t('payment.creditedBalance')}</span>
                      <span className={quote.percent > 0 ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-900 dark:text-white'}><NumberFlowValue value={quote.credited} format={USD_AMOUNT_FORMAT} locales="en-US" prefix="$" /></span>
                    </div>}
                    {multiplier !== 1 && <p className="border-t border-[var(--surface-edge)] pt-2 text-xs surface-muted">
                      {t('payment.rechargeRatePreview', { currency: selectedCurrency, usd: formatBalanceRechargeMultiplier(multiplier) })}
                    </p>}
                  </div>
                </div>
              </aside>}
            </div>
              : tab === 'subscription' ? (selectedPlan ? (
                <div className="payment-layout">
                  <div className="payment-main">
                    {/* Subscription confirm (inline, replaces plan list) */}
                    <div className="card workspace-shell p-4">
                      {/* Header: platform badge + plan name */}
                      <div className="mb-2.5 flex flex-wrap items-center gap-2">
                        <span className={cx('rounded-lg border px-2 py-0.5 text-xs font-medium', planBadgeClass)}>{platformLabel(selectedPlatform)}</span>
                        <h3 className="text-base font-bold text-gray-900 dark:text-white">{selectedPlan.name}</h3>
                      </div>
                      {/* Price */}
                      <div className="flex items-baseline gap-2">
                        {selectedPlan.original_price ? <span className="text-sm line-through surface-muted"><NumberFlowValue value={subPayment(selectedPlan.original_price)} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span> : null}
                        <span className={cx('text-2xl font-bold', planTextClass)}><NumberFlowValue value={subPaymentAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                        <span className="text-sm surface-muted">/ {planValiditySuffix(selectedPlan, t)}</span>
                      </div>
                      {/* Description */}
                      {selectedPlan.description && <p className="mt-1.5 text-sm leading-relaxed surface-muted">{selectedPlan.description}</p>}
                      {/* Rate + Limits grid */}
                      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                        <div>
                          <span className="text-xs surface-muted">{t('payment.planCard.rate')}</span>
                          <div className="flex items-baseline">
                            <span className={cx('text-lg font-bold', planTextClass)}>{planRateLabel(selectedPlan) ?? t('billingRates.unknown')}</span>
                          </div>
                        </div>
                        {hasPeakRate(selectedPlan) && <div>
                          <span className="text-xs surface-muted">{t('payment.planCard.peakRate')}</span>
                          <div className="text-sm font-semibold text-amber-700 dark:text-amber-300">{formatPeakRateWindow(selectedPlan, serverTimezoneLabel(settings?.server_utc_offset))}</div>
                        </div>}
                        {selectedPlan.daily_limit_usd != null && <div>
                          <span className="text-xs surface-muted">{t('payment.planCard.dailyLimit')}</span>
                          <div className="text-lg font-semibold text-gray-800 dark:text-gray-200">${selectedPlan.daily_limit_usd}</div>
                        </div>}
                        {selectedPlan.weekly_limit_usd != null && <div>
                          <span className="text-xs surface-muted">{t('payment.planCard.weeklyLimit')}</span>
                          <div className="text-lg font-semibold text-gray-800 dark:text-gray-200">${selectedPlan.weekly_limit_usd}</div>
                        </div>}
                        {selectedPlan.monthly_limit_usd != null && <div>
                          <span className="text-xs surface-muted">{t('payment.planCard.monthlyLimit')}</span>
                          <div className="text-lg font-semibold text-gray-800 dark:text-gray-200">${selectedPlan.monthly_limit_usd}</div>
                        </div>}
                        {selectedPlan.five_hour_limit_usd != null && <div>
                          <span className="text-xs surface-muted">{t('payment.planCard.fiveHourLimit')}</span>
                          <div className="text-lg font-semibold text-gray-800 dark:text-gray-200">${selectedPlan.five_hour_limit_usd}</div>
                        </div>}
                        {selectedPlan.daily_limit_usd == null && selectedPlan.weekly_limit_usd == null && selectedPlan.monthly_limit_usd == null && selectedPlan.five_hour_limit_usd == null && <div>
                          <span className="text-xs surface-muted">{t('payment.planCard.quota')}</span>
                          <div className="text-lg font-semibold text-gray-800 dark:text-gray-200">{t('payment.planCard.unlimited')}</div>
                        </div>}
                      </div>
                    </div>
                    <PlanModelCatalog catalog={selectedPlan.model_catalog} />
                    {enabledMethods.length >= 1 && <div className="card workspace-shell p-4">
                      <PaymentMethodSelector methods={subMethodOptions} selected={method} onSelect={setMethod} />
                    </div>}
                  </div>
                  <aside className="payment-side">
                    <div className="card workspace-shell payment-summary p-4">
                      <div className="space-y-1.5 text-sm tabular-nums">
                        <div className="flex justify-between">
                          <span className="surface-muted">{t('payment.amountLabel')}</span>
                          <span className="text-gray-900 dark:text-white"><NumberFlowValue value={subPaymentAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                        </div>
                        {feeRate > 0 && selectedPlan.price > 0 && <div className="flex justify-between">
                          <span className="surface-muted">{t('payment.fee')} ({feeRate}%)</span>
                          <span className="text-gray-900 dark:text-white"><NumberFlowValue value={subFeeAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                        </div>}
                        <div className="flex justify-between border-t border-[var(--surface-edge)] pt-2">
                          <span className="font-medium surface-muted">{t('payment.actualPay')}</span>
                          <span className="text-lg font-bold text-primary-600 dark:text-primary-400"><NumberFlowValue value={subTotalAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>
                        </div>
                      </div>
                    </div>
                  </aside>
                </div>
              ) : <>
                {/* Plan list */}
                {checkout.plans.length === 0 ? <div className="card workspace-shell state-card">
                  <Icon name="gift" size="xl" className="mx-auto mb-2.5 text-gray-300 dark:text-dark-600" />
                  <p className="surface-muted">{t('payment.noPlans')}</p>
                </div> : <div className="payment-plan-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5">
                  {checkout.plans.map((plan, index) => <SubscriptionPlanCard key={plan.id} catalog recommended={index === 0} plan={plan} activeSubscriptions={activeSubs} onSelect={choosePlan} />)}
                </div>}
                {/* Active subscriptions (compact, below plan list) */}
                {activeSubs.length > 0 && <div className="card workspace-shell p-3.5">
                  <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide surface-muted">{t('payment.activeSubscription')}</p>
                  <div className="space-y-2">
                    {activeSubs.map(sub => <div key={sub.id} className="surface-subcard flex items-center gap-3 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-gray-900 dark:text-white">{sub.group?.name || t('payment.groupFallback', { id: sub.group_id })}</span>
                          <span className={cx('shrink-0 rounded-lg px-1.5 py-0.5 text-[9px] font-medium', platformBadgeLightClass(sub.group?.platform || ''))}>{platformLabel(sub.group?.platform || '')}</span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 text-[11px] tabular-nums surface-muted">
                          <span>{t('payment.planCard.rate')}: ×{sub.group?.rate_multiplier ?? 1}</span>
                          {hasPeakRate(sub.group) && <span>{t('payment.planCard.peakRate')}: {formatPeakRateWindow(sub.group, serverTimezoneLabel(settings?.server_utc_offset))}</span>}
                          {sub.group?.daily_limit_usd == null && sub.group?.weekly_limit_usd == null && sub.group?.monthly_limit_usd == null && sub.group?.five_hour_limit_usd == null && <span>{t('payment.planCard.quota')}: {t('payment.planCard.unlimited')}</span>}
                          {sub.expires_at ? <span>{t('userSubscriptions.daysRemaining', { days: Math.max(0, Math.ceil((new Date(sub.expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24))) })}</span> : <span>{t('userSubscriptions.noExpiration')}</span>}
                        </div>
                      </div>
                      <span className="badge badge-success shrink-0 text-[10px]">{t('userSubscriptions.status.active')}</span>
                    </div>)}
                  </div>
                </div>}
              </>) : null}
        </>}
      {showHelp && <div className="card workspace-shell p-3.5">
        <div className="flex flex-col items-center gap-2.5">
          {checkout.help_image_url && <img src={checkout.help_image_url} alt="" className="h-40 max-w-full cursor-pointer rounded-lg object-contain transition-opacity hover:opacity-80" onClick={() => setPreview(checkout.help_image_url)} />}
          {checkout.help_text && <div className="markdown-body w-full overflow-x-auto break-words" dangerouslySetInnerHTML={{ __html: renderedHelpText }} />}
        </div>
      </div>}
      {showRedeemShop && <div className="card workspace-shell flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">{t('featureExtensions.purchaseTitle')}</h2>
          <p className="mt-1.5 text-sm surface-muted">{t('featureExtensions.purchaseDescription')}</p>
        </div>
        {checkout.redeem_purchase_mode === 'iframe'
          ? <Link to="/purchase/redeem-shop" className="btn btn-primary shrink-0 whitespace-nowrap">{t('featureExtensions.purchaseButton')}</Link>
          : <a href={checkout.redeem_purchase_url} target="_blank" rel="noopener noreferrer" className="btn btn-primary shrink-0 whitespace-nowrap">{t('featureExtensions.purchaseButton')}</a>}
      </div>}
    </div>
    {selecting && tabs.length > 0 && tab === 'recharge' && enabledMethods.length > 0 ? <div className="card workspace-shell workspace-fixed payment-checkout-action p-3" data-testid="recharge-checkout-action-card">
      <button ref={rechargeActionRef} type="button" data-testid="recharge-checkout-action" className={cx('btn btn-lg w-full text-sm font-medium', paymentButtonClass)} disabled={!canRecharge || submitting}
        onClick={() => { if (canRecharge && !submitting) void createOrder(validAmount, 'balance') }}>
        {submitting ? <span className="flex items-center justify-center gap-2">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          {t('common.processing')}
        </span> : <span>{t('payment.createOrder')} <NumberFlowValue value={totalAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>}
      </button>
    </div> : selecting && tab === 'subscription' && selectedPlan ? <div className="card workspace-shell workspace-fixed payment-checkout-action flex flex-col gap-2 p-3" data-testid="subscription-checkout-action-card">
      <button ref={subscriptionActionRef} type="button" data-testid="subscription-checkout-action" className={cx('btn btn-lg w-full text-sm font-medium', paymentButtonClass)} disabled={!canSubscribe || submitting}
        onClick={() => { void confirmSubscribe() }}>
        {submitting ? <span className="flex items-center justify-center gap-2">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          {t('common.processing')}
        </span> : <span>{t('payment.createOrder')} <NumberFlowValue value={subTotalAmount} format={paymentAmountFormat(selectedCurrency)} locales={i18n.language} /></span>}
      </button>
      <button type="button" className="btn btn-secondary w-full" onClick={() => choosePlan(null)}>{t('common.cancel')}</button>
    </div> : null}
    {/* Renewal Plan Selection Modal */}
    {renewGroup != null && <div className="fixed inset-0 z-50 flex items-center justify-center p-3 surface-overlay" onClick={event => { if (event.target === event.currentTarget) setRenewGroup(null) }}>
      <div className="glass-surface relative flex max-h-full w-full max-w-lg flex-col border border-[var(--surface-edge)] bg-linear-to-br from-primary-500/[0.05] via-transparent to-transparent p-4 sm:p-5">
        <button type="button" className="absolute right-3 top-3 rounded-xl p-1 transition-colors hover:surface-hover hover:text-gray-600 dark:hover:text-gray-200 surface-muted" onClick={() => setRenewGroup(null)}>
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
        <h3 className="text-gradient mb-3 shrink-0 text-base font-semibold">{t('payment.selectPlan')}</h3>
        <div className="min-h-0 space-y-3 overflow-y-auto">
          {renewalPlans.map(plan => <SubscriptionPlanCard key={plan.id} plan={plan} activeSubscriptions={activeSubs} onSelect={next => { setRenewGroup(null); choosePlan(next) }} />)}
        </div>
      </div>
    </div>}
    {/* Image Preview Overlay */}
    {preview && <div className="fixed inset-0 z-[60] flex items-center justify-center surface-overlay" onClick={() => setPreview('')}>
      <img src={preview} alt="" className="max-h-[85vh] max-w-[90vw] rounded-xl object-contain shadow-2xl" />
    </div>}
  </div>
}

function getBridge(): WeixinBridge | undefined { return (window as Window & { WeixinJSBridge?: WeixinBridge }).WeixinJSBridge }
function waitForBridge(timeout = 4000): Promise<WeixinBridge | null> {
  const existing = getBridge(); if (existing) return Promise.resolve(existing)
  return new Promise(resolve => {
    let settled = false
    const finish = (bridge: WeixinBridge | null) => { if (settled) return; settled = true; document.removeEventListener('WeixinJSBridgeReady', ready); document.removeEventListener('onWeixinJSBridgeReady', ready); window.clearTimeout(timer); resolve(bridge) }
    const ready = () => finish(getBridge() ?? null)
    const timer = window.setTimeout(() => finish(getBridge() ?? null), timeout)
    document.addEventListener('WeixinJSBridgeReady', ready); document.addEventListener('onWeixinJSBridgeReady', ready)
  })
}
async function invokeWechatJsapi(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const bridge = await waitForBridge()
  if (!bridge) throw new Error('WECHAT_JSAPI_UNAVAILABLE')
  return new Promise(resolve => bridge.invoke('getBrandWCPayRequest', payload, result => resolve(result || {})))
}
