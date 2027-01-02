/** Capabilities are identity-scoped; a late read can never cross sessions. */
import { useEffect, useState } from 'react'
import { getImageTaskModes, type ImageTaskModes } from '@/api/imageTasks'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext } from '@/utils/adminSupportContext'

let modes: ImageTaskModes | null = null
let loading = false
let scopeKey = ''
let pending: Promise<void> | null = null
const CACHE_TTL_MS = 30_000
let loadedAt = 0
let generation = 0
let authenticated = false
const listeners = new Set<() => void>()
function notify() { for (const listener of [...listeners]) listener() }

export async function refreshImageTaskModes(force = false): Promise<void> {
  if (!authenticated) return
  if (!force && modes && Date.now() - loadedAt < CACHE_TTL_MS) return
  if (pending) return pending
  const requestGeneration = generation
  loading = true
  notify()
  pending = getImageTaskModes()
    .then(value => {
      if (requestGeneration !== generation) return
      modes = value
      loadedAt = Date.now()
    })
    .catch(() => { if (requestGeneration === generation) modes = null })
    .finally(() => {
      if (requestGeneration !== generation) return
      loading = false
      pending = null
      notify()
    })
  return pending
}

function syncScope(): void {
  const auth = useAuthStore.getState()
  const next = JSON.stringify([auth.isAuthenticated ? auth.user?.id : null, adminSupportContext.value])
  authenticated = auth.isAuthenticated
  if (scopeKey === next) return
  generation++
  scopeKey = next
  modes = null
  pending = null
  loadedAt = 0
  loading = false
  if (auth.isAuthenticated) void refreshImageTaskModes()
}

export function useImageTaskModes() {
  const [, setVersion] = useState(0)
  syncScope()
  useEffect(() => {
    const refresh = () => setVersion(version => version + 1)
    listeners.add(refresh)
    const onStoreChange = () => { syncScope(); refresh() }
    const unsubscribeAuth = useAuthStore.subscribe(onStoreChange)
    const unsubscribeSupport = adminSupportContext.subscribe(onStoreChange)
    syncScope()
    refresh()
    return () => {
      listeners.delete(refresh)
      unsubscribeAuth()
      unsubscribeSupport()
    }
  }, [])
  return {
    modes,
    loading,
    scopeKey,
    ordinaryAvailable: modes?.ordinary.can_view === true,
    batchAvailable: modes?.batch.can_view === true,
    anyAvailable: modes?.ordinary.can_view === true || modes?.batch.can_view === true,
    ordinarySubmittable: modes?.ordinary.can_submit === true,
    batchSubmittable: modes?.batch.can_submit === true,
    refreshImageTaskModes,
  }
}
