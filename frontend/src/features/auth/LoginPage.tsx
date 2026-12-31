import { Icon } from '@/components/common/Icon'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { TotpLoginModal } from '@/components/auth/TotpLoginModal'
import { Button } from '@/components/common'
import { getPublicSettings, buildOAuthLoginStartURL, startOAuthLogin, isTotp2FARequired, type OAuthLoginStart } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import type { PublicSettings, TotpLoginResponse } from '@/types'
import { clearAllAffiliateReferralCodes } from '@/utils/oauthAffiliate'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { PasswordInput } from '@/features/auth/components/PasswordInput'
import { LoginAgreementPrompt } from '@/components/auth/LoginAgreementPrompt'
import { OAuthOptions } from '@/components/auth/OAuthOptions'
import { useAgreement } from './components/Agreement'
import { CaptchaWidget, type CaptchaHandle } from './components/CaptchaWidget'
import { EMAIL_RE, requestMessage, sanitizeRedirectPath, syncAuthenticatedFlags } from './auth-utils'

const EMAIL_PENDING = 'email_oauth_pending_provider'
export default function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const [errors, setErrors] = useState({ email: '', password: '', captcha: '' })
  const firstError = errors.email || errors.password || errors.captcha
  useEffect(() => { if (firstError) useAppStore.getState().showError(firstError) }, [firstError])
  const [totp, setTotp] = useState<TotpLoginResponse | null>(null)
  const captcha = useRef<CaptchaHandle>(null)
  const generation = useRef(0)
  const invalidate = useCallback(() => { generation.current++ }, [])
  const [verified, setVerified] = useState(false)
  const resetCaptcha = () => { setVerified(false); captcha.current?.reset() }
  const agreement = useAgreement(settings, 'login')
  const redirect = sanitizeRedirectPath(params.get('redirect'))

  useEffect(() => {
    const expired = sessionStorage.getItem('auth_expired')
    if (expired) { sessionStorage.removeItem('auth_expired'); useAppStore.getState().showWarning(t('auth.reloginRequired')) }
    let active = true
    void getPublicSettings().then(value => { if (active) setSettings(value) }).catch(() => undefined).finally(() => { if (active) setLoaded(true) })
    return () => { active = false; invalidate() }
  }, [t, invalidate])

  const actionDisabled = busy || passkeyBusy || !loaded || (agreement.enabled && !agreement.accepted)
  const turnstile = !!settings?.turnstile_enabled && !!settings.turnstile_site_key
  const tencent = !!settings?.tencent_captcha_enabled && !!settings.tencent_captcha_app_id
  const aliyun = !!settings?.aliyun_captcha_enabled && !!settings.aliyun_captcha_scene_id && !!settings.aliyun_captcha_prefix
  const actionCaptcha = tencent || aliyun
  const finish = async () => {
    syncAuthenticatedFlags()
    sessionStorage.removeItem(EMAIL_PENDING)
    clearAllAffiliateReferralCodes()
    useAppStore.getState().showToast('success', t('auth.loginSuccess'))
    await navigate(redirect, { replace: true })
  }
  const requireAgreement = () => {
    if (!agreement.enabled || agreement.accepted) return true
    agreement.prompt.onOpen()
    useAppStore.getState().showToast('warning', t('legal.loginAgreementPrompt.loginRequiredWarning'))
    return false
  }
  const validate = () => {
    if (!requireAgreement()) return false
    const next = {
      email: !email.trim() ? t('auth.emailRequired') : !EMAIL_RE.test(email.trim()) ? t('auth.invalidEmail') : '',
      password: !password ? t('auth.passwordRequired') : '',
      captcha: turnstile && !captcha.current?.getProof() ? t('auth.completeVerification') : '',
    }
    setErrors(next)
    return !next.email && !next.password && !next.captcha
  }
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!loaded || busy || passkeyBusy || !validate()) return
    const proof = actionCaptcha ? await captcha.current?.verifyAction() : (turnstile ? captcha.current?.getProof() : null)
    if (actionCaptcha && !proof) return
    setBusy(true)
    const current = ++generation.current
    try {
      const response = await useAuthStore.getState().login({ email: email.trim(), password,
        turnstile_token: turnstile || aliyun ? proof?.token : undefined,
        tencent_captcha_ticket: tencent ? proof?.token || '' : undefined,
        tencent_captcha_randstr: tencent ? proof?.randstr : undefined,
      })
      if (current !== generation.current) return
      if (isTotp2FARequired(response)) { setTotp(response); return }
      await finish()
    } catch (err) {
      if (current === generation.current) { const message = requestMessage(err, t('auth.loginFailed')); useAppStore.getState().showError(message) }
    } finally { if (current === generation.current) { setBusy(false); resetCaptcha() } }
  }
  const passkey = async () => {
    if (!requireAgreement()) return
    setPasskeyBusy(true)
    const current = ++generation.current
    try {
      const proof = actionCaptcha ? await captcha.current?.verifyAction() : undefined
      if (actionCaptcha && !proof) return
      await useAuthStore.getState().loginWithPasskey(tencent && proof ? { tencent_captcha_ticket: proof.token, tencent_captcha_randstr: proof.randstr } : proof ? { turnstile_token: proof.token } : undefined)
      if (current === generation.current) await finish()
    } catch (err) {
      if (current !== generation.current) return
      const message = err instanceof DOMException && err.name === 'NotAllowedError' ? t('auth.passkeyCancelled') : requestMessage(err, t('auth.passkeyFailed')); useAppStore.getState().showError(message)
    } finally { if (current === generation.current) { setPasskeyBusy(false); resetCaptcha() } }
  }
  const oauth = async (start: OAuthLoginStart) => {
    if (actionDisabled) return
    const request = { ...start, params: { ...start.params, redirect } }
    setBusy(true)
    try {
      const proof = actionCaptcha ? await captcha.current?.verifyAction() : null
      if (actionCaptcha && !proof) return
      const destination = actionCaptcha ? (await startOAuthLogin(request, tencent && proof ? { tencent_captcha_ticket: proof.token, tencent_captcha_randstr: proof.randstr } : { turnstile_token: proof?.token || '' })).authorize_url : buildOAuthLoginStartURL(request)
      window.location.assign(destination)
    } catch (err) { const message = requestMessage(err, t('auth.turnstileFailed')); useAppStore.getState().showError(message) }
    finally { setBusy(false); resetCaptcha() }
  }
  const verify2fa = async (code: string) => {
    if (!totp?.temp_token) throw new Error(t('auth.invalidCode'))
    try {
      await useAuthStore.getState().login2FA({ temp_token: totp.temp_token, totp_code: code })
    } catch (err) { throw new Error(requestMessage(err, t('profile.totp.loginFailed'))) }
    setTotp(null)
    await finish()
  }
  const showPasskey = settings?.passkey_enabled === true && typeof window.PublicKeyCredential !== 'undefined'

  return <><AuthLayout title={t('auth.welcomeBack')} subtitle={t('auth.signInToAccount')} footer={!settings?.backend_mode_enabled && settings?.registration_enabled ? <>{t('auth.dontHaveAccount')} <Link className="font-medium text-primary-600" to="/register">{t('auth.signUp')}</Link></> : undefined}>
    <form className="space-y-4" onSubmit={submit} noValidate>
      <div>
        <label htmlFor="email" className="input-label">{t('auth.emailLabel')}</label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 surface-muted"><Icon name="mail" /></span>
          <input id="email" className={errors.email ? 'input pl-9 input-error' : 'input pl-9'} aria-invalid={!!errors.email} type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={actionDisabled} required placeholder={t('auth.emailPlaceholder')} />
        </div>
      </div>
      <div>
        <PasswordInput invalid={!!errors.password} id="password" label={t('auth.passwordLabel')} value={password} onChange={setPassword} disabled={actionDisabled} />
        <div className="mt-1 flex items-center justify-end">
          {settings?.password_reset_enabled && !settings.backend_mode_enabled && <Link className="text-xs font-medium text-primary-600 transition-colors hover:text-primary-500 dark:text-primary-400 dark:hover:text-primary-300" to="/forgot-password">{t('auth.forgotPassword')}</Link>}
        </div>
      </div>
      {settings && <CaptchaWidget ref={captcha} settings={settings} onVerify={() => { setVerified(true); setErrors(prev => ({ ...prev, captcha: '' })) }}
        onError={() => { setVerified(false); setErrors(prev => ({ ...prev, captcha: t('auth.turnstileFailed') })) }}
        onExpire={() => { setVerified(false); setErrors(prev => ({ ...prev, captcha: t('auth.turnstileExpired') })) }} />}
      <Button type="submit" size="lg" icon={<Icon name="login" size="md" className="mr-2" />} loading={busy} disabled={actionDisabled || (turnstile && !verified)} className="w-full">{busy ? t('auth.signingIn') : t('auth.signIn')}</Button>
      {agreement.enabled && <LoginAgreementPrompt {...agreement.prompt} />}
      <OAuthOptions settings={settings} disabled={actionDisabled} onStart={oauth}
        passkey={showPasskey && <Button variant="secondary" className="w-full" disabled={actionDisabled} onClick={passkey}>
          <Icon name="key" size="md" className="mr-2" />
          {passkeyBusy ? t('auth.passkeySigningIn') : t('auth.passkeySignIn')}
        </Button>} />
    </form>
  </AuthLayout>
  {totp && <TotpLoginModal userEmailMasked={totp.user_email_masked} onVerify={verify2fa} onCancel={() => { setTotp(null); resetCaptcha() }} />}
  </>
}
