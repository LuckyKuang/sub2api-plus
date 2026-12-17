import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProviderOAuthSetup } from '../ProviderOAuthSetup'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

const accountsAPI = vi.hoisted(() => ({ generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), getById: vi.fn(), applyOAuthCredentials: vi.fn(), clearError: vi.fn(), startOpenAIDeviceCode: vi.fn(), pollOpenAIDeviceCode: vi.fn(), refreshOpenAIToken: vi.fn() }))
const geminiAPI = vi.hoisted(() => ({ generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), getCapabilities: vi.fn() }))
const antigravityAPI = vi.hoisted(() => ({ generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refreshAntigravityToken: vi.fn() }))
const grokAPI = vi.hoisted(() => ({ generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refreshGrokToken: vi.fn(), validateSSOToken: vi.fn(), authorizePassword: vi.fn(), getCapabilities: vi.fn() }))
const cnOAuth = vi.hoisted(() => ({ cnOAuthRequest: vi.fn(), isCNOAuthPlatform: (platform: string) => ['deepseek', 'kimi', 'minimax', 'stepfun'].includes(platform) }))
const zhipuAPI = vi.hoisted(() => ({ getZhipuOAuthCapabilities: vi.fn(), startZhipuLink: vi.fn(), pollZhipuLink: vi.fn(), exchangeZhipuLink: vi.fn(), createZhipuAccountFromLink: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/api/admin/gemini', () => ({ default: geminiAPI }))
vi.mock('@/api/admin/antigravity', () => ({ default: antigravityAPI }))
vi.mock('@/api/admin/grok', () => ({ default: grokAPI }))
vi.mock('@/api/admin/cnOAuth', () => cnOAuth)
vi.mock('@/api/admin/zhipu', () => ({ default: zhipuAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))

const owner = 'a'.repeat(64)
const authUrl = (provider: string) => `https://${provider}.example/authorize?state=state-123`

beforeEach(() => {
  vi.clearAllMocks(); setAdminSupportContext(null)
  accountsAPI.generateAuthUrl.mockImplementation(async (endpoint: string) => ({ auth_url: authUrl(endpoint), session_id: 'session-1' }))
  accountsAPI.getById.mockResolvedValue({ id: 7, oauth_credential_owner: owner, proxy_id: 3 })
  accountsAPI.applyOAuthCredentials.mockResolvedValue({ id: 7 })
  accountsAPI.clearError.mockResolvedValue({ id: 7 })
  geminiAPI.generateAuthUrl.mockResolvedValue({ auth_url: authUrl('gemini'), session_id: 'session-1', state: 'state-123' })
  antigravityAPI.generateAuthUrl.mockResolvedValue({ auth_url: authUrl('antigravity'), session_id: 'session-1', state: 'state-123' })
  grokAPI.generateAuthUrl.mockResolvedValue({ auth_url: authUrl('grok'), session_id: 'session-1', state: 'state-123' })
  geminiAPI.getCapabilities.mockResolvedValue({ ai_studio_oauth_enabled: false, required_redirect_uris: [] })
  grokAPI.getCapabilities.mockResolvedValue({ password_auth_enabled: false })
})
afterEach(cleanup)

async function completeManual(platform: string, type: 'oauth' | 'setup-token' = 'oauth') {
  const user = userEvent.setup()
  render(<ProviderOAuthSetup platform={platform} type={type} proxyId={3} onCredentials={vi.fn()} onCompleted={vi.fn()} />)
  await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
  await user.type(screen.getByLabelText('Callback URL or authorization code'), 'code-123')
  await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
}

describe('provider OAuth setup contracts', () => {
  it.each([
    { platform: 'anthropic', generate: '/admin/accounts/generate-auth-url', exchange: '/admin/accounts/exchange-code' },
    { platform: 'openai', generate: '/admin/openai/generate-auth-url', exchange: '/admin/openai/exchange-code' },
  ])('uses the existing $platform endpoints and returns structured credentials', async ({ platform, generate, exchange }) => {
    accountsAPI.exchangeCode.mockResolvedValue({ access_token: 'access', refresh_token: 'refresh', email: 'user@example.com' })
    const onCredentials = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform={platform} type="oauth" proxyId={3} onCredentials={onCredentials} onCompleted={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
    expect(accountsAPI.generateAuthUrl).toHaveBeenCalledWith(generate, { proxy_id: 3 })
    await user.type(screen.getByLabelText('Callback URL or authorization code'), 'code-123')
    await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
    await waitFor(() => expect(onCredentials).toHaveBeenCalledWith(expect.objectContaining({ type: 'oauth', credentials: expect.objectContaining({ access_token: 'access', refresh_token: 'refresh' }) })))
    expect(accountsAPI.exchangeCode).toHaveBeenCalledWith(exchange, expect.objectContaining({ session_id: 'session-1', code: 'code-123', proxy_id: 3, ...(platform === 'openai' ? { state: 'state-123' } : {}) }))
  })

  it('uses setup-token endpoints for Anthropic long-lived authorization', async () => {
    accountsAPI.exchangeCode.mockResolvedValue({ access_token: 'setup-token' })
    await completeManual('anthropic', 'setup-token')
    await waitFor(() => expect(accountsAPI.generateAuthUrl).toHaveBeenCalledWith('/admin/accounts/generate-setup-token-url', { proxy_id: 3 }))
    await waitFor(() => expect(accountsAPI.exchangeCode).toHaveBeenCalledWith('/admin/accounts/exchange-setup-token-code', expect.objectContaining({ code: 'code-123' })))
  })

  it.each([
    { platform: 'gemini', api: geminiAPI },
    { platform: 'antigravity', api: antigravityAPI },
    { platform: 'grok', api: grokAPI },
  ])('uses the dedicated $platform OAuth API', async ({ platform, api }) => {
    api.exchangeCode.mockResolvedValue({ access_token: 'access', refresh_token: 'refresh' })
    await completeManual(platform)
    await waitFor(() => expect(api.exchangeCode).toHaveBeenCalledWith(expect.objectContaining({ session_id: 'session-1', code: 'code-123', state: 'state-123', proxy_id: 3 })))
  })

  it('keeps the captured credential owner and merges OAuth credentials on reauthorization', async () => {
    accountsAPI.exchangeCode.mockResolvedValue({ access_token: 'rotated' })
    const onCompleted = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="openai" type="oauth" proxyId={3} account={{ id: 7, oauth_credential_owner: owner, proxy_id: 3 } as never} onCredentials={vi.fn()} onCompleted={onCompleted} />)
    await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
    expect(accountsAPI.generateAuthUrl).toHaveBeenCalledWith('/admin/openai/generate-auth-url', { proxy_id: 3, account_id: 7 })
    await user.type(screen.getByLabelText('Callback URL or authorization code'), 'code-123')
    await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
    await waitFor(() => expect(accountsAPI.applyOAuthCredentials).toHaveBeenCalledWith(7, expect.objectContaining({ expected_owner: owner, type: 'oauth', credentials: expect.objectContaining({ access_token: 'rotated' }) })))
    expect(accountsAPI.clearError).toHaveBeenCalledWith(7)
    expect(onCompleted).toHaveBeenCalled()
  })

  it('rejects a rotated credential owner without applying OAuth credentials', async () => {
    accountsAPI.exchangeCode.mockResolvedValue({ access_token: 'rotated' })
    accountsAPI.getById.mockResolvedValue({ id: 7, oauth_credential_owner: 'b'.repeat(64), proxy_id: 3 })
    const onCompleted = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="openai" type="oauth" proxyId={3} account={{ id: 7, oauth_credential_owner: owner, proxy_id: 3 } as never} onCredentials={vi.fn()} onCompleted={onCompleted} />)
    await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
    await user.type(screen.getByLabelText('Callback URL or authorization code'), 'code-123')
    await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed|reopen/i)
    expect(accountsAPI.applyOAuthCredentials).not.toHaveBeenCalled()
    expect(onCompleted).not.toHaveBeenCalled()
  })

  it('runs OpenAI device-code authorization through the existing start and poll endpoints', async () => {
    accountsAPI.startOpenAIDeviceCode.mockResolvedValue({ session_id: 'device-session', user_code: 'ABCD-EFGH', verification_url: 'https://example.com/device', interval_seconds: 1 })
    accountsAPI.pollOpenAIDeviceCode.mockResolvedValue({ access_token: 'device-access' })
    const onCredentials = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="openai" type="oauth" proxyId={null} onCredentials={onCredentials} onCompleted={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Manual callback' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Authorization method' })).getByRole('button', { name: 'Device code' }))
    await user.click(screen.getByRole('button', { name: 'Start device authorization' }))
    await waitFor(() => expect(onCredentials).toHaveBeenCalledWith(expect.objectContaining({ credentials: expect.objectContaining({ access_token: 'device-access' }) })))
    expect(accountsAPI.startOpenAIDeviceCode).toHaveBeenCalledWith('/admin/openai/device-code/start', {})
    expect(accountsAPI.pollOpenAIDeviceCode).toHaveBeenCalledWith('/admin/openai/device-code/poll', 'device-session')
  })

  it('starts, completes and cleans up native Kimi OAuth without exposing poll credentials', async () => {
    cnOAuth.cnOAuthRequest.mockImplementation(async (_platform: string, action: string) => action === 'start' ? { session_id: 'cn-session', authorize_url: 'https://kimi.example', status: 'ready', expires_at: new Date(Date.now() + 60_000).toISOString(), interval_seconds: 1 } : { session_id: 'cn-session', authorize_url: 'https://kimi.example', status: 'completed', account_id: 42, expires_at: new Date(Date.now() + 60_000).toISOString(), interval_seconds: 1 })
    const onCompleted = vi.fn()
    const user = userEvent.setup()
    const view = render(<ProviderOAuthSetup platform="kimi" type="oauth" proxyId={3} accountInput={{ name: 'Kimi', group_ids: [2] }} onCredentials={vi.fn()} onCompleted={onCompleted} />)
    await user.click(screen.getByRole('button', { name: 'Start authorization' }))
    expect(cnOAuth.cnOAuthRequest).toHaveBeenCalledWith('kimi', 'start', { region: 'cn', proxy_id: 3 })
    await user.click(await screen.findByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(cnOAuth.cnOAuthRequest).toHaveBeenCalledWith('kimi', 'complete', { name: 'Kimi', group_ids: [2], session_id: 'cn-session' }))
    expect(onCompleted).toHaveBeenCalled()
    view.unmount()
    expect(cnOAuth.cnOAuthRequest).not.toHaveBeenCalledWith('kimi', 'cancel', expect.anything())
  })

  it('creates a Zhipu account only after the server link is ready', async () => {
    zhipuAPI.getZhipuOAuthCapabilities.mockResolvedValue({ enabled: true, providers: ['bigmodel'], plan_kinds: ['individual-coding-plan'], supported_plan_kinds: ['individual-coding-plan'] })
    zhipuAPI.startZhipuLink.mockResolvedValue({ session_id: 'z-session', provider: 'bigmodel', authorize_url: 'https://zhipu.example', expires_at: new Date(Date.now() + 60_000).toISOString(), interval_seconds: 1 })
    zhipuAPI.pollZhipuLink.mockResolvedValue({ pending: false, ready: { provider: 'bigmodel', access_token: 'z-access', user: { user_id: 'u1', user_name: 'GLM User' } } })
    zhipuAPI.createZhipuAccountFromLink.mockResolvedValue({ id: 9 })
    const onCompleted = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="zhipu" type="oauth" proxyId={null} accountInput={{ name: 'GLM', group_ids: [4] }} onCredentials={vi.fn()} onCompleted={onCompleted} />)
    await user.click(await screen.findByRole('button', { name: 'Start GLM authorization' }))
    await user.click(await screen.findByRole('button', { name: 'Check now' }))
    await screen.findByText(/Authorized as GLM User/)
    await user.click(screen.getByRole('button', { name: 'Create GLM account' }))
    await waitFor(() => expect(zhipuAPI.createZhipuAccountFromLink).toHaveBeenCalledWith(expect.objectContaining({ session_id: 'z-session', provider: 'bigmodel', access_token: 'z-access', name: 'GLM', group_ids: [4] })))
    expect(onCompleted).toHaveBeenCalled()
  })

  it('blocks manual completion until both a session and callback code exist', async () => {
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="anthropic" type="oauth" proxyId={3} onCredentials={vi.fn()} onCompleted={vi.fn()} />)
    const complete = screen.getByRole('button', { name: 'Complete authorization' })
    expect(complete).toBeDisabled()
    await user.type(screen.getByLabelText('Callback URL or authorization code'), 'code-123')
    expect(complete).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
    expect(complete).toBeEnabled()
    await user.clear(screen.getByLabelText('Callback URL or authorization code'))
    expect(complete).toBeDisabled()
    expect(accountsAPI.exchangeCode).not.toHaveBeenCalled()
  })

  it('preserves the authorization session after an exchange failure and does not deliver credentials', async () => {
    accountsAPI.exchangeCode.mockRejectedValueOnce(new Error('code rejected'))
    const onCredentials = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="anthropic" type="oauth" proxyId={3} onCredentials={onCredentials} onCompleted={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
    await user.type(screen.getByLabelText('Callback URL or authorization code'), 'bad-code')
    await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('code rejected')
    expect(screen.getByLabelText('Authorization URL')).toHaveValue(authUrl('/admin/accounts/generate-auth-url'))
    expect(screen.getByLabelText('Callback URL or authorization code')).toHaveValue('bad-code')
    expect(onCredentials).not.toHaveBeenCalled()
    accountsAPI.exchangeCode.mockResolvedValueOnce({ access_token: 'recovered' })
    await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
    await waitFor(() => expect(onCredentials).toHaveBeenCalledWith(expect.objectContaining({ credentials: expect.objectContaining({ access_token: 'recovered' }) })))
    expect(accountsAPI.generateAuthUrl).toHaveBeenCalledTimes(1)
  })

  it('ignores an exchange that completes after the authorization method was cancelled', async () => {
    const exchange = deferredOAuth()
    accountsAPI.exchangeCode.mockReturnValueOnce(exchange.promise)
    const onCredentials = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="openai" type="oauth" proxyId={3} onCredentials={onCredentials} onCompleted={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
    await user.type(screen.getByLabelText('Callback URL or authorization code'), 'code-123')
    await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
    await user.click(screen.getByRole('button', { name: 'Manual callback' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Authorization method' })).getByRole('button', { name: 'Device code' }))
    expect(screen.getByRole('button', { name: 'Start device authorization' })).toBeInTheDocument()
    await act(async () => { exchange.resolve({ access_token: 'obsolete' }); await Promise.resolve() })
    expect(onCredentials).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start device authorization' })).toBeInTheDocument()
  })

  it('ignores a refresh token that completes after switching authorization method', async () => {
    const refresh = deferredOAuth()
    accountsAPI.refreshOpenAIToken.mockReturnValueOnce(refresh.promise)
    const onCredentials = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="openai" type="oauth" proxyId={3} onCredentials={onCredentials} onCompleted={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Manual callback' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Authorization method' })).getByRole('button', { name: 'Refresh token' }))
    await user.type(screen.getByLabelText('Refresh token'), 'refresh-token')
    await user.click(screen.getByRole('button', { name: 'Validate and authorize' }))
    await user.click(screen.getByRole('button', { name: 'Refresh token' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Authorization method' })).getByRole('button', { name: 'Manual callback' }))
    expect(screen.getByRole('button', { name: 'Generate authorization URL' })).toBeInTheDocument()
    await act(async () => { refresh.resolve({ access_token: 'obsolete-refresh' }); await Promise.resolve() })
    expect(onCredentials).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('does not apply reauthorization credentials after the editor target is cancelled', async () => {
    const detail = deferredOAuth()
    accountsAPI.exchangeCode.mockResolvedValueOnce({ access_token: 'rotated' })
    accountsAPI.getById.mockReturnValueOnce(detail.promise)
    const onCompleted = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="openai" type="oauth" proxyId={3} account={{ id: 7, oauth_credential_owner: owner, proxy_id: 3 } as never} onCredentials={vi.fn()} onCompleted={onCompleted} />)
    await user.click(screen.getByRole('button', { name: 'Generate authorization URL' }))
    await user.type(screen.getByLabelText('Callback URL or authorization code'), 'code-123')
    await user.click(screen.getByRole('button', { name: 'Complete authorization' }))
    await waitFor(() => expect(accountsAPI.getById).toHaveBeenCalledWith(7))
    await user.click(screen.getByRole('button', { name: 'Manual callback' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Authorization method' })).getByRole('button', { name: 'Device code' }))
    await act(async () => { detail.resolve({ id: 7, oauth_credential_owner: owner, proxy_id: 3 }); await Promise.resolve() })
    expect(accountsAPI.applyOAuthCredentials).not.toHaveBeenCalled()
    expect(accountsAPI.clearError).not.toHaveBeenCalled()
    expect(onCompleted).not.toHaveBeenCalled()
  })

  it('keeps a failed GLM account creation retryable without reporting completion', async () => {
    zhipuAPI.getZhipuOAuthCapabilities.mockResolvedValue({ enabled: true, providers: ['bigmodel'], plan_kinds: ['individual-coding-plan'], supported_plan_kinds: ['individual-coding-plan'] })
    zhipuAPI.startZhipuLink.mockResolvedValue({ session_id: 'z-session', provider: 'bigmodel', authorize_url: 'https://zhipu.example', expires_at: new Date(Date.now() + 60_000).toISOString(), interval_seconds: 1 })
    zhipuAPI.pollZhipuLink.mockResolvedValue({ pending: false, ready: { provider: 'bigmodel', access_token: 'z-access', user: { user_id: 'u1', user_name: 'GLM User' } } })
    zhipuAPI.createZhipuAccountFromLink.mockRejectedValueOnce(new Error('create refused'))
    const onCompleted = vi.fn()
    const user = userEvent.setup()
    render(<ProviderOAuthSetup platform="zhipu" type="oauth" proxyId={null} accountInput={{ name: 'GLM', group_ids: [4] }} onCredentials={vi.fn()} onCompleted={onCompleted} />)
    await user.click(await screen.findByRole('button', { name: 'Start GLM authorization' }))
    await user.click(await screen.findByRole('button', { name: 'Check now' }))
    const create = await screen.findByRole('button', { name: 'Create GLM account' })
    await user.click(create)
    expect(await screen.findByRole('alert')).toHaveTextContent('create refused')
    expect(onCompleted).not.toHaveBeenCalled()
    expect(screen.getByText(/Authorized as GLM User/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create GLM account' }))
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1))
    expect(zhipuAPI.createZhipuAccountFromLink).toHaveBeenCalledTimes(2)
    expect(zhipuAPI.createZhipuAccountFromLink.mock.calls[1][0]).toEqual(zhipuAPI.createZhipuAccountFromLink.mock.calls[0][0])
  })
})

function deferredOAuth() {
  let resolve!: (value: object) => void
  const promise = new Promise(res => { resolve = res })
  return { promise, resolve }
}
