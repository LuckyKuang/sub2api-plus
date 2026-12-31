import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/common'
import { apiClient } from '@/api/client'
import { getPublicSettings, isOAuthLoginCompletion, persistOAuthTokenContext, sendPendingOAuthVerifyCode, type PendingOAuthExchangeResponse } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import type { PublicSettings } from '@/types'
import { clearAllAffiliateReferralCodes } from '@/utils/oauthAffiliate'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { CaptchaWidget, type CaptchaHandle } from './components/CaptchaWidget'
import { establishSession, requestMessage, sanitizeRedirectPath } from './auth-utils'

export default function DingTalkEmailCompletionPage() {
  const { t } = useTranslation(); const navigate = useNavigate(); const [params] = useSearchParams()
  const redirect = sanitizeRedirectPath(params.get('redirect'))
  const [email, setEmail] = useState(params.get('email') || ''); const [password, setPassword] = useState('')
  const [code, setCode] = useState(''); const [invitation, setInvitation] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  const [settings, setSettings] = useState<PublicSettings | null>(null); const captcha = useRef<CaptchaHandle>(null); const active = useRef(true)
  const [sending, setSending] = useState(false)
  const [verified, setVerified] = useState(false)
  const verifyEmail = settings?.email_verify_enabled !== false
  const invite = !!settings?.invitation_code_enabled
  const unavailable = busy || sending || !settings || !email.trim() || (settings.turnstile_enabled && !verified)
  const [countdown, setCountdown] = useState(0)
  useEffect(() => { if (countdown <= 0) return; const timer = setInterval(() => setCountdown(value => Math.max(0, value - 1)), 1000); return () => clearInterval(timer) }, [countdown])
  const sendCode = async () => {
    if (unavailable || countdown > 0 || !verifyEmail) return
    setError('')
    setSending(true)
    try {
      const action = !!settings?.tencent_captcha_enabled || !!settings?.aliyun_captcha_enabled
      const proof = action ? await captcha.current?.verifyAction() : settings?.turnstile_enabled ? captcha.current?.getProof() : null
      if ((action || settings?.turnstile_enabled) && !proof) return
      const response = await sendPendingOAuthVerifyCode({ email: email.trim(), pending_oauth_token: useAuthStore.getState().pendingAuthSession?.token,
        turnstile_token: proof && (settings?.turnstile_enabled || settings?.aliyun_captcha_enabled) ? proof.token : undefined,
        tencent_captcha_ticket: proof && settings?.tencent_captcha_enabled ? proof.token : undefined, tencent_captcha_randstr: proof && settings?.tencent_captcha_enabled ? proof.randstr : undefined })
      setCountdown(response.countdown)
    } catch (err) { if (active.current) setError(requestMessage(err, t('auth.sendCodeFailed'))) }
    finally { setSending(false); setVerified(false); captcha.current?.reset() }
  }
  useEffect(() => { active.current = true; let mounted = true; void getPublicSettings().then(value => { if (mounted) setSettings(value) }).catch(() => { if (mounted) setError(t('auth.loginFailed')) }); return () => { mounted = false; active.current = false } }, [t])
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError('')
    if (unavailable || password.length < 6 || (invite && !invitation.trim())) return
    const action = !!settings?.tencent_captcha_enabled || !!settings?.aliyun_captcha_enabled
    const proof = action ? await captcha.current?.verifyAction() : settings?.turnstile_enabled ? captcha.current?.getProof() : null
    if (action && !proof) return
    if (settings?.turnstile_enabled && !action && !proof) { setError(t('auth.completeVerification')); return }
    setBusy(true)
    try {
      const { data } = await apiClient.post<PendingOAuthExchangeResponse & { step?: string; redirect?: string; existing_account_bindable?: boolean }>('/auth/oauth/pending/create-account', {
        email: email.trim(), password, verify_code: verifyEmail && code ? code : undefined, invitation_code: invite ? invitation.trim() : undefined,
        ...(proof && (settings?.turnstile_enabled || settings?.aliyun_captcha_enabled) ? { turnstile_token: proof.token } : {}),
        ...(proof && settings?.tencent_captcha_enabled ? { tencent_captcha_ticket: proof.token, tencent_captcha_randstr: proof.randstr } : {}) })
      if (!active.current) return
      if (data.step === 'choose_account_action_required' || data.existing_account_bindable) { await navigate(`/auth/dingtalk/callback?${new URLSearchParams({ bind: '1', email: email.trim(), redirect })}`, { replace: true }); return }
      const target = (data as typeof data & { redirect?: string }).redirect || redirect
      if (!isOAuthLoginCompletion(data)) throw new Error(t('auth.loginFailed'))
      persistOAuthTokenContext(data); await establishSession(data); if (!active.current) return
      useAuthStore.getState().setPendingAuthSession(null); clearAllAffiliateReferralCodes(); useAppStore.getState().showToast('success', t('auth.loginSuccess')); await navigate(sanitizeRedirectPath(target), { replace: true })
    } catch (err) {
      if (!active.current) return
      if ((err as { response?: { data?: { reason?: string } } })?.response?.data?.reason === 'REGISTRATION_DISABLED') { useAppStore.getState().showToast('info', t('auth.dingtalk.registrationDisabledRedirectToBind')); await navigate(`/auth/dingtalk/callback?${new URLSearchParams({ bind: '1', email: email.trim(), redirect })}`, { replace: true }); return }
      const message = requestMessage(err, t('auth.loginFailed')); setError(message); useAppStore.getState().showToast('error', message)
    } finally { if (active.current) { setBusy(false); setVerified(false); captcha.current?.reset() } }
  }
  return <AuthLayout spacious title={t('auth.dingtalk.createAccountTitle')} subtitle={t('auth.oauthFlow.createAccountHint')}>
    <form className="space-y-4" onSubmit={submit}>
      <input className="input w-full" id="dingtalk-email" type="email" aria-label={t('auth.emailLabel')} placeholder={t('auth.emailPlaceholder')}
        disabled={busy || sending} value={email} onChange={e => setEmail(e.target.value)} required />
      <input className="input w-full" id="dingtalk-password" type="password" autoComplete="new-password" aria-label={t('auth.passwordLabel')}
        placeholder={t('auth.passwordPlaceholder')} disabled={busy} value={password} onChange={e => setPassword(e.target.value)} minLength={6} required />
      {settings && <CaptchaWidget ref={captcha} settings={settings} onVerify={() => setVerified(true)} onExpire={() => setVerified(false)}
        onError={() => { setVerified(false); setError(t('auth.turnstileFailed')) }} />}
      {verifyEmail && <>
        <div className="flex gap-3">
          <input className="input min-w-0 flex-1" inputMode="numeric" maxLength={6} placeholder="123456" disabled={busy}
            aria-label={t('auth.verificationCode')} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          <Button variant="secondary" className="shrink-0" disabled={unavailable || countdown > 0} onClick={() => void sendCode()}>
            {sending ? t('auth.sendingCode') : countdown > 0 ? t('auth.resendCountdown', { countdown }) : t('auth.sendCode')}
          </Button>
        </div>
        {countdown > 0 ? <p role="status" className="text-sm text-green-600 dark:text-green-400">{t('auth.codeSentSuccess')}</p>
          : <p className="text-xs surface-muted">{t('auth.verificationCodeHint')}</p>}
      </>}
      {invite && <input name="invitation_code" className="input w-full" disabled={busy} aria-label={t('auth.invitationCodeLabel')}
        placeholder={t('auth.invitationCodePlaceholder')} value={invitation} onChange={e => setInvitation(e.target.value)} required />}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={unavailable || password.length < 6 || (invite && !invitation.trim())}>
        {t(busy ? 'common.processing' : 'auth.createAccount')}
      </Button>
      <Button variant="secondary" className="w-full" disabled={busy} onClick={() => void navigate(`/auth/dingtalk/callback?${new URLSearchParams({ bind: '1', email, redirect })}`, { replace: true })}>{t('auth.alreadyHaveAccount')}</Button>
    </form>
  </AuthLayout>
}
