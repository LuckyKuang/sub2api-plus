import { useCallback, useEffect, useRef, useState } from 'react'
import { copyText } from '@/utils/clipboard'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, Input } from '@/components/common'
import { apiClient } from '@/api/client'
import { buildApiUrl } from '@/api/url'
import { exchangePendingOAuthCompletion, isOAuthLoginCompletion, type OAuthTokenResponse } from '@/api/auth'
import { useAppStore } from '@/stores/app'
import { clearAllAffiliateReferralCodes, loadOAuthAffiliateCode, oauthAffiliatePayload } from '@/utils/oauthAffiliate'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { PasswordInput } from '@/features/auth/components/PasswordInput'
import { establishSession, fragmentTokens, readFragment, requestMessage, sanitizeRedirectPath } from './auth-utils'

const EMAIL_PENDING = 'email_oauth_pending_provider'
type Completion = Partial<OAuthTokenResponse> & { error?: string; provider?: string; redirect?: string; email?: string; resolved_email?: string; invitation_required?: boolean }
export default function OAuthCallbackPage() {
  const { t } = useTranslation(); const navigate = useNavigate(); const [params] = useSearchParams(); const showToast = useAppStore(state => state.showToast)
  const { pathname } = useLocation()
  const [busy, setBusy] = useState(false); const [processing, setProcessing] = useState(false); const [invalid, setInvalid] = useState(false)
  const [showRegistration, setShowRegistration] = useState(false)
  const [provider, setProvider] = useState<'github' | 'google'>('github'); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('')
  const [invitation, setInvitation] = useState(''); const [invitationRequired, setInvitationRequired] = useState(false); const [redirect, setRedirect] = useState('/dashboard'); const [error, setError] = useState('')
  const active = useRef(true); const started = useRef(false); const submitting = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const finalize = useCallback(async (tokens: OAuthTokenResponse & { redirect?: string }, target: string) => {
    if (!active.current) return
    await establishSession(tokens); if (!active.current) return
    sessionStorage.removeItem(EMAIL_PENDING); clearAllAffiliateReferralCodes(); showToast('success', t('auth.loginSuccess')); await navigate(sanitizeRedirectPath(target), { replace: true })
  }, [navigate, showToast, t])
  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      const fragment = readFragment(); const tokens = fragmentTokens(fragment); const fragmentError = fragment.get('error')
      const message = fragmentError ? fragment.get('error_description') || fragment.get('error_message') || fragmentError : params.get('error_description') || params.get('error')
      if (message) { setInvalid(true); useAppStore.getState().showToast('error', message); setProcessing(false); return }
      if (!tokens) {
        if (pathname !== '/auth/oauth/callback') return
        const pending = sessionStorage.getItem(EMAIL_PENDING)
        if ((pending === 'github' || pending === 'google') && params.get('code') && params.get('state')) {
          const query = new URLSearchParams(); for (const [key, value] of params) query.append(key, value)
          window.location.assign(buildApiUrl(`/auth/oauth/${pending}/callback?${query}`)); return
        }
        setProcessing(true)
        try {
          const result = await exchangePendingOAuthCompletion() as Completion
          if (!active.current) return
          const target = sanitizeRedirectPath(result.redirect || params.get('redirect'))
          setRedirect(target)
          if (isOAuthLoginCompletion(result)) { await finalize(result, target); return }
          const nextProvider = String(result.provider || '').toLowerCase(); if (nextProvider === 'github' || nextProvider === 'google') setProvider(nextProvider)
          if (result.error === 'invitation_required' || result.error === 'registration_completion_required') {
            setInvitationRequired(result.error === 'invitation_required' || result.invitation_required === true)
            setEmail((result.resolved_email || result.email || '').trim()); setShowRegistration(true); return
          }
          useAppStore.getState().showError(result.error || t('auth.loginFailed')); setInvalid(true)
        } catch (err) { if (active.current) { useAppStore.getState().showError(requestMessage(err, t('auth.loginFailed'))); setInvalid(true) } }
        finally { if (active.current) setProcessing(false) }
        return
      }
      setProcessing(true)
      try { await finalize(tokens, fragment.get('redirect') || '/dashboard') } catch (err) { if (active.current) { setError(requestMessage(err, t('auth.loginFailed'))); setProcessing(false) } }
    })()
  }, [params, pathname, t, finalize, showToast])
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (submitting.current) return; setError('')
    if (!email.trim()) { setError(t('auth.emailRequired')); return }
    if (password.length < 6) { setError(t('auth.passwordMinLength')); return }
    if (password !== confirm) { setError(t('auth.passwordsDoNotMatch')); return }
    if (invitationRequired && !invitation.trim()) { setError(t('auth.invitationCodeRequired')); return }
    submitting.current = true; setBusy(true)
    try {
      const { data } = await apiClient.post<OAuthTokenResponse>(`/auth/oauth/${provider}/complete-registration`, { password, ...(invitationRequired ? { invitation_code: invitation.trim() } : {}), ...oauthAffiliatePayload(loadOAuthAffiliateCode()) })
      await finalize(data as Completion & OAuthTokenResponse, redirect)
    } catch (err) { if (active.current) setError(requestMessage(err, t('auth.oidc.completeRegistrationFailed'))) } finally { submitting.current = false; if (active.current) setBusy(false) }
  }
  const showForm = showRegistration && !processing && !invalid
  if (!showForm) {
    const copy = async (value: string) => {
      const copied = await copyText(value)
      showToast(copied ? 'success' : 'error', t(copied ? 'common.copied' : 'common.copyFailed'))
    }
    const fields = [
      { label: t('auth.oauth.code'), value: params.get('code') || '' },
      { label: t('auth.oauth.state'), value: params.get('state') || '' },
      { label: t('auth.oauth.fullUrl'), value: window.location.origin + pathname + window.location.search },
    ]
    return <main className="auth-layout flex min-h-screen items-center justify-center px-4 py-10">
      <section className="card w-full max-w-2xl overflow-hidden">
        <div className={'section-head flex-col items-center justify-center gap-2 text-center' + (processing || invalid || error ? ' border-b-0' : '')}>
          {processing && <div role="status" className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />}
          <h1 className="text-lg font-semibold text-gray-900 dark:text-white">{t(invalid || error ? 'auth.oauth.invalidCallbackTitle' : 'auth.oauth.callbackTitle')}</h1>
          <p className="text-sm surface-muted">{t(invalid || error ? 'auth.oauth.invalidCallbackHint' : 'auth.oauth.callbackHint')}</p>
          {(invalid || error) ? <Link className="btn btn-primary mt-2" to="/login">{t('auth.backToLogin')}</Link> : null}
        </div>
        {!processing && !(invalid || error) && <div className="section-body space-y-4">
          {fields.map(({ label, value }) => <div key={label}>
            <label className="input-label">{label}</label>
            <div className="flex gap-2">
              <input aria-label={label} className="input min-w-0 flex-1 font-mono text-sm" value={value} readOnly />
              <Button variant="secondary" disabled={!value} onClick={() => void copy(value)}>{t('common.copy')}</Button>
            </div>
          </div>)}
        </div>}
      </section>
    </main>
  }
  return <AuthLayout title={t('auth.oidc.completeRegistration')} subtitle={provider === 'google' ? 'Google' : 'GitHub'}>
    {showForm && <form className="space-y-4" onSubmit={submit}>
      <Input id="callback-email" label={t('auth.emailLabel')} value={email} readOnly />
      <PasswordInput id="callback-password" label={t('auth.passwordLabel')} value={password} onChange={setPassword} autoComplete="new-password" minLength={6} />
      <PasswordInput id="callback-confirm" label={t('auth.confirmPassword')} value={confirm} onChange={setConfirm} autoComplete="new-password" />
      {invitationRequired && <Input label={t('auth.invitationCodeLabel')} value={invitation} onChange={setInvitation} />}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="submit" className="w-full" loading={busy}>{t('auth.oidc.completeRegistration')}</Button>
    </form>}
  </AuthLayout>
}
