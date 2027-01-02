import { create } from 'zustand'
import { getSettings } from '@/api/admin/settings'
import { adminPaymentAPI } from '@/api/admin/payment'
import type { CustomMenuItem } from '@/types'

function readCachedBool(key: string, defaultValue: boolean): boolean {
  try {
    const raw = localStorage.getItem(key)
    if (raw === 'true') return true
    if (raw === 'false') return false
  } catch { /* ignore localStorage failures */ }
  return defaultValue
}
function writeCachedBool(key: string, value: boolean): void {
  try { localStorage.setItem(key, value ? 'true' : 'false') } catch { /* ignore */ }
}
function readCachedString(key: string, defaultValue: string): string {
  try {
    const raw = localStorage.getItem(key)
    if (typeof raw === 'string' && raw.length > 0) return raw
  } catch { /* ignore */ }
  return defaultValue
}
function writeCachedString(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch { /* ignore */ }
}

interface AdminSettingsState {
  loaded: boolean
  loading: boolean
  opsMonitoringEnabled: boolean
  opsRealtimeMonitoringEnabled: boolean
  opsQueryModeDefault: string
  paymentEnabled: boolean
  customMenuItems: CustomMenuItem[]
  fetch(force?: boolean): Promise<void>
  setOpsMonitoringEnabledLocal(value: boolean): void
  setOpsRealtimeMonitoringEnabledLocal(value: boolean): void
  setPaymentEnabledLocal(value: boolean): void
  setOpsQueryModeDefaultLocal(value: string): void
}

export const useAdminSettingsStore = create<AdminSettingsState>((set, get) => ({
  loaded: false,
  loading: false,
  // Default open, but honor the cached value to reduce UI flicker on first paint.
  opsMonitoringEnabled: readCachedBool('ops_monitoring_enabled_cached', true),
  opsRealtimeMonitoringEnabled: readCachedBool('ops_realtime_monitoring_enabled_cached', true),
  opsQueryModeDefault: readCachedString('ops_query_mode_default_cached', 'auto'),
  paymentEnabled: readCachedBool('payment_enabled_cached', false),
  customMenuItems: [],
  async fetch(force = false) {
    if (get().loaded && !force) return
    if (get().loading) return
    set({ loading: true })
    try {
      const [settings, payment] = await Promise.all([getSettings(), adminPaymentAPI.getConfig()])
      const ops = settings.ops_monitoring_enabled ?? true
      const realtime = settings.ops_realtime_monitoring_enabled ?? true
      const queryMode = settings.ops_query_mode_default || 'auto'
      const paymentEnabled = payment.data?.enabled ?? false
      writeCachedBool('ops_monitoring_enabled_cached', ops)
      writeCachedBool('ops_realtime_monitoring_enabled_cached', realtime)
      writeCachedString('ops_query_mode_default_cached', queryMode)
      writeCachedBool('payment_enabled_cached', paymentEnabled)
      set({
        opsMonitoringEnabled: ops,
        opsRealtimeMonitoringEnabled: realtime,
        opsQueryModeDefault: queryMode,
        paymentEnabled,
        customMenuItems: Array.isArray(settings.custom_menu_items) ? settings.custom_menu_items : [],
        loaded: true,
      })
    } catch (err) {
      // Keep the cached/default value: never flip the UI on a transient failure.
      set({ loaded: true })
      console.error('[adminSettings] Failed to fetch settings:', err)
    } finally {
      set({ loading: false })
    }
  },
  setOpsMonitoringEnabledLocal(value) {
    writeCachedBool('ops_monitoring_enabled_cached', value)
    set({ opsMonitoringEnabled: value, loaded: true })
  },
  setOpsRealtimeMonitoringEnabledLocal(value) {
    writeCachedBool('ops_realtime_monitoring_enabled_cached', value)
    set({ opsRealtimeMonitoringEnabled: value, loaded: true })
  },
  setPaymentEnabledLocal(value) {
    writeCachedBool('payment_enabled_cached', value)
    set({ paymentEnabled: value, loaded: true })
  },
  setOpsQueryModeDefaultLocal(value) {
    const next = value || 'auto'
    writeCachedString('ops_query_mode_default_cached', next)
    set({ opsQueryModeDefault: next, loaded: true })
  },
}))

// Keep the UI consistent when a feature-gated 404 reveals that ops is disabled
// (event dispatched from the API client interceptor).
if (typeof window !== 'undefined') {
  window.addEventListener('ops-monitoring-disabled', () => useAdminSettingsStore.getState().setOpsMonitoringEnabledLocal(false))
}
