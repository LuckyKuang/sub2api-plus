import { useTranslation } from 'react-i18next'
import { Line } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler } from 'chart.js'
import { LoadingSpinner } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'
import type { TrendDataPoint } from '@/types'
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

/** Port of components/charts/TokenUsageTrend.vue. */
export function TokenUsageTrend({ workspace, fullWidth, trendData, loading }: {
  workspace?: boolean
  fullWidth?: boolean
  trendData: TrendDataPoint[]
  loading?: boolean
}) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const tooltipStyle = useChartTooltipStyle(dark)
  const colors = {
    text: dark ? '#e5e5e5' : '#525252',
    grid: dark ? '#404040' : '#e5e5e5',
    input: '#3b82f6',
    output: '#10b981',
    cacheCreation: '#f59e0b',
    cacheRead: '#06b6d4',
  }
  const hasData = !!trendData?.length
  const data = hasData ? {
    labels: trendData.map(d => d.date),
    datasets: [
      { label: 'Input', data: trendData.map(d => d.input_tokens), borderColor: colors.input, backgroundColor: `${colors.input}20`, fill: true, tension: 0.3 },
      { label: 'Output', data: trendData.map(d => d.output_tokens), borderColor: colors.output, backgroundColor: `${colors.output}20`, fill: true, tension: 0.3 },
      { label: 'Cache Creation', data: trendData.map(d => d.cache_creation_tokens), borderColor: colors.cacheCreation, backgroundColor: `${colors.cacheCreation}20`, fill: true, tension: 0.3 },
      { label: 'Cache Read', data: trendData.map(d => d.cache_read_tokens), borderColor: colors.cacheRead, backgroundColor: `${colors.cacheRead}20`, fill: true, tension: 0.3 },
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
  return <div className={'card ' + (fullWidth ? 'p-3.5 dashboard-token-trend-full' : 'p-4' + (workspace ? ' chart-workspace' : ''))}>
    <h3 className={'text-sm font-semibold text-gray-900 dark:text-white ' + (fullWidth ? 'mb-3' : 'mb-4')}>{t('admin.dashboard.tokenUsageTrend')}</h3>
    {loading && !trendData.length ? <div className={fullWidth ? 'flex h-64 items-center justify-center' : 'flex h-48 items-center justify-center'}><LoadingSpinner /></div>
      : hasData && data ? <div className={fullWidth ? 'relative h-64' : 'h-48'}><Line data={data} options={options} /></div>
      : <div className={fullWidth ? 'flex h-64 flex-col items-center justify-center gap-2 surface-muted' : 'flex h-48 flex-col items-center justify-center gap-2 surface-muted'}>
        <Icon name="chart" size="lg" className="opacity-60" />
        <span className="text-sm">{t('admin.dashboard.noDataAvailable')}</span>
      </div>}
  </div>
}
