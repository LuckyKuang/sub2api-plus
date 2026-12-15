// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/monitor/MonitorAvailabilityRow.vue
import { useSetup, computed, useI18n, sty } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { hslForPct } from '@/composables/useChannelMonitorFormat'

interface Props {
  windowLabel: string
  value: number | null
  samplesLabel?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorAvailabilityRow(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    const displayValue = computed(() => {
      if (props.value === null || Number.isNaN(props.value)) return t('monitorCommon.latencyEmpty')
      return props.value.toFixed(2)
    })

    const colorStyle = computed(() => {
      const colour = hslForPct(props.value)
      return colour ? { color: colour } : { color: 'rgb(156 163 175)' }
    })

    return { colorStyle, displayValue }
  }, props)
  const { colorStyle, displayValue } = $s
  return (
    <>
      <div className="mt-3 flex items-end justify-between">
              <div className="text-[11px] uppercase tracking-widest surface-muted">{props.windowLabel}</div>
              <div className="flex items-baseline gap-0.5">
                <span className="text-3xl font-bold tabular-nums leading-none" style={sty(colorStyle.value)}>{displayValue.value}</span>
                <span className="text-base font-semibold leading-none" style={sty(colorStyle.value)}>%</span>
              </div>
            </div>
      {props.samplesLabel ? <div className="mt-1 text-[11px] text-right surface-muted">{props.samplesLabel}</div> : null}
    </>
  )
}
