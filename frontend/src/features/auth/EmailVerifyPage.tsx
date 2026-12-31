import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/common'
import { Icon } from '@/components/common/Icon'
import { apiClient } from '@/api/client'
import { getPublicSettings, sendVerifyCode, sendPendingOAuthVerifyCode, isOAuthLoginCompletion, type PendingOAuthCreateAccountResponse } from '@/api/auth'
import { useAuthStore, type PendingAuthSession } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import type { PublicSettings, RegisterRequest } from '@/types'
import { formatRegistrationEmailSuffixWhitelistForMessage, isRegistrationEmailSuffixAllowed } from '@/utils/registrationEmailPolicy'
import { clearAllAffiliateReferralCodes, loadAffiliateReferralCode, oauthAffiliatePayload } from '@/utils/oauthAffiliate'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { CaptchaWidget, type CaptchaHandle } from './components/CaptchaWidget'
import { establishSession, syncAuthenticatedFlags, registrationErrorMessage, sanitizeRedirectPath } from './auth-utils'

interface RegisterData extends RegisterRequest { pending_auth_token?: string; pending_auth_token_field?: PendingAuthSession['token_field']; pending_provider?: string; pending_redirect?: string; pending_adoption_decision?: { adopt_display_name?: boolean; adopt_avatar?: boolean } }
export default function EmailVerifyPage() {
  const { t, i18n } = useTranslation(); const navigate = useNavigate()
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [data, setData] = useState<RegisterData | null>(null); const [hasData, setHasData] = useState(false)
  const [code, setCode] = useState(''); const [countdown, setCountdown] = useState(0)
  const [sending, setSending] = useState(false); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false)
  const [error, setError] = useState(''); const [resendCaptcha, setResendCaptcha] = useState(false)
  const captcha = useRef<CaptchaHandle>(null); const createCaptcha = useRef<CaptchaHandle>(null)
  const active = useRef(true); const initialSent = useRef(false); const initialProof = useRef<{ token: string; randstr: string } | null>(null)
  const [createVerified, setCreateVerified] = useState(false)
  const [resendVerified, setResendVerified] = useState(false)
  const actionCaptcha = !!(settings?.tencent_captcha_enabled || settings?.aliyun_captcha_enabled)
  const turnstile = !!settings?.turnstile_enabled
  useEffect(() => { if (error) useAppStore.getState().showError(error) }, [error])
  const pending = useAuthStore.getState().pendingAuthSession
  const provider = data?.pending_provider || pending?.provider || ''
  const pendingFlow = !!provider

  useEffect(() => {
    active.current = true
    try {
      const raw = sessionStorage.getItem('register_data')
      if (raw) {
        const parsed = JSON.parse(raw) as RegisterData
        const merged: RegisterData = {
          ...parsed,
          pending_auth_token: parsed.pending_auth_token || pending?.token || '',
          pending_auth_token_field: parsed.pending_auth_token_field || pending?.token_field || 'pending_auth_token',
          pending_provider: parsed.pending_provider || pending?.provider || '',
          pending_redirect: parsed.pending_redirect || pending?.redirect || '',
        }
        setData(merged); setHasData(!!(parsed.email && parsed.password))
        const token = parsed.tencent_captcha_ticket || parsed.turnstile_token || ''
        initialProof.current = token ? { token, randstr: parsed.tencent_captcha_randstr || '' } : null
      } else if (pending) setData({ email: '', password: '', pending_auth_token: pending.token, pending_auth_token_field: pending.token_field, pending_provider: pending.provider, pending_redirect: pending.redirect })
    } catch { setHasData(false) }
    let mounted = true
    void getPublicSettings().then(value => { if (mounted) setSettings(value) }).catch(() => undefined)
    return () => { mounted = false; active.current = false }
  }, [pending])
  useEffect(() => { if (countdown <= 0) return; const timer = setInterval(() => setCountdown(value => Math.max(0, value - 1)), 1000); return () => clearInterval(timer) }, [countdown])

  const clearStoredProof = () => {
    const raw = sessionStorage.getItem('register_data'); if (!raw) return
    try { const value = JSON.parse(raw); delete value.turnstile_token; delete value.tencent_captcha_ticket; delete value.tencent_captcha_randstr; sessionStorage.setItem('register_data', JSON.stringify(value)) } catch { /* invalid state is ignored */ }
  }
  const send = useCallback(async () => {
    if (!data?.email) return
    setSending(true); setError(''); let succeeded = false; let used = false
    try {
      if (!pendingFlow && !settings?.registration_email_domain_quota_enabled && !isRegistrationEmailSuffixAllowed(data.email, settings?.registration_email_suffix_whitelist)) {
        const suffixes = formatRegistrationEmailSuffixWhitelistForMessage(settings?.registration_email_suffix_whitelist, {
          separator: i18n.language.toLowerCase().startsWith('zh') ? '、' : ', ',
          more: count => t('auth.emailSuffixAllowedMore', { count }),
        })
        setError(suffixes ? t('auth.emailSuffixNotAllowedWithAllowed', { suffixes }) : t('auth.emailSuffixNotAllowed')); return
      }
      const staged = captcha.current?.getProof() || initialProof.current
      const payload = { email: data.email, [data.pending_auth_token_field || 'pending_auth_token']: data.pending_auth_token || undefined,
        turnstile_token: settings?.turnstile_enabled || settings?.aliyun_captcha_enabled ? staged?.token : undefined,
        tencent_captcha_ticket: settings?.tencent_captcha_enabled ? staged?.token : undefined, tencent_captcha_randstr: settings?.tencent_captcha_enabled ? staged?.randstr : undefined }
      used = !!payload.turnstile_token || !!payload.tencent_captcha_ticket
      const response = pendingFlow ? await sendPendingOAuthVerifyCode(payload) : await sendVerifyCode(payload)
      if (!active.current) return
      succeeded = true; setSent(true); setCountdown(response.countdown); setResendCaptcha(false)
      const session = response as typeof response & { auth_result?: string; provider?: string; redirect?: string }
      if (pendingFlow && session.auth_result === 'pending_session') {
        sessionStorage.removeItem('register_data')
        useAuthStore.getState().setPendingAuthSession({ token: data.pending_auth_token || '', token_field: data.pending_auth_token_field || 'pending_auth_token', provider: session.provider || provider, redirect: sanitizeRedirectPath(session.redirect) })
        await navigate(providerRoute(session.provider || provider)); return
      }
    } catch (err) { if (active.current) { const message = registrationErrorMessage(err, t); useAppStore.getState().showError(message); if (settings?.turnstile_enabled && !succeeded) setResendCaptcha(true) } }
    finally {
      if (used) { clearStoredProof(); initialProof.current = null; captcha.current?.reset(); setResendVerified(false) }
      if (active.current) setSending(false)
    }
  }, [data, pendingFlow, provider, settings, t, i18n, navigate])
  useEffect(() => { if (settings && hasData && !initialSent.current) { initialSent.current = true; void send() } }, [settings, hasData, send]) // initial send only; data is restored before settings

  const resend = async () => {
    if (settings?.turnstile_enabled && !resendCaptcha) { setResendCaptcha(true); return }
    const action = settings?.tencent_captcha_enabled || settings?.aliyun_captcha_enabled
    const proof = action ? await captcha.current?.verifyAction() : undefined
    if (action && !proof) return
    if (action) initialProof.current = proof || null
    await send()
  }
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError('')
    if (!/^\d{6}$/.test(code.trim())) { setError(t('auth.invalidCode')); return }
    if (!data?.email) { setError(t('auth.sendCodeFailed')); return }
    if (busy || !settings) return
    const proof = pendingFlow
      ? actionCaptcha ? await createCaptcha.current?.verifyAction() : createCaptcha.current?.getProof()
      : initialProof.current
    if (!active.current || (pendingFlow && (actionCaptcha || turnstile) && !proof)) return
    setBusy(true)
    try {
      if (pendingFlow) {
        const payload: Record<string, unknown> = { email: data.email, password: data.password, verify_code: code.trim(),
          ...(proof && (settings?.turnstile_enabled || settings?.aliyun_captcha_enabled) ? { turnstile_token: proof.token } : {}),
          ...(proof && settings?.tencent_captcha_enabled ? { tencent_captcha_ticket: proof.token, tencent_captcha_randstr: proof.randstr } : {}),
          ...oauthAffiliatePayload(data.aff_code || loadAffiliateReferralCode()) }
        if (data.invitation_code) payload.invitation_code = data.invitation_code
        if (data.pending_adoption_decision?.adopt_display_name !== undefined) payload.adopt_display_name = data.pending_adoption_decision.adopt_display_name
        if (data.pending_adoption_decision?.adopt_avatar !== undefined) payload.adopt_avatar = data.pending_adoption_decision.adopt_avatar
        const { data: result } = await apiClient.post<PendingOAuthCreateAccountResponse & { provider?: string; redirect?: string }>('/auth/oauth/pending/create-account', payload)
        if (result.auth_result === 'pending_session') { sessionStorage.removeItem('register_data'); useAuthStore.getState().setPendingAuthSession({ token: '', token_field: 'pending_oauth_token', provider: result.provider || provider, redirect: sanitizeRedirectPath(result.redirect) }); await navigate(providerRoute(result.provider || provider)); return }
        if (!isOAuthLoginCompletion(result)) throw new Error(t('auth.verifyFailed'))
        await establishSession(result)
      } else {
        await useAuthStore.getState().register({ email: data.email, password: data.password || '', verify_code: code.trim(),
          turnstile_token: settings?.turnstile_enabled || settings?.aliyun_captcha_enabled ? proof?.token : undefined,
          tencent_captcha_ticket: settings?.tencent_captcha_enabled ? proof?.token : undefined, tencent_captcha_randstr: settings?.tencent_captcha_enabled ? proof?.randstr : undefined,
          promo_code: data.promo_code, invitation_code: data.invitation_code, ...(data.aff_code ? { aff_code: data.aff_code } : {}) })
        syncAuthenticatedFlags()
      }
      sessionStorage.removeItem('register_data'); useAuthStore.getState().setPendingAuthSession(null); clearAllAffiliateReferralCodes()
      useAppStore.getState().showToast('success', t('auth.accountCreatedSuccess', { siteName: settings?.site_name }))
      await navigate(sanitizeRedirectPath(data.pending_redirect || pending?.redirect), { replace: true })
    } catch (err) { if (active.current) { const message = registrationErrorMessage(err, t); useAppStore.getState().showError(message) } }
    finally { if (active.current) { initialProof.current = null; setBusy(false); setCreateVerified(false); createCaptcha.current?.reset() } }
  }
  const back = () => { sessionStorage.removeItem('register_data'); void navigate('/register') }
  return <AuthLayout spacious title={t('auth.verifyYourEmail')} subtitle={<>{t('auth.sendCodeDesc')} <span className="font-medium surface-muted">{data?.email}</span></>}
    footer={<button type="button" onClick={back} className="inline-flex items-center gap-2 transition-colors hover:text-gray-700 dark:hover:text-gray-300 surface-muted">
      <Icon name="arrowLeft" size="sm" />{t('auth.backToRegistration')}
    </button>}>
    {!hasData && !pendingFlow ? <div role="alert" className="modal-section border-amber-200 bg-amber-50/[0.15] dark:border-amber-800/50 dark:bg-amber-900/20">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-amber-400 to-amber-600 text-white shadow-lg shadow-amber-500/25"><Icon name="exclamationCircle" size="md" /></span>
        <div className="text-sm text-amber-700 dark:text-amber-400">
          <p className="font-medium">{t('auth.sessionExpired')}</p><p className="mt-1">{t('auth.sessionExpiredDesc')}</p>
        </div>
      </div>
    </div> : <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="code" className="input-label text-center">{t('auth.verificationCode')}</label>
        <input id="code" type="text" required value={code} onChange={event => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code"
          maxLength={6} disabled={busy} placeholder="000000" aria-invalid={error === t('auth.invalidCode')}
          className={'input py-3 text-center font-mono text-xl tracking-[0.5em]' + (error === t('auth.invalidCode') ? ' input-error' : '')} />
        <p className="input-hint text-center">{t('auth.verificationCodeHint')}</p>
      </div>
      {sent && <div role="status" className="modal-section border-green-200 bg-green-50/[0.15] dark:border-green-800/50 dark:bg-green-900/20">
        <div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-500/25"><Icon name="checkCircle" size="md" /></span>
          <p className="text-sm text-green-700 dark:text-green-400">{t('auth.codeSentSuccess')}</p>
        </div>
      </div>}
      {settings && (actionCaptcha || (turnstile && resendCaptcha)) && <CaptchaWidget ref={captcha} settings={settings}
        onVerify={() => { setResendVerified(true); setError('') }} onExpire={() => { setResendVerified(false); setError(t('auth.turnstileExpired')) }}
        onError={() => { setResendVerified(false); setError(t('auth.turnstileFailed')) }} />}
      {pendingFlow && settings && (actionCaptcha || turnstile) && <CaptchaWidget ref={createCaptcha} settings={settings}
        onVerify={() => { setCreateVerified(true); setError('') }} onExpire={() => { setCreateVerified(false); setError(t('auth.turnstileExpired')) }}
        onError={() => { setCreateVerified(false); setError(t('auth.turnstileFailed')) }} />}
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!settings || !code || (pendingFlow && turnstile && !createVerified)}
        icon={<Icon name="checkCircle" size="md" className="mr-2" />}>{busy ? t('auth.verifying') : t('auth.verifyAndCreate')}</Button>
      <div className="text-center">
        {countdown > 0 ? <button type="button" disabled className="cursor-not-allowed text-sm surface-muted">
          {t('auth.resendCountdown', { countdown })}
        </button> : <button type="button" onClick={() => void resend()} disabled={!settings || sending || (turnstile && resendCaptcha && !resendVerified)}
          className="text-sm font-medium text-primary-600 transition-colors hover:text-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:text-primary-400 dark:hover:text-primary-300">
          {sending ? t('auth.sendingCode') : (turnstile || actionCaptcha) && !resendCaptcha ? t('auth.clickToResend') : t('auth.resendCode')}
        </button>}
      </div>
    </form>}
  </AuthLayout>
}
function providerRoute(value: string) { return value === 'linuxdo' ? '/auth/linuxdo/callback' : value === 'oidc' ? '/auth/oidc/callback' : value === 'wechat' ? '/auth/wechat/callback' : value === 'dingtalk' ? '/auth/dingtalk/callback' : '/auth/callback' }
