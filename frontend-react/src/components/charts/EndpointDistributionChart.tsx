import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Doughnut } from 'react-chartjs-2'
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js'
import { LoadingSpinner } from '@/components/common/primitives'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'
import { getUserBreakdown } from '@/api/admin/dashboard'
import type { EndpointStat, UserBreakdownItem } from '@/types'
import { DistributionBreakdownCard, type DistributionMetricItem } from './DistributionBreakdownCard'
import { UserBreakdownRows } from './UserBreakdownRows'
import { chartColors, formatCost, formatNumber, formatTokens, toFiniteNumber } from './chartFormat'

ChartJS.register(ArcElement, Tooltip, Legend)

type DistributionMetric = 'tokens' | 'actual_cost'
export type EndpointSource = 'inbound' | 'upstream' | 'path'

/** Port of components/charts/EndpointDistributionChart.vue. */
export function EndpointDistributionChart({
  endpointStats, upstreamEndpointStats = [], endpointPathStats = [], loading = false, embedded = false, title = '', metric = 'tokens', source = 'inbound',
  showMetricToggle = false, showSourceToggle = false, enableBreakdown = true, showAccountCost = false, startDate, endDate, filters, onMetricChange, onSourceChange,
}: {
  endpointStats: EndpointStat[]
  upstreamEndpointStats?: EndpointStat[]
  endpointPathStats?: EndpointStat[]
  loading?: boolean
  embedded?: boolean
  title?: string
  metric?: DistributionMetric
  source?: EndpointSource
  showMetricToggle?: boolean
  showSourceToggle?: boolean
  enableBreakdown?: boolean
  showAccountCost?: boolean
  startDate?: string
  endDate?: string
  filters?: Record<string, unknown>
  onMetricChange?: (value: DistributionMetric) => void
  onSourceChange?: (value: EndpointSource) => void
}) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const tooltipStyle = useChartTooltipStyle(dark)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [breakdownItems, setBreakdownItems] = useState<UserBreakdownItem[]>([])
  const [breakdownLoading, setBreakdownLoading] = useState(false)

  const toggleBreakdown = async (endpoint: string) => {
    if (expandedKey === endpoint) { setExpandedKey(null); return }
    setExpandedKey(endpoint)
    setBreakdownLoading(true)
    setBreakdownItems([])
    try {
      const res = await getUserBreakdown({ ...filters, start_date: startDate, end_date: endDate, endpoint, endpoint_type: source })
      setBreakdownItems(res.users || [])
    } catch {
      setBreakdownItems([])
    } finally {
      setBreakdownLoading(false)
    }
  }

  const sourceStats = source === 'upstream' ? upstreamEndpointStats : source === 'path' ? endpointPathStats : endpointStats
  const metricKey = metric === 'actual_cost' ? 'actual_cost' : 'total_tokens'
  const displayStats = sourceStats?.length ? [...sourceStats].sort((a, b) => toFiniteNumber(b[metricKey]) - toFiniteNumber(a[metricKey])) : []
  const totalTokens = displayStats.reduce((sum, item) => sum + toFiniteNumber(item.total_tokens), 0)
  const totalActualCost = displayStats.reduce((sum, item) => sum + toFiniteNumber(item.actual_cost), 0)
  const centerTotal = metric === 'actual_cost' ? `$${formatCost(totalActualCost)}` : formatTokens(totalTokens)
  const centerLabel = metric === 'actual_cost' ? t('admin.dashboard.actualCost') : t('admin.dashboard.totalTokens')
  const shareLabel = (item: EndpointStat) => metric === 'actual_cost' ? formatTokenShare(item.actual_cost, totalActualCost) : formatTokenShare(item.total_tokens, totalTokens)
  const sharePercent = (item: EndpointStat) => (metric === 'actual_cost' ? tokenShare(item.actual_cost, totalActualCost) : tokenShare(item.total_tokens, totalTokens)) ?? 0
  const cardMetrics = (item: EndpointStat): DistributionMetricItem[] => {
    const metrics: DistributionMetricItem[] = []
    if (metric === 'actual_cost') metrics.push({ label: t('admin.dashboard.tokens'), value: formatTokens(item.total_tokens) })
    else metrics.push({ label: t('admin.dashboard.actual'), value: `$${formatCost(item.actual_cost)}`, tone: 'actual' })
    if (showAccountCost) metrics.push({ label: t('admin.dashboard.accountCost'), value: `$${formatCost(item.account_cost)}`, tone: 'account' })
    metrics.push({ label: t('admin.dashboard.standard'), value: `$${formatCost(item.cost)}`, tone: 'standard' })
    return metrics
  }
  const chartData = displayStats.length ? {
    labels: displayStats.map(item => item.endpoint),
    datasets: [{
      data: displayStats.map(item => toFiniteNumber(metric === 'actual_cost' ? item.actual_cost : item.total_tokens)),
      backgroundColor: displayStats.map((_, index) => chartColors[index % chartColors.length]),
      borderWidth: 0,
    }],
  } : null
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '64%',
    plugins: {
      legend: { display: false },
      tooltip: {
        ...tooltipStyle,
        callbacks: {
          label: (context: { raw: unknown; label: string; dataset: { data: number[] } }) => {
            const value = context.raw as number
            const total = context.dataset.data.reduce((a, b) => a + b, 0)
            const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : '0.0'
            const formattedValue = metric === 'actual_cost' ? `$${formatCost(value)}` : formatTokens(value)
            return `${context.label}: ${formattedValue} (${percentage}%)`
          },
        },
      },
    },
  }
  const sources = [['inbound', 'usage.inbound'], ['upstream', 'usage.upstream'], ['path', 'usage.path']] as const
  const metrics = [['tokens', 'admin.dashboard.metricTokens'], ['actual_cost', 'admin.dashboard.metricActualCost']] as const

  return <div className={embedded ? 'flex min-h-0 flex-1 flex-col' : 'card p-4'}>
    {!embedded && <div className="dist-header mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{title || t('usage.endpointDistribution')}</h3>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {showSourceToggle && <div className="segmented-control">
          {sources.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={source === value} onClick={() => onSourceChange?.(value)}>{t(key)}</button>)}
        </div>}
        {showMetricToggle && <div className="segmented-control">
          {metrics.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={metric === value} onClick={() => onMetricChange?.(value)}>{t(key)}</button>)}
        </div>}
      </div>
    </div>}
    {loading ? <div className={embedded ? 'flex min-h-48 flex-1 items-center justify-center' : 'flex h-48 items-center justify-center'}><LoadingSpinner /></div>
      : displayStats.length > 0 && chartData ? <div className={'dist-body' + (embedded ? ' flex-1' : '')}>
        <div className="dist-doughnut-wrap">
          <Doughnut data={chartData} options={options} />
          <div className="dist-doughnut-center">
            <span className="dist-doughnut-total" title={centerTotal}>{centerTotal}</span>
            <span className="dist-doughnut-label">{centerLabel}</span>
          </div>
        </div>
        <div className="dist-list-scroll" data-testid="endpoint-distribution-records">
          <div className="dist-list">
            {displayStats.map((item, index) => <DistributionBreakdownCard key={item.endpoint}
              color={chartColors[index % chartColors.length]}
              title={item.endpoint}
              primaryValue={metric === 'actual_cost' ? `$${formatCost(item.actual_cost)}` : formatTokens(item.total_tokens)}
              primaryIsCost={metric === 'actual_cost'}
              shareLabel={shareLabel(item)}
              sharePercent={sharePercent(item)}
              clickable={enableBreakdown}
              expanded={expandedKey === item.endpoint}
              showChevron={enableBreakdown}
              requestsLabel={t('admin.dashboard.requests')}
              requestsValue={formatNumber(item.requests)}
              metrics={cardMetrics(item)}
              onSelect={() => { if (enableBreakdown) void toggleBreakdown(item.endpoint) }}
              expandedContent={expandedKey === item.endpoint ? <UserBreakdownRows items={breakdownItems} loading={breakdownLoading} showAccountCost={showAccountCost} totalTokens={item.total_tokens} /> : undefined} />)}
          </div>
        </div>
      </div>
      : <div className={embedded ? 'flex min-h-48 flex-1 items-center justify-center text-sm surface-muted' : 'flex h-48 items-center justify-center text-sm surface-muted'}>
        {t('admin.dashboard.noDataAvailable')}
      </div>}
  </div>
}
