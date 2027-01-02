import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { get, post } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/api/client', () => ({
  apiClient: { get, post },
}))

import * as auth from '@/api/auth'

const response = { data: { ok: true } }

describe('auth API endpoints and token storage', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useRealTimers()
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('stores and clears tokens and reads expiration', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    auth.setAuthToken('token')
    auth.setRefreshToken('refresh')
    auth.setTokenExpiresAt(60)
    expect(auth.getAuthToken()).toBe('token')
    expect(auth.getRefreshToken()).toBe('refresh')
    expect(auth.getTokenExpiresAt()).toBe(Date.now() + 60000)
    expect(auth.isAuthenticated()).toBe(true)
    localStorage.setItem('token_expires_at', '')
    expect(auth.getTokenExpiresAt()).toBeNull()
    auth.clearAuthToken()
    expect(auth.getAuthToken()).toBeNull()
    expect(auth.isAuthenticated()).toBe(false)
    expect(auth.getTokenExpiresAt()).toBeNull()
  })

  it('detects 2FA required responses', () => {
    expect(auth.isTotp2FARequired({ requires_2fa: true } as never)).toBe(true)
    expect(auth.isTotp2FARequired({ requires_2fa: false } as never)).toBe(false)
    expect(auth.isTotp2FARequired({} as never)).toBe(false)
  })

  it('logs in with optional refresh token and expires_in', async () => {
    post.mockResolvedValueOnce({
      data: {
        access_token: 'a',
        refresh_token: 'r',
        expires_in: 30,
        user: { id: 1 },
      },
    })
    await auth.login({ email: 'a', password: 'p' })
    expect(post).toHaveBeenCalledWith('/auth/login', { email: 'a', password: 'p' })
    expect(localStorage.getItem('auth_token')).toBe('a')
    expect(localStorage.getItem('refresh_token')).toBe('r')
    expect(localStorage.getItem('auth_user')).toBe(JSON.stringify({ id: 1 }))

    localStorage.clear()
    post.mockResolvedValueOnce({ data: { access_token: 'b', user: { id: 2 } } })
    await auth.login({ email: 'a', password: 'p' })
    expect(localStorage.getItem('auth_token')).toBe('b')
    expect(localStorage.getItem('refresh_token')).toBeNull()
    expect(localStorage.getItem('token_expires_at')).toBeNull()

    localStorage.clear()
    post.mockResolvedValueOnce({ data: { requires_2fa: true, temp_token: 't' } })
    await expect(auth.login({ email: 'a', password: 'p' })).resolves.toEqual({
      requires_2fa: true,
      temp_token: 't',
    })
    expect(localStorage.length).toBe(0)
  })

  it('logs in with 2FA and registers with the same token persistence', async () => {
    post.mockResolvedValueOnce({
      data: { access_token: 'a', refresh_token: 'r', expires_in: 10, user: { id: 1 } },
    })
    await auth.login2FA({ temp_token: 't', totp_code: '123456' })
    expect(post).toHaveBeenCalledWith('/auth/login/2fa', {
      temp_token: 't',
      totp_code: '123456',
    })
    expect(localStorage.getItem('refresh_token')).toBe('r')

    localStorage.clear()
    post.mockResolvedValueOnce({
      data: { access_token: 'b', refresh_token: 'r2', expires_in: 20, user: { id: 2 } },
    })
    await auth.register({ email: 'a', password: 'p' } as never)
    expect(post).toHaveBeenCalledWith('/auth/register', { email: 'a', password: 'p' })
    expect(localStorage.getItem('auth_token')).toBe('b')
    expect(localStorage.getItem('token_expires_at')).not.toBeNull()

    localStorage.clear()
    post.mockResolvedValueOnce({ data: { access_token: 'c', user: { id: 3 } } })
    await auth.register({ email: 'a', password: 'p' } as never)
    expect(localStorage.getItem('refresh_token')).toBeNull()
  })

  it('fetches current user and logs out with optional server revocation', async () => {
    await expect(auth.getCurrentUser()).resolves.toEqual(response)
    expect(get).toHaveBeenCalledWith('/auth/me')

    auth.setAuthToken('t')
    auth.setRefreshToken('r')
    await auth.logout()
    expect(post).toHaveBeenCalledWith('/auth/logout', { refresh_token: 'r' })
    expect(auth.getAuthToken()).toBeNull()

    post.mockRejectedValueOnce(new Error('offline'))
    auth.setAuthToken('t2')
    auth.setRefreshToken('r2')
    await expect(auth.logout()).resolves.toBeUndefined()
    expect(auth.getAuthToken()).toBeNull()

    post.mockReset()
    auth.setAuthToken('t3')
    await auth.logout()
    expect(post).not.toHaveBeenCalled()
  })

  it('exposes OAuth completion helpers', () => {
    expect(auth.isOAuthLoginCompletion({ access_token: ' a ' })).toBe(true)
    expect(auth.isOAuthLoginCompletion({ access_token: '   ' })).toBe(false)
    expect(auth.getOAuthCompletionKind({ access_token: 'a' })).toBe('login')
    expect(auth.getOAuthCompletionKind({})).toBe('bind')
    expect(auth.getPendingOAuthBindLoginKind({})).toBe('bind')
    expect(auth.isPendingOAuthCreateAccountRequired({ error: 'invitation_required' })).toBe(true)
    expect(auth.isPendingOAuthCreateAccountRequired({ error: 'other' })).toBe(false)
    expect(auth.hasPendingOAuthSuggestedProfile({ suggested_display_name: 'x' })).toBe(true)
    expect(auth.hasPendingOAuthSuggestedProfile({ suggested_avatar_url: 'u' })).toBe(true)
    expect(auth.hasPendingOAuthSuggestedProfile({})).toBe(false)
  })

  it('prepares bind cookies only when an access token exists', async () => {
    await auth.prepareOAuthBindAccessTokenCookie()
    expect(post).not.toHaveBeenCalled()
    auth.setAuthToken('t')
    await auth.prepareOAuthBindAccessTokenCookie()
    expect(post).toHaveBeenCalledWith('/auth/oauth/bind-token')
    const tokens = { refresh_token: 'r', expires_in: 30 }
    auth.persistOAuthTokenContext(tokens)
    expect(localStorage.getItem('refresh_token')).toBe('r')
    expect(localStorage.getItem('token_expires_at')).not.toBeNull()
    auth.persistOAuthTokenContext({})
    expect(localStorage.getItem('refresh_token')).toBe('r')
  })

  it('revokes sessions, reads public settings and verification endpoints', async () => {
    await auth.revokeAllSessions()
    expect(post).toHaveBeenCalledWith('/auth/revoke-all-sessions')
    await auth.getPublicSettings()
    expect(get).toHaveBeenCalledWith('/settings/public')
    await auth.sendVerifyCode({ email: 'a' } as never)
    expect(post).toHaveBeenCalledWith('/auth/send-verify-code', { email: 'a' })
    await auth.sendPendingOAuthVerifyCode({ email: 'a' } as never)
    expect(post).toHaveBeenCalledWith('/auth/oauth/pending/send-verify-code', { email: 'a' })
    await auth.validatePromoCode('PROMO')
    expect(post).toHaveBeenCalledWith('/auth/validate-promo-code', { code: 'PROMO' })
    await auth.validateInvitationCode('INV')
    expect(post).toHaveBeenCalledWith('/auth/validate-invitation-code', { code: 'INV' })
    await auth.forgotPassword({ email: 'a' })
    expect(post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'a' })
    await auth.resetPassword({ email: 'a', token: 't', new_password: 'n' })
    expect(post).toHaveBeenCalledWith('/auth/reset-password', {
      email: 'a',
      token: 't',
      new_password: 'n',
    })
  })

  it('serializes OAuth adoption decisions and pending registrations', async () => {
    await auth.createPendingLinuxDoOAuthAccount('INV', { adoptDisplayName: true }, '  AFF  ')
    expect(post).toHaveBeenCalledWith('/auth/oauth/linuxdo/complete-registration', {
      invitation_code: 'INV',
      aff_code: 'AFF',
      adopt_display_name: true,
    })
    await auth.createPendingOIDCOAuthAccount('INV')
    expect(post).toHaveBeenLastCalledWith('/auth/oauth/oidc/complete-registration', {
      invitation_code: 'INV',
    })
    await auth.createPendingWeChatOAuthAccount('INV', { adoptAvatar: false })
    expect(post).toHaveBeenLastCalledWith('/auth/oauth/wechat/complete-registration', {
      invitation_code: 'INV',
      adopt_avatar: false,
    })
    await auth.createPendingDingTalkOAuthAccount('INV', undefined, '   ')
    expect(post).toHaveBeenLastCalledWith('/auth/oauth/dingtalk/complete-registration', {
      invitation_code: 'INV',
    })
    await auth.completeLinuxDoOAuthRegistration('INV')
    await auth.completeOIDCOAuthRegistration('INV')
    await auth.completeWeChatOAuthRegistration('INV')
    await auth.completePendingOAuthBindLogin({ adoptDisplayName: true })
    expect(post).toHaveBeenLastCalledWith('/auth/oauth/pending/exchange', {
      adopt_display_name: true,
    })
    await auth.exchangePendingOAuthCompletion()
    expect(post).toHaveBeenLastCalledWith('/auth/oauth/pending/exchange', {})
  })

  it('resolves strict WeChat start options and capability branches', () => {
    expect(auth.resolveWeChatOAuthStartStrict({
      wechat_oauth_open_enabled: true,
      wechat_oauth_mp_enabled: false,
    }, 'Mozilla/5.0')).toMatchObject({ mode: 'open', unavailableReason: null })
    expect(auth.resolveWeChatOAuthStartStrict({ wechat_oauth_enabled: true }))
      .toMatchObject({ mode: null, unavailableReason: 'capability_unknown' })
    expect(auth.resolveWeChatOAuthStart({
      wechat_oauth_enabled: true,
    }, 'MicroMessenger')).toMatchObject({
      mode: 'mp',
      isWeChatBrowser: true,
      unavailableReason: null,
    })
    expect(auth.resolveWeChatOAuthStart({}, 'MicroMessenger')).toMatchObject({
      unavailableReason: 'not_configured',
    })
    expect(auth.resolveWeChatOAuthStart({
      wechat_oauth_open_enabled: true,
      wechat_oauth_mp_enabled: false,
    }, 'MicroMessenger')).toMatchObject({
      mode: null,
      unavailableReason: 'external_browser_required',
    })
    expect(auth.resolveWeChatOAuthStart({
      wechat_oauth_open_enabled: false,
      wechat_oauth_mp_enabled: true,
    }, 'Mozilla')).toMatchObject({
      mode: null,
      unavailableReason: 'wechat_browser_required',
    })
    expect(auth.resolveWeChatOAuthStart({}, 'Mozilla')).toMatchObject({
      unavailableReason: 'not_configured',
    })
    expect(auth.isWeChatWebOAuthEnabled(null)).toBe(false)
    expect(auth.isWeChatWebOAuthEnabled({ wechat_oauth_enabled: true })).toBe(true)
    expect(auth.isWeChatWebOAuthEnabled({ wechat_oauth_open_enabled: false, wechat_oauth_mp_enabled: true }))
      .toBe(true)
  })

  it('builds OAuth start URLs with and without query parameters', () => {
    expect(auth.buildOAuthLoginStartURL({ provider: 'github', params: {} })).toBe(
      '/api/v1/auth/oauth/github/start',
    )
    expect(auth.buildOAuthLoginStartURL({ provider: 'github', params: { a: '1' } })).toBe(
      '/api/v1/auth/oauth/github/start?a=1',
    )
    expect(auth.getOAuthCompletionKind({ access_token: '' })).toBe('bind')
    expect(auth.resolveWeChatOAuthStart({}, undefined)).toMatchObject({ mode: null })
  })
})
