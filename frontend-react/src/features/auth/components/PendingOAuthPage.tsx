import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Input } from '@/components/common'
import { apiClient } from '@/api/client'
import { exchangePendingOAuthCompletion, prepareOAuthBindAccessTokenCookie, getPublicSettings, getOAuthCompletionKind, isOAuthLoginCompletion, resolveWeChatOAuthStartStrict, hasExplicitWeChatOAuthCapabilities, createPendingLinuxDoOAuthAccount, createPendingOIDCOAuthAccount, createPendingWeChatOAuthAccount, createPendingDingTalkOAuthAccount, type PendingOAuthExchangeResponse } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import type { AuthResponse, PublicSettings } from '@/types'
import { clearAllAffiliateReferralCodes, loadOAuthAffiliateCode, oauthAffiliatePayload } from '@/utils/oauthAffiliate'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { PasswordInput } from '@/features/auth/components/PasswordInput'
import { PendingOAuthCreateAccountForm, type PendingAccountInput } from '@/components/auth/PendingOAuthCreateAccountForm'
import { establishSession, fragmentTokens, readFragment, requestMessage, sanitizeRedirectPath } from '../auth-utils'

type Provider = 'linuxdo' | 'oidc' | 'wechat' | 'dingtalk'
type Action = 'none' | 'choice' | 'create_account' | 'bind_login'
type Completion = PendingOAuthExchangeResponse & {
  step?: string; status?: string; state?: string; intent?: string; email?: string; pending_email?: string; existing_account_email?: string; compat_email?: string; resolved_email?: string; suggested_email?: string; requires_email_completion?: boolean
}
export interface PendingOAuthPageProps { provider: Provider }
export function PendingOAuthPage({ provider }: PendingOAuthPageProps) {
  const { t } = useTranslation(); const navigate = useNavigate(); const [params] = useSearchParams()
  const app = useAppStore.getState()
  const [processing, setProcessing] = useState(true); const [error, setError] = useState('')
  const [action, setAction] = useState<Action>('none'); const [email, setEmail] = useState(params.get('email') || '')
  const [password, setPassword] = useState('')
  const [invitationCode, setInvitationCode] = useState('')
  const [needsInvitation, setNeedsInvitation] = useState(false); const [needsAdoption, setNeedsAdoption] = useState(false)
  const [adoptionRequired, setAdoptionRequired] = useState(false)
  const [adoptName, setAdoptName] = useState(false); const [adoptAvatar, setAdoptAvatar] = useState(false)
  const [suggestedName, setSuggestedName] = useState(''); const [suggestedAvatar, setSuggestedAvatar] = useState('')
  const [totpToken, setTotpToken] = useState(''); const [totpCode, setTotpCode] = useState(''); const [totpError, setTotpError] = useState('')
  const [busy, setBusy] = useState(false); const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [redirect, setRedirect] = useState(sanitizeRedirectPath(params.get('redirect')))
  const [existingEmail, setExistingEmail] = useState(params.get('email') || '')
  const active = useRef(true); const requestId = useRef(0); const legacy = useRef(''); const submitting = useRef(false)
  const setMode = (value: Action) => { setAction(value); setError(''); setPassword('') }
  const persist = (value = redirect) => {
    useAuthStore.getState().setPendingAuthSession({ token: legacy.current, token_field: legacy.current ? 'pending_oauth_token' : 'pending_oauth_token', provider, redirect: sanitizeRedirectPath(value) })
  }
  const clearPending = () => useAuthStore.getState().setPendingAuthSession(null)
  const applyProfile = (result: Completion) => {
    setAdoptionRequired(!!result.adoption_required)
    setSuggestedName(result.suggested_display_name || ''); setSuggestedAvatar(result.suggested_avatar_url || '')
    setAdoptName(!!result.suggested_display_name); setAdoptAvatar(!!result.suggested_avatar_url)
  }
  const decision = () => ({ adoptDisplayName: adoptName, adoptAvatar: adoptAvatar })
  const resolveAction = (result: Completion): Action => {
    const state = (result.step || result.status || result.state || result.error || result.intent || '').trim().toLowerCase()
    if (['choice', 'choose_account_action_required', 'choose_account_action', 'choose_account', 'choose'].includes(state)) return 'choice'
    if (['email_required', 'create_account_required', 'create_account'].includes(state)) return 'create_account'
    if (['bind_login_required', 'bind_login', 'existing_account', 'existing_account_required', 'existing_account_binding_required', 'adopt_existing_user_by_email'].includes(state)) return 'bind_login'
    return 'none'
  }
  const finish = async (tokens: Parameters<typeof establishSession>[0], target: string, bind = false) => {
    if (!active.current) return
    if (bind) { clearPending(); clearAllAffiliateReferralCodes(); app.showToast('success', t('profile.authBindings.bindSuccess')); await navigate(sanitizeRedirectPath(target, '/profile'), { replace: true }); return }
    await establishSession(tokens, () => active.current)
    if (!active.current) return
    clearPending(); clearAllAffiliateReferralCodes(); app.showToast('success', t('auth.loginSuccess')); await navigate(sanitizeRedirectPath(target), { replace: true })
  }
  const apply = async (result: Completion) => {
    if (!active.current) return
    applyProfile(result); const nextRedirect = sanitizeRedirectPath(result.redirect || redirect); setRedirect(nextRedirect)
    if (provider === 'dingtalk' && (result.step === 'email_completion' || result.requires_email_completion)) {
      if (params.get('bind') === '1') { setEmail(params.get('email') || ''); setMode('bind_login'); setProcessing(false); persist(nextRedirect); return }
      persist(nextRedirect); setProcessing(false); await navigate(`/auth/dingtalk/email-completion?redirect=${encodeURIComponent(nextRedirect)}`); return
    }
    if (result.error === 'invitation_required') { setAction('none'); setNeedsInvitation(true); setNeedsAdoption(false); setProcessing(false); persist(nextRedirect); return }
    if (result.requires_2fa && result.temp_token) {
      setAction('none'); setNeedsInvitation(false); setNeedsAdoption(false); setTotpToken(result.temp_token); setTotpCode(''); setTotpError(''); setProcessing(false); persist(nextRedirect); return
    }
    const next = resolveAction(result)
    const nextEmail = (result.pending_email || result.existing_account_email || result.compat_email || result.email || result.resolved_email || result.suggested_email || existingEmail || '').trim()
    setEmail(nextEmail)
    if (next !== 'none') { setMode(next); setNeedsInvitation(false); setNeedsAdoption(false); setProcessing(false); persist(nextRedirect); return }
    if (result.auth_result === 'pending_session') { setAction('none'); setNeedsInvitation(false); setNeedsAdoption(false); setProcessing(false); persist(nextRedirect); return }
    if (result.adoption_required && (result.suggested_display_name || result.suggested_avatar_url)) { setNeedsAdoption(true); setProcessing(false); persist(nextRedirect); return }
    if (getOAuthCompletionKind(result) === 'bind') {
      await finish(result as unknown as Parameters<typeof finish>[0], sanitizeRedirectPath(result.redirect, '/profile'), true)
      return
    }
    if (!isOAuthLoginCompletion(result)) throw new Error(t(provider === 'wechat' ? 'auth.oidc.callbackMissingToken' : `auth.${provider}.callbackMissingToken`))
    await finish(result, nextRedirect, false)
  }
  const load = useCallback(async () => {
    if (!active.current) return
    const current = ++requestId.current
    setBusy(false); setProcessing(true); setError(''); setAction('none'); setNeedsInvitation(false); setNeedsAdoption(false); setAdoptionRequired(false); setSuggestedName(''); setSuggestedAvatar(''); setTotpToken('')
    try {
      const fragment = readFragment(); const tokens = fragmentTokens(fragment); const fragmentError = fragment.get('error')
      const target = sanitizeRedirectPath(fragment.get('redirect') || params.get('redirect')); setRedirect(target)
      if (tokens) { await finish(tokens, target); return }
      if (fragmentError === 'invitation_required' && fragment.get('pending_oauth_token')) { legacy.current = fragment.get('pending_oauth_token') || ''; setNeedsInvitation(true); setProcessing(false); return }
      if (fragmentError) { throw new Error(fragment.get('error_description') || fragment.get('error_message') || fragmentError) }
      if (provider === 'wechat' && params.get('wechat_bind_existing') === '1') { await bindExisting(); setProcessing(false); return }
      const result = await exchangePendingOAuthCompletion() as Completion
      if (!active.current || current !== requestId.current) return
      await apply(result)
    } catch (err) {
      if (!active.current || current !== requestId.current) return
      const message = requestMessage(err, t('auth.loginFailed'))
      clearPending()
      setError(message)
      setProcessing(false)
    }
    // The callback closes over the current route's completion handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, params, t])
  const [settingsFailed, setSettingsFailed] = useState(false)
  const readSettings = useCallback(async () => {
    setSettingsFailed(false)
    try {
      const value = await getPublicSettings()
      if (active.current) setSettings(value)
    } catch {
      if (!active.current) return
      const cached = useAppStore.getState().cachedPublicSettings
      if (cached) setSettings(cached)
      else setSettingsFailed(true)
    }
  }, [])
  useEffect(() => { void readSettings() }, [readSettings])
  const invalidate = useCallback(() => { requestId.current++ }, [])
  useEffect(() => {
    active.current = true
    void load()
    return () => { active.current = false; invalidate() }
  }, [load, invalidate])

  const createAccount = async (input: PendingAccountInput) => {
    if (submitting.current) return
    const current = requestId.current
    submitting.current = true
    setError('')
    setBusy(true)
    setEmail(input.email)
    try {
      const payload = {
        email: input.email, password: input.password, verify_code: input.verifyCode || undefined,
        ...(input.turnstileToken ? { turnstile_token: input.turnstileToken } : {}),
        ...(input.tencentCaptchaTicket ? { tencent_captcha_ticket: input.tencentCaptchaTicket, tencent_captcha_randstr: input.tencentCaptchaRandstr } : {}),
        invitation_code: input.invitationCode, ...oauthAffiliatePayload(loadOAuthAffiliateCode()),
        adopt_display_name: adoptName, adopt_avatar: adoptAvatar,
      }
      const { data } = await apiClient.post<Completion>('/auth/oauth/pending/create-account', payload)
      if (!active.current || current !== requestId.current) return
      await apply(data)
    } catch (err) {
      if (!active.current || current !== requestId.current) return
      const data = (err as { response?: { data?: Record<string, string> } })?.response?.data
      const states = [data?.reason, data?.error, data?.code, data?.step, data?.intent].map(value => value?.trim().toLowerCase())
      if (states.includes('email_exists') || states.includes('bind_login_required') || states.includes('bind_login') || states.includes('adopt_existing_user_by_email') || states.includes('existing_account_required') || states.includes('existing_account_binding_required')) setMode('bind_login')
      else setError(requestMessage(err, t('auth.loginFailed')))
    } finally { submitting.current = false; if (active.current && current === requestId.current) setBusy(false) }
  }
  const bindLogin = async (event: React.FormEvent) => {
    event.preventDefault(); setError(''); if (submitting.current || !email.trim() || !password) return
    const current = requestId.current
    submitting.current = true
    setBusy(true)
    try { const { data } = await apiClient.post<Completion>('/auth/oauth/pending/bind-login', { email: email.trim(), password, adopt_display_name: adoptName, adopt_avatar: adoptAvatar }); if (active.current && current === requestId.current) await apply(data) }
    catch (err) { if (active.current && current === requestId.current) setError(requestMessage(err, t('auth.loginFailed'))) } finally { submitting.current = false; if (active.current && current === requestId.current) setBusy(false) }
  }
  const submitInvitation = async (event: React.FormEvent) => {
    event.preventDefault(); setError(''); if (submitting.current || !invitationCode.trim()) return
    const current = requestId.current
    submitting.current = true
    setBusy(true)
    try {
      const result = legacy.current ? (await apiClient.post<Completion>(`/auth/oauth/${provider}/complete-registration`, { pending_oauth_token: legacy.current, invitation_code: invitationCode.trim(), ...oauthAffiliatePayload(loadOAuthAffiliateCode()), adopt_display_name: adoptName, adopt_avatar: adoptAvatar })).data
        : await (provider === 'linuxdo' ? createPendingLinuxDoOAuthAccount : provider === 'oidc' ? createPendingOIDCOAuthAccount : provider === 'wechat' ? createPendingWeChatOAuthAccount : createPendingDingTalkOAuthAccount)(invitationCode.trim(), decision(), loadOAuthAffiliateCode() || undefined)
      if (active.current && current === requestId.current) await apply(result as Completion)
    } catch (err) { if (active.current && current === requestId.current) setError(requestMessage(err, t('auth.loginFailed'))) } finally { submitting.current = false; if (active.current && current === requestId.current) setBusy(false) }
  }
  const continueLogin = async () => {
    if (submitting.current) return
    const current = requestId.current
    submitting.current = true
    setBusy(true)
    try { const result = await exchangePendingOAuthCompletion(decision()) as Completion; if (active.current && current === requestId.current) await apply(result) }
    catch (err) { if (active.current && current === requestId.current) { setError(requestMessage(err, t('auth.loginFailed'))); setNeedsAdoption(false) } } finally { submitting.current = false; if (active.current && current === requestId.current) setBusy(false) }
  }
  const submitTotp = async (event: React.FormEvent) => {
    event.preventDefault(); setTotpError(''); if (totpCode.length !== 6) { setTotpError(t('auth.invalidCode')); return }
    if (submitting.current) return
    const current = requestId.current
    submitting.current = true
    setBusy(true)
    // Bypass login2FA: it persists tokens to localStorage before returning, which would write after unmount.
    try { const { data: result } = await apiClient.post<AuthResponse>('/auth/login/2fa', { temp_token: totpToken, totp_code: totpCode }); if (active.current && current === requestId.current) await finish(result, redirect) }
    catch (err) { if (active.current && current === requestId.current) setTotpError(requestMessage(err, t('auth.loginFailed'))) } finally { submitting.current = false; if (active.current && current === requestId.current) setBusy(false) }
  }
  const bindCurrent = async () => {
    try { await prepareOAuthBindAccessTokenCookie(); if (!active.current) return; window.location.assign(`${(import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '')}/auth/oauth/wechat/bind/start?${new URLSearchParams({ mode: resolveRequestedMode(), redirect, intent: 'bind_current_user' })}`) }
    catch (err) {
      if (!active.current) return
      const message = requestMessage(err, t('auth.loginFailed'))
      setError(message)
      useAppStore.getState().showError(message)
    }
  }
  const resolveRequestedMode = () => {
    const cached = useAppStore.getState().cachedPublicSettings
    if (cached && hasExplicitWeChatOAuthCapabilities(cached)) return resolveWeChatOAuthStartStrict(cached).mode || 'open'
    return params.get('mode') === 'mp' ? 'mp' : /MicroMessenger/i.test(navigator.userAgent) ? 'mp' : 'open'
  }
  const bindExisting = async () => {
    if (useAuthStore.getState().token) { await bindCurrent(); return }
    const email = existingEmail.trim()
    const path = `/auth/wechat/callback?${new URLSearchParams({ wechat_bind_existing: '1', redirect, mode: resolveRequestedMode(), ...(email ? { email } : {}) })}`
    await navigate(`/login?${new URLSearchParams({ redirect: path, ...(email ? { email } : {}) })}`)
  }
  const providerName = provider === 'oidc' ? settings?.oidc_oauth_provider_name || 'OIDC' : provider === 'wechat' ? t('auth.wechatProviderName') : provider === 'dingtalk' ? t('auth.dingtalkProviderName') : 'LinuxDo'
  const providerKey = provider === 'wechat' ? 'oidc' : provider
  const title = t('auth.' + providerKey + '.callbackTitle', { providerName })
  const hint = t('auth.' + providerKey + (processing ? '.callbackProcessing' : '.callbackHint'), { providerName })
  const hasForm = action !== 'none' || needsInvitation || needsAdoption || !!totpToken
  useEffect(() => {
    if (error && (!hasForm || action === 'create_account')) useAppStore.getState().showError(error)
  }, [action, error, hasForm])
  return <AuthLayout spacious title={title} subtitle={hint}>
    {error && hasForm && action !== 'create_account' && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
    {!processing && <>
      {adoptionRequired && (suggestedName || suggestedAvatar) && <div className="space-y-3 rounded-lg surface-subcard p-4">
        <p className="text-sm surface-muted">{t('auth.oauthFlow.profileDetailsDescription', { providerName })}</p>
        {suggestedName && <Checkbox checked={adoptName} onChange={setAdoptName} label={suggestedName} />}
        {suggestedAvatar && <Checkbox checked={adoptAvatar} onChange={setAdoptAvatar} label={t('auth.oauthFlow.useAvatar')} />}
      </div>}
      {needsInvitation && <>
        <form className="space-y-4" onSubmit={submitInvitation}><Input label={t('auth.invitationCodeLabel')} value={invitationCode} onChange={setInvitationCode} required /><Button type="submit" className="w-full" loading={busy}>{t('auth.oidc.completeRegistration')}</Button></form>
        {provider === 'wechat' && <div className="space-y-3 rounded-lg surface-subcard p-4">
          <p className="text-sm font-medium text-gray-900 dark:text-white">{t('auth.alreadyHaveAccount')}</p>
          {!useAuthStore.getState().token && <Input label={t('auth.emailLabel')} type="email" value={existingEmail} onChange={setExistingEmail} data-testid="existing-account-email" />}
          <Button type="button" variant="secondary" className="w-full" disabled={busy} data-testid="existing-account-submit"
            onClick={() => { if (useAuthStore.getState().token) void bindCurrent(); else void bindExisting() }}>
            {useAuthStore.getState().token ? t('auth.oauthFlow.bindCurrentAccount') : t('auth.signIn')}
          </Button>
        </div>}
      </>}
      {needsAdoption && <div className="space-y-4"><p>{t('auth.oauthFlow.profileDetailsDescription', { providerName })}</p><Button className="w-full" loading={busy} onClick={() => void continueLogin()}>{t('common.continue')}</Button></div>}
      {totpToken && <form className="space-y-4" onSubmit={submitTotp}><Input label={t('profile.totp.enterCode')} value={totpCode} onChange={value => setTotpCode(value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} required />{totpError && <p role="alert" className="text-sm text-red-600">{totpError}</p>}<Button type="submit" className="w-full" loading={busy}>{t('common.confirm')}</Button></form>}
      {!needsInvitation && !needsAdoption && !totpToken && (action === 'choice' || action === 'none' && provider === 'wechat' && !error) && <div className="space-y-3">
        <Button className="w-full" onClick={() => setMode('create_account')}>{t('auth.oidc.completeRegistration')}</Button>
        {provider === 'wechat' ? <><Input label={t('auth.emailLabel')} type="email" value={existingEmail} onChange={setExistingEmail} /><Button variant="secondary" className="w-full" onClick={() => setMode('bind_login')}>{t('auth.oauthFlow.bindExistingAccount')}</Button><Button variant="ghost" className="w-full" onClick={() => void bindExisting()}>{t('auth.oauthFlow.bindExistingAccount')}</Button><Button variant="ghost" className="w-full" onClick={() => void bindCurrent()}>{t('auth.oauthFlow.bindCurrentAccountTitle')}</Button></> : <Button variant="secondary" className="w-full" onClick={() => setMode('bind_login')}>{t('auth.oauthFlow.bindExistingAccount')}</Button>}
      </div>}
      {action === 'create_account' && <div className="space-y-4">
        <p className="text-sm surface-muted">{t('auth.oauthFlow.createAccountHint')}</p>
        {settings ? <PendingOAuthCreateAccountForm provider={provider} initialEmail={email} busy={busy} settings={settings}
          onSubmit={createAccount} onSwitchToBind={address => { setEmail(address); setMode('bind_login') }} /> :
          settingsFailed ? <Button variant="secondary" onClick={() => void readSettings()}>{t('common.retry')}</Button> :
          <p role="status" className="text-sm surface-muted">{t('common.loading')}</p>}
      </div>}
      {action === 'bind_login' && <form className="space-y-4" onSubmit={bindLogin}><Input label={t('auth.emailLabel')} type="email" value={email} onChange={setEmail} required /><PasswordInput id="bind-password" label={t('auth.passwordLabel')} value={password} onChange={setPassword} /><Button type="submit" className="w-full" loading={busy}>{t('auth.oauthFlow.bindExistingAccount')}</Button>{provider === 'wechat' && <Button type="button" variant="ghost" className="w-full" onClick={() => setMode('choice')}>{t('common.back')}</Button>}</form>}
    </>}
  </AuthLayout>
}
