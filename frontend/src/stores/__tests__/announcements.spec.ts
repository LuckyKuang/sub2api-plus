import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { unreadAnnouncementCount, useAnnouncementStore } from '../announcements'

// legacy announcements.support and announcements.markAll. Success shows unread popups in order.
// Failure preserves retryable items. Boundaries include 300 ms, 20 items and 20 minutes.
// No mutation, stale list, delayed popup or user-specific read state may cross assistance scopes.
const api = vi.hoisted(() => ({ list: vi.fn(), markRead: vi.fn() }))
vi.mock('@/api/announcements', () => ({ default: api }))
const store = useAnnouncementStore.getState
const assist = (userId: number) => setAdminSupportContext({ actorId: 1, userId })
const notice = (id: number) => ({ id, title: 'Notice ' + id, content: '', notify_mode: 'popup', read_at: null })
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.list.mockReset().mockImplementation(async () => [notice(1), notice(2)])
  api.markRead.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
  setAdminSupportContext(null)
  store().reset()
  vi.useRealTimers()
})

describe('assistance announcements', () => {
  it('keeps announcements read-only in the list without showing popups', async () => {
    assist(42)
    await vi.advanceTimersByTimeAsync(0)
    expect(store().announcements.map(item => item.id)).toEqual([1, 2])
    expect(unreadAnnouncementCount(store())).toBe(2)
    expect(store().currentPopup).toBeNull()
    await store().dismissPopup()
    await store().markAsRead(1)
    await store().markAllAsRead()
    expect(api.markRead).not.toHaveBeenCalled()
    expect(store().announcements[0].read_at).toBeNull()
    setAdminSupportContext(null)
    expect(store().announcements).toEqual([])
    expect(api.list).toHaveBeenCalledOnce()
  })

  it.each(['personal', 'assisted'])('discards a late %s response after switching targets', async from => {
    let resolve!: (value: unknown) => void
    api.list.mockReturnValueOnce(new Promise(done => { resolve = done })).mockResolvedValueOnce([notice(3)])
    if (from === 'personal') void store().fetchAnnouncements()
    else assist(42)
    assist(43)
    await vi.advanceTimersByTimeAsync(0)
    resolve([notice(1)])
    await vi.advanceTimersByTimeAsync(0)
    expect(store().announcements.map(item => item.id)).toEqual([3])
    expect(store().currentPopup).toBeNull()
    expect(api.markRead).not.toHaveBeenCalled()
  })

  it('clears delayed popups on entry and resumes with the next personal popup on exit', async () => {
    await store().fetchAnnouncements()
    expect(store().currentPopup?.id).toBe(1)
    await store().dismissPopup()
    expect(api.markRead.mock.calls).toEqual([[1]])
    assist(42)
    await vi.advanceTimersByTimeAsync(300)
    expect(store().currentPopup).toBeNull()
    expect(unreadAnnouncementCount(store())).toBe(2)
    setAdminSupportContext(null)
    await store().fetchAnnouncements()
    expect(store().currentPopup?.id).toBe(2)
    await store().dismissPopup()
    expect(api.markRead.mock.calls).toEqual([[1], [2]])
    expect(store().announcements[1].read_at).toBeTruthy()
    store().reset()
    await store().fetchAnnouncements()
    expect(store().currentPopup?.id).toBe(1)
  })

  it('preserves the 300ms interval when refreshing while a popup is queued', async () => {
    await store().fetchAnnouncements()
    await store().dismissPopup()
    await store().fetchAnnouncements(true)
    await vi.advanceTimersByTimeAsync(299)
    expect(store().currentPopup).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(store().currentPopup?.id).toBe(2)
    expect(api.markRead.mock.calls).toEqual([[1]])
  })

  it('retries a failed request immediately, limits the list and throttles successes', async () => {
    api.list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Array.from({ length: 21 }, (_, i) => notice(i + 1)))
    await store().fetchAnnouncements()
    expect(store().loading).toBe(false)
    await store().fetchAnnouncements()
    expect(store().announcements).toHaveLength(20)
    await vi.advanceTimersByTimeAsync(1199999)
    await store().fetchAnnouncements()
    expect(api.list).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    await store().fetchAnnouncements()
    expect(api.list).toHaveBeenCalledTimes(3)
  })
})

describe('mark all announcements read', () => {
  it('keeps successful results and retries only failed announcements', async () => {
    await store().fetchAnnouncements()
    const failure = new Error('offline')
    api.markRead.mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure)
    await expect(store().markAllAsRead()).rejects.toBe(failure)
    expect(store().announcements[0].read_at).toBeTruthy()
    expect(store().announcements[1].read_at).toBeFalsy()
    expect(unreadAnnouncementCount(store())).toBe(1)
    api.markRead.mockClear()
    await store().markAllAsRead()
    await store().markAllAsRead()
    expect(api.markRead.mock.calls).toEqual([[2]])
    expect(unreadAnnouncementCount(store())).toBe(0)
  })

  it('keeps loading until all submitted requests finish, even after a rejection', async () => {
    await store().fetchAnnouncements()
    const failure = new Error('offline')
    let finish!: () => void
    api.markRead.mockRejectedValueOnce(failure).mockReturnValueOnce(new Promise<void>(done => { finish = done }))
    const result = store().markAllAsRead().catch(error => error)
    await vi.advanceTimersByTimeAsync(0)
    expect(store().loading).toBe(true)
    finish()
    expect(await result).toBe(failure)
    expect(store().loading).toBe(false)
    expect(store().announcements[1].read_at).toBeTruthy()
  })

  it('does not mark a newly arrived announcement that was not submitted', async () => {
    api.list.mockResolvedValueOnce([notice(1)])
    await store().fetchAnnouncements()
    let finish!: () => void
    api.markRead.mockReturnValueOnce(new Promise<void>(done => { finish = done }))
    const result = store().markAllAsRead()
    await store().fetchAnnouncements(true)
    finish()
    await result
    expect(api.markRead.mock.calls).toEqual([[1]])
    expect(store().announcements[0].read_at).toBeTruthy()
    expect(store().announcements[1].read_at).toBeFalsy()
  })
})
