/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/account/UsageAlertPanel.vue
import { useSetup, ref, watch, useI18n, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import {
  getUsageAlert,
  updateUsageAlert,
  testUsageAlert,
  type UsageAlertChannel,
  type UsageAlertConfig,
  type UsageAlertRule
} from '@/api/admin/accounts'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'
import { Select } from '@/components/common/Select'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { DateTimePicker } from '@/components/common/DateTimePicker'

type QuietRange = { start: string; end: string }

type EditableRule = UsageAlertRule & {
  _key: string
  quiet_hours_ranges: QuietRange[]
}

interface Props {
  show: boolean
  accountId: number | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UsageAlertPanel(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const maxRules = 20

    const loading = ref(false)
    const saving = ref(false)
    const testingIndex = ref<number | null>(null)
    const error = ref<string | null>(null)
    const successMessage = ref<string | null>(null)
    const rules = ref<EditableRule[]>([])

    let keySeq = 0
    const nextKey = () => {
      keySeq += 1
      return `local-${keySeq}`
    }

    const normalizeClock = (value: string, fallback: string) => {
      const raw = (value || '').trim()
      if (!raw) return fallback
      if (/^\d{2}:\d{2}:\d{2}$/.test(raw)) return raw
      if (/^\d{2}:\d{2}$/.test(raw)) return `${raw}:00`
      return fallback
    }

    const parseQuietHours = (items?: string[] | null): QuietRange[] => {
      if (!items?.length) return []
      return items
        .map((item) => {
          const [start, end] = String(item).split('-')
          return {
            start: normalizeClock(start || '', '18:00:00'),
            end: normalizeClock(end || '', '23:59:59')
          }
        })
        .filter((r) => r.start && r.end)
    }

    const emptyRule = (): EditableRule => ({
      _key: nextKey(),
      id: '',
      enabled: false,
      channel: 'wecom',
      webhook_url: '',
      cron_expression: '0 * * * *',
      force_probe: false,
      threshold_enabled: false,
      threshold_percent: 80,
      threshold_watch_cron: '*/5 * * * *',
      cooldown_seconds: 3600,
      quiet_hours_ranges: [],
      next_run_at: null,
      last_run_at: null,
      threshold_next_run_at: null,
      last_threshold_alert_at: null,
      last_error: ''
    })

    const toEditable = (rule: UsageAlertRule): EditableRule => ({
      _key: rule.id || nextKey(),
      id: rule.id || '',
      enabled: !!rule.enabled,
      channel: (rule.channel || 'wecom') as UsageAlertChannel,
      webhook_url: rule.webhook_url || '',
      cron_expression: rule.cron_expression || '0 * * * *',
      force_probe: !!rule.force_probe,
      threshold_enabled: !!rule.threshold_enabled,
      threshold_percent: rule.threshold_percent || 80,
      threshold_watch_cron: rule.threshold_watch_cron || '*/5 * * * *',
      cooldown_seconds: rule.cooldown_seconds || 3600,
      quiet_hours_ranges: parseQuietHours(rule.quiet_hours),
      next_run_at: rule.next_run_at || null,
      last_run_at: rule.last_run_at || null,
      threshold_next_run_at: rule.threshold_next_run_at || null,
      last_threshold_alert_at: rule.last_threshold_alert_at || null,
      last_error: rule.last_error || ''
    })

    const applyConfig = (cfg: UsageAlertConfig) => {
      rules.value = (cfg.rules || []).map(toEditable)
    }

    const payloadRules = (): UsageAlertRule[] =>
      rules.value.map((rule) => ({
        id: rule.id || undefined,
        enabled: !!rule.enabled,
        channel: rule.channel,
        webhook_url: rule.webhook_url.trim(),
        cron_expression: rule.cron_expression.trim() || '0 * * * *',
        force_probe: !!rule.force_probe,
        threshold_enabled: !!rule.threshold_enabled,
        threshold_percent: rule.threshold_enabled ? Number(rule.threshold_percent) || 0 : 0,
        threshold_watch_cron: rule.threshold_enabled
          ? (rule.threshold_watch_cron || '').trim()
          : '',
        cooldown_seconds: rule.threshold_enabled ? Number(rule.cooldown_seconds) || 0 : 0,
        quiet_hours: (rule.quiet_hours_ranges || [])
          .map((r) => `${normalizeClock(r.start, '')}-${normalizeClock(r.end, '')}`)
          .filter((item) => item.includes('-') && !item.startsWith('-') && !item.endsWith('-'))
      }))

    const addQuietRange = (ruleIndex: number) => {
      const rule = rules.value[ruleIndex]
      if (!rule || (rule.quiet_hours_ranges?.length || 0) >= 10) return
      rule.quiet_hours_ranges.push({ start: '18:00:00', end: '23:59:59' })
    }

    const removeQuietRange = (ruleIndex: number, quietIndex: number) => {
      rules.value[ruleIndex]?.quiet_hours_ranges.splice(quietIndex, 1)
    }

    const canTest = (rule: EditableRule) => rule.webhook_url.trim().length > 0

    const webhookPlaceholder = (channel: UsageAlertChannel) => {
      if (channel === 'feishu') return t('admin.usageAlert.webhookPlaceholderFeishu')
      if (channel === 'custom') return t('admin.usageAlert.webhookPlaceholderCustom')
      return t('admin.usageAlert.webhookPlaceholderWecom')
    }

    const webhookHint = (channel: UsageAlertChannel) => {
      if (channel === 'feishu') return t('admin.usageAlert.webhookHintFeishu')
      if (channel === 'custom') return t('admin.usageAlert.webhookHintCustom')
      return t('admin.usageAlert.webhookHintWecom')
    }

    const truncateError = (value: string) => (value.length > 120 ? `${value.slice(0, 120)}…` : value)

    const extractErrorMessage = (e: unknown): string => {
      const err = e as { message?: string; reason?: string }
      return err?.message || err?.reason || t('common.error')
    }

    const formatTime = (value: string) => {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return value
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }).format(date)
    }

    const addRule = () => {
      if (rules.value.length >= maxRules) return
      rules.value.push(emptyRule())
    }

    const removeRule = (index: number) => {
      rules.value.splice(index, 1)
    }

    const loadConfig = async () => {
      if (!props.accountId) return
      loading.value = true
      error.value = null
      successMessage.value = null
      try {
        const cfg = await getUsageAlert(props.accountId)
        applyConfig(cfg)
      } catch (e) {
        error.value = extractErrorMessage(e)
      } finally {
        loading.value = false
      }
    }

    const handleSave = async () => {
      if (!props.accountId || saving.value) return
      saving.value = true
      error.value = null
      successMessage.value = null
      try {
        const cfg = await updateUsageAlert(props.accountId, { rules: payloadRules() })
        applyConfig(cfg)
        successMessage.value = t('admin.usageAlert.saveSuccess')
      } catch (e) {
        error.value = extractErrorMessage(e)
      } finally {
        saving.value = false
      }
    }

    const handleTest = async (index: number) => {
      if (!props.accountId || testingIndex.value !== null) return
      const rule = rules.value[index]
      if (!rule || !canTest(rule)) return
      testingIndex.value = index
      error.value = null
      successMessage.value = null
      try {
        const draft = payloadRules()[index]
        const cfg = await testUsageAlert(props.accountId, {
          rule_id: draft.id || '',
          rule: draft
        })
        if (draft.id) {
          const updated = (cfg.rules || []).find((r) => r.id === draft.id)
          if (updated) {
            const key = rules.value[index]._key
            rules.value[index] = { ...toEditable(updated), _key: key }
          }
        }
        successMessage.value = t('admin.usageAlert.testSuccess')
      } catch (e) {
        error.value = extractErrorMessage(e)
      } finally {
        testingIndex.value = null
      }
    }

    watch(
      () => [props.show, props.accountId] as const,
      ([show, accountId]) => {
        if (show && accountId) {
          loadConfig()
        }
      },
      { immediate: true }
    )

    return { t, emit, maxRules, addRule, canTest, handleTest, removeRule, webhookPlaceholder, webhookHint, addQuietRange, removeQuietRange, formatTime, truncateError, handleSave, loading, rules, testingIndex, saving, error, successMessage }
  }, props)
  const { t, emit, maxRules, addRule, canTest, handleTest, removeRule, webhookPlaceholder, webhookHint, addQuietRange, removeQuietRange, formatTime, truncateError, handleSave, loading, rules, testingIndex, saving, error, successMessage } = $s
  return (
    <>
      <BaseDialog open={props.show} title={t('admin.usageAlert.title')} width="wide" onClose={($event: any) => emit('close')}>
              <div className="space-y-4">
                <p className="text-sm surface-muted">{t('admin.usageAlert.description')}</p>
                {loading.value ? <div className="py-8 text-center text-sm surface-muted">{t('common.loading')}</div> : <Fragment><div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-medium surface-muted">
                        {t('admin.usageAlert.rulesTitle')}
                        {" "}
                        <span className="ml-1 text-xs font-normal surface-muted">({rules.value.length}/{maxRules})</span>
                      </div>
                      <button className="btn btn-secondary text-xs" type="button" disabled={rules.value.length >= maxRules} onClick={addRule}>{t('admin.usageAlert.addRule')}</button>
                    </div>{rules.value.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] p-6 text-center text-sm surface-muted">{t('admin.usageAlert.emptyRules')}</div> : null}{vFor(rules.value, (rule, index) => (<div className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" key={rule._key}>
                        <div className="flex items-center justify-between gap-3">
                          <div className="text-sm font-medium text-gray-800 dark:text-gray-100">{t('admin.usageAlert.ruleLabel', { n: index + 1 })}</div>
                          <div className="flex items-center gap-2">
                            <button className="btn btn-secondary text-xs"
                              type="button"
                              disabled={testingIndex.value === index || saving.value || !canTest(rule)}
                              onClick={($event: any) => handleTest(index)}>
                              {testingIndex.value === index ? t('admin.usageAlert.testing') : t('admin.usageAlert.testSend')}
                            </button>
                            <button className="text-xs text-red-600 hover:underline dark:text-red-400 surface-control"
                              type="button"
                              disabled={saving.value || testingIndex.value !== null}
                              onClick={($event: any) => removeRule(index)}>{t('common.delete')}</button>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-medium surface-muted">{t('admin.usageAlert.enabled')}</div>
                            <div className="text-xs surface-muted">{t('admin.usageAlert.enabledHint')}</div>
                          </div>
                          <Toggle modelValue={rule.enabled} onChange={(v: any) => { rule.enabled = v }} />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.usageAlert.channel')}</label>
                          <Select className="w-full"
                            triggerClass="text-sm"
                            searchable={false}
                            options={[{ value: 'wecom', label: t('admin.usageAlert.channelWecom') }, { value: 'feishu', label: t('admin.usageAlert.channelFeishu') }, { value: 'custom', label: t('admin.usageAlert.channelCustom') }]}
                            value={rule.channel}
                            onChange={(v: any) => { rule.channel = v }} />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.usageAlert.webhookUrl')}</label>
                          <input className="input w-full text-sm"
                            type="text"
                            placeholder={webhookPlaceholder(rule.channel)}
                            value={rule.webhook_url ?? ''}
                            onChange={($event: any) => { rule.webhook_url = $event.target.value }} />
                          <p className="mt-1 text-xs surface-muted">{webhookHint(rule.channel)}</p>
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-1 text-xs font-medium surface-muted">
                            {t('admin.usageAlert.cronExpression')}
                            {" "}
                            <HelpTooltip triggerContent={<Fragment><span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-gray-400/70 text-[10px] font-semibold text-gray-400">?</span></Fragment>}>
                              <div className="space-y-1 text-xs">
                                <p className="font-medium">{t('admin.usageAlert.cronTooltipTitle')}</p>
                                <p>{t('admin.usageAlert.cronTooltipMeaning')}</p>
                                <p>{t('admin.usageAlert.cronTooltipExampleHourly')}</p>
                                <p>{t('admin.usageAlert.cronTooltipExampleDaily')}</p>
                              </div>
                            </HelpTooltip>
                          </label>
                          <input className="input w-full text-sm"
                            type="text"
                            placeholder={t('admin.usageAlert.cronPlaceholder')}
                            value={rule.cron_expression ?? ''}
                            onChange={($event: any) => { rule.cron_expression = $event.target.value }} />
                          <p className="mt-1 text-xs surface-muted">{t('admin.usageAlert.cronHelp')}</p>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-medium surface-muted">{t('admin.usageAlert.thresholdEnabled')}</div>
                            <div className="text-xs surface-muted">{t('admin.usageAlert.thresholdEnabledHint')}</div>
                          </div>
                          <Toggle modelValue={rule.threshold_enabled} onChange={(v: any) => { rule.threshold_enabled = v }} />
                        </div>
                        {rule.threshold_enabled ? <div className="space-y-3 rounded-lg border border-amber-200/70 bg-amber-50/40 p-3 dark:border-amber-900/40 dark:bg-amber-950/20">
                            <div>
                              <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.usageAlert.thresholdPercent')}</label>
                              <input className="input w-32 text-sm"
                                type="number"
                                min="1"
                                max="99"
                                step="1"
                                value={rule.threshold_percent ?? ''}
                                onChange={($event: any) => { rule.threshold_percent = toNumber($event.target.value) }} />
                              <p className="mt-1 text-xs surface-muted">{t('admin.usageAlert.thresholdPercentHint')}</p>
                            </div>
                            <div>
                              <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.usageAlert.thresholdWatchCron')}</label>
                              <input className="input w-full text-sm"
                                type="text"
                                placeholder={t('admin.usageAlert.thresholdWatchCronPlaceholder')}
                                value={rule.threshold_watch_cron ?? ''}
                                onChange={($event: any) => { rule.threshold_watch_cron = $event.target.value }} />
                              <p className="mt-1 text-xs surface-muted">{t('admin.usageAlert.thresholdWatchCronHint')}</p>
                            </div>
                            <div>
                              <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.usageAlert.cooldownSeconds')}</label>
                              <input className="input w-40 text-sm"
                                type="number"
                                min="1"
                                step="1"
                                value={rule.cooldown_seconds ?? ''}
                                onChange={($event: any) => { rule.cooldown_seconds = toNumber($event.target.value) }} />
                              <p className="mt-1 text-xs surface-muted">{t('admin.usageAlert.cooldownSecondsHint')}</p>
                            </div>
                          </div> : null}
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-medium surface-muted">{t('admin.usageAlert.forceProbe')}</div>
                            <div className="text-xs surface-muted">{t('admin.usageAlert.forceProbeHint')}</div>
                          </div>
                          <Toggle modelValue={rule.force_probe} onChange={(v: any) => { rule.force_probe = v }} />
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-sm font-medium surface-muted">{t('admin.usageAlert.quietHours')}</div>
                              <div className="text-xs surface-muted">{t('admin.usageAlert.quietHoursHint')}</div>
                            </div>
                            <button className="btn btn-secondary text-xs"
                              type="button"
                              disabled={(rule.quiet_hours_ranges?.length || 0) >= 10}
                              onClick={($event: any) => addQuietRange(index)}>{t('admin.usageAlert.quietHoursAdd')}</button>
                          </div>
                          {!rule.quiet_hours_ranges?.length ? <div className="text-xs surface-muted">{t('admin.usageAlert.quietHoursEmpty')}</div> : null}
                          {vFor(rule.quiet_hours_ranges, (range, qi) => (<div className="flex flex-wrap items-end gap-2" key={`${rule._key}-q-${qi}`}>
                              <div>
                                <label className="mb-1 block text-[11px] surface-muted">{t('admin.usageAlert.quietHoursStart')}</label>
                                <DateTimePicker className="input text-sm"
                                  aria-label={t('admin.usageAlert.quietHoursStart')}
                                  type="time"
                                  step="1"
                                  value={range.start}
                                  onChange={(v: any) => { range.start = v }} />
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] surface-muted">{t('admin.usageAlert.quietHoursEnd')}</label>
                                <DateTimePicker className="input text-sm"
                                  aria-label={t('admin.usageAlert.quietHoursEnd')}
                                  type="time"
                                  step="1"
                                  value={range.end}
                                  onChange={(v: any) => { range.end = v }} />
                              </div>
                              <button className="mb-1 text-xs text-red-600 hover:underline dark:text-red-400 surface-control"
                                type="button"
                                onClick={($event: any) => removeQuietRange(index, qi)}>{t('common.delete')}</button>
                            </div>))}
                        </div>
                        {rule.next_run_at || rule.last_run_at || rule.threshold_next_run_at || rule.last_threshold_alert_at || rule.last_error ? <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-3 text-xs">
                            {rule.next_run_at ? <div className="surface-muted">{t('admin.usageAlert.nextRun')}{": "}{formatTime(rule.next_run_at)}</div> : null}
                            {rule.last_run_at ? <div className="mt-1 surface-muted">{t('admin.usageAlert.lastRun')}{": "}{formatTime(rule.last_run_at)}</div> : null}
                            {rule.threshold_next_run_at ? <div className="mt-1 surface-muted">{t('admin.usageAlert.thresholdNextRun')}{": "}{formatTime(rule.threshold_next_run_at)}</div> : null}
                            {rule.last_threshold_alert_at ? <div className="mt-1 surface-muted">{t('admin.usageAlert.lastThresholdAlert')}{": "}{formatTime(rule.last_threshold_alert_at)}</div> : null}
                            {rule.last_error ? <div className="mt-1 text-red-600 dark:text-red-400" title={rule.last_error}>{t('admin.usageAlert.lastError')}{": "}{truncateError(rule.last_error)}</div> : null}
                          </div> : null}
                      </div>))}{error.value ? <div className="text-sm text-red-600 dark:text-red-400">{error.value}</div> : successMessage.value ? <div className="text-sm text-emerald-600 dark:text-emerald-400">{successMessage.value}</div> : null}<div className="flex flex-wrap justify-end gap-2 pt-2">
                      <button className="btn btn-primary text-sm"
                        type="button"
                        disabled={saving.value || testingIndex.value !== null}
                        onClick={handleSave}>{saving.value ? t('common.saving') : t('common.save')}</button>
                    </div></Fragment>}
              </div>
            </BaseDialog>
    </>
  )
}
