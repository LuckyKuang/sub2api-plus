/* Compatibility shims for transpiled Vue components that import Vue stores/composables. */
import { useAdminSettingsStore as useAdminSettingsStoreBase } from '@/stores/adminSettings'
import { useAppStore as useAppStoreBase } from '@/stores/app'
import { useAuthStore as useAuthStoreBase } from '@/stores/auth'
import { useOnboardingStore as useOnboardingStoreBase } from '@/stores/onboarding'
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from '@/lib/vueCompat'
import i18next from 'i18next'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'

function storeProxy<T extends object>(hook: { getState: () => T; subscribe: (listener: () => void) => () => void }, fallback?: () => Record<PropertyKey, unknown>): T {
  const version = ref(0)
  const unsubscribe = typeof hook.subscribe === 'function' ? hook.subscribe(() => { version.value += 1 }) : () => {}
  onUnmounted(() => unsubscribe())
  return new Proxy({} as T, {
    get(_target, key) {
      void version.value
      const state = hook.getState() as Record<PropertyKey, unknown>
      if (!(key in state) && fallback) {
        const extra = fallback()
        if (key in extra) return extra[key]
      }
      const value = state[key]
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(state) : value
    },
    set(_target, key, value) {
      const state = hook.getState() as Record<PropertyKey, unknown>
      if (typeof state[key] === 'function') {
        try { return (state[key] as (v: unknown) => unknown)(value) !== undefined } catch { return false }
      }
      const record = state as Record<PropertyKey, unknown>
      record[key] = value
      return true
    },
    has(_target, key) { return key in (hook.getState() as object) },
    ownKeys() { return Reflect.ownKeys(hook.getState() as object) },
    getOwnPropertyDescriptor(_target, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(hook.getState() as object, key)
      return descriptor ? { ...descriptor, configurable: true } : undefined
    },
  })
}

export function useAdminSettingsStore() {
  return storeProxy(useAdminSettingsStoreBase)
}
export function useAppStore() {
  return storeProxy(useAppStoreBase, () => ({
    apiBaseUrl: useAppStoreBase.getState().cachedPublicSettings?.api_base_url || '',
  }))
}
export function useAuthStore() {
  return storeProxy(useAuthStoreBase)
}

let currentLocation: { pathname: string; search: string; hash: string } = { pathname: '/', search: '', hash: '' }
let navigateImpl: ((to: any, options?: any) => void) | null = null
export function __setCompatLocation(location: { pathname: string; search: string; hash: string }, navigate: (to: any, options?: any) => void) {
  currentLocation = location
  navigateImpl = navigate
}
export function useRoute() {
  return new Proxy({} as Record<string, any>, {
    get(_target, key) {
      if (key === 'path') return currentLocation.pathname
      if (key === 'hash') return currentLocation.hash
      if (key === 'fullPath') return currentLocation.pathname + currentLocation.search + currentLocation.hash
      if (key === 'query') {
        const params = new URLSearchParams(currentLocation.search)
        return Object.fromEntries(params.entries())
      }
      return undefined
    },
  })
}
export function useRouter() {
  const go = (to: any, options?: any) => {
    if (typeof to === 'string') { navigateImpl?.(to, options); return }
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(to?.query || {})) {
      if (value == null) continue
      if (Array.isArray(value)) value.forEach(item => { if (item != null) params.append(key, String(item)) })
      else params.set(key, String(value))
    }
    const search = params.toString()
    navigateImpl?.((to?.pathname || currentLocation.pathname) + (search ? `?${search}` : '') + (to?.hash || ''), options)
  }
  return { push: go, replace: go, back: () => window.history.back(), go: (n: number) => window.history.go(n) }
}

export function useDebounceFn<T extends (...args: any[]) => any>(fn: T, delay = 200) {
  let timer: ReturnType<typeof setTimeout> | null = null
  const run = (...args: Parameters<T>) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; fn(...args) }, delay)
  }
  return Object.assign(run, { cancel: () => { if (timer) clearTimeout(timer); timer = null } })
}

export function useIntervalFn(fn: () => void, interval = 1000, immediate = true) {
  let timer: ReturnType<typeof setInterval> | null = null
  let active = false
  const pause = () => { if (timer) { clearInterval(timer); timer = null } active = false }
  const resume = () => { if (active) return; active = true; timer = setInterval(fn, interval) }
  if (immediate) resume()
  return { pause, resume, isActive: () => active }
}

// The root owns the palette so body-portalled controls share the page theme.
// Reference counting also covers overlapping layouts during route transitions.
const appearanceOwners = new WeakMap<HTMLElement, number>()
export function useProductAppearance(enabled: () => boolean = () => true) {
  let owned = false
  const release = () => {
    if (!owned) return
    owned = false
    const root = document.documentElement
    const remaining = (appearanceOwners.get(root) ?? 1) - 1
    if (remaining > 0) appearanceOwners.set(root, remaining)
    else {
      appearanceOwners.delete(root)
      root.removeAttribute('data-product-ui')
    }
  }
  const apply = (value: boolean) => {
    if (!value) { release(); return }
    if (owned) return
    owned = true
    const root = document.documentElement
    appearanceOwners.set(root, (appearanceOwners.get(root) ?? 0) + 1)
    root.setAttribute('data-product-ui', '')
  }
  watch(enabled, apply, { immediate: true })
  onUnmounted(release)
}
export function useRouteQuery() { return {} }
function isClipboardSupported(): boolean {
  return !!navigator.clipboard
}
function fallbackCopy(text: string): boolean {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', 'true')
  textarea.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
  document.body.appendChild(textarea)
  textarea.focus({ preventScroll: true })
  textarea.select()
  textarea.setSelectionRange(0, textarea.value.length)
  try { return document.execCommand('copy') } catch { return false } finally { document.body.removeChild(textarea) }
}
export function useClipboard() {
  const appStore = useAppStore()
  const copied = ref(false)
  const copyToClipboard = async (text: string, successMessage?: string): Promise<boolean> => {
    if (!text) return false
    let success = false
    if (isClipboardSupported()) {
      try { await navigator.clipboard.writeText(text); success = true } catch { success = fallbackCopy(text) }
    } else success = fallbackCopy(text)
    if (success) {
      copied.value = true
      appStore.showSuccess(successMessage || i18next.t('common.copiedToClipboard'))
      setTimeout(() => { copied.value = false }, 2000)
    } else appStore.showError(i18next.t('common.copyFailed'))
    return success
  }
  return { copied, copyToClipboard }
}
export function useDialogFocus() { /* focus management handled by React dialogs */ }
const userViewVersion = ref(0)
export function useUserView() {
  const readUser = () => {
    void userViewVersion.value
    const context = adminSupportContext.value
    const target = useAdminSupportViewStore.getState().target
    return context ? (target?.id === context.userId ? target : null) : useAuthStoreBase.getState().user
  }
  return {
    get user() { return readUser() },
    set user(value) {
      if (!adminSupportContext.value) useAuthStoreBase.setState({ user: value })
      userViewVersion.value += 1
    },
    get isAdmin() { void userViewVersion.value; return adminSupportContext.value ? useAdminSupportViewStore.getState().target?.role === 'admin' : useAuthStoreBase.getState().isAdmin },
    get isAuthenticated() { void userViewVersion.value; return useAuthStoreBase.getState().isAuthenticated },
    get isSimpleMode() { return useAuthStoreBase.getState().isSimpleMode },
    get token() { return adminSupportContext.value ? null : useAuthStoreBase.getState().token },
    async refreshUser() {
      const context = adminSupportContext.value
      const next = context
        ? await useAdminSupportViewStore.getState().loadTarget(context.userId)
        : await useAuthStoreBase.getState().refreshUser()
      userViewVersion.value += 1
      return next
    },
  }
}
export function useColumnPreferenceKey(base: string): string {
  const userId = useAuthStoreBase.getState().user?.id
  const target = adminSupportContext.value?.userId
  const key = `${base}:${userId ?? 'anonymous'}:${target ?? 'self'}`
  try {
    if (localStorage.getItem(key) == null) {
      const legacy = localStorage.getItem(base)
      if (legacy != null && Array.isArray(JSON.parse(legacy))) localStorage.setItem(key, legacy)
    }
  } catch { /* Restricted storage must not prevent reading usage. */ }
  return key
}
export function useAnchoredDropdown(anchor: { value: HTMLElement | null }, active: () => boolean) {
  const style = ref<Record<string, string>>({})
  let lastActive: boolean | undefined
  const update = () => {
    if (!active() || !anchor.value) return
    const rect = anchor.value.getBoundingClientRect()
    const gutter = 12
    const gap = 6
    const width = Math.min(Math.max(rect.width, 240), window.innerWidth - gutter * 2)
    const below = Math.max(0, window.innerHeight - rect.bottom - gap - gutter)
    const above = Math.max(0, rect.top - gap - gutter)
    const upward = below < 160 && above > below
    style.value = {
      position: 'fixed', margin: '0', width: `${width}px`, right: 'auto',
      left: `${Math.max(gutter, Math.min(rect.left, window.innerWidth - width - gutter))}px`,
      ...(upward ? { bottom: `${window.innerHeight - rect.top + gap}px` } : { top: `${rect.bottom + gap}px` }),
      maxHeight: `${Math.min(240, upward ? above : below)}px`,
    }
  }
  watch(active, async () => {
    if (active() === lastActive) return
    lastActive = active()
    await nextTick(); update()
  })
  onMounted(() => {
    lastActive = active()
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, { capture: true, passive: true } as AddEventListenerOptions)
  })
  onUnmounted(() => {
    window.removeEventListener('resize', update)
    window.removeEventListener('scroll', update, true)
  })
  return style
}
export function useStepUp() { return { ensure: async () => true } }
export function usePersistedPageSize() { return [20, () => {}] as const }


export function useDocumentDarkMode() {
  const dark = ref(typeof document !== 'undefined' && document.documentElement.classList.contains('dark'))
  if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(() => { dark.value = document.documentElement.classList.contains('dark') })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    onUnmounted(() => observer.disconnect())
  }
  return dark
}

export function useMediaQuery(query: string) {
  const matches = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : true
  const state = ref(matches)
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const media = window.matchMedia(query)
    const listener = (event: MediaQueryListEvent) => { state.value = event.matches }
    media.addEventListener?.('change', listener)
    onUnmounted(() => media.removeEventListener?.('change', listener))
  }
  return state
}

export { getModelsByPlatform } from '@/composables/useModelWhitelist'

export function useOnboardingStore() {
  return {
    isCurrentStep: (selector: string) => useOnboardingStoreBase.getState().isCurrentStep(selector),
    nextStep: (delay?: number) => useOnboardingStoreBase.getState().nextStep(delay),
  }
}


export function useTableSelection<T>({ rows, getId }: { rows: any; getId: (row: T) => number }) {
  const selectedSet = ref<Set<number>>(new Set())
  const selectedIds = computed(() => Array.from(selectedSet.value))
  const selectedCount = computed(() => selectedSet.value.size)
  const isSelected = (id: number) => selectedSet.value.has(id)
  const replaceSelectedSet = (next: Set<number>) => { selectedSet.value = next }
  const setSelectedIds = (ids: number[]) => { selectedSet.value = new Set(ids) }
  const select = (id: number) => { if (selectedSet.value.has(id)) return; const next = new Set(selectedSet.value); next.add(id); replaceSelectedSet(next) }
  const deselect = (id: number) => { if (!selectedSet.value.has(id)) return; const next = new Set(selectedSet.value); next.delete(id); replaceSelectedSet(next) }
  const toggle = (id: number) => { if (selectedSet.value.has(id)) deselect(id); else select(id) }
  const clear = () => { if (selectedSet.value.size) replaceSelectedSet(new Set()) }
  const removeMany = (ids: number[]) => { if (!ids.length || !selectedSet.value.size) return; const next = new Set(selectedSet.value); let changed = false; ids.forEach(id => { if (next.delete(id)) changed = true }); if (changed) replaceSelectedSet(next) }
  const allVisibleSelected = computed(() => rows.value.length > 0 && rows.value.every((row: T) => selectedSet.value.has(getId(row))))
  const toggleVisible = (checked: boolean) => { const next = new Set(selectedSet.value); rows.value.forEach((row: T) => { const id = getId(row); if (checked) next.add(id); else next.delete(id) }); replaceSelectedSet(next) }
  const batchUpdate = (updater: (draft: Set<number>) => void) => { const draft = new Set(selectedSet.value); updater(draft); replaceSelectedSet(draft) }
  const selectVisible = () => toggleVisible(true)
  return { selectedSet, selectedIds, selectedCount, isSelected, setSelectedIds, select, deselect, toggle, clear, removeMany, allVisibleSelected, toggleVisible, batchUpdate, selectVisible }
}
export { useSwipeSelect } from '@/composables/useSwipeSelect'
export { getPersistedPageSize } from '@/composables/usePersistedPageSize'
