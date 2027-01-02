import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicSettings, User } from '@/types'
import { apiClient } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { ToastProvider } from '@/components/common/Toast'
import { deferred, renderWithLocale } from './helpers'
import { PendingOAuthPage, type PendingOAuthPageProps } from '../components/PendingOAuthPage'

const mocks = vi.hoisted(() => ({ exchange: vi.fn(), currentUser: vi.fn(), settings: vi.fn(), prepare: vi.fn(), navigate: vi.fn(), assign: vi.fn() }))
vi.mock('@/components/common', async () => import('@/components/common/primitives'))
vi.mock('react-router-dom', async original => ({ ...await original<typeof import('react-router-dom')>(), useNavigate: () => mocks.navigate }))
vi.mock('@/api/auth', async original => ({
  ...await original<typeof import('@/api/auth')>(),
  exchangePendingOAuthCompletion: mocks.exchange,
  getCurrentUser: mocks.currentUser,
  getPublicSettings: mocks.settings,
  prepareOAuthBindAccessTokenCookie: mocks.prepare,
}))

type Provider = PendingOAuthPageProps['provider']
const user = { id: 1, email: 'person@example.test', username: 'person', role: 'user' } as User
const tokens = { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer' }
const settings = { email_verify_enabled: false, invitation_code_enabled: false, turnstile_enabled: false } as PublicSettings
const paths: Record<Provider, string> = { linuxdo: '/auth/linuxdo/callback', oidc: '/auth/oidc/callback', wechat: '/auth/wechat/callback', dingtalk: '/auth/dingtalk/callback' }

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(window, 'location', { configurable: true, writable: true, value: { ...window.location, hash: '', assign: mocks.assign } })
  mocks.currentUser.mockResolvedValue({ data: user })
  mocks.settings.mockResolvedValue(settings)
  mocks.prepare.mockResolvedValue(undefined)
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  useAuthStore.getState().clearAuth()
  useAuthStore.getState().setPendingAuthSession(null)
  useAppStore.getState().clearAllToasts()
  useAppStore.getState().clearPublicSettingsCache()
})

async function renderPending(provider: Provider = 'linuxdo', query = '') {
  const view = await renderWithLocale(<ToastProvider><PendingOAuthPage provider={provider} /></ToastProvider>, `${paths[provider]}${query}`)
  await waitFor(() => expect(mocks.exchange).toHaveBeenCalledTimes(1))
  return view
}

async function choice(provider: Provider = 'linuxdo') {
  mocks.exchange.mockResolvedValue({ step: 'choose_account_action_required', redirect: '/dashboard', email: 'person@example.test' })
  const view = await renderPending(provider)
  await screen.findByRole('button', { name: 'Complete Registration' })
  return view
}

function createSubmit() { return screen.getByTestId('linuxdo-create-account-submit') }
function bindSubmit() { return screen.getByRole('button', { name: 'Bind existing account' }) }
function submitForm(control: HTMLElement) { fireEvent.submit(control.closest('form')!) }
async function enterBindPassword(value = 'secret-123') { fireEvent.change(await screen.findByLabelText('Password'), { target: { value } }) }
function callbackStorage() { return { local: { ...localStorage }, session: { ...sessionStorage } } }

describe('PendingOAuthPage requirement scenarios', () => {
  it('reports a failed exchange, clears stale pending state, and exposes no account action', async () => {
    useAuthStore.getState().setPendingAuthSession({ token: '', token_field: 'pending_oauth_token', provider: 'linuxdo' })
    mocks.exchange.mockRejectedValue({ response: { data: { message: 'Pending session expired' } } })
    await renderWithLocale(<PendingOAuthPage provider="linuxdo" />, paths.linuxdo)
    await waitFor(() => expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'Pending session expired' }]))
    expect(useAuthStore.getState().pendingAuthSession).toBeNull()
    expect(screen.queryByRole('button', { name: 'Complete Registration' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Bind existing account' })).toBeNull()
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('treats a completion without a token as bind success and returns to profile', async () => {
    mocks.exchange.mockResolvedValue({})
    await renderPending()
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/profile', { replace: true }))
    expect(useAuthStore.getState().pendingAuthSession).toBeNull()
    expect(useAuthStore.getState().token).toBeNull()
    expect(useAppStore.getState().toasts).toMatchObject([{ type: 'success', message: expect.stringMatching(/Account linked successfully|账号绑定成功/) }])
  })

  it('establishes a successful login, clears pending/referral state, and replaces a safe redirect', async () => {
    sessionStorage.setItem('oauth_aff_code', 'AFF')
    mocks.exchange.mockResolvedValue({ ...tokens, redirect: '/dashboard/safe' })
    await renderPending()
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(useAuthStore.getState().user).toEqual(user)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(useAuthStore.getState().pendingAuthSession).toBeNull()
    expect(sessionStorage.getItem('oauth_aff_code')).toBeNull()
    expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/dashboard/safe', { replace: true })
  })

  it('sanitizes an unsafe successful redirect before navigation', async () => {
    mocks.exchange.mockResolvedValue({ ...tokens, redirect: '//evil.example/steal' })
    await renderPending()
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/dashboard', { replace: true }))
  })

  it('offers create and bind choices for a non-WeChat provider', async () => {
    await choice()
    expect(screen.getByRole('button', { name: 'Complete Registration' })).toBeEnabled()
    expect(bindSubmit()).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Bind the current account' })).toBeNull()
    expect(useAuthStore.getState().pendingAuthSession).toMatchObject({ provider: 'linuxdo', token: '', redirect: '/dashboard' })
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('keeps a pending-session result recoverable without navigating or authenticating', async () => {
    mocks.exchange.mockResolvedValue({ auth_result: 'pending_session', redirect: '/dashboard' })
    await renderPending()
    expect(useAuthStore.getState().pendingAuthSession).toMatchObject({ provider: 'linuxdo', redirect: '/dashboard' })
    expect(screen.queryByRole('button', { name: 'Complete Registration' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Bind existing account' })).toBeNull()
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it.each(['linuxdo', 'oidc', 'wechat', 'dingtalk'] as const)('completes %s invitation registration through its provider endpoint', async provider => {
    mocks.exchange.mockResolvedValue({ error: 'invitation_required', redirect: '/dashboard', resolved_email: 'person@example.test' })
    await renderPending(provider)
    fireEvent.change(await screen.findByLabelText(/Invitation Code/), { target: { value: ' INVITE123 ' } })
    vi.mocked(apiClient.post).mockResolvedValue({ data: tokens })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Complete Registration' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(apiClient.post).toHaveBeenCalledExactlyOnceWith(`/auth/oauth/${provider}/complete-registration`, {
      invitation_code: 'INVITE123', adopt_display_name: false, adopt_avatar: false,
    })
    expect(mocks.navigate).toHaveBeenCalledWith('/dashboard', { replace: true })
  })

  it('does not submit an empty invitation', async () => {
    mocks.exchange.mockResolvedValue({ error: 'invitation_required' })
    await renderPending()
    submitForm(await screen.findByRole('button', { name: 'Complete Registration' }))
    expect(apiClient.post).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('ignores duplicate invitation submits while registration is pending', async () => {
    mocks.exchange.mockResolvedValue({ error: 'invitation_required' })
    await renderPending()
    fireEvent.change(await screen.findByLabelText(/Invitation Code/), { target: { value: 'INVITE' } })
    const pending = deferred<{ data: typeof tokens }>()
    vi.mocked(apiClient.post).mockReturnValue(pending.promise)
    const submit = screen.getByRole('button', { name: 'Complete Registration' })
    submitForm(submit)
    submitForm(submit)
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    expect(submit).toBeDisabled()
    await act(async () => pending.resolve({ data: tokens }))
  })

  it('uses the legacy pending token and affiliate code instead of exchanging the fragment', async () => {
    window.location.hash = '#error=invitation_required&pending_oauth_token=legacy-token&redirect=%2Fdashboard'
    sessionStorage.setItem('oauth_aff_code', 'AFF')
    vi.mocked(apiClient.post).mockResolvedValue({ data: tokens })
    await renderWithLocale(<PendingOAuthPage provider="linuxdo" />, paths.linuxdo)
    expect(mocks.exchange).not.toHaveBeenCalled()
    fireEvent.change(await screen.findByLabelText(/Invitation Code/), { target: { value: 'INVITE' } })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Complete Registration' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(apiClient.post).toHaveBeenCalledExactlyOnceWith('/auth/oauth/linuxdo/complete-registration', {
      pending_oauth_token: 'legacy-token', invitation_code: 'INVITE', aff_code: 'AFF', adopt_display_name: false, adopt_avatar: false,
    })
  })

  it('creates an account with the resolved email and no optional verification or captcha fields', async () => {
    mocks.exchange.mockResolvedValue({ step: 'create_account_required', pending_email: 'person@example.test', redirect: '/dashboard' })
    await renderPending()
    expect(await screen.findByTestId('linuxdo-create-account-email')).toHaveValue('person@example.test')
    expect(screen.queryByTestId('linuxdo-create-account-verify-code')).toBeNull()
    fireEvent.change(await screen.findByTestId('linuxdo-create-account-password'), { target: { value: 'secret-123' } })
    vi.mocked(apiClient.post).mockResolvedValue({ data: tokens })
    await userEvent.setup().click(createSubmit())
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(apiClient.post).toHaveBeenCalledExactlyOnceWith('/auth/oauth/pending/create-account', {
      email: 'person@example.test', password: 'secret-123', verify_code: undefined, invitation_code: undefined,
      adopt_display_name: false, adopt_avatar: false,
    })
  })

  it('returns an existing-email creation result to the account chooser instead of forcing bind mode', async () => {
    mocks.exchange.mockResolvedValue({ step: 'create_account_required', pending_email: 'person@example.test' })
    await renderPending()
    fireEvent.change(await screen.findByTestId('linuxdo-create-account-password'), { target: { value: 'secret-123' } })
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { step: 'choose_account_action_required', existing_account_email: 'person@example.test' } })
    await userEvent.setup().click(createSubmit())
    expect(await screen.findByRole('button', { name: 'Complete Registration' })).toBeEnabled()
    expect(bindSubmit()).toBeEnabled()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('keeps the create-account draft after failure and does not exchange again', async () => {
    mocks.exchange.mockResolvedValue({ step: 'create_account_required', pending_email: 'person@example.test' })
    await renderPending()
    const password = await screen.findByTestId('linuxdo-create-account-password')
    fireEvent.change(password, { target: { value: 'secret-123' } })
    vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('Registration refused'))
    await userEvent.setup().click(createSubmit())
    // legacy callback account-action failures use the shared toast, not a form alert.
    await waitFor(() => expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'Registration refused' }]))
    expect(screen.getByText('Registration refused').closest('[data-toast-id]')).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(password).toHaveValue('secret-123')
    expect(screen.getByTestId('linuxdo-create-account-email')).toHaveValue('person@example.test')
    expect(createSubmit()).toBeEnabled()
    expect(mocks.exchange).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('recovers an existing-email creation failure into bind mode with the email retained', async () => {
    mocks.exchange.mockResolvedValue({ step: 'create_account_required', pending_email: 'person@example.test' })
    await renderPending()
    fireEvent.change(await screen.findByTestId('linuxdo-create-account-password'), { target: { value: 'secret-123' } })
    vi.mocked(apiClient.post).mockRejectedValueOnce({ response: { data: { reason: 'email_exists' } } })
    await userEvent.setup().click(createSubmit())
    expect(await screen.findByLabelText('Password')).toHaveValue('')
    expect(screen.getByLabelText(/Email/)).toHaveValue('person@example.test')
    expect(bindSubmit()).toBeEnabled()
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('ignores duplicate create-account submits while the first request is pending', async () => {
    mocks.exchange.mockResolvedValue({ step: 'create_account_required', pending_email: 'person@example.test' })
    await renderPending()
    fireEvent.change(await screen.findByTestId('linuxdo-create-account-password'), { target: { value: 'secret-123' } })
    const pending = deferred<{ data: typeof tokens }>()
    vi.mocked(apiClient.post).mockReturnValue(pending.promise)
    submitForm(createSubmit())
    submitForm(createSubmit())
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    expect(createSubmit()).toBeDisabled()
    await act(async () => pending.resolve({ data: tokens }))
  })

  it('binds an existing account with trimmed credentials and completes login', async () => {
    mocks.exchange.mockResolvedValue({ step: 'bind_login_required', existing_account_email: ' person@example.test ', redirect: '/dashboard' })
    await renderPending()
    await enterBindPassword()
    vi.mocked(apiClient.post).mockResolvedValue({ data: tokens })
    await userEvent.setup().click(bindSubmit())
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(apiClient.post).toHaveBeenCalledExactlyOnceWith('/auth/oauth/pending/bind-login', {
      email: 'person@example.test', password: 'secret-123', adopt_display_name: false, adopt_avatar: false,
    })
  })

  it('keeps bind credentials after failure and allows retry without another exchange', async () => {
    mocks.exchange.mockResolvedValue({ step: 'bind_login_required', existing_account_email: 'person@example.test' })
    await renderPending()
    await enterBindPassword()
    vi.mocked(apiClient.post).mockRejectedValueOnce({ response: { data: { message: 'Wrong password' } } })
    await userEvent.setup().click(bindSubmit())
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password')
    expect(screen.getByLabelText(/Email/)).toHaveValue('person@example.test')
    expect(screen.getByLabelText('Password')).toHaveValue('secret-123')
    expect(bindSubmit()).toBeEnabled()
    expect(mocks.exchange).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('does not post bind credentials when email or password is missing', async () => {
    mocks.exchange.mockResolvedValue({ step: 'bind_login_required', existing_account_email: '' })
    await renderPending()
    submitForm(await screen.findByRole('button', { name: 'Bind existing account' }))
    expect(apiClient.post).not.toHaveBeenCalled()
    await enterBindPassword()
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'person@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '' } })
    submitForm(bindSubmit())
    expect(apiClient.post).not.toHaveBeenCalled()
  })

  it('ignores duplicate bind submits while the first request is pending', async () => {
    mocks.exchange.mockResolvedValue({ step: 'bind_login_required', existing_account_email: 'person@example.test' })
    await renderPending()
    await enterBindPassword()
    const pending = deferred<{ data: typeof tokens }>()
    vi.mocked(apiClient.post).mockReturnValue(pending.promise)
    submitForm(bindSubmit())
    submitForm(bindSubmit())
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    expect(bindSubmit()).toBeDisabled()
    await act(async () => pending.resolve({ data: tokens }))
  })

  it('requires exactly six 2FA digits before completing the pending login', async () => {
    mocks.exchange.mockResolvedValue({ requires_2fa: true, temp_token: 'temp-token', redirect: '/dashboard' })
    await renderPending()
    const code = await screen.findByLabelText(/Enter 6-digit code/)
    fireEvent.change(code, { target: { value: '12345' } })
    submitForm(screen.getByRole('button', { name: 'Confirm' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a valid 6-digit code')
    expect(apiClient.post).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    fireEvent.change(code, { target: { value: '123456' } })
    vi.mocked(apiClient.post).mockResolvedValue({ data: tokens })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(apiClient.post).toHaveBeenCalledExactlyOnceWith('/auth/login/2fa', { temp_token: 'temp-token', totp_code: '123456' })
    expect(mocks.navigate).toHaveBeenCalledWith('/dashboard', { replace: true })
  })

  it('requires a 2FA challenge after valid bind credentials without creating a session early', async () => {
    mocks.exchange.mockResolvedValue({ step: 'bind_login_required', existing_account_email: 'person@example.test' })
    await renderPending()
    await enterBindPassword()
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { requires_2fa: true, temp_token: 'bind-temp' } })
    await userEvent.setup().click(bindSubmit())
    const code = await screen.findByLabelText(/Enter 6-digit code/)
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
    fireEvent.change(code, { target: { value: '123456' } })
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: tokens })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(apiClient.post).toHaveBeenNthCalledWith(2, '/auth/login/2fa', { temp_token: 'bind-temp', totp_code: '123456' })
  })

  it('keeps the 2FA challenge and code after verification failure', async () => {
    mocks.exchange.mockResolvedValue({ requires_2fa: true, temp_token: 'temp-token' })
    await renderPending()
    const code = await screen.findByLabelText(/Enter 6-digit code/)
    fireEvent.change(code, { target: { value: '123456' } })
    vi.mocked(apiClient.post).mockRejectedValueOnce({ response: { data: { message: 'Invalid code' } } })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid code')
    expect(code).toHaveValue('123456')
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('ignores duplicate 2FA submits while verification is pending', async () => {
    mocks.exchange.mockResolvedValue({ requires_2fa: true, temp_token: 'temp-token' })
    await renderPending()
    fireEvent.change(await screen.findByLabelText(/Enter 6-digit code/), { target: { value: '123456' } })
    const pending = deferred<{ data: typeof tokens }>()
    vi.mocked(apiClient.post).mockReturnValue(pending.promise)
    const submit = screen.getByRole('button', { name: 'Confirm' })
    submitForm(submit)
    submitForm(submit)
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    expect(submit).toBeDisabled()
    await act(async () => pending.resolve({ data: tokens }))
  })

  it('asks for adoption decisions and sends the unchecked profile choices to the exchange', async () => {
    mocks.exchange.mockResolvedValueOnce({ adoption_required: true, suggested_display_name: 'OAuth Name', suggested_avatar_url: 'https://example.test/avatar.png', redirect: '/dashboard' })
      .mockResolvedValueOnce(tokens)
    await renderPending()
    const name = await screen.findByRole('checkbox', { name: 'OAuth Name' })
    const avatar = screen.getByRole('checkbox', { name: 'Use avatar' })
    expect(name).toBeChecked()
    expect(avatar).toBeChecked()
    await userEvent.setup().click(name)
    await userEvent.setup().click(avatar)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(mocks.exchange).toHaveBeenNthCalledWith(2, { adoptDisplayName: false, adoptAvatar: false }))
    expect(useAuthStore.getState().token).toBe('access')
    expect(mocks.navigate).toHaveBeenCalledWith('/dashboard', { replace: true })
  })

  it('ignores duplicate adoption continuation clicks while exchange is pending', async () => {
    mocks.exchange.mockResolvedValueOnce({ adoption_required: true, suggested_display_name: 'OAuth Name' })
    const pending = deferred<typeof tokens>()
    mocks.exchange.mockReturnValue(pending.promise)
    await renderPending()
    const submit = await screen.findByRole('button', { name: 'Continue' })
    fireEvent.click(submit)
    fireEvent.click(submit)
    expect(mocks.exchange).toHaveBeenCalledTimes(2)
    expect(submit).toBeDisabled()
    await act(async () => pending.resolve(tokens))
  })

  it('leaves adoption after a failed continuation without authenticating', async () => {
    mocks.exchange.mockResolvedValueOnce({ adoption_required: true, suggested_display_name: 'OAuth Name' })
      .mockRejectedValueOnce(new Error('Adoption failed'))
    await renderPending()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'Adoption failed' }]))
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('routes DingTalk email completion to its dedicated page', async () => {
    mocks.exchange.mockResolvedValue({ step: 'email_completion', requires_email_completion: true, redirect: '/dashboard' })
    await renderPending('dingtalk')
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/auth/dingtalk/email-completion?redirect=%2Fdashboard'))
    expect(useAuthStore.getState().pendingAuthSession).toMatchObject({ provider: 'dingtalk', redirect: '/dashboard' })
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('renders inline bind-login completion for a DingTalk bind callback', async () => {
    mocks.exchange.mockResolvedValue({ step: 'email_completion', requires_email_completion: true, redirect: '/dashboard' })
    await renderPending('dingtalk', '?bind=1&email=person%40example.test')
    expect(await screen.findByLabelText(/Email/)).toHaveValue('person@example.test')
    expect(screen.getByLabelText('Password')).toBeVisible()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('sends an early unauthenticated WeChat bind-existing callback to login without exchanging', async () => {
    await renderWithLocale(<PendingOAuthPage provider="wechat" />, `${paths.wechat}?wechat_bind_existing=1&redirect=%2Fprofile&email=person%40example.test`)
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1))
    const target = new URL(mocks.navigate.mock.calls[0][0], 'http://localhost')
    expect(target.pathname).toBe('/login')
    expect(target.searchParams.get('email')).toBe('person@example.test')
    expect(target.searchParams.get('redirect')).toContain('wechat_bind_existing=1')
    expect(target.searchParams.get('redirect')).toContain('email=person%40example.test')
    expect(mocks.exchange).not.toHaveBeenCalled()
  })

  it('offers WeChat-specific choices and binds the current account after preparing its cookie', async () => {
    useAuthStore.setState({ token: 'existing-token' })
    await choice('wechat')
    expect(screen.getAllByRole('button', { name: 'Bind existing account' })).toHaveLength(2)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Bind the current account' }))
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledTimes(1))
    expect(mocks.prepare).toHaveBeenCalledTimes(1)
    const target = new URL(mocks.assign.mock.calls[0][0], 'http://localhost')
    expect(target.pathname).toBe('/api/v1/auth/oauth/wechat/bind/start')
    expect(target.searchParams.get('intent')).toBe('bind_current_user')
    expect(target.searchParams.get('redirect')).toBe('/dashboard')
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('ignores a late exchange success after unmount without session, navigation, or writes', async () => {
    const pending = deferred<typeof tokens>()
    mocks.exchange.mockReturnValue(pending.promise)
    const view = await renderWithLocale(<PendingOAuthPage provider="linuxdo" />, paths.linuxdo)
    const storage = callbackStorage()
    view.unmount()
    await act(async () => pending.resolve(tokens))
    expect(mocks.currentUser).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(callbackStorage()).toEqual(storage)
  })

  // Pending OAuth completion lifecycle: an unmounted page cannot commit a session or navigate.
  it('does not commit an in-flight user lookup after unmount', async () => {
    mocks.exchange.mockResolvedValue(tokens)
    const userLookup = deferred<{ data: User }>()
    mocks.currentUser.mockReturnValue(userLookup.promise)
    const view = await renderPending()
    await waitFor(() => expect(mocks.currentUser).toHaveBeenCalledTimes(1))
    const storage = callbackStorage()
    view.unmount()
    await act(async () => userLookup.resolve({ data: user }))
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(callbackStorage()).toEqual(storage)
  })

  it('does not write a session or navigate when account creation resolves after unmount', async () => {
    mocks.exchange.mockResolvedValue({ step: 'create_account_required', pending_email: 'person@example.test' })
    const view = await renderPending()
    fireEvent.change(await screen.findByTestId('linuxdo-create-account-password'), { target: { value: 'secret-123' } })
    const pending = deferred<{ data: typeof tokens }>()
    vi.mocked(apiClient.post).mockReturnValue(pending.promise)
    submitForm(createSubmit())
    const storage = callbackStorage()
    view.unmount()
    await act(async () => pending.resolve({ data: tokens }))
    expect(mocks.currentUser).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(callbackStorage()).toEqual(storage)
  })

  it('does not open a bind-start URL when cookie preparation finishes after unmount', async () => {
    useAuthStore.setState({ token: 'existing-token' })
    const pending = deferred<void>()
    mocks.prepare.mockReturnValue(pending.promise)
    mocks.exchange.mockResolvedValue({ step: 'choose_account_action_required' })
    const view = await renderPending('wechat')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Bind the current account' }))
    view.unmount()
    await act(async () => pending.resolve())
    expect(mocks.assign).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('does not persist a 2FA session or navigate when verification resolves after unmount', async () => {
    mocks.exchange.mockResolvedValue({ requires_2fa: true, temp_token: 'temp-token' })
    const view = await renderPending()
    fireEvent.change(await screen.findByLabelText(/Enter 6-digit code/), { target: { value: '123456' } })
    const pending = deferred<{ data: typeof tokens }>()
    vi.mocked(apiClient.post).mockReturnValue(pending.promise)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm' }))
    const storage = callbackStorage()
    view.unmount()
    await act(async () => pending.resolve({ data: tokens }))
    expect(mocks.currentUser).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(callbackStorage()).toEqual(storage)
  })

  it.each([
    ['wechat', 'WeChat Nick', { redirect: '/profile/connections' }],
    ['linuxdo', 'LinuxDo Nick', { redirect: '/profile/security' }],
    ['oidc', 'OIDC Nick', { redirect: '/profile' }],
  ] as const)('%s supports bind completion after adoption confirmation', async (provider, nickname, finalResult) => {
    mocks.exchange.mockResolvedValueOnce({
      redirect: '/dashboard', adoption_required: true,
      suggested_display_name: nickname, suggested_avatar_url: 'https://cdn.example/avatar.png',
    }).mockResolvedValueOnce(finalResult)
    await renderPending(provider)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(mocks.exchange).toHaveBeenNthCalledWith(2, { adoptDisplayName: true, adoptAvatar: true }))
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith(finalResult.redirect, { replace: true }))
    expect(useAuthStore.getState().token).toBeNull()
    expect(useAuthStore.getState().pendingAuthSession).toBeNull()
    expect(useAppStore.getState().toasts).toMatchObject([{ type: 'success', message: expect.stringMatching(/Account linked successfully|账号绑定成功/) }])
  })

  it('offers existing-account email collection during WeChat invitation flow', async () => {
    mocks.exchange.mockResolvedValue({ error: 'invitation_required', redirect: '/usage' })
    await renderPending('wechat')
    const email = await screen.findByTestId('existing-account-email')
    fireEvent.change(email, { target: { value: 'user@example.com' } })
    await userEvent.setup().click(screen.getByTestId('existing-account-submit'))
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1))
    const login = new URL(mocks.navigate.mock.calls[0][0], 'http://localhost')
    expect(login.pathname).toBe('/login')
    expect(login.searchParams.get('email')).toBe('user@example.com')
    const resume = new URL(login.searchParams.get('redirect')!, 'http://localhost')
    expect(resume.pathname).toBe('/auth/wechat/callback')
    expect(resume.searchParams.get('wechat_bind_existing')).toBe('1')
    expect(resume.searchParams.get('email')).toBe('user@example.com')
    expect(resume.searchParams.get('mode')).toBe('open')
  })

  it('shows an error and stays on the page when preparing bind-token for the current account fails', async () => {
    useAuthStore.setState({ token: 'current-auth-token' })
    mocks.prepare.mockRejectedValueOnce(new Error('bind token failed'))
    mocks.exchange.mockResolvedValue({ error: 'invitation_required', redirect: '/usage' })
    await renderPending('wechat')
    await userEvent.setup().click(await screen.findByTestId('existing-account-submit'))
    await waitFor(() => expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'bind token failed' }]))
    expect(mocks.assign).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it.each(['wechat', 'linuxdo', 'oidc'] as const)('%s collects email, password, and verify code for pending oauth account creation and submits adoption decisions', async provider => {
    mocks.settings.mockResolvedValue({ ...settings, email_verify_enabled: true, invitation_code_enabled: true, turnstile_enabled: false } as PublicSettings)
    mocks.exchange.mockResolvedValue({
      error: 'email_required', redirect: '/welcome', adoption_required: true,
      suggested_display_name: 'OAuth Nick', suggested_avatar_url: 'https://cdn.example/avatar.png',
    })
    await renderPending(provider)
    const avatar = await screen.findByRole('checkbox', { name: 'Use avatar' })
    await userEvent.setup().click(avatar)
    fireEvent.change(await screen.findByTestId(`${provider}-create-account-email`), { target: { value: '  new@example.com  ' } })
    fireEvent.change(screen.getByTestId(`${provider}-create-account-password`), { target: { value: 'secret-123' } })
    fireEvent.change(screen.getByTestId(`${provider}-create-account-verify-code`), { target: { value: '246810' } })
    fireEvent.change(screen.getByTestId(`${provider}-create-account-invitation-code`), { target: { value: ' INVITE123 ' } })
    vi.mocked(apiClient.post).mockResolvedValue({ data: tokens })
    await userEvent.setup().click(screen.getByTestId(`${provider}-create-account-submit`))
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/auth/oauth/pending/create-account', {
      email: 'new@example.com', password: 'secret-123', verify_code: '246810', invitation_code: 'INVITE123',
      adopt_display_name: true, adopt_avatar: false,
    }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(mocks.navigate).toHaveBeenCalledWith('/welcome', { replace: true })
  })

  it('allows switching from server-driven bind-login to create-account mode', async () => {
    mocks.exchange.mockResolvedValue({ step: 'bind_login_required', redirect: '/welcome', email: 'existing@example.com' })
    await renderPending('wechat')
    expect(await screen.findByLabelText(/Email/)).toHaveValue('existing@example.com')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back' }))
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Complete Registration' }))
    expect(await screen.findByTestId('wechat-create-account-email')).toHaveValue('existing@example.com')
  })

  it('reuses query email for bind-login when backend does not echo it back', async () => {
    mocks.exchange.mockResolvedValue({ step: 'bind_login_required', redirect: '/profile' })
    await renderPending('wechat', '?email=resume%40example.com')
    expect(await screen.findByLabelText(/Email/)).toHaveValue('resume@example.com')
  })

  it('restarts the current-user bind flow after returning from login', async () => {
    useAuthStore.setState({ token: 'existing-auth-token' })
    await renderWithLocale(<PendingOAuthPage provider="wechat" />, `${paths.wechat}?wechat_bind_existing=1&redirect=%2Fprofile&mode=mp`)
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledTimes(1))
    expect(mocks.exchange).not.toHaveBeenCalled()
    expect(mocks.prepare).toHaveBeenCalledTimes(1)
    const target = new URL(mocks.assign.mock.calls[0][0], 'http://localhost')
    expect(target.pathname).toBe('/api/v1/auth/oauth/wechat/bind/start')
    expect(target.searchParams.get('mode')).toBe('mp')
    expect(target.searchParams.get('intent')).toBe('bind_current_user')
    expect(target.searchParams.get('redirect')).toBe('/profile')
  })

  it.each([
    ['overrides an incompatible query mode with the configured open capability', { wechat_oauth_enabled: true, wechat_oauth_open_enabled: true, wechat_oauth_mp_enabled: false }, 'mp', 'open'],
    ['falls back to the query mode when capability settings cannot be confirmed', null, 'mp', 'mp'],
    ['ignores legacy aggregate wechat settings and reuses the query mode', { wechat_oauth_enabled: true }, 'open', 'open'],
  ] as const)('%s during bind recovery', async (_name, cached, queryMode, expected) => {
    useAuthStore.setState({ token: 'current-auth-token' })
    if (cached) useAppStore.setState({ cachedPublicSettings: cached as PublicSettings, publicSettingsLoaded: true })
    else mocks.settings.mockRejectedValueOnce(new Error('settings unavailable'))
    await renderWithLocale(<PendingOAuthPage provider="wechat" />, `${paths.wechat}?wechat_bind_existing=1&mode=${queryMode}&redirect=%2Fprofile`)
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledTimes(1))
    const target = new URL(mocks.assign.mock.calls[0][0], 'http://localhost')
    expect(target.searchParams.get('mode')).toBe(expected)
  })
})
