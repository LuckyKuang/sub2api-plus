import { create } from 'zustand'
import { getActiveSubscriptions } from '@/api/subscriptions'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { onLocaleChanged } from '@/utils/localeRefresh'
import type { UserSubscription } from '@/types'

// Cache TTL: 60 seconds
const CACHE_TTL_MS = 60_000

interface SubscriptionState {
  activeSubscriptions: UserSubscription[]
  loading: boolean
  loaded: boolean
  lastFetchedAt: number | null
  fetchActiveSubscriptions(force?: boolean): Promise<UserSubscription[]>
  startPolling(): void
  stopPolling(): void
  clear(): void
  invalidateCache(): void
}

// Request generation counter invalidates stale in-flight responses.
let requestGeneration = 0
let activePromise: Promise<UserSubscription[]> | null = null
let pollerInterval: ReturnType<typeof setInterval> | null = null

export const hasActiveSubscriptions = (state: Pick<SubscriptionState, 'activeSubscriptions'>): boolean => state.activeSubscriptions.length > 0

export const useSubscriptionStore = create<SubscriptionState>((set, get) => ({
  activeSubscriptions: [],
  loading: false,
  loaded: false,
  lastFetchedAt: null,
  fetchActiveSubscriptions(force = false) {
    const now = Date.now()
    const state = get()
    if (!force && state.loaded && state.lastFetchedAt && now - state.lastFetchedAt < CACHE_TTL_MS) {
      return Promise.resolve(state.activeSubscriptions)
    }
    if (activePromise && !force) return activePromise
    const generation = ++requestGeneration
    set({ loading: true })
    const request: Promise<UserSubscription[]> = getActiveSubscriptions()
      .then(data => {
        const subscriptions = Array.isArray(data) ? data : []
        if (generation === requestGeneration) set({ activeSubscriptions: subscriptions, loaded: true, lastFetchedAt: Date.now() })
        return subscriptions
      })
      .catch(error => {
        console.error('Failed to fetch active subscriptions:', error)
        throw error
      })
      .finally(() => {
        if (activePromise === request) {
          set({ loading: false })
          activePromise = null
        }
      })
    activePromise = request
    return request
  },
  startPolling() {
    if (pollerInterval) return
    pollerInterval = setInterval(() => {
      get().fetchActiveSubscriptions(true).catch(error => console.error('Subscription polling failed:', error))
    }, 5 * 60 * 1000)
  },
  stopPolling() {
    if (pollerInterval) {
      clearInterval(pollerInterval)
      pollerInterval = null
    }
  },
  clear() {
    requestGeneration += 1
    activePromise = null
    get().stopPolling()
    set({ loading: false, activeSubscriptions: [], loaded: false, lastFetchedAt: null })
  },
  invalidateCache() {
    set({ lastFetchedAt: null })
  },
}))

adminSupportContext.subscribe(() => useSubscriptionStore.getState().clear())
onLocaleChanged(() => {
  const state = useSubscriptionStore.getState()
  if (state.loaded || activePromise) void state.fetchActiveSubscriptions(true).catch(() => undefined)
  else state.invalidateCache()
})
