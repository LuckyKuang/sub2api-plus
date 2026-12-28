import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WindowStats } from '@/types'
import { formatCompactNumber } from '@/utils/format'

type Color = 'indigo' | 'emerald' | 'purple' | 'amber'
const LABEL_COLORS: Record<Color, string> = {
  indigo: 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
  emerald: 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  purple: 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  amber: 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
}

/** Port of components/account/UsageProgressBar.vue. */
export function UsageProgressBar({ label, utilization, utilizationUnknown, resetsAt, color, windowStats, estimatedTotalCost, showNowWhenIdle, remainingCapacity, labelWidth = 'fixed', title, ...rest }: React.HTMLAttributes<HTMLDivElement> & {
  label: string
  utilization: number
  utilizationUnknown?: boolean
  resetsAt?: string | null
  color: Color
  windowStats?: WindowStats | null
  estimatedTotalCost?: number | null
  showNowWhenIdle?: boolean
  remainingCapacity?: boolean
  labelWidth?: 'fixed' | 'auto'
  title?: string
}) {
  const { t } = useTranslation()
  const [now, setNow] = useState(() => new Date())
  // Reactive clock for countdown, only running while a reset time is shown.
  useEffect(() => {
    if (!resetsAt) return
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), 60_000)
    const onVisible = () => { if (!document.hidden) setNow(new Date()) }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [resetsAt])

  const labelSizeClass = labelWidth === 'auto'
    ? 'max-w-[72px] shrink-0 truncate rounded px-1 text-left text-[10px] font-medium'
    : 'w-[32px] shrink-0 rounded px-1 text-center text-[10px] font-medium'
  const barClass = remainingCapacity
    ? (utilization <= 20 ? 'bg-red-500' : utilization <= 50 ? 'bg-amber-500' : 'bg-green-500')
    : (utilization >= 90 ? 'bg-red-500' : utilization >= 75 ? 'bg-amber-500' : 'bg-green-500')
  const textClass = remainingCapacity
    ? (utilization <= 20 ? 'text-red-600 dark:text-red-400' : utilization <= 50 ? 'text-amber-600 dark:text-amber-400' : 'surface-muted')
    : (utilization >= 90 ? 'text-red-600 dark:text-red-400' : utilization >= 75 ? 'text-amber-600 dark:text-amber-400' : 'surface-muted')
  const barWidth = utilizationUnknown ? '0%' : `${Math.min(Math.max(utilization, 0), 100)}%`
  const displayPercent = (() => {
    if (utilizationUnknown) return '—'
    const percent = Math.round(remainingCapacity ? Math.min(Math.max(utilization, 0), 100) : utilization)
    return percent > 999 ? '>999%' : `${percent}%`
  })()
  const shouldShowResetTime = utilizationUnknown ? false : resetsAt ? true : Boolean(showNowWhenIdle && utilization <= 0)
  const formatResetTime = (() => {
    if (!resetsAt) return showNowWhenIdle && utilization <= 0 ? t('usage.resetNow') : '-'
    const diffMs = new Date(resetsAt).getTime() - now.getTime()
    if (diffMs <= 0) return utilization > 0 ? t('usage.resetPending') : t('usage.resetNow')
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
    const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60))
    if (diffHours >= 24) return `${Math.floor(diffHours / 24)}d ${diffHours % 24}h`
    if (diffHours > 0) return `${diffHours}h ${diffMins}m`
    return `${diffMins}m`
  })()

  return <div title={title} {...rest}>
    {windowStats && (windowStats.requests > 0 || windowStats.tokens > 0) && <div className="mb-0.5 flex items-center">
      <div className="flex items-center gap-1.5 text-[9px] surface-muted">
        <span className="rounded surface-inset px-1.5 py-0.5">{formatCompactNumber(windowStats.requests, { allowBillions: false })} req</span>
        <span className="rounded surface-inset px-1.5 py-0.5">{formatCompactNumber(windowStats.tokens)}</span>
        <span className="rounded surface-inset px-1.5 py-0.5" title={t('usage.accountBilled')}>A ${windowStats.cost.toFixed(2)}</span>
        {windowStats.user_cost != null && <span className="rounded surface-inset px-1.5 py-0.5" title={t('usage.userBilled')}>U ${windowStats.user_cost.toFixed(2)}</span>}
        {estimatedTotalCost != null && <span data-test="estimated-total-cost" className="rounded surface-inset px-1.5 py-0.5" title={t('admin.accounts.usageWindow.estimatedTotalCostTooltip')}>
          {t('admin.accounts.usageWindow.estimatedTotalCost', { cost: estimatedTotalCost.toFixed(2) })}
        </span>}
      </div>
    </div>}
    <div className="flex items-center gap-1">
      <span className={`${labelSizeClass} ${LABEL_COLORS[color]}`}>{label}</span>
      <div className="h-1.5 w-8 shrink-0 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
        <div className={`console-data-mark h-full transition-all duration-300 ${barClass}`} style={{ width: barWidth }} />
      </div>
      <span className={`w-[32px] shrink-0 text-right text-[10px] font-medium ${textClass}`}>{displayPercent}</span>
      {shouldShowResetTime && <span className="shrink-0 text-[10px] surface-muted">{formatResetTime}</span>}
    </div>
  </div>
}
export default UsageProgressBar
