import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import type { Stripe } from '@stripe/stripe-js'
import { paymentAPI } from '@/api/payment'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { isMobileDevice } from '@/utils/device'
import { Button } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'

type StripeWithWechat = Stripe & { confirmWechatPayPayment(secret: string, options: Record<string, unknown>): Promise<{ error?: { message?: string }; paymentIntent?: { status: string } }> }
const AMOUNT_FORMAT = { minimumFractionDigits: 2, maximumFractionDigits: 2 }
export default function StripePopupPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const orderId = params.get('order_id') || ''
  const method = params.get('method') || 'alipay'
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [hint, setHint] = useState(t('payment.stripePopup.redirecting'))
  const initialized = useRef(false)
  const active = useRef(true)
  const timers = useRef<Array<number>>([])
  const poll = useRef<number | ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    active.current = true
    const onMessage = (event: MessageEvent) => {
      if (!active.current || event.origin !== window.location.origin) return
      // Only the opener that created this popup may provide credentials.
      if (!window.opener || event.source !== window.opener) return
      if (event.data?.type !== 'STRIPE_POPUP_INIT') return
      const data = event.data as { clientSecret?: unknown; publishableKey?: unknown }
      if (typeof data.clientSecret !== 'string' || typeof data.publishableKey !== 'string') {
        initialized.current = true
        window.removeEventListener('message', onMessage)
        timers.current.forEach(clearTimeout); timers.current = []
        setError(t('payment.stripeMissingParams'))
        return
      }
      window.removeEventListener('message', onMessage)
      if (initialized.current) return
      initialized.current = true
      timers.current.forEach(clearTimeout); timers.current = []
      void initStripe(data.clientSecret, data.publishableKey)
    }
    window.addEventListener('message', onMessage)
    if (window.opener) window.opener.postMessage({ type: 'STRIPE_POPUP_READY' }, window.location.origin)
    timers.current.push(window.setTimeout(() => { if (active.current && !initialized.current) setError(t('payment.stripePopup.timeout')) }, 15000))
    return () => {
      active.current = false
      window.removeEventListener('message', onMessage)
      timers.current.forEach(clearTimeout); timers.current = []
      if (poll.current) window.clearInterval(poll.current)
    }
    // Initialization is a one-shot popup handshake; translated error text may change independently.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const initStripe = async (clientSecret: string, publishableKey: string) => {
    if (!clientSecret || !publishableKey) { setError(t('payment.stripeMissingParams')); return }
    try {
      const { loadStripe } = await import('@stripe/stripe-js/pure')
      const stripe = await loadStripe(publishableKey)
      if (!active.current) return
      if (!stripe) { setError(t('payment.stripeLoadFailed')); return }
      if (method === 'alipay') {
        const result = await stripe.confirmAlipayPayment(clientSecret, { return_url: `${window.location.origin}/payment/result?order_id=${orderId}&status=success` })
        if (active.current && result.error) setError(result.error.message || t('payment.result.failed'))
      } else if (method === 'wechat_pay') {
        setHint(t('payment.stripePopup.loadingQr'))
        const result = await (stripe as StripeWithWechat).confirmWechatPayPayment(clientSecret, { payment_method_options: { wechat_pay: { client: isMobileDevice() ? 'mobile_web' : 'web' } } })
        if (!active.current) return
        if (result.error) setError(result.error.message || t('payment.result.failed'))
        else if (result.paymentIntent?.status === 'succeeded') complete()
        else startPolling()
      } else setError(t('payment.stripeMissingParams'))
    } catch (err) { if (active.current) setError(extractI18nErrorMessage(err, t, 'payment.errors', t('payment.stripeLoadFailed'))) }
  }
  const complete = () => {
    if (!active.current) return
    setSuccess(true)
    if (poll.current) { window.clearInterval(poll.current); poll.current = null }
    timers.current.push(window.setTimeout(() => { if (active.current) window.close() }, 2000))
  }
  const startPolling = () => {
    if (!active.current || poll.current || !orderId || !Number.isFinite(Number(orderId))) return
    let inFlight = false
    poll.current = window.setInterval(async () => {
      if (!active.current || inFlight) return
      inFlight = true
      try {
        const { data } = await paymentAPI.getOrder(Number(orderId))
        if (!active.current) return
        if (data.status === 'PAID' || data.status === 'COMPLETED') complete()
      } catch { /* ignore transient polling errors */ } finally { inFlight = false }
    }, 3000)
  }
  const amount = params.get('amount')
  const color = method === 'alipay' ? '#00AEEF' : method === 'wechat_pay' ? '#07C160' : '#635bff'
  return <main className="flex min-h-screen items-center justify-center bg-canvas p-4 md:p-6 lg:p-8">
    <section className="card centered-card w-full min-w-0 max-w-md space-y-4 p-6">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-linear-to-br from-primary-500 to-primary-700 text-white shadow-lg shadow-primary-500/25"><Icon name="creditCard" size="md" /></span>
      {amount && <div className="text-center">
        <p className="break-all text-3xl font-bold tabular-nums" style={{ color }}><NumberFlowValue value={Number(amount)} format={AMOUNT_FORMAT} locales="en-US" prefix="¥" /></p>
        {orderId && <p className="mt-1 break-all text-sm tabular-nums surface-muted">{t('payment.orders.orderId')}: {orderId}</p>}
      </div>}
      {error ? <div className="space-y-3">
        <p role="alert" className="modal-section border-red-200 bg-red-50/[0.15] text-sm text-red-600 dark:border-red-700 dark:bg-red-900/30 dark:text-red-400">{error}</p>
        <Button variant="secondary" className="w-full" style={{ color }} onClick={() => window.close()}>{t('common.close')}</Button>
      </div> : success ? <div className="space-y-3 py-4 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-xl bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-500/25">
          <svg aria-hidden="true" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <p className="text-sm surface-muted">{t('payment.result.success')}</p>
        <Button variant="secondary" style={{ color }} onClick={() => window.close()}>{t('common.close')}</Button>
      </div> : <div role="status" className="flex items-center justify-center py-8">
        <div className="h-8 w-8 animate-spin rounded-full border-2" style={{ borderColor: color, borderTopColor: 'transparent' }} />
        <span className="ml-3 text-sm surface-muted dark:text-slate-400">{hint}</span>
      </div>}
    </section>
  </main>
}
