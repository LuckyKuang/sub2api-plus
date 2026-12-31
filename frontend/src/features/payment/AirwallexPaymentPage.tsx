import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { PaymentLoadError } from './components/PaymentLoadError'
import { PAYMENT_RECOVERY_STORAGE_KEY, readPaymentRecoverySnapshot, type PaymentRecoverySnapshot } from './paymentFlow'

export default function AirwallexPaymentPage() {
  const { t, i18n } = useTranslation()
  const [params] = useSearchParams()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const loadFailed = t('payment.airwallexLoadFailed')
  const missingParams = t('payment.airwallexMissingParams')
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    const read = (key: string) => params.get(key) || ''
    const snapshot = restoreAirwallex(localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY), { orderId: Number(read('order_id')) || 0, outTradeNo: read('out_trade_no'), resumeToken: read('resume_token') })
    if (!snapshot) { setError(missingParams); setLoading(false); return () => { active = false } }
    const init = async () => {
      try {
        const airwallex = await import('@airwallex/components-sdk')
        if (!active) return
        const result = await airwallex.init({ env: snapshot.paymentEnv === 'prod' ? 'prod' : 'demo', enabledElements: ['payments'], locale: i18n.language.toLowerCase().startsWith('zh') ? 'zh' : 'en' })
        if (!active) return
        if (!result.payments) throw new Error(loadFailed)
        const redirect = result.payments.redirectToCheckout({ intent_id: snapshot.intentId, client_secret: snapshot.clientSecret, currency: snapshot.currency || 'CNY', country_code: snapshot.countryCode || 'CN', successUrl: buildSuccessUrl(snapshot, params) })
        if (typeof redirect === 'string' && redirect) window.location.assign(redirect)
      } catch (err) { if (active) setError(err instanceof Error && err.message ? err.message : loadFailed) }
      finally { if (active) setLoading(false) }
    }
    void init()
    return () => { active = false }
  }, [params, i18n.language, loadFailed, missingParams])
  return <div className="centered-card space-y-6 px-4 py-8">
    {loading ? <div className="flex items-center justify-center py-20">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-500 border-t-transparent" role="status" />
    </div> : error ? <PaymentLoadError title={t('payment.airwallexLoadFailed')} message={error} workspace /> :
      <div className="card workspace-shell state-card bg-linear-to-br from-emerald-500/[0.06] via-transparent to-cyan-500/[0.05]">
        <div className="flex flex-col items-center space-y-4 py-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-linear-to-br from-emerald-400 to-emerald-600 shadow-lg shadow-emerald-500/25">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-white border-t-transparent" role="status" />
          </div>
          <p className="text-sm surface-muted">{t('payment.qr.payInNewWindowHint')}</p>
        </div>
      </div>}
  </div>
}
export function restoreAirwallex(raw: string | null, context: { orderId: number; outTradeNo: string; resumeToken: string }): PaymentRecoverySnapshot | null {
  const snapshot = readPaymentRecoverySnapshot(raw, context.resumeToken ? { resumeToken: context.resumeToken } : {})
  if (!snapshot || snapshot.paymentType !== 'airwallex') return null
  if (context.orderId > 0 && snapshot.orderId !== context.orderId) return null
  if (context.outTradeNo && snapshot.outTradeNo !== context.outTradeNo) return null
  return snapshot.intentId && snapshot.clientSecret ? snapshot : null
}
export function buildSuccessUrl(snapshot: PaymentRecoverySnapshot, params: URLSearchParams): string {
  const url = new window.URL('/payment/result', window.location.origin)
  const orderId = params.get('order_id') || (snapshot.orderId > 0 ? String(snapshot.orderId) : '')
  const outTradeNo = params.get('out_trade_no') || snapshot.outTradeNo
  const token = params.get('resume_token') || snapshot.resumeToken
  if (orderId) url.searchParams.set('order_id', orderId)
  if (outTradeNo) url.searchParams.set('out_trade_no', outTradeNo)
  if (token) url.searchParams.set('resume_token', token)
  return url.toString()
}
