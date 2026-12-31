import { Icon } from '@/components/common/Icon'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/common'
import { getPublicSettings, buildOAuthLoginStartURL, startOAuthLogin, type OAuthLoginStart } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import type { PublicSettings } from '@/types'
import { resolveAffiliateReferralCode, clearAffiliateReferralCode } from '@/utils/oauthAffiliate'
import { formatRegistrationEmailSuffixWhitelistForMessage, isRegistrationEmailSuffixAllowed } from '@/utils/registrationEmailPolicy'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { PasswordInput } from '@/features/auth/components/PasswordInput'
import { LoginAgreementPrompt } from '@/components/auth/LoginAgreementPrompt'
import { OAuthOptions } from '@/components/auth/OAuthOptions'
import { useAgreement } from './components/Agreement'
import { CaptchaWidget, type CaptchaHandle } from './components/CaptchaWidget'
import { EMAIL_RE, registrationErrorMessage, requestMessage, sanitizeRedirectPath, syncAuthenticatedFlags } from './auth-utils'

import { RegistrationCode, useRegistrationCode } from './components/RegistrationCode'

export default function RegisterPage() {
  const { t, i18n } = useTranslation(); const navigate = useNavigate(); const [params] = useSearchParams()
  const [settings, setSettings] = useState<PublicSettings | null>(null); const [loaded, setLoaded] = useState(false)
  const [previewPromoEnabled] = useState(() => useAppStore.getState().cachedPublicSettings?.promo_code_enabled === true)
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('')
  const [promo, setPromo] = useState(''); const [invitation, setInvitation] = useState(''); const [aff, setAff] = useState(() => resolveAffiliateReferralCode(params.get('aff'), params.get('aff_code')))
  const promoEnabled = settings ? settings.promo_code_enabled === true : previewPromoEnabled
  const promoState = useRegistrationCode('promo', promo, promoEnabled)
  const invitationState = useRegistrationCode('invitation', invitation, !!settings?.invitation_code_enabled)
  const [busy, setBusy] = useState(false)
  const [fields, setFields] = useState({ email: '', password: '', confirm: '', invitation: '' })
  const [captchaError, setCaptchaError] = useState('')
  const error = fields.email || fields.password || fields.confirm ||
    (invitationState.error && t(invitationState.error)) || fields.invitation || (promoState.error && t(promoState.error)) || captchaError
  useEffect(() => { if (error) useAppStore.getState().showError(error) }, [error])
  const captcha = useRef<CaptchaHandle>(null); const generation = useRef(0)
  const invalidate = useCallback(() => { generation.current++ }, [])
  const [verified, setVerified] = useState(false)
  const resetCaptcha = () => { setVerified(false); captcha.current?.reset() }
  const agreement = useAgreement(settings, 'register')
  const actionDisabled = !loaded || busy || !agreement.accepted
  const turnstile = !!settings?.turnstile_enabled && !!settings.turnstile_site_key
  const redirect = sanitizeRedirectPath(params.get('redirect'))

  useEffect(() => {
    let active = true
    void getPublicSettings().then(value => {
      if (!active) return
      setSettings(value)
      if (value.promo_code_enabled && params.get('promo')) setPromo(params.get('promo') || '')
      const code = resolveAffiliateReferralCode(params.get('aff'), params.get('aff_code')); setAff(code)
    }).catch(error => { console.error('Failed to load public settings:', error) }).finally(() => { if (active) setLoaded(true) })
    return () => { active = false; invalidate() }
  }, [params, invalidate])

  function emailError() {
    if (!email.trim()) return t('auth.emailRequired')
    if (!EMAIL_RE.test(email.trim())) return t('auth.invalidEmail')
    const whitelist = settings?.registration_email_suffix_whitelist
    if (settings?.registration_email_domain_quota_enabled || isRegistrationEmailSuffixAllowed(email, whitelist)) return ''
    const suffixes = formatRegistrationEmailSuffixWhitelistForMessage(whitelist, {
      separator: i18n.language.startsWith('zh') ? '、' : ', ',
      more: count => t('auth.emailSuffixAllowedMore', { count }),
    })
    return suffixes ? t('auth.emailSuffixNotAllowedWithAllowed', { suffixes }) : t('auth.emailSuffixNotAllowed')
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy || !loaded) return
    if (!agreement.accepted) {
      if (agreement.prompt.mode !== 'checkbox') agreement.prompt.onOpen()
      useAppStore.getState().showWarning(t('legal.loginAgreementPrompt.registerRequiredWarning'))
      return
    }
    const next = {
      email: emailError(),
      password: !password ? t('auth.passwordRequired') : password.length < 6 ? t('auth.passwordMinLength') : '',
      confirm: !confirm ? t('auth.confirmPasswordRequired') : confirm !== password ? t('auth.passwordsDoNotMatch') : '',
      invitation: settings?.invitation_code_enabled && !invitation.trim() ? t('auth.invitationCodeRequired') : '',
    }
    setFields(next)
    if (Object.values(next).some(Boolean)) return
    const invalidCode = promoState.checking ? 'auth.promoCodeValidating' :
      promoState.error ? 'auth.promoCodeInvalidCannotRegister' :
        invitationState.inflight ? 'auth.invitationCodeValidating' :
          invitationState.error ? 'auth.invitationCodeInvalidCannotRegister' : ''
    if (invalidCode) { useAppStore.getState().showError(t(invalidCode)); return }
    if (settings?.invitation_code_enabled && invitation.trim() && !invitationState.valid) {
      const result = await invitationState.validate()
      if (!result?.valid) { useAppStore.getState().showError(t('auth.invitationCodeInvalidCannotRegister')); return }
    }
    const tencent = !!settings?.tencent_captcha_enabled && !!settings.tencent_captcha_app_id
    const aliyun = !!settings?.aliyun_captcha_enabled && !!settings.aliyun_captcha_scene_id && !!settings.aliyun_captcha_prefix
    if (turnstile && !captcha.current?.getProof()) { setCaptchaError(t('auth.completeVerification')); return }
    const proof = tencent || aliyun ? await captcha.current?.verifyAction() : turnstile ? captcha.current?.getProof() : null
    if ((tencent || aliyun) && !proof) return
    setBusy(true); const current = ++generation.current
    const payload = { email: email.trim(), password, turnstile_token: turnstile || aliyun ? proof?.token : undefined,
      tencent_captcha_ticket: tencent ? proof?.token : undefined, tencent_captcha_randstr: tencent ? proof?.randstr : undefined,
      promo_code: promo.trim() || undefined, invitation_code: invitation.trim() || undefined, ...(aff.trim() ? { aff_code: aff.trim() } : {}) }
    let captchaCleared = false
    const clearCaptcha = () => { if (!captchaCleared) { captchaCleared = true; resetCaptcha() } }
    try {
      if (settings?.email_verify_enabled) { sessionStorage.setItem('register_data', JSON.stringify(payload)); clearCaptcha(); await navigate('/email-verify'); return }
      await useAuthStore.getState().register(payload)
      syncAuthenticatedFlags()
      if (current !== generation.current) return
      clearAffiliateReferralCode(); clearCaptcha(); useAppStore.getState().showSuccess(t('auth.accountCreatedSuccess', { siteName: settings?.site_name })); await navigate('/dashboard', { replace: true })
    } catch (err) { if (current === generation.current) { const message = registrationErrorMessage(err, t); useAppStore.getState().showError(message) } }
    finally { if (current === generation.current) { setBusy(false); clearCaptcha() } }
  }
  const oauth = async (start: OAuthLoginStart) => {
    if (actionDisabled) return
    const request = { ...start, params: { ...start.params, redirect } }
    setBusy(true)
    try {
      const tencent = !!settings?.tencent_captcha_enabled && !!settings.tencent_captcha_app_id
      const aliyun = !!settings?.aliyun_captcha_enabled && !!settings.aliyun_captcha_scene_id && !!settings.aliyun_captcha_prefix
      const proof = tencent || aliyun ? await captcha.current?.verifyAction() : null
      if ((tencent || aliyun) && !proof) return
      const destination = tencent || aliyun ? (await startOAuthLogin(request, tencent && proof ? { tencent_captcha_ticket: proof.token, tencent_captcha_randstr: proof.randstr } : { turnstile_token: proof?.token || '' })).authorize_url : buildOAuthLoginStartURL(request)
      window.location.assign(destination)
    } catch (err) { useAppStore.getState().showError(requestMessage(err, t('auth.turnstileFailed'))) } finally { setBusy(false); resetCaptcha() }
  }
  return <AuthLayout title={t('auth.createAccount')} subtitle={t('auth.signUpToStart', { siteName: settings?.site_name || 'Sub2API Plus' })} footer={<>{t('auth.alreadyHaveAccount')} <Link className="font-medium text-primary-600 transition-colors hover:text-primary-500 dark:text-primary-400 dark:hover:text-primary-300" to="/login">{t('auth.signIn')}</Link></>}>
    {settings && !settings.registration_enabled ? <div role="alert" className="modal-section border-amber-200 bg-amber-50/[0.15] dark:border-amber-800/50 dark:bg-amber-900/20">
      <div className="flex items-start gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-amber-400 to-amber-600 text-white shadow-lg shadow-amber-500/25"><Icon name="exclamationCircle" /></span>
        <p className="text-[13px] text-amber-700 dark:text-amber-400">{t('auth.registrationDisabled')}</p>
      </div>
    </div> : <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="register-email" className="input-label">{t('auth.emailLabel')}</label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 surface-muted"><Icon name="mail" /></span>
          <input id="register-email" className={fields.email ? 'input pl-9 input-error' : 'input pl-9'} aria-invalid={!!fields.email} type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={actionDisabled} required placeholder={t('auth.emailPlaceholder')} />
        </div>
      </div>
      <PasswordInput invalid={!!fields.password} id="register-password" placeholder={t('auth.createPasswordPlaceholder')} hint={t('auth.passwordHint')} label={t('auth.passwordLabel')} value={password} onChange={setPassword} autoComplete="new-password" disabled={actionDisabled} minLength={6} />
      <PasswordInput invalid={!!fields.confirm} id="register-confirm" placeholder={t('auth.confirmPasswordPlaceholder')} label={t('auth.confirmPassword')} value={confirm} onChange={setConfirm} autoComplete="new-password" disabled={actionDisabled} />
      {settings?.invitation_code_enabled ? <RegistrationCode kind="invitation" value={invitation}
        onChange={value => { setInvitation(value); setFields(old => ({ ...old, invitation: '' })) }}
        requiredError={!!fields.invitation} disabled={actionDisabled} state={invitationState} /> :
        settings?.affiliate_enabled && <RegistrationCode kind="affiliate" value={aff} onChange={setAff} disabled={actionDisabled} />}
      {promoEnabled && <RegistrationCode kind="promo" value={promo} onChange={setPromo} disabled={actionDisabled} state={promoState} />}
      {settings && <CaptchaWidget ref={captcha} settings={settings} onVerify={() => { setVerified(true); setCaptchaError('') }}
        onError={() => { setVerified(false); setCaptchaError(t('auth.turnstileFailed')) }}
        onExpire={() => { setVerified(false); setCaptchaError(t('auth.turnstileExpired')) }} />}
      {agreement.enabled && <LoginAgreementPrompt {...agreement.prompt} />}
      <Button type="submit" size="lg" className="w-full" icon={<Icon name="userPlus" size="md" className="mr-2" />} loading={busy} disabled={actionDisabled || (turnstile && !verified)}>
        {' '}{busy ? t('auth.processing') : settings?.email_verify_enabled ? t('auth.continue') : t('auth.createAccount')}
      </Button>
    </form>}
    <OAuthOptions settings={settings} disabled={actionDisabled} registration={{ affCode: aff, promoCode: promo }} onStart={oauth} />
  </AuthLayout>
}
