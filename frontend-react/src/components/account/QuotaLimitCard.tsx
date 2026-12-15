/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/QuotaLimitCard.vue
import { useSetup, ref, computed, watch, useI18n, cls, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import QuotaDimensionRow from './QuotaDimensionRow'
import { getTimezoneOptions } from '@/utils/timezones'
import type { QuotaThresholdType, QuotaResetMode } from '@/constants/account'
import { Toggle } from '@/components/common/Toggle'

interface Props {
  totalLimit: number | null
  dailyLimit: number | null
  weeklyLimit: number | null
  dailyResetMode: QuotaResetMode | null
  dailyResetHour: number | null
  weeklyResetMode: QuotaResetMode | null
  weeklyResetDay: number | null
  weeklyResetHour: number | null
  resetTimezone: string | null
  quotaNotifyGlobalEnabled?: boolean
  quotaNotifyDailyEnabled?: boolean | null
  quotaNotifyDailyThreshold?: number | null
  quotaNotifyDailyThresholdType?: QuotaThresholdType | null
  quotaNotifyWeeklyEnabled?: boolean | null
  quotaNotifyWeeklyThreshold?: number | null
  quotaNotifyWeeklyThresholdType?: QuotaThresholdType | null
  quotaNotifyTotalEnabled?: boolean | null
  quotaNotifyTotalThreshold?: number | null
  quotaNotifyTotalThresholdType?: QuotaThresholdType | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function QuotaLimitCard(rawProps: Props) {
  const props = withDefaults(rawProps, {
  quotaNotifyGlobalEnabled: false,
  quotaNotifyDailyEnabled: null,
  quotaNotifyDailyThreshold: null,
  quotaNotifyDailyThresholdType: null,
  quotaNotifyWeeklyEnabled: null,
  quotaNotifyWeeklyThreshold: null,
  quotaNotifyWeeklyThresholdType: null,
  quotaNotifyTotalEnabled: null,
  quotaNotifyTotalThreshold: null,
  quotaNotifyTotalThresholdType: null,
})
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const enabled = computed(() =>
      (props.totalLimit != null && props.totalLimit > 0) ||
      (props.dailyLimit != null && props.dailyLimit > 0) ||
      (props.weeklyLimit != null && props.weeklyLimit > 0)
    )

    const localEnabled = ref(enabled.value)
    const collapsed = ref(false)

    // Sync when props change externally
    watch(enabled, (val) => {
      localEnabled.value = val
    })

    // When toggle is turned off, clear all values and expand
    watch(localEnabled, (val) => {
      if (!val) {
        collapsed.value = false
        emit('update:totalLimit', null)
        emit('update:dailyLimit', null)
        emit('update:weeklyLimit', null)
        emit('update:dailyResetMode', null)
        emit('update:dailyResetHour', null)
        emit('update:weeklyResetMode', null)
        emit('update:weeklyResetDay', null)
        emit('update:weeklyResetHour', null)
        emit('update:resetTimezone', null)
      }
    })

    // Common timezone options（完整 IANA 列表，与出口时区下拉共用数据源）
    const timezoneOptions = getTimezoneOptions().map((opt) => opt.value)

    // Hours for dropdown (0-23)
    const hourOptions = Array.from({ length: 24 }, (_, i) => i)

    // Day of week options
    const dayOptions = [
      { value: 1, key: 'monday' },
      { value: 2, key: 'tuesday' },
      { value: 3, key: 'wednesday' },
      { value: 4, key: 'thursday' },
      { value: 5, key: 'friday' },
      { value: 6, key: 'saturday' },
      { value: 0, key: 'sunday' },
    ]

    // Precomputed hint strings for the weekly fixed mode
    const weeklyFixedHint = computed(() => {
      const dayKey = dayOptions.find(d => d.value === (props.weeklyResetDay ?? 1))?.key || 'monday'
      return t('admin.accounts.quotaWeeklyLimitHintFixed', {
        day: t('admin.accounts.dayOfWeek.' + dayKey),
        hour: String(props.weeklyResetHour ?? 0).padStart(2, '0'),
        timezone: props.resetTimezone || 'UTC',
      })
    })

    const dailyFixedHint = computed(() =>
      t('admin.accounts.quotaDailyLimitHintFixed', {
        hour: String(props.dailyResetHour ?? 0).padStart(2, '0'),
        timezone: props.resetTimezone || 'UTC',
      })
    )

    return { t, hourOptions, dayOptions, timezoneOptions, emit, localEnabled, collapsed, dailyFixedHint, weeklyFixedHint }
  }, props)
  const { t, hourOptions, dayOptions, timezoneOptions, emit, localEnabled, collapsed, dailyFixedHint, weeklyFixedHint } = $s
  return (
    <>
      <div className={cls("rounded-lg border border-[var(--surface-edge)]", props.className)}>
              <div className={cls("flex items-center justify-between p-4", { 'pb-0': localEnabled.value && !collapsed.value })}>
                <div className="flex items-center gap-2 flex-1 cursor-pointer"
                  onClick={($event: any) => localEnabled.value && (collapsed.value = !collapsed.value)}>
                  {localEnabled.value ? <svg className={cls("h-4 w-4 text-gray-400 transition-transform", { '-rotate-90': collapsed.value })}
                      viewBox="0 0 20 20"
                      fill="currentColor">
                      <path fillRule="evenodd"
                        d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                        clipRule="evenodd"></path>
                    </svg> : null}
                  <div>
                    <label className="input-label mb-0 cursor-pointer">{t('admin.accounts.quotaLimitToggle')}</label>
                    <p className="mt-0.5 text-xs surface-muted">{t('admin.accounts.quotaLimitToggleHint')}</p>
                  </div>
                </div>
                <Toggle modelValue={localEnabled.value} onChange={(v: any) => { localEnabled.value = v }} />
              </div>
              {localEnabled.value && !collapsed.value ? <div className="space-y-2 p-4 pt-3">
                  <QuotaDimensionRow dim="daily"
                    label={t('admin.accounts.quotaDailyLimit')}
                    limit={props.dailyLimit}
                    quotaNotifyGlobalEnabled={props.quotaNotifyGlobalEnabled}
                    notifyEnabled={props.quotaNotifyDailyEnabled}
                    notifyThreshold={props.quotaNotifyDailyThreshold}
                    notifyThresholdType={props.quotaNotifyDailyThresholdType}
                    resetMode={props.dailyResetMode}
                    resetHour={props.dailyResetHour}
                    resetDay={null}
                    resetTimezone={props.resetTimezone}
                    hintRolling={t('admin.accounts.quotaDailyLimitHint')}
                    hintFixed={dailyFixedHint.value}
                    hourOptions={hourOptions}
                    dayOptions={dayOptions}
                    timezoneOptions={timezoneOptions}
                    onUpdateLimit={($event: any) => emit('update:dailyLimit', $event)}
                    onUpdateNotifyEnabled={($event: any) => emit('update:quotaNotifyDailyEnabled', $event)}
                    onUpdateNotifyThreshold={($event: any) => emit('update:quotaNotifyDailyThreshold', $event)}
                    onUpdateNotifyThresholdType={($event: any) => emit('update:quotaNotifyDailyThresholdType', $event)}
                    onUpdateResetMode={($event: any) => emit('update:dailyResetMode', $event)}
                    onUpdateResetHour={($event: any) => emit('update:dailyResetHour', $event)}
                    onUpdateResetTimezone={($event: any) => emit('update:resetTimezone', $event)} />
                  <QuotaDimensionRow dim="weekly"
                    label={t('admin.accounts.quotaWeeklyLimit')}
                    limit={props.weeklyLimit}
                    quotaNotifyGlobalEnabled={props.quotaNotifyGlobalEnabled}
                    notifyEnabled={props.quotaNotifyWeeklyEnabled}
                    notifyThreshold={props.quotaNotifyWeeklyThreshold}
                    notifyThresholdType={props.quotaNotifyWeeklyThresholdType}
                    resetMode={props.weeklyResetMode}
                    resetHour={props.weeklyResetHour}
                    resetDay={props.weeklyResetDay}
                    resetTimezone={props.resetTimezone}
                    hintRolling={t('admin.accounts.quotaWeeklyLimitHint')}
                    hintFixed={weeklyFixedHint.value}
                    hourOptions={hourOptions}
                    dayOptions={dayOptions}
                    timezoneOptions={timezoneOptions}
                    onUpdateLimit={($event: any) => emit('update:weeklyLimit', $event)}
                    onUpdateNotifyEnabled={($event: any) => emit('update:quotaNotifyWeeklyEnabled', $event)}
                    onUpdateNotifyThreshold={($event: any) => emit('update:quotaNotifyWeeklyThreshold', $event)}
                    onUpdateNotifyThresholdType={($event: any) => emit('update:quotaNotifyWeeklyThresholdType', $event)}
                    onUpdateResetMode={($event: any) => emit('update:weeklyResetMode', $event)}
                    onUpdateResetHour={($event: any) => emit('update:weeklyResetHour', $event)}
                    onUpdateResetDay={($event: any) => emit('update:weeklyResetDay', $event)}
                    onUpdateResetTimezone={($event: any) => emit('update:resetTimezone', $event)} />
                  <QuotaDimensionRow dim="total"
                    label={t('admin.accounts.quotaTotalLimit')}
                    limit={props.totalLimit}
                    quotaNotifyGlobalEnabled={props.quotaNotifyGlobalEnabled}
                    notifyEnabled={props.quotaNotifyTotalEnabled}
                    notifyThreshold={props.quotaNotifyTotalThreshold}
                    notifyThresholdType={props.quotaNotifyTotalThresholdType}
                    resetMode={null}
                    resetHour={null}
                    resetDay={null}
                    resetTimezone={null}
                    hintRolling={t('admin.accounts.quotaTotalLimitHint')}
                    hintFixed=""
                    hourOptions={hourOptions}
                    dayOptions={dayOptions}
                    onUpdateLimit={($event: any) => emit('update:totalLimit', $event)}
                    onUpdateNotifyEnabled={($event: any) => emit('update:quotaNotifyTotalEnabled', $event)}
                    onUpdateNotifyThreshold={($event: any) => emit('update:quotaNotifyTotalThreshold', $event)}
                    onUpdateNotifyThresholdType={($event: any) => emit('update:quotaNotifyTotalThresholdType', $event)} />
                </div> : null}
            </div>
    </>
  )
}
