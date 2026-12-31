import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import QRCode from 'qrcode'
import { paymentAPI } from '@/api/payment'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { useAppStore } from '@/stores/app'
import { Button, LoadingSpinner } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import alipayIcon from '@/assets/icons/alipay.svg'
import wxpayIcon from '@/assets/icons/wxpay.svg'
import paymentIcon from '@/assets/icons/payment.svg'
import type { PaymentOrder } from '@/types/payment'
import { createAlipayDeepLinkLauncher, type AlipayDeepLinkLauncher, type AlipayDeepLinkState } from '../alipayDeepLink'
import { currencySymbol, isBuiltInAlipayMethod, isBuiltInWxpayMethod, normalizePaymentCurrency, openPaymentPopup, paymentAmountFormat } from '../paymentUtils'

export interface PaymentStatusPanelProps {
  orderId: number
  amount?: number
  payAmount?: number
  qrCode: string
  expiresAt: string
  paymentType: string
  payUrl?: string
  orderType?: string
  currency?: string
  outTradeNo?: string
  mobileAlipayDeepLink?: boolean
  onDone: () => void
  onSuccess: () => void
  onSettled: (outcome: PaymentOutcome) => void
}
export type PaymentOutcome = 'success' | 'cancelled' | 'expired'
const SUCCESS = new Set(['COMPLETED', 'PAID', 'RECHARGING'])
const TERMINAL = new Set(['EXPIRED', 'CANCELLED', 'FAILED'])
const VERIFY_RETRY_INTERVAL_MS = 15000
const VERIFY_RETRY_MAX_ATTEMPTS = 6
const AMOUNT_FORMAT = { minimumFractionDigits: 2, maximumFractionDigits: 2 }

export function PaymentStatusPanel(props: PaymentStatusPanelProps) {
  const { t, i18n } = useTranslation()
  const showError = useAppStore(state => state.showToast)
  const [outcome, setOutcome] = useState<PaymentOutcome | null>(null)
  const [paidOrder, setPaidOrder] = useState<PaymentOrder | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [deepLinkState, setDeepLinkState] = useState<AlipayDeepLinkState>('idle')
  const [fallbackVisible, setFallbackVisible] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const cancelLock = useRef(false)
  const active = useRef(true)
  const outcomeRef = useRef<PaymentOutcome | null>(null)
  const callbackRef = useRef(props)
  callbackRef.current = props
  const isAlipay = isBuiltInAlipayMethod(props.paymentType)
  const isWxpay = isBuiltInWxpayMethod(props.paymentType)
  const deepLink = props.mobileAlipayDeepLink === true && isAlipay && !!props.qrCode
  const showQR = !!props.qrCode && (!deepLink || fallbackVisible)
  const countdown = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`
  const scanTitle = isAlipay ? t('payment.qr.scanAlipay') : isWxpay ? t('payment.qr.scanWxpay') : t('payment.qr.scanToPay')
  const scanHint = isAlipay ? t('payment.qr.scanAlipayHint') : isWxpay ? t('payment.qr.scanWxpayHint') : ''
  const logo = isAlipay ? alipayIcon : isWxpay ? wxpayIcon : paymentIcon
  const logoBg = isAlipay ? 'bg-[#00AEEF]' : isWxpay ? 'bg-[#2BB741]' : 'bg-gray-400'

  const settle = (next: PaymentOutcome, order?: PaymentOrder) => {
    if (outcomeRef.current) return
    outcomeRef.current = next
    active.current = false
    if (order) setPaidOrder(order)
    setOutcome(next)
    callbackRef.current.onSettled(next)
    if (next === 'success') callbackRef.current.onSuccess()
  }

  useEffect(() => {
    active.current = true
    outcomeRef.current = null
    setOutcome(null)
    const seconds = props.expiresAt ? Math.floor((Date.parse(props.expiresAt) - Date.now()) / 1000) : 1800
    const initial = Number.isFinite(seconds) ? Math.max(0, seconds) : 1800
    setRemaining(initial)
    if (initial <= 0) { settle('expired'); return }
    const deadline = Date.now() + initial * 1000
    let pollInFlight = false
    let verifyAttempts = 0
    let lastVerifyAt = 0
    let launcher: AlipayDeepLinkLauncher | null = null
    const countdownTimer = window.setInterval(() => {
      const value = Math.max(0, Math.floor((deadline - Date.now()) / 1000))
      setRemaining(value)
      if (value <= 0) { active.current = false; settle('expired'); window.clearInterval(pollTimer); window.clearInterval(countdownTimer) }
    }, 1000)
    const poll = async () => {
      if (!active.current || pollInFlight || !callbackRef.current.orderId) return
      pollInFlight = true
      try {
        let order = await paymentAPI.getOrder(callbackRef.current.orderId).then(response => response.data).catch(() => null)
        if (!active.current || !order) return
        if ((isAlipay || isWxpay) && order.status === 'PENDING' && order.out_trade_no && verifyAttempts < VERIFY_RETRY_MAX_ATTEMPTS && Date.now() - lastVerifyAt >= VERIFY_RETRY_INTERVAL_MS) {
          lastVerifyAt = Date.now()
          verifyAttempts += 1
          order = await paymentAPI.verifyOrder(order.out_trade_no).then(response => response.data).catch(() => order)
        }
        if (!active.current || !order) return
        if (SUCCESS.has(order.status)) { window.clearInterval(pollTimer); window.clearInterval(countdownTimer); settle('success', order) }
        else if (TERMINAL.has(order.status)) { window.clearInterval(pollTimer); window.clearInterval(countdownTimer); settle(order.status === 'CANCELLED' ? 'cancelled' : 'expired') }
      } finally { pollInFlight = false }
    }
    const pollTimer = window.setInterval(poll, 3000)
    if (props.mobileAlipayDeepLink && isAlipay && props.qrCode) {
      launcher = createAlipayDeepLinkLauncher({ qrCode: props.qrCode, document, lifecycleTarget: window, userAgent: navigator.userAgent, assignLocation: url => window.location.assign(url), onStateChange: state => {
        if (!active.current) return
        setDeepLinkState(state)
        setFallbackVisible(state === 'fallback')
      } })
      launcher.launch()
    }
    return () => {
      active.current = false
      window.clearInterval(pollTimer)
      window.clearInterval(countdownTimer)
      launcher?.dispose()
    }
    // A new order is a distinct payment lifecycle. Callback changes must not restart polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.orderId])

  useEffect(() => {
    if (!showQR || !canvasRef.current || !props.qrCode) return
    void QRCode.toCanvas(canvasRef.current, props.qrCode, { width: 220, margin: 2, errorCorrectionLevel: 'M' }).catch(() => undefined)
  }, [showQR, props.qrCode])

  const cancel = async () => {
    if (!props.orderId || cancelLock.current) return
    cancelLock.current = true
    setCancelling(true)
    try {
      await paymentAPI.cancelOrder(props.orderId)
      if (!active.current) return
      settle('cancelled')
    } catch (error) {
      if (active.current) showError('error', extractI18nErrorMessage(error, t, 'payment.errors', t('common.error')))
    } finally { cancelLock.current = false; if (active.current) setCancelling(false) }
  }
  const done = () => { active.current = false; props.onDone() }
  const reopen = () => { if (props.payUrl) openPaymentPopup(props.payUrl) }
  const reopenAlipay = () => { window.location.assign(buildAlipayLink(props.qrCode)) }
  const saveQR = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const link = document.createElement('a')
    link.href = canvas.toDataURL('image/png')
    link.download = `alipay-${props.outTradeNo || props.orderId}.png`
    document.body.appendChild(link); link.click(); link.remove()
  }

  if (outcome === 'success') return <div className="card centered-card state-card">
    <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-500/25"><Icon name="checkCircle" size="lg" /></span>
    <p className="text-lg font-bold text-green-600">{props.orderType === 'subscription' ? t('payment.result.subscriptionSuccess') : t('payment.result.success')}</p>
    {paidOrder && <div className="surface-subcard mt-2 w-full space-y-2 p-4 text-left text-sm">
      <Row label={t('payment.orders.orderId')} value={`#${paidOrder.id}`} />
      {paidOrder.out_trade_no && <Row label={t('payment.orders.orderNo')} value={paidOrder.out_trade_no} />}
      <Row label={t('payment.orders.amount')} value={<NumberFlowValue value={paidOrder.amount ?? props.amount ?? 0} format={AMOUNT_FORMAT} locales="en-US" prefix={currencySymbol('USD')} />} />
      <Row label={t('payment.orders.payAmount')} value={<NumberFlowValue value={paidOrder.pay_amount} format={paymentAmountFormat(normalizePaymentCurrency(paidOrder.currency))} locales={i18n.language} />} />
    </div>}
    <Button className="mt-3" onClick={done}>{t('common.confirm')}</Button>
  </div>
  if (outcome === 'cancelled' || outcome === 'expired') return <div className="card centered-card state-card">
    <span className={`mx-auto flex h-14 w-14 items-center justify-center rounded-xl text-white shadow-lg ${outcome === 'cancelled' ? 'bg-linear-to-br from-amber-400 to-amber-600 shadow-amber-500/25' : 'bg-linear-to-br from-rose-400 to-rose-600 shadow-rose-500/25'}`}><Icon name={outcome === 'cancelled' ? 'xCircle' : 'clock'} size="lg" /></span>
    <p className="text-lg font-bold">{outcome === 'cancelled' ? t('payment.qr.cancelled') : t('payment.qr.expired')}</p>
    <p className="text-sm surface-muted">{outcome === 'cancelled' ? t('payment.qr.cancelledDesc') : t('payment.qr.expiredDesc')}</p>
    <Button className="mt-3" onClick={done}>{t('common.confirm')}</Button>
  </div>
  if (deepLink && !fallbackVisible) return <div className="centered-card flex flex-col gap-[var(--shell-gap)]">
    <div className="card state-card">
      {deepLinkState === 'launching' ? <LoadingSpinner size="lg" /> : <p className="text-lg font-semibold">{t('payment.qr.alipayContinueInApp')}</p>}
      <p className="text-sm surface-muted">{deepLinkState === 'launching' ? t('payment.qr.alipayOpening') : t('payment.qr.alipayWaitingHint')}</p>
      {deepLinkState === 'backgrounded' && <Button className="mt-2" onClick={reopenAlipay}>{t('payment.qr.reopenAlipay')}</Button>}
    </div>
    <div className="card p-4 text-center"><p className="text-sm surface-muted">{t('payment.qr.expiresIn')}</p><p className="text-2xl font-bold tabular-nums">{countdown}</p><p className="text-xs surface-muted">{t('payment.qr.waitingPayment')}</p></div>
  </div>
  return <div className="centered-card flex flex-col gap-[var(--shell-gap)]">
    {showQR ? <div className="card flex flex-col items-center gap-4 bg-linear-to-br from-primary-500/[0.05] via-transparent to-cyan-500/[0.05] p-6">
      <p className="text-lg font-semibold">{scanTitle}</p>
      <div className="relative rounded-xl border border-primary-500/20 surface-opaque p-4">
        <canvas ref={canvasRef} className="mx-auto" />
        <span className={`pointer-events-none absolute inset-0 flex items-center justify-center`}><span className={`rounded-full p-2 shadow ring-2 ring-white ${logoBg}`}><img src={logo} alt="" className="h-5 w-5 brightness-0 invert" /></span></span>
      </div>
      {scanHint && <p className="text-center text-sm surface-muted">{scanHint}</p>}
      {props.payUrl && <Button variant="secondary" onClick={reopen}>{t('payment.qr.openPayWindow')}</Button>}
    </div> : <div className="card flex flex-col items-center gap-4 p-6"><LoadingSpinner size="lg" /><p className="text-sm surface-muted">{t('payment.qr.payInNewWindowHint')}</p>{props.payUrl && <Button variant="secondary" onClick={reopen}>{t('payment.qr.openPayWindow')}</Button>}</div>}
    <div className="card p-4 text-center"><p className="text-sm surface-muted">{t('payment.qr.expiresIn')}</p><p className="text-2xl font-bold tabular-nums">{countdown}</p><p className="text-xs surface-muted">{t('payment.qr.waitingPayment')}</p></div>
    {deepLink && fallbackVisible && <div className="grid gap-2 sm:grid-cols-2"><Button onClick={reopenAlipay}>{t('payment.qr.reopenAlipay')}</Button><Button variant="secondary" onClick={saveQR}>{t('payment.qr.saveQRCode')}</Button></div>}
    <Button variant="secondary" className="w-full" loading={cancelling} onClick={cancel}>{t('payment.qr.cancelOrder')}</Button>
  </div>
}
function Row({ label, value }: { label: string; value: ReactNode }) { return <div className="flex justify-between gap-3"><span className="surface-muted">{label}</span><span className="min-w-0 break-all text-right font-medium">{value}</span></div> }
function buildAlipayLink(qr: string) { return `alipays://platformapi/startapp?saId=10000007&qrcode=${encodeURIComponent(qr)}` }
