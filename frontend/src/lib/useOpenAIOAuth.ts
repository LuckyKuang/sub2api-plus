import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import { extractApiErrorMessage, extractI18nErrorMessage } from '@/utils/apiError'

export interface OpenAITokenInfo {
  access_token?: string
  refresh_token?: string
  client_id?: string
  id_token?: string
  token_type?: string
  expires_in?: number
  expires_at?: number
  scope?: string
  email?: string
  name?: string
  plan_type?: string
  subscription_expires_at?: string
  privacy_mode?: string
  // OpenAI specific IDs (extracted from ID Token)
  chatgpt_account_id?: string
  chatgpt_user_id?: string
  organization_id?: string
  [key: string]: unknown
}

export type OpenAIOAuthPlatform = 'openai'

export function useOpenAIOAuth() {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const endpointPrefix = '/admin/openai'

  const [authUrl, setAuthUrl] = useState('')
  const [sessionId, setSessionIdState] = useState('')
  const [oauthState, setOauthStateValue] = useState('')
  const [loading, setLoadingState] = useState(false)
  const [error, setErrorState] = useState('')
  const liveRef = useRef<Record<string, unknown> | null>(null)
  const setSessionId = (value: string) => { if (liveRef.current) liveRef.current.sessionId = value; setSessionIdState(value) }
  const setOauthState = (value: string) => { if (liveRef.current) liveRef.current.oauthState = value; setOauthStateValue(value) }
  const setLoading = (value: boolean) => { if (liveRef.current) liveRef.current.loading = value; setLoadingState(value) }
  const setError = (value: string) => { if (liveRef.current) liveRef.current.error = value; setErrorState(value) }
  const generationRef = useRef(0)

  // A reset revokes pending results as well as clearing visible state.
  const resetState = () => {
    generationRef.current += 1
    setAuthUrl('')
    setSessionId('')
    setOauthState('')
    setLoading(false)
    setError('')
  }

  const generateAuthUrl = async (
    proxyId?: number | null,
    redirectUri?: string,
    accountId?: number
  ): Promise<boolean> => {
    const run = ++generationRef.current
    setLoading(true)
    setAuthUrl('')
    setSessionId('')
    setOauthState('')
    setError('')

    try {
      const payload: Record<string, unknown> = {}
      if (proxyId) {
        payload.proxy_id = proxyId
      }
      if (redirectUri) {
        payload.redirect_uri = redirectUri
      }
      if (accountId) {
        payload.account_id = accountId
      }

      const response = await adminAPI.accounts.generateAuthUrl(
        `${endpointPrefix}/generate-auth-url`,
        payload
      )
      if (run !== generationRef.current) return false
      setAuthUrl(response.auth_url)
      setSessionId(response.session_id)
      try {
        const parsed = new URL(response.auth_url)
        setOauthState(parsed.searchParams.get('state') || '')
      } catch {
        setOauthState('')
      }
      return true
    } catch (err: any) {
      if (run !== generationRef.current) return false
      const message = extractApiErrorMessage(err, tRef.current('admin.accounts.oauth.openai.failedToGenerateUrl'))
      setError(message)
      useAppStore.getState().showError(message)
      return false
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  const startDeviceCode = async (
    proxyId?: number | null
  ): Promise<{ session_id: string; user_code: string; verification_url: string; interval_seconds: number } | null> => {
    const run = ++generationRef.current
    setLoading(true)
    setError('')
    try {
      const payload: { proxy_id?: number } = {}
      if (proxyId) {
        payload.proxy_id = proxyId
      }
      const result = await adminAPI.accounts.startOpenAIDeviceCode(
        `${endpointPrefix}/device-code/start`,
        payload
      )
      if (run !== generationRef.current) return null
      setSessionId(result.session_id)
      return result
    } catch (err: any) {
      if (run !== generationRef.current) return null
      const message = extractApiErrorMessage(err, tRef.current('admin.accounts.oauth.openai.failedToStartDeviceCode'))
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  const pollDeviceCode = async (currentSessionId: string): Promise<OpenAITokenInfo | { pending: true } | null> => {
    const run = generationRef.current
    setError('')
    try {
      const result = await adminAPI.accounts.pollOpenAIDeviceCode(
        `${endpointPrefix}/device-code/poll`,
        currentSessionId
      )
      if (run !== generationRef.current) return null
      if (result && result.pending === true) {
        return { pending: true }
      }
      return result as OpenAITokenInfo
    } catch (err: any) {
      if (run !== generationRef.current) return null
      const message = extractI18nErrorMessage(
        err,
        t,
        'admin.accounts.oauth.openai.errors',
        tRef.current('admin.accounts.oauth.openai.failedToPollDeviceCode')
      )
      setError(message)
      useAppStore.getState().showError(message)
      return null
    }
  }

  // Exchange auth code for tokens
  const exchangeAuthCode = async (
    code: string,
    currentSessionId: string,
    state: string,
    proxyId?: number | null
  ): Promise<OpenAITokenInfo | null> => {
    if (!code.trim() || !currentSessionId || !state.trim()) {
      setError('Missing auth code, session ID, or state')
      return null
    }

    const run = ++generationRef.current
    setLoading(true)
    setError('')

    try {
      const payload: { session_id: string; code: string; state: string; proxy_id?: number } = {
        session_id: currentSessionId,
        code: code.trim(),
        state: state.trim()
      }
      if (proxyId) {
        payload.proxy_id = proxyId
      }

      const tokenInfo = await adminAPI.accounts.exchangeCode(`${endpointPrefix}/exchange-code`, payload)
      return run === generationRef.current ? tokenInfo as OpenAITokenInfo : null
    } catch (err: any) {
      if (run !== generationRef.current) return null
      const message = extractI18nErrorMessage(
        err,
        t,
        'admin.accounts.oauth.openai.errors',
        tRef.current('admin.accounts.oauth.openai.failedToExchangeCode')
      )
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  // Validate refresh token and get full token info
  // clientId: 指定 OAuth client_id（用于第三方渠道获取的 RT，如 app_LlGpXReQgckcGGUo2JrYvtJK）
  const validateRefreshToken = async (
    refreshToken: string,
    proxyId?: number | null,
    clientId?: string
  ): Promise<OpenAITokenInfo | null> => {
    if (!refreshToken.trim()) {
      setError('Missing refresh token')
      return null
    }

    const run = ++generationRef.current
    setLoading(true)
    setError('')

    try {
      // Use dedicated refresh-token endpoint
      const tokenInfo = await adminAPI.accounts.refreshOpenAIToken(
        refreshToken.trim(),
        proxyId,
        `${endpointPrefix}/refresh-token`,
        clientId
      )
      return run === generationRef.current ? tokenInfo as OpenAITokenInfo : null
    } catch (err: any) {
      if (run !== generationRef.current) return null
      const message = extractI18nErrorMessage(
        err,
        t,
        'admin.accounts.oauth.openai.errors',
        tRef.current('admin.accounts.oauth.openai.failedToValidateRT')
      )
      setError(message)
      useAppStore.getState().showError(message)
      return null
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  // Build credentials for OpenAI OAuth account (aligned with backend BuildAccountCredentials)
  const buildCredentials = (tokenInfo: OpenAITokenInfo): Record<string, unknown> => {
    const creds: Record<string, unknown> = {
      access_token: tokenInfo.access_token,
      expires_at: tokenInfo.expires_at
    }

    // 仅在返回了新的 refresh_token 时才写入，防止用空值覆盖已有令牌
    if (tokenInfo.refresh_token) {
      creds.refresh_token = tokenInfo.refresh_token
    }
    if (tokenInfo.id_token) {
      creds.id_token = tokenInfo.id_token
    }
    if (tokenInfo.email) {
      creds.email = tokenInfo.email
    }
    if (tokenInfo.chatgpt_account_id) {
      creds.chatgpt_account_id = tokenInfo.chatgpt_account_id
    }
    if (tokenInfo.chatgpt_user_id) {
      creds.chatgpt_user_id = tokenInfo.chatgpt_user_id
    }
    if (tokenInfo.organization_id) {
      creds.organization_id = tokenInfo.organization_id
    }
    if (tokenInfo.plan_type) {
      creds.plan_type = tokenInfo.plan_type
    }
    if (tokenInfo.subscription_expires_at) {
      creds.subscription_expires_at = tokenInfo.subscription_expires_at
    }
    if (tokenInfo.client_id) {
      creds.client_id = tokenInfo.client_id
    }

    return creds
  }

  // Build extra info from token response
  const buildExtraInfo = (tokenInfo: OpenAITokenInfo): Record<string, string> | undefined => {
    const extra: Record<string, string> = {}
    if (tokenInfo.email) {
      extra.email = tokenInfo.email
    }
    if (tokenInfo.name) {
      extra.name = tokenInfo.name
    }
    if (tokenInfo.privacy_mode) {
      extra.privacy_mode = tokenInfo.privacy_mode
    }
    return Object.keys(extra).length > 0 ? extra : undefined
  }

  useEffect(() => () => { generationRef.current += 1 }, [])
  const apiRef = useRef<{
    authUrl: string
    sessionId: string
    oauthState: string
    loading: boolean
    error: string
    setError: typeof setError
    setLoading: typeof setLoading
    resetState: typeof resetState
    generateAuthUrl: typeof generateAuthUrl
    startDeviceCode: typeof startDeviceCode
    pollDeviceCode: typeof pollDeviceCode
    exchangeAuthCode: typeof exchangeAuthCode
    validateRefreshToken: typeof validateRefreshToken
    buildCredentials: typeof buildCredentials
    buildExtraInfo: typeof buildExtraInfo
    setSessionId: typeof setSessionId
    setOauthState: typeof setOauthState
  } | null>(null)
  if (!apiRef.current) {
    apiRef.current = {
      authUrl: '', sessionId: '', oauthState: '', loading: false, error: '', setError, setLoading, resetState, generateAuthUrl, startDeviceCode, pollDeviceCode, exchangeAuthCode, validateRefreshToken, buildCredentials, buildExtraInfo, setSessionId, setOauthState
    }
  }
  const api = apiRef.current
  liveRef.current = api
  api.authUrl = authUrl
  api.sessionId = sessionId
  api.oauthState = oauthState
  api.loading = loading
  api.error = error
  return api
}
