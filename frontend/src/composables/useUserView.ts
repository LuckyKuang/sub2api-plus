import { useAuthStore } from '@/stores/auth'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { useSignal } from '@/lib/useSignal'
import { adminSupportContext } from '@/utils/adminSupportContext'
import type { User } from '@/types'

// Presentation identity only. The authentication store and its persisted
// session always retain the real administrator.
export function useUserView(): { user: User | null } {
  const actor = useAuthStore(state => state.user)
  const context = useSignal(adminSupportContext)
  const target = useAdminSupportViewStore(state => state.target)
  return { user: context ? (target?.id === context.userId ? target : null) : actor }
}
