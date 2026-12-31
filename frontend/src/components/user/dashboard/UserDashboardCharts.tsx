import { useTranslation } from 'react-i18next'
import { Doughnut } from 'react-chartjs-2'
import { Chart as ChartJS, ArcElement, Tooltip, Legend, type ChartData, type ScriptableContext } from 'chart.js'
import { LoadingSpinner } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { Select } from '@/components/common/Select'
import { DistributionBreakdownCard, type DistributionMetricItem } from '@/components/charts/DistributionBreakdownCard'
import { TokenUsageTrend } from '@/components/charts/TokenUsageTrend'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { formatCostFixed as formatCost, formatNumberLocaleString as formatNumber, formatTokensK as formatTokens } from '@/utils/format'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'
import type { TrendDataPoint, ModelStat } from '@/types'
import './userDashboard.css'

ChartJS.register(ArcElement, Tooltip, Legend)

const chartColors = ['#4f46e5', '#818cf8', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#6366f1', '#22d3ee', '#34d399', '#fbbf24', '#f472b6', '#a78bfa']

function doughnutFill(context: ScriptableContext<'doughnut'>) {
  const color = chartColors[context.dataIndex % chartColors.length]!
  const area = context.chart.chartArea
  if (!area) return color
  const gradient = context.chart.ctx.createLinearGradient(area.left, area.top, area.right, area.bottom)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, `${color}80`)
  return gradient
}

export function UserDashboardCharts({ workspace, showToolbar, loading, startDate, endDate, granularity, trend, models, onDateRangeChange, onGranularityChange, onRefresh }: {
  workspace?: boolean
  showToolbar?: boolean
  loading: boolean
  startDate: string
  endDate: string
  granularity: string
  trend: TrendDataPoint[]
  models: ModelStat[]
  onDateRangeChange: (range: { startDate: string; endDate: string; preset: string | null }) => void
  onGranularityChange: (value: string) => void
  onRefresh: () => void
}) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const hasModels = !!models?.length
  const modelTokenTotal = models.reduce((sum, model) => sum + Number(model.total_tokens || 0), 0)
  const modelTokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, modelTokenTotal)
  const modelTokenSharePercent = (tokens: number | null | undefined) => tokenShare(tokens, modelTokenTotal) ?? 0
  const modelCardMetrics = (model: ModelStat): DistributionMetricItem[] => [
    { label: t('dashboard.actual'), value: `$${formatCost(model.actual_cost)}`, tone: 'actual' },
    { label: t('dashboard.standard'), value: `$${formatCost(model.cost)}`, tone: 'standard' },
  ]
  const modelData: ChartData<'doughnut'> | null = hasModels ? {
    labels: models.map(m => m.model),
    datasets: [{ data: models.map(m => m.total_tokens), backgroundColor: doughnutFill, borderWidth: 0, hoverOffset: 6 }],
  } : null
  const doughnutOptions = {
    animation: false as const,
    responsive: true,
    maintainAspectRatio: false,
    cutout: '64%',
    plugins: {
      legend: { display: false },
      tooltip: {
        ...chartTooltipStyle(dark),
        callbacks: {
          label: (context: { dataset: { data: number[] }; label: string; parsed: number }) => {
            const total = context.dataset.data.reduce((sum, value) => sum + value, 0)
            return `${context.label}: ${formatTokens(context.parsed)} tokens (${formatTokenShare(context.parsed, total) ?? '0.0%'})`
          },
        },
      },
    },
  }
  return <div className={workspace ? 'workspace-body user-dashboard-charts' : 'space-y-6'}>
    {showToolbar !== false && <div className="card p-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium surface-muted">{t('dashboard.timeRange')}:</span>
          <DateRangePicker startDate={startDate} endDate={endDate} onChange={onDateRangeChange} />
        </div>
        <button onClick={onRefresh} disabled={loading} className="btn btn-secondary">{t('common.refresh')}</button>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-sm font-medium surface-muted">{t('dashboard.granularity')}:</span>
          <div className="w-28">
            <Select value={granularity} options={[{ value: 'day', label: t('dashboard.day') }, { value: 'hour', label: t('dashboard.hour') }]}
              onChange={value => onGranularityChange(String(value))} />
          </div>
        </div>
      </div>
    </div>}
    <div className={'grid grid-cols-1 gap-6 lg:grid-cols-2' + (workspace ? ' workspace-body user-chart-grid' : '')}>
      <div className={'card relative overflow-hidden p-4' + (workspace ? ' user-model-chart' : '')}>
        {loading && !models.length && <div className="absolute inset-0 z-10 flex items-center justify-center surface-inset"><LoadingSpinner size="md" /></div>}
        <h3 className="dist-header mb-4 text-sm font-semibold text-gray-900 dark:text-white">{t('dashboard.modelDistribution')}</h3>
        {modelData ? <div className="dist-body">
          <div className="dist-doughnut-wrap">
            <Doughnut data={modelData} options={doughnutOptions} />
            <div className="dist-doughnut-center">
              <span className="dist-doughnut-total" title={formatTokens(modelTokenTotal)}>{formatTokens(modelTokenTotal)}</span>
              <span className="dist-doughnut-label">{t('dashboard.totalTokens')}</span>
            </div>
          </div>
          <div className="dist-list-scroll" data-testid="user-model-distribution-records">
            <div className="dist-list">
              {models.map((model, index) => <DistributionBreakdownCard key={model.model}
                color={chartColors[index % chartColors.length]} title={model.model} titleTestId="user-model-distribution-name"
                primaryValue={formatTokens(model.total_tokens)} shareLabel={modelTokenShare(model.total_tokens)} sharePercent={modelTokenSharePercent(model.total_tokens)}
                requestsLabel={t('dashboard.requests')} requestsValue={formatNumber(model.requests)} metrics={modelCardMetrics(model)} />)}
            </div>
          </div>
        </div> : <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-2 text-sm surface-muted">
          <Icon name="chart" size="lg" className="opacity-40" />
          <span>{t('dashboard.noDataAvailable')}</span>
        </div>}
      </div>
      <TokenUsageTrend workspace={workspace} trendData={trend} loading={loading} />
    </div>
  </div>
}
