import { paymentMethodI18nKey } from './paymentUx'
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { paymentAPI, type PublicOrderResult, type PublicOrderVerifyResult } from '@/api/payment'
import type { OrderStatus, PaymentOrder } from '@/types/payment'
import { useAuthStore } from '@/stores/auth'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { Button, LoadingSpinner } from '@/components/common/primitives'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { clearPaymentRecoverySnapshot, readPaymentRecoverySnapshot, PAYMENT_RECOVERY_STORAGE_KEY, type PaymentRecoverySnapshot } from './paymentFlow'
import { formatPaymentAmount, normalizePaymentCurrency, paymentAmountFormat } from './paymentUtils'
import { OrderStatusBadge } from '@/components/payment/OrderStatusBadge'

type ResolvedOrder = PaymentOrder | PublicOrderResult | PublicOrderVerifyResult
interface ReturnInfo { outTradeNo: string; money: string; type: string; tradeStatus: string }
const SUCCESS = new Set(['COMPLETED', 'PAID', 'RECHARGING'])
const PENDING = new Set(['PENDING', 'CREATED', 'WAITING', 'PROCESSING'])
const REFRESHABLE = new Set([...PENDING, 'PAID', 'RECHARGING'])
const MAX_ATTEMPTS = 15
export default function PaymentResultPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const resumeToken = params.get('resume_token') || ''
  const routeOrderId = Number(params.get('order_id')) || 0
  const routeOutTradeNo = params.get('out_trade_no') || ''
  const legacy = params.get('trade_status') || ''
  const refreshUser = useAuthStore(state => state.refreshUser)
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)
  const fetchActiveSubscriptions = useSubscriptionStore(state => state.fetchActiveSubscriptions)
  const snapshot = useMemo<PaymentRecoverySnapshot | null>(() => {
    if (typeof window === 'undefined') return null
    const raw = localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)
    if (!raw) return null
    if (resumeToken) return readPaymentRecoverySnapshot(raw, { resumeToken })
    if (!routeOrderId && !routeOutTradeNo) return null
    const restored = readPaymentRecoverySnapshot(raw)
    if (!restored || (routeOrderId > 0 && restored.orderId !== routeOrderId) || (routeOutTradeNo && restored.outTradeNo !== routeOutTradeNo)) return null
    return restored
  }, [resumeToken, routeOrderId, routeOutTradeNo])
  const context = { snapshot, resumeToken, routeOrderId, routeOutTradeNo, legacy, params }
  const queryKey = ['payment', 'result', resumeToken, routeOrderId, routeOutTradeNo, legacy, params.toString()]
  const resultIdentity = queryKey.join('|')
  const lastOrder = useRef<ResolvedOrder | null>(null)
  const lastIdentity = useRef(resultIdentity)
  const resolvedOrderId = useRef(0)
  const refreshed = useRef(false)
  const disposed = useRef(false)
  const orderQuery = useQuery({ queryKey, staleTime: 0, queryFn: async ({ signal }) => {
    if (lastIdentity.current !== resultIdentity) {
      lastIdentity.current = resultIdentity
      lastOrder.current = null
      resolvedOrderId.current = 0
      refreshed.current = false
    }
    const isObsolete = () => disposed.current || signal.aborted || lastIdentity.current !== resultIdentity
    if (isObsolete()) return { order: null, returnInfo: null }
    const resolved = await resolveOrder(context, isObsolete, resolvedOrderId.current)
    if (isObsolete()) return { order: null, returnInfo: null }
    // A null poll result is transient until fulfillment finishes; keep the last
    // observed payload so polling continues until a terminal status arrives.
    if (!resolved.order && !resolved.returnInfo && lastOrder.current && REFRESHABLE.has(String(lastOrder.current.status || '').toUpperCase())) {
      return { order: lastOrder.current, returnInfo: null }
    }
    if (resolved.order) {
      lastOrder.current = resolved.order
      if ('id' in resolved.order && Number.isSafeInteger(resolved.order.id) && resolved.order.id > 0) resolvedOrderId.current = resolved.order.id
    }
    return resolved
  } })
  const order = orderQuery.data?.order ?? null
  const returnInfo = orderQuery.data?.returnInfo ?? null
  const currency = normalizePaymentCurrency(order && 'currency' in order ? order.currency || snapshot?.currency : snapshot?.currency)
  const attempts = useRef(0)
  const restoredOrderId = snapshot?.orderId

  const normalizedStatus = String(order?.status || '').toUpperCase()
  const pending = !!order && PENDING.has(normalizedStatus)
  // Payment can be accepted before the balance or subscription is credited.
  const needsStatusRefresh = !!order && REFRESHABLE.has(normalizedStatus)
  const refetchOrder = orderQuery.refetch
  const clearRecoveryIfRestored = useCallback(() => {
    if (typeof window === 'undefined' || !restoredOrderId) return
    const current = readPaymentRecoverySnapshot(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY))
    if (current?.orderId !== restoredOrderId) return
    clearPaymentRecoverySnapshot(localStorage)
  }, [restoredOrderId])
  const refreshOnce = useCallback((resolved: ResolvedOrder | null) => {
    if (!resolved || refreshed.current || resolved.status !== 'COMPLETED') return
    const isSubscription = 'order_type' in resolved && resolved.order_type === 'subscription'
    if (isSubscription) {
      refreshed.current = true
      if (isAuthenticated) {
        void fetchActiveSubscriptions(true).catch(() => undefined)
      }
      return
    }
    if ('order_type' in resolved && resolved.order_type !== 'balance') return
    refreshed.current = true
    void refreshUser().catch(() => undefined)
  }, [fetchActiveSubscriptions, isAuthenticated, refreshUser])
  useEffect(() => {
    if (order) refreshOnce(order)
    if (order && !PENDING.has(order.status.toUpperCase())) clearRecoveryIfRestored()
    else if (!order && returnInfo) clearRecoveryIfRestored()
  }, [order, returnInfo, refreshOnce, clearRecoveryIfRestored])
  useEffect(() => {
    disposed.current = false
    return () => { disposed.current = true }
  }, [])
  useEffect(() => { attempts.current = 0 }, [resultIdentity])
  useEffect(() => {
    if (!needsStatusRefresh || attempts.current >= MAX_ATTEMPTS) return
    let cancelled = false
    let timer: number | undefined
    const run = async () => {
      if (cancelled || attempts.current >= MAX_ATTEMPTS) return
      attempts.current += 1
      await refetchOrder()
      if (cancelled) return
      // The timer is intentionally scheduled after settlement to avoid overlapping refreshes.
      timer = window.setTimeout(run, 2000)
    }
    timer = window.setTimeout(run, 2000)
    return () => { cancelled = true; if (timer) window.clearTimeout(timer) }
  }, [needsStatusRefresh, refetchOrder, resultIdentity])

  if (orderQuery.isPending) return <main className="flex min-h-screen items-center justify-center"><LoadingSpinner size="lg" /></main>
  const success = !!order && SUCCESS.has(order.status.toUpperCase())
  const title = success ? t('payment.result.success') : pending ? t('payment.result.processing') : t('payment.result.failed')
  const base = order && 'pay_amount' in order && order.fee_rate > 0 ? Math.round((order.pay_amount / (1 + order.fee_rate / 100)) * 100) / 100 : order && 'pay_amount' in order ? order.pay_amount : 0
  const fee = order && 'pay_amount' in order ? Math.round((order.pay_amount - base) * 100) / 100 : 0
  const bonus = order && 'bonus_amount' in order && typeof order.bonus_amount === 'number' && order.bonus_amount > 0 ? order.bonus_amount : 0
  return <main className="flex min-h-screen items-center justify-center bg-canvas p-4 md:p-6 lg:p-8">
    <section className="card centered-card w-full min-w-0 max-w-md space-y-6 p-5 sm:p-8">
    <div className="text-center">
      <div className={`mx-auto flex h-20 w-20 items-center justify-center rounded-xl shadow-lg ${success ? 'bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-emerald-500/25' : pending ? 'bg-linear-to-br from-amber-400 to-amber-600 text-white shadow-amber-500/25' : 'bg-linear-to-br from-rose-400 to-rose-600 text-white shadow-rose-500/25'}`}>
        {pending ? <div className="h-10 w-10 animate-spin rounded-full border-4 border-white border-t-transparent" />
          : <svg aria-hidden="true" className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d={success ? 'M5 13l4 4L19 7' : 'M6 18L18 6M6 6l12 12'} />
          </svg>}
      </div>
      <h1 className="mt-4 text-2xl font-bold text-gray-900 dark:text-white">{title}</h1>
      {pending && <p className="mt-2 text-sm surface-muted">{t('payment.result.processingHint')}</p>}
    </div>
    {order && <div className="surface-subcard space-y-3 p-4 text-sm tabular-nums">
      {'id' in order && <Row label={t('payment.orders.orderId')} value={`#${order.id}`} />}
      {order.out_trade_no && <Row label={t('payment.orders.orderNo')} value={order.out_trade_no} />}
      {'pay_amount' in order && <><Row label={t('payment.orders.baseAmount')} value={<NumberFlowValue value={base} format={paymentAmountFormat(currency)} locales={i18n.language} />} />{fee > 0 && <Row label={`${t('payment.orders.fee')} (${order.fee_rate}%)`} value={<NumberFlowValue value={fee} format={paymentAmountFormat(currency)} locales={i18n.language} />} />}<Row label={t('payment.orders.payAmount')} value={<NumberFlowValue value={order.pay_amount} format={paymentAmountFormat(currency)} locales={i18n.language} />} />{bonus > 0 && <Row label={t('payment.orders.bonusAmount')} value={`+$${bonus.toFixed(2)}`} />}{(order.amount !== order.pay_amount || bonus > 0) && <Row label={t('payment.orders.creditedAmount')} value={order.order_type === 'balance' ? `$${order.amount.toFixed(2)}` : formatPaymentAmount(order.amount, currency, i18n.language)} />}</>}
      {'payment_type' in order && order.payment_type && <Row label={t('payment.orders.paymentMethod')} value={t(paymentMethodI18nKey(order.payment_type), { defaultValue: order.payment_type })} />}
      <Row label={t('payment.orders.status')} value={<OrderStatusBadge status={order.status.toUpperCase() as OrderStatus} />} />
    </div>}
    {!order && returnInfo && <div className="surface-subcard space-y-3 p-4 text-sm">{returnInfo.outTradeNo && <Row label={t('payment.orders.orderId')} value={returnInfo.outTradeNo} />}{returnInfo.money && <Row label={t('payment.orders.payAmount')} value={<NumberFlowValue value={Number(returnInfo.money) || 0} format={paymentAmountFormat(currency)} locales={i18n.language} />} />}{returnInfo.type && <Row label={t('payment.orders.paymentMethod')} value={t(paymentMethodI18nKey(returnInfo.type), { defaultValue: returnInfo.type })} />}</div>}
    <div className="flex flex-col gap-3 sm:flex-row"><Button variant="secondary" className="flex-1" onClick={() => navigate('/purchase')}>{t('payment.result.backToRecharge')}</Button><Button className="flex-1" onClick={() => navigate('/orders')}>{t('payment.result.viewOrders')}</Button></div>
  </section></main>
}
function Row({ label, value }: { label: string; value: ReactNode }) { return <div className="flex justify-between gap-3"><span className="shrink-0 surface-muted">{label}</span><span className="min-w-0 break-all text-right font-medium">{value}</span></div> }

async function resolveOrder(context: { snapshot: PaymentRecoverySnapshot | null; resumeToken: string; routeOrderId: number; routeOutTradeNo: string; legacy: string; params: URLSearchParams }, isDisposed: () => boolean, resolvedOrderId: number): Promise<{ order: ResolvedOrder | null; returnInfo: ReturnInfo | null }> {
  const { snapshot, resumeToken, routeOrderId, routeOutTradeNo, legacy, params } = context
  const empty = { order: null, returnInfo: null }
  let orderId = resolvedOrderId || snapshot?.orderId || 0
  const outTradeNo = routeOutTradeNo || snapshot?.outTradeNo || ''
  let order: ResolvedOrder | null = null
  let resumeFailed = false
  if (resumeToken) {
    try { order = (await paymentAPI.resolveOrderPublicByResumeToken(resumeToken)).data } catch { resumeFailed = true; if (!resolvedOrderId && routeOrderId > 0) orderId = routeOrderId }
    if (isDisposed()) return empty
  } else if (routeOrderId > 0) {
    orderId = routeOrderId
  }
  if (!order && orderId && (!resumeToken || routeOrderId > 0 || resolvedOrderId > 0)) {
    try { order = (await paymentAPI.getOrder(orderId)).data } catch { /* try legacy fallback */ }
    if (isDisposed()) return empty
  }
  const hasLegacy = legacy.trim() !== ''
  const publicOutTradeNo = !!outTradeNo && (hasLegacy || routeOrderId > 0 || orderId > 0)
  if (!order && publicOutTradeNo && (!resumeToken || resumeFailed)) {
    try { order = (await paymentAPI.verifyOrder(outTradeNo)).data } catch {
      if (isDisposed()) return empty
      try { order = (await paymentAPI.verifyOrderPublic(outTradeNo)).data } catch { order = null }
    }
    if (isDisposed()) return empty
  }
  if (!order && !orderId && outTradeNo && hasLegacy) return { order: null, returnInfo: { outTradeNo, money: params.get('money') || '', type: params.get('type') || '', tradeStatus: legacy } }
  return { order, returnInfo: null }
}
