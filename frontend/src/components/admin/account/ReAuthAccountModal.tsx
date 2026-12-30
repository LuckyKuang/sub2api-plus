/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import {
  useAccountOAuth,
  type AddMethod,
  type AuthInputMethod
} from '@/lib/accountOAuth'
import { useOpenAIOAuth, type OpenAITokenInfo } from '@/lib/accountOAuth'
import { useGeminiOAuth } from '@/lib/accountOAuth'
import { useAntigravityOAuth } from '@/lib/accountOAuth'
import { useGrokOAuth } from '@/lib/accountOAuth'
import type { Account } from '@/types'
import { isCNOAuthPlatform } from '@/api/admin/cnOAuth'
import { accountOAuthOwnerSnapshot } from '@/utils/accountOAuthOwnerSnapshot'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import CNOAuthPanel from '@/components/account/CNOAuthPanel'
import { Icon } from '@/components/common/Icon'
import OAuthAuthorizationFlow from '@/components/account/OAuthAuthorizationFlow'
interface OAuthFlowExposed {
  authCode: string
  oauthState: string
  projectId: string
  sessionKey: string
  inputMethod: AuthInputMethod
  reset: () => void
}

interface Props {
  show: boolean
  account: Account | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}


function createInitialState() {
  return {
    addMethod: 'oauth' as AddMethod,
    geminiOAuthType: 'code_assist' as 'code_assist' | 'google_one' | 'ai_studio',
    openaiDeviceCode: null as {
      session_id: string
      user_code: string
      verification_url: string
      interval_seconds: number
    } | null,
    openaiDeviceCodePolling: false,
    reauthGeneration: 0,
  }
}

type ReAuthState = ReturnType<typeof createInitialState>

export default function ReAuthAccountModal(props: Props) {
  const [, setOauthFlowRevision] = useState(0)
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props

  const claudeOAuth = useAccountOAuth()
  const openaiOAuth = useOpenAIOAuth()
  const geminiOAuth = useGeminiOAuth()
  const antigravityOAuth = useAntigravityOAuth()
  const grokOAuth = useGrokOAuth()

  const [state, setState] = useState(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<ReAuthState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const { addMethod, geminiOAuthType, openaiDeviceCode, openaiDeviceCodePolling, reauthGeneration } = state

  const oauthFlowRef = useRef<OAuthFlowExposed | null>(null)
  const openaiDeviceCodeGenerationRef = useRef(0)

  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const isOpenAI = props.account?.platform === 'openai'
  const isOpenAILike = isOpenAI
  const isGemini = props.account?.platform === 'gemini'
  const isAnthropic = props.account?.platform === 'anthropic'
  const isAntigravity = props.account?.platform === 'antigravity'
  const isGrok = props.account?.platform === 'grok'
  const hasLegacyOAuthFlow = ['openai', 'grok', 'anthropic', 'gemini', 'antigravity'].includes(props.account?.platform || '')
  const grokInitialInputMethod: AuthInputMethod = (() => {
    if (!isGrok) return 'manual'
    const creds = (props.account?.credentials || {}) as Record<string, unknown>
    const hasRT =
      props.account?.credentials_status?.has_refresh_token === true ||
      (typeof creds.refresh_token === 'string' && creds.refresh_token.trim() !== '') ||
      (typeof creds.has_refresh_token === 'boolean' && creds.has_refresh_token)
    if (hasRT) return 'refresh_token'
    return 'sso_cookie'
  })()

  const currentAuthUrl = (() => {
    if (isOpenAILike) return openaiOAuth.authUrl
    if (isGemini) return geminiOAuth.authUrl
    if (isAntigravity) return antigravityOAuth.authUrl
    if (isGrok) return grokOAuth.authUrl
    return claudeOAuth.authUrl
  })()
  const currentSessionId = (() => {
    if (isOpenAILike) return openaiOAuth.sessionId
    if (isGemini) return geminiOAuth.sessionId
    if (isAntigravity) return antigravityOAuth.sessionId
    if (isGrok) return grokOAuth.sessionId
    return claudeOAuth.sessionId
  })()
  const currentLoading = (() => {
    if (isOpenAILike) return openaiOAuth.loading
    if (isGemini) return geminiOAuth.loading
    if (isAntigravity) return antigravityOAuth.loading
    if (isGrok) return grokOAuth.loading
    return claudeOAuth.loading
  })()
  const currentError = (() => {
    if (isOpenAILike) return openaiOAuth.error
    if (isGemini) return geminiOAuth.error
    if (isAntigravity) return antigravityOAuth.error
    if (isGrok) return grokOAuth.error
    return claudeOAuth.error
  })()

  // Footer "complete auth" only for code-exchange flows, not SSO/password/RT.
  const isManualInputMethod = (() => {
    const method = oauthFlowRef.current?.inputMethod ?? grokInitialInputMethod
    if (method === 'sso_cookie' || method === 'email_password' || method === 'refresh_token') {
      return false
    }
    return (
      isOpenAILike ||
      isGemini ||
      isAntigravity ||
      isGrok ||
      method === 'manual'
    )
  })()

  const canExchangeCode = (() => {
    const authCode = oauthFlowRef.current?.authCode || ''
    const sessionId = currentSessionId
    const loading = currentLoading
    return authCode.trim() && sessionId && !loading
  })()

  const captureOwner = () => ({ generation: stateRef.current.reauthGeneration, account: propsRef.current.account, expectedOwner: propsRef.current.account?.oauth_credential_owner || '' })
  type ReauthOwner = ReturnType<typeof captureOwner>

  const ownsFlow = (owner: ReauthOwner) => propsRef.current.show && owner.account !== null && owner.generation === stateRef.current.reauthGeneration

  const resetState = () => {
    const account = propsRef.current.account
    const oauthType = account?.credentials?.oauth_type
    update({
      reauthGeneration: stateRef.current.reauthGeneration + 1,
      addMethod: account?.platform === 'anthropic' && account?.type === 'setup-token' ? 'setup-token' : 'oauth',
      geminiOAuthType: account?.platform === 'gemini' && (oauthType === 'google_one' || oauthType === 'ai_studio') ? oauthType : 'code_assist',
      openaiDeviceCode: null,
      openaiDeviceCodePolling: false,
    })
    openaiDeviceCodeGenerationRef.current += 1
    claudeOAuth.resetState()
    openaiOAuth.resetState()
    geminiOAuth.resetState()
    antigravityOAuth.resetState()
    grokOAuth.resetState()
    oauthFlowRef.current?.reset()
  }

  const ownerSnapshot = accountOAuthOwnerSnapshot(props.account)
  const prevShowRef = useRef(props.show)
  const prevOwnerRef = useRef(ownerSnapshot)
  useEffect(() => {
    const showChanged = prevShowRef.current !== props.show
    const ownerChanged = prevOwnerRef.current !== ownerSnapshot
    if (!showChanged && !ownerChanged) return
    prevShowRef.current = props.show
    prevOwnerRef.current = ownerSnapshot
    resetState()
    if (showChanged && props.show && props.account) {
      if (isAnthropic && (props.account.type === 'oauth' || props.account.type === 'setup-token')) {
        update({ addMethod: props.account.type as AddMethod })
      }
      if (isGemini) {
        const creds = (props.account.credentials || {}) as Record<string, unknown>
        update({ geminiOAuthType: creds.oauth_type === 'google_one' ? 'google_one' : creds.oauth_type === 'ai_studio' ? 'ai_studio' : 'code_assist' })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show, ownerSnapshot])

  useEffect(() => () => {
    openaiDeviceCodeGenerationRef.current += 1
    stateRef.current = { ...stateRef.current, reauthGeneration: stateRef.current.reauthGeneration + 1 }
  }, [])

    const handleClose = () => {
      resetState()
      emit('close')
    }

    const handleNativeReauthorized = async (id: number) => {
      const owner = captureOwner()
      if (!ownsFlow(owner) || owner.account?.id !== id) return
      try {
        const updated = await adminAPI.accounts.getById(id)
        if (!ownsFlow(owner)) return
        useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
        emit('reauthorized', updated)
        handleClose()
      } catch {
        if (!ownsFlow(owner)) return
        useAppStore.getState().showError(t('admin.accounts.oauth.domestic.reload'))
      }
    }

    const handleStartOpenAIDeviceCode = async () => {
      if (!props.account) return
      const owner = captureOwner()
      const accountID = props.account.id
      const generation = ++openaiDeviceCodeGenerationRef.current
      update({ openaiDeviceCodePolling: false })
      const started = await openaiOAuth.startDeviceCode(props.account.proxy_id)
      if (!started || generation !== openaiDeviceCodeGenerationRef.current || !ownsFlow(owner)) return
      update({ openaiDeviceCode: started })
      update({ openaiDeviceCodePolling: true })
      const intervalMs = Math.max(1, started.interval_seconds || 5) * 1000
      const startedAt = Date.now()
      const timeoutMs = 15 * 60 * 1000
      while (generation === openaiDeviceCodeGenerationRef.current && ownsFlow(owner)) {
        const result = await openaiOAuth.pollDeviceCode(started.session_id)
        if (generation !== openaiDeviceCodeGenerationRef.current || !ownsFlow(owner)) return
        if (!result) {
          update({ openaiDeviceCodePolling: false })
          return
        }
        if ('pending' in result && result.pending) {
          if (Date.now() - startedAt >= timeoutMs) {
            update({ openaiDeviceCodePolling: false })
            useAppStore.getState().showError(t('admin.accounts.oauth.openai.deviceCodeTimeout'))
            return
          }
          await new Promise((resolve) => setTimeout(resolve, intervalMs))
          continue
        }
        update({ openaiDeviceCodePolling: false })
        const tokenInfo = result as OpenAITokenInfo
        const credentials = openaiOAuth.buildCredentials(tokenInfo)
        const extra = openaiOAuth.buildExtraInfo(tokenInfo)
        try {
          const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(accountID, {
            expected_owner: owner.expectedOwner,
            type: 'oauth',
            credentials,
            extra
          })
          if (!ownsFlow(owner)) return
          useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          {
            const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
            openaiOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
        }
        return
      }
    }

    const handleGenerateUrl = async () => {
      if (!props.account) return

      if (isOpenAILike) {
        await openaiOAuth.generateAuthUrl(props.account.proxy_id, undefined, props.account.id)
      } else if (isGemini) {
        const creds = (props.account.credentials || {}) as Record<string, unknown>
        const tierId = typeof creds.tier_id === 'string' ? creds.tier_id : undefined
        const projectId = geminiOAuthType === 'code_assist' ? oauthFlowRef.current?.projectId : undefined
        await geminiOAuth.generateAuthUrl(props.account.proxy_id, projectId, geminiOAuthType, tierId)
      } else if (isAntigravity) {
        await antigravityOAuth.generateAuthUrl(props.account.proxy_id)
      } else if (isGrok) {
        await grokOAuth.generateAuthUrl(props.account.proxy_id)
      } else {
        await claudeOAuth.generateAuthUrl(addMethod, props.account.proxy_id)
      }
    }

    const handleExchangeCode = async () => {
      if (!props.account) return
      const owner = captureOwner()
      const accountID = props.account.id

      const authCode = oauthFlowRef.current?.authCode || ''
      if (!authCode.trim()) return

      if (isOpenAILike) {
        // OpenAI OAuth flow
        const oauthClient = openaiOAuth
        const sessionId = oauthClient.sessionId
        if (!sessionId) return
        const stateToUse = (oauthFlowRef.current?.oauthState || oauthClient.oauthState || '').trim()
        if (!stateToUse) {
          {
            const __oauthError = t('admin.accounts.oauth.authFailed')
            oauthClient.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
          return
        }

        const tokenInfo = await oauthClient.exchangeAuthCode(
          authCode.trim(),
          sessionId,
          stateToUse,
          props.account.proxy_id
        )
        if (!tokenInfo || !ownsFlow(owner)) return

        // Build credentials and extra info
        const credentials = oauthClient.buildCredentials(tokenInfo)
        const extra = oauthClient.buildExtraInfo(tokenInfo)

        try {
          const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(accountID, {
            expected_owner: owner.expectedOwner,
            type: 'oauth',
            credentials,
            extra
          })
          if (!ownsFlow(owner)) return

          useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          {
            const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
            oauthClient.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
        }
      } else if (isGemini) {
        const sessionId = geminiOAuth.sessionId
        if (!sessionId) return

        const stateFromInput = oauthFlowRef.current?.oauthState || ''
        const stateToUse = stateFromInput || geminiOAuth.state
        if (!stateToUse) return

        const tokenInfo = await geminiOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId,
          state: stateToUse,
          proxyId: props.account.proxy_id,
          oauthType: geminiOAuthType,
          tierId: typeof (props.account.credentials as any)?.tier_id === 'string' ? ((props.account.credentials as any).tier_id as string) : undefined
        })
        if (!tokenInfo) return

        const credentials = geminiOAuth.buildCredentials(tokenInfo)

        try {
          const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(props.account.id, {
            expected_owner: owner.expectedOwner,
            type: 'oauth',
            credentials
          })
          useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          {
            const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
            geminiOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
        }
      } else if (isAntigravity) {
        // Antigravity OAuth flow
        const sessionId = antigravityOAuth.sessionId
        if (!sessionId) return

        const stateFromInput = oauthFlowRef.current?.oauthState || ''
        const stateToUse = stateFromInput || antigravityOAuth.state
        if (!stateToUse) return

        const tokenInfo = await antigravityOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId,
          state: stateToUse,
          proxyId: props.account.proxy_id
        })
        if (!tokenInfo) return

        // Stored keys missing from the payload are kept; blank these so another Google account's values don't stay.
        const credentials = {
          ...antigravityOAuth.buildCredentials(tokenInfo),
          project_id: tokenInfo.project_id ?? '',
          email: tokenInfo.email ?? '',
          plan_type: tokenInfo.plan_type ?? ''
        }

        try {
          const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(props.account.id, {
            expected_owner: owner.expectedOwner,
            type: 'oauth',
            credentials
          })
          useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          {
            const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
            antigravityOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
        }
      } else if (isGrok) {
        const sessionId = grokOAuth.sessionId
        if (!sessionId) return

        const stateFromInput = oauthFlowRef.current?.oauthState || ''
        const stateToUse = stateFromInput || grokOAuth.state
        if (!stateToUse) return

        const tokenInfo = await grokOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId,
          state: stateToUse,
          proxyId: props.account.proxy_id
        })
        if (!tokenInfo || !ownsFlow(owner)) return

        const credentials = grokOAuth.buildCredentials(tokenInfo)
        const extra = grokOAuth.buildExtraInfo(tokenInfo)

        try {
          const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(accountID, {
            expected_owner: owner.expectedOwner,
            type: 'oauth',
            credentials,
            extra
          })
          if (!ownsFlow(owner)) return

          useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          {
            const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
            grokOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
        }
      } else {
        // Claude OAuth flow
        const sessionId = claudeOAuth.sessionId
        if (!sessionId) return

        claudeOAuth.setLoading(true)
        {
          const __oauthError = ''
          claudeOAuth.setError(__oauthError)
        }
        try {
          const proxyConfig = props.account.proxy_id ? { proxy_id: props.account.proxy_id } : {}
          const endpoint =
            addMethod === 'oauth'
              ? '/admin/accounts/exchange-code'
              : '/admin/accounts/exchange-setup-token-code'

          const tokenInfo = await adminAPI.accounts.exchangeCode(endpoint, {
            session_id: sessionId,
            code: authCode.trim(),
            ...proxyConfig
          })

          const extra = claudeOAuth.buildExtraInfo(tokenInfo)

          const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(props.account.id, {
            expected_owner: owner.expectedOwner,
            type: addMethod as 'oauth' | 'setup-token',
            credentials: tokenInfo as unknown as Record<string, unknown>,
            extra
          })

          useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          {
            const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
            claudeOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
        } finally {
          claudeOAuth.setLoading(false)
        }
      }
    }

    const handleCookieAuth = async (sessionKey: string) => {
      const owner = captureOwner()
      if (!props.account || isOpenAILike) return

      claudeOAuth.setLoading(true)
      {
        const __oauthError = ''
        claudeOAuth.setError(__oauthError)
      }
      try {
        const proxyConfig = props.account.proxy_id ? { proxy_id: props.account.proxy_id } : {}
        const endpoint =
          addMethod === 'oauth'
            ? '/admin/accounts/cookie-auth'
            : '/admin/accounts/setup-token-cookie-auth'

        const tokenInfo = await adminAPI.accounts.exchangeCode(endpoint, {
          session_id: '',
          code: sessionKey.trim(),
          ...proxyConfig
        })

        const extra = claudeOAuth.buildExtraInfo(tokenInfo)

        const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(props.account.id, {
          expected_owner: owner.expectedOwner,
          type: addMethod as 'oauth' | 'setup-token',
          credentials: tokenInfo as unknown as Record<string, unknown>,
          extra
        })

        useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
        emit('reauthorized', updatedAccount)
        handleClose()
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.cookieAuthFailed')
          claudeOAuth.setError(__oauthError)
        }
      } finally {
        claudeOAuth.setLoading(false)
      }
    }

    /** Apply Grok Build OAuth tokens onto the existing account (never store password/SSO). */
    const applyGrokReauthTokenInfo = async (tokenInfo: {
      access_token?: string
      refresh_token?: string
      email?: string
      [key: string]: unknown
    }, owner: ReauthOwner) => {
      if (!ownsFlow(owner) || !owner.account) return
      const credentials = grokOAuth.buildCredentials(tokenInfo as any)
      const extra = grokOAuth.buildExtraInfo(tokenInfo as any)
      const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(owner.account.id, {
        expected_owner: owner.expectedOwner,
        type: 'oauth',
        credentials,
        extra
      })
      if (!ownsFlow(owner)) return
      useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
      emit('reauthorized', updatedAccount)
      handleClose()
    }

    /** Re-auth the existing account with one refresh token. */
    const handleValidateRefreshToken = async (refreshTokenInput: string) => {
      if (!props.account) return
      const owner = captureOwner()
      const accountID = props.account.id
      if (isGrok) {
        await handleGrokValidateRefreshToken(refreshTokenInput)
        return
      }

      const refreshToken = refreshTokenInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)[0]
      if (!refreshToken) return

      if (isOpenAILike) {
        openaiOAuth.setLoading(true)
        {
          const __oauthError = ''
          openaiOAuth.setError(__oauthError)
        }
        try {
          const tokenInfo = await openaiOAuth.validateRefreshToken(refreshToken, props.account.proxy_id)
          if (!tokenInfo || !ownsFlow(owner)) return

          const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(accountID, {
            expected_owner: owner.expectedOwner,
            type: 'oauth',
            credentials: openaiOAuth.buildCredentials(tokenInfo),
            extra: openaiOAuth.buildExtraInfo(tokenInfo)
          })
          if (!ownsFlow(owner)) return
          useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          {
            const __oauthError = error.response?.data?.detail ||
            error.response?.data?.message ||
            error.message ||
            t('admin.accounts.oauth.authFailed')
            openaiOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
        } finally {
          if (ownsFlow(owner)) openaiOAuth.setLoading(false)
        }
        return
      }

      if (!isAntigravity) return
      antigravityOAuth.setLoading(true)
      {
        const __oauthError = ''
        antigravityOAuth.setError(__oauthError)
      }
      try {
        const tokenInfo = await antigravityOAuth.validateRefreshToken(refreshToken, props.account.proxy_id)
        if (!tokenInfo) return

        const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(props.account.id, {
          expected_owner: owner.expectedOwner,
          type: 'oauth',
          credentials: antigravityOAuth.buildCredentials(tokenInfo, refreshToken)
        })
        useAppStore.getState().showSuccess(t('admin.accounts.reAuthorizedSuccess'))
        emit('reauthorized', updatedAccount)
        handleClose()
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail ||
          error.response?.data?.message ||
          error.message ||
          t('admin.accounts.oauth.authFailed')
          antigravityOAuth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        antigravityOAuth.setLoading(false)
      }
    }

    /** Re-auth with a single SSO cookie → Build OAuth (not batch create). */
    const handleGrokImportSSO = async (ssoInput: string) => {
      if (!props.account || !isGrok) return
      const owner = captureOwner()
      const ssoToken = ssoInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)[0]
      if (!ssoToken) return

      grokOAuth.setLoading(true)
      {
        const __oauthError = ''
        grokOAuth.setError(__oauthError)
      }
      try {
        const tokenInfo = await grokOAuth.validateSSOToken(ssoToken, props.account.proxy_id)
        if (!tokenInfo || !ownsFlow(owner)) return
        await applyGrokReauthTokenInfo(tokenInfo, owner)
      } catch (error: any) {
        if (!ownsFlow(owner)) return
        {
          const __oauthError = error.response?.data?.detail ||
          error.message ||
          t('admin.accounts.oauth.grok.failedToValidateSSO', 'Failed to validate Grok SSO')
          grokOAuth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        if (ownsFlow(owner)) grokOAuth.setLoading(false)
      }
    }

    /** Re-auth with a single refresh token. */
    const handleGrokValidateRefreshToken = async (refreshTokenInput: string) => {
      if (!props.account || !isGrok) return
      const owner = captureOwner()
      const refreshToken = refreshTokenInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)[0]
      if (!refreshToken) {
        {
          const __oauthError = t('admin.accounts.oauth.grok.pleaseEnterRefreshToken')
          grokOAuth.setError(__oauthError)
        }
        return
      }

      grokOAuth.setLoading(true)
      {
        const __oauthError = ''
        grokOAuth.setError(__oauthError)
      }
      try {
        const tokenInfo = await grokOAuth.validateRefreshToken(refreshToken, props.account.proxy_id)
        if (!tokenInfo || !ownsFlow(owner)) return
        await applyGrokReauthTokenInfo(tokenInfo, owner)
      } catch (error: any) {
        if (!ownsFlow(owner)) return
        {
          const __oauthError = error.response?.data?.detail ||
          error.message ||
          t('admin.accounts.oauth.grok.failedToValidateRT')
          grokOAuth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        if (ownsFlow(owner)) grokOAuth.setLoading(false)
      }
    }


  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.reAuthorizeAccount')}
              width="normal"
              onClose={handleClose}
              footer={<Fragment>{props.account && hasLegacyOAuthFlow ? <div className="flex justify-between gap-3">
                    <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.cancel')}</button>
                    {isManualInputMethod ? <button className="btn btn-primary" type="button" disabled={!canExchangeCode} onClick={handleExchangeCode}>
                        {currentLoading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75"
                              fill="currentColor"
                              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg> : null}
                        {currentLoading
                    ? t('admin.accounts.oauth.verifying')
                    : t('admin.accounts.oauth.completeAuth')}
                      </button> : null}
                  </div> : null}</Fragment>}>
              {props.account && isCNOAuthPlatform(props.account.platform) ? <div className="space-y-4">
                  <CNOAuthPanel platform={props.account.platform}
                    accountId={props.account.id}
                    initialRegion={String(props.account.credentials?.oauth_region || 'cn')}
                    onCompleted={handleNativeReauthorized}
                    key={reauthGeneration} />
                </div> : props.account && hasLegacyOAuthFlow ? <div className="space-y-4">
                  <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4">
                    <div className="flex items-center gap-3">
                      <div className={cls([
                    'flex h-10 w-10 items-center justify-center rounded-lg bg-linear-to-br',
                    isOpenAILike
                      ? 'from-green-500 to-green-600'
                      : isGemini
                        ? 'from-blue-500 to-blue-600'
                        : isAntigravity
                          ? 'from-purple-500 to-purple-600'
                          : isGrok
                            ? 'from-zinc-700 to-zinc-900'
                            : 'from-orange-500 to-orange-600'
                  ])}><Icon className="text-white" name="sparkles" size="md" /></div>
                      <div>
                        <span className="block font-semibold text-gray-900 dark:text-white">{props.account.name}</span>
                        <span className="text-sm surface-muted">
                          {isOpenAI
                        ? t('admin.accounts.openaiAccount')
                        : isGemini
                          ? t('admin.accounts.geminiAccount')
                          : isAntigravity
                            ? t('admin.accounts.antigravityAccount')
                            : isGrok
                              ? t('admin.accounts.grokAccount')
                              : t('admin.accounts.claudeCodeAccount')}
                        </span>
                      </div>
                    </div>
                  </div>
                  {isAnthropic ? <fieldset className="border-0 p-0">
                      <legend className="input-label">{t('admin.accounts.oauth.authMethod')}</legend>
                      <div className="mt-2 flex gap-4">
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="oauth"
                            checked={addMethod === "oauth"}
                            onChange={() => { update({ addMethod: "oauth" }) }} />
                          <span className="text-sm surface-muted">{t('admin.accounts.types.oauth')}</span>
                        </label>
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="setup-token"
                            checked={addMethod === "setup-token"}
                            onChange={() => { update({ addMethod: "setup-token" }) }} />
                          <span className="text-sm surface-muted">{t('admin.accounts.setupTokenLongLived')}</span>
                        </label>
                      </div>
                    </fieldset> : null}
                  {isGemini ? <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4">
                      <div className="mb-2 text-sm font-medium surface-muted">{t('admin.accounts.oauth.gemini.oauthTypeLabel')}</div>
                      <div className="flex items-center gap-3">
                        <div className={cls([
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    geminiOAuthType === 'google_one'
                      ? 'bg-purple-500 text-white'
                      : geminiOAuthType === 'code_assist'
                        ? 'bg-blue-500 text-white'
                        : 'bg-amber-500 text-white'
                  ])}>
                          {geminiOAuthType === 'google_one' ? <Icon name="user" size="sm" /> : geminiOAuthType === 'code_assist' ? <Icon name="cloud" size="sm" /> : <Icon name="sparkles" size="sm" />}
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">
                            {geminiOAuthType === 'google_one'
                        ? 'Google One'
                        : geminiOAuthType === 'code_assist'
                          ? t('admin.accounts.gemini.oauthType.builtInTitle')
                          : t('admin.accounts.gemini.oauthType.customTitle')}
                          </span>
                          <span className="text-xs surface-muted">
                            {geminiOAuthType === 'google_one'
                        ? t('admin.accounts.gemini.oauthType.googleOneDesc')
                        : geminiOAuthType === 'code_assist'
                          ? t('admin.accounts.gemini.oauthType.builtInDesc')
                          : t('admin.accounts.gemini.oauthType.customDesc')}
                          </span>
                        </div>
                      </div>
                    </div> : null}
                  <OAuthAuthorizationFlow addMethod={addMethod}
                    authUrl={currentAuthUrl}
                    sessionId={currentSessionId}
                    loading={currentLoading}
                    error={currentError}
                    showHelp={isAnthropic}
                    showProxyWarning={isAnthropic}
                    showCookieOption={isAnthropic}
                    showRefreshTokenOption={isOpenAI || isAntigravity || isGrok}
                    showDeviceCodeOption={isOpenAI}
                    deviceUserCode={openaiDeviceCode?.user_code || ''}
                    deviceVerificationUrl={openaiDeviceCode?.verification_url || ''}
                    deviceCodePolling={openaiDeviceCodePolling}
                    showSsoOption={isGrok}
                    showEmailPasswordOption={false}
                    allowMultiple={false}
                    methodLabel={t('admin.accounts.inputMethod')}
                    platform={isOpenAI ? 'openai' : isGemini ? 'gemini' : isAntigravity ? 'antigravity' : isGrok ? 'grok' : 'anthropic'}
                    showProjectId={isGemini && geminiOAuthType === 'code_assist'}
                    initialInputMethod={grokInitialInputMethod}
                    onGenerateUrl={handleGenerateUrl}
                    onStartDeviceCode={handleStartOpenAIDeviceCode}
                    onCookieAuth={handleCookieAuth}
                    onValidateRefreshToken={handleValidateRefreshToken}
                    onImportSso={handleGrokImportSSO}
                    onUpdateInputMethod={() => setOauthFlowRevision((revision) => revision + 1)}
                    onAuthCodeChange={() => setOauthFlowRevision((revision) => revision + 1)}
                    ref={oauthFlowRef} />
                </div> : null}
            </BaseDialog>
    </>
  )
}
