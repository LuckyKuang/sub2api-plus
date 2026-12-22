import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import { Icon } from '@/components/common/Icon'
import VueEmptyState from '@/components/common/VueEmptyState'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import type { MonitorCoverage, MonitorHealth, MonitorMetric } from '@/api/channelMonitorV2'
import { formatMonitorMs, formatMonitorPercent } from './monitorFormat'
import { applyWheelZoom, clientXRatio, isZoomed, resetZoom, sliceByZoom, type ZoomState } from './monitorZoom'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler)

function smoothTrend(values: Array<number | null>): Array<number | null> {
  if (values.length <= 2) return values
  return values.map((value, index) => {
    if (value == null) return null
    const neighbors = values.slice(Math.max(0, index - 1), Math.min(values.length, index + 2)).filter((item): item is number => item != null)
    if (!neighbors.length) return value
    return neighbors.reduce((sum, item) => sum + item, 0) / neighbors.length
  })
}

/** Port of frontend/src/features/channel-monitor-v2/MonitorTrendChart.vue. */
export default function MonitorTrendChart({ trend, coverage, loading = false, className }: {
  trend: Array<{ bucket_start: string; metrics: MonitorMetric; health: MonitorHealth }>
  coverage: MonitorCoverage | null
  loading?: boolean
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language || undefined
  const chartRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState<ZoomState>(() => resetZoom())
  const zoomed = isZoomed(zoom)
  const isDark = useDocumentDarkMode()
  const bucketLabel = useMemo(() => {
    const seconds = coverage?.bucket_seconds || 60
    const minutes = seconds / 60
    if (minutes < 60) return t('channelMonitorV2.bucket.minutes', { count: minutes })
    const hours = minutes / 60
    if (hours < 24) return t('channelMonitorV2.bucket.hours', { count: hours })
    return t('channelMonitorV2.bucket.days', { count: hours / 24 })
  }, [coverage?.bucket_seconds, t])
  const visibleTrend = useMemo(() => sliceByZoom(trend || [], zoom), [trend, zoom])
  const chartData = useMemo(() => {
    const points = visibleTrend
    if (!points.length) return null
    const labels = points.map(p => new Intl.DateTimeFormat(locale, {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).format(new Date(p.bucket_start)))
    const errorRates = smoothTrend(points.map(p => (p.metrics.error_rate || 0) * 100))
    const cacheRates = smoothTrend(points.map(p => (p.metrics.cache_rate || 0) * 100))
    const ttftP50 = smoothTrend(points.map(p => p.metrics.ttft?.p50_ms ?? null))
    return {
      labels,
      datasets: [
        {
          label: t('channelMonitorV2.chart.errorDataset'), data: errorRates,
          borderColor: '#ef4444', backgroundColor: 'rgba(239, 67, 67, 0.10)', yAxisID: 'yPct',
          tension: 0.4, cubicInterpolationMode: 'monotone' as const, fill: 'origin' as const,
          pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 10, borderWidth: 2,
        },
        {
          label: t('channelMonitorV2.chart.cacheDataset'), data: cacheRates,
          borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.08)', yAxisID: 'yPct',
          tension: 0.4, cubicInterpolationMode: 'monotone' as const, fill: false,
          pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 10, borderWidth: 2,
        },
        {
          label: t('channelMonitorV2.chart.ttftDataset'), data: ttftP50,
          borderColor: '#0ea5e9', backgroundColor: 'rgba(14, 165, 233, 0.08)', yAxisID: 'yTtft',
          tension: 0.4, cubicInterpolationMode: 'monotone' as const, fill: false,
          pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 10, borderWidth: 2, spanGaps: true,
        },
      ],
    }
  }, [visibleTrend, locale, t])
  const chartOptions = useMemo(() => {
    const text = isDark ? '#9ca3af' : '#6b7280'
    const grid = isDark ? '#374151' : '#f3f4f6'
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...chartTooltipStyle(isDark),
          displayColors: true,
          callbacks: {
            label(ctx: { dataset: { label?: string }; parsed: { y: number | null } }) {
              const label = ctx.dataset.label || ''
              const y = ctx.parsed.y
              if (y == null) return `${label}: -`
              if (label === t('channelMonitorV2.chart.errorDataset') || label === t('channelMonitorV2.chart.cacheDataset')) {
                return `${label}: ${formatMonitorPercent(y / 100)}`
              }
              return `${label}: ${formatMonitorMs(y)}`
            },
          },
        },
      },
      scales: {
        x: {
          ticks: { color: text, maxRotation: 0, autoSkip: true, maxTicksLimit: 8, autoSkipPadding: 10, font: { size: 10 } },
          grid: { display: false },
        },
        yPct: {
          type: 'linear' as const, position: 'left' as const, min: 0, suggestedMax: 100,
          ticks: { color: text, font: { size: 10 }, callback: (v: string | number) => `${v}%` },
          grid: { color: grid, borderDash: [4, 4] },
          title: { display: true, text: t('channelMonitorV2.chart.percentAxis'), color: text, font: { size: 11 } },
        },
        yTtft: {
          type: 'linear' as const, position: 'right' as const, min: 0,
          ticks: { color: '#0ea5e9', font: { size: 10 }, callback: (v: string | number) => formatMonitorMs(Number(v)) },
          grid: { display: false },
          title: { display: true, text: t('channelMonitorV2.metrics.ttftP50'), color: '#0ea5e9', font: { size: 11 } },
        },
      },
    }
  }, [isDark, t])
  const onChartWheel = (event: React.WheelEvent) => {
    event.preventDefault()
    const ratio = clientXRatio(event.clientX, chartRef.current)
    setZoom(applyWheelZoom(zoom, event.nativeEvent, ratio))
  }
  const resetChartZoom = () => setZoom(resetZoom())
  return <section className={'card flex min-h-[360px] flex-col overflow-hidden !p-6' + (className ? ' ' + className : '')}>
    <div className="card-header mb-4 flex shrink-0 flex-wrap items-start justify-between gap-3 !border-0 !p-0">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
          <span className="inline-flex h-4 w-4 text-sky-500" aria-hidden="true">
            <Icon name="chart" size="sm" />
          </span>
          {t('channelMonitorV2.chart.title')}
        </h2>
        <p className="mt-0.5 text-xs surface-muted">{t('channelMonitorV2.chart.description')}</p>
      </div>
      <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 text-xs sm:w-auto surface-muted">
        <span className="flex shrink-0 items-center gap-1">
          <span className="console-data-mark h-2 w-2 rounded-full bg-red-500"></span>{t('channelMonitorV2.chart.errorLegend')}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span className="console-data-mark h-2 w-2 rounded-full bg-emerald-500"></span>{t('channelMonitorV2.chart.cacheLegend')}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span className="console-data-mark h-2 w-2 rounded-full bg-sky-500"></span>{t('channelMonitorV2.chart.ttftLegend')}
        </span>
        <span className="badge badge-gray shrink-0">{bucketLabel}</span>
        <button type="button" className="btn btn-secondary btn-xs shrink-0" disabled={!zoomed} onClick={resetChartZoom}>{t('channelMonitorV2.chart.resetZoom')}</button>
      </div>
    </div>
    <div className="card-body min-h-0 flex-1 !p-0">
      {loading ? <div className="flex h-[280px] items-center justify-center sm:h-[300px]">
        <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div>
      </div> : chartData ? <div ref={chartRef} className="h-[280px] sm:h-[300px]" onWheel={onChartWheel}>
        <Line data={chartData} options={chartOptions} />
      </div> : <div className="flex h-[280px] items-center justify-center sm:h-[300px]">
        <VueEmptyState title={t('channelMonitorV2.chart.emptyTitle')} description={t('channelMonitorV2.empty.description')} />
      </div>}
    </div>
  </section>
}
