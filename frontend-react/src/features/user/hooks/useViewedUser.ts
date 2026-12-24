import { createContext, useContext } from 'react'
import { useAuthStore } from '@/stores/auth'
import type { User } from '@/types'

// Scope the verified target to the read-only page. Identity, permissions,
// refresh, and preferences always belong to the signed-in actor.
export const AssistedProfile = createContext<User | null>(null)

export function useViewedUser() {
  const actor = useAuthStore(state => state.user)
  return useContext(AssistedProfile) ?? actor
}
