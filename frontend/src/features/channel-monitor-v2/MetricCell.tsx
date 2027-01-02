import { cls } from '@/utils/classNames'
import type { HealthState } from '@/api/channelMonitorV2'

interface Props {
  label: string
  value: string
  detail: string
  state?: HealthState
  /** Exact numeric tooltip (e.g. uncompacted RPM/TPM). */
  title?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MetricCell(props: Props) {
  /** Split "AVG 475ms · P90 800ms" into chips so nothing is ellipsized. */
  const rawDetail = (props.detail || '').trim()
  const detailParts = !rawDetail || rawDetail === '-' ? [] : rawDetail.split(/\s*[·|]\s*/).map(part => part.trim()).filter(Boolean)

  const rawValue = (props.value || '').trim()
  const missingValue = rawValue === '' || rawValue === '-' || rawValue === '—'
  const resolvedState = missingValue ? undefined : props.state

  const stateClass = !resolvedState
    ? (missingValue ? 'surface-muted' : 'text-gray-900 dark:text-white')
    : resolvedState === 'healthy' ? 'text-emerald-600 dark:text-emerald-400'
      : resolvedState === 'warning' ? 'text-amber-600 dark:text-amber-400'
        : resolvedState === 'critical' ? 'text-red-600 dark:text-red-400'
          : 'surface-muted'

  const dotClass = resolvedState === 'healthy' ? 'bg-emerald-500'
    : resolvedState === 'warning' ? 'bg-amber-500'
      : resolvedState === 'critical' ? 'bg-rose-500'
        : 'bg-gray-300 dark:bg-dark-400'

  const toneClass = resolvedState === 'healthy' ? 'tone-emerald'
    : resolvedState === 'warning' ? 'tone-amber'
      : resolvedState === 'critical' ? 'tone-rose'
        : 'tone-indigo'

  return (
    <div className={cls("stat-card min-h-[6.5rem]! p-4!", toneClass, props.className)} title={props.title || undefined}>
      {resolvedState ? <div className={cls("console-data-mark mt-1 h-2 w-2 shrink-0 rounded-full", dotClass)} aria-hidden="true"></div> : null}
      <div className="min-w-0 flex-1">
        <span className="stat-label text-[10px] font-bold uppercase tracking-wider surface-muted">{props.label}</span>
        <strong className={cls("stat-value mt-1 block overflow-visible text-xl tabular-nums leading-tight text-clip! whitespace-normal!", stateClass)}>{props.value}</strong>
        {detailParts.length > 1 ? <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] leading-snug surface-muted">
          {detailParts.map((part, index) => <span className="whitespace-nowrap tabular-nums" key={`${index}:${part}`}>{part}</span>)}
        </div> : props.detail ? <small className="mt-1.5 block text-[11px] leading-snug surface-muted">{props.detail}</small> : null}
      </div>
    </div>
  )
}
