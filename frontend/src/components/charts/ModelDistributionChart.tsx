import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Doughnut } from 'react-chartjs-2'
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js'
import { LoadingSpinner } from '@/components/common/primitives'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'
import { getUserBreakdown } from '@/api/admin/dashboard'
import type { ModelStat, UserBreakdownItem, UserSpendingRankingItem } from '@/types'
import { DistributionBreakdownCard, type DistributionMetricItem } from './DistributionBreakdownCard'
import { UserBreakdownRows } from './UserBreakdownRows'
import { chartColors, formatCost, formatNumber, formatTokens, toFiniteNumber } from './chartFormat'

ChartJS.register(ArcElement, Tooltip, Legend)

type DistributionMetric = 'tokens' | 'actual_cost'
type ModelSource = 'requested' | 'upstream' | 'mapping'
type RankingDisplayItem = UserSpendingRankingItem & { isOther?: boolean }

const getRankingUserLabelWith = (item: UserSpendingRankingItem, t: (key: string, options?: Record<string, unknown>) => string) => {
  if (item.username?.trim()) return item.username.trim()
  if (item.email?.trim()) return item.email.trim()
  return t('admin.redeem.userPrefix', { id: item.user_id })
}

/** Port of components/charts/ModelDistributionChart.vue. */
export function ModelDistributionChart({
  workspace, modelStats, upstreamModelStats = [], mappingModelStats = [], source = 'requested', enableRankingView = false, rankingItems = [],
  rankingTotalActualCost = 0, rankingTotalRequests = 0, rankingTotalTokens = 0, loading = false, metric = 'tokens', showSourceToggle = false,
  showMetricToggle = false, enableBreakdown = true, showAccountCost = true, rankingLoading = false, rankingError = false, startDate, endDate, filters,
  onMetricChange, onSourceChange, onRankingClick,
}: {
  workspace?: boolean
  modelStats: ModelStat[]
  upstreamModelStats?: ModelStat[]
  mappingModelStats?: ModelStat[]
  source?: ModelSource
  enableRankingView?: boolean
  rankingItems?: UserSpendingRankingItem[]
  rankingTotalActualCost?: number
  rankingTotalRequests?: number
  rankingTotalTokens?: number
  loading?: boolean
  metric?: DistributionMetric
  showSourceToggle?: boolean
  showMetricToggle?: boolean
  enableBreakdown?: boolean
  showAccountCost?: boolean
  rankingLoading?: boolean
  rankingError?: boolean
  startDate?: string
  endDate?: string
  filters?: Record<string, unknown>
  onMetricChange?: (value: DistributionMetric) => void
  onSourceChange?: (value: ModelSource) => void
  onRankingClick?: (item: UserSpendingRankingItem) => void
}) {
  const { t } = useTranslation()
  const dark = useDocumentDarkMode()
  const tooltipStyle = useChartTooltipStyle(dark)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [breakdownItems, setBreakdownItems] = useState<UserBreakdownItem[]>([])
  const [breakdownLoading, setBreakdownLoading] = useState(false)
  const [activeView, setActiveView] = useState<'model_distribution' | 'spending_ranking'>('model_distribution')

  const toggleBreakdown = async (type: string, id: string) => {
    const key = `${type}-${id}`
    if (expandedKey === key) { setExpandedKey(null); return }
    setExpandedKey(key)
    setBreakdownLoading(true)
    setBreakdownItems([])
    try {
      const res = await getUserBreakdown({ ...filters, start_date: startDate, end_date: endDate, model: id, model_source: source })
      setBreakdownItems(res.users || [])
    } catch {
      setBreakdownItems([])
    } finally {
      setBreakdownLoading(false)
    }
  }

  const metricKey = metric === 'actual_cost' ? 'actual_cost' : 'total_tokens'
  const sourceStats = source === 'upstream' ? upstreamModelStats : source === 'mapping' ? mappingModelStats : modelStats
  const displayModelStats = sourceStats?.length ? [...sourceStats].sort((a, b) => toFiniteNumber(b[metricKey]) - toFiniteNumber(a[metricKey])) : []
  const totalTokens = displayModelStats.reduce((sum, model) => sum + toFiniteNumber(model.total_tokens), 0)
  const totalActualCost = displayModelStats.reduce((sum, model) => sum + toFiniteNumber(model.actual_cost), 0)
  const modelCenterTotal = metric === 'actual_cost' ? `$${formatCost(totalActualCost)}` : formatTokens(totalTokens)
  const modelCenterLabel = metric === 'actual_cost' ? t('admin.dashboard.actualCost') : t('admin.dashboard.totalTokens')
  const modelShareLabel = (model: ModelStat) => metric === 'actual_cost' ? formatTokenShare(model.actual_cost, totalActualCost) : formatTokenShare(model.total_tokens, totalTokens)
  const modelSharePercent = (model: ModelStat) => (metric === 'actual_cost' ? tokenShare(model.actual_cost, totalActualCost) : tokenShare(model.total_tokens, totalTokens)) ?? 0
  const modelCardMetrics = (model: ModelStat): DistributionMetricItem[] => {
    const metrics: DistributionMetricItem[] = []
    if (metric === 'actual_cost') metrics.push({ label: t('admin.dashboard.tokens'), value: formatTokens(model.total_tokens) })
    else metrics.push({ label: t('admin.dashboard.actual'), value: `$${formatCost(model.actual_cost)}`, tone: 'actual' })
    if (showAccountCost) metrics.push({ label: t('admin.dashboard.accountCost'), value: `$${formatCost(model.account_cost)}`, tone: 'account' })
    metrics.push({ label: t('admin.dashboard.standard'), value: `$${formatCost(model.cost)}`, tone: 'standard' })
    return metrics
  }
  const chartData = displayModelStats.length ? {
    labels: displayModelStats.map(m => m.model),
    datasets: [{
      data: displayModelStats.map(m => toFiniteNumber(metric === 'actual_cost' ? m.actual_cost : m.total_tokens)),
      backgroundColor: displayModelStats.map((_, index) => chartColors[index % chartColors.length]),
      borderWidth: 0,
    }],
  } : null

  const rankingTokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, rankingTotalTokens)
  const otherRankingItem: RankingDisplayItem | null = (() => {
    if (!rankingItems?.length) return null
    const rankedActualCost = rankingItems.reduce((sum, item) => sum + toFiniteNumber(item.actual_cost), 0)
    const rankedRequests = rankingItems.reduce((sum, item) => sum + toFiniteNumber(item.requests), 0)
    const rankedTokens = rankingItems.reduce((sum, item) => sum + toFiniteNumber(item.tokens), 0)
    const otherActualCost = Math.max((rankingTotalActualCost || 0) - rankedActualCost, 0)
    const otherRequests = Math.max((rankingTotalRequests || 0) - rankedRequests, 0)
    const otherTokens = Math.max((rankingTotalTokens || 0) - rankedTokens, 0)
    if (otherActualCost <= 0.000001 && otherRequests <= 0 && otherTokens <= 0) return null
    return { user_id: 0, email: '', username: '', actual_cost: otherActualCost, requests: otherRequests, tokens: otherTokens, isOther: true }
  })()
  const rankingDisplayItems: RankingDisplayItem[] = rankingItems?.length ? (otherRankingItem ? [...rankingItems, otherRankingItem] : [...rankingItems]) : []
  const rankingTotalDisplayCost = Math.max(toFiniteNumber(rankingTotalActualCost), rankingDisplayItems.reduce((acc, item) => acc + toFiniteNumber(item.actual_cost), 0))
  const rankingCenterTotal = `$${formatCost(rankingTotalDisplayCost)}`
  const rankingChartData = (() => {
    if (!rankingItems?.length) return null
    const labels = rankingItems.map((item, index) => `#${index + 1} ${getRankingUserLabelWith(item, t)}`)
    const data = rankingItems.map(item => toFiniteNumber(item.actual_cost))
    const backgroundColor = rankingItems.map((_, index) => chartColors[index % chartColors.length])
    if (otherRankingItem) {
      labels.push(t('admin.dashboard.spendingRankingOther'))
      data.push(otherRankingItem.actual_cost)
      backgroundColor.push('#94a3b8')
    }
    return { labels, datasets: [{ data, backgroundColor, borderWidth: 0 }] }
  })()
  const getRankingRowLabel = (item: RankingDisplayItem) => item.isOther ? t('admin.dashboard.spendingRankingOther') : getRankingUserLabelWith(item, t)
  const rankingCardMetrics = (item: RankingDisplayItem): DistributionMetricItem[] => {
    const share = rankingTokenShare(item.tokens)
    return [{ label: t('admin.dashboard.spendingRankingTokens'), value: share ? `${formatTokens(item.tokens)} (${share})` : formatTokens(item.tokens) }]
  }

  type TooltipContext = { raw: unknown; label: string; dataset: { data: number[] } }
  const doughnutOptions = {
    animation: false as const,
    responsive: true,
    maintainAspectRatio: false,
    cutout: '64%',
    plugins: {
      legend: { display: false },
      tooltip: {
        ...tooltipStyle,
        callbacks: {
          label: (context: TooltipContext) => {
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
  const rankingDoughnutOptions = {
    ...doughnutOptions,
    plugins: {
      ...doughnutOptions.plugins,
      tooltip: {
        ...tooltipStyle,
        callbacks: {
          label: (context: TooltipContext) => {
            const value = context.raw as number
            const total = context.dataset.data.reduce((a, b) => a + b, 0)
            const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : '0.0'
            return `${context.label}: $${formatCost(value)} (${percentage}%)`
          },
        },
      },
    },
  }

  const sources = [['requested', 'usage.requestedModel'], ['upstream', 'usage.upstreamModel'], ['mapping', 'usage.mapping']] as const
  const metrics = [['tokens', 'admin.dashboard.metricTokens'], ['actual_cost', 'admin.dashboard.metricActualCost']] as const
  const views = [['model_distribution', 'admin.dashboard.viewModelDistribution'], ['spending_ranking', 'admin.dashboard.viewSpendingRanking']] as const
  const empty = <div className="flex h-48 flex-1 items-center justify-center text-sm surface-muted">{t('admin.dashboard.noDataAvailable')}</div>

  let body
  if (activeView === 'model_distribution' && loading && !displayModelStats.length) {
    body = <div className="flex h-48 flex-1 items-center justify-center"><LoadingSpinner /></div>
  } else if (activeView === 'model_distribution' && displayModelStats.length > 0 && chartData) {
    body = <div className="dist-body">
      <div className="dist-doughnut-wrap">
        <Doughnut data={chartData} options={doughnutOptions} />
        <div className="dist-doughnut-center">
          <span className="dist-doughnut-total" title={modelCenterTotal}>{modelCenterTotal}</span>
          <span className="dist-doughnut-label">{modelCenterLabel}</span>
        </div>
      </div>
      <div className="dist-list-scroll" data-testid="model-distribution-records">
        <div className="dist-list">
          {displayModelStats.map((model, index) => {
            const key = `model-${model.model}`
            return <DistributionBreakdownCard key={model.model}
              color={chartColors[index % chartColors.length]}
              title={model.model}
              primaryValue={metric === 'actual_cost' ? `$${formatCost(model.actual_cost)}` : formatTokens(model.total_tokens)}
              primaryIsCost={metric === 'actual_cost'}
              shareLabel={modelShareLabel(model)}
              sharePercent={modelSharePercent(model)}
              clickable={enableBreakdown}
              expanded={expandedKey === key}
              showChevron={enableBreakdown}
              requestsLabel={t('admin.dashboard.requests')}
              requestsValue={formatNumber(model.requests)}
              metrics={modelCardMetrics(model)}
              onSelect={() => { void toggleBreakdown('model', model.model) }}
              expandedContent={expandedKey === key ? <UserBreakdownRows items={breakdownItems} loading={breakdownLoading} showAccountCost={showAccountCost} totalTokens={model.total_tokens} /> : undefined} />
          })}
        </div>
      </div>
    </div>
  } else if (activeView === 'model_distribution') {
    body = empty
  } else if (rankingLoading && !rankingDisplayItems.length) {
    body = <div className="flex h-48 flex-1 items-center justify-center"><LoadingSpinner /></div>
  } else if (rankingError && !rankingDisplayItems.length) {
    body = <div className="flex h-48 flex-1 items-center justify-center text-sm surface-muted">{t('admin.dashboard.failedToLoad')}</div>
  } else if (rankingDisplayItems.length > 0 && rankingChartData) {
    body = <div className="dist-body">
      <div className="dist-doughnut-wrap">
        <Doughnut data={rankingChartData} options={rankingDoughnutOptions} />
        <div className="dist-doughnut-center">
          <span className="dist-doughnut-total" title={rankingCenterTotal}>{rankingCenterTotal}</span>
          <span className="dist-doughnut-label">{t('admin.dashboard.actualCost')}</span>
        </div>
      </div>
      <div className="dist-list-scroll" data-testid="spending-ranking-records">
        <div className="dist-list">
          {rankingDisplayItems.map((item, index) => <DistributionBreakdownCard key={item.isOther ? 'others' : `${item.user_id}-${index}`}
            color={item.isOther ? '#94a3b8' : chartColors[index % chartColors.length]}
            rank={item.isOther ? 'Σ' : `#${index + 1}`}
            title={getRankingRowLabel(item)}
            primaryValue={`$${formatCost(item.actual_cost)}`}
            primaryIsCost
            shareLabel={formatTokenShare(item.actual_cost, rankingTotalDisplayCost)}
            sharePercent={tokenShare(item.actual_cost, rankingTotalDisplayCost) ?? 0}
            clickable={!item.isOther}
            requestsLabel={t('admin.dashboard.spendingRankingRequests')}
            requestsValue={formatNumber(item.requests)}
            metrics={rankingCardMetrics(item)}
            onSelect={() => { if (!item.isOther) onRankingClick?.(item) }} />)}
        </div>
      </div>
    </div>
  } else {
    body = empty
  }

  return <div className={'card p-4' + (workspace ? ' chart-workspace dist-workspace-card' : '')}>
    <div className="dist-header mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
        {!enableRankingView || activeView === 'model_distribution' ? t('admin.dashboard.modelDistribution') : t('admin.dashboard.spendingRankingTitle')}
      </h3>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {showSourceToggle && <div className="segmented-control">
          {sources.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={source === value} onClick={() => onSourceChange?.(value)}>{t(key)}</button>)}
        </div>}
        {showMetricToggle && <div className="segmented-control">
          {metrics.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={metric === value} onClick={() => onMetricChange?.(value)}>{t(key)}</button>)}
        </div>}
        {enableRankingView && <div className="segmented-control">
          {views.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={activeView === value} onClick={() => setActiveView(value)}>{t(key)}</button>)}
        </div>}
      </div>
    </div>
    {body}
  </div>
}
