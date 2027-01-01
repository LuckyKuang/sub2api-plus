import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import {
  Chart as ChartJS,
  CategoryScale,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Title,
  Tooltip
} from 'chart.js'
import { Line } from '@/lib/chartShim'
import type { OpsErrorTrendPoint } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { formatHistoryLabel, sumNumbers } from '../utils/opsFormatters'
import { chartGradient } from '@/components/charts/chartFormat'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

ChartJS.register(Title, Tooltip, Legend, LineElement, LinearScale, PointElement, CategoryScale, Filler)

interface Props {
  points: OpsErrorTrendPoint[]
  loading: boolean
  timeRange: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsErrorTrendChart(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const isDarkMode = useDocumentDarkMode()
  const colors = {
    red: '#f43f5e',
    redAlpha: chartGradient('#f43f5e', 0.24),
    purple: '#8b5cf6',
    purpleAlpha: chartGradient('#8b5cf6', 0.2),
    gray: '#94a3b8',
    grid: isDarkMode ? '#3a3a3a' : '#e6e8f4',
    text: isDarkMode ? '#a6a6a6' : '#7a7f9a'
  }

  const totalRequestErrors = sumNumbers(props.points.map((p) => p.error_count_sla ?? 0))
  const totalUpstreamErrors = sumNumbers(
    props.points.map((p) => (p.upstream_error_count_excl_429_529 ?? 0) + (p.upstream_429_count ?? 0) + (p.upstream_529_count ?? 0))
  )
  const totalDisplayed = sumNumbers(props.points.map((p) => (p.error_count_sla ?? 0) + (p.upstream_error_count_excl_429_529 ?? 0) + (p.business_limited_count ?? 0)))

  const hasRequestErrors = totalRequestErrors > 0
  const hasUpstreamErrors = totalUpstreamErrors > 0

  const chartData = !props.points.length || totalDisplayed <= 0 ? null : {
    labels: props.points.map((p) => formatHistoryLabel(p.bucket_start, props.timeRange)),
    datasets: [
      {
        label: t('admin.ops.errorsSla'),
        data: props.points.map((p) => p.error_count_sla ?? 0),
        borderColor: colors.red,
        backgroundColor: colors.redAlpha,
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        pointHitRadius: 10
      },
      {
        label: t('admin.ops.upstreamExcl429529'),
        data: props.points.map((p) => p.upstream_error_count_excl_429_529 ?? 0),
        borderColor: colors.purple,
        backgroundColor: colors.purpleAlpha,
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        pointHitRadius: 10
      },
      {
        label: t('admin.ops.businessLimited'),
        data: props.points.map((p) => p.business_limited_count ?? 0),
        borderColor: colors.gray,
        backgroundColor: 'transparent',
        borderDash: [6, 6],
        fill: false,
        tension: 0.35,
        pointRadius: 0,
        pointHitRadius: 10
      }
    ]
  }

  const state: ChartState = chartData ? 'ready' : props.loading ? 'loading' : 'empty'

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' as const },
    plugins: {
      legend: {
        position: 'top' as const,
        align: 'end' as const,
        labels: { color: colors.text, usePointStyle: true, boxWidth: 6, font: { size: 10 } }
      },
      tooltip: {
        ...chartTooltipStyle(isDarkMode),
        displayColors: true
      }
    },
    scales: {
      x: {
        type: 'category' as const,
        grid: { display: false },
        ticks: {
          color: colors.text,
          font: { size: 10 },
          maxTicksLimit: 8,
          autoSkip: true,
          autoSkipPadding: 10
        }
      },
      y: {
        type: 'linear' as const,
        display: true,
        position: 'left' as const,
        grid: { color: colors.grid, borderDash: [4, 4] },
        ticks: { color: colors.text, font: { size: 10 }, precision: 0 }
      }
    }
  }

  return (
    <div className={cls("card flex flex-col md:h-full", props.className)} data-testid="ops-error-trend-chart">
      <div className="section-head shrink-0">
        <h3 className="card-title flex items-center gap-2">
          <svg className="h-4 w-4 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6"></path>
          </svg>
          {" "}
          {t('admin.ops.errorTrend')}
          {" "}
          <HelpTooltip content={t('admin.ops.tooltips.errorTrend')} />
        </h3>
        <div className="flex items-center gap-2">
          <button className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
            type="button"
            disabled={!hasRequestErrors}
            onClick={() => emit('openRequestErrors')}>{t('admin.ops.errorDetails.requestErrors')}</button>
          <button className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
            type="button"
            disabled={!hasUpstreamErrors}
            onClick={() => emit('openUpstreamErrors')}>{t('admin.ops.errorDetails.upstreamErrors')}</button>
        </div>
      </div>
      <div className="section-body flex min-h-0 flex-1 flex-col">
        <div className="ops-chart-plot md:flex-1 md:min-h-0" data-testid="ops-error-trend-plot">
          {state === 'ready' && chartData ? <Line data={chartData} options={options} /> : <div className="flex h-full items-center justify-center">
            {state === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyError')} />}
          </div>}
        </div>
      </div>
    </div>
  )
}
