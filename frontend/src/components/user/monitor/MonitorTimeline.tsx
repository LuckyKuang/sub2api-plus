import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import type { MonitorTimelinePoint } from '@/api/channelMonitor'
import { useChannelMonitorFormat } from '@/hooks/useChannelMonitorFormat'

interface Bar {
  colorClass: string
  heightPct: number
  title: string
}

interface Props {
  buckets?: MonitorTimelinePoint[]
  countdownSeconds: number
  length?: number
  maintenance?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

// 4 级高度 + 颜色双重编码：高=好+绿，短=坏+红，灰=未测试。
// 长绿(正常) > 中黄(降级) > 短红(失败/系统错误) > 很短灰(未测试)。
const STATUS_HEIGHT: Record<string, number> = {
  operational: 100,
  degraded: 65,
  failed: 35,
  error: 35,
  empty: 15,
}

const STATUS_COLOR: Record<string, string> = {
  operational: 'bg-emerald-500',
  degraded: 'bg-amber-500',
  failed: 'bg-red-500',
  error: 'bg-red-500',
  empty: 'bg-gray-300',
}

export default function MonitorTimeline(rawProps: Props) {
  const buckets = rawProps.buckets ?? []
  const length = rawProps.length ?? 60
  const maintenance = rawProps.maintenance ?? false
  const { t } = useTranslation()
  const { statusLabel, formatLatency, formatRelativeTime } = useChannelMonitorFormat()

  // Real points come newest-first; convert to oldest-first so the rightmost
  // bar represents "now". Pad the left with empty placeholders to keep the
  // bar count stable at `length`.
  const displayBars: Bar[] = (() => {
    const real = [...buckets].slice(0, length).reverse()
    const padCount = Math.max(0, length - real.length)
    const bars: Bar[] = []

    for (let i = 0; i < padCount; i += 1) {
      bars.push({
        colorClass: STATUS_COLOR.empty,
        heightPct: STATUS_HEIGHT.empty,
        title: '',
      })
    }

    for (const point of real) {
      const status = point.status as keyof typeof STATUS_HEIGHT
      const colorClass = STATUS_COLOR[status] ?? STATUS_COLOR.empty
      const heightPct = STATUS_HEIGHT[status] ?? STATUS_HEIGHT.empty
      const latency = formatLatency(point.latency_ms)
      const relative = formatRelativeTime(point.checked_at)
      const label = statusLabel(point.status)
      bars.push({
        colorClass,
        heightPct,
        title: `${relative} · ${label} · ${t('monitorCommon.firstText')} ${formatLatency(point.first_text_ms)}ms · ${t('monitorCommon.firstByte')} ${formatLatency(point.first_byte_ms)}ms · ${t('usage.latencyDuration')} ${latency}ms`,
      })
    }

    return bars
  })()

  return (
    <div className={cls("mt-4 pt-3 border-t border-[var(--surface-edge)]", rawProps.className)}>
      <div className="flex justify-between text-[10px] font-semibold uppercase tracking-widest mb-2 surface-muted">
        <span>{t('monitorCommon.history60pts', { n: length })}</span>
        <span className="tabular-nums">{t('monitorCommon.nextUpdateIn', { n: rawProps.countdownSeconds })}</span>
      </div>
      {maintenance ? <div className="flex h-5 w-full items-center justify-center rounded border border-dashed border-[var(--surface-edge)] text-[10px] uppercase tracking-widest surface-muted">{t('monitorCommon.maintenancePaused')}</div> : <div className="flex items-end gap-[2px] h-5 w-full">
        {displayBars.map((bar, idx) => (
          <div className={cls("flex-1 min-w-0 rounded-sm", bar.colorClass)}
            title={bar.title}
            style={{ height: bar.heightPct + '%' }}
            key={idx}></div>
        ))}
      </div>}
      <div className="mt-1 flex justify-between text-[9px] uppercase tracking-widest surface-muted"><span>{t('monitorCommon.past')}</span><span>{t('monitorCommon.now')}</span></div>
    </div>
  )
}
