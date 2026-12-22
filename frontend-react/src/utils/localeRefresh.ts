import { useEffect } from 'react'

const LOCALE_CHANGED = 'sub2api:locale-changed'

export function notifyLocaleChanged(): void {
  window.dispatchEvent(new Event(LOCALE_CHANGED))
}

/** Non-hook subscription for stores; returns the unsubscribe function. */
export function onLocaleChanged(listener: () => void): () => void {
  window.addEventListener(LOCALE_CHANGED, listener)
  return () => window.removeEventListener(LOCALE_CHANGED, listener)
}

export function useLocaleRefresh(refresh: () => void | Promise<unknown>): void {
  useEffect(() => {
    let active = true
    const listener = () => {
      void Promise.resolve().then(() => active ? refresh() : undefined).catch(() => console.error('Failed to refresh translated data'))
    }
    window.addEventListener(LOCALE_CHANGED, listener)
    return () => { active = false; window.removeEventListener(LOCALE_CHANGED, listener) }
  }, [refresh])
}
