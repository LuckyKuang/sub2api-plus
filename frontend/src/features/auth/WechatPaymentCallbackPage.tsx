import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/common'
import { Icon } from '@/components/common/Icon'
import { useAppStore } from '@/stores/app'

export default function WechatPaymentCallbackPage() {
  const { t } = useTranslation(); const navigate = useNavigate(); const [params] = useSearchParams(); const showError = useAppStore(state => state.showError)
  const [error, setError] = useState(''); const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const read = (key: string) => fragment.get(key) || params.get(key) || ''
    const failure = read('error') || read('err_msg') || read('errmsg')
    if (failure) { const message = read('error_description') || read('message') || failure; setError(message); showError(message); return }
    const resumeToken = read('wechat_resume_token'); const openid = read('openid')
    if (!resumeToken && !openid) { const message = t('auth.wechatPayment.callbackMissingResumeToken'); setError(message); showError(message); return }
    const rawRedirect = read('redirect'); const target = !rawRedirect || !rawRedirect.startsWith('/') || rawRedirect.startsWith('//') || rawRedirect.includes('://') ? '/purchase' : rawRedirect
    const url = new URL(target, window.location.origin); url.pathname = url.pathname === '/payment' ? '/purchase' : url.pathname
    const query = Object.fromEntries(url.searchParams.entries()); query.wechat_resume = '1'
    if (resumeToken) query.wechat_resume_token = resumeToken
    else for (const key of ['openid', 'state', 'scope', 'payment_type', 'amount', 'order_type', 'plan_id']) { const value = read(key); if (value) query[key] = value }
    void navigate(`${url.pathname}?${new URLSearchParams(query)}`, { replace: true })
  }, [params, t, navigate, showError])
  return <main className="auth-layout flex min-h-screen items-center justify-center px-4 py-10">
    <section className="card centered-card state-card p-6 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-500/25"><Icon name="creditCard" size="lg" /></span>
      <h1 className="text-lg font-semibold text-gray-900 dark:text-white">{t('auth.wechatPayment.callbackTitle')}</h1>
      <p className="mt-2 text-sm surface-muted" role={error ? 'alert' : 'status'}>{error || t('auth.wechatPayment.callbackProcessing')}</p>
      {error ? <div className="modal-section mt-6 p-4 text-left">
        <p className="text-sm surface-muted">{error}</p>
        <Button className="mt-4" onClick={() => void navigate('/purchase', { replace: true })}>{t('auth.wechatPayment.backToPayment')}</Button>
      </div> : <div className="mt-6 flex justify-center py-10">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-500 border-t-transparent" />
      </div>}
    </section>
  </main>
}
