import { useTranslation } from 'react-i18next'
import { useCallback, useEffect, useRef, useState } from 'react'
import accountsAPI from '@/api/admin/accounts'
import antigravityAPI from '@/api/admin/antigravity'
import { cnOAuthRequest, isCNOAuthPlatform, type CNOAuthAccountInput, type CNOAuthPlatform, type CNOAuthSession } from '@/api/admin/cnOAuth'
import geminiAPI from '@/api/admin/gemini'
import grokAPI from '@/api/admin/grok'
import zhipuAPI, { type ZhipuLinkPoll, type ZhipuLinkSession, type ZhipuLinkToken, type ZhipuOAuthCapabilities, type ZhipuPlanKind, type ZhipuProvider } from '@/api/admin/zhipu'
import type { Account, AccountPlatform } from '@/types'
import { Button, Input, Textarea } from '@/components/common/primitives'
import { ChoiceField, SectionTitle } from './formControls'
import { useAssistance } from './hooks'
import { assertCredentialOwner, credentialOwner } from './safety'

interface OAuthResult { credentials: Record<string, unknown>; extra?: Record<string, unknown>; type: 'oauth' | 'setup-token' }

export function ProviderOAuthSetup({ platform, type, proxyId, account, accountInput, onCredentials, onCompleted }: {
  platform: AccountPlatform; type: 'oauth' | 'setup-token'; proxyId: number | null; account?: Account | null
  accountInput?: CNOAuthAccountInput; onCredentials: (result: OAuthResult) => void; onCompleted: () => void
}) {
  if (isCNOAuthPlatform(platform)) return <CNOAuthSetup platform={platform} proxyId={proxyId} account={account} accountInput={accountInput} onCompleted={onCompleted} />
  if (platform === 'zhipu') return <ZhipuSetup proxyId={proxyId} accountInput={accountInput} onCompleted={onCompleted} />
  return <LegacyOAuthSetup platform={platform} type={type} proxyId={proxyId} account={account} onCredentials={onCredentials} onCompleted={onCompleted} />
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function defined(values: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== ''))
}

function LegacyOAuthSetup({ platform, type, proxyId, account, onCredentials, onCompleted }: {
  platform: AccountPlatform; type: 'oauth' | 'setup-token'; proxyId: number | null; account?: Account | null
  onCredentials: (result: OAuthResult) => void; onCompleted: () => void
}) {
  const { t } = useTranslation()
  const { readOnly, context } = useAssistance()
  const [method, setMethod] = useState<'manual' | 'device_code' | 'cookie' | 'refresh_token' | 'sso_cookie' | 'password'>('manual')
  const [session, setSession] = useState<{ auth_url: string; session_id: string; state: string } | null>(null)
  const [code, setCode] = useState('')
  const [state, setState] = useState('')
  const [projectId, setProjectId] = useState('')
  const [tierId, setTierId] = useState(typeof account?.credentials?.tier_id === 'string' ? account.credentials.tier_id : '')
  const [oauthType, setOauthType] = useState(typeof account?.credentials?.oauth_type === 'string' ? account.credentials.oauth_type : 'code_assist')
  const [grokPasswordEnabled, setGrokPasswordEnabled] = useState(false)
  const [geminiAIStudioEnabled, setGeminiAIStudioEnabled] = useState(false)
  const [cookie, setCookie] = useState('')
  const [refreshToken, setRefreshToken] = useState('')
  const [clientId, setClientId] = useState('')
  const [sso, setSso] = useState('')
  const [password, setPassword] = useState('')
  const [device, setDevice] = useState<{ user_code: string; verification_url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const mounted = useRef(true)
  const reset = useCallback(() => {
    generation.current += 1
    if (!mounted.current) return
    setSession(null); setCode(''); setState(''); setProjectId(''); setTierId(typeof account?.credentials?.tier_id === 'string' ? account.credentials.tier_id : ''); setOauthType(typeof account?.credentials?.oauth_type === 'string' ? account.credentials.oauth_type : 'code_assist'); setCookie(''); setRefreshToken(''); setClientId(''); setSso(''); setPassword(''); setDevice(null); setBusy(false); busyRef.current = false; setError('')
  }, [account])
  useEffect(() => { mounted.current = true; reset(); return () => { mounted.current = false; generation.current += 1 } }, [platform, type, proxyId, account?.id, context?.userId, reset])
  useEffect(() => {
    let active = true
    if (platform === 'grok') void grokAPI.getCapabilities().then(value => { if (active) setGrokPasswordEnabled(value.password_auth_enabled) }).catch(() => {})
    if (platform === 'gemini') void geminiAPI.getCapabilities().then(value => { if (active) setGeminiAIStudioEnabled(value.ai_studio_oauth_enabled) }).catch(() => {})
    return () => { active = false }
  }, [platform])
  const current = () => {
    if (readOnly) throw new Error('This user assistance view is read-only.')
    const run = generation.current
    if (!mounted.current) throw new Error('Authorization closed')
    return run
  }
  const deliver = async (result: OAuthResult, run = current()) => {
    if (!account) { if (run === generation.current) onCredentials(result); return }
    const latest = await accountsAPI.getById(account.id)
    assertCredentialOwner(credentialOwner(account), latest, result.type)
    if (run !== generation.current) return
    await accountsAPI.applyOAuthCredentials(account.id, { expected_owner: account.oauth_credential_owner!, type: result.type, credentials: result.credentials, extra: result.extra })
    await accountsAPI.clearError(account.id)
    if (run === generation.current) onCompleted()
  }
  const run = async (action: () => Promise<void>) => {
    if (busyRef.current) return
    const active = generation.current
    busyRef.current = true
    try { current(); setBusy(true); setError(''); await action() } catch (err) { if (mounted.current && active === generation.current) setError(errorMessage(err, 'Authorization failed')) } finally { if (mounted.current && active === generation.current) { busyRef.current = false; setBusy(false) } }
  }
  const generate = () => run(async () => {
    const active = current()
    const proxy = proxyId ? { proxy_id: proxyId } : {}
    let created: { auth_url: string; session_id: string; state?: string }
    if (platform === 'openai') created = await accountsAPI.generateAuthUrl('/admin/openai/generate-auth-url', { ...proxy, ...(account ? { account_id: account.id } : {}) })
    else if (platform === 'gemini') created = await geminiAPI.generateAuthUrl({ ...proxy, oauth_type: oauthType as 'code_assist' | 'google_one' | 'ai_studio', ...(oauthType === 'code_assist' && projectId.trim() ? { project_id: projectId.trim() } : {}), ...(tierId.trim() ? { tier_id: tierId.trim() } : {}) })
    else if (platform === 'antigravity') created = await antigravityAPI.generateAuthUrl(proxy)
    else if (platform === 'grok') created = await grokAPI.generateAuthUrl(proxy)
    else created = await accountsAPI.generateAuthUrl(type === 'oauth' ? '/admin/accounts/generate-auth-url' : '/admin/accounts/generate-setup-token-url', proxy)
    if (active !== generation.current) return
    const nextState = created.state ?? (() => { try { return new URL(created.auth_url).searchParams.get('state') ?? '' } catch { return '' } })()
    setSession({ auth_url: created.auth_url, session_id: created.session_id, state: nextState }); setState(nextState)
  })
  const exchange = () => run(async () => {
    const active = current()
    if (!session || !code.trim()) throw new Error('Generate an authorization URL and paste the callback code first')
    const proxy = proxyId ? { proxy_id: proxyId } : {}
    if (platform === 'openai') {
      if (!state.trim()) throw new Error('OAuth state is required')
      const token = await accountsAPI.exchangeCode('/admin/openai/exchange-code', { session_id: session.session_id, code: code.trim(), state: state.trim(), ...proxy })
      await deliver({ type: 'oauth', credentials: defined({ access_token: token.access_token, refresh_token: token.refresh_token, id_token: token.id_token, email: token.email, chatgpt_account_id: token.chatgpt_account_id, chatgpt_user_id: token.chatgpt_user_id, organization_id: token.organization_id, plan_type: token.plan_type, subscription_expires_at: token.subscription_expires_at, client_id: token.client_id, expires_at: token.expires_at }), extra: defined({ email: token.email, name: token.name, privacy_mode: token.privacy_mode }) }, active)
    } else if (platform === 'gemini') {
      if (!state.trim()) throw new Error('OAuth state is required')
      const token = await geminiAPI.exchangeCode({ session_id: session.session_id, code: code.trim(), state: state.trim(), oauth_type: oauthType as 'code_assist' | 'google_one' | 'ai_studio', ...(tierId.trim() ? { tier_id: tierId.trim() } : {}), ...proxy })
      await deliver({ type: 'oauth', credentials: defined({ access_token: token.access_token, refresh_token: token.refresh_token, token_type: token.token_type, scope: token.scope, expires_at: token.expires_at, project_id: token.project_id, oauth_type: token.oauth_type, tier_id: token.tier_id }), extra: token.extra }, active)
    } else if (platform === 'antigravity') {
      if (!state.trim()) throw new Error('OAuth state is required')
      const token = await antigravityAPI.exchangeCode({ session_id: session.session_id, code: code.trim(), state: state.trim(), ...proxy })
      await deliver({ type: 'oauth', credentials: defined({ access_token: token.access_token, refresh_token: token.refresh_token, token_type: token.token_type, expires_at: token.expires_at, project_id: token.project_id, email: token.email, plan_type: token.plan_type, ...(projectId.trim() ? { antigravity_project_id: projectId.trim() } : {}) }) }, active)
    } else if (platform === 'grok') {
      if (!state.trim()) throw new Error('OAuth state is required')
      const token = await grokAPI.exchangeCode({ session_id: session.session_id, code: code.trim(), state: state.trim(), ...proxy })
      await deliver({ type: 'oauth', credentials: grokCredentials(token), extra: defined({ email: token.email, subscription_tier: token.subscription_tier, entitlement_status: token.entitlement_status }) }, active)
    } else {
      const token = await accountsAPI.exchangeCode(type === 'oauth' ? '/admin/accounts/exchange-code' : '/admin/accounts/exchange-setup-token-code', { session_id: session.session_id, code: code.trim(), ...proxy })
      await deliver({ type, credentials: token, extra: defined({ org_uuid: token.org_uuid, account_uuid: token.account_uuid, email_address: token.email_address }) }, active)
    }
    if (active === generation.current) reset()
  })
  const startDevice = () => run(async () => {
    const active = current()
    const started = await accountsAPI.startOpenAIDeviceCode('/admin/openai/device-code/start', proxyId ? { proxy_id: proxyId } : {})
    if (active !== generation.current) return
    setSession({ auth_url: started.verification_url, session_id: started.session_id, state: '' })
    setDevice({ user_code: started.user_code, verification_url: started.verification_url })
    const startedAt = Date.now()
    while (active === generation.current) {
      const token = await accountsAPI.pollOpenAIDeviceCode('/admin/openai/device-code/poll', started.session_id)
      if (active !== generation.current) return
      if (token.pending === true) {
        if (Date.now() - startedAt >= 15 * 60 * 1000) throw new Error('Device authorization timed out')
        await new Promise(resolve => setTimeout(resolve, Math.max(1, started.interval_seconds || 5) * 1000))
        continue
      }
      await deliver({ type: 'oauth', credentials: openAICredentials(token), extra: defined({ email: token.email, name: token.name, privacy_mode: token.privacy_mode }) }, active)
      if (active === generation.current) reset()
      return
    }
  })
  const cookieAuth = () => run(async () => {
    const active = current()
    const token = await accountsAPI.exchangeCode(type === 'oauth' ? '/admin/accounts/cookie-auth' : '/admin/accounts/setup-token-cookie-auth', { session_id: '', code: cookie.trim(), ...(proxyId ? { proxy_id: proxyId } : {}) })
    await deliver({ type, credentials: token, extra: defined({ org_uuid: token.org_uuid, account_uuid: token.account_uuid, email_address: token.email_address }) }, active)
    if (active === generation.current) reset()
  })
  const validateRefresh = () => run(async () => {
    const active = current()
    if (!refreshToken.trim()) throw new Error('Refresh token is required')
    const proxy = proxyId ?? undefined
    if (platform === 'openai') {
      const token = await accountsAPI.refreshOpenAIToken(refreshToken.trim(), proxy, '/admin/openai/refresh-token', clientId.trim() || undefined)
      await deliver({ type: 'oauth', credentials: openAICredentials(token), extra: defined({ email: token.email, name: token.name, privacy_mode: token.privacy_mode }) }, active)
    } else if (platform === 'antigravity') {
      const token = await antigravityAPI.refreshAntigravityToken(refreshToken.trim(), proxy)
      await deliver({ type: 'oauth', credentials: defined({ access_token: token.access_token, refresh_token: token.refresh_token ?? refreshToken.trim(), token_type: token.token_type, expires_at: token.expires_at, project_id: token.project_id, email: token.email, plan_type: token.plan_type, ...(projectId.trim() ? { antigravity_project_id: projectId.trim() } : {}) }) }, active)
    } else {
      const token = await grokAPI.refreshGrokToken(refreshToken.trim(), proxy)
      await deliver({ type: 'oauth', credentials: grokCredentials(token), extra: defined({ email: token.email, subscription_tier: token.subscription_tier, entitlement_status: token.entitlement_status }) }, active)
    }
    if (active === generation.current) reset()
  })
  const grokSpecial = (kind: 'sso' | 'password') => run(async () => {
    const active = current()
    const token = kind === 'sso' ? await grokAPI.validateSSOToken(sso.trim(), proxyId) : await grokAPI.authorizePassword(password.trim(), proxyId)
    await deliver({ type: 'oauth', credentials: grokCredentials(token), extra: defined({ email: token.email, subscription_tier: token.subscription_tier, entitlement_status: token.entitlement_status }) }, active)
    if (active === generation.current) { setSso(''); setPassword(''); reset() }
  })
  const methods = [{ value: 'manual', label: t('adminConsole.manualCallback', { defaultValue: 'Manual callback' }) }, ...(platform === 'openai' ? [{ value: 'device_code', label: t('admin.accounts.oauth.openai.deviceCodeAuth', { defaultValue: 'Device code' }) }] : []), ...(platform === 'anthropic' ? [{ value: 'cookie', label: t('adminConsole.sessionKey', { defaultValue: 'Session key' }) }] : []), ...(['openai', 'antigravity', 'grok'].includes(platform) ? [{ value: 'refresh_token', label: t('adminConsole.refreshToken', { defaultValue: 'Refresh token' }) }] : []), ...(platform === 'grok' ? [{ value: 'sso_cookie', label: t('adminConsole.ssoCookie', { defaultValue: 'SSO cookie' }) }, ...(grokPasswordEnabled ? [{ value: 'password', label: t('adminConsole.emailAndPassword', { defaultValue: 'Email and password' }) }] : [])] : [])]
  return <section className="space-y-4 rounded-lg border border-[var(--surface-edge)] p-4">
    <SectionTitle title={`${platform} OAuth setup`} description={t('adminConsole.authorizationMaterialIsExchangedServerSideAnd', { defaultValue: 'Authorization material is exchanged server-side and is never placed in the advanced JSON editor.' })} />
    <ChoiceField label={t('adminConsole.authorizationMethod', { defaultValue: 'Authorization method' })} value={method} onChange={value => { reset(); setMethod(value as typeof method) }} options={methods} />
    {platform === 'gemini' && <><ChoiceField label={t('adminConsole.geminiOauthType', { defaultValue: 'Gemini OAuth type' })} value={oauthType} onChange={setOauthType} options={[{ value: 'code_assist', label: 'Code Assist' }, { value: 'google_one', label: 'Google One' }, ...(geminiAIStudioEnabled ? [{ value: 'ai_studio', label: 'AI Studio' }] : [])]} />{oauthType === 'code_assist' && <Input label={t('admin.accounts.oauth.gemini.projectIdLabel', { defaultValue: 'Project ID (optional)' })} value={projectId} onChange={setProjectId} />}<Input label={t('adminConsole.tierIdOptional', { defaultValue: 'Tier ID (optional)' })} value={tierId} onChange={setTierId} /></>}
    {platform === 'antigravity' && <Input label={t('adminConsole.antigravityProjectIdOptional', { defaultValue: 'Antigravity project ID (optional)' })} value={projectId} onChange={setProjectId} />}
    {(method === 'manual' || method === 'device_code') && <div className="flex flex-wrap items-center gap-2"><Button variant="secondary" disabled={busy || readOnly} onClick={method === 'device_code' ? startDevice : generate}>{method === 'device_code' ? t('adminConsole.startDeviceAuthorization', { defaultValue: 'Start device authorization' }) : t('admin.accounts.oauth.zhipu.start', { defaultValue: 'Generate authorization URL' })}</Button>{session && <a className="btn btn-secondary btn-sm" href={session.auth_url} target="_blank" rel="noopener noreferrer">{t('adminConsole.openAuthorization', { defaultValue: 'Open authorization' })}</a>}</div>}
    {device && <div role="status" className="rounded-lg surface-inset p-3"><p>{t('adminConsole.enterCode', { defaultValue: 'Enter code' })} <strong className="font-mono">{device.user_code}</strong> at <a className="text-primary-600 underline" href={device.verification_url} target="_blank" rel="noopener noreferrer">{device.verification_url}</a></p><p className="mt-1 text-xs surface-muted">Waiting for device authorization…</p></div>}
    {session?.auth_url && <Input label={t('adminConsole.authorizationUrl', { defaultValue: 'Authorization URL' })} readOnly value={session.auth_url} />}
    {method === 'manual' && <><Textarea label={t('adminConsole.callbackUrlOrAuthorizationCode', { defaultValue: 'Callback URL or authorization code' })} value={code} onChange={setCode} rows={2} /><Input label={t('adminConsole.oauthState', { defaultValue: 'OAuth state' })} value={state} onChange={setState} /><Button loading={busy} disabled={readOnly || !session || !code.trim()} onClick={exchange}>{t('admin.accounts.oauth.domestic.exchange', { defaultValue: 'Complete authorization' })}</Button></>}
    {method === 'cookie' && <><Textarea label={t('adminConsole.sessionKey', { defaultValue: 'Session key' })} value={cookie} onChange={setCookie} rows={2} /><Button loading={busy} disabled={readOnly || !cookie.trim()} onClick={cookieAuth}>{t('adminConsole.authorizeSessionKey', { defaultValue: 'Authorize session key' })}</Button></>}
    {method === 'refresh_token' && <><Textarea label={t('adminConsole.refreshToken', { defaultValue: 'Refresh token' })} value={refreshToken} onChange={setRefreshToken} rows={2} />{platform === 'openai' && <Input label={t('adminConsole.oauthClientIdOptional', { defaultValue: 'OAuth client ID (optional)' })} value={clientId} onChange={setClientId} />}<Button loading={busy} disabled={readOnly || !refreshToken.trim()} onClick={validateRefresh}>{t('adminConsole.validateAndAuthorize', { defaultValue: 'Validate and authorize' })}</Button></>}
    {method === 'sso_cookie' && <><Textarea label={t('adminConsole.ssoCookie', { defaultValue: 'SSO cookie' })} value={sso} onChange={setSso} rows={2} /><Button loading={busy} disabled={readOnly || !sso.trim()} onClick={() => grokSpecial('sso')}>{t('adminConsole.authorizeSsoCookie', { defaultValue: 'Authorize SSO cookie' })}</Button></>}
    {method === 'password' && <><Input label={t('common.email', { defaultValue: 'Email' })} value={password.split('----')[0]} onChange={email => setPassword(`${email}----${password.split('----').slice(1).join('----')}`)} /><Input label={t('common.password', { defaultValue: 'Password' })} type="password" value={password.split('----').slice(1).join('----')} onChange={value => setPassword(`${password.split('----')[0]}----${value}`)} /><Button loading={busy} disabled={readOnly || !password.trim()} onClick={() => grokSpecial('password')}>{t('adminConsole.authorizePassword', { defaultValue: 'Authorize password' })}</Button></>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </section>
}

function openAICredentials(token: Record<string, unknown>) {
  return defined({ access_token: token.access_token, expires_at: token.expires_at, refresh_token: token.refresh_token, id_token: token.id_token, email: token.email, chatgpt_account_id: token.chatgpt_account_id, chatgpt_user_id: token.chatgpt_user_id, organization_id: token.organization_id, plan_type: token.plan_type, subscription_expires_at: token.subscription_expires_at, client_id: token.client_id })
}

function grokCredentials(token: Record<string, unknown>) {
  return defined({ access_token: token.access_token, refresh_token: token.refresh_token, token_type: token.token_type, id_token: token.id_token, expires_at: token.expires_at, client_id: token.client_id, scope: token.scope, email: token.email, sub: token.sub, team_id: token.team_id, subscription_tier: token.subscription_tier, entitlement_status: token.entitlement_status })
}

function CNOAuthSetup({ platform, proxyId, account, accountInput, onCompleted }: {
  platform: CNOAuthPlatform; proxyId: number | null; account?: Account | null; accountInput?: CNOAuthAccountInput; onCompleted: () => void
}) {
  const { t } = useTranslation()
  const { readOnly, context } = useAssistance()
  const [region, setRegion] = useState(String(account?.credentials?.oauth_region ?? 'cn'))
  const [session, setSession] = useState<CNOAuthSession | null>(null)
  const [callback, setCallback] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [failed, setFailed] = useState(false)
  const [expired, setExpired] = useState(false)
  const generation = useRef(0)
  const sessionRef = useRef<CNOAuthSession | null>(null)
  useEffect(() => { sessionRef.current = session }, [session])
  useEffect(() => () => { generation.current += 1; const current = sessionRef.current; if (current && current.status !== 'completed') void cnOAuthRequest(platform, 'cancel', { session_id: current.session_id }).catch(() => {}) }, [platform, context?.userId])
  useEffect(() => { generation.current += 1; busyRef.current = false; setBusy(false); setSession(null); setCallback(''); setFailed(false); setExpired(false) }, [context?.userId])
  const start = async () => {
    if (readOnly || busyRef.current) return
    const active = ++generation.current
    busyRef.current = true
    setBusy(true); setFailed(false); setExpired(false); setSession(null)
    try {
      if (account) { const latest = await accountsAPI.getById(account.id); assertCredentialOwner(credentialOwner(account), latest, account.type) }
      if (active !== generation.current) return
      const created = await cnOAuthRequest(platform, 'start', { region, ...(proxyId ? { proxy_id: proxyId } : {}), ...(account ? { account_id: account.id } : {}) })
      if (active === generation.current) setSession(created)
      else void cnOAuthRequest(platform, 'cancel', { session_id: created.session_id }).catch(() => {})
    } catch { if (active === generation.current) setFailed(true) } finally { if (active === generation.current) { busyRef.current = false; setBusy(false) } }
  }
  const advance = useCallback(async (manualCallback?: string) => {
    const current = sessionRef.current
    if (!current || busyRef.current || busy || readOnly || expired) return
    const active = generation.current
    busyRef.current = true
    setBusy(true); setFailed(false)
    try {
      const result = await cnOAuthRequest(platform, manualCallback ? 'exchange' : 'poll', { session_id: current.session_id, ...(manualCallback ? { callback: manualCallback } : {}) })
      if (active !== generation.current) return
      setSession(result)
      if (result.status === 'cancelled') setFailed(true)
      if (Date.parse(result.expires_at) <= Date.now()) setExpired(true)
    } catch { if (active === generation.current) setFailed(true) } finally { if (active === generation.current) { busyRef.current = false; setBusy(false) } }
  }, [busy, expired, platform, readOnly])
  useEffect(() => {
    if (!session || expired || !['pending', 'ready'].includes(session.status) || (platform === 'deepseek' && session.status === 'pending')) return
    const timer = setTimeout(() => { if (session.status === 'ready' || platform === 'deepseek') return; void advance() }, Math.max(1, session.interval_seconds) * 1000)
    return () => clearTimeout(timer)
  }, [session, expired, platform, advance])
  const complete = async () => {
    if (!session || session.status !== 'ready' || readOnly || expired || busyRef.current) return
    const active = generation.current
    busyRef.current = true
    setBusy(true); setFailed(false)
    try {
      const result = await cnOAuthRequest(platform, 'complete', { ...(account ? {} : accountInput ?? {}), session_id: session.session_id })
      if (active !== generation.current) return
      setSession(result)
      if (result.account_id || result.status === 'completed') onCompleted()
      else setFailed(true)
    } catch { if (active === generation.current) setFailed(true) } finally { if (active === generation.current) { busyRef.current = false; setBusy(false) } }
  }
  return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" data-testid="cn-oauth-panel"><SectionTitle title={`${platform} OAuth`} description="The server owns the polling credential; this panel only carries the opaque session." />
    {!session ? <>{platform !== 'deepseek' && <ChoiceField label={t('admin.backup.s3.region', { defaultValue: 'Region' })} value={region} onChange={setRegion} options={[{ value: 'cn', label: t('admin.accounts.oauth.domestic.cn', { defaultValue: 'China' }) }, { value: 'global', label: t('adminConsole.international', { defaultValue: 'International' }) }]} />}<Button loading={busy} disabled={readOnly} onClick={start}>{account ? t('adminConsole.reauthorize', { defaultValue: 'Reauthorize' }) : t('adminConsole.startAuthorization', { defaultValue: 'Start authorization' })}</Button></> : <>
      {session.user_code && <p className="font-mono text-lg" data-testid="cn-oauth-user-code">{session.user_code}</p>}
      {session.status === 'pending' && !expired && <a className="btn btn-secondary btn-sm" href={session.authorize_url} target="_blank" rel="noopener noreferrer">{t('adminConsole.openAuthorization', { defaultValue: 'Open authorization' })}</a>}
      {platform === 'deepseek' && session.status === 'pending' && !expired && <><Textarea label={t('adminConsole.callbackUrl', { defaultValue: 'Callback URL' })} value={callback} onChange={setCallback} rows={2} /><Button variant="secondary" disabled={busy || !callback.trim()} onClick={() => advance(callback.trim())}>{t('adminConsole.exchangeCallback', { defaultValue: 'Exchange callback' })}</Button></>}
      {session.status === 'pending' && !expired && <p role="status" className="text-sm surface-muted">Waiting for authorization…</p>}
      {session.status === 'ready' && <Button loading={busy} disabled={readOnly || expired} onClick={complete}>{account ? t('adminConsole.saveReauthorization', { defaultValue: 'Save reauthorization' }) : t('admin.accounts.oauth.zhipu.create', { defaultValue: 'Create account' })}</Button>}
      {expired && <p role="alert" className="text-sm text-red-600">{t('adminConsole.authorizationExpired', { defaultValue: 'Authorization expired' })}</p>}
      <Button variant="ghost" size="sm" onClick={() => { generation.current += 1; setSession(null); setExpired(false); setFailed(false) }}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button>
    </>}{failed && <p role="alert" className="text-sm text-red-600">{t('admin.accounts.oauth.authFailed', { defaultValue: 'Authorization failed' })}</p>}</section>
}

function ZhipuSetup({ proxyId, accountInput, onCompleted }: { proxyId: number | null; accountInput?: CNOAuthAccountInput; onCompleted: () => void }) {
  const { t } = useTranslation()
  const { readOnly, context } = useAssistance()
  const [capabilities, setCapabilities] = useState<ZhipuOAuthCapabilities | null>(null)
  const [provider, setProvider] = useState<ZhipuProvider>('bigmodel')
  const [plan, setPlan] = useState<ZhipuPlanKind>('individual-coding-plan')
  const [teamOrganization, setTeamOrganization] = useState('')
  const [teamProject, setTeamProject] = useState('')
  const [session, setSession] = useState<ZhipuLinkSession | null>(null)
  const [ready, setReady] = useState<ZhipuLinkToken | null>(null)
  const [callback, setCallback] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [pollVersion, setPollVersion] = useState(0)
  const generation = useRef(0)
  const pollingRef = useRef(false)
  const sessionRef = useRef<ZhipuLinkSession | null>(null)
  useEffect(() => { sessionRef.current = session }, [session])
  useEffect(() => { let active = true; void zhipuAPI.getZhipuOAuthCapabilities().then(value => { if (active) setCapabilities(value) }).catch(err => { if (active) setError(errorMessage(err, 'Could not load GLM capabilities')) }); return () => { active = false; generation.current += 1 } }, [])
  useEffect(() => { generation.current += 1; busyRef.current = false; pollingRef.current = false; setBusy(false); setSession(null); setReady(null); setExpired(false); setError('') }, [context?.userId])
  const start = async () => {
    if (readOnly || !capabilities?.enabled || busyRef.current) return
    const active = ++generation.current
    busyRef.current = true
    setBusy(true); setError(''); setReady(null); setExpired(false)
    try { const created = await zhipuAPI.startZhipuLink({ provider, ...(proxyId ? { proxy_id: proxyId } : {}) }); if (active === generation.current) setSession(created) } catch (err) { if (active === generation.current) setError(errorMessage(err, 'Could not start GLM authorization')) } finally { if (active === generation.current) { busyRef.current = false; setBusy(false) } }
  }
  const poll = useCallback(async () => {
    const current = sessionRef.current
    if (!current || ready || busy || readOnly || pollingRef.current) return
    if (Date.parse(current.expires_at) <= Date.now()) { setExpired(true); return }
    const active = generation.current
    pollingRef.current = true
    try {
      const result: ZhipuLinkPoll = await zhipuAPI.pollZhipuLink(current.session_id)
      if (active !== generation.current) return
      if (result.ready) { setReady(result.ready); setError('') }
    } catch (err) { if (active === generation.current) setError(errorMessage(err, 'Could not check GLM authorization')) } finally { if (active === generation.current) { pollingRef.current = false; setPollVersion(version => version + 1) } }
  }, [busy, readOnly, ready])
  useEffect(() => {
    if (!session || ready || expired) return
    const timer = setTimeout(() => void poll(), Math.max(1, session.interval_seconds || 2) * 1000)
    return () => clearTimeout(timer)
  }, [session, ready, expired, poll, pollVersion])
  const exchange = async () => {
    if (!session || !callback.trim() || readOnly || busyRef.current) return
    const active = generation.current
    busyRef.current = true
    setBusy(true); setError('')
    try { const result = await zhipuAPI.exchangeZhipuLink(session.session_id, callback.trim(), proxyId ?? undefined); if (active !== generation.current) return; if (result.ready) setReady(result.ready); else setError('Authorization did not return a credential') } catch (err) { if (active === generation.current) setError(errorMessage(err, 'Could not exchange GLM callback')) } finally { if (active === generation.current) { busyRef.current = false; setBusy(false) } }
  }
  const create = async () => {
    if (!session || !ready || readOnly || expired || busyRef.current) return
    const active = generation.current
    busyRef.current = true
    setBusy(true); setError('')
    try {
      await zhipuAPI.createZhipuAccountFromLink({ session_id: session.session_id, provider: ready.provider, plan_kind: plan, ...(plan === 'team-coding-plan' ? { team_organization: teamOrganization.trim(), team_project: teamProject.trim() } : {}), access_token: ready.access_token, ...(ready.refresh_token ? { refresh_token: ready.refresh_token } : {}), ...(ready.zcode_jwt_token ? { zcode_jwt_token: ready.zcode_jwt_token } : {}), ...(accountInput?.name ? { name: accountInput.name } : {}), concurrency: accountInput?.concurrency ?? 3, priority: accountInput?.priority ?? 0, ...(proxyId ? { proxy_id: proxyId } : {}), group_ids: accountInput?.group_ids ?? [] })
      if (active === generation.current) onCompleted()
    } catch (err) { if (active === generation.current) setError(errorMessage(err, 'Could not create GLM account')) } finally { if (active === generation.current) { busyRef.current = false; setBusy(false) } }
  }
  if (capabilities && !capabilities.enabled) return <p role="status" className="rounded-lg surface-inset p-3 text-sm surface-muted">{t('adminConsole.glmAccountLinkingIsUnavailable', { defaultValue: 'GLM account linking is unavailable.' })}</p>
  return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" data-testid="zhipu-oauth-panel"><SectionTitle title={t('adminConsole.glmZcodeAccountLink', { defaultValue: 'GLM ZCode account link' })} description="Authorize in a browser; the server polls the platform and creates the account from the one-time link." />
    <div className="grid gap-3 sm:grid-cols-2"><ChoiceField label={t('admin.channelMonitor.columns.provider', { defaultValue: 'Provider' })} value={provider} onChange={value => setProvider(value as ZhipuProvider)} options={(capabilities?.providers ?? ['bigmodel', 'zai']).map(value => ({ value, label: value }))} disabled={!!session} /><ChoiceField label={t('admin.accounts.ollamaCloud.plan', { defaultValue: 'Plan' })} value={plan} onChange={value => setPlan(value as ZhipuPlanKind)} options={(capabilities?.supported_plan_kinds ?? capabilities?.plan_kinds ?? ['individual-coding-plan', 'team-coding-plan', 'start-plan', 'off-peak']).map(value => ({ value, label: value }))} /></div>
    {plan === 'team-coding-plan' && <div className="grid gap-3 sm:grid-cols-2"><Input label={t('adminConsole.teamOrganization', { defaultValue: 'Team organization' })} value={teamOrganization} onChange={setTeamOrganization} /><Input label={t('adminConsole.teamProject', { defaultValue: 'Team project' })} value={teamProject} onChange={setTeamProject} /></div>}
    {session && <div className="space-y-2"><a className="btn btn-secondary btn-sm" href={session.authorize_url} target="_blank" rel="noopener noreferrer">{t('adminConsole.openAuthorization', { defaultValue: 'Open authorization' })}</a><Input label={t('adminConsole.authorizationUrl', { defaultValue: 'Authorization URL' })} readOnly value={session.authorize_url} /><Button variant="secondary" size="sm" loading={busy} onClick={poll}>{t('admin.accounts.oauth.zhipu.checkNow', { defaultValue: 'Check now' })}</Button><Textarea label={t('adminConsole.callbackFallback', { defaultValue: 'Callback fallback' })} value={callback} onChange={setCallback} rows={2} /><Button variant="secondary" size="sm" disabled={!callback.trim() || busy} onClick={exchange}>{t('adminConsole.exchangeCallback', { defaultValue: 'Exchange callback' })}</Button></div>}
    {ready && <p role="status" className="text-sm text-emerald-600">{t('adminConsole.authorizedAs', { defaultValue: 'Authorized as' })} {ready.user.user_name || ready.user.user_email || ready.user.user_id}</p>}
    {expired && <p role="alert" className="text-sm text-red-600">{t('adminConsole.authorizationExpired', { defaultValue: 'Authorization expired' })}</p>}
    {!session ? <Button loading={busy} disabled={readOnly || !capabilities?.enabled} onClick={start}>{t('adminConsole.startGlmAuthorization', { defaultValue: 'Start GLM authorization' })}</Button> : <Button loading={busy} disabled={readOnly || !ready || expired} onClick={create}>{t('adminConsole.createGlmAccount', { defaultValue: 'Create GLM account' })}</Button>}
    {session && <Button variant="ghost" size="sm" onClick={() => { generation.current += 1; setSession(null); setReady(null); setExpired(false); setError('') }}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </section>
}
