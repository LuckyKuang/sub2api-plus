import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { GrokTokenInfo } from '@/api/admin/grok'
import { extractApiErrorMessage, extractI18nErrorMessage } from '@/utils/apiError'

export function useGrokOAuth() {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  const [authUrl, setAuthUrl] = useState('')
  const [sessionId, setSessionIdState] = useState('')
  const [state, setStateValue] = useState('')
  const [loading, setLoadingState] = useState(false)
  const [error, setErrorState] = useState('')
  const liveRef = useRef<Record<string, unknown> | null>(null)
  const setSessionId = (value: string) => { if (liveRef.current) liveRef.current.sessionId = value; setSessionIdState(value) }
  const setState = (value: string) => { if (liveRef.current) liveRef.current.state = value; setStateValue(value) }
  const setLoading = (value: boolean) => { if (liveRef.current) liveRef.current.loading = value; setLoadingState(value) }
  const setError = (value: string) => { if (liveRef.current) liveRef.current.error = value; setErrorState(value) }
  const generationRef = useRef(0)

  const resetState = () => {
    generationRef.current += 1
    setAuthUrl('')
    setSessionId('')
    setState('')
    setLoading(false)
    setError('')
  }

  const generateAuthUrl = async (proxyId: number | null | undefined): Promise<boolean> => {
    const run = ++generationRef.current
    setLoading(true)
    setAuthUrl('')
    setSessionId('')
    setState('')
    setError('')

    try {
      const payload: Record<string, unknown> = {}
      if (proxyId) payload.proxy_id = proxyId

      const response = await adminAPI.grok.generateAuthUrl(payload)
      if (run !== generationRef.current) return false
      setAuthUrl(response.auth_url)
      setSessionId(response.session_id)
      setState(response.state)
      return true
    } catch (err: any) {
      if (run !== generationRef.current) return false
      const message = extractApiErrorMessage(err, tRef.current('admin.accounts.oauth.grok.failedToGenerateUrl'))
      setError(message)
      useAppStore.getState().showError(message)
      return false
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  const exchangeAuthCode = async (params: {
    code: string
    sessionId: string
    state: string
    proxyId?: number | null
  }): Promise<GrokTokenInfo | null> => {
    const code = params.code?.trim()
    if (!code || !params.sessionId || !params.state) {
      setError(tRef.current('admin.accounts.oauth.grok.missingExchangeParams'))
      return null
    }

    const run = ++generationRef.current
    setLoading(true)
    setError('')

    try {
      const payload: Record<string, unknown> = {
        session_id: params.sessionId,
        state: params.state,
        code
      }
      if (params.proxyId) payload.proxy_id = params.proxyId

      const result = await adminAPI.grok.exchangeCode(payload as any)
      return run === generationRef.current ? result : null
    } catch (err: any) {
      if (run !== generationRef.current) return null
      const message = extractI18nErrorMessage(
        err,
        t,
        'admin.accounts.oauth.grok.errors',
        tRef.current('admin.accounts.oauth.grok.failedToExchangeCode')
      )
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  const validateRefreshToken = async (
    refreshToken: string,
    proxyId?: number | null
  ): Promise<GrokTokenInfo | null> => {
    if (!refreshToken.trim()) {
      setError(tRef.current('admin.accounts.oauth.grok.pleaseEnterRefreshToken'))
      return null
    }

    const run = ++generationRef.current
    setLoading(true)
    setError('')

    try {
      const result = await adminAPI.grok.refreshGrokToken(refreshToken.trim(), proxyId)
      return run === generationRef.current ? result : null
    } catch (err: any) {
      if (run !== generationRef.current) return null
      setError(extractI18nErrorMessage(
        err,
        t,
        'admin.accounts.oauth.grok.errors',
        tRef.current('admin.accounts.oauth.grok.failedToValidateRT')
      ))
      return null
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  // Build account credentials for create/re-auth. Never persist raw SSO cookies
  // or passwords: those exist only for the one-shot authorize API call.
  const buildCredentials = (tokenInfo: GrokTokenInfo): Record<string, unknown> => {
    const credentials: Record<string, unknown> = {
      access_token: tokenInfo.access_token,
      token_type: tokenInfo.token_type,
      expires_at: tokenInfo.expires_at,
      client_id: tokenInfo.client_id,
      scope: tokenInfo.scope,
      email: tokenInfo.email,
      sub: tokenInfo.sub,
      team_id: tokenInfo.team_id,
      subscription_tier: tokenInfo.subscription_tier,
      entitlement_status: tokenInfo.entitlement_status,
      // Leave base_url unset so system/CLI mode can choose the correct host.
    }
    if (tokenInfo.refresh_token) credentials.refresh_token = tokenInfo.refresh_token
    if (tokenInfo.id_token) credentials.id_token = tokenInfo.id_token
    const blocked = new Set(['sso_token', 'password', 'sso', 'sso-rw'])
    return Object.fromEntries(
      Object.entries(credentials).filter(
        ([key, value]) => !blocked.has(key) && value !== undefined && value !== ''
      )
    )
  }

  const buildExtraInfo = (tokenInfo: GrokTokenInfo): Record<string, unknown> => {
    const extra: Record<string, unknown> = {}
    if (tokenInfo.email) extra.email = tokenInfo.email
    if (tokenInfo.subscription_tier) extra.subscription_tier = tokenInfo.subscription_tier
    if (tokenInfo.entitlement_status) extra.entitlement_status = tokenInfo.entitlement_status
    return extra
  }

  const validateSSOToken = async (
    ssoToken: string,
    proxyId?: number | null
  ): Promise<GrokTokenInfo | null> => {
    if (!ssoToken.trim()) {
      setError(tRef.current('admin.accounts.oauth.grok.pleaseEnterSSOToken', 'Please enter an SSO token'))
      return null
    }
    const run = ++generationRef.current
    setLoading(true)
    setError('')
    try {
      const result = await adminAPI.grok.validateSSOToken(ssoToken.trim(), proxyId)
      return run === generationRef.current ? result : null
    } catch (err: any) {
      if (run !== generationRef.current) return null
      const message = extractI18nErrorMessage(
        err,
        t,
        'admin.accounts.oauth.grok.errors',
        tRef.current('admin.accounts.oauth.grok.failedToValidateSSO', 'Failed to validate SSO token')
      )
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  const authorizePassword = async (
    emailAndPassword: string,
    proxyId?: number | null
  ): Promise<GrokTokenInfo | null> => {
    if (!emailAndPassword.trim()) {
      setError(tRef.current('admin.accounts.oauth.grok.pleaseEnterPassword', 'Please enter email----password'))
      return null
    }
    const run = ++generationRef.current
    setLoading(true)
    setError('')
    try {
      const result = await adminAPI.grok.authorizePassword(emailAndPassword, proxyId)
      return run === generationRef.current ? result : null
    } catch (err: any) {
      if (run !== generationRef.current) return null
      const message = extractI18nErrorMessage(
        err,
        t,
        'admin.accounts.oauth.grok.errors',
        tRef.current('admin.accounts.oauth.grok.failedToAuthorizePassword', 'Password authorization failed')
      )
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  useEffect(() => () => { generationRef.current += 1 }, [])
  const apiRef = useRef<{
    authUrl: string
    sessionId: string
    state: string
    loading: boolean
    error: string
    setError: typeof setError
    setLoading: typeof setLoading
    resetState: typeof resetState
    generateAuthUrl: typeof generateAuthUrl
    exchangeAuthCode: typeof exchangeAuthCode
    validateRefreshToken: typeof validateRefreshToken
    validateSSOToken: typeof validateSSOToken
    authorizePassword: typeof authorizePassword
    buildCredentials: typeof buildCredentials
    buildExtraInfo: typeof buildExtraInfo
    setSessionId: typeof setSessionId
    setOauthState: typeof setState
  } | null>(null)
  if (!apiRef.current) {
    apiRef.current = {
      authUrl: '', sessionId: '', state: '', loading: false, error: '', setError, setLoading, resetState, generateAuthUrl, exchangeAuthCode, validateRefreshToken, validateSSOToken, authorizePassword, buildCredentials, buildExtraInfo, setSessionId, setOauthState: setState
    }
  }
  const api = apiRef.current
  liveRef.current = api
  api.authUrl = authUrl
  api.sessionId = sessionId
  api.state = state
  api.loading = loading
  api.error = error
  return api
}
