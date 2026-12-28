/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsSettingsDialog.vue
import { useSetup, ref, computed, watch, useI18n, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { opsAPI } from '@/api/admin/ops'
import type { OpsAlertRuntimeSettings, EmailNotificationConfig, AlertSeverity, OpsAdvancedSettings, OpsMetricThresholds } from '../types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'
import { Select } from '@/components/common/Select'

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsSettingsDialog(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const { t } = useI18n()
    const appStore = useAppStore()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const loading = ref(false)
    const settingsLoaded = ref(false)
    const saving = ref(false)

    // 运行时设置
    const runtimeSettings = ref<OpsAlertRuntimeSettings | null>(null)
    // 邮件通知配置
    const emailConfig = ref<EmailNotificationConfig | null>(null)
    // 高级设置
    const advancedSettings = ref<OpsAdvancedSettings | null>(null)
    // 指标阈值配置
    const metricThresholds = ref<OpsMetricThresholds>({
      sla_percent_min: 99.5,
      ttft_p99_ms_max: 500,
      request_error_rate_percent_max: 5,
      upstream_error_rate_percent_max: 5
    })

    // 加载所有配置
    async function loadAllSettings() {
      settingsLoaded.value = false
      loading.value = true
      try {
        const [runtime, email, advanced, thresholds] = await Promise.all([
          opsAPI.getAlertRuntimeSettings(),
          opsAPI.getEmailNotificationConfig(),
          opsAPI.getAdvancedSettings(),
          opsAPI.getMetricThresholds()
        ])
        runtimeSettings.value = runtime
        emailConfig.value = email
        advancedSettings.value = advanced
        // 兼容旧 payload：后端未返回该字段时补默认值，保证表单可绑定
        if (advancedSettings.value && !advancedSettings.value!.openai_account_quota_auto_pause) {
          advancedSettings.value!.openai_account_quota_auto_pause = { default_threshold_5h: 0, default_threshold_7d: 0 }
        }
        // 如果后端返回了阈值，使用后端的值；否则保持默认值
        if (thresholds && Object.keys(thresholds).length > 0) {
            metricThresholds.value = {
              sla_percent_min: thresholds.sla_percent_min ?? 99.5,
              ttft_p99_ms_max: thresholds.ttft_p99_ms_max ?? 500,
              request_error_rate_percent_max: thresholds.request_error_rate_percent_max ?? 5,
              upstream_error_rate_percent_max: thresholds.upstream_error_rate_percent_max ?? 5
            }
        }
        settingsLoaded.value = true
      } catch (err: any) {
        console.error('[OpsSettingsDialog] Failed to load settings', err)
        appStore.showError(err?.response?.data?.detail || t('admin.ops.settings.loadFailed'))
      } finally {
        loading.value = false
      }
    }

    // 监听弹窗打开
    watch(() => props.show, (show) => {
      if (show) {
        loadAllSettings()
      }
    })

    // 邮件输入
    const alertRecipientInput = ref('')
    const reportRecipientInput = ref('')

    // 严重级别选项
    const severityOptions: Array<{ value: AlertSeverity | ''; label: string }> = [
      { value: '', label: t('admin.ops.email.minSeverityAll') },
      { value: 'critical', label: t('common.critical') },
      { value: 'warning', label: t('common.warning') },
      { value: 'info', label: t('common.info') }
    ]

    // 验证邮箱
    function isValidEmailAddress(email: string): boolean {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    }

    // 添加收件人
    function addRecipient(target: 'alert' | 'report') {
      if (!emailConfig.value) return
      const raw = (target === 'alert' ? alertRecipientInput.value : reportRecipientInput.value).trim()
      if (!raw) return

      if (!isValidEmailAddress(raw)) {
        appStore.showError(t('common.invalidEmail'))
        return
      }

      const normalized = raw.toLowerCase()
      const list = target === 'alert' ? emailConfig.value!.alert.recipients : emailConfig.value!.report.recipients
      if (!list.includes(normalized)) {
        list.push(normalized)
      }
      if (target === 'alert') alertRecipientInput.value = ''
      else reportRecipientInput.value = ''
    }

    // 移除收件人
    function removeRecipient(target: 'alert' | 'report', email: string) {
      if (!emailConfig.value) return
      const list = target === 'alert' ? emailConfig.value!.alert.recipients : emailConfig.value!.report.recipients
      const idx = list.indexOf(email)
      if (idx >= 0) list.splice(idx, 1)
    }

    // OpenAI 账号配额自动暂停：后端按 0~1 分数存储，UI 按百分比(0~100)展示
    const quotaAutoPause5hPercent = computed<number | null>({
      get() {
        const v = advancedSettings.value?.openai_account_quota_auto_pause?.default_threshold_5h
        return v && v > 0 ? Math.round(v * 1000) / 10 : null
      },
      set(val) {
        if (!advancedSettings.value?.openai_account_quota_auto_pause) return
        advancedSettings.value!.openai_account_quota_auto_pause.default_threshold_5h = val != null && val > 0 ? val / 100 : 0
      }
    })
    const quotaAutoPause7dPercent = computed<number | null>({
      get() {
        const v = advancedSettings.value?.openai_account_quota_auto_pause?.default_threshold_7d
        return v && v > 0 ? Math.round(v * 1000) / 10 : null
      },
      set(val) {
        if (!advancedSettings.value?.openai_account_quota_auto_pause) return
        advancedSettings.value!.openai_account_quota_auto_pause.default_threshold_7d = val != null && val > 0 ? val / 100 : 0
      }
    })

    // 验证
    const validation = computed(() => {
      const errors: string[] = []

      // 验证运行时设置
      if (runtimeSettings.value) {
        const evalSeconds = runtimeSettings.value!.evaluation_interval_seconds
        if (!Number.isFinite(evalSeconds) || evalSeconds < 1 || evalSeconds > 86400) {
          errors.push(t('admin.ops.runtime.validation.evalIntervalRange'))
        }
      }

      // 邮件配置: 启用但无收件人时不阻断保存, 保存时会自动禁用

      // 验证高级设置
      if (advancedSettings.value) {
        const { error_log_retention_days, minute_metrics_retention_days, hourly_metrics_retention_days } = advancedSettings.value!.data_retention
        if (error_log_retention_days < 0 || error_log_retention_days > 365) {
          errors.push(t('admin.ops.settings.validation.retentionDaysRange'))
        }
        if (minute_metrics_retention_days < 0 || minute_metrics_retention_days > 365) {
          errors.push(t('admin.ops.settings.validation.retentionDaysRange'))
        }
        if (hourly_metrics_retention_days < 0 || hourly_metrics_retention_days > 365) {
          errors.push(t('admin.ops.settings.validation.retentionDaysRange'))
        }

        const { default_threshold_5h, default_threshold_7d } = advancedSettings.value!.openai_account_quota_auto_pause
        if (default_threshold_5h < 0 || default_threshold_5h > 1 || default_threshold_7d < 0 || default_threshold_7d > 1) {
          errors.push(t('admin.ops.settings.validation.openaiQuotaAutoPauseRange'))
        }
      }

      // 验证指标阈值
      if (metricThresholds.value.sla_percent_min != null && (metricThresholds.value.sla_percent_min < 0 || metricThresholds.value.sla_percent_min > 100)) {
        errors.push(t('admin.ops.settings.validation.slaMinPercentRange'))
      }
      if (metricThresholds.value.ttft_p99_ms_max != null && metricThresholds.value.ttft_p99_ms_max < 0) {
        errors.push(t('admin.ops.settings.validation.ttftP99MaxRange'))
      }
      if (metricThresholds.value.request_error_rate_percent_max != null && (metricThresholds.value.request_error_rate_percent_max < 0 || metricThresholds.value.request_error_rate_percent_max > 100)) {
        errors.push(t('admin.ops.settings.validation.requestErrorRateMaxRange'))
      }
      if (metricThresholds.value.upstream_error_rate_percent_max != null && (metricThresholds.value.upstream_error_rate_percent_max < 0 || metricThresholds.value.upstream_error_rate_percent_max > 100)) {
        errors.push(t('admin.ops.settings.validation.upstreamErrorRateMaxRange'))
      }

      return { valid: errors.length === 0, errors }
    })

    // 保存所有配置
    async function saveAllSettings() {
      if (loading.value || !settingsLoaded.value || saving.value) return
      if (!validation.value.valid) {
        appStore.showError(validation.value.errors[0])
        return
      }

      saving.value = true
      try {
        // 无收件人时自动禁用邮件通知
        if (emailConfig.value) {
          if (emailConfig.value!.alert.enabled && emailConfig.value!.alert.recipients.length === 0) {
            emailConfig.value!.alert.enabled = false
          }
          if (emailConfig.value!.report.enabled && emailConfig.value!.report.recipients.length === 0) {
            emailConfig.value!.report.enabled = false
          }
        }
        await Promise.all([
          runtimeSettings.value ? opsAPI.updateAlertRuntimeSettings(runtimeSettings.value) : Promise.resolve(),
          emailConfig.value ? opsAPI.updateEmailNotificationConfig(emailConfig.value) : Promise.resolve(),
          advancedSettings.value ? opsAPI.updateAdvancedSettings(advancedSettings.value) : Promise.resolve(),
          opsAPI.updateMetricThresholds(metricThresholds.value)
        ])
        appStore.showSuccess(t('admin.ops.settings.saveSuccess'))
        emit('saved')
        emit('close')
      } catch (err: any) {
        console.error('[OpsSettingsDialog] Failed to save settings', err)
        appStore.showError(err?.response?.data?.message || err?.response?.data?.detail || t('admin.ops.settings.saveFailed'))
      } finally {
        saving.value = false
      }
    }

    return { t, emit, saveAllSettings, addRecipient, removeRecipient, severityOptions, loading, settingsLoaded, saving, validation, runtimeSettings, emailConfig, alertRecipientInput, reportRecipientInput, metricThresholds, advancedSettings, quotaAutoPause5hPercent, quotaAutoPause7dPercent }
  }, props)
  const { t, emit, saveAllSettings, addRecipient, removeRecipient, severityOptions, loading, settingsLoaded, saving, validation, runtimeSettings, emailConfig, alertRecipientInput, reportRecipientInput, metricThresholds, advancedSettings, quotaAutoPause5hPercent, quotaAutoPause7dPercent } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.ops.settings.title')}
              width="extra-wide"
              onClose={() => emit('close')}
              footer={<Fragment><div className="flex justify-end gap-2">
                  <button className="btn btn-secondary" onClick={() => emit('close')}>{t('common.cancel')}</button>
                  <button className="btn btn-primary"
                    disabled={loading.value || !settingsLoaded.value || saving.value || !validation.value.valid}
                    onClick={saveAllSettings}>{saving.value ? t('common.saving') : t('common.save')}</button>
                </div></Fragment>}>
              {loading.value ? <div className="py-10 text-center text-sm surface-muted">{t('common.loading')}</div> : runtimeSettings.value && emailConfig.value && advancedSettings.value ? <div className="space-y-6">
                  {!validation.value.valid ? <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200">
                      <div className="font-bold">{t('admin.ops.settings.validation.title')}</div>
                      <ul className="mt-1 list-disc space-y-1 pl-4">{vFor(validation.value.errors, (msg) => (<li key={msg}>{msg}</li>))}</ul>
                    </div> : null}
                  <div className="surface-subcard p-4">
                    <h4 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.ops.settings.dataCollection')}</h4>
                    <div>
                      <label className="input-label">{t('admin.ops.settings.evaluationInterval')}</label>
                      <input className="input"
                        type="number"
                        min="1"
                        max="86400"
                        value={runtimeSettings.value!.evaluation_interval_seconds ?? ''}
                        onChange={($event: any) => { runtimeSettings.value!.evaluation_interval_seconds = toNumber($event.target.value) }} />
                      <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.evaluationIntervalHint')}</p>
                    </div>
                  </div>
                  <div className="surface-subcard p-4">
                    <h4 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.ops.settings.alertConfig')}</h4>
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="font-medium text-gray-900 dark:text-white">{t('admin.ops.settings.enableAlert')}</label>
                        </div>
                        <Toggle modelValue={emailConfig.value!.alert.enabled} onChange={(v: any) => { emailConfig.value!.alert.enabled = v }} />
                      </div>
                      {emailConfig.value!.alert.enabled ? <div>
                          <label className="input-label">{t('admin.ops.settings.alertRecipients')}</label>
                          <div className="flex gap-2">
                            <input className="input"
                              type="email"
                              placeholder={t('admin.ops.settings.emailPlaceholder')}
                              onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); addRecipient('alert') }}
                              value={alertRecipientInput.value ?? ''}
                              onChange={($event: any) => { alertRecipientInput.value = $event.target.value }} />
                            <button className="btn btn-secondary whitespace-nowrap" type="button" onClick={() => addRecipient('alert')}>{t('common.add')}</button>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {vFor(emailConfig.value!.alert.recipients, (email: string) => (<span className="inline-flex items-center gap-2 rounded-md bg-blue-100/[0.15] px-3 py-1 text-xs font-medium text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                                key={email}>
                                {email}
                                {" "}
                                <button className="text-blue-700/80 hover:text-blue-900 surface-control"
                                  type="button"
                                  onClick={() => removeRecipient('alert', email)}>×</button>
                              </span>))}
                          </div>
                          <p className="mt-2 text-xs surface-muted">{t('admin.ops.settings.recipientsHint')}</p>
                        </div> : null}
                      {emailConfig.value!.alert.enabled ? <div>
                          <label className="input-label">{t('admin.ops.settings.minSeverity')}</label>
                          <Select options={severityOptions}
                            value={emailConfig.value!.alert.min_severity}
                            onChange={(v: any) => { emailConfig.value!.alert.min_severity = v }} />
                        </div> : null}
                    </div>
                  </div>
                  <div className="surface-subcard p-4">
                    <h4 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.ops.settings.reportConfig')}</h4>
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="font-medium text-gray-900 dark:text-white">{t('admin.ops.settings.enableReport')}</label>
                        </div>
                        <Toggle modelValue={emailConfig.value!.report.enabled} onChange={(v: any) => { emailConfig.value!.report.enabled = v }} />
                      </div>
                      {emailConfig.value!.report.enabled ? <div>
                          <label className="input-label">{t('admin.ops.settings.reportRecipients')}</label>
                          <div className="flex gap-2">
                            <input className="input"
                              type="email"
                              placeholder={t('admin.ops.settings.emailPlaceholder')}
                              onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); addRecipient('report') }}
                              value={reportRecipientInput.value ?? ''}
                              onChange={($event: any) => { reportRecipientInput.value = $event.target.value }} />
                            <button className="btn btn-secondary whitespace-nowrap" type="button" onClick={() => addRecipient('report')}>{t('common.add')}</button>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {vFor(emailConfig.value!.report.recipients, (email: string) => (<span className="inline-flex items-center gap-2 rounded-md bg-blue-100/[0.15] px-3 py-1 text-xs font-medium text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                                key={email}>
                                {email}
                                {" "}
                                <button className="text-blue-700/80 hover:text-blue-900 surface-control"
                                  type="button"
                                  onClick={() => removeRecipient('report', email)}>×</button>
                              </span>))}
                          </div>
                          <p className="mt-2 text-xs surface-muted">{t('admin.ops.settings.recipientsHint')}</p>
                        </div> : null}
                      {emailConfig.value!.report.enabled ? <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <div className="flex items-center justify-between">
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.dailySummary')}</label>
                            <Toggle modelValue={emailConfig.value!.report.daily_summary_enabled}
                              onChange={(v: any) => { emailConfig.value!.report.daily_summary_enabled = v }} />
                          </div>
                          {emailConfig.value!.report.daily_summary_enabled ? <div>
                              <input className="input"
                                type="text"
                                placeholder="0 9 * * *"
                                value={emailConfig.value!.report.daily_summary_schedule ?? ''}
                                onChange={($event: any) => { emailConfig.value!.report.daily_summary_schedule = $event.target.value }} />
                            </div> : null}
                          <div className="flex items-center justify-between">
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.weeklySummary')}</label>
                            <Toggle modelValue={emailConfig.value!.report.weekly_summary_enabled}
                              onChange={(v: any) => { emailConfig.value!.report.weekly_summary_enabled = v }} />
                          </div>
                          {emailConfig.value!.report.weekly_summary_enabled ? <div>
                              <input className="input"
                                type="text"
                                placeholder="0 9 * * 1"
                                value={emailConfig.value!.report.weekly_summary_schedule ?? ''}
                                onChange={($event: any) => { emailConfig.value!.report.weekly_summary_schedule = $event.target.value }} />
                            </div> : null}
                        </div> : null}
                    </div>
                  </div>
                  <div className="surface-subcard p-4">
                    <h4 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.ops.settings.metricThresholds')}</h4>
                    <p className="mb-4 text-xs surface-muted">{t('admin.ops.settings.metricThresholdsHint')}</p>
                    <div className="space-y-4">
                      <div>
                        <label className="input-label">{t('admin.ops.settings.slaMinPercent')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={metricThresholds.value.sla_percent_min ?? ''}
                          onChange={($event: any) => { metricThresholds.value.sla_percent_min = toNumber($event.target.value) }} />
                        <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.slaMinPercentHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('admin.ops.settings.ttftP99MaxMs')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          step="50"
                          value={metricThresholds.value.ttft_p99_ms_max ?? ''}
                          onChange={($event: any) => { metricThresholds.value.ttft_p99_ms_max = toNumber($event.target.value) }} />
                        <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.ttftP99MaxMsHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('admin.ops.settings.requestErrorRateMaxPercent')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={metricThresholds.value.request_error_rate_percent_max ?? ''}
                          onChange={($event: any) => { metricThresholds.value.request_error_rate_percent_max = toNumber($event.target.value) }} />
                        <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.requestErrorRateMaxPercentHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('admin.ops.settings.upstreamErrorRateMaxPercent')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={metricThresholds.value.upstream_error_rate_percent_max ?? ''}
                          onChange={($event: any) => { metricThresholds.value.upstream_error_rate_percent_max = toNumber($event.target.value) }} />
                        <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.upstreamErrorRateMaxPercentHint')}</p>
                      </div>
                    </div>
                  </div>
                  <details className="surface-subcard">
                    <summary className="cursor-pointer p-4 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.ops.settings.advancedSettings')}</summary>
                    <div className="space-y-4 px-4 pb-4">
                      <div className="space-y-3">
                        <h5 className="text-xs font-semibold surface-muted">{t('admin.ops.settings.dataRetention')}</h5>
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.enableCleanup')}</label>
                          <Toggle modelValue={advancedSettings.value!.data_retention.cleanup_enabled}
                            onChange={(v: any) => { advancedSettings.value!.data_retention.cleanup_enabled = v }} />
                        </div>
                        {advancedSettings.value!.data_retention.cleanup_enabled ? <div>
                            <label className="input-label">{t('admin.ops.settings.cleanupSchedule')}</label>
                            <input className="input"
                              type="text"
                              placeholder="0 2 * * *"
                              value={advancedSettings.value!.data_retention.cleanup_schedule ?? ''}
                              onChange={($event: any) => { advancedSettings.value!.data_retention.cleanup_schedule = $event.target.value }} />
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.cleanupScheduleHint')}</p>
                          </div> : null}
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                          <div>
                            <label className="input-label">{t('admin.ops.settings.errorLogRetentionDays')}</label>
                            <input className="input"
                              type="number"
                              min="0"
                              max="365"
                              value={advancedSettings.value!.data_retention.error_log_retention_days ?? ''}
                              onChange={($event: any) => { advancedSettings.value!.data_retention.error_log_retention_days = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">{t('admin.ops.settings.minuteMetricsRetentionDays')}</label>
                            <input className="input"
                              type="number"
                              min="0"
                              max="365"
                              value={advancedSettings.value!.data_retention.minute_metrics_retention_days ?? ''}
                              onChange={($event: any) => { advancedSettings.value!.data_retention.minute_metrics_retention_days = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">{t('admin.ops.settings.hourlyMetricsRetentionDays')}</label>
                            <input className="input"
                              type="number"
                              min="0"
                              max="365"
                              value={advancedSettings.value!.data_retention.hourly_metrics_retention_days ?? ''}
                              onChange={($event: any) => { advancedSettings.value!.data_retention.hourly_metrics_retention_days = toNumber($event.target.value) }} />
                          </div>
                        </div>
                        <p className="text-xs surface-muted">{t('admin.ops.settings.retentionDaysHint')}</p>
                      </div>
                      <div className="space-y-3">
                        <h5 className="text-xs font-semibold surface-muted">{t('admin.ops.settings.aggregation')}</h5>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.enableAggregation')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.aggregationHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.aggregation.aggregation_enabled}
                            onChange={(v: any) => { advancedSettings.value!.aggregation.aggregation_enabled = v }} />
                        </div>
                      </div>
                      <div className="space-y-3">
                        <h5 className="text-xs font-semibold surface-muted">{t('admin.ops.settings.openaiQuotaAutoPause')}</h5>
                        <p className="text-xs surface-muted">{t('admin.ops.settings.openaiQuotaAutoPauseHint')}</p>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <div>
                            <label className="input-label">{t('admin.ops.settings.openaiQuotaAutoPauseDefault5h')}</label>
                            <input className="input"
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              data-testid="ops-quota-auto-pause-5h"
                              value={quotaAutoPause5hPercent.value ?? ''}
                              onChange={($event: any) => { quotaAutoPause5hPercent.value = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">{t('admin.ops.settings.openaiQuotaAutoPauseDefault7d')}</label>
                            <input className="input"
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              data-testid="ops-quota-auto-pause-7d"
                              value={quotaAutoPause7dPercent.value ?? ''}
                              onChange={($event: any) => { quotaAutoPause7dPercent.value = toNumber($event.target.value) }} />
                          </div>
                        </div>
                        <p className="text-xs surface-muted">{t('admin.ops.settings.openaiQuotaAutoPauseThresholdHint')}</p>
                      </div>
                      <div className="space-y-3">
                        <h5 className="text-xs font-semibold surface-muted">{t('admin.ops.settings.errorFiltering')}</h5>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.ignoreCountTokensErrors')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.ignoreCountTokensErrorsHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.ignore_count_tokens_errors}
                            onChange={(v: any) => { advancedSettings.value!.ignore_count_tokens_errors = v }} />
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.ignoreContextCanceled')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.ignoreContextCanceledHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.ignore_context_canceled}
                            onChange={(v: any) => { advancedSettings.value!.ignore_context_canceled = v }} />
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.ignoreNoAvailableAccounts')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.ignoreNoAvailableAccountsHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.ignore_no_available_accounts}
                            onChange={(v: any) => { advancedSettings.value!.ignore_no_available_accounts = v }} />
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.ignoreInsufficientBalanceErrors')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.ignoreInsufficientBalanceErrorsHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.ignore_insufficient_balance_errors}
                            onChange={(v: any) => { advancedSettings.value!.ignore_insufficient_balance_errors = v }} />
                        </div>
                      </div>
                      <div className="space-y-3">
                        <h5 className="text-xs font-semibold surface-muted">{t('admin.ops.settings.autoRefresh')}</h5>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.enableAutoRefresh')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.enableAutoRefreshHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.auto_refresh_enabled}
                            onChange={(v: any) => { advancedSettings.value!.auto_refresh_enabled = v }} />
                        </div>
                        {advancedSettings.value!.auto_refresh_enabled ? <div>
                            <label className="input-label">{t('admin.ops.settings.refreshInterval')}</label>
                            <Select options={[
                        { value: 15, label: t('admin.ops.settings.refreshInterval15s') },
                        { value: 30, label: t('admin.ops.settings.refreshInterval30s') },
                        { value: 60, label: t('admin.ops.settings.refreshInterval60s') }
                      ]}
                              value={advancedSettings.value!.auto_refresh_interval_seconds}
                              onChange={(v: any) => { advancedSettings.value!.auto_refresh_interval_seconds = v }} />
                          </div> : null}
                      </div>
                      <div className="space-y-3">
                        <h5 className="text-xs font-semibold surface-muted">{t('admin.ops.settings.dashboardCards')}</h5>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.displayAlertEvents')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.displayAlertEventsHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.display_alert_events}
                            onChange={(v: any) => { advancedSettings.value!.display_alert_events = v }} />
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t('admin.ops.settings.displayOpenAITokenStats')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.ops.settings.displayOpenAITokenStatsHint')}</p>
                          </div>
                          <Toggle modelValue={advancedSettings.value!.display_openai_token_stats}
                            onChange={(v: any) => { advancedSettings.value!.display_openai_token_stats = v }} />
                        </div>
                      </div>
                    </div>
                  </details>
                </div> : null}
            </BaseDialog>
    </>
  )
}
