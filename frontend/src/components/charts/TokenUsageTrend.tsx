import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { Line } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler } from 'chart.js'
import { LoadingSpinner } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'
import type { TrendDataPoint } from '@/types'
import { chartFill } from './chartFormat'
import './tokenUsageTrend.css'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler)

const formatTokens = (value: number): string => {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`
  return value.toLocaleString()
}

const formatCost = (value: number): string => {
  if (value >= 1000) return (value / 1000).toFixed(2) + 'K'
  if (value >= 1) return value.toFixed(2)
  if (value >= 0.01) return value.toFixed(3)
  return value.toFixed(4)
}

export function TokenUsageTrend({ workspace, fullWidth, trendData, loading, granularityControl }: {
  workspace?: boolean
  fullWidth?: boolean
  trendData: TrendDataPoint[]
  loading?: boolean
  granularityControl?: ReactNode
}) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const tooltipStyle = useChartTooltipStyle(dark)
  const colors = {
    text: dark ? '#a6a6a6' : '#7a7f9a',
    grid: dark ? '#3a3a3a' : '#e6e8f4',
    input: '#4f46e5',
    output: '#10b981',
    cacheCreation: '#f59e0b',
    cacheRead: '#06b6d4',
  }
  const hasData = !!trendData?.length
  const data = hasData ? {
    labels: trendData.map(d => d.date),
    datasets: [
      { label: 'Input', data: trendData.map(d => d.input_tokens), borderColor: colors.input, backgroundColor: chartFill(colors.input), fill: true, tension: 0.3 },
      { label: 'Output', data: trendData.map(d => d.output_tokens), borderColor: colors.output, backgroundColor: chartFill(colors.output), fill: true, tension: 0.3 },
      { label: 'Cache Creation', data: trendData.map(d => d.cache_creation_tokens), borderColor: colors.cacheCreation, backgroundColor: chartFill(colors.cacheCreation), fill: true, tension: 0.3 },
      { label: 'Cache Read', data: trendData.map(d => d.cache_read_tokens), borderColor: colors.cacheRead, backgroundColor: chartFill(colors.cacheRead), fill: true, tension: 0.3 },
    ],
  } : null
  const options = {
    animation: false as const,
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' as const },
    plugins: {
      legend: { position: 'top' as const, labels: { color: colors.text, usePointStyle: true, pointStyle: 'circle', padding: 15, font: { size: 11 } } },
      tooltip: {
        ...tooltipStyle,
        callbacks: {
          label: (context: { dataIndex: number; dataset: { label?: string }; raw: unknown }) => {
            const point = trendData[context.dataIndex]
            const total = point ? sumTokenBuckets(point.input_tokens, point.output_tokens, point.cache_creation_tokens, point.cache_read_tokens) : 0
            return `${context.dataset.label}: ${formatTokens(context.raw as number)} (${formatTokenShare(context.raw as number, total) ?? '0.0%'})`
          },
          footer: (items: Array<{ dataIndex: number }>) => {
            const index = items[0]?.dataIndex
            const point = index !== undefined ? trendData[index] : undefined
            return point ? `Actual: $${formatCost(point.actual_cost)} | Standard: $${formatCost(point.cost)}` : ''
          },
        },
      },
    },
    scales: {
      x: { grid: { color: colors.grid }, ticks: { color: colors.text, font: { size: 10 } } },
      y: { grid: { color: colors.grid }, ticks: { color: colors.text, font: { size: 10 }, callback: (value: string | number) => formatTokens(Number(value)) } },
    },
  }
  const body = (heightClass: string) => loading && !trendData.length
    ? <div className={'flex ' + heightClass + ' items-center justify-center'}><LoadingSpinner /></div>
    : hasData && data ? <div className={'relative ' + heightClass}><Line data={data} options={options} /></div>
      : <div className={'flex ' + heightClass + ' flex-col items-center justify-center gap-2 surface-muted'}>
        <Icon name="chart" size="lg" className="opacity-60" />
        <span className="text-sm">{t('admin.dashboard.noDataAvailable')}</span>
      </div>
  if (fullWidth) {
    return <div className="card dashboard-token-trend-full">
      <div className="section-head">
        <h3 className="card-title">{t('admin.dashboard.tokenUsageTrend')}</h3>
        {granularityControl ? <div className="section-head-action">{granularityControl}</div> : null}
      </div>
      <div className="section-body">{body('h-64')}</div>
    </div>
  }
  return <div className={'card p-4' + (workspace ? ' chart-workspace' : '')}>
    <h3 className="mb-4 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.dashboard.tokenUsageTrend')}</h3>
    {granularityControl ? <div className="chart-workspace-action">{granularityControl}</div> : null}
    {body('h-48')}
  </div>
}
