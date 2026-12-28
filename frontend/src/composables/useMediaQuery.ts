import { useSyncExternalStore } from 'react'

/** React counterpart of @vueuse/core's useMediaQuery. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    callback => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {}
      const list = window.matchMedia(query)
      if (typeof list.addEventListener === 'function') {
        list.addEventListener('change', callback)
        return () => { if (typeof list.removeEventListener === 'function') list.removeEventListener('change', callback) }
      }
      list.addListener?.(callback)
      return () => list.removeListener?.(callback)
    },
    () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches,
    () => false,
  )
}
