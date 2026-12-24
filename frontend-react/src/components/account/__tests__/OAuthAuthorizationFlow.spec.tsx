import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, type ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OAuthAuthorizationFlow from '../OAuthAuthorizationFlow'

const mocks = vi.hoisted(() => ({
  capabilities: vi.fn(),
  copy: vi.fn(),
  copied: false,
}))

vi.mock('@/api/admin', () => ({
  adminAPI: { grok: { getCapabilities: mocks.capabilities } },
}))
vi.mock('@/lib/vueCompatServices', () => ({
  useClipboard: () => ({ copied: mocks.copied, copyToClipboard: mocks.copy }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en',
    language: 'en',
    exists: () => true,
    getResource: () => undefined,
  },
}))

const flush = () => act(async () => {})
const click = async (element: HTMLElement) => { fireEvent.click(element); await flush() }
const change = async (element: HTMLElement, value: string) => {
  fireEvent.input(element, { target: { value } })
  fireEvent.change(element, { target: { value } })
  await flush()
}
const rerender = async (view: ReturnType<typeof render>, ui: ReactElement) => { view.rerender(ui); await flush() }

function renderFlow(props: Record<string, unknown> = {}) {
  return render(<OAuthAuthorizationFlow addMethod="oauth" {...props} />)
}

const openai = { platform: 'openai' as const }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.copied = false
  mocks.copy.mockResolvedValue(true)
  mocks.capabilities.mockResolvedValue({ password_auth_enabled: true })
})

describe('OAuthAuthorizationFlow authorization methods', () => {
  // Success: manual authorization generates or copies/regenerates URLs and emits auth-code changes.
  it('emits generation and copies/regenerates an existing authorization URL', async () => {
    const generate = vi.fn()
    const onAuthCodeChange = vi.fn()
    const view = renderFlow({ ...openai, showHelp: false, showProxyWarning: false, authUrl: 'https://login.example/auth', onGenerateUrl: generate, onAuthCodeChange })
    expect(screen.getByText('admin.accounts.oauth.openai.importantNotice')).toBeInTheDocument()
    await click(screen.getByTitle('Copy URL'))
    expect(mocks.copy).toHaveBeenCalledWith('https://login.example/auth', 'URL copied to clipboard')
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder'), 'manual-code')
    expect(onAuthCodeChange).toHaveBeenLastCalledWith('manual-code')
    await click(screen.getByRole('button', { name: /admin.accounts.oauth.regenerate/ }))
    expect(generate).toHaveBeenCalledTimes(1)
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder')).toHaveValue('')
    view.unmount()

    generate.mockClear()
    renderFlow({ ...openai, showHelp: false, showProxyWarning: false, authUrl: '', onGenerateUrl: generate })
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.generateAuthUrl' }))
    expect(generate).toHaveBeenCalledTimes(1)
  })

  // Boundary: loading disables generation and switches generate, cookie and validate labels to in-flight copy.
  it('shows loading labels and disables actions while a request is in flight', async () => {
    const view = renderFlow({ ...openai, loading: true, showHelp: false, showProxyWarning: false, authUrl: '', showCookieOption: true, showRefreshTokenOption: true })
    expect(screen.getByRole('button', { name: 'admin.accounts.oauth.generating' })).toBeDisabled()
    await click(screen.getByDisplayValue('cookie'))
    expect(screen.getByRole('button', { name: 'admin.accounts.oauth.authorizing' })).toBeDisabled()
    await click(screen.getByDisplayValue('refresh_token'))
    expect(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.validating' })).toBeDisabled()
    view.unmount()

    renderFlow({ ...openai, loading: true, showHelp: false, showProxyWarning: false, authUrl: 'https://login.example/auth' })
    expect(screen.getByTitle('Copy URL')).toBeEnabled()
  })

  // Success: Grok capability gating exposes email/password only when enabled and drops it when unavailable.
  it('loads Grok password capability and falls back to manual when the option disappears', async () => {
    const onInputMethodChange = vi.fn()
    const onUpdateInputMethod = vi.fn()
    const view = renderFlow({
      platform: 'grok',
      showEmailPasswordOption: true,
      showSsoOption: true,
      showRefreshTokenOption: true,
      onInputMethodChange,
      onUpdateInputMethod,
    })
    await waitFor(() => expect(mocks.capabilities).toHaveBeenCalledTimes(1))
    expect(screen.getByText('admin.accounts.oauth.grok.importantNotice')).toBeInTheDocument()
    await click(await screen.findByDisplayValue('email_password'))
    expect(onInputMethodChange).toHaveBeenLastCalledWith('email_password')
    expect(onUpdateInputMethod).toHaveBeenLastCalledWith('email_password')
    expect(screen.getByText('admin.accounts.oauth.grok.emailPasswordDesc')).toBeInTheDocument()

    await rerender(view, <OAuthAuthorizationFlow addMethod="oauth" platform="openai" showEmailPasswordOption showSsoOption showRefreshTokenOption onInputMethodChange={onInputMethodChange} onUpdateInputMethod={onUpdateInputMethod} />)
    await waitFor(() => expect(screen.queryByDisplayValue('email_password')).not.toBeInTheDocument())
    expect(screen.getByDisplayValue('manual')).toBeChecked()
  })

  // Failure: capability errors fail closed and never expose the password method.
  it('fails closed when Grok capability lookup rejects', async () => {
    mocks.capabilities.mockRejectedValueOnce(new Error('offline'))
    renderFlow({ platform: 'grok', showEmailPasswordOption: true, showSsoOption: true })
    await waitFor(() => expect(mocks.capabilities).toHaveBeenCalled())
    expect(screen.queryByDisplayValue('email_password')).not.toBeInTheDocument()
    expect(screen.getByDisplayValue('manual')).toBeChecked()
  })

  // Success: every configured radio method renders, switches its panel and reports the selection.
  it('switches between all supported authorization methods and renders their inputs', async () => {
    const onMethod = vi.fn()
    const view = renderFlow({ ...openai, showDeviceCodeOption: true, showCookieOption: true, showRefreshTokenOption: true, showSsoOption: true, showSessionTokenOption: true, showAccessTokenOption: true, showCodexSessionImportOption: true, showAgentIdentityOption: true, showCodexPatOption: true, showMobileRefreshTokenOption: true, onInputMethodChange: onMethod })
    expect(screen.getAllByRole('radio').map((node) => (node as HTMLInputElement).value)).toEqual([
      'manual', 'device_code', 'cookie', 'refresh_token', 'sso_cookie', 'mobile_refresh_token', 'session_token', 'access_token', 'codex_session', 'agent_identity', 'codex_pat',
    ])
    for (const method of ['device_code', 'cookie', 'refresh_token', 'sso_cookie', 'mobile_refresh_token', 'session_token', 'access_token', 'codex_session', 'agent_identity', 'codex_pat', 'manual']) {
      await click(screen.getByDisplayValue(method))
      expect(onMethod).toHaveBeenLastCalledWith(method)
    }
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder')).toBeInTheDocument()
    view.unmount()
  })

  // Success + failure: device-code start, verification details, copy and restart emit distinct events.
  it('starts device authorization and exposes verification code, polling and restart', async () => {
    const start = vi.fn()
    const view = renderFlow({ ...openai, showDeviceCodeOption: true, showCookieOption: false, loading: false, onStartDeviceCode: start })
    await click(screen.getByDisplayValue('device_code'))
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.startDeviceCode' }))
    expect(start).toHaveBeenCalledTimes(1)
    view.unmount()

    renderFlow({ ...openai, showDeviceCodeOption: true, showCookieOption: false, deviceUserCode: 'USER-CODE', deviceVerificationUrl: 'https://login.example/device', deviceCodePolling: true, onStartDeviceCode: start })
    await click(screen.getByDisplayValue('device_code'))
    expect(screen.getByText('admin.accounts.oauth.openai.deviceCodePolling')).toBeInTheDocument()
    expect(screen.getByDisplayValue('USER-CODE')).toHaveAttribute('readonly')
    expect(screen.getByRole('link', { name: 'https://login.example/device' })).toHaveAttribute('href', 'https://login.example/device')
    await click(screen.getByDisplayValue('USER-CODE').parentElement!.querySelector('button')!)
    expect(mocks.copy).toHaveBeenCalledWith('USER-CODE', 'admin.accounts.oauth.openai.deviceCodeUserCode')
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.deviceCodeRestart' }))
    expect(start).toHaveBeenCalledTimes(2)
  })

  // Success: cookie batches count non-empty keys, help toggles and submission keeps the entered value.
  it('handles cookie multi-key batches, help copy and session-key submission', async () => {
    const cookieAuth = vi.fn()
    renderFlow({ ...openai, showHelp: true, allowMultiple: true, showDeviceCodeOption: false, onCookieAuth: cookieAuth })
    await click(screen.getByDisplayValue('cookie'))
    const textarea = screen.getByPlaceholderText('admin.accounts.oauth.sessionKeyPlaceholder')
    await change(textarea, ' key-1 \n\n key-2 ')
    expect(screen.getByText('admin.accounts.oauth.keysCount')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.batchCreateAccounts')).toBeInTheDocument()
    const helpButton = screen.getByText('admin.accounts.oauth.sessionKey').closest('label')!.querySelector('button')!
    await click(helpButton)
    expect(screen.getByText('admin.accounts.oauth.howToGetSessionKey')).toBeInTheDocument()
    await click(helpButton)
    expect(screen.queryByText('admin.accounts.oauth.howToGetSessionKey')).not.toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.startAutoAuth' }))
    expect(cookieAuth).toHaveBeenCalledWith(' key-1 \n\n key-2 ')
  })

  // Boundary: single-key cookie mode hides batch badges and rejects whitespace-only submissions.
  it('uses the single-key placeholder and ignores empty cookie submissions', async () => {
    const cookieAuth = vi.fn()
    renderFlow({ ...openai, showHelp: false, allowMultiple: false, showDeviceCodeOption: false, onCookieAuth: cookieAuth })
    await click(screen.getByDisplayValue('cookie'))
    expect(screen.getByPlaceholderText('admin.accounts.oauth.sessionKeyPlaceholderSingle')).toBeInTheDocument()
    await change(screen.getByPlaceholderText('admin.accounts.oauth.sessionKeyPlaceholderSingle'), '   ')
    expect(screen.getByRole('button', { name: 'admin.accounts.oauth.startAutoAuth' })).toBeDisabled()
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.startAutoAuth' }))
    expect(cookieAuth).not.toHaveBeenCalled()
  })

  // Success: refresh tokens display errors, batch counts and trim the submitted value.
  it('submits refresh tokens with trimmed values and batch counts', async () => {
    const refresh = vi.fn()
    renderFlow({ ...openai, showRefreshTokenOption: true, showMobileRefreshTokenOption: true, showCookieOption: false, error: 'refresh rejected', onValidateRefreshToken: refresh })
    await click(screen.getByDisplayValue('refresh_token'))
    expect(screen.getByText('refresh rejected')).toBeInTheDocument()
    const textarea = screen.getByPlaceholderText('admin.accounts.oauth.openai.refreshTokenPlaceholder')
    await change(textarea, ' rt-1 \n rt-2 ')
    expect(screen.getByText('admin.accounts.oauth.keysCount')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.batchCreateAccounts')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.validateAndCreate' }))
    expect(refresh).toHaveBeenCalledWith('rt-1 \n rt-2')
  })

  // Success: mobile refresh tokens use their dedicated event and SSO imports trim input.
  it('emits mobile refresh-token and SSO import events only for non-empty input', async () => {
    const refresh = vi.fn()
    const mobile = vi.fn()
    const first = renderFlow({ ...openai, showRefreshTokenOption: false, showMobileRefreshTokenOption: true, showSsoOption: true, showCookieOption: false, onValidateRefreshToken: refresh, onValidateMobileRefreshToken: mobile, onImportSso: vi.fn() })
    await click(screen.getByDisplayValue('mobile_refresh_token'))
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.refreshTokenPlaceholder'), '  mobile-rt  ')
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.validateAndCreate' }))
    expect(mobile).toHaveBeenCalledWith('mobile-rt')
    expect(refresh).not.toHaveBeenCalled()
    first.unmount()

    const sso = vi.fn()
    renderFlow({ platform: 'grok', showSsoOption: true, showCookieOption: false, error: 'sso failed', onImportSso: sso })
    await click(screen.getByDisplayValue('sso_cookie'))
    expect(screen.getByText('sso failed')).toBeInTheDocument()
    await change(screen.getByPlaceholderText('admin.accounts.oauth.grok.ssoCookiePlaceholder'), '  sso-1 \n sso-2 ')
    expect(screen.getByText('admin.accounts.oauth.keysCount')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.grok.convertSSOAndCreate' }))
    expect(sso).toHaveBeenCalledWith('sso-1 \n sso-2')
  })

  // Success: email/password input counts only credential pairs and emits the raw value for authorization.
  it('prefills and submits Grok email/password pairs', async () => {
    const authorize = vi.fn()
    renderFlow({ platform: 'grok', showEmailPasswordOption: true, showSsoOption: true, initialInputMethod: 'email_password', initialEmailPassword: 'first@example.test----', error: 'bad password', onAuthorizePassword: authorize })
    await waitFor(() => expect(mocks.capabilities).toHaveBeenCalled())
    expect(screen.getByText('bad password')).toBeInTheDocument()
    const textarea = screen.getByPlaceholderText('admin.accounts.oauth.grok.emailPasswordPlaceholder')
    expect(textarea).toHaveValue('first@example.test----')
    await change(textarea, 'a@example.test----one\ninvalid\nb@example.test----two\n')
    expect(screen.getByText('admin.accounts.oauth.keysCount')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.grok.validateAndCreate' }))
    expect(authorize).toHaveBeenCalledWith('a@example.test----one\ninvalid\nb@example.test----two\n')
  })
})

describe('OAuthAuthorizationFlow codex imports and callback extraction', () => {
  // Success: Codex session, agent-identity and PAT inputs render, count batches and emit imports.
  it('imports codex session JSON, agent identity lines and PAT tokens', async () => {
    const codexSession = vi.fn()
    renderFlow({ ...openai, showCodexSessionImportOption: true, showAgentIdentityOption: true, showCodexPatOption: true, showCookieOption: false, error: 'import failed', onImportCodexSession: codexSession })
    await click(screen.getByDisplayValue('codex_session'))
    expect(screen.getByText('import failed')).toBeInTheDocument()
    const sessionArea = screen.getByPlaceholderText('admin.accounts.oauth.openai.codexSessionPlaceholder')
    await change(sessionArea, '{"tokens":[]}')
    expect(screen.queryByText('admin.accounts.oauth.keysCount')).not.toBeInTheDocument()
    await click(screen.getByDisplayValue('agent_identity'))
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.agentIdentityPlaceholder'), ' id-1 \n id-2 ')
    expect(screen.getByText('admin.accounts.oauth.keysCount')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.codexSessionImportAndCreate' }))
    expect(codexSession).toHaveBeenCalledWith('id-1 \n id-2')
    await click(screen.getByDisplayValue('codex_pat'))
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexPatPlaceholder'), '  pat-1  ')
    expect(screen.getByRole('button', { name: 'admin.accounts.oauth.openai.codexPatImportAndCreate' })).toBeEnabled()
  })

  // Success: PAT import emits trimmed values for non-empty input and guards empty input.
  it('emits codex PAT imports only for non-empty tokens', async () => {
    const pat = vi.fn()
    renderFlow({ ...openai, showCodexPatOption: true, showCookieOption: false, onImportCodexPat: pat })
    await click(screen.getByDisplayValue('codex_pat'))
    const button = screen.getByRole('button', { name: 'admin.accounts.oauth.openai.codexPatImportAndCreate' })
    expect(button).toBeDisabled()
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexPatPlaceholder'), '  pat-1  ')
    await click(button)
    expect(pat).toHaveBeenCalledWith('pat-1')
  })

  // Success: callback URLs extract code and state, replacing the input and forwarding changes.
  it('extracts code and state from full callback URLs and raw query strings', async () => {
    const onAuthCodeChange = vi.fn()
    const view = renderFlow({ ...openai, showCookieOption: false, onAuthCodeChange })
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder'), 'https://app.example/callback?code=abc123&state=state-1')
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder')).toHaveValue('abc123')
    expect(onAuthCodeChange).toHaveBeenLastCalledWith('abc123')
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder'), 'code=def456&state=state-2')
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder')).toHaveValue('def456')
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder'), '?state=state-3&code=ghi789')
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder')).toHaveValue('ghi789')
    expect(onAuthCodeChange).toHaveBeenLastCalledWith('ghi789')
    view.unmount()

    const ref = createRef<Record<string, unknown>>()
    renderFlow({ ...openai, ref, showCookieOption: false })
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder'), 'https://app.example/callback?code=ref-code&state=ref-state')
    expect((ref.current as { authCode: string }).authCode).toBe('ref-code')
  })

  // Failure: malformed callback URLs fall back to regex extraction for supported platforms.
  it('falls back to regex extraction for malformed callback URLs', async () => {
    const view = renderFlow({ ...openai, showCookieOption: false })
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder'), 'http://[bad?code=regex-code&state=regex-state')
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.authCodePlaceholder')).toHaveValue('regex-code')
    view.unmount()

    renderFlow({ platform: 'gemini', showCookieOption: false })
    await change(screen.getByPlaceholderText('admin.accounts.oauth.gemini.authCodePlaceholder'), 'http://[bad?code=regex-code&state=regex-state')
    expect(screen.getByPlaceholderText('admin.accounts.oauth.gemini.authCodePlaceholder')).toHaveValue('regex-code')
  })

  // Boundary: the code extractor leaves unsupported platforms and non-callback text untouched.
  it('does not extract codes for platforms without local callback handling or plain text', async () => {
    renderFlow({ platform: 'anthropic', showCookieOption: false })
    await change(screen.getByPlaceholderText('admin.accounts.oauth.authCodePlaceholder'), 'https://app.example/callback?code=keep&state=keep-state')
    expect(screen.getByPlaceholderText('admin.accounts.oauth.authCodePlaceholder')).toHaveValue('https://app.example/callback?code=keep&state=keep-state')
    await change(screen.getByPlaceholderText('admin.accounts.oauth.authCodePlaceholder'), 'plain authorization code')
    expect(screen.getByPlaceholderText('admin.accounts.oauth.authCodePlaceholder')).toHaveValue('plain authorization code')
  })

  // Success: Gemini exposes project-id visibility, state warning and proxy notices.
  it('renders Gemini project id input and warning, and respects project-id and proxy-warning switches', async () => {
    const ref = createRef<Record<string, unknown>>()
    const view = renderFlow({ platform: 'gemini', ref, showProjectId: true, authUrl: 'https://login.example/auth', showProxyWarning: true })
    expect(screen.getByText('admin.accounts.oauth.gemini.stateWarningTitle')).toBeInTheDocument()
    const project = screen.getByPlaceholderText('admin.accounts.oauth.gemini.projectIdPlaceholder')
    await change(project, 'project-9')
    expect((ref.current as { projectId: string }).projectId).toBe('project-9')
    expect(screen.getByText('admin.accounts.oauth.proxyWarning')).toBeInTheDocument()
    view.unmount()

    const second = renderFlow({ platform: 'gemini', showProjectId: false, showProxyWarning: true })
    expect(screen.queryByPlaceholderText('admin.accounts.oauth.gemini.projectIdPlaceholder')).not.toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.proxyWarning')).toBeInTheDocument()
    second.unmount()

    renderFlow({ platform: 'anthropic', showProxyWarning: false })
    expect(screen.queryByText('admin.accounts.oauth.proxyWarning')).not.toBeInTheDocument()
  })

  // Success: imperative refs expose all inputs, reset clears them and props refresh method/prefill.
  it('exposes and resets all imperative fields and follows prop updates', async () => {
    const ref = createRef<Record<string, unknown>>()
    const onInputMethodChange = vi.fn()
    const props = {
      ...openai,
      ref,
      showCookieOption: true,
      showRefreshTokenOption: true,
      showSsoOption: true,
      showSessionTokenOption: true,
      showCodexSessionImportOption: true,
      showCodexPatOption: true,
      showEmailPasswordOption: false,
      onInputMethodChange,
    }
    const view = renderFlow({ ...props, initialInputMethod: 'manual', initialEmailPassword: '' })
    await click(screen.getByDisplayValue('refresh_token'))
    await change(screen.getByPlaceholderText('admin.accounts.oauth.openai.refreshTokenPlaceholder'), 'rt')
    await rerender(view, <OAuthAuthorizationFlow addMethod="oauth" {...props} initialInputMethod="cookie" initialEmailPassword="second@example.test----" />)
    await waitFor(() => expect(screen.getByDisplayValue('cookie')).toBeChecked())
    const expose = ref.current as { refreshToken: string; inputMethod: string; sessionKey: string; emailPassword: string; reset: () => void }
    expect(expose.refreshToken).toBe('rt')
    expect(expose.inputMethod).toBe('cookie')
    expect(expose.emailPassword).toBe('second@example.test----')
    await rerender(view, <OAuthAuthorizationFlow addMethod="oauth" {...props} initialInputMethod="cookie" initialEmailPassword="third@example.test----" />)
    expect(expose.emailPassword).toBe('second@example.test----')
    await change(screen.getByPlaceholderText('admin.accounts.oauth.sessionKeyPlaceholderSingle'), 'session-key')
    expect(expose.sessionKey).toBe('session-key')
    await act(async () => { expose.reset(); await Promise.resolve() })
    expect(screen.getByDisplayValue('cookie')).toBeChecked()
    expect(expose.refreshToken).toBe('')
    expect(expose.sessionKey).toBe('')
    expect(expose.emailPassword).toBe('')
  })
})
