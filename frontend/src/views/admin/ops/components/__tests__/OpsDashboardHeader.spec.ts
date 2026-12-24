import { beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount } from '@vue/test-utils'
import OpsDashboardHeader from '../OpsDashboardHeader.vue'
import { adminAPI } from '@/api'
import { opsAPI } from '@/api/admin/ops'
import { useAdminSettingsStore } from '@/stores'
import type { OpsDashboardOverview } from '@/api/admin/ops'

vi.mock('@/api', () => ({ adminAPI: { groups: { getAll: vi.fn().mockResolvedValue([]) } } }))
vi.mock('@/api/admin/ops', () => ({ opsAPI: { getRealtimeTrafficSummary: vi.fn().mockResolvedValue({ enabled: true, summary: null }) } }))
vi.mock('@/stores', async () => {
  const { reactive } = await import('vue')
  const state = reactive({ enabled: true })
  return { useAdminSettingsStore: () => ({
    get opsRealtimeMonitoringEnabled() { return state.enabled },
    setOpsRealtimeMonitoringEnabledLocal: (value: boolean) => { state.enabled = value },
  }) }
})
vi.mock('vue-i18n', async () => ({
  ...await vi.importActual<typeof import('vue-i18n')>('vue-i18n'),
  useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key })
}))

const overview = { tps: { avg: 242.7 } } as OpsDashboardOverview
function mountHeader(value = overview) {
  return mount(OpsDashboardHeader, {
    props: { overview: value, platform: '', groupId: null, timeRange: '1h', queryMode: 'auto', loading: false, lastUpdated: null },
    global: { stubs: { Select: true, HelpTooltip: true, BaseDialog: true, Icon: true } }
  })
}

describe('OpsDashboardHeader output TPS', () => {
  beforeEach(() => {
    useAdminSettingsStore().setOpsRealtimeMonitoringEnabledLocal(true)
    vi.clearAllMocks()
    vi.mocked(opsAPI.getRealtimeTrafficSummary).mockResolvedValue({ enabled: true, summary: null })
  })
  it('shows per-request P50, slower-tail percentiles and sample count separately from traffic TPS', async () => {
    const wrapper = mountHeader({ ...overview, output_tps: { p5: 2.35, p10: 3.7, p50: 55, avg: 277.75, sample_count: 4 } })
    await flushPromises()
    const card = wrapper.get('[data-testid="output-tps-card"]')
    expect(card.get('[data-testid="output-tps-p50"]').text()).toBe('55')
    expect(card.get('[data-testid="output-tps-p5"]').text()).toBe('2.4')
    expect(card.get('[data-testid="output-tps-p10"]').text()).toBe('3.7')
    expect(card.get('[data-testid="output-tps-avg"]').text()).toBe('278')
    expect(card.get('[data-testid="output-tps-samples"]').text()).toContain('4')
    expect(card.text()).toContain('tok/s (P50)')
    expect(card.text()).not.toContain('242.7')
    await wrapper.setProps({ fullscreen: true, overview: { ...overview, output_tps: { p5: 0.01, p10: 0.02, p50: 0.04, avg: 0.05, sample_count: 1 } } })
    expect(card.get('[data-testid="output-tps-p50"]').text()).toBe('0.04')
    expect(card.get('[data-testid="output-tps-samples"]').text()).toContain('1')
    wrapper.unmount()
  })

  it.each([undefined, null, { p5: null, p10: null, p50: null, avg: null, sample_count: 0 }])('shows missing output TPS as unavailable, not zero: %s', async (output_tps) => {
    const wrapper = mountHeader({ ...overview, output_tps })
    await flushPromises()
    for (const metric of ['p5', 'p10', 'p50', 'avg']) {
      expect(wrapper.get(`[data-testid="output-tps-${metric}"]`).text()).toBe('—')
    }
    expect(wrapper.get('[data-testid="output-tps-samples"]').text()).toContain(output_tps == null ? '—' : '0')
    wrapper.unmount()
  })

  it('embeds the 6 system health cards inside the left column under the overview card', async () => {
    const wrapper = mountHeader()
    await flushPromises()
    const overviewCard = wrapper.get('[data-testid="ops-overview-card"]')
    const systemGrid = wrapper.get('[data-testid="ops-system-health-grid"]')
    expect(overviewCard.element.parentElement).toBe(systemGrid.element.parentElement)
    expect(systemGrid.findAll('.surface-subcard')).toHaveLength(6)
    wrapper.unmount()
  })

  it('clears incompatible groups and rejects invalid group filter values', async () => {
    vi.mocked(adminAPI.groups.getAll).mockResolvedValueOnce([
      { id: 1, name: 'OpenAI', platform: 'openai' }, { id: 2, name: 'Claude', platform: 'claude' },
    ] as never)
    const wrapper = mountHeader()
    await flushPromises()
    await wrapper.setProps({ groupId: 2 })
    await flushPromises()
    const vm = wrapper.vm as unknown as { handlePlatformChange: (value: unknown) => void; handleGroupChange: (value: unknown) => void }
    await wrapper.setProps({ platform: 'openai' })
    await flushPromises()
    expect(wrapper.emitted('update:group')).toEqual([[null]])
    for (const value of [null, '', true, 'invalid', 0, -1]) vm.handleGroupChange(value)
    expect(wrapper.emitted('update:group')).toEqual([[null], [null], [null], [null], [null], [null], [null]])
    vm.handleGroupChange('12')
    expect(wrapper.emitted('update:group')?.at(-1)).toEqual([12])
    wrapper.unmount()
  })

  it('emits a complete custom range before switching modes and leaves the prior range untouched on cancel', async () => {
    const wrapper = mountHeader()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      handleTimeRangeChange: (value: string) => void
      handleCustomTimeRangeConfirm: () => void
      handleCustomTimeRangeCancel: () => void
      customStartTimeInput: string
      customEndTimeInput: string
    }
    vm.handleTimeRangeChange('custom')
    await flushPromises()
    vm.customStartTimeInput = '2026-07-14T01:00:00'
    vm.customEndTimeInput = '2026-07-14T02:00:00'
    vm.handleCustomTimeRangeConfirm()
    expect(wrapper.emitted('update:customTimeRange')).toEqual([['2026-07-14T01:00:00.000Z', '2026-07-14T02:00:00.000Z']])
    expect(wrapper.emitted('update:timeRange')).toEqual([['custom']])
    wrapper.emitted('update:timeRange')
    vm.handleTimeRangeChange('custom')
    await flushPromises()
    vm.handleCustomTimeRangeCancel()
    expect(wrapper.emitted('update:customTimeRange')).toHaveLength(1)
    expect(wrapper.emitted('update:timeRange')).toHaveLength(1)
    wrapper.unmount()
  })

  it('clears stale realtime values on failure and stops fetching after the feature is disabled upstream', async () => {
    expectConsoleDiagnostic('error', '[OpsDashboardHeader] Failed to load realtime traffic summary')
    vi.mocked(opsAPI.getRealtimeTrafficSummary).mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountHeader()
    await flushPromises()
    expect(wrapper.vm).toHaveProperty('realtimeTrafficSummary', null)
    expect(wrapper.vm).toHaveProperty('realtimeTrafficLoading', false)

    vi.mocked(opsAPI.getRealtimeTrafficSummary).mockResolvedValueOnce({ enabled: false } as never)
    await wrapper.setProps({ timeRange: '5m' })
    await flushPromises()
    expect(opsAPI.getRealtimeTrafficSummary).toHaveBeenLastCalledWith('1min', '', null)
    expect(wrapper.vm).toHaveProperty('realtimeTrafficSummary', expect.objectContaining({ window: '1min', qps: { current: 0, peak: 0, avg: 0 } }))
    const calls = vi.mocked(opsAPI.getRealtimeTrafficSummary).mock.calls.length
    await wrapper.setProps({ platform: 'openai' })
    await flushPromises()
    expect(opsAPI.getRealtimeTrafficSummary).toHaveBeenCalledTimes(calls)
    wrapper.unmount()
  })

})
