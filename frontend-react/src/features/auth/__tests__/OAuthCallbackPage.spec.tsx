import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@/types'
import { apiClient } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { deferred, renderWithLocale, toastSpy } from './helpers'
import OAuthCallbackPage from '../OAuthCallbackPage'

const mocks = vi.hoisted(() => ({ exchange: vi.fn(), currentUser: vi.fn(), navigate: vi.fn(), assign: vi.fn(), copy: vi.fn() }))
vi.mock('react-router-dom', async original => ({ ...await original<typeof import('react-router-dom')>(), useNavigate: () => mocks.navigate }))
vi.mock('@/api/auth', async original => ({ ...await original<typeof import('@/api/auth')>(), exchangePendingOAuthCompletion: mocks.exchange, getCurrentUser: mocks.currentUser }))
vi.mock('@/utils/clipboard', () => ({ copyText: mocks.copy }))

const user = { id: 1, email: 'person@example.test', username: 'person', role: 'user' } as User
const tokens = { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer' }
const route = '/auth/oauth/callback'

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(window, 'location', { configurable: true, writable: true, value: { ...window.location, hash: '', assign: mocks.assign } })
  mocks.currentUser.mockResolvedValue({ data: user })
  mocks.copy.mockResolvedValue(true)
  useAuthStore.getState().clearAuth()
  useAuthStore.getState().setPendingAuthSession(null)
  useAppStore.getState().clearAllToasts()
  useAppStore.getState().clearPublicSettingsCache()
})

async function registration(completion: Record<string, unknown>, path = route) {
  mocks.exchange.mockResolvedValue(completion)
  const view = await renderWithLocale(<OAuthCallbackPage />, path)
  await screen.findByLabelText('Email')
  return view
}

function fillRegistration(password = 'secret-123', confirm = password, invitation = '') {
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: confirm } })
  if (invitation) fireEvent.change(screen.getByLabelText('Invitation Code'), { target: { value: invitation } })
}

function submitRegistration() { fireEvent.submit(screen.getByLabelText('Email').closest('form')!) }

describe('OAuthCallbackPage requirement scenarios', { timeout: 30_000 }, () => {
  it('renders localized manual copy actions without exchanging a non-email callback', async () => {
    const view = await renderWithLocale(<OAuthCallbackPage />, '/auth/callback?code=oauth-code&state=oauth-state')
    expect(screen.getByRole('heading', { name: 'OAuth Callback' })).toBeVisible()
    expect(screen.getByText('Copy the code and state back to the admin authorization flow when needed.')).toBeVisible()
    expect(screen.getByLabelText('Code')).toHaveValue('oauth-code')
    expect(screen.getByLabelText('State')).toHaveValue('oauth-state')
    expect(screen.getAllByRole('button', { name: 'Copy' })).toHaveLength(3)
    expect(mocks.exchange).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    await waitFor(() => expect(mocks.copy).toHaveBeenCalledWith('oauth-code'))
    view.unmount()
  })

  it('disables missing manual parameters and never starts an exchange outside the email callback', async () => {
    await renderWithLocale(<OAuthCallbackPage />, '/auth/callback')
    expect(screen.getByLabelText('Code')).toHaveValue('')
    expect(screen.getByLabelText('State')).toHaveValue('')
    const copyButtons = screen.getAllByRole('button', { name: 'Copy' })
    expect(copyButtons.slice(0, 2).every(button => button.hasAttribute('disabled'))).toBe(true)
    expect(copyButtons[2]).toBeEnabled()
    expect(mocks.exchange).not.toHaveBeenCalled()
    expect(mocks.assign).not.toHaveBeenCalled()
  })

  it.each([
    ['query', `${route}?error=access_denied&error_description=User%20declined`, ''],
    ['fragment', route, '#error=access_denied&error_description=User%20declined'],
  ])('reports a %s callback error once without inline red text', async (_, path, hash) => {
    window.location.hash = hash
    const toast = toastSpy()
    await renderWithLocale(<OAuthCallbackPage />, path)
    await waitFor(() => expect(toast).toHaveBeenCalledExactlyOnceWith('error', 'User declined'))
    expect(screen.getByRole('heading', { name: 'Invalid sign-in callback' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to Login' })).toHaveAttribute('href', '/login')
    expect(screen.queryByText('User declined')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(mocks.exchange).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('does not forward an incomplete provider callback and reports the missing pending session', async () => {
    sessionStorage.setItem('email_oauth_pending_provider', 'github')
    mocks.exchange.mockRejectedValue(new Error('pending session not found'))
    await renderWithLocale(<OAuthCallbackPage />, `${route}?code=provider-code`)
    await screen.findByRole('heading', { name: 'Invalid sign-in callback' })
    expect(mocks.assign).not.toHaveBeenCalled()
    expect(mocks.exchange).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'pending session not found' }])
  })

  it.each(['github', 'google'] as const)('forwards a complete %s provider callback without consuming the pending session', async provider => {
    sessionStorage.setItem('email_oauth_pending_provider', provider)
    await renderWithLocale(<OAuthCallbackPage />, `${route}?code=provider-code&state=provider-state`)
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledExactlyOnceWith(`/api/v1/auth/oauth/${provider}/callback?code=provider-code&state=provider-state`))
    expect(mocks.exchange).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('completes a pending login with a safe redirect and clears referral state', async () => {
    sessionStorage.setItem('email_oauth_pending_provider', 'github')
    sessionStorage.setItem('oauth_aff_code', 'AFF')
    localStorage.setItem('affiliate_referral_code', JSON.stringify({ code: 'AFF', expiresAt: Date.now() + 60_000 }))
    mocks.exchange.mockResolvedValue({ ...tokens, redirect: '/dashboard/safe' })
    await renderWithLocale(<OAuthCallbackPage />, route)
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(useAuthStore.getState().user).toEqual(user)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(sessionStorage.getItem('email_oauth_pending_provider')).toBeNull()
    expect(sessionStorage.getItem('oauth_aff_code')).toBeNull()
    expect(localStorage.getItem('affiliate_referral_code')).toBeNull()
    expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/dashboard/safe', { replace: true })
    expect(mocks.exchange).toHaveBeenCalledTimes(1)
  })

  it('rejects an unsafe completion redirect and an unrecognized completion without creating a session', async () => {
    mocks.exchange.mockResolvedValueOnce({ ...tokens, redirect: 'https://evil.example/steal' })
    const first = await renderWithLocale(<OAuthCallbackPage />, route)
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/dashboard', { replace: true }))
    first.unmount()
    useAuthStore.getState().clearAuth()
    useAppStore.getState().clearAllToasts()
    mocks.navigate.mockClear()
    mocks.exchange.mockResolvedValueOnce({ error: 'registration_not_allowed' })
    await renderWithLocale(<OAuthCallbackPage />, route)
    await screen.findByRole('heading', { name: 'Invalid sign-in callback' })
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'registration_not_allowed' }])
  })

  it('finalizes fragment tokens and ignores an unsafe fragment redirect', async () => {
    window.location.hash = '#access_token=fragment-access&refresh_token=fragment-refresh&redirect=https%3A%2F%2Fevil.example'
    mocks.currentUser.mockResolvedValue({ data: user })
    await renderWithLocale(<OAuthCallbackPage />, route)
    await waitFor(() => expect(useAuthStore.getState().token).toBe('fragment-access'))
    expect(useAuthStore.getState().refreshToken).toBe('fragment-refresh')
    expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/dashboard', { replace: true })
    expect(mocks.exchange).not.toHaveBeenCalled()
  })

  it('submits a trimmed invitation and affiliate code, then establishes the invited session', async () => {
    await registration({ error: 'invitation_required', provider: 'google', redirect: '/dashboard', resolved_email: ' person@example.test ' })
    sessionStorage.setItem('oauth_aff_code', ' AFF456 ')
    expect(screen.getByLabelText('Email')).toHaveValue('person@example.test')
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly')
    fillRegistration('secret-123', 'secret-123', ' INVITE456 ')
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: tokens })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Complete Registration' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(post).toHaveBeenCalledExactlyOnceWith('/auth/oauth/google/complete-registration', { password: 'secret-123', invitation_code: 'INVITE456', aff_code: 'AFF456' })
    expect(mocks.navigate).toHaveBeenCalledWith('/dashboard', { replace: true })
  })

  it('keeps the resolved email read-only and omits email and invitation from ordinary registration', async () => {
    await registration({ error: 'registration_completion_required', provider: 'github', redirect: '/dashboard', resolved_email: 'verified@example.test' })
    expect(screen.getByLabelText('Email')).toHaveValue('verified@example.test')
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly')
    expect(screen.queryByLabelText('Invitation Code')).toBeNull()
    fillRegistration('secret-456')
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: tokens })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Complete Registration' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(post.mock.calls[0][1]).not.toHaveProperty('email')
    expect(post.mock.calls[0][1]).not.toHaveProperty('invitation_code')
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
  })

  it.each([
    ['missing email', '', 'secret-123', 'secret-123', false, 'Email is required'],
    ['short password', 'person@example.test', '12345', '12345', false, 'Password must be at least 6 characters'],
    ['mismatched confirmation', 'person@example.test', 'secret-123', 'secret-124', false, 'Passwords do not match'],
    ['missing invitation', 'person@example.test', 'secret-123', 'secret-123', true, 'Invitation code is required'],
  ] as const)('blocks %s before posting', async (_, email, password, confirm, invited, message) => {
    await registration({ error: invited ? 'invitation_required' : 'registration_completion_required', resolved_email: email })
    fillRegistration(password, confirm)
    const post = vi.spyOn(apiClient, 'post')
    submitRegistration()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(post).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('keeps the registration draft after a server failure and allows a successful retry', async () => {
    await registration({ error: 'registration_completion_required', provider: 'github', redirect: '/dashboard', resolved_email: 'person@example.test' })
    fillRegistration('secret-123', 'secret-123', '')
    const post = vi.spyOn(apiClient, 'post').mockRejectedValueOnce({ response: { data: { message: 'Registration refused' } } }).mockResolvedValueOnce({ data: tokens })
    submitRegistration()
    expect(await screen.findByRole('alert')).toHaveTextContent('Registration refused')
    expect(screen.getByLabelText('Password')).toHaveValue('secret-123')
    expect(screen.getByLabelText('Confirm Password')).toHaveValue('secret-123')
    expect(screen.getByRole('button', { name: 'Complete Registration' })).toBeEnabled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
    submitRegistration()
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(post).toHaveBeenCalledTimes(2)
  })

  it('locks the form and ignores duplicate submits while registration is in flight', async () => {
    await registration({ error: 'registration_completion_required', resolved_email: 'person@example.test' })
    fillRegistration()
    const pending = deferred<{ data: typeof tokens }>()
    const post = vi.spyOn(apiClient, 'post').mockReturnValue(pending.promise)
    submitRegistration()
    submitRegistration()
    expect(post).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Complete Registration' })).toBeDisabled()
    await act(async () => pending.resolve({ data: tokens }))
  })

  it('ignores a late pending exchange after unmount without session, navigation, or storage writes', async () => {
    const pending = deferred<typeof tokens>()
    mocks.exchange.mockReturnValue(pending.promise)
    const view = await renderWithLocale(<OAuthCallbackPage />, route)
    const storage = { ...localStorage }
    view.unmount()
    await act(async () => pending.resolve(tokens))
    expect(mocks.currentUser).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect({ ...localStorage }).toEqual(storage)
  })

  it('does not establish a session or clear callback state when registration resolves after unmount', async () => {
    const view = await registration({ error: 'registration_completion_required', resolved_email: 'person@example.test' })
    sessionStorage.setItem('email_oauth_pending_provider', 'github')
    fillRegistration()
    const pending = deferred<{ data: typeof tokens }>()
    vi.spyOn(apiClient, 'post').mockReturnValue(pending.promise)
    submitRegistration()
    const local = { ...localStorage }
    const session = { ...sessionStorage }
    view.unmount()
    await act(async () => pending.resolve({ data: tokens }))
    expect(mocks.currentUser).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect({ ...localStorage }).toEqual(local)
    expect({ ...sessionStorage }).toEqual(session)
  })
})
