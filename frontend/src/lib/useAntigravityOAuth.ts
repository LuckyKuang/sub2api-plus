import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { AntigravityTokenInfo } from '@/api/admin/antigravity'

export function useAntigravityOAuth() {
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

  const resetState = () => {
    setAuthUrl('')
    setSessionId('')
    setState('')
    setLoading(false)
    setError('')
  }

  const generateAuthUrl = async (proxyId: number | null | undefined): Promise<boolean> => {
    setLoading(true)
    setAuthUrl('')
    setSessionId('')
    setState('')
    setError('')

    try {
      const payload: Record<string, unknown> = {}
      if (proxyId) payload.proxy_id = proxyId

      const response = await adminAPI.antigravity.generateAuthUrl(payload as any)
      setAuthUrl(response.auth_url)
      setSessionId(response.session_id)
      setState(response.state)
      return true
    } catch (err: any) {
      const message = err.response?.data?.detail || tRef.current('admin.accounts.oauth.antigravity.failedToGenerateUrl')
      setError(message)
      useAppStore.getState().showError(message)
      return false
    } finally {
      setLoading(false)
    }
  }

  const exchangeAuthCode = async (params: {
    code: string
    sessionId: string
    state: string
    proxyId?: number | null
  }): Promise<AntigravityTokenInfo | null> => {
    const code = params.code?.trim()
    if (!code || !params.sessionId || !params.state) {
      setError(tRef.current('admin.accounts.oauth.antigravity.missingExchangeParams'))
      return null
    }

    setLoading(true)
    setError('')

    try {
      const payload: Record<string, unknown> = {
        session_id: params.sessionId,
        state: params.state,
        code
      }
      if (params.proxyId) payload.proxy_id = params.proxyId

      const tokenInfo = await adminAPI.antigravity.exchangeCode(payload as any)
      return tokenInfo as AntigravityTokenInfo
    } catch (err: any) {
      const message = err.response?.data?.detail || tRef.current('admin.accounts.oauth.antigravity.failedToExchangeCode')
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      setLoading(false)
    }
  }

  const validateRefreshToken = async (
    refreshToken: string,
    proxyId?: number | null
  ): Promise<AntigravityTokenInfo | null> => {
    if (!refreshToken.trim()) {
      setError(tRef.current('admin.accounts.oauth.antigravity.pleaseEnterRefreshToken'))
      return null
    }

    setLoading(true)
    setError('')

    try {
      const tokenInfo = await adminAPI.antigravity.refreshAntigravityToken(
        refreshToken.trim(),
        proxyId
      )
      return tokenInfo as AntigravityTokenInfo
    } catch (err: any) {
      setError(err.response?.data?.detail || tRef.current('admin.accounts.oauth.antigravity.failedToValidateRT'))
      // Don't show global error toast for batch validation to avoid spamming
      return null
    } finally {
      setLoading(false)
    }
  }

  const buildCredentials = (
    tokenInfo: AntigravityTokenInfo,
    fallbackRefreshToken?: string
  ): Record<string, unknown> => {
    let expiresAt: string | undefined
    if (typeof tokenInfo.expires_at === 'number' && Number.isFinite(tokenInfo.expires_at)) {
      expiresAt = Math.floor(tokenInfo.expires_at).toString()
    } else if (typeof tokenInfo.expires_at === 'string' && tokenInfo.expires_at.trim()) {
      expiresAt = tokenInfo.expires_at.trim()
    }
    const refreshToken = tokenInfo.refresh_token?.trim()
      ? tokenInfo.refresh_token
      : fallbackRefreshToken

    return {
      access_token: tokenInfo.access_token,
      refresh_token: refreshToken,
      token_type: tokenInfo.token_type,
      expires_at: expiresAt,
      project_id: tokenInfo.project_id,
      email: tokenInfo.email,
      ...(tokenInfo.plan_type ? { plan_type: tokenInfo.plan_type } : {})
    }
  }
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
    buildCredentials: typeof buildCredentials
    setSessionId: typeof setSessionId
    setOauthState: typeof setState
  } | null>(null)
  if (!apiRef.current) {
    apiRef.current = {
      authUrl: '', sessionId: '', state: '', loading: false, error: '', setError, setLoading, resetState, generateAuthUrl, exchangeAuthCode, validateRefreshToken, buildCredentials, setSessionId, setOauthState: setState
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
