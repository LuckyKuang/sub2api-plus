/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/channel/TimePricingSection.vue
import { useSetup, computed, useI18n, cls, vFor, getCurrentInstance } from '@/lib/vueCompat'
import { Fragment } from 'react'
import {
  COMMON_TIMEZONES,
  formatTimezoneOffset,
  isValidTimePricingMultiplier,
  type TimePricingFormEntry,
  type TimePricingPeriodFormEntry,
} from './types'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'

interface Props { modelValue: TimePricingFormEntry 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function TimePricingSection(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const inputIdPrefix = `time-pricing-${getCurrentInstance()?.uid}`

    const timezoneOptions = COMMON_TIMEZONES.map(value => {
      const offset = formatTimezoneOffset(value)
      return { value, label: offset ? `${value} (${offset})` : value }
    })

    const dayScopeOptions = computed(() => [
      { value: false, label: t('admin.channels.form.timePricingEveryDay') },
      { value: true, label: t('admin.channels.form.timePricingWeekdaysOnly') },
    ])

    function updateTimezone(value: string | number | boolean | null) {
      emit('update:modelValue', { ...props.modelValue, timezone: String(value ?? '') })
    }

    function updateDayScope(value: string | number | boolean | null) {
      emit('update:modelValue', { ...props.modelValue, weekdays_only: value === true })
    }

    function normalizeClockTime(value: string): string {
      const normalized = value.replace(/：/g, ':')
      return normalized === '24:00:00' ? '00:00:00' : normalized
    }

    function addPeriod() {
      emit('update:modelValue', {
        ...props.modelValue,
        periods: [
          ...props.modelValue.periods,
          { start_time: '', end_time: '', multiplier: '1.00' },
        ],
      })
    }

    function updatePeriod(index: number, field: keyof TimePricingPeriodFormEntry, value: string) {
      const periods = props.modelValue.periods.map((period, current) =>
        current === index ? { ...period, [field]: value } : period)
      emit('update:modelValue', { ...props.modelValue, periods })
    }

    function formatMultiplier(index: number, value: string) {
      if (!isValidTimePricingMultiplier(value)) return
      updatePeriod(index, 'multiplier', Number(value).toFixed(2))
    }

    function removePeriod(index: number) {
      emit('update:modelValue', {
        ...props.modelValue,
        periods: props.modelValue.periods.filter((_period, current) => current !== index),
      })
    }

    return { t, timezoneOptions, updateTimezone, updateDayScope, addPeriod, inputIdPrefix, updatePeriod, normalizeClockTime, formatMultiplier, removePeriod, dayScopeOptions }
  }, props)
  const { t, timezoneOptions, updateTimezone, updateDayScope, addPeriod, inputIdPrefix, updatePeriod, normalizeClockTime, formatMultiplier, removePeriod, dayScopeOptions } = $s
  return (
    <>
      <section className={cls("mt-3 border-t border-[var(--surface-edge)] pt-3", props.className)}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0 flex-1 sm:max-w-2xl">
                  <label className="block text-xs font-medium surface-muted">{t('admin.channels.form.timePricing')}</label>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label className="block text-xs surface-muted">{t('admin.channels.form.timezone')}</label>
                      <Select className="mt-1 w-full"
                        value={props.modelValue.timezone}
                        options={timezoneOptions}
                        aria-label={t('admin.channels.form.timezone')}
                        data-testid="time-pricing-timezone"
                        searchable
                        creatable
                        onChange={updateTimezone} />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs surface-muted">{t('admin.channels.form.timePricingDayScope')}</label>
                      <Select className="mt-1 w-full"
                        value={props.modelValue.weekdays_only}
                        options={dayScopeOptions.value}
                        aria-label={t('admin.channels.form.timePricingDayScope')}
                        data-testid="time-pricing-day-scope"
                        onChange={updateDayScope} />
                    </div>
                  </div>
                </div>
                <button className="self-start text-xs text-primary-600 hover:text-primary-700 sm:self-end sm:pb-2 surface-control"
                  type="button"
                  data-testid="add-time-period"
                  onClick={addPeriod}>{" + "}{t('admin.channels.form.addTimePeriod')}</button>
              </div>
              {props.modelValue.periods.length > 0 ? <div className="mt-3 space-y-3">
                  {vFor(props.modelValue.periods, (period, index) => (<div className="grid grid-cols-1 gap-2 border-t border-[var(--surface-edge)] pt-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_2rem] sm:items-end"
                      key={index}>
                      <div className="min-w-0">
                        <label className="block text-xs surface-muted" htmlFor={`${inputIdPrefix}-start-${index}`}>{t('admin.channels.form.startTime')}</label>
                        <input className="input mt-1 w-full text-sm"
                          id={`${inputIdPrefix}-start-${index}`}
                          value={period.start_time}
                          type="text"
                          inputMode="numeric"
                          maxLength="8"
                          placeholder="HH:mm:ss"
                          pattern={"[0-9]{2}:[0-9]{2}:[0-9]{2}"}
                          autoComplete="off"
                          onInput={($event: any) => updatePeriod(index, 'start_time', normalizeClockTime(($event.target as HTMLInputElement).value))} />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs surface-muted" htmlFor={`${inputIdPrefix}-end-${index}`}>{t('admin.channels.form.endTime')}</label>
                        <input className="input mt-1 w-full text-sm"
                          id={`${inputIdPrefix}-end-${index}`}
                          value={period.end_time}
                          type="text"
                          inputMode="numeric"
                          maxLength="8"
                          placeholder="HH:mm:ss"
                          pattern={"[0-9]{2}:[0-9]{2}:[0-9]{2}"}
                          autoComplete="off"
                          onInput={($event: any) => updatePeriod(index, 'end_time', normalizeClockTime(($event.target as HTMLInputElement).value))} />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs surface-muted" htmlFor={`${inputIdPrefix}-multiplier-${index}`}>{t('admin.channels.form.multiplier')}</label>
                        <input className="input mt-1 w-full text-sm"
                          id={`${inputIdPrefix}-multiplier-${index}`}
                          value={period.multiplier}
                          type="number"
                          min="0.01"
                          step="0.01"
                          onInput={($event: any) => updatePeriod(index, 'multiplier', ($event.target as HTMLInputElement).value)}
                          onBlur={($event: any) => formatMultiplier(index, ($event.target as HTMLInputElement).value)} />
                      </div>
                      <button className="flex h-8 w-8 items-center justify-center rounded hover:text-red-500 surface-control surface-muted"
                        type="button"
                        title={t('admin.channels.form.removeTimePeriod')}
                        aria-label={t('admin.channels.form.removeTimePeriod')}
                        data-testid={`remove-time-period-${index}`}
                        onClick={($event: any) => removePeriod(index)}><Icon name="trash" size="sm" /></button>
                    </div>))}
                </div> : null}
            </section>
    </>
  )
}
