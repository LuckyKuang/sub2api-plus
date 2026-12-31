import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Line } from 'react-chartjs-2'
import { CategoryScale, Chart, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip, type ChartOptions } from 'chart.js'
import type { OpsErrorTrendPoint, OpsThroughputTrendPoint, OpsThroughputTrendResponse } from '@/api/admin/ops'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { formatNumber } from '@/utils/format'
import { chartGradient } from '@/components/charts/chartFormat'

Chart.register(CategoryScale, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip)

const action = 'inline-flex shrink-0 items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted'
const chip = 'inline-flex items-center gap-2 rounded-md border border-[var(--surface-edge)] px-3 py-1 text-[11px] font-semibold hover:surface-hover surface-control surface-muted'

function historyLabel(start: string, range: string) {
  const date = new Date(start)
  if (!Number.isFinite(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  const prefix = range === '24h' ? pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' : ''
  return prefix + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

function options(dark: boolean, dual = false): ChartOptions<'line'> {
  const color = dark ? '#8b91b8' : '#7a7f9a'
  const grid = dark ? '#272d52' : '#e6e8f4'
  const ticks = { color, font: { size: 10 } }
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { intersect: false, mode: 'index' },
    plugins: {
      legend: { position: 'top', align: 'end', labels: { ...ticks, usePointStyle: true, boxWidth: 6 } },
      tooltip: {
        ...chartTooltipStyle(dark), displayColors: true,
        ...(dual && { callbacks: { label: item => item.dataset.label + ': ' + (item.parsed.y?.toFixed(1) ?? '') } }),
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { ...ticks, maxTicksLimit: 8, autoSkip: true, autoSkipPadding: 10 } },
      y: { position: 'left', grid: { color: grid }, ticks: dual ? ticks : { ...ticks, precision: 0 } },
      ...(dual && { y1: { type: 'linear', position: 'right', grid: { display: false }, ticks: { ...ticks, color: '#10b981' } } }),
    },
  }
}

function series(label: string, data: number[], borderColor: string, tension = 0.35) {
  return { label, data, borderColor, backgroundColor: chartGradient(borderColor, 0.22), fill: true, tension, pointRadius: 0, pointHitRadius: 10 }
}

function Placeholder({ loading, description }: { loading: boolean; description: string }) {
  const { t } = useTranslation()
  return <div className="flex h-full items-center justify-center">
    {loading ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div>
      : <EmptyState title={t('common.noData')} description={description} />}
  </div>
}

type TrendProps = { loading: boolean; timeRange: string }
type ThroughputProps = TrendProps & {
  points: OpsThroughputTrendPoint[]
  byPlatform?: OpsThroughputTrendResponse['by_platform']
  topGroups?: OpsThroughputTrendResponse['top_groups']
  onGroup(id: number): void
  onPlatform(platform: string): void
  onDetails(): void
}

export function OpsThroughputTrendChart({ points, loading, timeRange, topGroups, byPlatform, onGroup, onPlatform, onDetails }: ThroughputProps) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const chart = useRef<Chart<'line'> | null>(null)
  const ready = points.some(point => point.request_count > 0)
  const download = () => {
    if (!chart.current) return
    const link = document.createElement('a')
    link.href = chart.current.toBase64Image('image/png', 1)
    link.download = 'ops-throughput-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.png'
    link.click()
  }
  return <div className="card flex h-[360px] min-w-0 flex-col">
    <div data-testid="throughput-chart-header" className="section-head flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h3 className="card-title flex min-w-0 items-center gap-2">
        <svg className="h-4 w-4 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg>
        {t('admin.ops.throughputTrend')}<HelpTooltip content={t('admin.ops.tooltips.throughputTrend')} />
      </h3>
      <div data-testid="throughput-chart-toolbar" className="flex w-full min-w-0 flex-wrap items-center gap-2 text-xs sm:w-auto sm:justify-end surface-muted">
        <span className="flex shrink-0 items-center gap-1"><span className="console-data-mark h-2 w-2 rounded-full bg-blue-500" />QPS</span>
        <span className="flex shrink-0 items-center gap-1"><span className="console-data-mark h-2 w-2 rounded-full bg-green-500" />{t('admin.ops.tpsK')}</span>
        <button type="button" className={action} disabled={!ready} title={t('admin.ops.requestDetails.title')} onClick={onDetails}>{t('admin.ops.requestDetails.details')}</button>
        <button type="button" className={action} disabled={!ready} title={t('admin.ops.charts.resetZoomHint')} onClick={() => {
          const current = chart.current as (Chart<'line'> & { resetZoom?(): void }) | null
          current?.resetZoom?.()
        }}>{t('admin.ops.charts.resetZoom')}</button>
        <button type="button" className={action} disabled={!ready} title={t('admin.ops.charts.downloadChartHint')} onClick={download}>{t('admin.ops.charts.downloadChart')}</button>
      </div>
    </div>
    <div className="section-body flex min-h-0 min-w-0 flex-1 flex-col">
    {!!(topGroups?.length || byPlatform?.length) && <div className="mb-3 flex flex-wrap gap-2">
      {topGroups?.length ? topGroups.map(group => <button type="button" key={group.group_id} className={chip} onClick={() => onGroup(group.group_id)}>
        <span className="max-w-[180px] truncate">{group.group_name || '#' + group.group_id}</span>
        <span className="tabular-nums surface-muted">{formatNumber(group.request_count)}</span>
      </button>) : byPlatform?.map(item => <button type="button" key={item.platform} className={chip} onClick={() => onPlatform(item.platform)}>
        <span className="uppercase">{item.platform}</span><span className="tabular-nums surface-muted">{formatNumber(item.request_count)}</span>
      </button>)}
    </div>}
    <div className="relative min-h-0 min-w-0 flex-1">
      {ready ? <Line key={timeRange} ref={chart} options={options(dark, true)} data={{
        labels: points.map(p => historyLabel(p.bucket_start, timeRange)),
        datasets: [
          series('QPS', points.map(p => p.qps ?? 0), '#4f46e5', 0.4),
          { ...series(t('admin.ops.tpsK'), points.map(p => (p.tps ?? 0) / 1000), '#10b981', 0.4), yAxisID: 'y1' },
        ],
      }} /> : <Placeholder loading={loading} description={t('admin.ops.charts.emptyRequest')} />}
    </div>
    </div>
  </div>
}

export function OpsErrorTrendChart({ points, loading, timeRange, onDetails }: TrendProps & {
  points: OpsErrorTrendPoint[]
  onDetails(view: 'errors' | 'excluded'): void
}) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const request = points.some(p => p.error_count_sla > 0)
  const upstream = points.some(p => p.upstream_error_count_excl_429_529 > 0 || p.upstream_429_count > 0 || p.upstream_529_count > 0)
  const ready = request || points.some(p => p.upstream_error_count_excl_429_529 > 0 || p.business_limited_count > 0)
  return <div data-testid="ops-error-trend-chart" className="card flex min-w-0 flex-col md:h-[360px]">
    <div className="section-head shrink-0">
      <h3 className="card-title flex items-center gap-2">
        <svg className="h-4 w-4 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" /></svg>
        {t('admin.ops.errorTrend')}<HelpTooltip content={t('admin.ops.tooltips.errorTrend')} />
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={action} disabled={!request} onClick={() => onDetails('errors')}>{t('admin.ops.errorDetails.requestErrors')}</button>
        <button type="button" className={action} disabled={!upstream} onClick={() => onDetails('excluded')}>{t('admin.ops.errorDetails.upstreamErrors')}</button>
      </div>
    </div>
    <div className="section-body flex min-h-0 min-w-0 flex-1 flex-col">
    <div data-testid="ops-error-trend-plot" className="relative h-[200px] min-w-0 md:min-h-0 md:flex-1">
      {ready ? <Line options={options(dark)} data={{
        labels: points.map(p => historyLabel(p.bucket_start, timeRange)),
        datasets: [
          series(t('admin.ops.errorsSla'), points.map(p => p.error_count_sla ?? 0), '#f43f5e'),
          series(t('admin.ops.upstreamExcl429529'), points.map(p => p.upstream_error_count_excl_429_529 ?? 0), '#8b5cf6'),
          { ...series(t('admin.ops.businessLimited'), points.map(p => p.business_limited_count ?? 0), '#94a3b8'), fill: false, backgroundColor: 'transparent', borderDash: [6, 6] },
        ],
      }} /> : <Placeholder loading={loading} description={t('admin.ops.charts.emptyError')} />}
    </div>
    </div>
  </div>
}

export function OpsSwitchRateTrendChart({ points, loading }: { points: OpsThroughputTrendPoint[]; loading: boolean }) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const settings = options(dark)
  const label = t('admin.ops.switchRate')
  return <div className="card flex h-[360px] min-w-0 flex-col">
    <div className="section-head shrink-0">
      <h3 className="card-title flex items-center gap-2">
        <svg className="h-4 w-4 text-teal-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 7h10M7 12h6m-6 5h3" /></svg>
        {t('admin.ops.switchRateTrend')}<HelpTooltip content={t('admin.ops.tooltips.switchRateTrend')} />
      </h3>
    </div>
    <div className="section-body flex min-h-0 min-w-0 flex-1 flex-col">
    <div className="relative min-h-0 min-w-0 flex-1">
      {points.some(p => p.request_count > 0) ? <Line options={{
        ...settings,
        plugins: { ...settings.plugins, tooltip: { ...chartTooltipStyle(dark), callbacks: { label: item => label + ': ' + (item.parsed.y ?? 0).toFixed(3) } } },
        scales: { ...settings.scales, y: { type: 'linear', ticks: { callback: n => Number(n).toFixed(3), color: dark ? '#8b91b8' : '#7a7f9a', font: { size: 10 } } } },
      }} data={{
        labels: points.map(p => historyLabel(p.bucket_start, '5h')),
        datasets: [series(label, points.map(p => p.request_count > 0 ? (p.switch_count ?? 0) / p.request_count : 0), '#06b6d4')],
      }} /> : <Placeholder loading={loading} description={t('admin.ops.charts.emptyRequest')} />}
    </div>
    </div>
  </div>
}
