import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAnnouncementStore, unreadAnnouncementCount } from '@/stores/announcements'
import { useAppStore } from '@/stores/app'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { AnnouncementBell } from '../AnnouncementBell'

const { markRead, list } = vi.hoisted(() => ({ markRead: vi.fn(), list: vi.fn() }))
vi.mock('@/api/announcements', () => ({ default: { markRead, list } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// Success closes the detail and clears its unread indicator. Failed automatic
// and explicit reads must be retryable. Assistance and stale responses cannot
// write read status or report success under the wrong identity.
describe('announcement read confirmation', () => {
  const toasts = () => useAppStore.getState().toasts
  beforeEach(() => {
    markRead.mockReset()
    useAppStore.setState({ toasts: [] })
    useAnnouncementStore.setState({ announcements: [{
      id: 4, title: 'Notice', content: '**News**', notify_mode: 'silent', created_at: '2026-01-01T00:00:00Z', read_at: null,
    }] })
    list.mockResolvedValue(useAnnouncementStore.getState().announcements)
  })
  afterEach(() => {
    act(() => { setAdminSupportContext(null); useAnnouncementStore.getState().reset() })
    vi.restoreAllMocks()
  })
  function open() {
    render(<AnnouncementBell />)
    fireEvent.click(screen.getByRole('button', { name: 'announcements.title' }))
  }
  it('keeps a failed read confirmation open and only reports success after retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    markRead.mockRejectedValue(new Error('offline'))
    open()
    fireEvent.click(screen.getByText('Notice'))
    await waitFor(() => expect(toasts()).toHaveLength(1))
    fireEvent.click(screen.getByText('announcements.markRead'))
    await waitFor(() => expect(toasts()).toHaveLength(2))
    expect(markRead).toHaveBeenCalledTimes(2)
    expect(toasts().every(toast => toast.type === 'error')).toBe(true)
    expect(screen.getByText('News')).toBeVisible()
    expect(unreadAnnouncementCount(useAnnouncementStore.getState())).toBe(1)
    markRead.mockResolvedValue(undefined)
    fireEvent.click(screen.getByText('announcements.markRead'))
    await waitFor(() => expect(screen.queryByText('News')).toBeNull())
    expect(toasts().at(-1)).toMatchObject({ type: 'success', message: 'announcements.markedAsRead' })
    expect(unreadAnnouncementCount(useAnnouncementStore.getState())).toBe(0)
  })
  it('allows the assisted user’s detail to be viewed without implicit or explicit read receipts', async () => {
    await act(async () => setAdminSupportContext({ userId: 8, actorId: 76 }))
    open()
    expect(screen.getByText('announcements.markAllRead')).toBeDisabled()
    fireEvent.click(screen.getByText('Notice'))
    expect(screen.getByText('News')).toBeVisible()
    expect(screen.getByRole('button', { name: 'announcements.markRead' })).toBeDisabled()
    expect(markRead).not.toHaveBeenCalled()
    expect(toasts()).toEqual([])
  })
  it('does not report a late mark-all success after switching support targets', async () => {
    let done!: () => void
    markRead.mockReturnValue(new Promise<void>(resolve => { done = resolve }))
    open()
    fireEvent.click(screen.getByText('announcements.markAllRead'))
    expect(markRead).toHaveBeenCalledWith(4)
    await act(async () => {
      setAdminSupportContext({ userId: 8, actorId: 76 })
      useAnnouncementStore.getState().reset({ keepPersonalHistory: true })
      done()
    })
    expect(toasts()).toEqual([])
  })
})
