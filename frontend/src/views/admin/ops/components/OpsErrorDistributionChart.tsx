import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { Chart as ChartJS, ArcElement, Legend, Tooltip } from 'chart.js'
import { Doughnut } from '@/lib/chartShim'
import type { OpsErrorDistributionResponse } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

ChartJS.register(ArcElement, Tooltip, Legend)

interface ErrorCategory {
  label: string
  count: number
  color: string
}

interface Props {
  data: OpsErrorDistributionResponse | null
  loading: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsErrorDistributionChart(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const isDarkMode = useDocumentDarkMode()
  const colors = {
    indigo: '#4f46e5',
    rose: '#f43f5e',
    amber: '#f59e0b',
    gray: '#94a3b8',
    text: isDarkMode ? '#8b91b8' : '#7a7f9a'
  }

  const totalSlaErrors = (props.data?.items ?? []).reduce((total, item) => total + Number(item.sla || 0), 0)
  const hasData = totalSlaErrors > 0
  const state: ChartState = hasData ? 'ready' : props.loading ? 'loading' : 'empty'

  const categories: ErrorCategory[] = (() => {
    if (!props.data) return []

    let upstream = 0 // 502, 503, 504
    let client = 0 // 4xx
    let system = 0 // 500
    let other = 0

    for (const item of props.data.items || []) {
      const code = Number(item.status_code || 0)
      const count = Number(item.sla || 0)
      if (!Number.isFinite(code) || !Number.isFinite(count)) continue

      if ([502, 503, 504].includes(code)) upstream += count
      else if (code >= 400 && code < 500) client += count
      else if (code === 500) system += count
      else other += count
    }

    const out: ErrorCategory[] = []
    if (upstream > 0) out.push({ label: t('admin.ops.upstream'), count: upstream, color: colors.amber })
    if (client > 0) out.push({ label: t('admin.ops.client'), count: client, color: colors.indigo })
    if (system > 0) out.push({ label: t('admin.ops.system'), count: system, color: colors.rose })
    if (other > 0) out.push({ label: t('admin.ops.other'), count: other, color: colors.gray })
    return out
  })()

  const topReason = categories.length === 0 ? null : categories.reduce((prev, cur) => (cur.count > prev.count ? cur : prev))

  const chartData = !hasData || categories.length === 0 ? null : {
    labels: categories.map((c) => c.label),
    datasets: [
      {
        data: categories.map((c) => c.count),
        backgroundColor: categories.map((c) => c.color),
        borderWidth: 0
      }
    ]
  }

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        ...chartTooltipStyle(isDarkMode),
      }
    }
  }

  return (
    <div className={cls("card flex flex-col md:h-full", props.className)} data-testid="ops-error-distribution-chart">
      <div className="section-head shrink-0">
        <h3 className="card-title flex items-center gap-2">
          <svg className="h-4 w-4 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path>
          </svg>
          {" "}
          {t('admin.ops.errorDistribution')}
          {" "}
          <HelpTooltip content={t('admin.ops.tooltips.errorDistribution')} />
        </h3>
        <button className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
          type="button"
          disabled={state !== 'ready'}
          title={t('admin.ops.errorTrend')}
          onClick={() => emit('openDetails')}>{t('admin.ops.requestDetails.details')}</button>
      </div>
      <div className="section-body flex min-h-0 flex-1 flex-col">
        <div className="relative md:flex-1 md:min-h-0">
          {state === 'ready' && chartData ? <div className="flex flex-col md:h-full">
            <div className="ops-chart-plot md:flex-1 md:min-h-0" data-testid="ops-error-distribution-plot"><Doughnut data={chartData} options={{ ...options, cutout: '65%' }} /></div>
            <div className="mt-4 flex flex-col items-center gap-2">
              {topReason ? <div className="text-xs font-bold text-gray-900 dark:text-white">
                {t('admin.ops.top')}
                {": "}
                <span style={{ color: topReason.color }}>{topReason.label}</span>
              </div> : null}
              <div className="flex flex-wrap justify-center gap-3">
                {categories.map(item => (
                  <div className="flex items-center gap-1.5 text-xs tabular-nums" key={item.label}>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }}></span>
                    <span className="surface-muted">{item.label}{" "}{item.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div> : <div className="flex min-h-[200px] items-center justify-center md:h-full md:min-h-0">
            {state === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyError')} />}
          </div>}
        </div>
      </div>
    </div>
  )
}
