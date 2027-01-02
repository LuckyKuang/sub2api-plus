import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Line } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler } from 'chart.js'
import type { Format } from '@number-flow/react'
import dashboardAPI from '@/api/admin/dashboard'
import adminUsageAPI, { type AdminUsageStatsResponse } from '@/api/admin/usage'
import type { DashboardStats, EndpointStat, GroupStat, TrendDataPoint, ModelStat, UserUsageTrendPoint, UserSpendingRankingItem } from '@/types'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { useColumnPreferenceKey } from '@/hooks/useColumnPreferenceKey'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { PageHead } from '@/components/layout/PageHead'
import { Select } from '@/components/common/Select'
import { RefreshControl } from '@/components/common/RefreshControl'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import { EmptyState, LoadingSpinner } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { ModelDistributionChart } from '@/components/charts/ModelDistributionChart'
import { GroupEndpointDistributionCard } from '@/components/charts/GroupEndpointDistributionCard'
import { TokenUsageTrend } from '@/components/charts/TokenUsageTrend'
import { chartColors, chartFill, formatCost, formatDuration, formatNumber, formatTokens } from '@/components/charts/chartFormat'
import './adminDashboard.css'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler)

const formatLocalDate = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

const getTodayRangeDates = () => {
  const today = formatLocalDate(new Date())
  return { start: today, end: today }
}

const compactFormat: Format = { minimumFractionDigits: 2, maximumFractionDigits: 2 }
const compactParts = (value: number): { value: number; suffix: string; format?: Format } => {
  const abs = Math.abs(value)
  if (abs >= 1_000_000_000) return { value: value / 1_000_000_000, suffix: 'B', format: compactFormat }
  if (abs >= 1_000_000) return { value: value / 1_000_000, suffix: 'M', format: compactFormat }
  if (abs >= 1_000) return { value: value / 1_000, suffix: 'K', format: compactFormat }
  return { value, suffix: '' }
}
const costParts = (value: number) => {
  const abs = Math.abs(value)
  if (abs >= 1000) return { ...compactParts(value), prefix: '$' }
  if (abs >= 1) return { value, prefix: '$', suffix: '', format: { minimumFractionDigits: 2, maximumFractionDigits: 2 } }
  if (abs >= 0.01) return { value, prefix: '$', suffix: '', format: { minimumFractionDigits: 3, maximumFractionDigits: 3 } }
  return { value, prefix: '$', suffix: '', format: { minimumFractionDigits: 4, maximumFractionDigits: 4 } }
}
const rankingLimit = 12

export default function DashboardPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const dark = useDocumentDarkMode()
  const compactCharts = useMediaQuery('(min-width: 1024px) and (max-height: 959px)')
  const [chartTab, setChartTab] = useState('models')
  const dashboardTabs = [{ value: 'models', label: t('workspace.modelsTrend') }, { value: 'users', label: t('workspace.userTrend') }]
  useEffect(() => {
    const frame = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    return () => cancelAnimationFrame(frame)
  }, [chartTab])

  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [usageStats, setUsageStats] = useState<AdminUsageStatsResponse | null>(null)
  const [usageStatsLoading, setUsageStatsLoading] = useState(false)
  const [usageStatsError, setUsageStatsError] = useState('')
  const [loading, setLoading] = useState(false)
  const [chartsLoading, setChartsLoading] = useState(false)
  const [userTrendLoading, setUserTrendLoading] = useState(false)
  const [rankingLoading, setRankingLoading] = useState(false)
  const [rankingError, setRankingError] = useState(false)
  const [trendData, setTrendData] = useState<TrendDataPoint[]>([])
  const [modelStats, setModelStats] = useState<ModelStat[]>([])
  const [groupStats, setGroupStats] = useState<GroupStat[]>([])
  const [inboundEndpointStats, setInboundEndpointStats] = useState<EndpointStat[]>([])
  const [upstreamEndpointStats, setUpstreamEndpointStats] = useState<EndpointStat[]>([])
  const [endpointPathStats, setEndpointPathStats] = useState<EndpointStat[]>([])
  const [userTrend, setUserTrend] = useState<UserUsageTrendPoint[]>([])
  const [userTrendMetric, setUserTrendMetric] = useState<'tokens' | 'actual_cost'>('tokens')
  const [rankingItems, setRankingItems] = useState<UserSpendingRankingItem[]>([])
  const [rankingTotals, setRankingTotals] = useState({ actualCost: 0, requests: 0, tokens: 0 })
  const [granularity, setGranularity] = useState<'day' | 'hour'>('hour')
  const [{ startDate, endDate }, setRange] = useState(() => { const range = getTodayRangeDates(); return { startDate: range.start, endDate: range.end } })

  // Loaders always read the freshest selection, like legacy's refs.
  const live = useRef({ startDate, endDate, granularity, metric: userTrendMetric, stats: null as DashboardStats | null, chartsLoading: false, chartSeq: 0, usageSeq: 0, usersSeq: 0, rankingSeq: 0 })
  live.current.startDate = startDate
  live.current.endDate = endDate
  live.current.granularity = granularity
  live.current.metric = userTrendMetric
  live.current.stats = stats
  live.current.chartsLoading = chartsLoading

  const loadDashboardSnapshot = useCallback(async (includeStats: boolean, includeCharts = true, quiet = false) => {
    const state = live.current
    const currentSeq = ++state.chartSeq
    if (includeStats && !state.stats) setLoading(true)
    setChartsLoading(includeCharts)
    try {
      const response = await dashboardAPI.getSnapshotV2({
        start_date: state.startDate, end_date: state.endDate, granularity: state.granularity,
        include_stats: includeStats, include_trend: includeCharts, include_model_stats: includeCharts, include_group_stats: includeCharts, include_users_trend: false,
      })
      if (currentSeq !== state.chartSeq) return
      if (includeStats && response.stats) setStats(response.stats)
      if (includeCharts) {
        setTrendData(response.trend || [])
        setModelStats(response.models || [])
        setGroupStats(response.groups || [])
      }
    } catch (error) {
      if (currentSeq !== state.chartSeq) return
      if (quiet) throw error
      useAppStore.getState().showError(t('admin.dashboard.failedToLoad'))
      console.error('Error loading dashboard snapshot:', error)
    } finally {
      if (currentSeq === state.chartSeq) { setLoading(false); setChartsLoading(false) }
    }
  }, [t])

  const loadUsageStats = useCallback(async (force = false) => {
    const state = live.current
    const currentSeq = ++state.usageSeq
    setUsageStatsLoading(true)
    setUsageStatsError('')
    try {
      const response = await adminUsageAPI.getStats({ start_date: state.startDate, end_date: state.endDate, ...(force ? { nocache: 1 } : {}) })
      if (currentSeq !== state.usageSeq) return
      setUsageStats(response)
      setInboundEndpointStats(response.endpoints || [])
      setUpstreamEndpointStats(response.upstream_endpoints || [])
      setEndpointPathStats(response.endpoint_paths || [])
    } catch (error) {
      if (currentSeq !== state.usageSeq) return
      setUsageStatsError(extractApiErrorMessage(error, t('usage.overviewLoadFailed')))
      setUsageStats(null)
      setInboundEndpointStats([])
      setUpstreamEndpointStats([])
      setEndpointPathStats([])
    } finally {
      if (currentSeq === state.usageSeq) setUsageStatsLoading(false)
    }
  }, [t])

  const loadUsersTrend = useCallback(async (quiet = false) => {
    const state = live.current
    const currentSeq = ++state.usersSeq
    setUserTrendLoading(true)
    try {
      const response = await dashboardAPI.getUserUsageTrend({ start_date: state.startDate, end_date: state.endDate, granularity: state.granularity, limit: 12, metric: state.metric })
      if (currentSeq !== state.usersSeq) return
      setUserTrend(response.trend || [])
    } catch (error) {
      if (currentSeq !== state.usersSeq) return
      console.error('Error loading users trend:', error)
      if (quiet) throw error
    } finally {
      if (currentSeq === state.usersSeq) setUserTrendLoading(false)
    }
  }, [])

  const loadUserSpendingRanking = useCallback(async (quiet = false) => {
    const state = live.current
    const currentSeq = ++state.rankingSeq
    setRankingLoading(true)
    setRankingError(false)
    try {
      const response = await dashboardAPI.getUserSpendingRanking({ start_date: state.startDate, end_date: state.endDate, limit: rankingLimit })
      if (currentSeq !== state.rankingSeq) return
      setRankingItems(response.ranking || [])
      setRankingTotals({ actualCost: response.total_actual_cost || 0, requests: response.total_requests || 0, tokens: response.total_tokens || 0 })
    } catch (error) {
      if (currentSeq !== state.rankingSeq) return
      console.error('Error loading user spending ranking:', error)
      setRankingError(true)
      if (quiet) throw error
    } finally {
      if (currentSeq === state.rankingSeq) setRankingLoading(false)
    }
  }, [])

  const loadChartData = useCallback(async () => {
    await Promise.all([loadDashboardSnapshot(false), loadUsageStats(false), loadUsersTrend(), loadUserSpendingRanking()])
  }, [loadDashboardSnapshot, loadUsageStats, loadUsersTrend, loadUserSpendingRanking])

  const initialRefresh = useRef(true)
  const overviewRefresh = useAutoRefresh({
    storageKey: useColumnPreferenceKey('admin-overview-refresh'),
    intervals: [30, 60, 120],
    defaultInterval: 30,
    defaultEnabled: true,
    shouldPause: () => live.current.chartsLoading,
    onRefresh: async () => {
      const initial = initialRefresh.current
      initialRefresh.current = false
      const results = await Promise.allSettled([loadDashboardSnapshot(true, true, true), loadUsageStats(!initial), loadUsersTrend(true), loadUserSpendingRanking(true)])
      if (initial && results[0].status === 'rejected') useAppStore.getState().showError(t('admin.dashboard.failedToLoad'))
      const failure = results.find(result => result.status === 'rejected')
      if (failure?.status === 'rejected') throw failure.reason
    },
  })
  const refreshAll = () => overviewRefresh.refresh()
  const refreshAllRef = useRef(refreshAll)
  refreshAllRef.current = refreshAll

  useEffect(() => {
    const state = live.current
    void refreshAllRef.current()
    return () => { state.chartSeq++; state.usageSeq++; state.usersSeq++; state.rankingSeq++ }
  }, [])

  const onDateRangeChange = (range: { startDate: string; endDate: string; preset: string | null }) => {
    const daysDiff = Math.ceil((new Date(range.endDate).getTime() - new Date(range.startDate).getTime()) / (1000 * 60 * 60 * 24))
    // "This Month" always uses daily buckets, even on the 1st or 2nd when its
    // calendar days are one day or less.
    const next = range.preset === 'thisMonth' || daysDiff > 1 ? 'day' : 'hour'
    live.current.startDate = range.startDate
    live.current.endDate = range.endDate
    live.current.granularity = next
    setRange({ startDate: range.startDate, endDate: range.endDate })
    setGranularity(next)
    void loadChartData()
  }
  const onGranularityChange = (value: unknown) => {
    live.current.granularity = value as 'day' | 'hour'
    setGranularity(value as 'day' | 'hour')
    void loadChartData()
  }
  const changeUserTrendMetric = (metric: 'tokens' | 'actual_cost') => {
    if (userTrendMetric === metric) return
    live.current.metric = metric
    setUserTrendMetric(metric)
    setUserTrend([])
    void loadUsersTrend()
  }
  const goToUserUsage = (item: UserSpendingRankingItem) => {
    navigate({ pathname: '/admin/usage', search: new URLSearchParams({ user_id: String(item.user_id), start_date: startDate, end_date: endDate }).toString() })
  }

  const rangeCacheTokens = sumTokenBuckets(usageStats?.total_cache_creation_tokens, usageStats?.total_cache_read_tokens)
  const rangeTokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, usageStats?.total_tokens) ?? '0.0%'
  const formatUserTrendValue = (value: number) => userTrendMetric === 'tokens' ? formatTokens(value) : `$${formatCost(value)}`
  const rangeRequests = usageStats?.total_requests ?? 0
  const rangeTokens = usageStats?.total_tokens ?? 0
  const rangeCost = usageStats?.total_actual_cost ?? 0
  const avgDurationMs = usageStats?.average_duration_ms ?? 0
  const tokenDisplay = compactParts(rangeTokens)
  const costDisplay = costParts(rangeCost)
  const rpmDisplay = compactParts(stats?.rpm ?? 0)
  const tpmDisplay = compactParts(stats?.tpm ?? 0)

  const axisColors = { text: dark ? '#a6a6a6' : '#7a7f9a', grid: dark ? '#3a3a3a' : '#e6e8f4' }
  const lineOptions = useMemo(() => ({
    animation: false as const,
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' as const },
    plugins: {
      legend: { position: 'top' as const, labels: { color: axisColors.text, usePointStyle: true, pointStyle: 'circle', padding: 15, font: { size: 11 } } },
      tooltip: {
        ...chartTooltipStyle(dark),
        itemSort: (a: { raw?: unknown; parsed?: { y?: number | null } }, b: { raw?: unknown; parsed?: { y?: number | null } }) => {
          const aValue = typeof a?.raw === 'number' ? a.raw : Number(a?.parsed?.y ?? 0)
          const bValue = typeof b?.raw === 'number' ? b.raw : Number(b?.parsed?.y ?? 0)
          return bValue - aValue
        },
        callbacks: { label: (context: { dataset: { label?: string }; raw: unknown }) => `${context.dataset.label}: ${formatUserTrendValue(Number(context.raw))}` },
      },
    },
    scales: {
      x: { grid: { color: axisColors.grid }, ticks: { color: axisColors.text, font: { size: 10 } } },
      y: { grid: { color: axisColors.grid }, ticks: { color: axisColors.text, font: { size: 10 }, callback: (value: string | number) => formatUserTrendValue(Number(value)) } },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [dark, userTrendMetric])

  const userTrendChartData = useMemo(() => {
    if (!userTrend?.length) return null
    const getDisplayName = (point: UserUsageTrendPoint) => point.username?.trim() || point.email?.trim() || t('admin.redeem.userPrefix', { id: point.user_id })
    const userGroups = new Map<number, { name: string; data: Map<string, number> }>()
    const allDates = new Set<string>()
    userTrend.forEach(point => {
      allDates.add(point.date)
      if (!userGroups.has(point.user_id)) userGroups.set(point.user_id, { name: getDisplayName(point), data: new Map() })
      userGroups.get(point.user_id)!.data.set(point.date, userTrendMetric === 'tokens' ? point.tokens : point.actual_cost)
    })
    const sortedDates = Array.from(allDates).sort()
    return {
      labels: sortedDates,
      datasets: Array.from(userGroups.values()).map((group, idx) => {
        const color = chartColors[idx % chartColors.length]
        return {
          label: group.name,
          data: sortedDates.map(date => group.data.get(date) || 0),
          borderColor: color,
          backgroundColor: chartFill(color, 0.18),
          fill: true,
          tension: 0.3,
        }
      }),
    }
  }, [userTrend, userTrendMetric, t])

  const granularityOptions = [{ value: 'day', label: t('admin.dashboard.day') }, { value: 'hour', label: t('admin.dashboard.hour') }]
  const granularityControl = <div className="dashboard-granularity-field">
    <span className="dashboard-granularity-label">{t('admin.dashboard.granularity')}</span>
    <Select className="w-[104px]" value={granularity} options={granularityOptions} onChange={onGranularityChange} />
  </div>
  const tag = <span className="dashboard-range-tag">{t('admin.dashboard.selectedRange')}</span>
  const cardFooter = 'kpi-meta mt-2.5 border-t border-[var(--surface-edge)] pt-2 text-xs tabular-nums'
  const rowCard = 'card kpi-card dashboard-resource-card'

  return <div className="workspace-page admin-dashboard">
    <div data-testid="admin-dashboard-overview">
    <PageHead title={t('admin.dashboard.title')} description={t('admin.dashboard.description')}
      actions={<div className="dashboard-toolbar dashboard-overview-bar flex flex-wrap items-center gap-2.5">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <span className="text-xs font-medium sm:text-[13px] surface-muted">{t('admin.dashboard.timeRange')}:</span>
            <DateRangePicker startDate={startDate} endDate={endDate} onChange={onDateRangeChange} />
          </div>
        </div>
        <div className="dashboard-refresh flex flex-wrap items-center gap-2 sm:ml-auto">
          <button type="button" disabled={chartsLoading || usageStatsLoading || overviewRefresh.fetching} className="btn btn-secondary" onClick={() => void refreshAll()}>{t('common.refresh')}</button>
          <RefreshControl state={overviewRefresh} />
          {!stats && !!overviewRefresh.error && <button type="button" className="btn btn-secondary" onClick={() => void refreshAll()}>{t('inspection.retry')}</button>}
        </div>
      </div>} />
    </div>

    {usageStatsError && <div role="alert" data-testid="dashboard-usage-stats-error" className="surface-subcard flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-red-600 dark:text-red-400">
        <span>{usageStatsError}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadUsageStats(true)}>{t('inspection.retry')}</button>
      </div>}
    {loading && !stats ? <div className="workspace-fixed flex flex-col gap-3" data-testid="dashboard-overview-skeleton">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map(n => <div key={`main-sk-${n}`} className="card kpi-card">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton mt-2 h-7 w-28" />
            <div className="skeleton mt-2 h-3 w-36" />
            <div className="mt-2.5 border-t border-[var(--surface-edge)] pt-2"><div className="skeleton h-3 w-full" /></div>
          </div>)}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map(n => <div key={`res-sk-${n}`} className="card kpi-card dashboard-resource-card"><div className="skeleton h-4 w-32" /></div>)}
        </div>
      </div> : stats ? <>
        <div className="dashboard-kpi-primary workspace-fixed grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* Total Requests */}
          <div className="card kpi-card tone-indigo">
            <div className="kpi-top">
              <span className="flex min-w-0 items-center gap-2"><span className="kpi-icon"><Icon name="chart" size="sm" /></span><span className="truncate">{t('usage.totalRequests')}</span></span>
              {tag}
            </div>
            <p className="kpi-value"><NumberFlowValue value={rangeRequests} /></p>
            <p className="mt-0.5 text-xs surface-muted">{t('admin.dashboard.requestsInRange')}</p>
            <div className={cardFooter}>
              <span>{t('admin.dashboard.todayLabel')} {formatNumber(stats.today_requests)}</span>
              <span>{t('admin.dashboard.cumulativeLabel')} {formatNumber(stats.total_requests)}</span>
            </div>
          </div>

          {/* Total Tokens */}
          <div className="card kpi-card tone-cyan">
            <div className="kpi-top">
              <span className="flex min-w-0 items-center gap-2"><span className="kpi-icon"><Icon name="document" size="sm" /></span><span className="truncate">{t('usage.totalTokens')}</span></span>
              {tag}
            </div>
            <p className="kpi-value"><NumberFlowValue value={tokenDisplay.value} format={tokenDisplay.format} suffix={tokenDisplay.suffix} /></p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs tabular-nums surface-muted">
                <span>{t('dashboard.input')} {rangeTokenShare(usageStats?.total_input_tokens)}</span>
                <span aria-hidden="true">·</span>
                <span>{t('dashboard.output')} {rangeTokenShare(usageStats?.total_output_tokens)}</span>
                <span aria-hidden="true">·</span>
                <span className="group relative inline-flex cursor-help items-center gap-0.5" tabIndex={0}>
                  <span>{t('dashboard.cache')} {rangeTokenShare(rangeCacheTokens)}</span>
                  <svg className="h-3.5 w-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="dashboard-cache-popover pointer-events-none absolute left-1/2 top-full z-30 mt-2 hidden w-56 -translate-x-1/2 border border-[var(--surface-edge)] p-3 text-left text-xs shadow-lg group-hover:block group-focus:block surface-panel surface-muted">
                    <span className="mb-2 block font-medium text-gray-900 dark:text-white">{t('usage.cacheBreakdown')}</span>
                    <span className="flex items-center justify-between gap-3">
                      <span>{t('usage.cacheCreationTokensLabel')}</span>
                      <span className="tabular-nums">{formatTokens(usageStats?.total_cache_creation_tokens ?? 0)} ({rangeTokenShare(usageStats?.total_cache_creation_tokens)})</span>
                    </span>
                    <span className="mt-1 flex items-center justify-between gap-3">
                      <span>{t('usage.cacheReadTokensLabel')}</span>
                      <span className="tabular-nums">{formatTokens(usageStats?.total_cache_read_tokens ?? 0)} ({rangeTokenShare(usageStats?.total_cache_read_tokens)})</span>
                    </span>
                  </span>
                </span>
              </p>
            <div className={cardFooter}>
              <span>{t('admin.dashboard.todayLabel')} {formatTokens(stats.today_tokens)}</span>
              <span>{t('admin.dashboard.cumulativeLabel')} {formatTokens(stats.total_tokens)}</span>
            </div>
          </div>

          {/* Total Cost */}
          <div className="card kpi-card tone-emerald">
            <div className="kpi-top">
              <span className="flex min-w-0 items-center gap-2"><span className="kpi-icon"><Icon name="dollar" size="sm" /></span><span className="truncate">{t('usage.totalCost')}</span></span>
              {tag}
            </div>
            <p className="kpi-value text-green-600 dark:text-green-400"><NumberFlowValue value={costDisplay.value} prefix={costDisplay.prefix} format={costDisplay.format} suffix={costDisplay.suffix} /></p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums surface-muted">
              <span className="text-orange-500 dark:text-orange-400">{t('admin.dashboard.accountCost')} ${formatCost(usageStats?.total_account_cost ?? 0)}</span>
              <span aria-hidden="true">·</span>
              <span>{t('admin.dashboard.standard')} ${formatCost(usageStats?.total_cost ?? 0)}</span>
            </p>
            <div className={cardFooter}>
              <span title={`${t('admin.dashboard.actual')} $${formatCost(stats.today_actual_cost)} / ${t('admin.dashboard.accountCost')} $${formatCost(stats.today_account_cost)} / ${t('admin.dashboard.standard')} $${formatCost(stats.today_cost)}`}>
                {t('admin.dashboard.todayLabel')} ${formatCost(stats.today_actual_cost)}
              </span>
              <span title={`${t('admin.dashboard.actual')} $${formatCost(stats.total_actual_cost)} / ${t('admin.dashboard.accountCost')} $${formatCost(stats.total_account_cost)} / ${t('admin.dashboard.standard')} $${formatCost(stats.total_cost)}`}>
                {t('admin.dashboard.cumulativeLabel')} ${formatCost(stats.total_actual_cost)}
              </span>
            </div>
          </div>

          {/* Avg Duration */}
          <div className="card kpi-card tone-amber">
            <div className="kpi-top">
              <span className="flex min-w-0 items-center gap-2"><span className="kpi-icon"><Icon name="clock" size="sm" /></span><span className="truncate">{t('usage.avgDuration')}</span></span>
              {tag}
            </div>
            <p className="kpi-value">
              {avgDurationMs >= 1000
                ? <NumberFlowValue value={avgDurationMs / 1000} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} suffix="s" />
                : <NumberFlowValue value={Math.round(avgDurationMs)} suffix="ms" />}
            </p>
            <p className="mt-0.5 text-xs surface-muted">{t('admin.dashboard.avgDurationInRange')}</p>
            <div className={cardFooter}>
              <span>{t('admin.dashboard.historicalAvg')} {formatDuration(stats.average_duration_ms)}</span>
            </div>
          </div>
        </div>

        <div className="dashboard-kpi-resources workspace-fixed grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* API Keys */}
          <div className={`${rowCard} tone-indigo`}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="kpi-icon shrink-0"><Icon name="key" size="sm" /></span>
              <span className="truncate text-xs surface-muted">{t('admin.dashboard.apiKeys')}</span>
              <NumberFlowValue value={stats.total_api_keys} className="text-sm font-semibold text-gray-900 dark:text-white" />
            </div>
            <span className="shrink-0 text-xs text-green-600 dark:text-green-400">{formatNumber(stats.active_api_keys)} {t('common.active')}</span>
          </div>

          {/* Accounts */}
          <div className={`${rowCard} tone-cyan`}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="kpi-icon shrink-0"><Icon name="server" size="sm" /></span>
              <span className="truncate text-xs surface-muted">{t('admin.dashboard.accounts')}</span>
              <NumberFlowValue value={stats.total_accounts} className="text-sm font-semibold text-gray-900 dark:text-white" />
            </div>
            <div className="flex shrink-0 items-center gap-1.5 text-xs">
              <span className="text-green-600 dark:text-green-400">{formatNumber(stats.normal_accounts)} {t('common.active')}</span>
              {stats.error_accounts > 0 && <span className="text-red-500">{formatNumber(stats.error_accounts)} {t('common.error')}</span>}
            </div>
          </div>

          {/* Users */}
          <div className={`${rowCard} tone-pink`}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="kpi-icon shrink-0"><Icon name="userPlus" size="sm" /></span>
              <span className="truncate text-xs surface-muted">{t('admin.dashboard.users')}</span>
              <NumberFlowValue value={stats.total_users} className="text-sm font-semibold text-gray-900 dark:text-white" />
            </div>
            <span className="shrink-0 text-xs surface-muted">
              <span className="text-emerald-600 dark:text-emerald-400">+{formatNumber(stats.today_new_users)} {t('admin.dashboard.todayLabel')}</span>
              <span className="mx-1" aria-hidden="true">·</span>
              <span>{formatNumber(stats.active_users)} {t('admin.dashboard.active')}</span>
            </span>
          </div>

          {/* Performance */}
          <div className={`${rowCard} tone-emerald`}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="kpi-icon shrink-0"><Icon name="bolt" size="sm" /></span>
              <span className="truncate text-xs surface-muted">{t('admin.dashboard.performance')}</span>
              <NumberFlowValue value={rpmDisplay.value} format={rpmDisplay.format} suffix={`${rpmDisplay.suffix} RPM`} className="text-sm font-semibold text-gray-900 dark:text-white" />
            </div>
            <NumberFlowValue value={tpmDisplay.value} format={tpmDisplay.format} suffix={`${tpmDisplay.suffix} TPM`} className="shrink-0 text-xs font-medium text-violet-600 dark:text-violet-400" />
          </div>
        </div>
      </> : null}

    {stats ? <>
      {compactCharts && <WorkspaceTabs className="workspace-fixed" value={chartTab} tabs={dashboardTabs} label={t('workspace.charts')} onChange={setChartTab} />}
      <div className="workspace-body dashboard-charts">
        {/* Row 1: Model Distribution | Group & Endpoint Distribution */}
        <div className="dashboard-chart-grid grid grid-cols-1 gap-3 lg:grid-cols-2" style={!compactCharts || chartTab === 'models' ? undefined : { display: 'none' }}>
          <ModelDistributionChart workspace modelStats={modelStats} enableRankingView rankingItems={rankingItems}
            rankingTotalActualCost={rankingTotals.actualCost} rankingTotalRequests={rankingTotals.requests} rankingTotalTokens={rankingTotals.tokens}
            loading={chartsLoading} rankingLoading={rankingLoading} rankingError={rankingError} startDate={startDate} endDate={endDate} onRankingClick={goToUserUsage} />
          <GroupEndpointDistributionCard workspace groupStats={groupStats} inboundEndpointStats={inboundEndpointStats} upstreamEndpointStats={upstreamEndpointStats}
            endpointPathStats={endpointPathStats} groupLoading={chartsLoading} endpointLoading={usageStatsLoading} startDate={startDate} endDate={endDate} />
        </div>

        {/* Row 2: Token Usage Trend (Full Width) */}
        <div style={!compactCharts || chartTab === 'models' ? undefined : { display: 'none' }}>
          <TokenUsageTrend fullWidth trendData={trendData} loading={chartsLoading} granularityControl={granularityControl} />
        </div>

        {/* Row 3: Recent Usage (Top 12) (Full Width) */}
        <div className="card dashboard-user-trend" style={!compactCharts || chartTab === 'users' ? undefined : { display: 'none' }}>
          <div className="section-head flex flex-wrap items-center justify-between gap-2.5">
            <h3 className="card-title">{t('admin.dashboard.recentUsage')} (Top 12)</h3>
            <div className="dashboard-user-trend-actions">
              <div className="segmented-control" role="group" aria-label={t('admin.dashboard.recentUsage')}>
                {(['tokens', 'actual_cost'] as const).map(metric => <button key={metric} type="button" className="segmented-option" aria-pressed={userTrendMetric === metric} onClick={() => changeUserTrendMetric(metric)}>
                  {t(metric === 'tokens' ? 'admin.dashboard.tokens' : 'admin.dashboard.actualSpending')}
                </button>)}
              </div>
              {granularityControl}
            </div>
          </div>
          <div className="section-body">
            <div className="dashboard-line-canvas h-64">
              {userTrendLoading && !userTrendChartData ? <div className="flex h-full items-center justify-center"><LoadingSpinner size="md" /></div>
                : userTrendChartData ? <Line data={userTrendChartData} options={lineOptions} />
                : <div className="flex h-full items-center justify-center"><EmptyState title={t('admin.dashboard.noDataAvailable')} /></div>}
            </div>
          </div>
        </div>
      </div>
    </> : !loading ? <div className="card workspace-fixed state-card flex-1">
      <EmptyState title={t('common.noData')} action={<button type="button" className="btn btn-primary" onClick={() => void refreshAll()}>{t('common.refresh')}</button>} />
    </div> : null}
  </div>
}
