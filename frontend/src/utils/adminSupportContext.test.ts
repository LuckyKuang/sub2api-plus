import { beforeEach, describe, expect, it } from 'vitest'
import { adminSupportContext, beginSupportTransition, endSupportTransition, rememberSupportImageKeys, setAdminSupportContext, supportImageFetch, supportReadOnlyError, supportReadURL, supportRequestGeneration, supportTransitioning } from './adminSupportContext'

describe('admin assistance scope', () => {
  beforeEach(() => { setAdminSupportContext(null); while (supportTransitioning.value) endSupportTransition() })

  it('allows only declared personal reads and maps them to the target user', () => {
    expect(supportReadURL('/keys?page=2', 42)).toBe('/admin/support/users/42/keys?page=2')
    expect(supportReadURL('/redeem/group-balances', 42)).toBe('/admin/support/users/42/redeem/group-balances')
    expect(supportReadURL('/auth/login', 42)).toBeNull()
    expect(supportReadURL('/admin/users', 42)).toBeNull()
  })

  it('rejects writes while a target transition is pending', () => {
    beginSupportTransition()
    expect(supportTransitioning.value).toBe(true)
    expect(supportReadOnlyError()).toMatchObject({ code: 'ADMIN_SUPPORT_READ_ONLY', status: 403 })
    endSupportTransition()
    expect(supportTransitioning.value).toBe(false)
  })

  it('invalidates late responses and image credentials when the target changes', async () => {
    setAdminSupportContext({ userId: 1, actorId: 9 })
    const first = supportRequestGeneration()
    rememberSupportImageKeys([{ id: 3, key: 'secret' }])
    setAdminSupportContext({ userId: 2, actorId: 9 })
    expect(supportRequestGeneration()).toBeGreaterThan(first)
    expect(adminSupportContext.value).toEqual({ userId: 2, actorId: 9 })
    await expect(supportImageFetch('/v1/images/generations', 'secret', { method: 'GET' }, path => path, path => path)).rejects.toThrow('not in the current assistance view')
  })
})
