import { create } from 'zustand'
import { authAPI, passkeyAPI, isTotp2FARequired, type LoginResponse } from '@/api'
import { getStoredUserID, refreshAuthTokens } from '@/api/tokenRefresh'
import type { User, LoginRequest, RegisterRequest, AuthResponse, ActionCaptchaRequestProof, TotpLogin2FARequest } from '@/types'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { clearAvailableChannelCatalogCache } from '@/utils/availableChannelCatalogCache'

export const AUTH_KEYS = { token: 'auth_token', refresh: 'refresh_token', user: 'auth_user', expires: 'token_expires_at', pending: 'pending_auth_session' } as const
export interface PendingAuthSession { token: string; token_field: 'pending_auth_token' | 'pending_oauth_token'; provider: string; redirect?: string; adoption_required?: boolean; suggested_display_name?: string; suggested_avatar_url?: string }

interface AuthState {
  user: User | null
  token: string | null
  refreshToken: string | null
  tokenExpiresAt: number | null
  runMode: 'standard' | 'simple'
  pendingAuthSession: PendingAuthSession | null
  isAuthenticated: boolean
  isAdmin: boolean
  isSimpleMode: boolean
  checkAuth(): void
  setAuthFromResponse(response: AuthResponse): void
  login(credentials: LoginRequest): Promise<LoginResponse>
  login2FA(request: TotpLogin2FARequest): Promise<User>
  loginWithPasskey(proof?: ActionCaptchaRequestProof): Promise<User>
  register(request: RegisterRequest): Promise<AuthResponse>
  refreshUser(): Promise<void>
  performTokenRefresh(): Promise<void>
  logout(): Promise<void>
  clearAuth(): void
  setPendingAuthSession(session: PendingAuthSession | null): void
  setRunMode(mode: 'standard' | 'simple'): void
}

function storedUser(): User | null {
  try { const raw = localStorage.getItem(AUTH_KEYS.user); return raw ? JSON.parse(raw) as User : null } catch { return null }
}
function storedPending(): PendingAuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_KEYS.pending)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<PendingAuthSession>
    if (!value.provider) { localStorage.removeItem(AUTH_KEYS.pending); return null }
    return { token: value.token || '', token_field: value.token_field === 'pending_oauth_token' ? 'pending_oauth_token' : 'pending_auth_token', provider: value.provider, redirect: value.redirect, adoption_required: value.adoption_required, suggested_display_name: value.suggested_display_name, suggested_avatar_url: value.suggested_avatar_url }
  } catch { localStorage.removeItem(AUTH_KEYS.pending); return null }
}
let refreshTimer: ReturnType<typeof setTimeout> | null = null
let userRefreshTimer: ReturnType<typeof setInterval> | null = null
// Profile reads from the timer, dashboard and payments can finish out of order.
// Token rotation keeps the session, while login, restoration and logout replace it.
let sessionVersion = 0
let profileRequest = 0
let appliedProfileRequest = 0

function sessionChangedError() {
  return Object.assign(new Error('Authentication session changed while refreshing.'), { code: 'AUTH_SESSION_CHANGED' })
}

function clearTimers(): void {
  if (refreshTimer) clearTimeout(refreshTimer)
  if (userRefreshTimer) clearInterval(userRefreshTimer)
  refreshTimer = null; userRefreshTimer = null
}

function scheduleRefresh(get: () => AuthState): void {
  if (refreshTimer) clearTimeout(refreshTimer)
  const state = get()
  if (!state.refreshToken || !state.tokenExpiresAt) return
  refreshTimer = setTimeout(() => { void state.performTokenRefresh().then(() => scheduleRefresh(get)).catch(() => undefined) }, Math.max(0, state.tokenExpiresAt - Date.now() - 120_000))
}

function sync(state: Pick<AuthState, 'user' | 'token'>): Pick<AuthState, 'isAuthenticated' | 'isAdmin'> {
  return { isAuthenticated: Boolean(state.token && state.user), isAdmin: state.user?.role === 'admin' }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  refreshToken: null,
  tokenExpiresAt: null,
  runMode: 'standard',
  pendingAuthSession: null,
  isAuthenticated: false,
  isAdmin: false,
  isSimpleMode: false,
  checkAuth: () => {
    const token = localStorage.getItem(AUTH_KEYS.token)
    const user = storedUser()
    const refreshToken = localStorage.getItem(AUTH_KEYS.refresh)
    const expires = Number(localStorage.getItem(AUTH_KEYS.expires))
    const pendingAuthSession = storedPending()
    if (token && localStorage.getItem(AUTH_KEYS.user) && !user) {
      for (const key of [AUTH_KEYS.token, AUTH_KEYS.refresh, AUTH_KEYS.user, AUTH_KEYS.expires]) localStorage.removeItem(key)
      set({ token: null, user: null, refreshToken: null, tokenExpiresAt: null, pendingAuthSession, isAuthenticated: false, isAdmin: false })
      return
    }
    if (token && user) sessionVersion++
    set({ token, user, refreshToken, tokenExpiresAt: Number.isFinite(expires) && expires > 0 ? expires : null, pendingAuthSession, ...sync({ token, user }) })
    if (token && user) {
      scheduleRefresh(get)
      if (userRefreshTimer) clearInterval(userRefreshTimer)
      userRefreshTimer = setInterval(() => { void get().refreshUser().catch(() => undefined) }, 60_000)
      void get().refreshUser().catch(() => undefined)
    }
  },
  setAuthFromResponse: response => {
    sessionVersion++
    clearAvailableChannelCatalogCache()
    localStorage.setItem(AUTH_KEYS.token, response.access_token)
    if (response.refresh_token) localStorage.setItem(AUTH_KEYS.refresh, response.refresh_token)
    if (response.expires_in) localStorage.setItem(AUTH_KEYS.expires, String(Date.now() + response.expires_in * 1000))
    localStorage.setItem(AUTH_KEYS.user, JSON.stringify(response.user))
    const runMode = (response.user as User & { run_mode?: 'standard' | 'simple' }).run_mode || get().runMode
    set({ token: response.access_token, refreshToken: response.refresh_token || null, tokenExpiresAt: response.expires_in ? Date.now() + response.expires_in * 1000 : null, user: response.user, runMode, isSimpleMode: runMode === 'simple', ...sync({ token: response.access_token, user: response.user }) })
    scheduleRefresh(get)
  },
  login: async credentials => {
    try {
      const response = await authAPI.login(credentials)
      if (!isTotp2FARequired(response)) get().setAuthFromResponse(response)
      return response
    } catch (error) { get().clearAuth(); throw error }
  },
  login2FA: async request => { try { const response = await authAPI.login2FA(request); get().setAuthFromResponse(response); return response.user } catch (error) { get().clearAuth(); throw error } },
  loginWithPasskey: async proof => { try { const response = await passkeyAPI.login(proof); get().setAuthFromResponse(response); return response.user } catch (error) { get().clearAuth(); throw error } },
  register: async request => { try { const response = await authAPI.register(request); get().setAuthFromResponse(response); return response } catch (error) { get().clearAuth(); throw error } },
  refreshUser: async () => {
    if (!get().isAuthenticated) throw new Error('Not authenticated')
    const session = sessionVersion
    const request = ++profileRequest
    const savedToken = localStorage.getItem(AUTH_KEYS.token)
    const response = await authAPI.getCurrentUser()
    const currentToken = localStorage.getItem(AUTH_KEYS.token)
    if (session !== sessionVersion || (savedToken !== currentToken && (!currentToken || getStoredUserID() !== response.data.id))) {
      throw sessionChangedError()
    }
    // A later request that failed does not supersede this successful read.
    if (request < appliedProfileRequest && get().user) return
    appliedProfileRequest = request
    const user = response.data; localStorage.setItem(AUTH_KEYS.user, JSON.stringify(user)); const runMode = (response.data as User & { run_mode?: 'standard' | 'simple' }).run_mode || get().runMode; set({ user, runMode, isSimpleMode: runMode === 'simple', ...sync({ user, token: get().token }) })
  },
  performTokenRefresh: async () => {
    if (!get().refreshToken) return
    const tokens = await refreshAuthTokens()
    set({ token: tokens.access_token, refreshToken: tokens.refresh_token, tokenExpiresAt: Date.now() + tokens.expires_in * 1000 })
    scheduleRefresh(get)
  },
  logout: async () => { try { await authAPI.logout() } finally { get().clearAuth() } },
  clearAuth: () => {
    sessionVersion++
    clearTimers()
    for (const key of [AUTH_KEYS.token, AUTH_KEYS.refresh, AUTH_KEYS.user, AUTH_KEYS.expires]) localStorage.removeItem(key)
    setAdminSupportContext(null)
    clearAvailableChannelCatalogCache()
    set({ user: null, token: null, refreshToken: null, tokenExpiresAt: null, runMode: 'standard', isSimpleMode: false, isAuthenticated: false, isAdmin: false })
  },
  setPendingAuthSession: pendingAuthSession => {
    if (pendingAuthSession) localStorage.setItem(AUTH_KEYS.pending, JSON.stringify(pendingAuthSession))
    else localStorage.removeItem(AUTH_KEYS.pending)
    set({ pendingAuthSession })
  },
  setRunMode: runMode => set({ runMode, isSimpleMode: runMode === 'simple' }),
}))

export const authStore = { get state() { return useAuthStore.getState() }, ...useAuthStore.getState() }
