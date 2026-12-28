import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Doughnut } from 'react-chartjs-2'
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js'
import { LoadingSpinner } from '@/components/common/primitives'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'
import { getUserBreakdown } from '@/api/admin/dashboard'
import type { GroupStat, UserBreakdownItem } from '@/types'
import { DistributionBreakdownCard, type DistributionMetricItem } from './DistributionBreakdownCard'
import { UserBreakdownRows } from './UserBreakdownRows'
import { chartColors, formatCost, formatNumber, formatTokens, toFiniteNumber } from './chartFormat'

ChartJS.register(ArcElement, Tooltip, Legend)

type DistributionMetric = 'tokens' | 'actual_cost'

/** Port of components/charts/GroupDistributionChart.vue. */
export function GroupDistributionChart({
  groupStats, loading = false, embedded = false, metric = 'tokens', showMetricToggle = false, enableBreakdown = true, showAccountCost = true,
  startDate, endDate, filters, onMetricChange,
}: {
  groupStats: GroupStat[]
  loading?: boolean
  embedded?: boolean
  metric?: DistributionMetric
  showMetricToggle?: boolean
  enableBreakdown?: boolean
  showAccountCost?: boolean
  startDate?: string
  endDate?: string
  filters?: Record<string, unknown>
  onMetricChange?: (value: DistributionMetric) => void
}) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const tooltipStyle = useChartTooltipStyle(dark)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [breakdownItems, setBreakdownItems] = useState<UserBreakdownItem[]>([])
  const [breakdownLoading, setBreakdownLoading] = useState(false)

  const toggleBreakdown = async (type: string, id: number | string) => {
    const key = `${type}-${id}`
    if (expandedKey === key) { setExpandedKey(null); return }
    setExpandedKey(key)
    setBreakdownLoading(true)
    setBreakdownItems([])
    try {
      const res = await getUserBreakdown({ ...filters, start_date: startDate, end_date: endDate, group_id: Number(id) })
      setBreakdownItems(res.users || [])
    } catch {
      setBreakdownItems([])
    } finally {
      setBreakdownLoading(false)
    }
  }

  const metricKey = metric === 'actual_cost' ? 'actual_cost' : 'total_tokens'
  const displayGroupStats = groupStats?.length ? [...groupStats].sort((a, b) => toFiniteNumber(b[metricKey]) - toFiniteNumber(a[metricKey])) : []
  const totalTokens = displayGroupStats.reduce((sum, group) => sum + toFiniteNumber(group.total_tokens), 0)
  const totalActualCost = displayGroupStats.reduce((sum, group) => sum + toFiniteNumber(group.actual_cost), 0)
  const centerTotal = metric === 'actual_cost' ? `$${formatCost(totalActualCost)}` : formatTokens(totalTokens)
  const centerLabel = metric === 'actual_cost' ? t('admin.dashboard.actualCost') : t('admin.dashboard.totalTokens')
  const shareLabel = (group: GroupStat) => metric === 'actual_cost' ? formatTokenShare(group.actual_cost, totalActualCost) : formatTokenShare(group.total_tokens, totalTokens)
  const sharePercent = (group: GroupStat) => (metric === 'actual_cost' ? tokenShare(group.actual_cost, totalActualCost) : tokenShare(group.total_tokens, totalTokens)) ?? 0
  const cardMetrics = (group: GroupStat): DistributionMetricItem[] => {
    const metrics: DistributionMetricItem[] = []
    if (metric === 'actual_cost') metrics.push({ label: t('admin.dashboard.tokens'), value: formatTokens(group.total_tokens) })
    else metrics.push({ label: t('admin.dashboard.actual'), value: `$${formatCost(group.actual_cost)}`, tone: 'actual' })
    if (showAccountCost) metrics.push({ label: t('admin.dashboard.accountCost'), value: `$${formatCost(group.account_cost)}`, tone: 'account' })
    metrics.push({ label: t('admin.dashboard.standard'), value: `$${formatCost(group.cost)}`, tone: 'standard' })
    return metrics
  }
  const chartData = groupStats?.length ? {
    labels: displayGroupStats.map(g => g.group_name || String(g.group_id)),
    datasets: [{
      data: displayGroupStats.map(g => toFiniteNumber(metric === 'actual_cost' ? g.actual_cost : g.total_tokens)),
      backgroundColor: displayGroupStats.map((_, index) => chartColors[index % chartColors.length]),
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
  const toggleButtons = [['tokens', 'admin.dashboard.metricTokens'], ['actual_cost', 'admin.dashboard.metricActualCost']] as const

  return <div className={embedded ? 'flex min-h-0 flex-1 flex-col' : 'card p-4'}>
    {!embedded && <div className="dist-header mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.dashboard.groupDistribution')}</h3>
      {showMetricToggle && <div className="segmented-control">
        {toggleButtons.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={metric === value} onClick={() => onMetricChange?.(value)}>{t(key)}</button>)}
      </div>}
    </div>}
    {loading ? <div className={embedded ? 'flex min-h-48 flex-1 items-center justify-center' : 'flex h-48 items-center justify-center'}><LoadingSpinner /></div>
      : displayGroupStats.length > 0 && chartData ? <div className={'dist-body' + (embedded ? ' flex-1' : '')}>
        <div className="dist-doughnut-wrap">
          <Doughnut data={chartData} options={options} />
          <div className="dist-doughnut-center">
            <span className="dist-doughnut-total" title={centerTotal}>{centerTotal}</span>
            <span className="dist-doughnut-label">{centerLabel}</span>
          </div>
        </div>
        <div className="dist-list-scroll" data-testid="group-distribution-records">
          <div className="dist-list">
            {displayGroupStats.map((group, index) => {
              const key = `group-${group.group_id}`
              const clickable = enableBreakdown && group.group_id > 0
              return <DistributionBreakdownCard key={group.group_id}
                color={chartColors[index % chartColors.length]}
                title={group.group_name || t('admin.dashboard.noGroup')}
                tooltip={group.group_name || String(group.group_id)}
                primaryValue={metric === 'actual_cost' ? `$${formatCost(group.actual_cost)}` : formatTokens(group.total_tokens)}
                primaryIsCost={metric === 'actual_cost'}
                shareLabel={shareLabel(group)}
                sharePercent={sharePercent(group)}
                clickable={clickable}
                expanded={expandedKey === key}
                showChevron={clickable}
                requestsLabel={t('admin.dashboard.requests')}
                requestsValue={formatNumber(group.requests)}
                metrics={cardMetrics(group)}
                onSelect={() => { if (clickable) void toggleBreakdown('group', group.group_id) }}
                expandedContent={expandedKey === key ? <UserBreakdownRows items={breakdownItems} loading={breakdownLoading} showAccountCost={showAccountCost} totalTokens={group.total_tokens} /> : undefined} />
            })}
          </div>
        </div>
      </div>
      : <div className={embedded ? 'flex min-h-48 flex-1 items-center justify-center text-sm surface-muted' : 'flex h-48 items-center justify-center text-sm surface-muted'}>
        {t('admin.dashboard.noDataAvailable')}
      </div>}
  </div>
}
