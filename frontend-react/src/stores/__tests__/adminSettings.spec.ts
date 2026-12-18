import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getSettings, getConfig } = vi.hoisted(() => ({ getSettings: vi.fn(), getConfig: vi.fn() }))
vi.mock('@/api/admin/settings', () => ({ getSettings }))
vi.mock('@/api/admin/payment', () => ({ adminPaymentAPI: { getConfig } }))

async function loadStore() {
  vi.resetModules()
  const { useAdminSettingsStore } = await import('../adminSettings')
  return useAdminSettingsStore
}

describe('adminSettings store', () => {
  afterEach(() => vi.restoreAllMocks())

  beforeEach(() => {
    localStorage.clear()
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('uses cached values, fetches once, and persists successful settings', async () => {
    localStorage.setItem('ops_monitoring_enabled_cached', 'false')
    localStorage.setItem('ops_query_mode_default_cached', 'raw')
    localStorage.setItem('payment_enabled_cached', 'true')
    const useStore = await loadStore()
    const store = useStore.getState()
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
    expect(useStore.getState().loading).toBe(true)
    await store.fetch()
    expect(getSettings).toHaveBeenCalledTimes(1)
    await first
    await store.fetch()

    const current = useStore.getState()
    expect(current.opsMonitoringEnabled).toBe(true)
    expect(current.opsRealtimeMonitoringEnabled).toBe(false)
    expect(current.opsQueryModeDefault).toBe('preagg')
    expect(current.paymentEnabled).toBe(true)
    expect(current.customMenuItems).toEqual([{ id: 7, label: 'Catalog' }])
    expect(current.loaded).toBe(true)
    expect(current.loading).toBe(false)
    expect(localStorage.getItem('ops_monitoring_enabled_cached')).toBe('true')
    expect(localStorage.getItem('ops_realtime_monitoring_enabled_cached')).toBe('false')
    expect(localStorage.getItem('ops_query_mode_default_cached')).toBe('preagg')
    expect(localStorage.getItem('payment_enabled_cached')).toBe('true')
  })

  it('preserves cached values on failure and permits an explicit retry', async () => {
    localStorage.setItem('ops_monitoring_enabled_cached', 'false')
    const useStore = await loadStore()
    const store = useStore.getState()
    getSettings.mockRejectedValueOnce(new Error('offline'))
    await store.fetch()
    expect(useStore.getState().opsMonitoringEnabled).toBe(false)
    expect(useStore.getState().opsQueryModeDefault).toBe('auto')
    expect(useStore.getState().paymentEnabled).toBe(false)
    expect(useStore.getState().customMenuItems).toEqual([])
    expect(useStore.getState().loaded).toBe(true)
    expect(useStore.getState().loading).toBe(false)

    getSettings.mockResolvedValueOnce({ ops_monitoring_enabled: true })
    getConfig.mockResolvedValueOnce({ data: {} })
    await store.fetch(true)
    expect(getSettings).toHaveBeenCalledTimes(2)
    expect(useStore.getState().opsMonitoringEnabled).toBe(true)
    expect(useStore.getState().opsRealtimeMonitoringEnabled).toBe(true)
    expect(useStore.getState().paymentEnabled).toBe(false)
  })

  it('normalizes local overrides and disables Ops from the feature-gated event', async () => {
    const useStore = await loadStore()
    const store = useStore.getState()
    store.setOpsQueryModeDefaultLocal('')
    expect(useStore.getState().opsQueryModeDefault).toBe('auto')
    store.setOpsMonitoringEnabledLocal(false)
    store.setOpsRealtimeMonitoringEnabledLocal(false)
    store.setPaymentEnabledLocal(true)
    expect(useStore.getState().loaded).toBe(true)
    expect(localStorage.getItem('ops_monitoring_enabled_cached')).toBe('false')
    expect(localStorage.getItem('ops_realtime_monitoring_enabled_cached')).toBe('false')
    expect(localStorage.getItem('payment_enabled_cached')).toBe('true')

    window.dispatchEvent(new Event('ops-monitoring-disabled'))
    expect(useStore.getState().opsMonitoringEnabled).toBe(false)
  })

  it('falls back to defaults when cached storage is unreadable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    const useStore = await loadStore()
    expect(useStore.getState().opsMonitoringEnabled).toBe(true)
    expect(useStore.getState().opsQueryModeDefault).toBe('auto')
    expect(() => useStore.getState().setOpsMonitoringEnabledLocal(false)).not.toThrow()
    expect(useStore.getState().opsMonitoringEnabled).toBe(false)
  })
})
