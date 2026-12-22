import { create } from 'zustand'
import type { CatalogView, PublicSettings, Toast, ToastType } from '@/types'
import { defaultConsoleAppearance, type ConsoleAppearance } from '@/types/appearance'
import { getPublicSettings } from '@/api/auth'
import { checkUpdates as checkUpdatesAPI, type ReleaseInfo, type VersionInfo } from '@/api/admin/system'
import { applyConsoleAppearance } from '@/utils/consoleAppearanceApply'

import { normalizeCatalogLayout } from '@/utils/catalogLayout'
import i18next from 'i18next'

interface AppState {
  sidebarScrollTop: number
  availableChannelsView: CatalogView
  setAvailableChannelsView(view: CatalogView): void
  setSidebarScrollTop(top: number): void
  setSidebarCollapsed(collapsed: boolean): void
  toggleMobileSidebar(): void
  withLoading<T>(operation: () => Promise<T>): Promise<T>
  withLoadingAndError<T>(operation: () => Promise<T>, message?: string): Promise<T | null>
  reset(): void
  clearAllToasts(): void
  clearPublicSettingsCache(): void
  showSuccess(message: string, duration?: number): string
  showError(message: string, duration?: number): string
  showInfo(message: string, duration?: number): string
  showWarning(message: string, duration?: number): string
  sidebarCollapsed: boolean
  mobileOpen: boolean
  loading: number
  toasts: Toast[]
  publicSettingsLoaded: boolean
  publicSettingsLoading: boolean
  cachedPublicSettings: PublicSettings | null
  consoleAppearance: ConsoleAppearance
  consoleAppearancePreview: ConsoleAppearance | null
  setAppearancePreview(value: ConsoleAppearance | null): void
  siteName: string
  siteLogo: string
  siteVersion: string
  versionLoaded: boolean
  versionLoading: boolean
  currentVersion: string
  latestVersion: string
  hasUpdate: boolean
  buildType: string
  releaseInfo: ReleaseInfo | null
  fetchVersion(force?: boolean): Promise<VersionInfo | null>
  invalidateVersionCheck(): void
  clearVersionCache(): void
  toggleSidebar(): void
  setMobileOpen(open: boolean): void
  setLoading(loading: boolean): void
  showToast(type: ToastType, message: string, duration?: number, options?: { title?: string }): string
  hideToast(id: string): void
  initFromInjectedConfig(): boolean
  fetchPublicSettings(force?: boolean): Promise<PublicSettings | null>
  setAppearance(appearance: ConsoleAppearance): void
}

let toastCounter = 0
let versionRequestId = 0
let settingsRequest: Promise<PublicSettings | null> | null = null
const timers = new Map<string, number>()
const defaultDurations: Record<ToastType, number> = { success: 3000, info: 3000, warning: 4000, error: 5000 }

export const availableChannelsLayout = (state: AppState) => normalizeCatalogLayout(state.cachedPublicSettings?.available_channels_layout)
export const modelPlazaLayout = (state: AppState) => normalizeCatalogLayout(state.cachedPublicSettings?.model_plaza_layout)

function applySettings(settings: PublicSettings, previous: AppState): Partial<AppState> {
  const appearance = settings.console_appearance || defaultConsoleAppearance()
  applyConsoleAppearance(previous.consoleAppearancePreview ?? appearance)
  window.__APP_CONFIG__ = settings
  return {
    availableChannelsView: availableChannelsLayout(previous) === normalizeCatalogLayout(settings.available_channels_layout)
      ? previous.availableChannelsView : 'card',
    cachedPublicSettings: settings,
    publicSettingsLoaded: true,
    publicSettingsLoading: false,
    consoleAppearance: appearance,
    siteName: settings.site_name || 'Sub2API Plus',
    siteLogo: settings.site_logo || '',
    siteVersion: settings.version || '',
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  sidebarCollapsed: false,
  sidebarScrollTop: 0,
  setSidebarScrollTop: sidebarScrollTop => set({ sidebarScrollTop }),
  setSidebarCollapsed: sidebarCollapsed => set({ sidebarCollapsed }),
  toggleMobileSidebar: () => set(state => ({ mobileOpen: !state.mobileOpen })),
  availableChannelsView: 'card',
  setAvailableChannelsView: availableChannelsView => {
    if (availableChannelsLayout(get()) === 'both') set({ availableChannelsView })
  },
  mobileOpen: false,
  loading: 0,
  toasts: [],
  publicSettingsLoaded: false,
  publicSettingsLoading: false,
  cachedPublicSettings: null,
  consoleAppearance: defaultConsoleAppearance(),
  consoleAppearancePreview: null,
  setAppearancePreview: value => {
    if (get().consoleAppearancePreview === value) return
    applyConsoleAppearance(value ?? get().consoleAppearance)
    set({ consoleAppearancePreview: value })
  },
  siteName: 'Sub2API Plus',
  siteLogo: '',
  siteVersion: '',
  versionLoaded: false,
  versionLoading: false,
  currentVersion: '',
  latestVersion: '',
  hasUpdate: false,
  buildType: 'source',
  releaseInfo: null,
  fetchVersion: async (force = false) => {
    // Late import avoids a cycle with auth.ts.
    const isAdmin = async () => (await import('@/stores/auth')).useAuthStore.getState().isAdmin
    if (!(await isAdmin())) {
      get().clearVersionCache()
      return null
    }
    const state = get()
    if (state.versionLoaded && !force) {
      return { current_version: state.currentVersion, latest_version: state.latestVersion, has_update: state.hasUpdate,
        build_type: state.buildType, release_info: state.releaseInfo || undefined, cached: true }
    }
    if (state.versionLoading) return null
    const requestId = versionRequestId
    set({ versionLoading: true })
    try {
      const data = await checkUpdatesAPI(force)
      if (requestId !== versionRequestId || !(await isAdmin())) return null
      set({ currentVersion: data.current_version, latestVersion: data.latest_version, hasUpdate: data.has_update,
        buildType: data.build_type || 'source', releaseInfo: data.release_info || null, versionLoaded: true })
      return data
    } catch (error) {
      console.error('Failed to fetch version:', error)
      return null
    } finally {
      if (requestId === versionRequestId) set({ versionLoading: false })
    }
  },
  // Drop a completed update check without wiping the visible current version.
  invalidateVersionCheck: () => {
    versionRequestId += 1
    set({ versionLoaded: false, versionLoading: false, hasUpdate: false })
  },
  clearVersionCache: () => {
    get().invalidateVersionCheck()
    set({ currentVersion: '', latestVersion: '', buildType: 'source', releaseInfo: null })
  },
  toggleSidebar: () => set(state => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setMobileOpen: mobileOpen => set({ mobileOpen }),
  setLoading: loading => set(state => ({ loading: Math.max(0, state.loading + (loading ? 1 : -1)) })),
  withLoading: async operation => {
    get().setLoading(true)
    try { return await operation() }
    finally { get().setLoading(false) }
  },
  withLoadingAndError: async (operation, message) => {
    try { return await get().withLoading(operation) }
    catch (error) {
      get().showError(message || (error instanceof Error && error.message) || i18next.t('common.unknownError'))
      return null
    }
  },
  reset: () => {
    get().clearAllToasts()
    set({ sidebarCollapsed: false, sidebarScrollTop: 0, mobileOpen: false, loading: 0 })
  },
  showSuccess: (text, duration = 3000) => get().showToast('success', text, duration),
  showInfo: (text, duration = 3000) => get().showToast('info', text, duration),
  showError: (text, duration = 5000) => get().showToast('error', text, duration),
  showWarning: (text, duration = 4000) => get().showToast('warning', text, duration),
  showToast: (type, message, duration, options) => {
    const id = `toast-${++toastCounter}`
    const resolvedDuration = duration === undefined ? defaultDurations[type] : duration
    const toast = { id, type, message, duration: resolvedDuration, title: options?.title, startTime: Date.now() }
    set(state => ({ toasts: [...state.toasts, toast] }))
    if (resolvedDuration && resolvedDuration > 0) timers.set(id, window.setTimeout(() => get().hideToast(id), resolvedDuration))
    return id
  },
  hideToast: id => {
    window.clearTimeout(timers.get(id))
    timers.delete(id)
    set(state => ({ toasts: state.toasts.filter(toast => toast.id !== id) }))
  },
  clearAllToasts: () => {
    for (const timer of timers.values()) window.clearTimeout(timer)
    timers.clear()
    set({ toasts: [] })
  },
  initFromInjectedConfig: () => {
    if (!window.__APP_CONFIG__) return false
    set(applySettings(window.__APP_CONFIG__, get()))
    return true
  },
  clearPublicSettingsCache: () => {
    settingsRequest = null
    delete window.__APP_CONFIG__
    set({ publicSettingsLoaded: false, publicSettingsLoading: false, cachedPublicSettings: null })
  },
  fetchPublicSettings: (force = false) => {
    if (settingsRequest) return settingsRequest
    if (!force && get().publicSettingsLoaded) return Promise.resolve(get().cachedPublicSettings)
    set({ publicSettingsLoading: true })
    const request: Promise<PublicSettings | null> = getPublicSettings().then(settings => {
      if (settingsRequest !== request) return null
      set(applySettings(settings, get()))
      return settings
    }).catch(() => {
      if (settingsRequest === request) set({ publicSettingsLoading: false })
      return null
    }).finally(() => {
      if (settingsRequest === request) settingsRequest = null
    })
    settingsRequest = request
    return request
  },
  setAppearance: appearance => {
    // A delayed pre-save read must not roll back the palette or finish a newer refresh.
    settingsRequest = null
    applyConsoleAppearance(appearance)
    if (window.__APP_CONFIG__) window.__APP_CONFIG__ = { ...window.__APP_CONFIG__, console_appearance: appearance }
    const settings = get().cachedPublicSettings
    set({
      publicSettingsLoading: false,
      consoleAppearance: appearance,
      cachedPublicSettings: settings && { ...settings, console_appearance: appearance },
    })
  },
}))

export const appStore = {
  get state() { return useAppStore.getState() },
  ...useAppStore.getState(),
}
