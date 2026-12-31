import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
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
    enabled: boolean
    intervalSeconds: number
    countdown: number
    intervals: readonly number[]
    setEnabled: (v: boolean) => void
    setInterval: (v: number) => void
  }

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorHero(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()

  const windowOptions: { value: MonitorWindow; label: string }[] = [
    { value: '7d', label: t('channelStatus.windowTab.7d') },
    { value: '15d', label: t('channelStatus.windowTab.15d') },
    { value: '30d', label: t('channelStatus.windowTab.30d') },
  ]
  const overallLabel = t(`channelStatus.overall.${props.overallStatus}`)
  const overallDotClass = props.overallStatus === 'operational' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500 animate-pulse'
  return (
    <section className={cls("page-head-card", props.className)}>
      <div className="page-head-copy">
        <h1 className="page-head-title">{t('channelStatus.title')}</h1>
        <p className="page-head-desc">{t('channelStatus.description')}</p>
      </div>
      <div className="page-head-actions ml-auto flex items-center gap-3 flex-wrap">
        <div className="segmented-control text-xs" role="tablist">
          {windowOptions.map(opt => (
            <button className="segmented-option"
              type="button"
              role="tab"
              aria-selected={props.window === opt.value}
              onClick={() => emit('update:window', opt.value)}
              key={opt.value}>{opt.label}</button>
          ))}
        </div>
        <span className={cls("badge text-xs font-semibold tracking-wider uppercase", props.overallStatus === 'operational' ? 'badge-success' : 'badge-warning')}>
          <span className={cls("console-data-mark w-1.5 h-1.5 rounded-full", overallDotClass)}></span>
          {" "}
          {overallLabel}
        </span>
        <button className="btn btn-secondary btn-icon"
          type="button"
          disabled={props.loading}
          title={t('common.refresh')}
          onClick={() => emit('refresh')}><Icon className={cls(props.loading ? 'animate-spin' : '')} name="refresh" size="md" /></button>
        {props.autoRefresh ? <AutoRefreshButton enabled={props.autoRefresh.enabled}
          intervalSeconds={props.autoRefresh.intervalSeconds}
          countdown={props.autoRefresh.countdown}
          intervals={props.autoRefresh.intervals}
          onEnabledChange={props.autoRefresh.setEnabled}
          onIntervalChange={props.autoRefresh.setInterval} /> : null}
      </div>
    </section>
  )
}
