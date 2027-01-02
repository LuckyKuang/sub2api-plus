import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { establishSession } from '../auth-utils'

const api = vi.hoisted(() => ({ getCurrentUser: vi.fn() }))
vi.mock('@/api/auth', () => ({ getCurrentUser: api.getCurrentUser }))

const tokens = { access_token: 'new-access', token_type: 'Bearer' }
const user = { id: 7, email: 'self@example.test', balance: 10, role: 'user' }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  useAuthStore.setState({ user: null, token: null, refreshToken: null, tokenExpiresAt: null, isAuthenticated: false, isAdmin: false })
})

describe('establishSession session identity', () => {
  it('commits the loaded owner when no newer session replaced it', async () => {
    api.getCurrentUser.mockResolvedValue({ data: user })
    await establishSession(tokens)
    expect(useAuthStore.getState().user).toEqual(user)
    expect(useAuthStore.getState().token).toBe('new-access')
    expect(localStorage.getItem('auth_token')).toBe('new-access')
  })

  it('does not replace a session created while the owner was loading', async () => {
    let resolve!: (value: { data: typeof user }) => void
    api.getCurrentUser.mockReturnValue(new Promise(ok => { resolve = ok }))
    const pending = establishSession(tokens)
    useAuthStore.getState().setAuthFromResponse({ access_token: 'admin-access', token_type: 'Bearer', user: { ...user, id: 9, role: 'admin' } })
    resolve({ data: user })
    await pending
    expect(useAuthStore.getState().user).toMatchObject({ id: 9, role: 'admin' })
    expect(useAuthStore.getState().token).toBe('admin-access')
  })

  it('drops the response when the page deactivated it', async () => {
    let active = true
    let resolve!: (value: { data: typeof user }) => void
    api.getCurrentUser.mockReturnValue(new Promise(ok => { resolve = ok }))
    const pending = establishSession(tokens, () => active)
    active = false
    resolve({ data: user })
    await pending
    expect(useAuthStore.getState().user).toBeNull()
  })
})
