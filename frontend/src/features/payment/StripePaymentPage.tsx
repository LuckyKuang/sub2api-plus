import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PaymentLoadError } from './components/PaymentLoadError'
import type { Stripe, StripeElements } from '@stripe/stripe-js'
import { paymentAPI } from '@/api/payment'
import { usePaymentStore } from '@/stores/payment'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { isMobileDevice } from '@/utils/device'
import { Button, LoadingSpinner } from '@/components/common/primitives'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { readPaymentRecoverySnapshot } from './paymentFlow'
import { normalizePaymentCurrency, paymentAmountFormat } from './paymentUtils'

type StripeWithWechat = Stripe & { confirmWechatPayPayment(clientSecret: string, options: Record<string, unknown>): Promise<{ error?: { message?: string }; paymentIntent?: { status: string; next_action?: { wechat_pay_display_qr_code?: { image_data_url?: string } } } }> }
export default function StripePaymentPage() {
  const [params] = useSearchParams()
  const identity = ['order_id', 'method', 'resume_token'].map(name => params.get(name))
  return <StripeCheckout key={JSON.stringify(identity)} params={params} />
}

function StripeCheckout({ params }: { params: URLSearchParams }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const orderId = Number(params.get('order_id')) || 0
  const method = params.get('method') || ''
  const resumeToken = params.get('resume_token') || undefined
  const isPopup = !!method
  const restored = typeof window !== 'undefined' ? readPaymentRecoverySnapshot(localStorage.getItem('payment.recovery.current'), { resumeToken }) : null
  const clientSecret = orderId && restored?.orderId === orderId ? restored.clientSecret : ''
  const [order, setOrder] = useState<Awaited<ReturnType<typeof paymentAPI.getOrder>>['data']>()
  const [loading, setLoading] = useState(true)
  const [initError, setInitError] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [ready, setReady] = useState(false)
  const [success, setSuccess] = useState(false)
  const [wechatQr, setWechatQr] = useState('')
  const [redirecting, setRedirecting] = useState(false)
  const active = useRef(true)
  const initialized = useRef(false)
  const confirmLock = useRef(false)
  const stripeRef = useRef<Stripe | null>(null)
  const elementsRef = useRef<StripeElements | null>(null)
  const paymentElementRef = useRef<{ destroy(): void | Promise<void> } | null>(null)
  const pollRef = useRef<number | ReturnType<typeof setInterval> | null>(null)
  const closeRef = useRef<number | ReturnType<typeof setTimeout> | null>(null)
  const showElement = method !== 'alipay' && method !== 'wechat_pay'
  const currency = normalizePaymentCurrency(order?.currency || restored?.currency)
  const returnUrl = () => `${window.location.origin}/payment/result?order_id=${orderId}&status=success`

  const scheduleClose = () => {
    if (!active.current || closeRef.current) return
    closeRef.current = window.setTimeout(() => {
      if (!active.current) return
      if (window.opener) window.close(); else navigate(`/payment/result?order_id=${orderId}&status=success`)
    }, 2000)
  }
  const startPolling = () => {
    if (!active.current || pollRef.current || !orderId) return
    let inFlight = false
    pollRef.current = window.setInterval(async () => {
      if (!active.current || inFlight) return
      inFlight = true
      try {
        const { data } = await paymentAPI.getOrder(orderId)
        if (!active.current) return
        if (data.status === 'PAID' || data.status === 'COMPLETED') { window.clearInterval(pollRef.current!); pollRef.current = null; setSuccess(true); setWechatQr(''); scheduleClose() }
      } catch { /* retry transient failures */ } finally { inFlight = false }
    }, 3000)
  }
  const confirmWechat = async (stripe: StripeWithWechat, secret: string) => {
    setRedirecting(true)
    const result = await stripe.confirmWechatPayPayment(secret, { payment_method_options: { wechat_pay: { client: isMobileDevice() ? 'mobile_web' : 'web' } } })
    if (!active.current) return
    setRedirecting(false)
    if (result.error) { setError(result.error.message || t('payment.result.failed')); return }
    const qr = result.paymentIntent?.next_action?.wechat_pay_display_qr_code?.image_data_url
    if (qr) { setWechatQr(qr); startPolling() }
    else if (result.paymentIntent?.status === 'succeeded') { setSuccess(true); scheduleClose() }
    else setError(t('payment.result.failed'))
  }
  const confirmAlipay = async (stripe: Stripe, secret: string) => {
    setRedirecting(true)
    const { error: resultError } = await stripe.confirmAlipayPayment(secret, { return_url: returnUrl() })
    if (!active.current) return
    setRedirecting(false)
    if (resultError) setError(resultError.message || t('payment.result.failed'))
  }

  useEffect(() => {
    active.current = true
    if (!orderId || !clientSecret) { setLoading(false); setInitError(t('payment.stripeMissingParams')); return }
    let disposed = false
    const init = async () => {
      try {
        const { data } = await paymentAPI.getOrder(orderId)
        if (disposed) return
        setOrder(data)
        await usePaymentStore.getState().fetchConfig()
        if (!active.current || disposed) return
        const publishableKey = usePaymentStore.getState().config?.stripe_publishable_key
        if (!publishableKey) { setInitError(t('payment.stripeNotConfigured')); return }
        const { loadStripe } = await import('@stripe/stripe-js/pure')
        const stripe = await loadStripe(publishableKey)
        if (!active.current || disposed) return
        if (!stripe) { setInitError(t('payment.stripeLoadFailed')); return }
        stripeRef.current = stripe
        setLoading(false)
        if (method === 'alipay') await confirmAlipay(stripe, clientSecret)
        else if (method === 'wechat_pay') await confirmWechat(stripe as StripeWithWechat, clientSecret)
      } catch (err) { if (active.current && !disposed) setInitError(extractI18nErrorMessage(err, t, 'payment.errors', t('payment.stripeLoadFailed'))) }
      finally { if (active.current && !disposed) setLoading(false) }
    }
    void init()
    return () => {
      disposed = true; active.current = false
      if (pollRef.current) window.clearInterval(pollRef.current)
      if (closeRef.current) window.clearTimeout(closeRef.current)
      const element = paymentElementRef.current
      paymentElementRef.current = null
      if (element) void Promise.resolve(element.destroy()).catch(() => undefined)
    }
    // SDK confirmation belongs to one order; callback/query state changes must not re-confirm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, clientSecret, method])

  useEffect(() => {
    const stripe = stripeRef.current
    if (loading || !showElement || !stripe || initialized.current || !document.getElementById('stripe-payment-element')) return
    initialized.current = true
    const elements = stripe.elements({ clientSecret, appearance: { theme: document.documentElement.classList.contains('dark') ? 'night' : 'stripe', variables: { borderRadius: '8px' } } })
    elementsRef.current = elements
    const element = elements.create('payment', { layout: 'tabs', paymentMethodOrder: ['alipay', 'wechat_pay', 'card', 'link'] } as Record<string, unknown>)
    paymentElementRef.current = element
    element.on('ready', () => { if (active.current) setReady(true) })
    element.mount('#stripe-payment-element')
  }, [loading, showElement, clientSecret])

  const pay = async () => {
    if (!stripeRef.current || !elementsRef.current || confirmLock.current || !ready) return
    confirmLock.current = true
    setSubmitting(true); setError('')
    try {
      const { error: resultError } = await stripeRef.current.confirmPayment({ elements: elementsRef.current, confirmParams: { return_url: returnUrl() }, redirect: 'if_required' })
      if (!active.current) return
      if (resultError) setError(resultError.message || t('payment.result.failed'))
      else { setSuccess(true); scheduleClose() }
    } catch (err) { if (active.current) setError(extractI18nErrorMessage(err, t, 'payment.errors', t('payment.result.failed'))) }
    finally { confirmLock.current = false; if (active.current) setSubmitting(false) }
  }
  const content = <div className={'centered-card space-y-6 py-8' + (isPopup ? ' px-4' : '')}>
    {loading ? <div className="flex items-center justify-center py-20"><LoadingSpinner size="lg" /></div>
      : initError ? <PaymentLoadError title={t('payment.stripeLoadFailed')} message={initError} /> : <>
      {order && <div className="card overflow-hidden"><div className="bg-linear-to-br from-[#635bff] to-[#4f46e5] p-6 text-center text-white"><p className="text-sm text-indigo-100">{t('payment.actualPay')}</p><p className="mt-1 text-3xl font-bold tabular-nums"><NumberFlowValue value={order.pay_amount} format={paymentAmountFormat(currency)} locales={i18n.language} /></p></div></div>}
      {wechatQr && <div className="card flex flex-col items-center gap-4 p-6"><p className="text-lg font-semibold">{t('payment.qr.scanWxpay')}</p><img src={wechatQr} alt="WeChat Pay QR" className="aspect-square w-56 max-w-full rounded-xl" /><p className="text-sm surface-muted">{t('payment.qr.waitingPayment')}</p></div>}
      {redirecting && <div className="card flex flex-col items-center gap-4 p-6"><LoadingSpinner size="lg" /><p className="text-sm surface-muted">{t('payment.qr.payInNewWindowHint')}</p></div>}
      {success && <div className="card state-card"><span className="mx-auto flex h-16 w-16 items-center justify-center rounded-xl bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-500/25"><svg aria-hidden="true" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg></span><p className="text-lg font-bold text-green-600">{t('payment.result.success')}</p><p className="text-sm surface-muted">{t('payment.stripeSuccessProcessing')}</p></div>}
      {showElement && !success && !redirecting && <div className="card p-6"><div id="stripe-payment-element" className="min-h-[200px]" />{error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}<Button className="mt-6 w-full" loading={submitting} disabled={!ready} onClick={() => { void pay() }}>{t('payment.stripePay')}</Button><Button variant="secondary" className="mt-3 w-full" onClick={() => navigate('/purchase')}>{t('payment.result.backToRecharge')}</Button></div>}
      {error && !showElement && <div role="alert" className="card state-card text-red-600">{error}<Button variant="secondary" className="mt-3 w-full" onClick={() => navigate('/purchase')}>{t('payment.result.backToRecharge')}</Button></div>}
    </>}
  </div>
  return isPopup ? <main className="min-h-screen bg-canvas">{content}</main> : content
}
