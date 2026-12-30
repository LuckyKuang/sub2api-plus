/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useClipboard } from '@/hooks/useClipboard'
import type { AddMethod, AuthInputMethod } from '@/lib/useAccountOAuth'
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

interface FlowState {
  inputMethod: AuthInputMethod
  authCodeInput: string
  sessionKeyInput: string
  refreshTokenInput: string
  sessionTokenInput: string
  codexSessionInput: string
  codexPATInput: string
  ssoCookieInput: string
  emailPasswordInput: string
  showHelpDialog: boolean
  oauthState: string
  projectId: string
  passwordAuthEnabled: boolean
}

function createInitialState(initialInputMethod: AuthInputMethod, initialEmailPassword: string): FlowState {
  return {
    inputMethod: initialInputMethod ?? 'manual',
    authCodeInput: '',
    sessionKeyInput: '',
    refreshTokenInput: '',
    sessionTokenInput: '',
    codexSessionInput: '',
    codexPATInput: '',
    ssoCookieInput: '',
    emailPasswordInput: initialEmailPassword || '',
    showHelpDialog: false,
    oauthState: '',
    projectId: '',
    passwordAuthEnabled: false
  }
}

export default function OAuthAuthorizationFlow(rawProps: Props) {
  const {
    authUrl = '',
    loading = false,
    error = '',
    showHelp = true,
    showProxyWarning = true,
    allowMultiple = false,
    methodLabel = 'Authorization Method',
    showCookieOption = true,
    showRefreshTokenOption = false,
    showMobileRefreshTokenOption = false,
    showSessionTokenOption = false,
    showAccessTokenOption = false,
    showCodexSessionImportOption = false,
    showAgentIdentityOption = false,
    showCodexPatOption = false,
    showSsoOption = false,
    showEmailPasswordOption = false,
    showManualOption = true,
    showDeviceCodeOption = false,
    deviceUserCode = '',
    deviceVerificationUrl = '',
    deviceCodePolling = false,
    initialInputMethod = 'manual',
    initialEmailPassword = '',
    platform = 'anthropic',
    showProjectId = true
  } = rawProps

  const { t } = useTranslation()
  const [state, setState] = useState<FlowState>(() => createInitialState(initialInputMethod, initialEmailPassword))
  const valuesRef = useRef(state)
  valuesRef.current = state
  const propsRef = useRef(rawProps)
  propsRef.current = rawProps
  const update = (patch: Partial<FlowState>) => {
    const next = { ...valuesRef.current, ...patch }
    valuesRef.current = next
    setState(next)
  }
  const emit = (event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }

  const emailPasswordOptionEnabled =
    showEmailPasswordOption && platform === 'grok' && state.passwordAuthEnabled

  const showLocalCallbackNotice = platform === 'openai' || platform === 'grok'

  // Get translation key based on platform
  const getOAuthKey = (key: string) => {
    if (platform === 'openai') return `admin.accounts.oauth.openai.${key}`
    if (platform === 'gemini') return `admin.accounts.oauth.gemini.${key}`
    if (platform === 'antigravity') return `admin.accounts.oauth.antigravity.${key}`
    if (platform === 'grok') return `admin.accounts.oauth.grok.${key}`
    return `admin.accounts.oauth.${key}`
  }

  // Computed translations for current platform
  const oauthTitle = t(getOAuthKey('title'))
  const oauthFollowSteps = t(getOAuthKey('followSteps'))
  const oauthStep1GenerateUrl = t(getOAuthKey('step1GenerateUrl'))
  const oauthGenerateAuthUrl = t(getOAuthKey('generateAuthUrl'))
  const oauthStep2OpenUrl = t(getOAuthKey('step2OpenUrl'))
  const oauthOpenUrlDesc = t(getOAuthKey('openUrlDesc'))
  const oauthStep3EnterCode = t(getOAuthKey('step3EnterCode'))
  const oauthAuthCodeDesc = t(getOAuthKey('authCodeDesc'))
  const oauthAuthCode = t(getOAuthKey('authCode'))
  const oauthAuthCodePlaceholder = t(getOAuthKey('authCodePlaceholder'))
  const oauthAuthCodeHint = t(getOAuthKey('authCodeHint'))
  const oauthImportantNotice = (() => {
    if (platform === 'openai') return t('admin.accounts.oauth.openai.importantNotice')
    if (platform === 'antigravity') return t('admin.accounts.oauth.antigravity.importantNotice')
    if (platform === 'grok') return t('admin.accounts.oauth.grok.importantNotice')
    return ''
  })()

  const isAgentIdentityInput = state.inputMethod === 'agent_identity'

  // Clipboard
  const { copied, copyToClipboard } = useClipboard()

  // Computed
  const parsedKeyCount = state.sessionKeyInput
    .split('\n')
    .map((k) => k.trim())
    .filter((k) => k).length

  const parsedRefreshTokenCount = state.refreshTokenInput
    .split('\n')
    .map((rt) => rt.trim())
    .filter((rt) => rt).length

  const parsedCodexSessionCount = (() => {
    const trimmed = state.codexSessionInput.trim()
    if (!trimmed) return 0
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 1
    return trimmed
      .split('\n')
      .map((item) => item.trim())
      .filter((item) => item).length
  })()

  const parsedSSOCount = state.ssoCookieInput
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item).length

  const parsedEmailPasswordCount = state.emailPasswordInput
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item && item.includes('----')).length

  // Computed: show method selection only when there is something to choose.
  const methodOptionCount = [
    showManualOption,
    showDeviceCodeOption,
    showCookieOption,
    showRefreshTokenOption,
    showMobileRefreshTokenOption,
    showSessionTokenOption,
    showAccessTokenOption,
    showCodexSessionImportOption,
    showAgentIdentityOption,
    showCodexPatOption,
    showSsoOption,
    emailPasswordOptionEnabled
  ].filter(Boolean).length
  const showMethodSelection = methodOptionCount > 1

  useEffect(() => {
    propsRef.current.onInputMethodChange?.(state.inputMethod)
  }, [state.inputMethod])

  const previousInputMethod = useRef(state.inputMethod)
  useEffect(() => {
    const prev = previousInputMethod.current
    previousInputMethod.current = state.inputMethod
    if (prev === state.inputMethod) return
    emit('update:inputMethod', state.inputMethod)
  }, [state.inputMethod])

  useEffect(() => {
    update({ passwordAuthEnabled: false })
    if (platform !== 'grok' || !showEmailPasswordOption) return
    let cancelled = false
    adminAPI.grok.getCapabilities().then(capabilities => {
      if (!cancelled) update({ passwordAuthEnabled: capabilities.password_auth_enabled })
    }).catch(() => {
      // Fail closed; the backend enforces the same capability.
    })
    return () => { cancelled = true }
  }, [platform, showEmailPasswordOption])

  const previousEmailPasswordOption = useRef(emailPasswordOptionEnabled)
  useEffect(() => {
    const prev = previousEmailPasswordOption.current
    previousEmailPasswordOption.current = emailPasswordOptionEnabled
    if (prev === emailPasswordOptionEnabled) return
    if (!emailPasswordOptionEnabled && valuesRef.current.inputMethod === 'email_password') {
      update({ inputMethod: 'manual' })
    }
  }, [emailPasswordOptionEnabled])

  const previousInitialInputMethod = useRef(initialInputMethod)
  useEffect(() => {
    const prev = previousInitialInputMethod.current
    previousInitialInputMethod.current = initialInputMethod
    if (prev === initialInputMethod) return
    update({ inputMethod: initialInputMethod })
  }, [initialInputMethod])

  const previousInitialEmailPassword = useRef(initialEmailPassword)
  useEffect(() => {
    const prev = previousInitialEmailPassword.current
    previousInitialEmailPassword.current = initialEmailPassword
    if (prev === initialEmailPassword) return
    // Only prefill when the field is empty so we never overwrite operator input.
    if (initialEmailPassword && !valuesRef.current.emailPasswordInput.trim()) {
      update({ emailPasswordInput: initialEmailPassword })
    }
  }, [initialEmailPassword])

  // Auto-extract code from callback URL (OpenAI/Gemini/Antigravity/Grok)
  // e.g., http://localhost:8085/callback?code=xxx...&state=...
  const previousAuthCode = useRef(state.authCodeInput)
  useEffect(() => {
    const newVal = state.authCodeInput
    const prev = previousAuthCode.current
    previousAuthCode.current = newVal
    if (prev === newVal) return
    propsRef.current.onAuthCodeChange?.(newVal)
    if (platform !== 'openai' && platform !== 'gemini' && platform !== 'antigravity' && platform !== 'grok') return

    const trimmed = newVal.trim()
    // Check if it looks like a URL with code parameter
    if (!trimmed.includes('code=')) return
    let nextCode: string | null = null
    let nextState: string | null = null
    try {
      // Try to parse as URL
      const url = trimmed.includes('?') ? new URL(trimmed) : new URL(`http://localhost/callback?${trimmed.replace(/^\?/, '')}`)
      const code = url.searchParams.get('code')
      const stateParam = url.searchParams.get('state')
      if (stateParam) nextState = stateParam
      if (code && code !== trimmed) nextCode = code
    } catch {
      // If URL parsing fails, try regex extraction
      const match = trimmed.match(/[?&]code=([^&]+)/)
      const stateMatch = trimmed.match(/[?&]state=([^&]+)/)
      if (stateMatch && stateMatch[1]) nextState = stateMatch[1]
      if (match && match[1] && match[1] !== trimmed) nextCode = match[1]
    }
    if (nextCode || nextState) {
      const patch: Partial<FlowState> = {}
      if (nextState) patch.oauthState = nextState
      if (nextCode) patch.authCodeInput = nextCode
      update(patch)
    }
  }, [state.authCodeInput])

  const handleAuthorizePassword = () => {
    const value = valuesRef.current.emailPasswordInput
    if (value.trim()) {
      emit('authorize-password', value)
    }
  }

  const handleGenerateUrl = () => {
    emit('generate-url')
  }

  const handleStartDeviceCode = () => {
    emit('start-device-code')
  }

  const handleCopyUrl = () => {
    if (authUrl) {
      copyToClipboard(authUrl, 'URL copied to clipboard')
    }
  }

  const handleRegenerate = () => {
    update({ authCodeInput: '' })
    emit('generate-url')
  }

  const handleCookieAuth = () => {
    const value = valuesRef.current.sessionKeyInput
    if (value.trim()) {
      emit('cookie-auth', value)
    }
  }

  const handleValidateRefreshToken = () => {
    const value = valuesRef.current.refreshTokenInput
    if (value.trim()) {
      if (valuesRef.current.inputMethod === 'mobile_refresh_token') {
        emit('validate-mobile-refresh-token', value.trim())
      } else {
        emit('validate-refresh-token', value.trim())
      }
    }
  }

  const handleImportCodexSession = () => {
    const value = valuesRef.current.codexSessionInput
    if (value.trim()) {
      emit('import-codex-session', value.trim())
    }
  }

  const handleImportCodexPAT = () => {
    const value = valuesRef.current.codexPATInput
    if (value.trim()) {
      emit('import-codex-pat', value.trim())
    }
  }

  const handleImportSSO = () => {
    const value = valuesRef.current.ssoCookieInput
    if (value.trim()) {
      emit('import-sso', value.trim())
    }
  }

  useImperativeHandle(rawProps.ref, () => ({
    get authCode() { return valuesRef.current.authCodeInput },
    get oauthState() { return valuesRef.current.oauthState },
    get projectId() { return valuesRef.current.projectId },
    get sessionKey() { return valuesRef.current.sessionKeyInput },
    get refreshToken() { return valuesRef.current.refreshTokenInput },
    get sessionToken() { return valuesRef.current.sessionTokenInput },
    get codexSession() { return valuesRef.current.codexSessionInput },
    get codexPAT() { return valuesRef.current.codexPATInput },
    get ssoCookie() { return valuesRef.current.ssoCookieInput },
    get emailPassword() { return valuesRef.current.emailPasswordInput },
    get inputMethod() { return valuesRef.current.inputMethod },
    reset: () => {
      update({
        authCodeInput: '',
        oauthState: '',
        projectId: '',
        sessionKeyInput: '',
        refreshTokenInput: '',
        sessionTokenInput: '',
        codexSessionInput: '',
        codexPATInput: '',
        ssoCookieInput: '',
        emailPasswordInput: '',
        inputMethod: propsRef.current.initialInputMethod ?? 'manual',
        showHelpDialog: false
      })
    }
  }), [])

  return (
    <>
      <div className={cls("rounded-lg border border-blue-200 bg-blue-50/[0.15] p-4 dark:border-blue-700 dark:bg-blue-900/30", rawProps.className)}>
              <div className="flex items-start gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-500"><Icon className="text-white" name="link" size="md" /></div>
                <div className="flex-1">
                  <h4 className="mb-3 font-semibold text-blue-900 dark:text-blue-200">{oauthTitle}</h4>
                  {showMethodSelection ? <div className="mb-4">
                      <label className="mb-2 block text-sm font-medium text-blue-800 dark:text-blue-300">{methodLabel}</label>
                      <div className="flex flex-wrap gap-4">
                        {showManualOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="manual"
                              checked={state.inputMethod === "manual"}
                              onChange={() => { update({ inputMethod: 'manual' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.manualAuth')}</span>
                          </label> : null}
                        {showDeviceCodeOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="device_code"
                              checked={state.inputMethod === "device_code"}
                              onChange={() => { update({ inputMethod: 'device_code' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.deviceCodeAuth')}</span>
                          </label> : null}
                        {showCookieOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="cookie"
                              checked={state.inputMethod === "cookie"}
                              onChange={() => { update({ inputMethod: 'cookie' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.cookieAutoAuth')}</span>
                          </label> : null}
                        {showRefreshTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="refresh_token"
                              checked={state.inputMethod === "refresh_token"}
                              onChange={() => { update({ inputMethod: 'refresh_token' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('refreshTokenAuth'))}</span>
                          </label> : null}
                        {showSsoOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="sso_cookie"
                              checked={state.inputMethod === "sso_cookie"}
                              onChange={() => { update({ inputMethod: 'sso_cookie' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('ssoCookieAuth'))}</span>
                          </label> : null}
                        {emailPasswordOptionEnabled ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="email_password"
                              checked={state.inputMethod === "email_password"}
                              onChange={() => { update({ inputMethod: 'email_password' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('emailPasswordAuth'))}</span>
                          </label> : null}
                        {showMobileRefreshTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="mobile_refresh_token"
                              checked={state.inputMethod === "mobile_refresh_token"}
                              onChange={() => { update({ inputMethod: 'mobile_refresh_token' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.mobileRefreshTokenAuth')}</span>
                          </label> : null}
                        {showSessionTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="session_token"
                              checked={state.inputMethod === "session_token"}
                              onChange={() => { update({ inputMethod: 'session_token' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t(getOAuthKey('sessionTokenAuth'))}</span>
                          </label> : null}
                        {showAccessTokenOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="access_token"
                              checked={state.inputMethod === "access_token"}
                              onChange={() => { update({ inputMethod: 'access_token' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.accessTokenAuth')}</span>
                          </label> : null}
                        {showCodexSessionImportOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="codex_session"
                              checked={state.inputMethod === "codex_session"}
                              onChange={() => { update({ inputMethod: 'codex_session' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.codexSessionAuth')}</span>
                          </label> : null}
                        {showAgentIdentityOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="agent_identity"
                              checked={state.inputMethod === "agent_identity"}
                              onChange={() => { update({ inputMethod: 'agent_identity' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.agentIdentityAuth')}</span>
                          </label> : null}
                        {showCodexPatOption ? <label className="flex cursor-pointer items-center gap-2">
                            <input className="text-blue-600 focus:ring-blue-500"
                              type="radio"
                              value="codex_pat"
                              checked={state.inputMethod === "codex_pat"}
                              onChange={() => { update({ inputMethod: 'codex_pat' }) }} />
                            <span className="text-sm text-blue-900 dark:text-blue-200">{t('admin.accounts.oauth.openai.codexPatAuth')}</span>
                          </label> : null}
                      </div>
                    </div> : null}
                  {state.inputMethod === 'refresh_token' || state.inputMethod === 'mobile_refresh_token' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t(getOAuthKey('refreshTokenDesc'))}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" Refresh Token "}
                            {parsedRefreshTokenCount > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedRefreshTokenCount })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows={3}
                            placeholder={t(getOAuthKey('refreshTokenPlaceholder'))}
                            value={state.refreshTokenInput ?? ''}
                            onInput={($event: any) => { update({ refreshTokenInput: $event.target.value }) }}></textarea>
                          {parsedRefreshTokenCount > 1 ? <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t('admin.accounts.oauth.batchCreateAccounts', { count: parsedRefreshTokenCount })}</p> : null}
                        </div>
                        {error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={loading || !state.refreshTokenInput.trim()}
                          onClick={handleValidateRefreshToken}>
                          {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {loading
                        ? t(getOAuthKey('validating'))
                        : t(getOAuthKey('validateAndCreate'))}
                        </button>
                      </div>
                    </div> : null}
                  {state.inputMethod === 'sso_cookie' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t(getOAuthKey('ssoCookieDesc'))}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t(getOAuthKey('ssoCookieLabel'))}
                            {" "}
                            {parsedSSOCount > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedSSOCount })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows={5}
                            placeholder={t(getOAuthKey('ssoCookiePlaceholder'))}
                            spellCheck="false"
                            value={state.ssoCookieInput ?? ''}
                            onInput={($event: any) => { update({ ssoCookieInput: $event.target.value }) }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t(getOAuthKey('ssoCookieHint'))}</p>
                        </div>
                        {error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={loading || !state.ssoCookieInput.trim()}
                          onClick={handleImportSSO}>
                          {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {loading ? t(getOAuthKey('convertingSSO')) : t(getOAuthKey('convertSSOAndCreate'))}
                        </button>
                      </div>
                    </div> : null}
                  {state.inputMethod === 'email_password' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t(getOAuthKey('emailPasswordDesc'))}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="user" size="sm" />
                            {" "}
                            {t(getOAuthKey('emailPasswordInputLabel'))}
                            {" "}
                            {parsedEmailPasswordCount > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedEmailPasswordCount })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows={4}
                            placeholder={t(getOAuthKey('emailPasswordPlaceholder'))}
                            spellCheck="false"
                            autoComplete="off"
                            value={state.emailPasswordInput ?? ''}
                            onChange={($event: any) => { update({ emailPasswordInput: $event.target.value }) }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t(getOAuthKey('emailPasswordHint'))}</p>
                        </div>
                        {error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={loading || !state.emailPasswordInput.trim()}
                          onClick={handleAuthorizePassword}>
                          {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {loading ? t(getOAuthKey('validating')) : t(getOAuthKey('validateAndCreate'))}
                        </button>
                      </div>
                    </div> : null}
                  {state.inputMethod === 'codex_session' || state.inputMethod === 'agent_identity' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">
                          {t(isAgentIdentityInput ? 'admin.accounts.oauth.openai.agentIdentityDesc' : 'admin.accounts.oauth.openai.codexSessionDesc')}
                        </p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t(isAgentIdentityInput ? 'admin.accounts.oauth.openai.agentIdentityInputLabel' : 'admin.accounts.oauth.openai.codexSessionInputLabel')}
                            {" "}
                            {parsedCodexSessionCount > 1 ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedCodexSessionCount })}</span> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows={8}
                            placeholder={t(isAgentIdentityInput ? 'admin.accounts.oauth.openai.agentIdentityPlaceholder' : 'admin.accounts.oauth.openai.codexSessionPlaceholder')}
                            spellCheck="false"
                            value={state.codexSessionInput ?? ''}
                            onChange={($event: any) => { update({ codexSessionInput: $event.target.value }) }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">
                            {t(isAgentIdentityInput ? 'admin.accounts.oauth.openai.agentIdentityHint' : 'admin.accounts.oauth.openai.codexSessionHint')}
                          </p>
                        </div>
                        {error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={loading || !state.codexSessionInput.trim()}
                          onClick={handleImportCodexSession}>
                          {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {loading
                        ? t('admin.accounts.oauth.openai.validating')
                        : t('admin.accounts.oauth.openai.codexSessionImportAndCreate')}
                        </button>
                      </div>
                    </div> : null}
                  {state.inputMethod === 'codex_pat' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t('admin.accounts.oauth.openai.codexPatDesc')}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t('admin.accounts.oauth.openai.codexPatInputLabel')}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows={3}
                            placeholder={t('admin.accounts.oauth.openai.codexPatPlaceholder')}
                            spellCheck="false"
                            value={state.codexPATInput ?? ''}
                            onChange={($event: any) => { update({ codexPATInput: $event.target.value }) }}></textarea>
                          <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t('admin.accounts.oauth.openai.codexPatHint')}</p>
                        </div>
                        {error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={loading || !state.codexPATInput.trim()}
                          onClick={handleImportCodexPAT}>
                          {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {loading
                        ? t('admin.accounts.oauth.openai.validating')
                        : t('admin.accounts.oauth.openai.codexPatImportAndCreate')}
                        </button>
                      </div>
                    </div> : null}
                  {state.inputMethod === 'cookie' ? <div className="space-y-4">
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{t('admin.accounts.oauth.cookieAutoAuthDesc')}</p>
                        <div className="mb-4">
                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold surface-muted">
                            <Icon className="text-blue-500" name="key" size="sm" />
                            {" "}
                            {t('admin.accounts.oauth.sessionKey')}
                            {" "}
                            {parsedKeyCount > 1 && allowMultiple ? <span className="rounded-md bg-blue-500 px-2 py-0.5 text-xs text-white">{t('admin.accounts.oauth.keysCount', { count: parsedKeyCount })}</span> : null}
                            {showHelp ? <button className="text-blue-500 hover:text-blue-600 surface-control"
                                type="button"
                                onClick={() => update({ showHelpDialog: !valuesRef.current.showHelpDialog })}>
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z"></path>
                                </svg>
                              </button> : null}
                          </label>
                          <textarea className="input w-full resize-y font-mono text-sm"
                            rows={3}
                            placeholder={allowMultiple
                          ? t('admin.accounts.oauth.sessionKeyPlaceholder')
                          : t('admin.accounts.oauth.sessionKeyPlaceholderSingle')}
                            value={state.sessionKeyInput ?? ''}
                            onChange={($event: any) => { update({ sessionKeyInput: $event.target.value }) }}></textarea>
                          {parsedKeyCount > 1 && allowMultiple ? <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">{t('admin.accounts.oauth.batchCreateAccounts', { count: parsedKeyCount })}</p> : null}
                        </div>
                        {state.showHelpDialog && showHelp ? <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 dark:border-amber-700 dark:bg-amber-900/30">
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
                        {error ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                            <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>
                          </div> : null}
                        <button className="btn btn-primary w-full"
                          type="button"
                          disabled={loading || !state.sessionKeyInput.trim()}
                          onClick={handleCookieAuth}>
                          {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon className="mr-2" name="sparkles" size="sm" />}
                          {loading
                        ? t('admin.accounts.oauth.authorizing')
                        : t('admin.accounts.oauth.startAutoAuth')}
                        </button>
                      </div>
                    </div> : null}
                  {state.inputMethod === 'device_code' ? <div className="space-y-4">
                      <p className="mb-4 text-sm text-blue-800 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodeHint')}</p>
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        {!deviceUserCode ? <button className="btn btn-primary text-sm" type="button" disabled={loading} onClick={handleStartDeviceCode}>
                            {loading ? t('admin.accounts.oauth.generating') : t('admin.accounts.oauth.openai.startDeviceCode')}
                          </button> : <div className="space-y-3">
                            <div>
                              <p className="mb-1 text-xs font-medium text-blue-800 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodeVerificationUrl')}</p>
                              <a className="break-all text-sm text-blue-600 hover:text-blue-700 dark:text-blue-400"
                                href={deviceVerificationUrl}
                                target="_blank"
                                rel="noopener noreferrer">{deviceVerificationUrl}</a>
                            </div>
                            <div>
                              <p className="mb-1 text-xs font-medium text-blue-800 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodeUserCode')}</p>
                              <div className="flex items-center gap-2">
                                <input className="input flex-1 surface-inset font-mono text-lg tracking-widest"
                                  value={deviceUserCode}
                                  readOnly
                                  type="text" />
                                <button className="btn btn-secondary p-2"
                                  type="button"
                                onClick={() => copyToClipboard(deviceUserCode, t('admin.accounts.oauth.openai.deviceCodeUserCode'))}>
                                  {copied ? <Icon className="text-green-500" name="check" size="sm" strokeWidth={2} /> : <Icon name="link" size="sm" />}
                                </button>
                              </div>
                            </div>
                            {deviceCodePolling ? <p className="text-sm text-blue-700 dark:text-blue-300">{t('admin.accounts.oauth.openai.deviceCodePolling')}</p> : null}
                            <button className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 surface-control"
                              type="button"
                              onClick={handleStartDeviceCode}>{t('admin.accounts.oauth.openai.deviceCodeRestart')}</button>
                          </div>}
                      </div>
                    </div> : null}
                  {state.inputMethod === 'manual' ? <div className="space-y-4">
                      <p className="mb-4 text-sm text-blue-800 dark:text-blue-300">{oauthFollowSteps}</p>
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <div className="flex items-start gap-3">
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{" 1 "}</div>
                          <div className="flex-1">
                            <p className="mb-2 font-medium text-blue-900 dark:text-blue-200">{oauthStep1GenerateUrl}</p>
                            {showProjectId && platform === 'gemini' ? <div className="mb-3">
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
                                  value={state.projectId ?? ''}
                                  onChange={($event: any) => { update({ projectId: $event.target.value }) }} />
                                <p className="mt-1 text-xs surface-muted">{t('admin.accounts.oauth.gemini.projectIdHint')}</p>
                              </div> : null}
                            {!authUrl ? <button className="btn btn-primary text-sm" type="button" disabled={loading} onClick={handleGenerateUrl}>
                                {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                    <path className="opacity-75"
                                      fill="currentColor"
                                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                  </svg> : <Icon className="mr-2" name="link" size="sm" />}
                                {loading ? t('admin.accounts.oauth.generating') : oauthGenerateAuthUrl}
                              </button> : <div className="space-y-3">
                                <div className="flex items-center gap-2">
                                  <input className="input flex-1 surface-inset font-mono text-xs" value={authUrl} readOnly type="text" />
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
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{" 2 "}</div>
                          <div className="flex-1">
                            <p className="mb-2 font-medium text-blue-900 dark:text-blue-200">{oauthStep2OpenUrl}</p>
                            <p className="text-sm text-blue-700 dark:text-blue-300">{oauthOpenUrlDesc}</p>
                            {showLocalCallbackNotice ? <div className="mt-2 rounded border border-amber-300 bg-amber-50/[0.15] p-3 dark:border-amber-700 dark:bg-amber-900/30"><p className="text-xs text-amber-800 dark:text-amber-300">{oauthImportantNotice}</p></div> : showProxyWarning ? <div className="mt-2 rounded border border-yellow-300 bg-yellow-50/[0.15] p-3 dark:border-yellow-700 dark:bg-yellow-900/30">
                                <p className="text-xs text-yellow-800 dark:text-yellow-300">{t('admin.accounts.oauth.proxyWarning')}</p>
                              </div> : null}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-lg border border-blue-300 surface-inset p-4 dark:border-blue-600">
                        <div className="flex items-start gap-3">
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{" 3 "}</div>
                          <div className="flex-1">
                            <p className="mb-2 font-medium text-blue-900 dark:text-blue-200">{oauthStep3EnterCode}</p>
                            <p className="mb-3 text-sm text-blue-700 dark:text-blue-300">{oauthAuthCodeDesc}</p>
                            <div>
                              <label className="input-label">
                                <Icon className="mr-1 inline text-blue-500" name="key" size="sm" />
                                {" "}
                                {oauthAuthCode}
                              </label>
                              <textarea className="input w-full resize-none font-mono text-sm"
                                rows={3}
                                placeholder={oauthAuthCodePlaceholder}
                                value={state.authCodeInput ?? ''}
                                onChange={($event: any) => { update({ authCodeInput: $event.target.value }) }}></textarea>
                              <p className="mt-2 text-xs surface-muted"><Icon className="mr-1 inline" name="infoCircle" size="xs" />{" "}{oauthAuthCodeHint}</p>
                              {platform === 'gemini' ? <div className="mt-3 rounded-lg border-2 border-amber-400 bg-amber-50/[0.15] p-3 dark:border-amber-600 dark:bg-amber-900/30">
                                  <div className="flex items-start gap-2">
                                    <Icon className="shrink-0 text-amber-600 dark:text-amber-400" name="exclamationTriangle" size="md" strokeWidth={2} />
                                    <div className="text-sm text-amber-800 dark:text-amber-300">
                                      <p className="font-semibold">{t('admin.accounts.oauth.gemini.stateWarningTitle')}</p>
                                      <p className="mt-1">{t('admin.accounts.oauth.gemini.stateWarningDesc')}</p>
                                    </div>
                                  </div>
                                </div> : null}
                            </div>
                            {error ? <div className="mt-3 rounded-lg border border-red-200 bg-red-50/[0.15] p-3 dark:border-red-700 dark:bg-red-900/30">
                                <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>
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
