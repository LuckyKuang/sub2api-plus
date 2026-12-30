import { useRef, useState } from 'react'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'

export type AddMethod = 'oauth' | 'setup-token'
export type AuthInputMethod =
  | 'manual'
  | 'device_code'
  | 'cookie'
  | 'refresh_token'
  | 'mobile_refresh_token'
  | 'session_token'
  | 'access_token'
  | 'codex_session'
  | 'agent_identity'
  | 'codex_pat'
  | 'sso_cookie'
  | 'email_password'

export interface OAuthState {
  authUrl: string
  authCode: string
  sessionId: string
  sessionKey: string
  loading: boolean
  error: string
}

export interface TokenInfo {
  org_uuid?: string
  account_uuid?: string
  email_address?: string
  [key: string]: unknown
}

export function useAccountOAuth() {
  const [authUrl, setAuthUrl] = useState('')
  const [authCode, setAuthCodeState] = useState('')
  const [sessionId, setSessionIdState] = useState('')
  const [sessionKey, setSessionKeyState] = useState('')
  const [loading, setLoadingState] = useState(false)
  const [error, setErrorState] = useState('')
  const liveRef = useRef<Record<string, unknown> | null>(null)
  const setAuthCode = (value: string) => { if (liveRef.current) liveRef.current.authCode = value; setAuthCodeState(value) }
  const setSessionId = (value: string) => { if (liveRef.current) liveRef.current.sessionId = value; setSessionIdState(value) }
  const setSessionKey = (value: string) => { if (liveRef.current) liveRef.current.sessionKey = value; setSessionKeyState(value) }
  const setLoading = (value: boolean) => { if (liveRef.current) liveRef.current.loading = value; setLoadingState(value) }
  const setError = (value: string) => { if (liveRef.current) liveRef.current.error = value; setErrorState(value) }
  const stateRef = useRef({ authCode, sessionId })
  stateRef.current = { authCode, sessionId }

  const resetState = () => {
    setAuthUrl('')
    setAuthCode('')
    setSessionId('')
    setSessionKey('')
    setLoading(false)
    setError('')
  }

  const generateAuthUrl = async (
    addMethod: AddMethod,
    proxyId?: number | null
  ): Promise<boolean> => {
    setLoading(true)
    setAuthUrl('')
    setSessionId('')
    setError('')

    try {
      const proxyConfig = proxyId ? { proxy_id: proxyId } : {}
      const endpoint =
        addMethod === 'oauth'
          ? '/admin/accounts/generate-auth-url'
          : '/admin/accounts/generate-setup-token-url'

      const response = await adminAPI.accounts.generateAuthUrl(endpoint, proxyConfig)
      setAuthUrl(response.auth_url)
      setSessionId(response.session_id)
      return true
    } catch (err: any) {
      const message = err.response?.data?.detail || 'Failed to generate auth URL'
      setError(message)
      useAppStore.getState().showError(message)
      return false
    } finally {
      setLoading(false)
    }
  }

  const exchangeAuthCode = async (
    addMethod: AddMethod,
    proxyId?: number | null
  ): Promise<TokenInfo | null> => {
    if (!stateRef.current.authCode.trim() || !stateRef.current.sessionId) {
      setError('Missing auth code or session ID')
      return null
    }

    setLoading(true)
    setError('')

    try {
      const proxyConfig = proxyId ? { proxy_id: proxyId } : {}
      const endpoint =
        addMethod === 'oauth'
          ? '/admin/accounts/exchange-code'
          : '/admin/accounts/exchange-setup-token-code'

      const tokenInfo = await adminAPI.accounts.exchangeCode(endpoint, {
        session_id: stateRef.current.sessionId,
        code: stateRef.current.authCode.trim(),
        ...proxyConfig
      })

      return tokenInfo as TokenInfo
    } catch (err: any) {
      const message = err.response?.data?.detail || 'Failed to exchange auth code'
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      setLoading(false)
    }
  }

  const cookieAuth = async (
    addMethod: AddMethod,
    sessionKeyValue: string,
    proxyId?: number | null
  ): Promise<TokenInfo | null> => {
    if (!sessionKeyValue.trim()) {
      setError('Please enter sessionKey')
      return null
    }

    setLoading(true)
    setError('')

    try {
      const proxyConfig = proxyId ? { proxy_id: proxyId } : {}
      const endpoint =
        addMethod === 'oauth'
          ? '/admin/accounts/cookie-auth'
          : '/admin/accounts/setup-token-cookie-auth'

      const tokenInfo = await adminAPI.accounts.exchangeCode(endpoint, {
        session_id: '',
        code: sessionKeyValue.trim(),
        ...proxyConfig
      })

      return tokenInfo as TokenInfo
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Cookie authorization failed')
      return null
    } finally {
      setLoading(false)
    }
  }

  const parseSessionKeys = (input: string): string[] => {
    return input
      .split('\n')
      .map((k) => k.trim())
      .filter((k) => k)
  }

  const buildExtraInfo = (tokenInfo: TokenInfo): Record<string, string> | undefined => {
    const extra: Record<string, string> = {}
    if (tokenInfo.org_uuid) {
      extra.org_uuid = tokenInfo.org_uuid
    }
    if (tokenInfo.account_uuid) {
      extra.account_uuid = tokenInfo.account_uuid
    }
    if (tokenInfo.email_address) {
      extra.email_address = tokenInfo.email_address
    }
    return Object.keys(extra).length > 0 ? extra : undefined
  }

  const apiRef = useRef<{
    authUrl: string
    authCode: string
    sessionId: string
    sessionKey: string
    loading: boolean
    error: string
    setAuthCode: typeof setAuthCode
    setSessionKey: typeof setSessionKey
    setSessionId: typeof setSessionId
    setLoading: typeof setLoading
    setError: typeof setError
    resetState: typeof resetState
    generateAuthUrl: typeof generateAuthUrl
    exchangeAuthCode: typeof exchangeAuthCode
    cookieAuth: typeof cookieAuth
    parseSessionKeys: typeof parseSessionKeys
    buildExtraInfo: typeof buildExtraInfo
  } | null>(null)
  if (!apiRef.current) {
    apiRef.current = {
      authUrl: '', authCode: '', sessionId: '', sessionKey: '', loading: false, error: '',
      setAuthCode, setSessionKey, setSessionId, setLoading, setError, resetState,
      generateAuthUrl, exchangeAuthCode, cookieAuth, parseSessionKeys, buildExtraInfo
    }
  }
  const api = apiRef.current
  liveRef.current = api
  api.authUrl = authUrl
  api.authCode = authCode
  api.sessionId = sessionId
  api.sessionKey = sessionKey
  api.loading = loading
  api.error = error
  return api
}
