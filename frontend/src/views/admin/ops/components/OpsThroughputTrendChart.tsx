/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { Chart as ChartJS, CategoryScale, Filler, Legend, LineElement, LinearScale, PointElement, Title, Tooltip } from 'chart.js'
import { Line } from '@/lib/chartShim'
import type { OpsThroughputGroupBreakdownItem, OpsThroughputPlatformBreakdownItem, OpsThroughputTrendPoint } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { formatHistoryLabel, sumNumbers } from '../utils/opsFormatters'
import { formatNumber } from '@/utils/format'
import { chartGradient } from '@/components/charts/chartFormat'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

ChartJS.register(Title, Tooltip, Legend, LineElement, LinearScale, PointElement, CategoryScale, Filler)

interface Props {
  points: OpsThroughputTrendPoint[]
  loading: boolean
  timeRange: string
  byPlatform?: OpsThroughputPlatformBreakdownItem[]
  topGroups?: OpsThroughputGroupBreakdownItem[]
  fullscreen?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsThroughputTrendChart(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const chartRef = useRef<{ chart: ChartJS | null } | null>(null)
  const setThroughputChartRef = useCallback((instance: any) => {
    chartRef.current = instance
  }, [])

  const previousTimeRange = useRef(props.timeRange)
  useEffect(() => {
    if (props.timeRange === previousTimeRange.current) return
    previousTimeRange.current = props.timeRange
    const timer = setTimeout(() => {
      const chart: any = chartRef.current?.chart
      if (chart && typeof chart.resetZoom === 'function') {
        chart.resetZoom()
      }
    }, 100)
    return () => clearTimeout(timer)
  }, [props.timeRange])

  const isDarkMode = useDocumentDarkMode()
  const colors = {
    blue: '#4f46e5',
    blueAlpha: chartGradient('#4f46e5', 0.24),
    green: '#10b981',
    greenAlpha: chartGradient('#10b981', 0.2),
    grid: isDarkMode ? '#3a3a3a' : '#e6e8f4',
    text: isDarkMode ? '#a6a6a6' : '#7a7f9a'
  }

  const totalRequests = sumNumbers(props.points.map((p) => p.request_count))

  const chartData = (() => {
    if (!props.points.length || totalRequests <= 0) return null
    return {
      labels: props.points.map((p) => formatHistoryLabel(p.bucket_start, props.timeRange)),
      datasets: [
        {
          label: 'QPS',
          data: props.points.map((p) => p.qps ?? 0),
          borderColor: colors.blue,
          backgroundColor: colors.blueAlpha,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHitRadius: 10
        },
        {
          label: t('admin.ops.tpsK'),
          data: props.points.map((p) => (p.tps ?? 0) / 1000),
          borderColor: colors.green,
          backgroundColor: colors.greenAlpha,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHitRadius: 10,
          yAxisID: 'y1'
        }
      ]
    }
  })()

  const state: ChartState = chartData ? 'ready' : props.loading ? 'loading' : 'empty'

  const options = (() => {
    const c = colors
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: 'index' as const },
      plugins: {
        legend: {
          position: 'top' as const,
          align: 'end' as const,
          labels: { color: c.text, usePointStyle: true, boxWidth: 6, font: { size: 10 } }
        },
        tooltip: {
          ...chartTooltipStyle(isDarkMode),
          displayColors: true,
          callbacks: {
            label: (context: any) => {
              let label = context.dataset.label || ''
              if (label) label += ': '
              if (context.raw !== null) label += context.parsed.y.toFixed(1)
              return label
            }
          }
        },
        // Optional: if chartjs-plugin-zoom is installed, these options will enable zoom/pan.
        zoom: {
          pan: { enabled: true, mode: 'x' as const, modifierKey: 'ctrl' as const },
          zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x' as const }
        }
      },
      scales: {
        x: {
          type: 'category' as const,
          grid: { display: false },
          ticks: {
            color: c.text,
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
          grid: { color: c.grid, borderDash: [4, 4] },
          ticks: { color: c.text, font: { size: 10 } }
        },
        y1: {
          type: 'linear' as const,
          display: true,
          position: 'right' as const,
          grid: { display: false },
          ticks: { color: c.green, font: { size: 10 } }
        }
      }
    }
  })()

  function resetZoom() {
    const chart: any = chartRef.current?.chart
    if (chart && typeof chart.resetZoom === 'function') chart.resetZoom()
  }

  function downloadChart() {
    const chart: any = chartRef.current?.chart
    if (!chart || typeof chart.toBase64Image !== 'function') return
    const url = chart.toBase64Image('image/png', 1)
    const a = document.createElement('a')
    a.href = url
    a.download = `ops-throughput-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`
    a.click()
  }

  return (
    <>
      <div className={cls("card flex h-full min-w-0 flex-col", props.className)}>
        <div className="section-head flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          data-testid="throughput-chart-header">
          <h3 className="card-title flex min-w-0 items-center gap-2">
            <svg className="h-4 w-4 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"></path>
            </svg>
            {" "}
            {t('admin.ops.throughputTrend')}
            {" "}
            {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.throughputTrend')} /> : null}
          </h3>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 text-xs sm:w-auto sm:justify-end surface-muted"
            data-testid="throughput-chart-toolbar">
            <span className="flex shrink-0 items-center gap-1"><span className="console-data-mark h-2 w-2 rounded-full bg-indigo-500"></span>QPS</span>
            <span className="flex shrink-0 items-center gap-1">
              <span className="console-data-mark h-2 w-2 rounded-full bg-emerald-500"></span>
              {t('admin.ops.tpsK')}
            </span>
            {!props.fullscreen ? <Fragment><button className="inline-flex shrink-0 items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
              type="button"
              disabled={state !== 'ready'}
              title={t('admin.ops.requestDetails.title')}
              onClick={() => emit('openDetails')}>{t('admin.ops.requestDetails.details')}</button><button className="inline-flex shrink-0 items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
              type="button"
              disabled={state !== 'ready'}
              title={t('admin.ops.charts.resetZoomHint')}
              onClick={resetZoom}>{t('admin.ops.charts.resetZoom')}</button><button className="inline-flex shrink-0 items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
              type="button"
              disabled={state !== 'ready'}
              title={t('admin.ops.charts.downloadChartHint')}
              onClick={downloadChart}>{t('admin.ops.charts.downloadChart')}</button></Fragment> : null}
          </div>
        </div>
        <div className="section-body flex min-h-0 min-w-0 flex-1 flex-col">
          {(props.topGroups?.length ?? 0) > 0 ? <div className="mb-3 flex flex-wrap gap-2">
            {props.topGroups!.map((g) => (<button className="inline-flex items-center gap-2 rounded-md border border-[var(--surface-edge)] px-3 py-1 text-[11px] font-semibold hover:surface-hover surface-control surface-muted"
              type="button"
              onClick={() => emit('selectGroup', g.group_id)}
              key={g.group_id}>
              <span className="max-w-[180px] truncate">{g.group_name || `#${g.group_id}`}</span>
              <span className="tabular-nums surface-muted">{formatNumber(g.request_count)}</span>
            </button>))}
          </div> : (props.byPlatform?.length ?? 0) > 0 ? <div className="mb-3 flex flex-wrap gap-2">
            {props.byPlatform!.map((p) => (<button className="inline-flex items-center gap-2 rounded-md border border-[var(--surface-edge)] px-3 py-1 text-[11px] font-semibold hover:surface-hover surface-control surface-muted"
              type="button"
              onClick={() => emit('selectPlatform', p.platform)}
              key={p.platform}>
              <span className="uppercase">{p.platform}</span>
              <span className="tabular-nums surface-muted">{formatNumber(p.request_count)}</span>
            </button>))}
          </div> : null}
          <div className="min-h-0 min-w-0 flex-1">
            {state === 'ready' && chartData ? <Line data={chartData} options={options} ref={setThroughputChartRef} /> : <div className="flex h-full items-center justify-center">
              {state === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyRequest')} />}
            </div>}
          </div>
        </div>
      </div>
    </>
  )
}
