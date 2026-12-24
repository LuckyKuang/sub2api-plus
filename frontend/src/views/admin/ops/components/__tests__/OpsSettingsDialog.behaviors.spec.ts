import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
enableAutoUnmount(afterEach)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

import OpsSettingsDialog from '../OpsSettingsDialog.vue'
const { opsAPI, showError, showSuccess } = vi.hoisted(() => ({
  opsAPI: {
    getAlertRuntimeSettings: vi.fn(), getEmailNotificationConfig: vi.fn(),
    getAdvancedSettings: vi.fn(), getMetricThresholds: vi.fn(),
    updateAlertRuntimeSettings: vi.fn(), updateEmailNotificationConfig: vi.fn(),
    updateAdvancedSettings: vi.fn(), updateMetricThresholds: vi.fn(),
  },
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ opsAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))

const stubs = {
  BaseDialog: {
    props: ['show', 'title'],
    emits: ['close'],
    template: '<div v-if="show"><slot /><slot name="footer" /></div>',
  },
  Select: {
    props: ['modelValue', 'options'],
    emits: ['update:modelValue'],
    template: '<select class="select-stub" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="option in options" :key="String(option.value)" :value="option.value">{{ option.label }}</option></select>',
  },
  Toggle: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<button type="button" class="toggle-stub" :aria-checked="modelValue" @click="$emit(\'update:modelValue\', !modelValue)"></button>',
  },
}

type SettingsFixture = {
  runtime?: Record<string, unknown>
  email?: Record<string, unknown>
  advanced?: Record<string, unknown>
  thresholds?: Record<string, unknown>
}

function settingsFixture(overrides: SettingsFixture = {}) {
  return {
    runtime: { evaluation_interval_seconds: 30 },
    email: {
      alert: { enabled: true, recipients: ['alert@example.com'], min_severity: 'warning' },
      report: {
        enabled: true,
        recipients: ['report@example.com'],
        daily_summary_enabled: true,
        daily_summary_schedule: '0 9 * * *',
        weekly_summary_enabled: true,
        weekly_summary_schedule: '0 9 * * 1',
      },
    },
    advanced: {
      openai_account_quota_auto_pause: { default_threshold_5h: 0.255, default_threshold_7d: 0 },
      data_retention: {
        cleanup_enabled: true,
        cleanup_schedule: '0 2 * * *',
        error_log_retention_days: 7,
        minute_metrics_retention_days: 7,
        hourly_metrics_retention_days: 7,
      },
      aggregation: { aggregation_enabled: true },
      ignore_count_tokens_errors: false,
      ignore_context_canceled: false,
      ignore_no_available_accounts: false,
      ignore_insufficient_balance_errors: false,
      auto_refresh_enabled: true,
      auto_refresh_interval_seconds: 30,
      display_alert_events: true,
      display_openai_token_stats: false,
    },
    thresholds: { sla_percent_min: 99, ttft_p99_ms_max: 400, request_error_rate_percent_max: 4, upstream_error_rate_percent_max: 3 },
    ...overrides,
  }
}

function applyFixture(fixture = settingsFixture()) {
  opsAPI.getAlertRuntimeSettings.mockResolvedValue(fixture.runtime)
  opsAPI.getEmailNotificationConfig.mockResolvedValue(fixture.email)
  opsAPI.getAdvancedSettings.mockResolvedValue(fixture.advanced)
  opsAPI.getMetricThresholds.mockResolvedValue(fixture.thresholds)
  opsAPI.updateAlertRuntimeSettings.mockResolvedValue({})
  opsAPI.updateEmailNotificationConfig.mockResolvedValue({})
  opsAPI.updateAdvancedSettings.mockResolvedValue({})
  opsAPI.updateMetricThresholds.mockResolvedValue({})
}

async function mountDialog(show = true) {
  const wrapper = mount(OpsSettingsDialog, { props: { show: false }, global: { stubs } })
  if (show) {
    await wrapper.setProps({ show: true })
    await flushPromises()
  }
  return wrapper
}

type View = Record<string, any>

describe('OpsSettingsDialog rendered settings and validation', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    applyFixture()
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('renders loaded sections, fills legacy quota defaults and keeps metric threshold defaults for empty payloads', async () => {
    const fixture = settingsFixture({ thresholds: {} })
    const legacyAdvanced = { ...fixture.advanced }
    delete (legacyAdvanced as Record<string, unknown>).openai_account_quota_auto_pause
    applyFixture({ ...fixture, advanced: legacyAdvanced })
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    expect(vm.runtimeSettings).toEqual({ evaluation_interval_seconds: 30 })
    expect(vm.emailConfig.alert.recipients).toEqual(['alert@example.com'])
    expect(vm.advancedSettings.openai_account_quota_auto_pause).toEqual({ default_threshold_5h: 0, default_threshold_7d: 0 })
    expect(vm.metricThresholds).toEqual({
      sla_percent_min: 99.5,
      ttft_p99_ms_max: 500,
      request_error_rate_percent_max: 5,
      upstream_error_rate_percent_max: 5,
    })
    const text = wrapper.text()
    for (const key of [
      'admin.ops.settings.dataCollection',
      'admin.ops.settings.alertConfig', 'admin.ops.settings.reportConfig',
      'admin.ops.settings.metricThresholds', 'admin.ops.settings.advancedSettings',
    ]) expect(text).toContain(key)
    expect(wrapper.findAll('input[type="email"]')).toHaveLength(2)
    expect(wrapper.find('input[placeholder="0 9 * * *"]').exists()).toBe(true)
    expect(wrapper.find('input[placeholder="0 9 * * 1"]').exists()).toBe(true)
    expect(wrapper.find('input[placeholder="0 2 * * *"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ops-quota-auto-pause-5h"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ops-quota-auto-pause-7d"]').exists()).toBe(true)
  })

  it('uses partial threshold defaults when a backend payload omits individual thresholds', async () => {
    applyFixture(settingsFixture({ thresholds: { sla_percent_min: 0, ttft_p99_ms_max: undefined } }))
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    expect(vm.metricThresholds).toEqual({
      sla_percent_min: 0,
      ttft_p99_ms_max: 500,
      request_error_rate_percent_max: 5,
      upstream_error_rate_percent_max: 5,
    })
  })

  it.each([
    [{ response: { data: { detail: 'load detail' } } }, 'load detail'],
    [new Error('network'), 'admin.ops.settings.loadFailed'],
  ])('reports load failure %j using the backend detail or fallback and leaves saving disabled', async (failure, expected) => {
    expectConsoleDiagnostic('error', '[OpsSettingsDialog] Failed to load settings')
    opsAPI.getAdvancedSettings.mockRejectedValueOnce(failure)
    const wrapper = await mountDialog()
    expect(showError).toHaveBeenCalledWith(expected)
    expect(wrapper.get('button.btn-primary').attributes('disabled')).toBeDefined()
  })

  it('validates each runtime, retention, quota and metric threshold boundary independently', async () => {
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    const errors = () => vm.validation.errors as string[]

    vm.runtimeSettings.evaluation_interval_seconds = 0
    await nextTick()
    expect(errors()).toContain('admin.ops.runtime.validation.evalIntervalRange')
    vm.runtimeSettings.evaluation_interval_seconds = 30

    vm.advancedSettings.data_retention.error_log_retention_days = -1
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.retentionDaysRange')
    vm.advancedSettings.data_retention.error_log_retention_days = 7

    vm.advancedSettings.data_retention.minute_metrics_retention_days = 366
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.retentionDaysRange')
    vm.advancedSettings.data_retention.minute_metrics_retention_days = 7

    vm.advancedSettings.data_retention.hourly_metrics_retention_days = -1
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.retentionDaysRange')
    vm.advancedSettings.data_retention.hourly_metrics_retention_days = 7

    vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_5h = 1.1
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.openaiQuotaAutoPauseRange')
    vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_5h = 0.255
    vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_7d = -0.1
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.openaiQuotaAutoPauseRange')
    vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_7d = 0

    vm.metricThresholds.sla_percent_min = 101
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.slaMinPercentRange')
    vm.metricThresholds.sla_percent_min = 99

    vm.metricThresholds.ttft_p99_ms_max = -1
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.ttftP99MaxRange')
    vm.metricThresholds.ttft_p99_ms_max = 400

    vm.metricThresholds.request_error_rate_percent_max = -1
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.requestErrorRateMaxRange')
    vm.metricThresholds.request_error_rate_percent_max = 4

    vm.metricThresholds.upstream_error_rate_percent_max = 101
    await nextTick()
    expect(errors()).toContain('admin.ops.settings.validation.upstreamErrorRateMaxRange')
    vm.metricThresholds.upstream_error_rate_percent_max = 3

    vm.runtimeSettings.evaluation_interval_seconds = 30
    vm.advancedSettings.data_retention.hourly_metrics_retention_days = 7
    vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_5h = 0.5
    await nextTick()
    expect(errors()).toEqual([])

    vm.metricThresholds.ttft_p99_ms_max = NaN
    vm.metricThresholds.request_error_rate_percent_max = null
    vm.metricThresholds.upstream_error_rate_percent_max = null
    vm.runtimeSettings = null
    vm.advancedSettings = null
    await nextTick()
    expect(errors()).toEqual([])
  })

  it('adds, normalizes, deduplicates and removes alert and report recipients', async () => {
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    const inputs = wrapper.findAll('input[type="email"]')

    await inputs[0].setValue('  New@Example.COM  ')
    await inputs[0].trigger('keydown.enter')
    expect(vm.emailConfig.alert.recipients).toEqual(['alert@example.com', 'new@example.com'])
    expect((inputs[0].element as HTMLInputElement).value).toBe('')

    await inputs[0].setValue('NEW@example.com')
    await inputs[0].trigger('keydown.enter')
    expect(vm.emailConfig.alert.recipients).toHaveLength(2)
    expect((inputs[0].element as HTMLInputElement).value).toBe('')

    await inputs[0].setValue('not-an-email')
    await inputs[0].trigger('keydown.enter')
    expect(showError).toHaveBeenCalledWith('common.invalidEmail')
    expect(vm.emailConfig.alert.recipients).toHaveLength(2)
    expect((inputs[0].element as HTMLInputElement).value).toBe('not-an-email')

    await inputs[0].setValue('   ')
    await inputs[0].trigger('keydown.enter')
    expect(vm.emailConfig.alert.recipients).toHaveLength(2)

    await inputs[1].setValue('Report@Test.com')
    await inputs[1].trigger('keydown.enter')
    expect(vm.emailConfig.report.recipients).toEqual(['report@example.com', 'report@test.com'])
    expect((inputs[1].element as HTMLInputElement).value).toBe('')

    const addButtons = wrapper.findAll('button').filter((button) => button.text() === 'common.add')
    await inputs[0].setValue('click@example.com')
    await addButtons[0].trigger('click')
    await inputs[1].setValue('click-report@example.com')
    await addButtons[1].trigger('click')
    expect(vm.emailConfig.alert.recipients).toContain('click@example.com')
    expect(vm.emailConfig.report.recipients).toContain('click-report@example.com')

    vm.removeRecipient('alert', 'missing@example.com')
    expect(vm.emailConfig.alert.recipients).toContain('click@example.com')

    const removeButtons = () => wrapper.findAll('button').filter((button) => button.text() === '×')
    expect(removeButtons().length).toBeGreaterThanOrEqual(4)
    await removeButtons()[0].trigger('click')
    expect(vm.emailConfig.alert.recipients).not.toContain('alert@example.com')
    await removeButtons()[0].trigger('click')
    expect(vm.emailConfig.alert.recipients).not.toContain('new@example.com')
    expect(vm.emailConfig.report.recipients).toContain('report@example.com')

    const unloaded = await mountDialog(false)
    const unloadedVm = unloaded.vm as View
    unloadedVm.addRecipient('alert')
    unloadedVm.removeRecipient('report', 'report@example.com')
    expect(unloadedVm.emailConfig).toBeNull()
  })

  it('computes quota percentages from stored fractions and writes percentage edits back', async () => {
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    expect(vm.quotaAutoPause5hPercent).toBe(25.5)
    expect(vm.quotaAutoPause7dPercent).toBeNull()

    vm.quotaAutoPause5hPercent = 12.34
    expect(vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_5h).toBe(0.1234)
    vm.quotaAutoPause5hPercent = null
    expect(vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_5h).toBe(0)
    vm.quotaAutoPause5hPercent = 0
    expect(vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_5h).toBe(0)

    vm.quotaAutoPause7dPercent = 99
    expect(vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_7d).toBe(0.99)
    vm.quotaAutoPause7dPercent = null
    expect(vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_7d).toBe(0)

    const input5h = wrapper.get('[data-testid="ops-quota-auto-pause-5h"]')
    await input5h.setValue('45')
    expect(vm.advancedSettings.openai_account_quota_auto_pause.default_threshold_5h).toBe(0.45)

    const unloaded = await mountDialog(false)
    const unloadedVm = unloaded.vm as View
    unloadedVm.quotaAutoPause5hPercent = 50
    expect(unloadedVm.advancedSettings).toBeNull()
    expect(unloadedVm.quotaAutoPause5hPercent).toBeNull()
    expect(unloadedVm.quotaAutoPause7dPercent).toBeNull()
  })

  it('hides and restores conditional alert, report and schedule controls', async () => {
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    expect(wrapper.findAll('input[type="email"]')).toHaveLength(2)
    expect(wrapper.find('input[placeholder="0 9 * * *"]').exists()).toBe(true)
    expect(wrapper.find('input[placeholder="0 9 * * 1"]').exists()).toBe(true)

    const toggles = wrapper.findAll('.toggle-stub')
    expect(toggles.length).toBeGreaterThan(4)
    await toggles[0].trigger('click')
    expect(vm.emailConfig.alert.enabled).toBe(false)
    expect(wrapper.findAll('input[type="email"]')).toHaveLength(1)
    await toggles[0].trigger('click')
    expect(wrapper.findAll('input[type="email"]')).toHaveLength(2)

    await toggles[1].trigger('click')
    expect(vm.emailConfig.report.enabled).toBe(false)
    expect(wrapper.findAll('input[type="email"]')).toHaveLength(1)
    expect(wrapper.find('input[placeholder="0 9 * * *"]').exists()).toBe(false)
    await toggles[1].trigger('click')

    vm.emailConfig.report.daily_summary_enabled = false
    vm.emailConfig.report.weekly_summary_enabled = false
    vm.advancedSettings.data_retention.cleanup_enabled = false
    vm.advancedSettings.auto_refresh_enabled = false
    await nextTick()
    expect(wrapper.find('input[placeholder="0 9 * * *"]').exists()).toBe(false)
    expect(wrapper.find('input[placeholder="0 9 * * 1"]').exists()).toBe(false)
    expect(wrapper.find('input[placeholder="0 2 * * *"]').exists()).toBe(false)
    expect(wrapper.findAll('select.select-stub')).toHaveLength(1)

    await wrapper.findAll('button').find((button) => button.text() === 'common.cancel')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('saves every loaded section together and skips unavailable sections', async () => {
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    await vm.saveAllSettings()
    expect(opsAPI.updateAlertRuntimeSettings).toHaveBeenCalledWith(vm.runtimeSettings)
    expect(opsAPI.updateEmailNotificationConfig).toHaveBeenCalledWith(vm.emailConfig)
    expect(opsAPI.updateAdvancedSettings).toHaveBeenCalledWith(vm.advancedSettings)
    expect(opsAPI.updateMetricThresholds).toHaveBeenCalledWith(vm.metricThresholds)
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.settings.saveSuccess')
    expect(wrapper.emitted('saved')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)

    const partialWrapper = await mountDialog()
    const partialVm = partialWrapper.vm as View
    partialVm.runtimeSettings = null
    partialVm.emailConfig = null
    partialVm.advancedSettings = null
    opsAPI.updateAlertRuntimeSettings.mockClear()
    opsAPI.updateEmailNotificationConfig.mockClear()
    opsAPI.updateAdvancedSettings.mockClear()
    opsAPI.updateMetricThresholds.mockClear()
    await partialVm.saveAllSettings()
    expect(opsAPI.updateAlertRuntimeSettings).not.toHaveBeenCalled()
    expect(opsAPI.updateEmailNotificationConfig).not.toHaveBeenCalled()
    expect(opsAPI.updateAdvancedSettings).not.toHaveBeenCalled()
    expect(opsAPI.updateMetricThresholds).toHaveBeenCalledTimes(1)
  })

  it('disables recipient-free notifications while saving and reports detail or fallback save failures', async () => {
    expectConsoleDiagnostic('error', '[OpsSettingsDialog] Failed to save settings', { count: 2 })
    const fixture = settingsFixture({
      email: {
        alert: { enabled: true, recipients: [], min_severity: 'critical' },
        report: { enabled: true, recipients: [], daily_summary_enabled: false, weekly_summary_enabled: false },
      },
      thresholds: { sla_percent_min: 99 },
    })
    applyFixture(fixture)
    const wrapper = await mountDialog()
    const vm = wrapper.vm as View
    await vm.saveAllSettings()
    expect(vm.emailConfig.alert.enabled).toBe(false)
    expect(vm.emailConfig.report.enabled).toBe(false)
    expect(opsAPI.updateEmailNotificationConfig).toHaveBeenCalledWith(expect.objectContaining({
      alert: expect.objectContaining({ enabled: false }),
      report: expect.objectContaining({ enabled: false }),
    }))

    const pending = deferred<void>()
    opsAPI.updateMetricThresholds.mockReturnValueOnce(pending.promise)
    const first = vm.saveAllSettings()
    await vm.saveAllSettings()
    expect(opsAPI.updateMetricThresholds).toHaveBeenCalledTimes(2)
    pending.resolve()
    await first
    expect(vm.saving).toBe(false)

    opsAPI.updateMetricThresholds.mockRejectedValueOnce({ response: { data: { detail: 'save detail' } } })
    await vm.saveAllSettings()
    expect(showError).toHaveBeenLastCalledWith('save detail')
    opsAPI.updateMetricThresholds.mockRejectedValueOnce(new Error('network'))
    await vm.saveAllSettings()
    expect(showError).toHaveBeenLastCalledWith('admin.ops.settings.saveFailed')
    expect(wrapper.emitted('saved')).toHaveLength(2)
  })

  it('shows the loading placeholder until settings settle', async () => {
    const pending = deferred<Record<string, unknown>>()
    opsAPI.getMetricThresholds.mockReturnValueOnce(pending.promise)
    const wrapper = mount(OpsSettingsDialog, { props: { show: false }, global: { stubs } })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(wrapper.text()).toContain('common.loading')
    pending.resolve({ sla_percent_min: 99 })
    await flushPromises()
    expect(wrapper.text()).not.toContain('common.loading')
    expect(wrapper.text()).toContain('admin.ops.settings.metricThresholds')
  })
})
