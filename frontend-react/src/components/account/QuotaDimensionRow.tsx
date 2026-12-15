/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/QuotaDimensionRow.vue
import { useSetup, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import QuotaNotifyToggle from './QuotaNotifyToggle'
import type { QuotaThresholdType, QuotaResetMode } from '@/constants/account'
import { Select } from '@/components/common/Select'

interface Props {
  dim: 'daily' | 'weekly' | 'total'
  label: string
  limit: number | null
  quotaNotifyGlobalEnabled: boolean
  notifyEnabled: boolean | null
  notifyThreshold: number | null
  notifyThresholdType: QuotaThresholdType | null
  // Reset mode (only for daily/weekly, null for total)
  resetMode: QuotaResetMode | null
  resetHour: number | null
  resetDay: number | null  // weekly only
  resetTimezone: string | null
  hintRolling: string
  hintFixed: string
  // Shared options passed from parent
  hourOptions: number[]
  dayOptions: { value: number; key: string }[]
  timezoneOptions?: string[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function QuotaDimensionRow(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const hasResetMode = props.dim !== 'total'

    const onLimitInput = (e: Event) => {
      const raw = (e.target as HTMLInputElement).valueAsNumber
      emit('update:limit', Number.isNaN(raw) ? null : raw)
    }

    const onModeChange = (value: string | number | boolean | null) => {
      const val = value as QuotaResetMode
      emit('update:resetMode', val)
      if (val === 'fixed') {
        if (props.resetHour == null) emit('update:resetHour', 0)
        if (props.dim === 'weekly' && props.resetDay == null) emit('update:resetDay', 1)
        if (!props.resetTimezone) emit('update:resetTimezone', 'UTC')
      }
    }

    function getTimezoneOffsetLabel(tz: string): string {
      try {
        const dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' })
        const parts = dtf.formatToParts(new Date())
        const tzPart = parts.find(p => p.type === 'timeZoneName')
        return tzPart ? (tzPart.value === 'GMT' ? 'GMT+0' : tzPart.value) : ''
      } catch {
        return ''
      }
    }

    return { t, onLimitInput, emit, onModeChange, getTimezoneOffsetLabel, hasResetMode }
  }, props)
  const { t, onLimitInput, emit, onModeChange, getTimezoneOffsetLabel, hasResetMode } = $s
  return (
    <>
      <div className={cls(props.className)}>
              {props.quotaNotifyGlobalEnabled ? <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-medium flex-1 min-w-0 surface-muted">{props.label}</span>
                  {props.limit && props.limit > 0 ? <span className="text-xs font-medium flex-1 min-w-0 surface-muted">{t('admin.accounts.quotaNotify.alert')}</span> : null}
                </div> : <label className="text-xs font-medium mb-1 block surface-muted">{props.label}</label>}
              <div className="flex items-center gap-2">
                <div className={cls(['relative', props.quotaNotifyGlobalEnabled ? 'flex-1 min-w-0' : 'flex-1'])}>
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-sm surface-muted">$</span>
                  <input className="input pl-6 py-1.5 text-sm"
                    value={props.limit}
                    onInput={onLimitInput}
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={t('admin.accounts.quotaLimitPlaceholder')} />
                </div>
                {props.quotaNotifyGlobalEnabled && props.limit && props.limit > 0 ? <QuotaNotifyToggle className="flex-1 min-w-0"
                    enabled={props.notifyEnabled}
                    threshold={props.notifyThreshold}
                    thresholdType={props.notifyThresholdType}
                    onUpdateEnabled={($event: any) => emit('update:notifyEnabled', $event)}
                    onUpdateThreshold={($event: any) => emit('update:notifyThreshold', $event)}
                    onUpdateThresholdType={($event: any) => emit('update:notifyThresholdType', $event)} /> : null}
              </div>
              {hasResetMode ? <div className="mt-1 flex items-center gap-2 flex-wrap">
                  <label className="text-xs whitespace-nowrap surface-muted">{t('admin.accounts.quotaResetMode')}</label>
                  <Select className="w-auto"
                    modelValue={props.resetMode || 'rolling'}
                    onUpdateModelValue={onModeChange}
                    triggerClass="py-1 text-xs"
                    searchable={false}
                    options={[{ value: 'rolling', label: t('admin.accounts.quotaResetModeRolling') }, { value: 'fixed', label: t('admin.accounts.quotaResetModeFixed') }]} />
                  {props.resetMode === 'fixed' ? <Fragment>{props.dim === 'weekly' ? <Fragment><label className="text-xs whitespace-nowrap surface-muted">{t('admin.accounts.quotaWeeklyResetDay')}</label><Select className="w-36"
                            modelValue={props.resetDay ?? 1}
                            onUpdateModelValue={($event: any) => emit('update:resetDay', Number($event))}
                            triggerClass="py-1 text-xs"
                            searchable={false}
                            options={props.dayOptions.map(d => ({ value: d.value, label: t('admin.accounts.dayOfWeek.' + d.key) }))} /></Fragment> : null}<label className="text-xs whitespace-nowrap surface-muted">{t('admin.accounts.quotaResetHour')}</label><Select className="w-28"
                        modelValue={props.resetHour ?? 0}
                        onUpdateModelValue={($event: any) => emit('update:resetHour', Number($event))}
                        triggerClass="py-1 text-xs"
                        searchable={false}
                        options={props.hourOptions.map(h => ({ value: h, label: String(h).padStart(2, '0') + ':00' }))} />{props.timezoneOptions && props.timezoneOptions.length > 0 ? <Select className="w-auto"
                            modelValue={props.resetTimezone || 'UTC'}
                            onUpdateModelValue={($event: any) => emit('update:resetTimezone', String($event))}
                            triggerClass="py-1 text-xs"
                            searchable={false}
                            options={props.timezoneOptions.map(tz => ({ value: tz, label: tz + ' (' + getTimezoneOffsetLabel(tz) + ')' }))} /> : null}</Fragment> : null}
                  <span className="text-[11px] surface-muted">
                    {props.resetMode === 'fixed' ? <Fragment>{props.hintFixed}</Fragment> : <Fragment>{props.hintRolling}</Fragment>}
                  </span>
                </div> : null}
              {!hasResetMode ? <p className="input-hint mb-0 text-[11px]">{props.hintRolling}</p> : null}
            </div>
    </>
  )
}
