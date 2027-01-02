import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAdminSupportViewStore } from '../adminSupportView'

// List all live accounts across pages, including disabled users, excluding deletions.
// Do not retain session credentials or publish a stale, mismatched or failed target.
// A subsequent visit must verify the target again.
const api = vi.hoisted(() => ({ list: vi.fn(), getProfile: vi.fn() }))
vi.mock('@/api/admin/users', () => ({ list: api.list }))
vi.mock('@/api/admin/supportView', () => ({ getProfile: api.getProfile }))
const store = useAdminSupportViewStore.getState
beforeEach(() => { store().reset(); vi.resetAllMocks() })

describe('administrator support target store', () => {
  it('loads every page and excludes soft-deleted accounts', async () => {
    api.list.mockResolvedValueOnce({ items: [{ id: 1 }, { id: 2, deleted_at: '2026-01-01' }], pages: 2 })
      .mockResolvedValueOnce({ items: [{ id: 1 }, { id: 3, status: 'disabled' }], pages: 2 })
    await store().loadAccounts()
    const filters = { include_subscriptions: false, sort_by: 'created_at', sort_order: 'desc' }
    expect(api.list.mock.calls).toEqual([[1, 1000, filters], [2, 1000, filters]])
    expect(store().accounts.map(user => user.id)).toEqual([1, 3])
  })
  it('stores target display metadata without any authentication state', async () => {
    api.getProfile.mockResolvedValueOnce({ id: 8, username: 'Target' })
    await store().loadTarget(8)
    expect(store().target).toEqual({ id: 8, username: 'Target' })
    expect(store()).not.toHaveProperty('token')
    expect(store()).not.toHaveProperty('user')
  })
  it('does not let an older target response replace the latest selection', async () => {
    const first = Promise.withResolvers<unknown>()
    api.getProfile.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ id: 9 })
    const old = store().loadTarget(8)
    await store().loadTarget(9)
    first.resolve({ id: 8 })
    await old
    expect(store().target?.id).toBe(9)
  })
  it('revalidates a cached target before each support page load', async () => {
    api.getProfile.mockResolvedValueOnce({ id: 8, username: 'Before' }).mockResolvedValueOnce({ id: 8, username: 'After' })
    await store().loadTarget(8)
    await store().loadTarget(8)
    expect(api.getProfile).toHaveBeenCalledTimes(2)
    expect(store().target?.username).toBe('After')
  })
  it('rejects mismatched profiles and discards a directory request pending at logout', async () => {
    api.getProfile.mockResolvedValueOnce({ id: 9 })
    await expect(store().loadTarget(8)).rejects.toThrow()
    expect(store().target).toBeNull()
    api.list.mockResolvedValueOnce({ items: [{ id: 5 }], pages: 2 })
    const loading = store().loadAccounts()
    store().reset()
    await loading
    expect(api.list).toHaveBeenCalledOnce()
    expect(store().accounts).toEqual([])
    expect(store().accountsLoading).toBe(false)
  })
})
