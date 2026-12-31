import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { Button, Input, Select } from '@/components/common'
import { mcpAPI, type MCPAuthorization, type MCPConsent } from '@/api/mcp'
import { stepUp } from '@/api/totp'
import { useAuthStore } from '@/stores/auth'
import { requestMessage } from './auth-utils'

const REQUIRED = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'resource'] as const
export default function MCPOAuthAuthorizePage() {
  const { t } = useTranslation(); const [params] = useSearchParams(); const auth = useAuthStore()
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [previewError, setPreviewError] = useState(''); const [error, setError] = useState('')
  const [consent, setConsent] = useState<MCPConsent | null>(null); const [scope, setScope] = useState<'user' | 'admin'>('user'); const [readOnly, setReadOnly] = useState(true)
  const [stepUpCode, setStepUpCode] = useState(''); const [showStepUp, setShowStepUp] = useState(false)
  const generation = useRef(0); const authorization = useRef<MCPAuthorization | null>(null); const callback = useRef<(() => Promise<void>) | null>(null)
  const invalidate = useCallback(() => { generation.current++ }, [])
  const parse = useCallback((): MCPAuthorization => {
    const allowed = [...REQUIRED, 'scope', 'state']; const values: Record<string, string> = {}
    for (const [key, value] of params) {
      if (!allowed.includes(key) || typeof value !== 'string' || key in values || value.length > 4096) throw new Error(t('mcp.invalidRequest'))
      values[key] = value
    }
    if (REQUIRED.some(key => !values[key]) || values.response_type !== 'code' || values.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(values.code_challenge) || (values.scope !== undefined && values.scope !== '' && values.scope !== 'mcp')) throw new Error(t('mcp.invalidRequest'))
    return values as unknown as MCPAuthorization
  }, [params, t])
  const load = useCallback(async () => {
    const current = ++generation.current; callback.current = null; setLoading(true); setBusy(false); setPreviewError(''); setError(''); setConsent(null); setShowStepUp(false); setScope('user'); setReadOnly(true); authorization.current = null
    try {
      const request = parse(); const result = await mcpAPI.previewAuthorization({ ...request }); if (current !== generation.current) return
      const redirect = new URL(result.redirect_uri)
      if (result.client_id !== request.client_id || result.redirect_uri !== request.redirect_uri || result.resource !== request.resource || result.scope !== 'mcp' || typeof result.client_name !== 'string' || !['https:', 'http:'].includes(redirect.protocol) || redirect.username || redirect.password || redirect.hash) throw new Error(t('mcp.invalidRequest'))
      authorization.current = Object.freeze({ ...request }); setConsent(result)
    } catch (err) { if (current === generation.current) setPreviewError(requestMessage(err, t('mcp.consentLoadFailed'))) }
    finally { if (current === generation.current) setLoading(false) }
  }, [parse, t])
  useEffect(() => { void load(); return () => { invalidate(); authorization.current = null; callback.current = null } }, [load, invalidate])
  const decide = async (approved: boolean) => {
    if (loading || busy || showStepUp || !consent || !authorization.current) return
    const current = generation.current; const expected = new URL(consent.redirect_uri)
    const input = { authorization: { ...authorization.current }, approved, scope: approved && auth.isAdmin ? scope : 'user' as const, read_only: approved ? readOnly : true }
    const authorize = async () => {
      if (current !== generation.current) return
      const result = await mcpAPI.authorize(input)
      if (current !== generation.current) return
      const destination = new URL(result.redirect_url)
      if (destination.origin !== expected.origin || destination.pathname !== expected.pathname ||
          destination.username || destination.password || destination.hash) throw new Error(t('mcp.invalidRedirect'))
      window.location.assign(result.redirect_url)
    }
    setBusy(true)
    setError('')
    try {
      await authorize()
    } catch (err) {
      if (current !== generation.current) return
      if (input.scope === 'admin' && errorCode(err) === 'STEP_UP_REQUIRED') {
        callback.current = authorize
        setStepUpCode('')
        setShowStepUp(true)
      } else setError(failureMessage(err))
      setBusy(false)
    }
  }
  function errorCode(err: unknown) {
    const value = err as { code?: string; response?: { data?: { code?: string } } }
    return value?.response?.data?.code || value?.code
  }
  function failureMessage(err: unknown) {
    const code = errorCode(err)
    return code === 'STEP_UP_ADMIN_API_KEY_FORBIDDEN' ? t('stepUp.adminApiKeyForbidden')
      : code?.startsWith('STEP_UP') ? t('stepUp.notEnabled') : requestMessage(err, t('mcp.consentSubmitFailed'))
  }
  const verifyStepUp = async (event: React.FormEvent) => {
    event.preventDefault()
    const retry = callback.current
    const current = generation.current
    if (!retry || busy || stepUpCode.length !== 6) return
    setBusy(true)
    setError('')
    try {
      await stepUp(stepUpCode)
      if (generation.current !== current || callback.current !== retry) return
      callback.current = null
      setShowStepUp(false)
      await retry()
    } catch (err) {
      if (current === generation.current) setError(failureMessage(err))
    } finally {
      if (current === generation.current) setBusy(false)
    }
  }
  const locked = busy || showStepUp
  return <main className="auth-layout flex min-h-screen items-center justify-center px-4 py-8 sm:py-12">
    <section className="card centered-card overflow-hidden" aria-labelledby="mcp-consent-title" aria-busy={loading || locked}>
      <div className="section-head">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary-50 p-3 text-primary-600 dark:bg-primary-900/20 dark:text-primary-400"><Icon name="mcp" size="lg" /></div>
          <div className="min-w-0">
            <h1 id="mcp-consent-title" className="text-xl font-semibold text-gray-900 dark:text-white">{t('mcp.consentTitle')}</h1>
            <p className="mt-1 text-sm surface-muted">{t('mcp.consentDescription')}</p>
          </div>
        </div>
      </div>
      <div className="section-body space-y-5">
      {loading && <p role="status" className="py-8 text-center text-sm surface-muted">{t('mcp.consentLoading')}</p>}
      {previewError && <div className="space-y-4">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">{previewError}</p>
        <p className="text-sm surface-muted">{t('mcp.consentRetryHint')}</p>
        <Link className="btn btn-secondary" to="/settings/mcp">{t('mcp.backToConnections')}</Link>
      </div>}
      {consent && <form className="space-y-5" onSubmit={event => { event.preventDefault(); void decide(true) }}>
        <div className="modal-section">
          <dl className="space-y-4 text-sm">
            <div><dt className="surface-muted">{t('mcp.applicationName')}</dt>
              <dd data-testid="client-name" className="mt-1 break-all text-lg font-semibold text-gray-900 dark:text-white">{consent.client_name}</dd></div>
            <div><dt className="surface-muted">{t('mcp.clientId')}</dt>
              <dd title={consent.client_id} className="mt-1 truncate font-mono text-xs text-gray-700 dark:text-gray-200">{consent.client_id}</dd></div>
            <div><dt className="surface-muted">{t('mcp.returnAddress')}</dt>
              <dd data-testid="redirect-origin" className="mt-1 break-all font-semibold text-gray-900 dark:text-white">{new URL(consent.redirect_uri).origin}</dd>
              <dd data-testid="redirect-uri" className="mt-1 break-all font-mono text-xs surface-muted">{consent.redirect_uri}</dd></div>
            <div><dt className="surface-muted">{t('mcp.requestedAccess')}</dt>
              <dd className="mt-1 text-gray-700 dark:text-gray-200">{t('mcp.requestedAccessDescription')}</dd>
              <dd className="mt-1 break-all font-mono text-xs surface-muted">{consent.resource}</dd></div>
          </dl>
          <p className="mt-4 border-t border-[var(--surface-edge)] pt-4 text-sm text-amber-800 dark:text-amber-300">{t('mcp.untrustedApplicationHint')}</p>
        </div>
        {auth.user?.email && <p className="break-all text-sm surface-muted">{t('mcp.signedInAs', { email: auth.user.email })}</p>}
        <div>
          <label className="input-label" htmlFor="mcp-consent-scope">{t('mcp.scope')}</label>
          <Select id="mcp-consent-scope" ariaLabel={t('mcp.scope')} ariaDescribedby="mcp-scope-hint" searchable={false} disabled={locked}
            value={scope} options={[{ value: 'user', label: t('mcp.userScope') }, ...(auth.isAdmin ? [{ value: 'admin', label: t('mcp.adminScope') }] : [])]}
            onChange={value => setScope(value === 'admin' && auth.isAdmin ? 'admin' : 'user')} />
          <p id="mcp-scope-hint" className="mt-2 text-xs surface-muted">{t(scope === 'admin' ? 'mcp.adminScopeHint' : 'mcp.userScopeHint')}</p>
        </div>
        <div>
          <label className="input-label" htmlFor="mcp-consent-permissions">{t('mcp.permissions')}</label>
          <Select id="mcp-consent-permissions" ariaLabel={t('mcp.permissions')} ariaDescribedby="mcp-permissions-hint" searchable={false} disabled={locked}
            value={readOnly} options={[{ value: true, label: t('mcp.readOnly') }, { value: false, label: t('mcp.readWrite') }]}
            onChange={value => setReadOnly(value !== false)} />
          <p id="mcp-permissions-hint" className={'mt-2 text-xs ' + (readOnly ? 'surface-muted' : 'text-amber-700 dark:text-amber-400')}>
            {t(readOnly ? 'mcp.readOnlyHint' : 'mcp.readWriteHint')}
          </p>
          {scope === 'admin' && !readOnly && <p data-testid="admin-write-hint" className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t('mcp.adminWriteHint')}</p>}
        </div>
        {error && !showStepUp && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-3 border-t border-[var(--surface-edge)] pt-4">
          <Button data-testid="deny" type="button" variant="secondary" disabled={locked} onClick={() => void decide(false)}>{t('mcp.deny')}</Button>
          <Button data-testid="approve" type="submit" disabled={locked}>{locked ? t('common.processing') : t('mcp.approve')}</Button>
        </div>
      </form>}
      </div>
    </section>
    {showStepUp && <div className="modal-overlay p-4" role="dialog" aria-modal="true" aria-labelledby="step-up-title"><form onSubmit={verifyStepUp} className="modal-content w-full max-w-sm space-y-4 p-6"><h2 id="step-up-title" className="text-lg font-semibold">{t('stepUp.title')}</h2><Input id="step-up-code" label={t('profile.totp.enterCode')} value={stepUpCode} onChange={value => setStepUpCode(value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} required />{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<Button type="submit" className="w-full" disabled={stepUpCode.length !== 6} loading={busy}>{t('common.confirm')}</Button><Button variant="ghost" className="w-full" onClick={() => { setShowStepUp(false); callback.current = null; setError(''); setBusy(false) }}>{t('common.cancel')}</Button></form></div>}
  </main>
}
