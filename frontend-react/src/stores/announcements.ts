import { create } from 'zustand'
import announcementsAPI from '@/api/announcements'
import { adminSupportContext, supportRequestGeneration, supportTransitioning } from '@/utils/adminSupportContext'
import type { UserAnnouncement } from '@/types'

const THROTTLE_MS = 20 * 60 * 1000 // 20 minutes

interface AnnouncementState {
  announcements: UserAnnouncement[]
  loading: boolean
  currentPopup: UserAnnouncement | null
  fetchAnnouncements(force?: boolean): Promise<void>
  dismissPopup(): Promise<void>
  markAsRead(id: number): Promise<boolean | undefined>
  markAllAsRead(): Promise<boolean>
  reset(options?: { keepPersonalHistory: boolean }): void
}

// Session-scoped dedup set and queue are plain lookups, not reactive state.
let generation = 0
let nextPopupTimer: ReturnType<typeof setTimeout> | undefined
let lastFetchTime = 0
const shownPopupIds = new Set<number>()
let popupQueue: UserAnnouncement[] = []

export const unreadAnnouncementCount = (state: Pick<AnnouncementState, 'announcements'>): number =>
  state.announcements.filter(item => !item.read_at).length

export const useAnnouncementStore = create<AnnouncementState>((set, get) => {
  function showNextPopup(): void {
    if (adminSupportContext.value || popupQueue.length === 0) {
      set({ currentPopup: null })
      return
    }
    const next = popupQueue.shift()!
    shownPopupIds.add(next.id)
    set({ currentPopup: next })
  }

  function enqueueNewPopups(): void {
    if (adminSupportContext.value) return
    const newPopups = get().announcements.filter(item => item.notify_mode === 'popup' && !item.read_at && !shownPopupIds.has(item.id))
    if (newPopups.length === 0) return
    for (const popup of newPopups) {
      if (!popupQueue.some(queued => queued.id === popup.id)) popupQueue.push(popup)
    }
    if (!get().currentPopup && !nextPopupTimer) showNextPopup()
  }

  const markRead = (id: number) => set(state => ({
    announcements: state.announcements.map(item => item.id === id ? { ...item, read_at: new Date().toISOString() } : item),
  }))

  const store: AnnouncementState = {
    announcements: [],
    loading: false,
    currentPopup: null,
    async fetchAnnouncements(force = false) {
      const session = generation
      const scope = supportRequestGeneration()
      const now = Date.now()
      if (!force && lastFetchTime > 0 && now - lastFetchTime < THROTTLE_MS) return
      // Set immediately to prevent concurrent duplicate requests.
      lastFetchTime = now
      try {
        set({ loading: true })
        const all = await announcementsAPI.list(false)
        if (session !== generation || scope !== supportRequestGeneration()) return
        set({ announcements: all.slice(0, 20) })
        enqueueNewPopups()
      } catch (err) {
        if (session !== generation || scope !== supportRequestGeneration()) return
        // Revert the throttle timestamp on failure so a retry is allowed.
        lastFetchTime = 0
        console.error('Failed to fetch announcements:', err)
      } finally {
        if (session === generation && scope === supportRequestGeneration()) set({ loading: false })
      }
    },
    async dismissPopup() {
      const current = get().currentPopup
      if (!current) return
      set({ currentPopup: null })
      // Mark as read (fire-and-forget, UI already updated).
      if (!adminSupportContext.value) void get().markAsRead(current.id)
      // Show the next popup after a short delay.
      if (popupQueue.length > 0) {
        const scope = supportRequestGeneration()
        nextPopupTimer = setTimeout(() => {
          nextPopupTimer = undefined
          if (scope === supportRequestGeneration()) showNextPopup()
        }, 300)
      }
    },
    async markAsRead(id) {
      if (adminSupportContext.value || supportTransitioning.value) return
      const session = generation
      try {
        await announcementsAPI.markRead(id)
        if (session !== generation) return
        markRead(id)
        return true
      } catch (err) {
        if (session !== generation) return
        console.error('Failed to mark announcement as read:', err)
        return false
      }
    },
    async markAllAsRead() {
      if (adminSupportContext.value || supportTransitioning.value) return false
      const session = generation
      const unread = get().announcements.filter(item => !item.read_at)
      if (unread.length === 0) return false
      try {
        set({ loading: true })
        const results = await Promise.allSettled(unread.map(async item => {
          await announcementsAPI.markRead(item.id)
          if (session === generation) markRead(item.id)
        }))
        if (session !== generation) return false
        const failure = results.find(result => result.status === 'rejected')
        if (failure) throw (failure as PromiseRejectedResult).reason
        return true
      } catch (err) {
        console.error('Failed to mark all as read:', err)
        throw err
      } finally {
        if (session === generation) set({ loading: false })
      }
    },
    reset(options) {
      generation += 1
      clearTimeout(nextPopupTimer)
      lastFetchTime = 0
      nextPopupTimer = undefined
      if (!options?.keepPersonalHistory) shownPopupIds.clear()
      popupQueue = []
      set({ announcements: [], currentPopup: null, loading: false })
    },
  }
  return store
})

// Assistance view switches own a separate announcement scope.
adminSupportContext.subscribe(() => {
  const store = useAnnouncementStore.getState()
  store.reset({ keepPersonalHistory: true })
  if (adminSupportContext.value) void store.fetchAnnouncements(true)
})
