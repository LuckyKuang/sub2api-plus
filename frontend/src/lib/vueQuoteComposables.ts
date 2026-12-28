/* Vue-semantics ports of composables/useGroupRateQuotes and useQuoteRefresh. */
import { ref, onScopeDispose } from '@/lib/vueCompat'
import { getKeyQuotes, type CatalogGroup } from '@/api/channels'

export function useGroupRateQuotes() {
  const groups = ref<CatalogGroup[]>([])
  const loading = ref(false)
  const failed = ref(false)
  let request = 0
  let controller: AbortController | undefined
  async function refresh() {
    const current = ++request
    controller?.abort()
    controller = new AbortController()
    groups.value = []
    loading.value = true
    failed.value = false
    try {
      const catalog = await getKeyQuotes({ signal: controller.signal })
      if (current !== request) return
      if (catalog.user_rate_status === 'unavailable') failed.value = true
      else groups.value = catalog.groups
    } catch {
      if (current === request) failed.value = true
    } finally {
      if (current === request) loading.value = false
    }
  }
  onScopeDispose(() => { request++; controller?.abort() })
  return { groups, loading, failed, refresh }
}

export function useQuoteRefresh(refresh: () => void | Promise<unknown>): void {
  let running = false
  let disposed = false
  const update = async () => {
    if (disposed || running || document.visibilityState === 'hidden') return
    running = true
    try { await refresh() } catch { /* The owning page renders its own error state. */ }
    finally { running = false }
  }
  const interval = window.setInterval(() => { void update() }, 60_000)
  window.addEventListener('focus', update)
  document.addEventListener('visibilitychange', update)
  onScopeDispose(() => {
    disposed = true
    window.clearInterval(interval)
    window.removeEventListener('focus', update)
    document.removeEventListener('visibilitychange', update)
  })
}
