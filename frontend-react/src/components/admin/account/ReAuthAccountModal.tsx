/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/admin/account/ReAuthAccountModal.vue
import { useSetup, ref, computed, watch, useI18n, cls, looseEq, onScopeDispose } from '@/lib/vueCompat'
import { Fragment, useState } from 'react'
const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) } return fn }
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import {
  useAccountOAuth,
  type AddMethod,
  type AuthInputMethod
} from '@/lib/vueAccountOAuth'
import { useOpenAIOAuth, type OpenAITokenInfo } from '@/lib/vueAccountOAuth'
import { useGeminiOAuth } from '@/lib/vueAccountOAuth'
import { useAntigravityOAuth } from '@/lib/vueAccountOAuth'
import { useGrokOAuth } from '@/lib/vueAccountOAuth'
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

export default function ReAuthAccountModal(props: Props) {
  const [, setOauthFlowRevision] = useState(0)
  const $s = useSetup(function useSetupState(props: Props) {


    // Type for exposed OAuthAuthorizationFlow component
    // Note: defineExpose automatically unwraps refs, so we use the unwrapped types

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const appStore = useAppStore()
    const { t } = useI18n()

    // OAuth composables
    const claudeOAuth = useAccountOAuth()
    const openaiOAuth = useOpenAIOAuth()
    const geminiOAuth = useGeminiOAuth()
    const antigravityOAuth = useAntigravityOAuth()
    const grokOAuth = useGrokOAuth()

    // Refs
    const oauthFlowRef = ref<OAuthFlowExposed | null>(null)
    const openaiDeviceCode = ref<{
      session_id: string
      user_code: string
      verification_url: string
      interval_seconds: number
    } | null>(null)
    const openaiDeviceCodePolling = ref(false)
    let openaiDeviceCodeGeneration = 0
    const reauthGeneration = ref(0)
    const hasLegacyOAuthFlow = computed(() => ['openai', 'grok', 'anthropic', 'gemini', 'antigravity'].includes(props.account?.platform || ''))
    const captureOwner = () => ({ generation: reauthGeneration.value, account: props.account, expectedOwner: props.account?.oauth_credential_owner || '' })
    type ReauthOwner = ReturnType<typeof captureOwner>

    const ownsFlow = (owner: ReauthOwner) => props.show && owner.account !== null && owner.generation === reauthGeneration.value

    // State
    const addMethod = ref<AddMethod>('oauth')
    const geminiOAuthType = ref<'code_assist' | 'google_one' | 'ai_studio'>('code_assist')

    // Computed - check platform
    const isOpenAI = computed(() => props.account?.platform === 'openai')
    const isOpenAILike = computed(() => isOpenAI.value)
    const isGemini = computed(() => props.account?.platform === 'gemini')
    const isAnthropic = computed(() => props.account?.platform === 'anthropic')
    const isAntigravity = computed(() => props.account?.platform === 'antigravity')
    const isGrok = computed(() => props.account?.platform === 'grok')

    /**
     * Grok reauth default tab (password auth is hidden):
     * - refresh_token when RT may still work
     * - SSO cookie otherwise
     */
    const grokInitialInputMethod = computed<AuthInputMethod>(() => {
      if (!isGrok.value) return 'manual'
      const creds = (props.account?.credentials || {}) as Record<string, unknown>
      const hasRT =
        props.account?.credentials_status?.has_refresh_token === true ||
        (typeof creds.refresh_token === 'string' && creds.refresh_token.trim() !== '') ||
        (typeof creds.has_refresh_token === 'boolean' && creds.has_refresh_token)
      if (hasRT) return 'refresh_token'
      return 'sso_cookie'
    })

    // Computed - current OAuth state based on platform
    const currentAuthUrl = computed(() => {
      if (isOpenAILike.value) return openaiOAuth.authUrl.value
      if (isGemini.value) return geminiOAuth.authUrl.value
      if (isAntigravity.value) return antigravityOAuth.authUrl.value
      if (isGrok.value) return grokOAuth.authUrl.value
      return claudeOAuth.authUrl.value
    })
    const currentSessionId = computed(() => {
      if (isOpenAILike.value) return openaiOAuth.sessionId.value
      if (isGemini.value) return geminiOAuth.sessionId.value
      if (isAntigravity.value) return antigravityOAuth.sessionId.value
      if (isGrok.value) return grokOAuth.sessionId.value
      return claudeOAuth.sessionId.value
    })
    const currentLoading = computed(() => {
      if (isOpenAILike.value) return openaiOAuth.loading.value
      if (isGemini.value) return geminiOAuth.loading.value
      if (isAntigravity.value) return antigravityOAuth.loading.value
      if (isGrok.value) return grokOAuth.loading.value
      return claudeOAuth.loading.value
    })
    const currentError = computed(() => {
      if (isOpenAILike.value) return openaiOAuth.error.value
      if (isGemini.value) return geminiOAuth.error.value
      if (isAntigravity.value) return antigravityOAuth.error.value
      if (isGrok.value) return grokOAuth.error.value
      return claudeOAuth.error.value
    })

    // Computed — footer "complete auth" only for code-exchange flows, not SSO/password/RT.
    const isManualInputMethod = computed(() => {
      const method = oauthFlowRef.value?.inputMethod
      if (method === 'sso_cookie' || method === 'email_password' || method === 'refresh_token') {
        return false
      }
      // OpenAI/Gemini/Antigravity/Grok use manual code paste by default (no cookie auth)
      return (
        isOpenAILike.value ||
        isGemini.value ||
        isAntigravity.value ||
        isGrok.value ||
        method === 'manual'
      )
    })

    const canExchangeCode = computed(() => {
      const authCode = oauthFlowRef.value?.authCode || ''
      const sessionId = currentSessionId.value
      const loading = currentLoading.value
      return authCode.trim() && sessionId && !loading
    })

    // Watchers
    watch(
      () => props.show,
      (newVal) => {
        if (newVal && props.account) {
          // Initialize addMethod based on current account type (Claude only)
          if (
            isAnthropic.value &&
            (props.account.type === 'oauth' || props.account.type === 'setup-token')
          ) {
            addMethod.value = props.account.type as AddMethod
          }
          if (isGemini.value) {
            const creds = (props.account.credentials || {}) as Record<string, unknown>
            geminiOAuthType.value =
              creds.oauth_type === 'google_one'
                ? 'google_one'
                : creds.oauth_type === 'ai_studio'
                  ? 'ai_studio'
                  : 'code_assist'
          }
        } else {
          resetState()
        }
      }
    )

    // Methods
    const resetState = () => {
      reauthGeneration.value += 1
      addMethod.value = isAnthropic.value && props.account?.type === 'setup-token' ? 'setup-token' : 'oauth'
      const oauthType = props.account?.credentials?.oauth_type
      geminiOAuthType.value = isGemini.value && (oauthType === 'google_one' || oauthType === 'ai_studio') ? oauthType : 'code_assist'
      openaiDeviceCodeGeneration += 1
      openaiDeviceCode.value = null
      openaiDeviceCodePolling.value = false
      claudeOAuth.resetState()
      openaiOAuth.resetState()
      geminiOAuth.resetState()
      antigravityOAuth.resetState()
      grokOAuth.resetState()
      oauthFlowRef.value?.reset()
    }

    watch(
      [() => props.show, () => accountOAuthOwnerSnapshot(props.account)],
      resetState,
      { flush: 'sync' },
    )
    onScopeDispose(resetState)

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
        appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
        emit('reauthorized', updated)
        handleClose()
      } catch {
        if (!ownsFlow(owner)) return
        appStore.showError(t('admin.accounts.oauth.domestic.reload'))
      }
    }

    const handleStartOpenAIDeviceCode = async () => {
      if (!props.account) return
      const owner = captureOwner()
      const accountID = props.account.id
      const generation = ++openaiDeviceCodeGeneration
      openaiDeviceCodePolling.value = false
      const started = await openaiOAuth.startDeviceCode(props.account.proxy_id)
      if (!started || generation !== openaiDeviceCodeGeneration || !ownsFlow(owner)) return
      openaiDeviceCode.value = started
      openaiDeviceCodePolling.value = true
      const intervalMs = Math.max(1, started.interval_seconds || 5) * 1000
      const startedAt = Date.now()
      const timeoutMs = 15 * 60 * 1000
      while (generation === openaiDeviceCodeGeneration && ownsFlow(owner)) {
        const result = await openaiOAuth.pollDeviceCode(started.session_id)
        if (generation !== openaiDeviceCodeGeneration || !ownsFlow(owner)) return
        if (!result) {
          openaiDeviceCodePolling.value = false
          return
        }
        if ('pending' in result && result.pending) {
          if (Date.now() - startedAt >= timeoutMs) {
            openaiDeviceCodePolling.value = false
            appStore.showError(t('admin.accounts.oauth.openai.deviceCodeTimeout'))
            return
          }
          await new Promise((resolve) => setTimeout(resolve, intervalMs))
          continue
        }
        openaiDeviceCodePolling.value = false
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
          appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          openaiOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          appStore.showError(openaiOAuth.error.value)
        }
        return
      }
    }

    const handleGenerateUrl = async () => {
      if (!props.account) return

      if (isOpenAILike.value) {
        await openaiOAuth.generateAuthUrl(props.account.proxy_id, undefined, props.account.id)
      } else if (isGemini.value) {
        const creds = (props.account.credentials || {}) as Record<string, unknown>
        const tierId = typeof creds.tier_id === 'string' ? creds.tier_id : undefined
        const projectId = geminiOAuthType.value === 'code_assist' ? oauthFlowRef.value?.projectId : undefined
        await geminiOAuth.generateAuthUrl(props.account.proxy_id, projectId, geminiOAuthType.value, tierId)
      } else if (isAntigravity.value) {
        await antigravityOAuth.generateAuthUrl(props.account.proxy_id)
      } else if (isGrok.value) {
        await grokOAuth.generateAuthUrl(props.account.proxy_id)
      } else {
        await claudeOAuth.generateAuthUrl(addMethod.value, props.account.proxy_id)
      }
    }

    const handleExchangeCode = async () => {
      if (!props.account) return
      const owner = captureOwner()
      const accountID = props.account.id

      const authCode = oauthFlowRef.value?.authCode || ''
      if (!authCode.trim()) return

      if (isOpenAILike.value) {
        // OpenAI OAuth flow
        const oauthClient = openaiOAuth
        const sessionId = oauthClient.sessionId.value
        if (!sessionId) return
        const stateToUse = (oauthFlowRef.value?.oauthState || oauthClient.oauthState.value || '').trim()
        if (!stateToUse) {
          oauthClient.error.value = t('admin.accounts.oauth.authFailed')
          appStore.showError(oauthClient.error.value)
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

          appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          oauthClient.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          appStore.showError(oauthClient.error.value)
        }
      } else if (isGemini.value) {
        const sessionId = geminiOAuth.sessionId.value
        if (!sessionId) return

        const stateFromInput = oauthFlowRef.value?.oauthState || ''
        const stateToUse = stateFromInput || geminiOAuth.state.value
        if (!stateToUse) return

        const tokenInfo = await geminiOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId,
          state: stateToUse,
          proxyId: props.account.proxy_id,
          oauthType: geminiOAuthType.value,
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
          appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          geminiOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          appStore.showError(geminiOAuth.error.value)
        }
      } else if (isAntigravity.value) {
        // Antigravity OAuth flow
        const sessionId = antigravityOAuth.sessionId.value
        if (!sessionId) return

        const stateFromInput = oauthFlowRef.value?.oauthState || ''
        const stateToUse = stateFromInput || antigravityOAuth.state.value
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
          appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          antigravityOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          appStore.showError(antigravityOAuth.error.value)
        }
      } else if (isGrok.value) {
        const sessionId = grokOAuth.sessionId.value
        if (!sessionId) return

        const stateFromInput = oauthFlowRef.value?.oauthState || ''
        const stateToUse = stateFromInput || grokOAuth.state.value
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

          appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          grokOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          appStore.showError(grokOAuth.error.value)
        }
      } else {
        // Claude OAuth flow
        const sessionId = claudeOAuth.sessionId.value
        if (!sessionId) return

        claudeOAuth.loading.value = true
        claudeOAuth.error.value = ''

        try {
          const proxyConfig = props.account.proxy_id ? { proxy_id: props.account.proxy_id } : {}
          const endpoint =
            addMethod.value === 'oauth'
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
            type: addMethod.value as 'oauth' | 'setup-token',
            credentials: tokenInfo as unknown as Record<string, unknown>,
            extra
          })

          appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          claudeOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          appStore.showError(claudeOAuth.error.value)
        } finally {
          claudeOAuth.loading.value = false
        }
      }
    }

    const handleCookieAuth = async (sessionKey: string) => {
      const owner = captureOwner()
      if (!props.account || isOpenAILike.value) return

      claudeOAuth.loading.value = true
      claudeOAuth.error.value = ''

      try {
        const proxyConfig = props.account.proxy_id ? { proxy_id: props.account.proxy_id } : {}
        const endpoint =
          addMethod.value === 'oauth'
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
          type: addMethod.value as 'oauth' | 'setup-token',
          credentials: tokenInfo as unknown as Record<string, unknown>,
          extra
        })

        appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
        emit('reauthorized', updatedAccount)
        handleClose()
      } catch (error: any) {
        claudeOAuth.error.value =
          error.response?.data?.detail || t('admin.accounts.oauth.cookieAuthFailed')
      } finally {
        claudeOAuth.loading.value = false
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
      appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
      emit('reauthorized', updatedAccount)
      handleClose()
    }

    /** Re-auth the existing account with one refresh token. */
    const handleValidateRefreshToken = async (refreshTokenInput: string) => {
      if (!props.account) return
      const owner = captureOwner()
      const accountID = props.account.id
      if (isGrok.value) {
        await handleGrokValidateRefreshToken(refreshTokenInput)
        return
      }

      const refreshToken = refreshTokenInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)[0]
      if (!refreshToken) return

      if (isOpenAILike.value) {
        openaiOAuth.loading.value = true
        openaiOAuth.error.value = ''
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
          appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
          emit('reauthorized', updatedAccount)
          handleClose()
        } catch (error: any) {
          if (!ownsFlow(owner)) return
          openaiOAuth.error.value =
            error.response?.data?.detail ||
            error.response?.data?.message ||
            error.message ||
            t('admin.accounts.oauth.authFailed')
          appStore.showError(openaiOAuth.error.value)
        } finally {
          if (ownsFlow(owner)) openaiOAuth.loading.value = false
        }
        return
      }

      if (!isAntigravity.value) return
      antigravityOAuth.loading.value = true
      antigravityOAuth.error.value = ''
      try {
        const tokenInfo = await antigravityOAuth.validateRefreshToken(refreshToken, props.account.proxy_id)
        if (!tokenInfo) return

        const updatedAccount = await adminAPI.accounts.applyOAuthCredentials(props.account.id, {
          expected_owner: owner.expectedOwner,
          type: 'oauth',
          credentials: antigravityOAuth.buildCredentials(tokenInfo, refreshToken)
        })
        appStore.showSuccess(t('admin.accounts.reAuthorizedSuccess'))
        emit('reauthorized', updatedAccount)
        handleClose()
      } catch (error: any) {
        antigravityOAuth.error.value =
          error.response?.data?.detail ||
          error.response?.data?.message ||
          error.message ||
          t('admin.accounts.oauth.authFailed')
        appStore.showError(antigravityOAuth.error.value)
      } finally {
        antigravityOAuth.loading.value = false
      }
    }

    /** Re-auth with a single SSO cookie → Build OAuth (not batch create). */
    const handleGrokImportSSO = async (ssoInput: string) => {
      if (!props.account || !isGrok.value) return
      const owner = captureOwner()
      const ssoToken = ssoInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)[0]
      if (!ssoToken) return

      grokOAuth.loading.value = true
      grokOAuth.error.value = ''
      try {
        const tokenInfo = await grokOAuth.validateSSOToken(ssoToken, props.account.proxy_id)
        if (!tokenInfo || !ownsFlow(owner)) return
        await applyGrokReauthTokenInfo(tokenInfo, owner)
      } catch (error: any) {
        if (!ownsFlow(owner)) return
        grokOAuth.error.value =
          error.response?.data?.detail ||
          error.message ||
          t('admin.accounts.oauth.grok.failedToValidateSSO', 'Failed to validate Grok SSO')
        appStore.showError(grokOAuth.error.value)
      } finally {
        if (ownsFlow(owner)) grokOAuth.loading.value = false
      }
    }

    /** Re-auth with a single refresh token. */
    const handleGrokValidateRefreshToken = async (refreshTokenInput: string) => {
      if (!props.account || !isGrok.value) return
      const owner = captureOwner()
      const refreshToken = refreshTokenInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)[0]
      if (!refreshToken) {
        grokOAuth.error.value = t('admin.accounts.oauth.grok.pleaseEnterRefreshToken')
        return
      }

      grokOAuth.loading.value = true
      grokOAuth.error.value = ''
      try {
        const tokenInfo = await grokOAuth.validateRefreshToken(refreshToken, props.account.proxy_id)
        if (!tokenInfo || !ownsFlow(owner)) return
        await applyGrokReauthTokenInfo(tokenInfo, owner)
      } catch (error: any) {
        if (!ownsFlow(owner)) return
        grokOAuth.error.value =
          error.response?.data?.detail ||
          error.message ||
          t('admin.accounts.oauth.grok.failedToValidateRT')
        appStore.showError(grokOAuth.error.value)
      } finally {
        if (ownsFlow(owner)) grokOAuth.loading.value = false
      }
    }

    return { t, handleClose, handleExchangeCode, handleNativeReauthorized, handleGenerateUrl, handleStartOpenAIDeviceCode, handleCookieAuth, handleValidateRefreshToken, handleGrokImportSSO, canExchangeCode, currentLoading, isManualInputMethod, hasLegacyOAuthFlow, reauthGeneration, isOpenAILike, isGemini, isAntigravity, isGrok, isOpenAI, addMethod, isAnthropic, geminiOAuthType, oauthFlowRef, currentAuthUrl, currentSessionId, currentError, openaiDeviceCode, openaiDeviceCodePolling, grokInitialInputMethod }
  }, props)
  const { t, handleClose, handleExchangeCode, handleNativeReauthorized, handleGenerateUrl, handleStartOpenAIDeviceCode, handleCookieAuth, handleValidateRefreshToken, handleGrokImportSSO, canExchangeCode, currentLoading, isManualInputMethod, hasLegacyOAuthFlow, reauthGeneration, isOpenAILike, isGemini, isAntigravity, isGrok, isOpenAI, addMethod, isAnthropic, geminiOAuthType, oauthFlowRef, currentAuthUrl, currentSessionId, currentError, openaiDeviceCode, openaiDeviceCodePolling, grokInitialInputMethod } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.reAuthorizeAccount')}
              width="normal"
              onClose={handleClose}
              footer={<Fragment>{props.account && hasLegacyOAuthFlow.value ? <div className="flex justify-between gap-3">
                    <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.cancel')}</button>
                    {isManualInputMethod.value ? <button className="btn btn-primary" type="button" disabled={!canExchangeCode.value} onClick={handleExchangeCode}>
                        {currentLoading.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75"
                              fill="currentColor"
                              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg> : null}
                        {currentLoading.value
                    ? t('admin.accounts.oauth.verifying')
                    : t('admin.accounts.oauth.completeAuth')}
                      </button> : null}
                  </div> : null}</Fragment>}>
              {props.account && isCNOAuthPlatform(props.account.platform) ? <div className="space-y-4">
                  <CNOAuthPanel platform={props.account.platform}
                    accountId={props.account.id}
                    initialRegion={String(props.account.credentials?.oauth_region || 'cn')}
                    onCompleted={handleNativeReauthorized}
                    key={reauthGeneration.value} />
                </div> : props.account && hasLegacyOAuthFlow.value ? <div className="space-y-4">
                  <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4">
                    <div className="flex items-center gap-3">
                      <div className={cls([
                    'flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br',
                    isOpenAILike.value
                      ? 'from-green-500 to-green-600'
                      : isGemini.value
                        ? 'from-blue-500 to-blue-600'
                        : isAntigravity.value
                          ? 'from-purple-500 to-purple-600'
                          : isGrok.value
                            ? 'from-zinc-700 to-zinc-900'
                            : 'from-orange-500 to-orange-600'
                  ])}><Icon className="text-white" name="sparkles" size="md" /></div>
                      <div>
                        <span className="block font-semibold text-gray-900 dark:text-white">{props.account.name}</span>
                        <span className="text-sm surface-muted">
                          {isOpenAI.value
                        ? t('admin.accounts.openaiAccount')
                        : isGemini.value
                          ? t('admin.accounts.geminiAccount')
                          : isAntigravity.value
                            ? t('admin.accounts.antigravityAccount')
                            : isGrok.value
                              ? t('admin.accounts.grokAccount')
                              : t('admin.accounts.claudeCodeAccount')}
                        </span>
                      </div>
                    </div>
                  </div>
                  {isAnthropic.value ? <fieldset className="border-0 p-0">
                      <legend className="input-label">{t('admin.accounts.oauth.authMethod')}</legend>
                      <div className="mt-2 flex gap-4">
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="oauth"
                            checked={looseEq(addMethod.value, "oauth")}
                            onChange={() => { addMethod.value = "oauth" }} />
                          <span className="text-sm surface-muted">{t('admin.accounts.types.oauth')}</span>
                        </label>
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="setup-token"
                            checked={looseEq(addMethod.value, "setup-token")}
                            onChange={() => { addMethod.value = "setup-token" }} />
                          <span className="text-sm surface-muted">{t('admin.accounts.setupTokenLongLived')}</span>
                        </label>
                      </div>
                    </fieldset> : null}
                  {isGemini.value ? <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4">
                      <div className="mb-2 text-sm font-medium surface-muted">{t('admin.accounts.oauth.gemini.oauthTypeLabel')}</div>
                      <div className="flex items-center gap-3">
                        <div className={cls([
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    geminiOAuthType.value === 'google_one'
                      ? 'bg-purple-500 text-white'
                      : geminiOAuthType.value === 'code_assist'
                        ? 'bg-blue-500 text-white'
                        : 'bg-amber-500 text-white'
                  ])}>
                          {geminiOAuthType.value === 'google_one' ? <Icon name="user" size="sm" /> : geminiOAuthType.value === 'code_assist' ? <Icon name="cloud" size="sm" /> : <Icon name="sparkles" size="sm" />}
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">
                            {geminiOAuthType.value === 'google_one'
                        ? 'Google One'
                        : geminiOAuthType.value === 'code_assist'
                          ? t('admin.accounts.gemini.oauthType.builtInTitle')
                          : t('admin.accounts.gemini.oauthType.customTitle')}
                          </span>
                          <span className="text-xs surface-muted">
                            {geminiOAuthType.value === 'google_one'
                        ? t('admin.accounts.gemini.oauthType.googleOneDesc')
                        : geminiOAuthType.value === 'code_assist'
                          ? t('admin.accounts.gemini.oauthType.builtInDesc')
                          : t('admin.accounts.gemini.oauthType.customDesc')}
                          </span>
                        </div>
                      </div>
                    </div> : null}
                  <OAuthAuthorizationFlow addMethod={addMethod.value}
                    authUrl={currentAuthUrl.value}
                    sessionId={currentSessionId.value}
                    loading={currentLoading.value}
                    error={currentError.value}
                    showHelp={isAnthropic.value}
                    showProxyWarning={isAnthropic.value}
                    showCookieOption={isAnthropic.value}
                    showRefreshTokenOption={isOpenAI.value || isAntigravity.value || isGrok.value}
                    showDeviceCodeOption={isOpenAI.value}
                    deviceUserCode={openaiDeviceCode.value?.user_code || ''}
                    deviceVerificationUrl={openaiDeviceCode.value?.verification_url || ''}
                    deviceCodePolling={openaiDeviceCodePolling.value}
                    showSsoOption={isGrok.value}
                    showEmailPasswordOption={false}
                    allowMultiple={false}
                    methodLabel={t('admin.accounts.inputMethod')}
                    platform={isOpenAI.value ? 'openai' : isGemini.value ? 'gemini' : isAntigravity.value ? 'antigravity' : isGrok.value ? 'grok' : 'anthropic'}
                    showProjectId={isGemini.value && geminiOAuthType.value === 'code_assist'}
                    initialInputMethod={grokInitialInputMethod.value}
                    onGenerateUrl={handleGenerateUrl}
                    onStartDeviceCode={handleStartOpenAIDeviceCode}
                    onCookieAuth={handleCookieAuth}
                    onValidateRefreshToken={handleValidateRefreshToken}
                    onImportSso={handleGrokImportSSO}
                    onUpdateInputMethod={() => setOauthFlowRevision((revision) => revision + 1)}
                    onAuthCodeChange={() => setOauthFlowRevision((revision) => revision + 1)}
                    ref={__refSetter(oauthFlowRef)} />
                </div> : null}
            </BaseDialog>
    </>
  )
}
