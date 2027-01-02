import { useSyncExternalStore } from 'react'

function mediaQueryList(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  const list = window.matchMedia(query)
  return list && typeof list === 'object' ? list : null
}

/** React media-query hook. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    callback => {
      const list = mediaQueryList(query)
      if (!list) return () => {}
      if (typeof list.addEventListener === 'function') {
        list.addEventListener('change', callback)
        return () => { if (typeof list.removeEventListener === 'function') list.removeEventListener('change', callback) }
      }
      list.addListener?.(callback)
      return () => list.removeListener?.(callback)
    },
    () => !!mediaQueryList(query)?.matches,
    () => false,
  )
}
