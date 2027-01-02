import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@/types'
import { useAuthStore } from '../auth'

const api = vi.hoisted(() => ({ getCurrentUser: vi.fn(), login: vi.fn(), login2FA: vi.fn(), logout: vi.fn(), register: vi.fn(), passkeyLogin: vi.fn() }))
vi.mock('@/api', () => ({
  authAPI: { getCurrentUser: api.getCurrentUser, login: api.login, login2FA: api.login2FA, logout: api.logout, register: api.register },
  passkeyAPI: { login: api.passkeyLogin },
  isTotp2FARequired: () => false,
}))

const user = { id: 7, email: 'self@example.test', balance: 10, role: 'user' } as User
const admin = { id: 9, email: 'admin@example.test', balance: 20, role: 'admin' } as User

function establish(account: User = user) {
  localStorage.setItem('auth_token', 'token-1')
  localStorage.setItem('auth_user', JSON.stringify(account))
  useAuthStore.setState({ user: account, token: 'token-1', refreshToken: null, tokenExpiresAt: null, isAuthenticated: true, isAdmin: account.role === 'admin' })
}

function delayedProfile() {
  let resolve!: (value: { data: User }) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<{ data: User }>((ok, fail) => { resolve = ok; reject = fail })
  api.getCurrentUser.mockReturnValueOnce(promise)
  return { resolve, reject }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  useAuthStore.setState({ user: null, token: null, refreshToken: null, tokenExpiresAt: null, isAuthenticated: false, isAdmin: false })
  api.logout.mockResolvedValue(undefined)
})

describe('useAuthStore refreshUser session identity', () => {
  it('keeps the newer balance when an older profile read finishes last', async () => {
    establish()
    const delayed = delayedProfile()
    const old = useAuthStore.getState().refreshUser()
    api.getCurrentUser.mockResolvedValueOnce({ data: { ...user, balance: 120 } })
    await useAuthStore.getState().refreshUser()
    delayed.resolve({ data: { ...user, balance: 1 } })
    await old
    expect(useAuthStore.getState().user?.balance).toBe(120)
    expect(JSON.parse(localStorage.getItem('auth_user')!).balance).toBe(120)
  })

  it('still applies an earlier success when a newer read fails', async () => {
    establish()
    const delayed = delayedProfile()
    const old = useAuthStore.getState().refreshUser()
    api.getCurrentUser.mockRejectedValueOnce({ status: 503 })
    await expect(useAuthStore.getState().refreshUser()).rejects.toMatchObject({ status: 503 })
    delayed.resolve({ data: { ...user, balance: 80 } })
    await old
    expect(useAuthStore.getState().user?.balance).toBe(80)
  })

  it('does not write a profile read that finishes after logout', async () => {
    establish()
    const delayed = delayedProfile()
    const old = useAuthStore.getState().refreshUser()
    await useAuthStore.getState().logout()
    delayed.resolve({ data: user })
    await expect(old).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' })
    expect(useAuthStore.getState().user).toBeNull()
    expect(localStorage.getItem('auth_user')).toBeNull()
  })

  it('does not write an old session read over a newer login', async () => {
    establish()
    const delayed = delayedProfile()
    const old = useAuthStore.getState().refreshUser()
    useAuthStore.getState().setAuthFromResponse({ access_token: 'admin-token', token_type: 'Bearer', user: admin })
    delayed.resolve({ data: user })
    await expect(old).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' })
    expect(useAuthStore.getState().user).toEqual(admin)
    expect(JSON.parse(localStorage.getItem('auth_user')!)).toEqual(admin)
  })

  it.each([true, false])('accepts a rotated token only for the same stored user (same=%s)', async sameUser => {
    establish()
    const delayed = delayedProfile()
    const old = useAuthStore.getState().refreshUser()
    localStorage.setItem('auth_token', 'rotated-token')
    localStorage.setItem('auth_user', JSON.stringify(sameUser ? user : admin))
    delayed.resolve({ data: { ...user, balance: 125 } })
    if (sameUser) {
      await old
      expect(useAuthStore.getState().user?.balance).toBe(125)
    } else {
      await expect(old).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' })
      expect(JSON.parse(localStorage.getItem('auth_user')!)).toEqual(admin)
    }
  })
})
