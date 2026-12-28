import { onScopeDispose } from '@/lib/vueCompat'

const LOCALE_CHANGED = 'sub2api:locale-changed'

/** Vue-semantics port of utils/localeRefresh for use inside useSetup(). */
export function notifyLocaleChanged(): void {
  window.dispatchEvent(new Event(LOCALE_CHANGED))
}
export function useLocaleRefresh(refresh: () => void | Promise<unknown>): void {
  let active = true
  const listener = () => {
    void Promise.resolve().then(() => active ? refresh() : undefined).catch(() => {
      console.error('Failed to refresh translated data')
    })
  }
  window.addEventListener(LOCALE_CHANGED, listener)
  onScopeDispose(() => {
    active = false
    window.removeEventListener(LOCALE_CHANGED, listener)
  })
}
