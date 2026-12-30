import { useTranslation } from 'react-i18next'
import { hslForPct } from '@/hooks/useChannelMonitorFormat'

interface Props {
  windowLabel: string
  value: number | null
  samplesLabel?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorAvailabilityRow(props: Props) {
  const { t } = useTranslation()
  const displayValue = props.value === null || Number.isNaN(props.value) ? t('monitorCommon.latencyEmpty') : props.value.toFixed(2)
  const colour = hslForPct(props.value)
  const colorStyle = colour ? { color: colour } : { color: 'rgb(156 163 175)' }

  return (
    <>
      <div className="mt-3 flex items-end justify-between">
        <div className="text-[11px] uppercase tracking-widest surface-muted">{props.windowLabel}</div>
        <div className="flex items-baseline gap-0.5">
          <span className="text-3xl font-bold tabular-nums leading-none" style={colorStyle}>{displayValue}</span>
          <span className="text-base font-semibold leading-none" style={colorStyle}>%</span>
        </div>
      </div>
      {props.samplesLabel ? <div className="mt-1 text-[11px] text-right surface-muted">{props.samplesLabel}</div> : null}
    </>
  )
}
