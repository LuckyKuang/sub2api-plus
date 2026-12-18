import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils'
import OpsRuntimeSettingsCard from '../OpsRuntimeSettingsCard.vue'
import BaseDialog from '@/components/common/BaseDialog.vue'

const { opsAPI, showError, showSuccess } = vi.hoisted(() => ({
  opsAPI: { getAlertRuntimeSettings: vi.fn(), updateAlertRuntimeSettings: vi.fn() },
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ opsAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
enableAutoUnmount(afterEach)

const baseDialog = { name: 'BaseDialog', props: ['show'], template: '<div><slot /><slot name="footer" /></div>' }
function settings() {
  return {
    evaluation_interval_seconds: 60,
    thresholds: {
      sla_percent_min: 99.5,
      ttft_p99_ms_max: 500,
      request_error_rate_percent_max: 5,
      upstream_error_rate_percent_max: 5,
    },
    distributed_lock: { enabled: true, key: 'ops:alert:evaluator:leader', ttl_seconds: 30 },
    silencing: { enabled: false, global_until_rfc3339: '', global_reason: '', entries: [] },
  }
}
async function mountCard(value: unknown = settings()) {
  opsAPI.getAlertRuntimeSettings.mockResolvedValue(value)
  const wrapper = shallowMount(OpsRuntimeSettingsCard, { global: { stubs: { BaseDialog: baseDialog } } })
  await flushPromises()
  return wrapper
}
function dialog(wrapper: VueWrapper) {
  return wrapper.findComponent(BaseDialog)
}
function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find(item => item.text() === text)
  expect(found, `missing button ${text}`).toBeDefined()
  return found!
}

// Requirement: backend/internal/service/ops_settings.go defines the accepted
// runtime ranges; invalid or cancelled drafts must never reach the write API.
describe('OpsRuntimeSettingsCard validation and writes', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('accepts inclusive runtime boundaries and saves the complete settings once', async () => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    const numbers = wrapper.findAll('input[type="number"]')
    await numbers[0].setValue('1')
    await numbers[1].setValue('0')
    await numbers[2].setValue('0')
    await numbers[3].setValue('100')
    await numbers[4].setValue('100')
    await numbers[5].setValue('86400')
    opsAPI.updateAlertRuntimeSettings.mockResolvedValueOnce(settings())
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(opsAPI.updateAlertRuntimeSettings).toHaveBeenCalledTimes(1)
    expect(opsAPI.updateAlertRuntimeSettings).toHaveBeenCalledWith({
      evaluation_interval_seconds: 1,
      thresholds: {
        sla_percent_min: 0,
        ttft_p99_ms_max: 0,
        request_error_rate_percent_max: 100,
        upstream_error_rate_percent_max: 100,
      },
      distributed_lock: { enabled: true, key: 'ops:alert:evaluator:leader', ttl_seconds: 86400 },
      silencing: { enabled: false, global_until_rfc3339: '', global_reason: '', entries: [] },
    })
    expect(dialog(wrapper).props('show')).toBe(false)
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.runtime.saveSuccess')
  })

  it.each([
    [0, '0', 'admin.ops.runtime.validation.evalIntervalRange'],
    [0, '86401', 'admin.ops.runtime.validation.evalIntervalRange'],
    [1, '-1', 'admin.ops.runtime.validation.slaMinPercentRange'],
    [1, '101', 'admin.ops.runtime.validation.slaMinPercentRange'],
    [2, '-1', 'admin.ops.runtime.validation.ttftP99MaxRange'],
    [3, '101', 'admin.ops.runtime.validation.requestErrorRateMaxRange'],
    [4, '-1', 'admin.ops.runtime.validation.upstreamErrorRateMaxRange'],
  ] as const)('blocks invalid numeric input %s=%s without writing settings', async (index, value, message) => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    await wrapper.findAll('input[type="number"]')[index].setValue(value)
    expect(wrapper.text()).toContain(message)
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeDefined()
    expect(opsAPI.updateAlertRuntimeSettings).not.toHaveBeenCalled()
    expect(dialog(wrapper).props('show')).toBe(true)
  })

  it('requires a valid silencing expiry and rejects unknown severities before writing', async () => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    const silencingToggle = wrapper.findAll('label').find(label => label.text() === 'admin.ops.runtime.silencing.enabled')!
    await silencingToggle.get('input').setValue(true)
    await button(wrapper, 'admin.ops.runtime.silencing.entries.add').trigger('click')
    const entry = wrapper.findAll('.surface-subcard').filter(card => card.text().includes('admin.ops.runtime.silencing.entries.entryTitle')).at(-1)!
    const entryInputs = entry.findAll('input')
    await entryInputs[2].setValue('not-a-time')
    expect(wrapper.text()).toContain('admin.ops.runtime.silencing.entries.validation.untilFormat')
    await entryInputs[2].setValue('2026-01-05T00:00:00Z')
    await entryInputs[1].setValue('urgent, P4')
    expect(wrapper.text()).toContain('admin.ops.runtime.silencing.entries.validation.severitiesFormat')
    await button(wrapper, 'common.save').trigger('click')
    expect(opsAPI.updateAlertRuntimeSettings).not.toHaveBeenCalled()

    await entryInputs[1].setValue(' p0, P1, p0, p2 ')
    await entryInputs[2].setValue('2026-01-05T00:00:00Z')
    await entryInputs[0].setValue('42')
    await entryInputs[3].setValue('maintenance')
    opsAPI.updateAlertRuntimeSettings.mockResolvedValueOnce(settings())
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(opsAPI.updateAlertRuntimeSettings).toHaveBeenCalledWith(expect.objectContaining({
      silencing: expect.objectContaining({
        enabled: true,
        entries: [{ rule_id: 42, severities: ['P0', 'P1', 'P2'], until_rfc3339: '2026-01-05T00:00:00Z', reason: 'maintenance' }],
      }),
    }))
  })

  it('normalizes legacy settings only in a cancellable draft and does not persist them on cancel', async () => {
    const legacy = { evaluation_interval_seconds: 30 }
    const wrapper = await mountCard(legacy)
    await button(wrapper, 'common.edit').trigger('click')
    expect((wrapper.findAll('input[type="number"]')[0].element as HTMLInputElement).value).toBe('30')
    expect(wrapper.findAll('input[type="number"]').map(input => (input.element as HTMLInputElement).value)).toEqual([
      '30', '99.5', '500', '5', '5', '30',
    ])
    await button(wrapper, 'common.cancel').trigger('click')
    expect(dialog(wrapper).props('show')).toBe(false)
    expect(opsAPI.updateAlertRuntimeSettings).not.toHaveBeenCalled()
    await button(wrapper, 'common.edit').trigger('click')
    expect(wrapper.findAll('input[type="number"]').map(input => (input.element as HTMLInputElement).value)).toEqual([
      '30', '99.5', '500', '5', '5', '30',
    ])
  })

  it('keeps the editor and draft after a rejected save and permits a successful retry', async () => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    await wrapper.findAll('input[type="number"]')[0].setValue('120')
    opsAPI.updateAlertRuntimeSettings.mockRejectedValueOnce({ response: { data: { detail: 'write denied' } } })
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('write denied')
    expect(dialog(wrapper).props('show')).toBe(true)
    expect((wrapper.findAll('input[type="number"]')[0].element as HTMLInputElement).value).toBe('120')

    opsAPI.updateAlertRuntimeSettings.mockResolvedValueOnce(settings())
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(opsAPI.updateAlertRuntimeSettings).toHaveBeenCalledTimes(2)
    expect(dialog(wrapper).props('show')).toBe(false)
  })

  it('does not offer stale editing after a load failure and retries through refresh', async () => {
    opsAPI.getAlertRuntimeSettings.mockRejectedValueOnce(new Error('offline'))
    const wrapper = shallowMount(OpsRuntimeSettingsCard, { global: { stubs: { BaseDialog: baseDialog } } })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.ops.runtime.noData')
    expect(wrapper.findAll('button').filter(item => item.text() === 'common.edit')).toHaveLength(0)
    expect(showError).toHaveBeenCalledWith('admin.ops.runtime.loadFailed')

    opsAPI.getAlertRuntimeSettings.mockResolvedValueOnce(settings())
    await button(wrapper, 'common.refresh').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('60s')
    expect(button(wrapper, 'common.edit').attributes('disabled')).toBeUndefined()
    expect(opsAPI.updateAlertRuntimeSettings).not.toHaveBeenCalled()
  })
})
