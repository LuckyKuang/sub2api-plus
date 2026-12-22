import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from './auth'
import { authAPI, passkeyAPI } from '@/api'
import { cacheAvailableChannelCatalog, clearAvailableChannelCatalogCache, readAvailableChannelCatalog } from '@/utils/availableChannelCatalogCache'
import { useAppStore } from './app'

vi.mock('@/api/admin/system', () => ({ default: { checkUpdates: vi.fn() }, checkUpdates: vi.fn() }))

vi.mock('@/api', () => ({
  authAPI: { login: vi.fn(), login2FA: vi.fn(), register: vi.fn(), getCurrentUser: vi.fn(), logout: vi.fn() },
  passkeyAPI: { login: vi.fn() },
  isTotp2FARequired: (value: { requires_2fa?: boolean }) => value.requires_2fa === true,
}))

const user = { id: 7, username: 'Ada', email: 'ada@example.test', role: 'user', balance: 0, concurrency: 1, status: 'active', allowed_groups: null, balance_notify_enabled: false, balance_notify_threshold: null, balance_notify_extra_emails: [], created_at: '', updated_at: '' }
const response = { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer', user }

describe('auth session store', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); useAuthStore.getState().clearAuth(); clearAvailableChannelCatalogCache(); useAppStore.getState().clearVersionCache(); vi.clearAllMocks() })
  afterEach(() => { useAuthStore.getState().clearAuth() })

  it('commits password credentials only after a complete successful response', async () => {
    vi.mocked(authAPI.login).mockResolvedValue(response)
    await useAuthStore.getState().login({ email: user.email, password: 'secret' })
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(localStorage.getItem('auth_token')).toBe('access')
    expect(localStorage.getItem('refresh_token')).toBe('refresh')
    expect(Number(localStorage.getItem('token_expires_at'))).toBeGreaterThan(Date.now())
  })

  it('does not create a session for a 2FA challenge', async () => {
    vi.mocked(authAPI.login).mockResolvedValue({ requires_2fa: true, temp_token: 'temporary' })
    const result = await useAuthStore.getState().login({ email: user.email, password: 'secret' })
    expect(result).toEqual({ requires_2fa: true, temp_token: 'temporary' })
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(localStorage.getItem('auth_token')).toBeNull()
  })

  it('clears partial state and preserves the pending OAuth session after login failure', async () => {
    const pending = { token: 'pending', token_field: 'pending_oauth_token' as const, provider: 'github' }
    useAuthStore.getState().setPendingAuthSession(pending)
    vi.mocked(authAPI.login).mockRejectedValue(new Error('invalid credentials'))
    await expect(useAuthStore.getState().login({ email: user.email, password: 'wrong' })).rejects.toThrow('invalid credentials')
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().pendingAuthSession).toEqual(pending)
    expect(localStorage.getItem('auth_token')).toBeNull()
  })

  it('restores valid persisted identity and discards malformed user JSON', () => {
    localStorage.setItem('auth_token', 'access')
    localStorage.setItem('auth_user', JSON.stringify(user))
    useAuthStore.getState().checkAuth()
    expect(useAuthStore.getState().user?.id).toBe(7)
    localStorage.setItem('auth_user', '{broken')
    useAuthStore.getState().checkAuth()
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(localStorage.getItem('auth_token')).toBeNull()
  })

  it('stays unauthenticated during checkAuth when localStorage is empty', () => {
    useAuthStore.getState().checkAuth()
    expect(useAuthStore.getState().token).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('clears local credentials even when server revocation fails', async () => {
    useAuthStore.getState().setAuthFromResponse(response)
    vi.mocked(authAPI.logout).mockRejectedValue(new Error('offline'))
    await expect(useAuthStore.getState().logout()).rejects.toThrow('offline')
    expect(localStorage.getItem('auth_token')).toBeNull()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('starts a new catalog session when the same account signs in again', async () => {
    vi.mocked(authAPI.login).mockResolvedValue(response)
    const store = useAuthStore.getState()
    await store.login({ email: user.email, password: 'secret' })
    cacheAvailableChannelCatalog('same-account', { groups: [], user_rate_status: 'loaded' })
    await store.login({ email: user.email, password: 'secret' })
    expect(readAvailableChannelCatalog('same-account')).toBeUndefined()
  })

  it('discards private catalog successes on logout before the same user signs in', async () => {
    vi.mocked(authAPI.login).mockResolvedValue(response)
    vi.mocked(authAPI.logout).mockResolvedValue(undefined)
    const store = useAuthStore.getState()
    await store.login({ email: user.email, password: 'secret' })
    cacheAvailableChannelCatalog('user-7-en', { groups: [], user_rate_status: 'loaded' })
    cacheAvailableChannelCatalog('actor-7-target-2-zh', { groups: [], user_rate_status: 'loaded' })
    await store.logout()
    await store.login({ email: user.email, password: 'secret' })
    expect(readAvailableChannelCatalog('user-7-en')).toBeUndefined()
    expect(readAvailableChannelCatalog('actor-7-target-2-zh')).toBeUndefined()
  })

  it('clears every persisted credential and timer on logout', async () => {
    useAuthStore.getState().setAuthFromResponse(response)
    vi.mocked(authAPI.logout).mockResolvedValue(undefined)
    await useAuthStore.getState().logout()
    for (const key of ['auth_token', 'auth_user', 'refresh_token', 'token_expires_at']) expect(localStorage.getItem(key)).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('clears private catalog data when adopting a new OAuth session', async () => {
    cacheAvailableChannelCatalog('previous-session', { groups: [], user_rate_status: 'loaded' })
    useAuthStore.getState().setAuthFromResponse({ ...response, access_token: 'oauth-session-token' })
    expect(readAvailableChannelCatalog('previous-session')).toBeUndefined()
  })

  it('restores refresh credentials without requiring a user request to authenticate', () => {
    localStorage.setItem('auth_token', 'saved-token')
    localStorage.setItem('auth_user', JSON.stringify(user))
    localStorage.setItem('refresh_token', 'saved-refresh')
    localStorage.setItem('token_expires_at', String(Date.now() + 3600000))
    useAuthStore.getState().checkAuth()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(useAuthStore.getState().refreshToken).toBe('saved-refresh')
  })

  it('persists and clears pending auth sessions', () => {
    const store = useAuthStore.getState()
    const pending = { token: 'pending', token_field: 'pending_auth_token' as const, provider: 'wechat', redirect: '/profile' }
    store.setPendingAuthSession(pending)
    expect(useAuthStore.getState().pendingAuthSession).toEqual(pending)
    expect(JSON.parse(localStorage.getItem('pending_auth_session')!)).toEqual(pending)
    store.setPendingAuthSession(null)
    expect(useAuthStore.getState().pendingAuthSession).toBeNull()
    expect(localStorage.getItem('pending_auth_session')).toBeNull()
  })

  it('restores tokenless pending OAuth adoption without authenticating', () => {
    const pending = { token: '', token_field: 'pending_oauth_token' as const, provider: 'oidc', redirect: '/welcome', adoption_required: true, suggested_display_name: 'OIDC Nick' }
    localStorage.setItem('pending_auth_session', JSON.stringify(pending))
    useAuthStore.getState().checkAuth()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().pendingAuthSession).toMatchObject(pending)
  })

  it('preserves pending auth when registration fails', async () => {
    const pending = { token: 'pending', token_field: 'pending_oauth_token' as const, provider: 'oidc', redirect: '/register' }
    useAuthStore.getState().setPendingAuthSession(pending)
    vi.mocked(authAPI.register).mockRejectedValue(new Error('Register failed'))
    await expect(useAuthStore.getState().register({ email: user.email, password: 'secret' })).rejects.toThrow('Register failed')
    expect(useAuthStore.getState().pendingAuthSession).toEqual(pending)
  })

  it.each([
    [{ ...user, role: 'admin' as const }, true],
    [{ ...user, role: 'user' as const }, false],
    [null, false],
  ])('derives administrator access from the current user %j', async (current, expected) => {
    if (!current) expect(useAuthStore.getState().isAdmin).toBe(false)
    else {
      vi.mocked(authAPI.login).mockResolvedValue({ ...response, user: current })
      await useAuthStore.getState().login({ email: user.email, password: 'secret' })
      expect(useAuthStore.getState().isAdmin).toBe(expected)
    }
  })

  it('refreshes user data and persists it', async () => {
    useAuthStore.getState().setAuthFromResponse(response)
    const updated = { ...user, username: 'updated-name' }
    vi.mocked(authAPI.getCurrentUser).mockResolvedValue({ data: updated })
    await useAuthStore.getState().refreshUser()
    expect(useAuthStore.getState().user).toEqual(updated)
    expect(JSON.parse(localStorage.getItem('auth_user')!)).toEqual(updated)
  })

  it('rejects refreshUser without an authenticated session', async () => {
    await expect(useAuthStore.getState().refreshUser()).rejects.toThrow('Not authenticated')
    expect(authAPI.getCurrentUser).not.toHaveBeenCalled()
  })

  it.each([
    [{ ...user, run_mode: 'simple' as const }, true],
    [{ ...user }, false],
  ])('derives simple mode from the current user %j', async (current, expected) => {
    vi.mocked(authAPI.login).mockResolvedValue({ ...response, user: current })
    await useAuthStore.getState().login({ email: user.email, password: 'secret' })
    expect(useAuthStore.getState().isSimpleMode).toBe(expected)
  })

  it('defaults to standard mode before any session is restored', () => {
    expect(useAuthStore.getState().isSimpleMode).toBe(false)
  })

  it('stores passkey credentials without replaying the assertion', async () => {
    vi.mocked(passkeyAPI.login).mockResolvedValue(response)
    expect((await useAuthStore.getState().loginWithPasskey({ turnstile_token: 'captcha' })).id).toBe(7)
    expect(passkeyAPI.login).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })
})
