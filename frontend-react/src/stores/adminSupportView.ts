import { create } from 'zustand'
import { list as listUsers } from '@/api/admin/users'
import * as supportViewAPI from '@/api/admin/supportView'
import { adminSupportContext } from '@/utils/adminSupportContext'
import type { AdminUser } from '@/types'
import type { AdminSupportUser } from '@/api/admin/supportView'

interface AdminSupportViewState {
  accounts: AdminUser[]
  accountsLoaded: boolean
  accountsLoading: boolean
  accountsError: string
  target: AdminSupportUser | null
  loadAccounts(force?: boolean): Promise<void>
  loadTarget(userId: number): Promise<AdminSupportUser>
  clearTarget(): void
  reset(): void
}

let accountsRequest: Promise<void> | null = null
let targetRequestSequence = 0
let accountGeneration = 0

export const useAdminSupportViewStore = create<AdminSupportViewState>((set, get) => ({
  accounts: [],
  accountsLoaded: false,
  accountsLoading: false,
  accountsError: '',
  target: null,
  loadAccounts(force = false) {
    if (get().accountsLoaded && !force) return Promise.resolve()
    if (accountsRequest) return accountsRequest
    const generation = accountGeneration
    accountsRequest = (async () => {
      set({ accountsLoading: true, accountsError: '' })
      try {
        const collected: AdminUser[] = []
        let page = 1
        let pages = 1
        do {
          const response = await listUsers(page, 1000, { include_subscriptions: false, sort_by: 'created_at', sort_order: 'desc' })
          if (generation !== accountGeneration) return
          collected.push(...response.items.filter(user => !user.deleted_at))
          pages = Math.max(1, response.pages || 1)
          page += 1
        } while (page <= pages)
        const unique = new Map<number, AdminUser>()
        for (const user of collected) unique.set(user.id, user)
        set({ accounts: [...unique.values()], accountsLoaded: true })
      } catch (error) {
        if (generation !== accountGeneration) return
        set({ accountsError: error instanceof Error ? error.message : String(error) })
        throw error
      } finally {
        if (generation === accountGeneration) {
          set({ accountsLoading: false })
          accountsRequest = null
        }
      }
    })()
    return accountsRequest
  },
  reset() {
    accountGeneration += 1
    accountsRequest = null
    targetRequestSequence += 1
    set({ accounts: [], accountsLoaded: false, accountsLoading: false, accountsError: '', target: null })
  },
  async loadTarget(userId) {
    const sequence = ++targetRequestSequence
    const user = await supportViewAPI.getProfile(userId)
    if (user.id !== userId) throw new Error('The assistance profile did not match the requested user.')
    if (sequence === targetRequestSequence) set({ target: user })
    return user
  },
  clearTarget() {
    targetRequestSequence += 1
    set({ target: null })
  },
}))

// A different assistance target must never show the previous account's identity.
adminSupportContext.subscribe(() => {
  const target = useAdminSupportViewStore.getState().target
  const context = adminSupportContext.value
  if (!context || target?.id !== context.userId) useAdminSupportViewStore.getState().clearTarget()
})
