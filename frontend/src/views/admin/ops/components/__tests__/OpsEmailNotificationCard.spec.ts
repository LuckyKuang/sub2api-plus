import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils'
import OpsEmailNotificationCard from '../OpsEmailNotificationCard.vue'
import BaseDialog from '@/components/common/BaseDialog.vue'

const { opsAPI, showError, showSuccess } = vi.hoisted(() => ({
  opsAPI: { getEmailNotificationConfig: vi.fn(), updateEmailNotificationConfig: vi.fn() },
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ opsAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
enableAutoUnmount(afterEach)

const baseDialog = { name: 'BaseDialog', props: ['show'], template: '<div><slot /><slot name="footer" /></div>' }
function config() {
  return {
    alert: {
      enabled: true, recipients: ['ops@example.com'], min_severity: 'critical',
      rate_limit_per_hour: 10, batching_window_seconds: 30, include_resolved_alerts: false,
    },
    report: {
      enabled: true, recipients: ['reports@example.com'],
      daily_summary_enabled: false, daily_summary_schedule: '0 9 * * *',
      weekly_summary_enabled: false, weekly_summary_schedule: '0 9 * * 1',
      error_digest_enabled: false, error_digest_schedule: '0 9 * * *', error_digest_min_count: 10,
      account_health_enabled: false, account_health_schedule: '0 9 * * *', account_health_error_rate_threshold: 10,
    },
  }
}
async function mountCard(value: unknown = config()) {
  opsAPI.getEmailNotificationConfig.mockResolvedValue(value)
  const wrapper = shallowMount(OpsEmailNotificationCard, { global: { stubs: { BaseDialog: baseDialog, Select: true } } })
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

// Requirement: backend/internal/service/ops_settings.go owns non-negative
// notification limits; enabled reports require recipients and valid cron input.
describe('OpsEmailNotificationCard recipient and schedule boundaries', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('normalizes and deduplicates recipients only in the draft, and cancel writes nothing', async () => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    const inputs = wrapper.findAll('input[type="email"]')
    await inputs[0].setValue('  OPS@Example.com ')
    await button(wrapper, 'common.add').trigger('click')
    expect(wrapper.text().match(/ops@example.com/g)).toHaveLength(1)
    await inputs[0].setValue('oncall@example.com')
    await inputs[0].trigger('keydown.enter')
    expect(wrapper.text()).toContain('oncall@example.com')
    expect((inputs[0].element as HTMLInputElement).value).toBe('')

    await inputs[1].setValue('bad-address')
    await wrapper.findAll('button').filter(item => item.text() === 'common.add')[1].trigger('click')
    expect(wrapper.text()).toContain('common.invalidEmail')
    expect(wrapper.text()).not.toContain('bad-address')
    await button(wrapper, 'common.cancel').trigger('click')
    expect(opsAPI.updateEmailNotificationConfig).not.toHaveBeenCalled()
    expect(dialog(wrapper).props('show')).toBe(false)

    await button(wrapper, 'common.edit').trigger('click')
    expect(wrapper.text()).not.toContain('oncall@example.com')
    expect(wrapper.text()).toContain('ops@example.com')
  })

  it('blocks recipient-free enabled notifications and invalid rate, batch, digest and threshold values', async () => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    const recipientRemove = wrapper.findAll('span').find(span => span.text().includes('ops@example.com'))!.get('button')
    await recipientRemove.trigger('click')
    expect(wrapper.text()).toContain('admin.ops.email.validation.alertRecipientsRequired')
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeDefined()

    const numbers = wrapper.findAll('input[type="number"]')
    const boundaries: Array<[number, string, string]> = [
      [0, '-1', 'admin.ops.email.validation.rateLimitRange'],
      [1, '86401', 'admin.ops.email.validation.batchWindowRange'],
      [2, '-1', 'admin.ops.email.validation.digestMinCountRange'],
      [3, '100.1', 'admin.ops.email.validation.accountHealthThresholdRange'],
    ]
    for (const [index, value, message] of boundaries) {
      await numbers[index].setValue(value)
      expect(wrapper.text()).toContain(message)
    }
    await button(wrapper, 'common.save').trigger('click')
    expect(opsAPI.updateEmailNotificationConfig).not.toHaveBeenCalled()
    expect(dialog(wrapper).props('show')).toBe(true)
  })

  it('validates cron only for enabled reports and accepts inclusive numeric boundaries', async () => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    const checkboxes = wrapper.findAll('input[type="checkbox"]')
    await checkboxes[3].setValue(true)
    const textInputs = wrapper.findAll('input[type="text"]')
    await textInputs[0].setValue('0 9 * *')
    expect(wrapper.text()).toContain('admin.ops.email.validation.cronFormat')
    await textInputs[0].setValue('   ')
    expect(wrapper.text()).toContain('admin.ops.email.validation.cronRequired')

    await textInputs[0].setValue('0 9 * * *')
    const numbers = wrapper.findAll('input[type="number"]')
    for (const [index, value] of [[0, '0'], [1, '86400'], [2, '0'], [3, '100']] as const) {
      await numbers[index].setValue(value)
    }
    opsAPI.updateEmailNotificationConfig.mockResolvedValueOnce(config())
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(opsAPI.updateEmailNotificationConfig).toHaveBeenCalledWith(expect.objectContaining({
      alert: expect.objectContaining({ rate_limit_per_hour: 0, batching_window_seconds: 86400 }),
      report: expect.objectContaining({
        daily_summary_enabled: true, daily_summary_schedule: '0 9 * * *',
        error_digest_min_count: 0, account_health_error_rate_threshold: 100,
      }),
    }))
    expect(dialog(wrapper).props('show')).toBe(false)
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.email.saveSuccess')
  })

  it('keeps the editor and recipient draft after a rejected save, then retries the same draft', async () => {
    const wrapper = await mountCard()
    await button(wrapper, 'common.edit').trigger('click')
    await wrapper.findAll('input[type="email"]')[1].setValue('billing@example.com')
    await wrapper.findAll('button').filter(item => item.text() === 'common.add')[1].trigger('click')
    opsAPI.updateEmailNotificationConfig.mockRejectedValueOnce({ response: { data: { detail: 'mail write denied' } } })
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('mail write denied')
    expect(dialog(wrapper).props('show')).toBe(true)
    expect(wrapper.text()).toContain('billing@example.com')

    opsAPI.updateEmailNotificationConfig.mockResolvedValueOnce(config())
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(opsAPI.updateEmailNotificationConfig).toHaveBeenCalledTimes(2)
    expect(opsAPI.updateEmailNotificationConfig.mock.calls[1][0].report.recipients).toEqual([
      'reports@example.com', 'billing@example.com',
    ])
  })

  it('does not expose editing after a failed load and recovers only after a successful refresh', async () => {
    opsAPI.getEmailNotificationConfig.mockRejectedValueOnce(new Error('offline'))
    const wrapper = shallowMount(OpsEmailNotificationCard, { global: { stubs: { BaseDialog: baseDialog, Select: true } } })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.ops.email.noData')
    expect(button(wrapper, 'common.edit').attributes('disabled')).toBeDefined()
    expect(showError).toHaveBeenCalledWith('admin.ops.email.loadFailed')

    opsAPI.getEmailNotificationConfig.mockResolvedValueOnce(config())
    await button(wrapper, 'common.refresh').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('admin.ops.email.alertTitle')
    await button(wrapper, 'common.edit').trigger('click')
    expect(wrapper.text()).toContain('ops@example.com')
    expect(button(wrapper, 'common.edit').attributes('disabled')).toBeUndefined()
    expect(opsAPI.updateEmailNotificationConfig).not.toHaveBeenCalled()
  })
})
