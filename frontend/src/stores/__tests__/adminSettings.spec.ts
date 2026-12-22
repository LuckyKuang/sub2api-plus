import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { createPinia, setActivePinia } from 'pinia'
import { useAdminSettingsStore } from '../adminSettings'

const { getSettings, getConfig } = vi.hoisted(() => ({ getSettings: vi.fn(), getConfig: vi.fn() }))
vi.mock('@/api', () => ({ adminAPI: { settings: { getSettings }, payment: { getConfig } } }))

describe('adminSettings store', () => {
  afterEach(() => vi.restoreAllMocks())

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.resetAllMocks()
  })

  it('uses cached values, fetches once, and persists successful settings', async () => {
    localStorage.setItem('ops_monitoring_enabled_cached', 'false')
    localStorage.setItem('ops_query_mode_default_cached', 'raw')
    localStorage.setItem('payment_enabled_cached', 'true')
    const store = useAdminSettingsStore()
    expect(store.opsMonitoringEnabled).toBe(false)
    expect(store.opsQueryModeDefault).toBe('raw')
    expect(store.paymentEnabled).toBe(true)

    getSettings.mockResolvedValue({
      ops_monitoring_enabled: true,
      ops_realtime_monitoring_enabled: false,
      ops_query_mode_default: 'preagg',
      custom_menu_items: [{ id: 7, label: 'Catalog' }],
    })
    getConfig.mockResolvedValue({ data: { enabled: true } })
    const first = store.fetch()
    expect(store.loading).toBe(true)
    await store.fetch()
    expect(getSettings).toHaveBeenCalledTimes(1)
    await first
    await store.fetch()

    expect(store.opsMonitoringEnabled).toBe(true)
    expect(store.opsRealtimeMonitoringEnabled).toBe(false)
    expect(store.opsQueryModeDefault).toBe('preagg')
    expect(store.paymentEnabled).toBe(true)
    expect(store.customMenuItems).toEqual([{ id: 7, label: 'Catalog' }])
    expect(store.loaded).toBe(true)
    expect(store.loading).toBe(false)
    expect(localStorage.getItem('ops_monitoring_enabled_cached')).toBe('true')
    expect(localStorage.getItem('ops_realtime_monitoring_enabled_cached')).toBe('false')
    expect(localStorage.getItem('ops_query_mode_default_cached')).toBe('preagg')
    expect(localStorage.getItem('payment_enabled_cached')).toBe('true')
  })

  it('preserves cached values on failure and permits an explicit retry', async () => {
    expectConsoleDiagnostic('error', '[adminSettings] Failed to fetch settings:')
    localStorage.setItem('ops_monitoring_enabled_cached', 'false')
    const store = useAdminSettingsStore()
    getSettings.mockRejectedValueOnce(new Error('offline'))
    await store.fetch()
    expect(store.opsMonitoringEnabled).toBe(false)
    expect(store.opsQueryModeDefault).toBe('auto')
    expect(store.paymentEnabled).toBe(false)
    expect(store.customMenuItems).toEqual([])
    expect(store.loaded).toBe(true)
    expect(store.loading).toBe(false)

    getSettings.mockResolvedValueOnce({ ops_monitoring_enabled: true })
    getConfig.mockResolvedValueOnce({ data: {} })
    await store.fetch(true)
    expect(getSettings).toHaveBeenCalledTimes(2)
    expect(store.opsMonitoringEnabled).toBe(true)
    expect(store.opsRealtimeMonitoringEnabled).toBe(true)
    expect(store.paymentEnabled).toBe(false)
  })

  it('normalizes local overrides and disables Ops from the feature-gated event', () => {
    const store = useAdminSettingsStore()
    store.setOpsQueryModeDefaultLocal('')
    expect(store.opsQueryModeDefault).toBe('auto')
    store.setOpsMonitoringEnabledLocal(false)
    store.setOpsRealtimeMonitoringEnabledLocal(false)
    store.setPaymentEnabledLocal(true)
    expect(store.loaded).toBe(true)
    expect(localStorage.getItem('ops_monitoring_enabled_cached')).toBe('false')
    expect(localStorage.getItem('ops_realtime_monitoring_enabled_cached')).toBe('false')
    expect(localStorage.getItem('payment_enabled_cached')).toBe('true')

    window.dispatchEvent(new Event('ops-monitoring-disabled'))
    expect(store.opsMonitoringEnabled).toBe(false)
  })

  it('falls back to defaults when cached storage is unreadable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    const store = useAdminSettingsStore()
    expect(store.opsMonitoringEnabled).toBe(true)
    expect(store.opsQueryModeDefault).toBe('auto')
    expect(() => store.setOpsMonitoringEnabledLocal(false)).not.toThrow()
    expect(store.opsMonitoringEnabled).toBe(false)
  })
})
