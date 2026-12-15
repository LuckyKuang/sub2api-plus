// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/monitor/MonitorHero.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { Icon } from '@/components/common/Icon'
import { AutoRefreshButton } from '@/components/common/AutoRefreshButton'

export type MonitorWindow = '7d' | '15d' | '30d'
export type OverallStatus = 'operational' | 'degraded'

interface Props {
  overallStatus: OverallStatus
  intervalSeconds: number
  window: MonitorWindow
  loading: boolean
  autoRefresh?: {
    enabled: { value: boolean }
    intervalSeconds: { value: number }
    countdown: { value: number }
    intervals: readonly number[]
    setEnabled: (v: boolean) => void
    setInterval: (v: number) => void
  }

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorHero(props: Props) {
  const $s = useSetup((props: Props) => {



    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()

    const windowOptions = computed<{ value: MonitorWindow; label: string }[]>(() => [
      { value: '7d', label: t('channelStatus.windowTab.7d') },
      { value: '15d', label: t('channelStatus.windowTab.15d') },
      { value: '30d', label: t('channelStatus.windowTab.30d') },
    ])

    const overallLabel = computed(() => t(`channelStatus.overall.${props.overallStatus}`))

    const overallChipClass = computed(() => {
      switch (props.overallStatus) {
        case 'operational':
          return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-500/[0.15] dark:text-emerald-300'
        case 'degraded':
        default:
          return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-500/[0.15] dark:text-amber-300'
      }
    })

    const overallDotClass = computed(() => {
      switch (props.overallStatus) {
        case 'operational':
          return 'bg-emerald-500 animate-pulse'
        case 'degraded':
        default:
          return 'bg-amber-500 animate-pulse'
      }
    })


    return { emit, t, windowOptions, overallChipClass, overallDotClass, overallLabel }
  }, props)
  const { emit, t, windowOptions, overallChipClass, overallDotClass, overallLabel } = $s
  return (
    <>
      <section className={cls("py-3 md:py-4", props.className)}>
              <div className="flex items-center justify-end gap-3 flex-wrap">
                <div className="segmented-control text-xs" role="tablist">
                  {vFor(windowOptions.value, (opt) => (<button className="segmented-option"
                      type="button"
                      role="tab"
                      aria-selected={props.window === opt.value}
                      onClick={($event: any) => emit('update:window', opt.value)}
                      key={opt.value}>{opt.label}</button>))}
                </div>
                <span className={cls("inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold tracking-wider uppercase", overallChipClass.value)}>
                  <span className={cls("console-data-mark w-1.5 h-1.5 rounded-full mr-1.5", overallDotClass.value)}></span>
                  {" "}
                  {overallLabel.value}
                </span>
                <button className="btn btn-secondary btn-icon"
                  type="button"
                  disabled={props.loading}
                  title={t('common.refresh')}
                  onClick={($event: any) => emit('refresh')}><Icon className={cls(props.loading ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                {props.autoRefresh ? <AutoRefreshButton enabled={props.autoRefresh.enabled.value}
                    intervalSeconds={props.autoRefresh.intervalSeconds.value}
                    countdown={props.autoRefresh.countdown.value}
                    intervals={props.autoRefresh.intervals}
                    onEnabledChange={props.autoRefresh.setEnabled}
                    onIntervalChange={props.autoRefresh.setInterval} /> : null}
              </div>
            </section>
    </>
  )
}
