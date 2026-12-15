import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from './auth'
import { authAPI, passkeyAPI } from '@/api'

vi.mock('@/api', () => ({
  authAPI: { login: vi.fn(), login2FA: vi.fn(), register: vi.fn(), getCurrentUser: vi.fn(), logout: vi.fn() },
  passkeyAPI: { login: vi.fn() },
  isTotp2FARequired: (value: { requires_2fa?: boolean }) => value.requires_2fa === true,
}))

const user = { id: 7, username: 'Ada', email: 'ada@example.test', role: 'user', balance: 0, concurrency: 1, status: 'active', allowed_groups: null, balance_notify_enabled: false, balance_notify_threshold: null, balance_notify_extra_emails: [], created_at: '', updated_at: '' }
const response = { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer', user }

describe('auth session store', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); useAuthStore.getState().clearAuth(); vi.clearAllMocks() })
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

  it('clears local credentials even when server revocation fails', async () => {
    useAuthStore.getState().setAuthFromResponse(response)
    vi.mocked(authAPI.logout).mockRejectedValue(new Error('offline'))
    await expect(useAuthStore.getState().logout()).rejects.toThrow('offline')
    expect(localStorage.getItem('auth_token')).toBeNull()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('stores passkey credentials without replaying the assertion', async () => {
    vi.mocked(passkeyAPI.login).mockResolvedValue(response)
    expect((await useAuthStore.getState().loginWithPasskey({ turnstile_token: 'captcha' })).id).toBe(7)
    expect(passkeyAPI.login).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })
})
