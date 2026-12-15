import { beforeAll, describe, expect, it } from 'vitest'
import { queryKey } from './queryKeys'
import { useAuthStore } from '@/stores/auth'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { initI18n, setLocale } from '@/i18n'

describe('scoped query keys', () => {
  beforeAll(async () => { await initI18n() })
  it('changes with actor, assistance target and locale', async () => {
    useAuthStore.setState({ user: { id: 1 } as never })
    setAdminSupportContext(null)
    await setLocale('en')
    const personal = queryKey('user', 'keys', { page: 1 })
    setAdminSupportContext({ userId: 2, actorId: 1 })
    const support = queryKey('user', 'keys', { page: 1 })
    await setLocale('zh')
    const chinese = queryKey('user', 'keys', { page: 1 })
    expect(support).not.toEqual(personal)
    expect(chinese).not.toEqual(support)
    expect(personal).toEqual(['user', 1, 'self', 'en', 'keys', { page: 1 }])
    setAdminSupportContext(null)
  })
})
