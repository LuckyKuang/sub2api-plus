import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { GeminiOAuthCapabilities } from '@/api/admin/gemini'

export interface GeminiTokenInfo {
  access_token?: string
  refresh_token?: string
  token_type?: string
  scope?: string
  expires_at?: number | string
  project_id?: string
  oauth_type?: string
  tier_id?: string
  extra?: Record<string, unknown>
  [key: string]: unknown
}

export function useGeminiOAuth() {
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

  const generateAuthUrl = async (
    proxyId: number | null | undefined,
    projectId?: string | null,
    oauthType?: string,
    tierId?: string
  ): Promise<boolean> => {
    setLoading(true)
    setAuthUrl('')
    setSessionId('')
    setState('')
    setError('')

    try {
      const payload: Record<string, unknown> = {}
      if (proxyId) payload.proxy_id = proxyId
      const trimmedProjectID = projectId?.trim()
      if (trimmedProjectID) payload.project_id = trimmedProjectID
      if (oauthType) payload.oauth_type = oauthType
      const trimmedTierID = tierId?.trim()
      if (trimmedTierID) payload.tier_id = trimmedTierID

      const response = await adminAPI.gemini.generateAuthUrl(payload as any)
      setAuthUrl(response.auth_url)
      setSessionId(response.session_id)
      setState(response.state)
      return true
    } catch (err: unknown) {
      const message = extractApiErrorMessage(err, tRef.current('admin.accounts.oauth.gemini.failedToGenerateUrl'))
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
    oauthType?: string
    tierId?: string
  }): Promise<GeminiTokenInfo | null> => {
    const code = params.code?.trim()
    if (!code || !params.sessionId || !params.state) {
      setError(tRef.current('admin.accounts.oauth.gemini.missingExchangeParams'))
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
      if (params.oauthType) payload.oauth_type = params.oauthType
      const trimmedTierID = params.tierId?.trim()
      if (trimmedTierID) payload.tier_id = trimmedTierID

      const tokenInfo = await adminAPI.gemini.exchangeCode(payload as any)
      return tokenInfo as GeminiTokenInfo
    } catch (err: any) {
      const errorMessage = err.message || err.response?.data?.message || ''
      const message = errorMessage.includes('missing project_id')
        ? tRef.current('admin.accounts.oauth.gemini.missingProjectId')
        : errorMessage || tRef.current('admin.accounts.oauth.gemini.failedToExchangeCode')
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      setLoading(false)
    }
  }

  const buildCredentials = (tokenInfo: GeminiTokenInfo): Record<string, unknown> => {
    let expiresAt: string | undefined
    if (typeof tokenInfo.expires_at === 'number' && Number.isFinite(tokenInfo.expires_at)) {
      expiresAt = Math.floor(tokenInfo.expires_at).toString()
    } else if (typeof tokenInfo.expires_at === 'string' && tokenInfo.expires_at.trim()) {
      expiresAt = tokenInfo.expires_at.trim()
    }

    return {
      access_token: tokenInfo.access_token,
      refresh_token: tokenInfo.refresh_token,
      token_type: tokenInfo.token_type,
      expires_at: expiresAt,
      scope: tokenInfo.scope,
      project_id: tokenInfo.project_id,
      oauth_type: tokenInfo.oauth_type,
      tier_id: tokenInfo.tier_id
    }
  }

  const buildExtraInfo = (tokenInfo: GeminiTokenInfo): Record<string, unknown> | undefined => {
    if (!tokenInfo.extra || typeof tokenInfo.extra !== 'object') return undefined
    return tokenInfo.extra
  }

  const getCapabilities = async (): Promise<GeminiOAuthCapabilities | null> => {
    try {
      return await adminAPI.gemini.getCapabilities()
    } catch (err: any) {
      // Capabilities are optional for older servers; don't block the UI.
      return null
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
    buildCredentials: typeof buildCredentials
    buildExtraInfo: typeof buildExtraInfo
    getCapabilities: typeof getCapabilities
    setSessionId: typeof setSessionId
    setOauthState: typeof setState
  } | null>(null)
  if (!apiRef.current) {
    apiRef.current = {
      authUrl: '', sessionId: '', state: '', loading: false, error: '', setError, setLoading, resetState, generateAuthUrl, exchangeAuthCode, buildCredentials, buildExtraInfo, getCapabilities, setSessionId, setOauthState: setState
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
