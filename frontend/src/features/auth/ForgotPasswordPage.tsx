import { Link } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { Button } from '@/components/common'
import { forgotPassword, getPublicSettings } from '@/api/auth'
import { useAppStore } from '@/stores/app'
import type { PublicSettings } from '@/types'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { CaptchaWidget, type CaptchaHandle } from './components/CaptchaWidget'
import { EMAIL_RE, requestMessage } from './auth-utils'

export default function ForgotPasswordPage() {
  const { t } = useTranslation(); const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [email, setEmail] = useState(''); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false); const [error, setError] = useState('')
  const captcha = useRef<CaptchaHandle>(null)
  const busyRef = useRef(false)
  useEffect(() => { let active = true; void getPublicSettings().then(value => { if (active) setSettings(value) }).catch(() => undefined); return () => { active = false } }, [])
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busyRef.current) return
    busyRef.current = true
    setError('')
    try {
      if (!email.trim()) { setError(t('auth.emailRequired')); return }
      if (!EMAIL_RE.test(email.trim())) { setError(t('auth.invalidEmail')); return }
      const turnstile = !!settings?.turnstile_enabled && !!settings.turnstile_site_key
      const tencent = !!settings?.tencent_captcha_enabled && !!settings.tencent_captcha_app_id
      const aliyun = !!settings?.aliyun_captcha_enabled && !!settings.aliyun_captcha_scene_id && !!settings.aliyun_captcha_prefix
      if (turnstile && !captcha.current?.getProof()) { setError(t('auth.completeVerification')); return }
      const proof = tencent || aliyun ? await captcha.current?.verifyAction() : turnstile ? captcha.current?.getProof() : null
      if ((tencent || aliyun) && !proof) return
      setBusy(true)
      try {
        await forgotPassword({ email: email.trim(), turnstile_token: turnstile || aliyun ? proof?.token : undefined,
          tencent_captcha_ticket: tencent ? proof?.token : undefined, tencent_captcha_randstr: tencent ? proof?.randstr : undefined })
        setSent(true); useAppStore.getState().showToast('success', t('auth.resetEmailSent'))
      } catch (err) { const message = requestMessage(err, t('auth.sendResetLinkFailed')); setError(message); useAppStore.getState().showToast('error', message) }
      finally { setBusy(false); captcha.current?.reset() }
    } finally { busyRef.current = false }
  }
  return <AuthLayout spacious title={t('auth.forgotPasswordTitle')} subtitle={t('auth.forgotPasswordHint')} footer={<>{t('auth.rememberedPassword')} <Link className="text-primary-600 dark:text-primary-400" to="/login">{t('auth.signIn')}</Link></>}>
    {sent ? <div role="status" className="space-y-6 text-center">
      <div className="modal-section state-card border-green-200 bg-green-50/[0.15] dark:border-green-800/50 dark:bg-green-900/20">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-500/25"><Icon name="checkCircle" size="md" /></span>
        <h3 className="text-lg font-semibold text-green-800 dark:text-green-200">{t('auth.resetEmailSent')}</h3>
        <p className="text-sm text-green-700 dark:text-green-300">{t('auth.resetEmailSentHint')}</p>
      </div>
      <Link to="/login" className="inline-flex items-center gap-2 font-medium text-primary-600 dark:text-primary-400"><Icon name="arrowLeft" />{t('auth.backToLogin')}</Link>
    </div> : <form className="space-y-4" onSubmit={submit} noValidate>
      <div>
        <label htmlFor="email" className="input-label">{t('auth.emailLabel')}</label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 surface-muted"><Icon name="mail" size="md" /></span>
          <input id="email" type="email" className="input pl-11" placeholder={t('auth.emailPlaceholder')} autoComplete="email" value={email}
            onChange={event => setEmail(event.target.value)} required autoFocus disabled={busy} />
        </div>
      </div>
      {settings && <CaptchaWidget ref={captcha} settings={settings} onError={() => setError(t('auth.turnstileFailed'))} />}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="submit" size="lg" className="w-full" icon={<Icon name="mail" size="md" className="mr-2" />} loading={busy}>{t(busy ? 'auth.sendingResetLink' : 'auth.sendResetLink')}</Button>
    </form>}
  </AuthLayout>
}
