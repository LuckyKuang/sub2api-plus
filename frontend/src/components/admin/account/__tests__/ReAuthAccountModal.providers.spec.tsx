import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import ReAuthAccountModal from '../ReAuthAccountModal'

const flow = vi.hoisted(() => ({
  authCode: '',
  oauthState: '',
  projectId: '',
  sessionKey: '',
  refreshToken: '',
  ssoToken: '',
  inputMethod: 'manual' as string,
  reset: vi.fn(),
}))

const api = vi.hoisted(() => ({
  accounts: {
    applyOAuthCredentials: vi.fn(),
    getById: vi.fn(),
    update: vi.fn(),
    clearError: vi.fn(),
    generateAuthUrl: vi.fn(),
    exchangeCode: vi.fn(),
    refreshOpenAIToken: vi.fn(),
    startOpenAIDeviceCode: vi.fn(),
    pollOpenAIDeviceCode: vi.fn(),
  },
  gemini: { generateAuthUrl: vi.fn(), exchangeCode: vi.fn() },
  antigravity: { generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refreshAntigravityToken: vi.fn() },
  grok: { generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refreshGrokToken: vi.fn(), validateSSOToken: vi.fn(), getCapabilities: vi.fn() },
  notices: { showError: vi.fn(), showSuccess: vi.fn() },
}))

vi.mock('@/api/admin', () => ({
  adminAPI: { accounts: api.accounts, gemini: api.gemini, antigravity: api.antigravity, grok: api.grok },
}))
vi.mock('@/stores/app', () => ({
  useAppStore: { getState: () => api.notices },
}))
vi.mock('@/hooks/useClipboard', () => ({
  useClipboard: () => ({ copyToClipboard: vi.fn() }),
}))
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en',
    language: 'en',
    on: vi.fn(),
    off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/account/CNOAuthPanel', () => ({
  default: ({ accountId, onCompleted }: { accountId: number; onCompleted: (id: number) => void }) =>
    <button type="button" onClick={() => onCompleted(accountId)}>Complete domestic OAuth</button>,
}))
vi.mock('@/components/account/OAuthAuthorizationFlow', async () => {
  const React = await import('react')
  return {
    default: function MockFlow(props: Record<string, any>) {
      React.useImperativeHandle(props.ref, () => ({
        get authCode() { return flow.authCode },
        get oauthState() { return flow.oauthState },
        get projectId() { return flow.projectId },
        get sessionKey() { return flow.sessionKey },
        get inputMethod() { return flow.inputMethod },
        reset: flow.reset,
      }), [])
      const button = (testId: string, click: () => void) => React.createElement('button', { type: 'button', 'data-testid': testId, onClick: click }, testId)
      return React.createElement('div', null,
        button('flow-sync', () => props.onAuthCodeChange?.(flow.authCode)),
        button('flow-method', () => props.onUpdateInputMethod?.()),
        button('flow-generate', () => props.onGenerateUrl?.()),
        button('flow-device', () => props.onStartDeviceCode?.()),
        button('flow-cookie', () => props.onCookieAuth?.(flow.sessionKey)),
        button('flow-refresh', () => props.onValidateRefreshToken?.(flow.refreshToken)),
        button('flow-sso', () => props.onImportSso?.(flow.ssoToken)),
        React.createElement('div', { 'data-testid': 'flow-error' }, props.error || ''),
      )
    },
  }
})

const owner = 'a'.repeat(64)
const tokenInfo = { access_token: 'access-token', refresh_token: 'refresh-token', expires_at: 1999999999, email: 'user@example.com', name: 'User', org_uuid: 'org-1', account_uuid: 'acct-1', email_address: 'user@example.com' }
function account(platform: string, overrides: Partial<Account> = {}): Account {
  return { id: 42, name: 'Account', platform, type: 'oauth', status: 'active', oauth_credential_owner: owner, credentials: {}, proxy_id: 7, ...overrides } as Account
}
async function openModal(value: Account, onReauthorized = vi.fn(), onClose = vi.fn()) {
  const view = render(<ReAuthAccountModal show={false} account={value} onReauthorized={onReauthorized} onClose={onClose} />)
  view.rerender(<ReAuthAccountModal show account={value} onReauthorized={onReauthorized} onClose={onClose} />)
  await act(async () => {})
  return { onReauthorized, onClose, ...view }
}
function completeButton() { return screen.getByRole('button', { name: /admin\.accounts\.oauth\.(completeAuth|verifying)/ }) }
function setFlow(patch: Partial<typeof flow>) {
  Object.assign(flow, patch)
  fireEvent.click(screen.getByTestId('flow-sync'))
  fireEvent.click(screen.getByTestId('flow-method'))
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(flow, { authCode: '', oauthState: '', projectId: '', sessionKey: '', refreshToken: '', ssoToken: '', inputMethod: 'manual' })
  api.accounts.applyOAuthCredentials.mockImplementation(async (_id: number, payload: any) => ({ ...account('openai'), ...payload }))
  api.accounts.update.mockResolvedValue(account('gemini'))
  api.accounts.clearError.mockResolvedValue(account('gemini'))
  api.accounts.getById.mockResolvedValue(account('openai'))
  api.grok.getCapabilities.mockResolvedValue({ password_auth_enabled: true })
})

describe('ReAuthAccountModal provider exchanges', () => {
  // Success: both Google providers merge with the credential owner and return
  // the updated account. Forbidden: generic updates and separate error clearing.
  it.each(['gemini', 'antigravity'])('merges %s code credentials with the expected owner', async platform => {
    const updated = account(platform)
    api[platform as 'gemini' | 'antigravity'].generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/?state=state', session_id: 'session', state: 'state' })
    api[platform as 'gemini' | 'antigravity'].exchangeCode.mockResolvedValueOnce({ access_token: 'new-access', refresh_token: 'new-refresh', project_id: 'new-project' })
    api.accounts.applyOAuthCredentials.mockResolvedValueOnce(updated)
    const modal = await openModal(account(platform))
    setFlow({ authCode: 'code', oauthState: 'state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledWith(42, {
      expected_owner: owner, type: 'oauth',
      credentials: expect.objectContaining({ access_token: 'new-access', refresh_token: 'new-refresh', project_id: 'new-project' }),
    }))
    expect(api.accounts.update).not.toHaveBeenCalled()
    expect(api.accounts.clearError).not.toHaveBeenCalled()
    expect(modal.onReauthorized).toHaveBeenCalledExactlyOnceWith(updated)
  })

  // Success/failure/disposal: completion reloads the account, but a failed or
  // obsolete reload must not emit a successful reauthorization or close.
  it('reloads domestic OAuth completion and rejects failed or obsolete reloads', async () => {
    const updated = account('kimi')
    api.accounts.getById.mockResolvedValueOnce(updated)
    const success = await openModal(updated)
    fireEvent.click(screen.getByText('Complete domestic OAuth'))
    await waitFor(() => expect(success.onReauthorized).toHaveBeenCalledExactlyOnceWith(updated))
    expect(api.accounts.getById).toHaveBeenCalledWith(42)
    expect(success.onClose).toHaveBeenCalledOnce()
    success.unmount()

    api.accounts.getById.mockRejectedValueOnce(new Error('reload failed'))
    const failed = await openModal(account('deepseek'))
    fireEvent.click(screen.getByText('Complete domestic OAuth'))
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('admin.accounts.oauth.domestic.reload'))
    expect(failed.onReauthorized).not.toHaveBeenCalled()
    expect(failed.onClose).not.toHaveBeenCalled()
    failed.unmount()

    let resolve!: (value: Account) => void
    api.accounts.getById.mockReturnValueOnce(new Promise<Account>(done => { resolve = done }))
    const stale = await openModal(updated)
    fireEvent.click(screen.getByText('Complete domestic OAuth'))
    await waitFor(() => expect(api.accounts.getById).toHaveBeenCalledTimes(3))
    stale.rerender(<ReAuthAccountModal show={false} account={updated} onReauthorized={stale.onReauthorized} onClose={stale.onClose} />)
    await act(async () => { resolve(updated) })
    expect(stale.onReauthorized).not.toHaveBeenCalled()
    expect(stale.onClose).not.toHaveBeenCalled()
  })

  it('exchanges OpenAI manual codes and applies credentials with the expected owner', async () => {
    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=generated-state', session_id: 'openai-session' })
    api.accounts.exchangeCode.mockResolvedValueOnce(tokenInfo)
    const modal = await openModal(account('openai'))
    setFlow({ authCode: ' authorization-code ', oauthState: 'flow-state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.accounts.generateAuthUrl).toHaveBeenCalledWith('/admin/openai/generate-auth-url', { proxy_id: 7, account_id: 42 }))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1))
    expect(api.accounts.exchangeCode).toHaveBeenCalledWith('/admin/openai/exchange-code', { session_id: 'openai-session', code: 'authorization-code', state: 'flow-state', proxy_id: 7 })
    expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledWith(42, {
      expected_owner: owner,
      type: 'oauth',
      credentials: { access_token: 'access-token', expires_at: 1999999999, refresh_token: 'refresh-token', email: 'user@example.com' },
      extra: { email: 'user@example.com', name: 'User' },
    })
    expect(api.notices.showSuccess).toHaveBeenCalledWith('admin.accounts.reAuthorizedSuccess')
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)
    expect(modal.onClose).toHaveBeenCalledTimes(1)
  })

  it('rejects OpenAI exchange without state and exposes apply failures without completing', async () => {
    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize', session_id: 'openai-session' })
    const modal = await openModal(account('openai'))
    setFlow({ authCode: 'authorization-code', oauthState: '' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('admin.accounts.oauth.authFailed'))
    expect(api.accounts.exchangeCode).not.toHaveBeenCalled()
    expect(modal.onReauthorized).not.toHaveBeenCalled()

    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=state-2', session_id: 'openai-session-2' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    api.accounts.exchangeCode.mockResolvedValueOnce(tokenInfo)
    api.accounts.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'owner replaced' } } })
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.notices.showError).toHaveBeenLastCalledWith('owner replaced'))
    expect(modal.onReauthorized).not.toHaveBeenCalled()
    expect(api.accounts.clearError).not.toHaveBeenCalled()
  })

  it('runs the OpenAI device-code flow and applies the polled token', async () => {
    api.accounts.startOpenAIDeviceCode.mockResolvedValueOnce({ session_id: 'device-session', user_code: 'CODE-1', verification_url: 'https://login.example/device', interval_seconds: 1 })
    api.accounts.pollOpenAIDeviceCode.mockResolvedValueOnce(tokenInfo)
    const modal = await openModal(account('openai'))
    fireEvent.click(screen.getByTestId('flow-device'))
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1))
    expect(api.accounts.startOpenAIDeviceCode).toHaveBeenCalledWith('/admin/openai/device-code/start', { proxy_id: 7 })
    expect(api.accounts.pollOpenAIDeviceCode).toHaveBeenCalledWith('/admin/openai/device-code/poll', 'device-session')
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)
    expect(api.notices.showSuccess).toHaveBeenCalledWith('admin.accounts.reAuthorizedSuccess')
  })

  it('reports OpenAI device start failure and stops without applying credentials', async () => {
    api.accounts.startOpenAIDeviceCode.mockRejectedValueOnce({ response: { data: { detail: 'device disabled' } } })
    const modal = await openModal(account('openai'))
    fireEvent.click(screen.getByTestId('flow-device'))
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('device disabled'))
    expect(api.accounts.pollOpenAIDeviceCode).not.toHaveBeenCalled()
    expect(api.accounts.applyOAuthCredentials).not.toHaveBeenCalled()
    expect(modal.onReauthorized).not.toHaveBeenCalled()
  })

  it('applies an OpenAI refresh token and reports missing or rejected refresh tokens', async () => {
    api.accounts.refreshOpenAIToken.mockResolvedValueOnce(tokenInfo)
    const modal = await openModal(account('openai'))
    setFlow({ refreshToken: 'replacement-rt\nignored', inputMethod: 'refresh_token' })
    expect(screen.queryByRole('button', { name: /completeAuth/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('flow-refresh'))
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1))
    expect(api.accounts.refreshOpenAIToken).toHaveBeenCalledWith('replacement-rt', 7, '/admin/openai/refresh-token', undefined)
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)

    api.accounts.refreshOpenAIToken.mockRejectedValueOnce({ response: { data: { message: 'rt expired' } } })
    fireEvent.click(screen.getByTestId('flow-refresh'))
    await waitFor(() => expect(api.notices.showError).toHaveBeenLastCalledWith('rt expired'))
    expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1)

    setFlow({ refreshToken: '   ' })
    fireEvent.click(screen.getByTestId('flow-refresh'))
    expect(api.accounts.refreshOpenAIToken).toHaveBeenCalledTimes(2)
  })

  it('exchanges Gemini codes and applies credentials through the merging endpoint', async () => {
    api.gemini.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=gem-state', session_id: 'gemini-session', state: 'gem-state' })
    api.gemini.exchangeCode.mockResolvedValueOnce({ ...tokenInfo, project_id: 'proj-1', oauth_type: 'google_one', tier_id: 'tier-1' })
    const modal = await openModal(account('gemini', { credentials: { oauth_type: 'google_one', tier_id: 'tier-1' } }))
    setFlow({ authCode: 'gem-code', oauthState: '' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.gemini.generateAuthUrl).toHaveBeenCalledWith({ proxy_id: 7, oauth_type: 'google_one', tier_id: 'tier-1' }))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledWith(42, {
      expected_owner: owner,
      type: 'oauth',
      credentials: expect.objectContaining({ access_token: 'access-token', project_id: 'proj-1' }),
    }))
    expect(api.accounts.update).not.toHaveBeenCalled()
    expect(api.accounts.clearError).not.toHaveBeenCalled()
    expect(api.gemini.exchangeCode).toHaveBeenCalledWith({ session_id: 'gemini-session', state: 'gem-state', code: 'gem-code', proxy_id: 7, oauth_type: 'google_one', tier_id: 'tier-1' })
    expect(api.notices.showSuccess).toHaveBeenCalledWith('admin.accounts.reAuthorizedSuccess')
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)

    api.gemini.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=gem-state-2', session_id: 'gemini-session-2', state: 'gem-state-2' })
    api.gemini.exchangeCode.mockResolvedValueOnce({ access_token: 'new-token' })
    api.accounts.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'update refused' } } })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.notices.showError).toHaveBeenLastCalledWith('update refused'))
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)
  })

  it('exchanges Antigravity codes and validates Antigravity refresh tokens', async () => {
    api.antigravity.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=ag-state', session_id: 'ag-session', state: 'ag-state' })
    api.antigravity.exchangeCode.mockResolvedValueOnce({ ...tokenInfo, project_id: 'ag-proj' })
    const modal = await openModal(account('antigravity'))
    setFlow({ authCode: 'ag-code', oauthState: 'flow-ag-state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.antigravity.generateAuthUrl).toHaveBeenCalledWith({ proxy_id: 7 }))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledWith(42, {
      expected_owner: owner,
      type: 'oauth',
      credentials: expect.objectContaining({ access_token: 'access-token', project_id: 'ag-proj' }),
    }))
    expect(api.accounts.update).not.toHaveBeenCalled()
    expect(api.accounts.clearError).not.toHaveBeenCalled()
    expect(api.antigravity.exchangeCode).toHaveBeenCalledWith({ session_id: 'ag-session', state: 'flow-ag-state', code: 'ag-code', proxy_id: 7 })
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)

    api.antigravity.refreshAntigravityToken.mockResolvedValueOnce({ ...tokenInfo, refresh_token: '' })
    setFlow({ refreshToken: 'ag-refresh', inputMethod: 'refresh_token' })
    fireEvent.click(screen.getByTestId('flow-refresh'))
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(2))
    expect(api.antigravity.refreshAntigravityToken).toHaveBeenCalledWith('ag-refresh', 7)
    expect(api.accounts.applyOAuthCredentials).toHaveBeenLastCalledWith(42, {
      expected_owner: owner,
      type: 'oauth',
      credentials: expect.objectContaining({ access_token: 'access-token', refresh_token: 'ag-refresh' }),
    })

    api.antigravity.refreshAntigravityToken.mockRejectedValueOnce({ response: { data: { message: 'ag rt failed' } } })
    fireEvent.click(screen.getByTestId('flow-refresh'))
    await waitFor(() => expect(screen.getByTestId('flow-error')).toHaveTextContent('admin.accounts.oauth.antigravity.failedToValidateRT'))
    expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(2)
    expect(modal.onReauthorized).toHaveBeenCalledTimes(2)
    expect(api.notices.showError).not.toHaveBeenCalled()
  })

  it('clears Antigravity identity fields the code exchange did not return', async () => {
    api.antigravity.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=ag-state', session_id: 'ag-session', state: 'ag-state' })
    api.antigravity.exchangeCode.mockResolvedValueOnce({ access_token: 'new-access', refresh_token: 'new-refresh' })
    const modal = await openModal(account('antigravity'))
    setFlow({ authCode: 'ag-code', oauthState: '' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledWith(42, {
      expected_owner: owner,
      type: 'oauth',
      credentials: expect.objectContaining({ project_id: '', email: '', plan_type: '' }),
    }))
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)
  })

  it('exchanges Claude oauth and setup-token codes and updates credentials', async () => {
    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize', session_id: 'claude-session' })
    api.accounts.exchangeCode.mockResolvedValueOnce(tokenInfo)
    api.accounts.applyOAuthCredentials.mockResolvedValueOnce(account('anthropic'))
    const modal = await openModal(account('anthropic'))
    setFlow({ authCode: 'claude-code', inputMethod: 'manual' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.accounts.generateAuthUrl).toHaveBeenCalledWith('/admin/accounts/generate-auth-url', { proxy_id: 7 }))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1))
    expect(api.accounts.exchangeCode).toHaveBeenCalledWith('/admin/accounts/exchange-code', { session_id: 'claude-session', code: 'claude-code', proxy_id: 7 })
    expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledWith(42, {
      expected_owner: owner,
      type: 'oauth',
      credentials: expect.objectContaining({ access_token: 'access-token' }),
      extra: { org_uuid: 'org-1', account_uuid: 'acct-1', email_address: 'user@example.com' },
    })
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)

    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize', session_id: 'setup-session' })
    api.accounts.exchangeCode.mockResolvedValueOnce(tokenInfo)
    api.accounts.applyOAuthCredentials.mockResolvedValueOnce(account('anthropic', { type: 'setup-token' }))
    fireEvent.click(screen.getByDisplayValue('setup-token'))
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.accounts.generateAuthUrl).toHaveBeenLastCalledWith('/admin/accounts/generate-setup-token-url', { proxy_id: 7 }))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(2))
    expect(api.accounts.exchangeCode).toHaveBeenLastCalledWith('/admin/accounts/exchange-setup-token-code', { session_id: 'setup-session', code: 'claude-code', proxy_id: 7 })
    expect(api.accounts.applyOAuthCredentials).toHaveBeenLastCalledWith(42, expect.objectContaining({ type: 'setup-token' }))
  })

  it('authenticates Claude cookies and surfaces exchange failures without completion', async () => {
    api.accounts.exchangeCode.mockResolvedValueOnce(tokenInfo)
    api.accounts.applyOAuthCredentials.mockResolvedValueOnce(account('anthropic'))
    const modal = await openModal(account('anthropic'))
    setFlow({ sessionKey: ' cookie-session ', inputMethod: 'cookie' })
    expect(screen.queryByRole('button', { name: /completeAuth/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('flow-cookie'))
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1))
    expect(api.accounts.exchangeCode).toHaveBeenCalledWith('/admin/accounts/cookie-auth', { session_id: '', code: 'cookie-session', proxy_id: 7 })
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)

    api.accounts.exchangeCode.mockRejectedValueOnce({ response: { data: { detail: 'cookie refused' } } })
    fireEvent.click(screen.getByTestId('flow-cookie'))
    await waitFor(() => expect(screen.getByTestId('flow-error')).toHaveTextContent('cookie refused'))
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)
    expect(api.notices.showSuccess).toHaveBeenCalledTimes(1)
    modal.unmount()

    const openai = await openModal(account('openai'))
    await act(async () => {})
    fireEvent.click(screen.getByTestId('flow-cookie'))
    expect(api.accounts.exchangeCode).toHaveBeenCalledTimes(2)
    expect(openai.onReauthorized).not.toHaveBeenCalled()
  })

  it('exchanges Grok manual codes and rejects blank Grok secrets', async () => {
    api.grok.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=grok-state', session_id: 'grok-session', state: 'grok-state' })
    api.grok.exchangeCode.mockResolvedValueOnce(tokenInfo)
    const modal = await openModal(account('grok'))
    setFlow({ authCode: 'grok-code', oauthState: 'grok-flow-state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.grok.generateAuthUrl).toHaveBeenCalledWith({ proxy_id: 7 }))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1))
    expect(api.grok.exchangeCode).toHaveBeenCalledWith({ session_id: 'grok-session', state: 'grok-flow-state', code: 'grok-code', proxy_id: 7 })
    expect(modal.onReauthorized).toHaveBeenCalledTimes(1)

    setFlow({ refreshToken: '   ', inputMethod: 'refresh_token' })
    fireEvent.click(screen.getByTestId('flow-refresh'))
    expect(api.grok.refreshGrokToken).not.toHaveBeenCalled()
    expect(screen.getByText('admin.accounts.oauth.grok.pleaseEnterRefreshToken')).toBeVisible()

    setFlow({ ssoToken: '  ', inputMethod: 'sso_cookie' })
    fireEvent.click(screen.getByTestId('flow-sso'))
    expect(api.grok.validateSSOToken).not.toHaveBeenCalled()
    expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(1)
  })

  it('keeps failed or cancelled exchanges open without clearing errors or emitting completion', async () => {
    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=generated-state', session_id: 'openai-session' })
    api.accounts.exchangeCode.mockResolvedValueOnce(tokenInfo)
    api.accounts.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'owner replaced' } } })
    const openai = await openModal(account('openai'))
    setFlow({ authCode: ' authorization-code ', oauthState: 'flow-state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.notices.showError).toHaveBeenLastCalledWith('owner replaced'))
    expect(api.accounts.clearError).not.toHaveBeenCalled()
    expect(openai.onClose).not.toHaveBeenCalled()
    expect(openai.onReauthorized).not.toHaveBeenCalled()
    expect(completeButton()).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(openai.onClose).toHaveBeenCalledTimes(1)
    openai.unmount()

    api.gemini.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=gem-state', session_id: 'gemini-session', state: 'gem-state' })
    const gemini = await openModal(account('gemini'))
    setFlow({ authCode: ' authorization-code ', oauthState: 'flow-state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    api.gemini.exchangeCode.mockResolvedValueOnce(null)
    const geminiApplyCalls = api.accounts.applyOAuthCredentials.mock.calls.length
    fireEvent.click(completeButton())
    await act(async () => {})
    expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(geminiApplyCalls)
    expect(gemini.onReauthorized).not.toHaveBeenCalled()
    expect(gemini.onClose).not.toHaveBeenCalled()
    gemini.unmount()
  })

  it('generates provider URLs with saved proxy, project, tier, and method and resets on hide', async () => {
    flow.projectId = 'project'
    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize', session_id: 'openai-session' })
    const openai = await openModal(account('openai'))
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.accounts.generateAuthUrl).toHaveBeenCalledWith('/admin/openai/generate-auth-url', { proxy_id: 7, account_id: 42 }))
    openai.unmount()

    api.gemini.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=gem-state', session_id: 'gemini-session', state: 'gem-state' })
    const geminiAccount = account('gemini', { credentials: { oauth_type: 'code_assist', tier_id: 'gcp_standard' } })
    const gemini = await openModal(geminiAccount)
    setFlow({ authCode: 'code', oauthState: 'state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.gemini.generateAuthUrl).toHaveBeenCalledWith({ proxy_id: 7, project_id: 'project', oauth_type: 'code_assist', tier_id: 'gcp_standard' }))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    gemini.rerender(<ReAuthAccountModal show={false} account={geminiAccount} onReauthorized={gemini.onReauthorized} onClose={gemini.onClose} />)
    await act(async () => {})
    gemini.rerender(<ReAuthAccountModal show account={geminiAccount} onReauthorized={gemini.onReauthorized} onClose={gemini.onClose} />)
    await act(async () => {})
    expect(completeButton()).toBeDisabled()
    gemini.unmount()

    api.gemini.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=gem-state-2', session_id: 'gemini-session-2', state: 'gem-state-2' })
    const googleOne = await openModal(account('gemini', { credentials: { oauth_type: 'google_one' } }))
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.gemini.generateAuthUrl).toHaveBeenLastCalledWith({ proxy_id: 7, oauth_type: 'google_one' }))
    googleOne.unmount()

    api.antigravity.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=ag-state', session_id: 'ag-session', state: 'ag-state' })
    const antigravity = await openModal(account('antigravity'))
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.antigravity.generateAuthUrl).toHaveBeenCalledWith({ proxy_id: 7 }))
    antigravity.unmount()

    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize', session_id: 'claude-session' })
    const claudeAccount = account('anthropic')
    const claude = await openModal(claudeAccount)
    fireEvent.click(screen.getByDisplayValue('setup-token'))
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.accounts.generateAuthUrl).toHaveBeenLastCalledWith('/admin/accounts/generate-setup-token-url', { proxy_id: 7 }))
    claude.rerender(<ReAuthAccountModal show={false} account={claudeAccount} onReauthorized={claude.onReauthorized} onClose={claude.onClose} />)
    await act(async () => {})
    claude.rerender(<ReAuthAccountModal show account={claudeAccount} onReauthorized={claude.onReauthorized} onClose={claude.onClose} />)
    await act(async () => {})
    api.accounts.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize', session_id: 'claude-session-2' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(api.accounts.generateAuthUrl).toHaveBeenLastCalledWith('/admin/accounts/generate-auth-url', { proxy_id: 7 }))
    claude.unmount()
  })

  it('guards incomplete exchange state and reports Gemini, Antigravity, and cookie failures', async () => {
    api.gemini.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize', session_id: 'gemini-session' })
    const gemini = await openModal(account('gemini'))
    setFlow({ authCode: 'code', oauthState: '' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    fireEvent.click(completeButton())
    await act(async () => {})
    expect(api.gemini.exchangeCode).not.toHaveBeenCalled()
    gemini.unmount()

    api.antigravity.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=ag-state', session_id: 'ag-session', state: 'ag-state' })
    const antigravity = await openModal(account('antigravity'))
    setFlow({ authCode: 'code', oauthState: 'state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    api.antigravity.exchangeCode.mockResolvedValueOnce(null)
    const antigravityApplyCalls = api.accounts.applyOAuthCredentials.mock.calls.length
    fireEvent.click(completeButton())
    await act(async () => {})
    expect(api.accounts.applyOAuthCredentials).toHaveBeenCalledTimes(antigravityApplyCalls)
    api.antigravity.exchangeCode.mockResolvedValueOnce({ ...tokenInfo, project_id: 'ag-proj' })
    api.accounts.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'antigravity write refused' } } })
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('antigravity write refused'))
    expect(antigravity.onReauthorized).not.toHaveBeenCalled()
    antigravity.unmount()

    const geminiFail = await openModal(account('gemini'))
    api.gemini.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://login.example/authorize?state=gem-state-2', session_id: 'gemini-session-2', state: 'gem-state-2' })
    setFlow({ authCode: 'code', oauthState: 'state' })
    fireEvent.click(screen.getByTestId('flow-generate'))
    await waitFor(() => expect(completeButton()).toBeEnabled())
    api.gemini.exchangeCode.mockResolvedValue({ ...tokenInfo, project_id: 'proj-1' })
    api.accounts.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'gemini write refused' } } })
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('gemini write refused'))
    api.accounts.applyOAuthCredentials.mockRejectedValueOnce({})
    fireEvent.click(completeButton())
    await waitFor(() => expect(api.notices.showError).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed'))
    geminiFail.unmount()

    const cookieFail = await openModal(account('anthropic'))
    api.accounts.exchangeCode.mockResolvedValueOnce(tokenInfo)
    api.accounts.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'cookie write refused' } } })
    setFlow({ sessionKey: 'cookie-session', inputMethod: 'cookie' })
    fireEvent.click(screen.getByTestId('flow-cookie'))
    await waitFor(() => expect(screen.getByTestId('flow-error')).toHaveTextContent('cookie write refused'))
    expect(cookieFail.onReauthorized).not.toHaveBeenCalled()
    cookieFail.unmount()
  })
})
