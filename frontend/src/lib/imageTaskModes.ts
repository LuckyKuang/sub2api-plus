/** Capabilities are identity-scoped; a late read can never cross sessions. */
import { computed, onScopeDispose, ref } from '@/lib/compatRuntime'
import { getImageTaskModes, type ImageTaskModes } from '@/api/imageTasks'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext } from '@/utils/adminSupportContext'

const modes = ref<ImageTaskModes | null>(null)
const loading = ref(false)
const scopeKey = ref('')
let pending: Promise<void> | null = null
const CACHE_TTL_MS = 30_000
let loadedAt = 0
let generation = 0
let authenticated = false

export async function refreshImageTaskModes(force = false): Promise<void> {
  if (!authenticated) return
  if (!force && modes.value && Date.now() - loadedAt < CACHE_TTL_MS) return
  if (pending) return pending
  const requestGeneration = generation
  loading.value = true
  pending = getImageTaskModes()
    .then(value => {
      if (requestGeneration !== generation) return
      modes.value = value
      loadedAt = Date.now()
    })
    .catch(() => { if (requestGeneration === generation) modes.value = null })
    .finally(() => {
      if (requestGeneration !== generation) return
      loading.value = false
      pending = null
    })
  return pending
}

export function useImageTaskModes() {
  const syncScope = () => {
    const auth = useAuthStore.getState()
    const next = JSON.stringify([auth.isAuthenticated ? auth.user?.id : null, adminSupportContext.value])
    authenticated = auth.isAuthenticated
    if (scopeKey.value === next) return
    generation++
    scopeKey.value = next
    modes.value = null
    pending = null
    loadedAt = 0
    loading.value = false
    if (auth.isAuthenticated) void refreshImageTaskModes()
  }
  const unsubscribeAuth = useAuthStore.subscribe(syncScope)
  const unsubscribeSupport = adminSupportContext.subscribe(syncScope)
  onScopeDispose(() => { unsubscribeAuth(); unsubscribeSupport() })
  syncScope()
  return {
    modes,
    loading,
    scopeKey,
    ordinaryAvailable: computed(() => modes.value?.ordinary.can_view === true),
    batchAvailable: computed(() => modes.value?.batch.can_view === true),
    anyAvailable: computed(() => modes.value?.ordinary.can_view === true || modes.value?.batch.can_view === true),
    ordinarySubmittable: computed(() => modes.value?.ordinary.can_submit === true),
    batchSubmittable: computed(() => modes.value?.batch.can_submit === true),
    refreshImageTaskModes,
  }
}
