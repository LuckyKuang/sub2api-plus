/** React-side port of Vue composables/useImageTaskModes (module-level cache). */
import { computed, ref } from '@/lib/vueCompat'
import { getImageTaskModes, type ImageTaskModes } from '@/api/imageTasks'

const modes = ref<ImageTaskModes | null>(null)
const loading = ref(false)
let pending: Promise<void> | null = null
const CACHE_TTL_MS = 30_000
let loadedAt = 0

export async function refreshImageTaskModes(force = false): Promise<void> {
  if (!force && modes.value && Date.now() - loadedAt < CACHE_TTL_MS) return
  if (pending) return pending
  loading.value = true
  pending = getImageTaskModes()
    .then(value => { modes.value = value; loadedAt = Date.now() })
    .catch(() => { modes.value = null })
    .finally(() => { loading.value = false; pending = null })
  return pending
}

export function useImageTaskModes() {
  return {
    modes,
    loading,
    ordinaryAvailable: computed(() => modes.value?.ordinary.can_view === true),
    batchAvailable: computed(() => modes.value?.batch.can_view === true),
    anyAvailable: computed(() => modes.value?.ordinary.can_view === true || modes.value?.batch.can_view === true),
    ordinarySubmittable: computed(() => modes.value?.ordinary.can_submit === true),
    batchSubmittable: computed(() => modes.value?.batch.can_submit === true),
    refreshImageTaskModes,
  }
}
