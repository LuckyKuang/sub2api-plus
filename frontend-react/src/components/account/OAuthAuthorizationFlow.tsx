/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/OAuthAuthorizationFlow.vue
import { useSetup, ref, computed, watch, useI18n, cls, looseEq, withDefaults } from '@/lib/vueCompat'
import { Fragment, useImperativeHandle } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import type { AddMethod, AuthInputMethod } from '@/lib/vue_useAccountOAuth'
import type { AccountPlatform } from '@/types'
import { adminAPI } from '@/api/admin'
import { Icon } from '@/components/common/Icon'

interface Props {
  addMethod: AddMethod
  authUrl?: string
  sessionId?: string
  loading?: boolean
  error?: string
  showHelp?: boolean
  showProxyWarning?: boolean
  allowMultiple?: boolean
  methodLabel?: string
  showCookieOption?: boolean // Whether to show cookie auto-auth option
  showRefreshTokenOption?: boolean // Whether to show refresh token input option (OpenAI only)
  showMobileRefreshTokenOption?: boolean // Whether to show mobile refresh token option (OpenAI only)
  showSessionTokenOption?: boolean
  showAccessTokenOption?: boolean
  showCodexSessionImportOption?: boolean
  showAgentIdentityOption?: boolean
  showCodexPatOption?: boolean
  showSsoOption?: boolean
  /** Grok email----password login (admin; password never persisted). */
  showEmailPasswordOption?: boolean
  showManualOption?: boolean
  showDeviceCodeOption?: boolean
  deviceUserCode?: string
  deviceVerificationUrl?: string
  deviceCodePolling?: boolean
  initialInputMethod?: AuthInputMethod
  /**
   * Prefill for Grok email----password reauth. Password is never stored;
   * pass only the email (or "email----") so the operator types the password.
   */
  initialEmailPassword?: string
  platform?: AccountPlatform // Platform type for different UI/text
  /** Called whenever the selected authorization input method changes. */
  onInputMethodChange?: (method: AuthInputMethod) => void
  onAuthCodeChange?: (value: string) => void
  showProjectId?: boolean // New prop to control project ID visibility

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OAuthAuthorizationFlow(rawProps: Props) {
  const props = withDefaults(rawProps, {
  authUrl: '',
  sessionId: '',
  loading: false,
  error: '',
  showHelp: true,
  showProxyWarning: true,
  allowMultiple: false,
  methodLabel: 'Authorization Method',
  showCookieOption: true,
  showRefreshTokenOption: false,
  showMobileRefreshTokenOption: false,
  showSessionTokenOption: false,
  showAccessTokenOption: false,
  showCodexSessionImportOption: false,
  showAgentIdentityOption: false,
  showCodexPatOption: false,
  showSsoOption: false,
  showEmailPasswordOption: false,
  showManualOption: true,
  showDeviceCodeOption: false,
  deviceUserCode: '',
  deviceVerificationUrl: '',
  deviceCodePolling: false,
  initialInputMethod: 'manual',
  initialEmailPassword: '',
  platform: 'anthropic',
  showProjectId: true
})
  const $s = useSetup((props: Props) => {


    interface Props {
      addMethod: AddMethod
      authUrl?: string
      sessionId?: string
      loading?: boolean
      error?: string
      showHelp?: boolean
      showProxyWarning?: boolean
      allowMultiple?: boolean
      methodLabel?: string
      showCookieOption?: boolean // Whether to show cookie auto-auth option
      showRefreshTokenOption?: boolean // Whether to show refresh token input option (OpenAI only)
      showMobileRefreshTokenOption?: boolean // Whether to show mobile refresh token option (OpenAI only)
      showSessionTokenOption?: boolean
      showAccessTokenOption?: boolean
      showCodexSessionImportOption?: boolean
      showAgentIdentityOption?: boolean
      showCodexPatOption?: boolean
      showSsoOption?: boolean
      /** Grok email----password login (admin; password never persisted). */
      showEmailPasswordOption?: boolean
      showManualOption?: boolean
      showDeviceCodeOption?: boolean
      deviceUserCode?: string
      deviceVerificationUrl?: string
      deviceCodePolling?: boolean
      initialInputMethod?: AuthInputMethod
      /**
       * Prefill for Grok email----password reauth. Password is never stored;
       * pass only the email (or "email----") so the operator types the password.
       */
      initialEmailPassword?: string
      platform?: AccountPlatform // Platform type for different UI/text
      /** Called whenever the selected authorization input method changes. */
  onInputMethodChange?: (method: AuthInputMethod) => void
  onAuthCodeChange?: (value: string) => void
  showProjectId?: boolean // New prop to control project ID visibility
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const passwordAuthEnabled = ref(false)
    const emailPasswordOptionEnabled = computed(
      () => props.showEmailPasswordOption && props.platform === 'grok' && passwordAuthEnabled.value
    )

    const showLocalCallbackNotice = computed(() => props.platform === 'openai' || props.platform === 'grok')

    // Get translation key based on platform
    const getOAuthKey = (key: string) => {
      if (props.platform === 'openai') return `admin.accounts.oauth.openai.${key}`
      if (props.platform === 'gemini') return `admin.accounts.oauth.gemini.${key}`
      if (props.platform === 'antigravity') return `admin.accounts.oauth.antigravity.${key}`
      if (props.platform === 'grok') return `admin.accounts.oauth.grok.${key}`
      return `admin.accounts.oauth.${key}`
    }

    // Computed translations for current platform
    const oauthTitle = computed(() => t(getOAuthKey('title')))
    const oauthFollowSteps = computed(() => t(getOAuthKey('followSteps')))
    const oauthStep1GenerateUrl = computed(() => t(getOAuthKey('step1GenerateUrl')))
    const oauthGenerateAuthUrl = computed(() => t(getOAuthKey('generateAuthUrl')))
    const oauthStep2OpenUrl = computed(() => t(getOAuthKey('step2OpenUrl')))
    const oauthOpenUrlDesc = computed(() => t(getOAuthKey('openUrlDesc')))
    const oauthStep3EnterCode = computed(() => t(getOAuthKey('step3EnterCode')))
    const oauthAuthCodeDesc = computed(() => t(getOAuthKey('authCodeDesc')))
    const oauthAuthCode = computed(() => t(getOAuthKey('authCode')))
    const oauthAuthCodePlaceholder = computed(() => t(getOAuthKey('authCodePlaceholder')))
    const oauthAuthCodeHint = computed(() => t(getOAuthKey('authCodeHint')))
    const oauthImportantNotice = computed(() => {
      if (props.platform === 'openai') return t('admin.accounts.oauth.openai.importantNotice')
      if (props.platform === 'antigravity') return t('admin.accounts.oauth.antigravity.importantNotice')
      if (props.platform === 'grok') return t('admin.accounts.oauth.grok.importantNotice')
      return ''
    })

    // Local state
    const inputMethod = ref<AuthInputMethod>(props.initialInputMethod)
    watch(inputMethod, (method) => { props.onInputMethodChange?.(method) }, { immediate: true })
    const isAgentIdentityInput = computed(() => inputMethod.value === 'agent_identity')
    const authCodeInput = ref('')
    const sessionKeyInput = ref('')
    const refreshTokenInput = ref('')
    const sessionTokenInput = ref('')
    const codexSessionInput = ref('')
    const codexPATInput = ref('')
    const ssoCookieInput = ref('')
    const emailPasswordInput = ref(props.initialEmailPassword || '')
    const showHelpDialog = ref(false)
    const oauthState = ref('')
    const projectId = ref('')

    watch(
      () => [props.platform, props.showEmailPasswordOption] as const,
      async ([platform, requested]) => {
        passwordAuthEnabled.value = false
        if (platform !== 'grok' || !requested) return
        try {
          const capabilities = await adminAPI.grok.getCapabilities()
          passwordAuthEnabled.value = capabilities.password_auth_enabled
        } catch {
          // Fail closed; the backend enforces the same capability.
        }
      },
      { immediate: true }
    )

    watch(emailPasswordOptionEnabled, (enabled) => {
      if (!enabled && inputMethod.value === 'email_password') inputMethod.value = 'manual'
    })

    // Computed: show method selection only when there is something to choose.
    const methodOptionCount = computed(() => [
      props.showManualOption,
      props.showDeviceCodeOption,
      props.showCookieOption,
      props.showRefreshTokenOption,
      props.showMobileRefreshTokenOption,
      props.showSessionTokenOption,
      props.showAccessTokenOption,
      props.showCodexSessionImportOption,
      props.showAgentIdentityOption,
      props.showCodexPatOption,
      props.showSsoOption,
      emailPasswordOptionEnabled.value
    ].filter(Boolean).length)
    const showMethodSelection = computed(() => methodOptionCount.value > 1)

    // Clipboard
    const { copied, copyToClipboard } = useClipboard()

    // Computed
    const parsedKeyCount = computed(() => {
      return sessionKeyInput.value
        .split('\n')
        .map((k) => k.trim())
        .filter((k) => k).length
    })

    // Computed: count of refresh tokens entered
    const parsedRefreshTokenCount = computed(() => {
      return refreshTokenInput.value
        .split('\n')
        .map((rt) => rt.trim())
        .filter((rt) => rt).length
    })

    const parsedCodexSessionCount = computed(() => {
      const trimmed = codexSessionInput.value.trim()
      if (!trimmed) return 0
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 1
      return trimmed
        .split('\n')
        .map((item) => item.trim())
        .filter((item) => item).length
    })

    const parsedSSOCount = computed(() => {
      return ssoCookieInput.value
        .split('\n')
        .map((item) => item.trim())
        .filter((item) => item).length
    })

    const parsedEmailPasswordCount = computed(() => {
      return emailPasswordInput.value
        .split('\n')
        .map((item) => item.trim())
        .filter((item) => item && item.includes('----')).length
    })

    const handleAuthorizePassword = () => {
      if (emailPasswordInput.value.trim()) {
        emit('authorize-password', emailPasswordInput.value)
      }
    }

    // Watchers
    watch(() => props.initialInputMethod, (newVal) => {
      inputMethod.value = newVal
    })

    watch(
      () => props.initialEmailPassword,
      (newVal) => {
        // Only prefill when the field is empty so we never overwrite operator input.
        if (newVal && !emailPasswordInput.value.trim()) {
          emailPasswordInput.value = newVal
        }
      }
    )

    watch(inputMethod, (newVal) => {
      emit('update:inputMethod', newVal)
    })

    // Auto-extract code from callback URL (OpenAI/Gemini/Antigravity/Grok)
    // e.g., http://localhost:8085/callback?code=xxx...&state=...
    watch(authCodeInput, (newVal) => {
      props.onAuthCodeChange?.(newVal)
      if (props.platform !== 'openai' && props.platform !== 'gemini' && props.platform !== 'antigravity' && props.platform !== 'grok') return

      const trimmed = newVal.trim()
      // Check if it looks like a URL with code parameter
      if (trimmed.includes('code=')) {
        try {
          // Try to parse as URL
          const url = trimmed.includes('?') ? new URL(trimmed) : new URL(`http://localhost/callback?${trimmed.replace(/^\?/, '')}`)
          const code = url.searchParams.get('code')
          const stateParam = url.searchParams.get('state')
          if ((props.platform === 'openai' || props.platform === 'gemini' || props.platform === 'antigravity' || props.platform === 'grok') && stateParam) {
            oauthState.value = stateParam
          }
          if (code && code !== trimmed) {
            // Replace the input with just the code
            authCodeInput.value = code
          }
        } catch {
          // If URL parsing fails, try regex extraction
          const match = trimmed.match(/[?&]code=([^&]+)/)
          const stateMatch = trimmed.match(/[?&]state=([^&]+)/)
          if ((props.platform === 'openai' || props.platform === 'gemini' || props.platform === 'antigravity' || props.platform === 'grok') && stateMatch && stateMatch[1]) {
            oauthState.value = stateMatch[1]
          }
          if (match && match[1] && match[1] !== trimmed) {
            authCodeInput.value = match[1]
          }
        }
      }
    })

    // Methods
    const handleGenerateUrl = () => {
      emit('generate-url')
    }

    const handleStartDeviceCode = () => {
      emit('start-device-code')
    }

    const handleCopyUrl = () => {
      if (props.authUrl) {
        copyToClipboard(props.authUrl, 'URL copied to clipboard')
      }
    }

    const handleRegenerate = () => {
      authCodeInput.value = ''
      emit('generate-url')
    }

    const handleCookieAuth = () => {
      if (sessionKeyInput.value.trim()) {
        emit('cookie-auth', sessionKeyInput.value)
      }
    }

    const handleValidateRefreshToken = () => {
      if (refreshTokenInput.value.trim()) {
        if (inputMethod.value === 'mobile_refresh_token') {
          emit('validate-mobile-refresh-token', refreshTokenInput.value.trim())
        } else {
          emit('validate-refresh-token', refreshTokenInput.value.trim())
        }
      }
    }

    const handleImportCodexSession = () => {
      if (codexSessionInput.value.trim()) {
        emit('import-codex-session', codexSessionInput.value.trim())
      }
    }

    const handleImportCodexPAT = () => {
      if (codexPATInput.value.trim()) {
        emit('import-codex-pat', codexPATInput.value.trim())
      }
    }

    const handleImportSSO = () => {
      if (ssoCookieInput.value.trim()) {
        emit('import-sso', ssoCookieInput.value.trim())
      }
    }

    // Expose methods and state


    const $expose = { get authCode() { return authCodeInput.value }, get oauthState() { return oauthState.value }, get projectId() { return projectId.value }, get sessionKey() { return sessionKeyInput.value }, get refreshToken() { return refreshTokenInput.value }, get sessionToken() { return sessionTokenInput.value }, get codexSession() { return codexSessionInput.value }, get codexPAT() { return codexPATInput.value }, get ssoCookie() { return ssoCookieInput.value }, get emailPassword() { return emailPasswordInput.value }, get inputMethod() { return inputMethod.value }, reset: () => {
    authCodeInput.value = ''
    oauthState.value = ''
    projectId.value = ''
    sessionKeyInput.value = ''
    refreshTokenInput.value = ''
    sessionTokenInput.value = ''
    codexSessionInput.value = ''
    codexPATInput.value = ''
    ssoCookieInput.value = ''
    emailPasswordInput.value = ''
    inputMethod.value = props.initialInputMethod
    showHelpDialog.value = false
  } }
    return { t, getOAuthKey, handleValidateRefreshToken, handleImportSSO, handleAuthorizePassword, handleImportCodexSession, handleImportCodexPAT, handleCookieAuth, handleStartDeviceCode, copyToClipboard, copied, handleGenerateUrl, handleCopyUrl, handleRegenerate, oauthTitle, inputMethod, emailPasswordOptionEnabled, showMethodSelection, parsedRefreshTokenCount, refreshTokenInput, parsedSSOCount, ssoCookieInput, parsedEmailPasswordCount, emailPasswordInput, isAgentIdentityInput, parsedCodexSessionCount, codexSessionInput, codexPATInput, parsedKeyCount, showHelpDialog, sessionKeyInput, oauthFollowSteps, oauthStep1GenerateUrl, projectId, oauthGenerateAuthUrl, oauthStep2OpenUrl, oauthOpenUrlDesc, oauthImportantNotice, showLocalCallbackNotice, oauthStep3EnterCode, oauthAuthCodeDesc, oauthAuthCode, oauthAuthCodePlaceholder, authCodeInput, oauthAuthCodeHint, $expose }
  }, props)
  const { t, getOAuthKey, handleValidateRefreshToken, handleImportSSO, handleAuthorizePassword, handleImportCodexSession, handleImportCodexPAT, handleCookieAuth, handleStartDeviceCode, copyToClipboard, copied, handleGenerateUrl, handleCopyUrl, handleRegenerate, oauthTitle, inputMethod, emailPasswordOptionEnabled, showMethodSelection, parsedRefreshTokenCount, refreshTokenInput, parsedSSOCount, ssoCookieInput, parsedEmailPasswordCount, emailPasswordInput, isAgentIdentityInput, parsedCodexSessionCount, codexSessionInput, codexPATInput, parsedKeyCount, showHelpDialog, sessionKeyInput, oauthFollowSteps, oauthStep1GenerateUrl, projectId, oauthGenerateAuthUrl, oauthStep2OpenUrl, oauthOpenUrlDesc, oauthImportantNotice, showLocalCallbackNotice, oauthStep3EnterCode, oauthAuthCodeDesc, oauthAuthCode, oauthAuthCodePlaceholder, authCodeInput, oauthAuthCodeHint } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [])
  return (
    <>
      <div className={cls("rounded-lg border border-blue-200 bg-blue-50/[0.15] p-4 dark:border-blue-700 dark:bg-blue-900/30", props.className)}>
              <div className="flex items-start gap-4">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-blue-500"><Icon className="text-white" name="link" size="md" /></div>
                <div className="flex-1">
                  <h4 className="mb-3 font-semibold text-blue-900 dark:text-blue-200">{oauthTitle.value}</h4>
                  {showMethodSelection.value ? <div className="mb-4">
                      <label className="mb-2 block text-sm font-medium text-blue-800 dark:text-blue-300">{props.methodLabel}</label>
                      <div className="flex flex-wrap gap-4">
                        {props.showManualOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="manual"
                              checked={looseEq(inputMethod.value, "manual")}
                              onChange={() => { inputMethod.value = "manual" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.manualAuth')}</span>
                          </label> : null}
                        {props.showDeviceCodeOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="device_code"
                              checked={looseEq(inputMethod.value, "device_code")}
                              onChange={() => { inputMethod.value = "device_code" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.deviceCodeAuth')}</span>
                          </label> : null}
                        {props.showCookieOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="cookie"
                              checked={looseEq(inputMethod.value, "cookie")}
                              onChange={() => { inputMethod.value = "cookie" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.cookieAutoAuth')}</span>
                          </label> : null}
                        {props.showRefreshTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="refresh_token"
                              checked={looseEq(inputMethod.value, "refresh_token")}
                              onChange={() => { inputMethod.value = "refresh_token" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('refreshTokenAuth'))}</span>
                          </label> : null}
                        {props.showSsoOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="sso_cookie"
                              checked={looseEq(inputMethod.value, "sso_cookie")}
                              onChange={() => { inputMethod.value = "sso_cookie" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('ssoCookieAuth'))}</span>
                          </label> : null}
                        {emailPasswordOptionEnabled.value ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="email_password"
                              checked={looseEq(inputMethod.value, "email_password")}
                              onChange={() => { inputMethod.value = "email_password" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('emailPasswordAuth'))}</span>
                          </label> : null}
                        {props.showMobileRefreshTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="mobile_refresh_token"
                              checked={looseEq(inputMethod.value, "mobile_refresh_token")}
                              onChange={() => { inputMethod.value = "mobile_refresh_token" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.mobileRefreshTokenAuth')}</span>
                          </label> : null}
                        {props.showSessionTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="session_token"
                              checked={looseEq(inputMethod.value, "session_token")}
                              onChange={() => { inputMethod.value = "session_token" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('sessionTokenAuth'))}</span>
                          </label> : null}
                        {props.showAccessTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="access_token"
                              checked={looseEq(inputMethod.value, "access_token")}
                              onChange={() => { inputMethod.value = "access_token" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.accessTokenAuth')}</span>
                          </label> : null}
                        {props.showCodexSessionImportOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="codex_session"
                              checked={looseEq(inputMethod.value, "codex_session")}
                              onChange={() => { inputMethod.value = "codex_session" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.codexSessionAuth')}</span>
                          </label> : null}
                        {props.showAgentIdentityOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="agent_identity"
                              checked={looseEq(inputMethod.value, "agent_identity")}
                              onChange={() => { inputMethod.value = "agent_identity" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.agentIdentityAuth')}</span>
                          </label> : null}
                        {props.showCodexPatOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="codex_pat"
                              checked={looseEq(inputMethod.value, "codex_pat")}
                              onChange={() => { inputMethod.value = "codex_pat" }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.codexPatAuth')}</span>
                          </label> : null}
                      </div>
                    </div> : null}
                  {inputMethod.value === 'refresh_token' || inputMethod.value === 'mobile_refresh_token' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t(getOAuthKey('refreshTokenDesc'))}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" Refresh Token "}
                            {parsedRefreshTokenCount.value > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedRefreshTokenCount.value })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows="3"
                            placeholder={t(getOAuthKey('refreshTokenPlaceholder'))}
                            value={refreshTokenInput.value ?? ''}
                            onInput={($event: any) => { refreshTokenInput.value = $event.target.value }}></textarea>
                          {parsedRefreshTokenCount.value > 1 ? <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t('admin.accounts.oauth.batchCreateAccounts', { count: parsedRefreshTokenCount.value })}</p> : null}
                        </div>
                        {props.error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{props.error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={props.loading || !refreshTokenInput.value.trim()}
                          onClick={handleValidateRefreshToken}>
                          {props.loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {props.loading
                        ? t(getOAuthKey('validating'))
                        : t(getOAuthKey('validateAndCreate'))}
                        </button>
                      </div>
                    </div> : null}
                  {inputMethod.value === 'sso_cookie' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t(getOAuthKey('ssoCookieDesc'))}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t(getOAuthKey('ssoCookieLabel'))}
                            {" "}
                            {parsedSSOCount.value > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedSSOCount.value })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows="5"
                            placeholder={t(getOAuthKey('ssoCookiePlaceholder'))}
                            spellCheck="false"
                            value={ssoCookieInput.value ?? ''}
                            onInput={($event: any) => { ssoCookieInput.value = $event.target.value }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t(getOAuthKey('ssoCookieHint'))}</p>
                        </div>
                        {props.error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{props.error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={props.loading || !ssoCookieInput.value.trim()}
                          onClick={handleImportSSO}>
                          {props.loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {props.loading ? t(getOAuthKey('convertingSSO')) : t(getOAuthKey('convertSSOAndCreate'))}
                        </button>
                      </div>
                    </div> : null}
                  {inputMethod.value === 'email_password' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t(getOAuthKey('emailPasswordDesc'))}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="user" size="sm" />
                            {" "}
                            {t(getOAuthKey('emailPasswordInputLabel'))}
                            {" "}
                            {parsedEmailPasswordCount.value > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedEmailPasswordCount.value })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows="4"
                            placeholder={t(getOAuthKey('emailPasswordPlaceholder'))}
                            spellCheck="false"
                            autoComplete="off"
                            value={emailPasswordInput.value ?? ''}
                            onChange={($event: any) => { emailPasswordInput.value = $event.target.value }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t(getOAuthKey('emailPasswordHint'))}</p>
                        </div>
                        {props.error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{props.error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={props.loading || !emailPasswordInput.value.trim()}
                          onClick={handleAuthorizePassword}>
                          {props.loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {props.loading ? t(getOAuthKey('validating')) : t(getOAuthKey('validateAndCreate'))}
                        </button>
                      </div>
                    </div> : null}
                  {inputMethod.value === 'codex_session' || inputMethod.value === 'agent_identity' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">
                          {t(isAgentIdentityInput.value ? 'admin.accounts.oauth.openai.agentIdentityDesc' : 'admin.accounts.oauth.openai.codexSessionDesc')}
                        </p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t(isAgentIdentityInput.value ? 'admin.accounts.oauth.openai.agentIdentityInputLabel' : 'admin.accounts.oauth.openai.codexSessionInputLabel')}
                            {" "}
                            {parsedCodexSessionCount.value > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedCodexSessionCount.value })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows="8"
                            placeholder={t(isAgentIdentityInput.value ? 'admin.accounts.oauth.openai.agentIdentityPlaceholder' : 'admin.accounts.oauth.openai.codexSessionPlaceholder')}
                            spellCheck="false"
                            value={codexSessionInput.value ?? ''}
                            onChange={($event: any) => { codexSessionInput.value = $event.target.value }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">
                            {t(isAgentIdentityInput.value ? 'admin.accounts.oauth.openai.agentIdentityHint' : 'admin.accounts.oauth.openai.codexSessionHint')}
                          </p>
                        </div>
                        {props.error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{props.error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={props.loading || !codexSessionInput.value.trim()}
                          onClick={handleImportCodexSession}>
                          {props.loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {props.loading
                        ? t('admin.accounts.oauth.openai.validating')
                        : t('admin.accounts.oauth.openai.codexSessionImportAndCreate')}
                        </button>
                      </div>
                    </div> : null}
                  {inputMethod.value === 'codex_pat' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t('admin.accounts.oauth.openai.codexPatDesc')}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t('admin.accounts.oauth.openai.codexPatInputLabel')}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows="3"
                            placeholder={t('admin.accounts.oauth.openai.codexPatPlaceholder')}
                            spellCheck="false"
                            value={codexPATInput.value ?? ''}
                            onChange={($event: any) => { codexPATInput.value = $event.target.value }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t('admin.accounts.oauth.openai.codexPatHint')}</p>
                        </div>
                        {props.error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{props.error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={props.loading || !codexPATInput.value.trim()}
                          onClick={handleImportCodexPAT}>
                          {props.loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {props.loading
                        ? t('admin.accounts.oauth.openai.validating')
                        : t('admin.accounts.oauth.openai.codexPatImportAndCreate')}
                        </button>
                      </div>
                    </div> : null}
                  {inputMethod.value === 'cookie' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t('admin.accounts.oauth.cookieAutoAuthDesc')}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t('admin.accounts.oauth.sessionKey')}
                            {" "}
                            {parsedKeyCount.value > 1 && props.allowMultiple ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedKeyCount.value })}</span> : null}
                            {props.showHelp ? <button className="text-blue-500 hover:text-blue-600 surface-control"
                                type="button"
                                onClick={($event: any) => showHelpDialog.value = !showHelpDialog.value}>
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z"></path>
                                </svg>
                              </button> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows="3"
                            placeholder={props.allowMultiple
                          ? t('admin.accounts.oauth.sessionKeyPlaceholder')
                          : t('admin.accounts.oauth.sessionKeyPlaceholderSingle')}
                            value={sessionKeyInput.value ?? ''}
                            onChange={($event: any) => { sessionKeyInput.value = $event.target.value }}></textarea>
                          {parsedKeyCount.value > 1 && props.allowMultiple ? <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t('admin.accounts.oauth.batchCreateAccounts', { count: parsedKeyCount.value })}</p> : null}
                        </div>
                        {showHelpDialog.value && props.showHelp ? <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 dark:border-amber-700 dark:bg-amber-900/30">
                            <h5 className="mb-2 font-semibold text-amber-800 dark:text-amber-200">{t('admin.accounts.oauth.howToGetSessionKey')}</h5>
                            <ol className="list-inside list-decimal space-y-1 text-xs text-amber-700 dark:text-amber-300">
                              <li>{t('admin.accounts.oauth.step1')}</li>
                              <li>{t('admin.accounts.oauth.step2')}</li>
                              <li>{t('admin.accounts.oauth.step3')}</li>
                              <li>{t('admin.accounts.oauth.step4')}</li>
                              <li>{t('admin.accounts.oauth.step5')}</li>
                              <li>{t('admin.accounts.oauth.step6')}</li>
                            </ol>
                            <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.oauth.sessionKeyFormat')}</p>
                          </div> : null}
                        {props.error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{props.error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={props.loading || !sessionKeyInput.value.trim()}
                          onClick={handleCookieAuth}>
                          {props.loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {props.loading
                        ? t('admin.accounts.oauth.authorizing')
                        : t('admin.accounts.oauth.startAutoAuth')}
                        </button>
                      </div>
                    </div> : null}
                  {inputMethod.value === 'device_code' ? <div className="space-y-4">
                      <p className="mb-4 text-sm text-blue-800 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodeHint')}</p>
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        {!props.deviceUserCode ? <button className="btn btn-primary text-sm" type="button" disabled={props.loading} onClick={handleStartDeviceCode}>
                            {props.loading ? t('admin.accounts.oauth.generating') : t('admin.accounts.oauth.openai.startDeviceCode')}
                          </button> : <div className="space-y-3">
                            <div>
                              <p className="mb-1 text-xs font-medium text-blue-800 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodeVerificationUrl')}</p>
                              <a className="break-all text-sm text-blue-600 hover:text-blue-700 dark:text-blue-400"
                                href={props.deviceVerificationUrl}
                                target="_blank"
                                rel="noopener noreferrer">{props.deviceVerificationUrl}</a>
                            </div>
                            <div>
                              <p className="mb-1 text-xs font-medium text-blue-800 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodeUserCode')}</p>
                              <div className="flex items-center gap-2">
                                <input className="input flex-1 surface-inset font-mono text-lg tracking-widest"
                                  value={props.deviceUserCode}
                                  readOnly
                                  type="text" />
                                <button className="btn btn-secondary p-2"
                                  type="button"
                                  onClick={($event: any) => copyToClipboard(props.deviceUserCode, t('admin.accounts.oauth.openai.deviceCodeUserCode'))}>
                                  {copied ? <Icon className="text-green-500" name="check" size="sm" strokeWidth={2} /> : <Icon name="link" size="sm" />}
                                </button>
                              </div>
                            </div>
                            {props.deviceCodePolling ? <p className="text-sm text-blue-700 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodePolling')}</p> : null}
                            <button className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 surface-control"
                              type="button"
                              onClick={handleStartDeviceCode}>{t('admin.accounts.oauth.openai.deviceCodeRestart')}</button>
                          </div>}
                      </div>
                    </div> : null}
                  {inputMethod.value === 'manual' ? <div className="space-y-4">
                      <p className="mb-4 text-sm text-blue-800 dark:text-blue-300">{oauthFollowSteps.value}</p>
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <div className="flex items-start gap-3">
                          <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{" 1 "}</div>
                          <div className="flex-1">
                            <p className="mb-2 font-medium text-blue-900 dark:text-blue-200">{oauthStep1GenerateUrl.value}</p>
                            {props.showProjectId && props.platform === 'gemini' ? <div className="mb-3">
                                <label className="input-label flex items-center gap-2">
                                  {t('admin.accounts.oauth.gemini.projectIdLabel')}
                                  {" "}
                                  <a className="inline-flex items-center gap-1 text-xs font-normal text-blue-500 hover:text-blue-600 dark:text-blue-400"
                                    href="https://console.cloud.google.com/"
                                    target="_blank"
                                    rel="noopener noreferrer">
                                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                                      <path strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z"></path>
                                    </svg>
                                    {" "}
                                    {t('admin.accounts.oauth.gemini.howToGetProjectId')}
                                  </a>
                                </label>
                                <input className="input w-full font-mono text-sm"
                                  type="text"
                                  placeholder={t('admin.accounts.oauth.gemini.projectIdPlaceholder')}
                                  value={projectId.value ?? ''}
                                  onChange={($event: any) => { projectId.value = $event.target.value }} />
                                <p className="mt-1 text-xs surface-muted">{t('admin.accounts.oauth.gemini.projectIdHint')}</p>
                              </div> : null}
                            {!props.authUrl ? <button className="btn btn-primary text-sm" type="button" disabled={props.loading} onClick={handleGenerateUrl}>
                                {props.loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                    <path className="opacity-75"
                                      fill="currentColor"
                                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                  </svg> : <Icon className="mr-2" name="link" size="sm" />}
                                {props.loading ? t('admin.accounts.oauth.generating') : oauthGenerateAuthUrl.value}
                              </button> : <div className="space-y-3">
                                <div className="flex items-center gap-2">
                                  <input className="input flex-1 surface-inset font-mono text-xs" value={props.authUrl} readOnly type="text" />
                                  <button className="btn btn-secondary p-2" type="button" title="Copy URL" onClick={handleCopyUrl}>
                                    {!copied ? <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                                        <path strokeLinecap="round"
                                          strokeLinejoin="round"
                                          d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184"></path>
                                      </svg> : <Icon className="text-green-500" name="check" size="sm" strokeWidth={2} />}
                                  </button>
                                </div>
                                <button className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 surface-control"
                                  type="button"
                                  onClick={handleRegenerate}>
                                  <Icon className="mr-1 inline" name="refresh" size="xs" />
                                  {" "}
                                  {t('admin.accounts.oauth.regenerate')}
                                </button>
                              </div>}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <div className="flex items-start gap-3">
                          <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{" 2 "}</div>
                          <div className="flex-1">
                            <p className="mb-2 font-medium text-blue-900 dark:text-blue-200">{oauthStep2OpenUrl.value}</p>
                            <p className="text-sm text-blue-700 dark:text-blue-300">{oauthOpenUrlDesc.value}</p>
                            {showLocalCallbackNotice.value ? <div className="mt-2 rounded border border-amber-300 bg-amber-50/[0.15] p-3 dark:border-amber-700 dark:bg-amber-900/30"><p className="text-xs text-amber-800 dark:text-amber-300">{oauthImportantNotice.value}</p></div> : props.showProxyWarning ? <div className="mt-2 rounded border border-yellow-300 bg-yellow-50/[0.15] p-3 dark:border-yellow-700 dark:bg-yellow-900/30">
                                <p className="text-xs text-yellow-800 dark:text-yellow-300">{t('admin.accounts.oauth.proxyWarning')}</p>
                              </div> : null}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <div className="flex items-start gap-3">
                          <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{" 3 "}</div>
                          <div className="flex-1">
                            <p className="mb-2 font-medium text-blue-900 dark:text-blue-200">{oauthStep3EnterCode.value}</p>
                            <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{oauthAuthCodeDesc.value}</p>
                            <div>
                              <label className="input-label">
                                <Icon className="mr-1 inline text-blue-500" name="key" size="sm" />
                                {" "}
                                {oauthAuthCode.value}
                              </label>
                              <textarea className="input w-full resize-none font-mono text-sm"
                                rows="3"
                                placeholder={oauthAuthCodePlaceholder.value}
                                value={authCodeInput.value ?? ''}
                                onChange={($event: any) => { authCodeInput.value = $event.target.value }}></textarea>
                              <p className="mt-2 text-xs surface-muted"><Icon className="mr-1 inline" name="infoCircle" size="xs" />{" "}{oauthAuthCodeHint.value}</p>
                              {props.platform === 'gemini' ? <div className="mt-3 rounded-lg border-2 border-amber-400 bg-amber-50/[0.15] p-3 dark:border-amber-600 dark:bg-amber-900/30">
                                  <div className="flex items-start gap-2">
                                    <Icon className="flex-shrink-0 text-amber-600 dark:text-amber-400" name="exclamationTriangle" size="md" strokeWidth={2} />
                                    <div className="text-sm text-amber-800 dark:text-amber-300">
                                      <p className="font-semibold">{$t('admin.accounts.oauth.gemini.stateWarningTitle')}</p>
                                      <p className="mt-1">{$t('admin.accounts.oauth.gemini.stateWarningDesc')}</p>
                                    </div>
                                  </div>
                                </div> : null}
                            </div>
                            {props.error ? <div className="mt-3 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                                <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{props.error}</p>
                              </div> : null}
                          </div>
                        </div>
                      </div>
                    </div> : null}
                </div>
              </div>
            </div>
    </>
  )
}
