import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { paymentAPI } from '@/api/payment'
import { useAppStore } from '@/stores/app'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { sanitizeUrl } from '@/utils/url'
import { Button } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import alipayIcon from '@/assets/icons/alipay.svg'
import wxpayIcon from '@/assets/icons/wxpay.svg'
import { isBuiltInAlipayMethod, isBuiltInWxpayMethod } from './paymentUtils'

export default function PaymentQRCodePage() {
  const [params] = useSearchParams()
  return <PaymentQRCode key={params.toString()} params={params} />
}

function PaymentQRCode({ params }: { params: URLSearchParams }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const showError = useAppStore(state => state.showToast)
  const orderId = Number(params.get('order_id')) || 0
  const qrUrl = params.get('qr') || ''
  const payUrl = sanitizeUrl(params.get('pay_url') || '')
  const paymentType = params.get('payment_type') || ''
  const expiresAt = params.get('expires_at') || ''
  const [remaining, setRemaining] = useState(1800)
  const [expired, setExpired] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const active = useRef(true)
  const cancelLock = useRef(false)

  useEffect(() => {
    active.current = true
    let pollInFlight = false
    const seconds = expiresAt ? Math.floor((Date.parse(expiresAt) - Date.now()) / 1000) : 1800
    const initial = Number.isFinite(seconds) ? Math.max(0, seconds) : 1800
    setRemaining(initial)
    if (!initial) { active.current = false; setExpired(true); return }
    const deadline = Date.now() + initial * 1000
    const countdown = window.setInterval(() => {
      const value = Math.max(0, Math.floor((deadline - Date.now()) / 1000))
      setRemaining(value)
      if (!value) { active.current = false; setExpired(true); window.clearInterval(poll); window.clearInterval(countdown) }
    }, 1000)
    const poll = window.setInterval(async () => {
      if (!active.current || pollInFlight || !orderId) return
      pollInFlight = true
      try {
        const { data } = await paymentAPI.getOrder(orderId)
        if (!active.current) return
        if (data.status === 'PAID' || data.status === 'COMPLETED') { active.current = false; window.clearInterval(poll); window.clearInterval(countdown); navigate(`/payment/result?order_id=${orderId}&status=success`) }
        else if (['EXPIRED', 'CANCELLED', 'FAILED'].includes(data.status)) { active.current = false; setExpired(true); window.clearInterval(poll); window.clearInterval(countdown) }
      } catch { /* keep polling transient failures */ } finally { pollInFlight = false }
    }, 3000)
    return () => { active.current = false; window.clearInterval(poll); window.clearInterval(countdown) }
  }, [orderId, expiresAt, navigate])

  useEffect(() => {
    if (!qrUrl || !canvas.current) return
    const logo = isBuiltInAlipayMethod(paymentType) ? alipayIcon : isBuiltInWxpayMethod(paymentType) ? wxpayIcon : null
    void QRCode.toCanvas(canvas.current, qrUrl, { width: 256, margin: 2, errorCorrectionLevel: logo ? 'M' : 'L' }).then(() => {
      const target = canvas.current
      const context = target?.getContext('2d')
      if (!target || !context || !logo) return
      const image = new Image()
      image.onload = () => { if (!active.current) return; const size = 48; const x = (target.width - size) / 2; const y = (target.height - size) / 2; context.fillStyle = '#fff'; context.beginPath(); context.roundRect(x - 5, y - 5, size + 10, size + 10, 6); context.fill(); context.drawImage(image, x, y, size, size) }
      image.src = logo
    }).catch(() => undefined)
  }, [qrUrl, paymentType])

  const cancel = async () => {
    if (!active.current || !orderId || cancelLock.current) return
    cancelLock.current = true
    setCancelling(true)
    try {
      await paymentAPI.cancelOrder(orderId)
      if (!active.current) return
      active.current = false
      navigate('/purchase')
    } catch (error) { if (active.current) showError('error', extractI18nErrorMessage(error, t, 'payment.errors', t('common.error'))) }
    finally { cancelLock.current = false; if (active.current) setCancelling(false) }
  }
  const title = isBuiltInAlipayMethod(paymentType) ? t('payment.qr.scanAlipay') : isBuiltInWxpayMethod(paymentType) ? t('payment.qr.scanWxpay') : t('payment.qr.scanToPay')
  const hint = isBuiltInAlipayMethod(paymentType) ? t('payment.qr.scanAlipayHint') : isBuiltInWxpayMethod(paymentType) ? t('payment.qr.scanWxpayHint') : ''
  return <section className="card centered-card state-card max-w-md gap-6 bg-linear-to-br from-primary-500/[0.06] via-transparent to-cyan-500/[0.05] p-5 sm:p-8">
    <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-linear-to-br from-cyan-400 to-primary-600 text-white shadow-lg shadow-primary-500/25"><Icon name="creditCard" size="lg" /></span>
    <h2 className="text-xl font-semibold text-gray-900 dark:text-white">{qrUrl ? title : t('payment.qr.payInNewWindow')}</h2>
    {qrUrl && <div className="w-full rounded-xl border border-primary-500/20 surface-opaque p-3 shadow-sm"><canvas ref={canvas} className="mx-auto h-auto! max-w-full" /></div>}
    {qrUrl && !expired && hint && <p className="text-center text-sm surface-muted">{hint}</p>}
    {expired ? <div className="text-center">
      <p className="text-lg font-medium text-red-500">{t('payment.qr.expired')}</p>
      <Button className="mt-4" onClick={() => navigate('/purchase')}>{t('payment.result.backToRecharge')}</Button>
    </div> : <div className="text-center">
      <p className="text-sm surface-muted">{qrUrl ? t('payment.qr.expiresIn') : t('payment.qr.payInNewWindowHint')}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-gray-900 dark:text-white">{String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}</p>
      <p className="mt-2 text-sm surface-muted">{t('payment.qr.waitingPayment')}</p>
    </div>}
    {payUrl && !qrUrl && !expired && <a className="btn btn-primary w-full py-3" href={payUrl} target="_blank" rel="noopener noreferrer">{t('payment.qr.openPayWindow')}</a>}
    {!expired && !!orderId && <Button variant="secondary" className="w-full" disabled={cancelling} onClick={() => void cancel()}>
      {cancelling ? t('common.processing') : t('payment.qr.cancelOrder')}
    </Button>}
  </section>
}
