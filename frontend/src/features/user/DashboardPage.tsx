import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/stores/auth'
import { useViewedUser } from '@/features/user/hooks/useViewedUser'
import { adminSupportContext, supportRequestGeneration } from '@/utils/adminSupportContext'
import { usageAPI, type UserDashboardStats as UserStatsType } from '@/api/usage'
import { getMyPlatformQuotas } from '@/api/user'
import { redeemAPI } from '@/api/redeem'
import { userQueryKey } from './hooks/useUserData'
import { formatDateLocalInput } from '@/utils/format'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { useColumnPreferenceKey } from '@/hooks/useColumnPreferenceKey'
import { LoadingSpinner } from '@/components/common/primitives'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { RefreshControl } from '@/components/common/RefreshControl'
import { PageHead } from '@/components/layout/PageHead'
import { UserCardScroll } from '@/components/user/UserCardScroll'
import { UserDashboardStats } from '@/components/user/dashboard/UserDashboardStats'
import { UserDashboardCharts } from '@/components/user/dashboard/UserDashboardCharts'
import { UserDashboardRecentUsage } from '@/components/user/dashboard/UserDashboardRecentUsage'
import type { UsageLog, TrendDataPoint, ModelStat, PlatformQuotaItem } from '@/types'
import '@/components/user/dashboard/userDashboard.css'

export default function DashboardPage() {
  const { t } = useTranslation()
  const user = useViewedUser()
  const groupBalancesQuery = useQuery({
    queryKey: userQueryKey('group-balances'),
    queryFn: () => redeemAPI.getGroupBalances(),
  })
  const groupBalances = groupBalancesQuery.data ?? []
  const simple = useAuthStore(state => state.isSimpleMode)
  const refreshActor = useAuthStore(state => state.refreshUser)

  const [stats, setStats] = useState<UserStatsType | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingUsage, setLoadingUsage] = useState(false)
  const [loadingCharts, setLoadingCharts] = useState(false)
  const [trendData, setTrendData] = useState<TrendDataPoint[]>([])
  const [modelStats, setModelStats] = useState<ModelStat[]>([])
  const [recentUsage, setRecentUsage] = useState<UsageLog[]>([])
  const [platformQuotas, setPlatformQuotas] = useState<PlatformQuotaItem[] | null>(null)
  const [startDate, setStartDate] = useState(() => formatDateLocalInput(new Date()))
  const [endDate, setEndDate] = useState(() => formatDateLocalInput(new Date()))
  const [granularity, setGranularity] = useState('hour')

  const range = useRef({ startDate, endDate, granularity })
  range.current = { startDate, endDate, granularity }
  const live = useRef({ disposed: false, chartSeq: 0, recentSeq: 0, chartUpdatedAt: 0, forceCharts: true, scope: supportRequestGeneration() })
  const loadingChartsRef = useRef(false)
  loadingChartsRef.current = loadingCharts
  const current = useCallback(() => !live.current.disposed && live.current.scope === supportRequestGeneration(), [])

  const refreshViewedUser = useCallback(async () => {
    const context = adminSupportContext.value
    if (!context) await refreshActor()
  }, [refreshActor])
  const loadStats = useCallback(async () => {
    setLoading(true)
    try {
      const data = await usageAPI.getDashboardStats()
      if (current()) setStats(data)
      await refreshViewedUser()
    } finally { if (current()) setLoading(false) }
  }, [current, refreshViewedUser])
  const loadCharts = useCallback(async () => {
    const seq = ++live.current.chartSeq
    setLoadingCharts(true)
    try {
      const params = { start_date: range.current.startDate, end_date: range.current.endDate }
      const [trend, models] = await Promise.all([
        usageAPI.getDashboardTrend({ ...params, granularity: range.current.granularity as 'day' | 'hour' }),
        usageAPI.getDashboardModels(params),
      ])
      if (!current() || seq !== live.current.chartSeq) return
      setTrendData(trend.trend || [])
      setModelStats(models.models || [])
      live.current.chartUpdatedAt = Date.now()
    } finally { if (current() && seq === live.current.chartSeq) setLoadingCharts(false) }
  }, [current])
  const loadRecent = useCallback(async () => {
    const seq = ++live.current.recentSeq
    setLoadingUsage(true)
    try {
      const data = await usageAPI.getByDateRange(range.current.startDate, range.current.endDate)
      if (current() && seq === live.current.recentSeq) setRecentUsage(data.items.slice(0, 5))
    } finally { if (current() && seq === live.current.recentSeq) setLoadingUsage(false) }
  }, [current])
  const loadPlatformQuotas = useCallback(async () => {
    const data = await getMyPlatformQuotas()
    if (current()) setPlatformQuotas(data.platform_quotas ?? [])
  }, [current])

  const overviewRefresh = useAutoRefresh({
    storageKey: useColumnPreferenceKey('user-overview-refresh'), intervals: [30, 60, 120], defaultInterval: 30, defaultEnabled: true,
    shouldPause: () => loadingChartsRef.current,
    onRefresh: async () => {
      const includeCharts = live.current.forceCharts || Date.now() - live.current.chartUpdatedAt >= 60000
      live.current.forceCharts = false
      const results = await Promise.allSettled([loadStats(), loadRecent(), loadPlatformQuotas(), groupBalancesQuery.refetch(), ...(includeCharts ? [loadCharts()] : [])])
      const failure = results.find(result => result.status === 'rejected')
      if (failure?.status === 'rejected') throw failure.reason
    },
  })
  const refreshAll = () => { live.current.forceCharts = true; return overviewRefresh.refresh() }
  const changeCharts = async () => {
    try { await Promise.all([loadCharts(), loadRecent()]) }
    catch (error) { overviewRefresh.setError(error) }
  }

  const refreshAllRef = useRef(refreshAll)
  refreshAllRef.current = refreshAll
  const changeChartsRef = useRef(changeCharts)
  changeChartsRef.current = changeCharts
  useEffect(() => {
    const state = live.current
    state.disposed = false
    void refreshAllRef.current()
    return () => { state.disposed = true; state.chartSeq++; state.recentSeq++ }
  }, [])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    void changeChartsRef.current()
  }, [startDate, endDate, granularity])

  return <div className="workspace-page user-dashboard">
    <UserCardScroll className="dashboard-activity" data-testid="dashboard-activity">
      <section className="user-dashboard-overview flex flex-col gap-3.5" data-testid="user-dashboard-overview">
        <PageHead title={t('dashboard.title')} description={t('dashboard.welcomeMessage')}
          actions={<div className="dashboard-toolbar flex flex-wrap items-center gap-2.5">
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <span className="text-xs font-medium sm:text-[13px] surface-muted">{t('dashboard.timeRange')}:</span>
              <DateRangePicker startDate={startDate} endDate={endDate} onChange={next => {
                // Keep granularity in sync with the selected range like the admin
                // dashboard: This Month is always daily, longer ranges daily, a
                // single day or less hourly.
                const daysDiff = Math.ceil((Date.parse(next.endDate) - Date.parse(next.startDate)) / 86_400_000)
                const nextGranularity = next.preset === 'thisMonth' || daysDiff > 1 ? 'day' : 'hour'
                setStartDate(next.startDate)
                setEndDate(next.endDate)
                setGranularity(nextGranularity)
              }} />
            </div>
            <div className="dashboard-refresh flex flex-wrap items-center gap-2.5 text-xs surface-muted">
              {stats && <span>{t('inspection.timezone', { zone: stats.timezone || 'UTC' })}</span>}
              <RefreshControl state={overviewRefresh} />
              {!stats && !!overviewRefresh.error && <><p role="alert" className="text-xs text-red-600 dark:text-red-400">{overviewRefresh.error instanceof Error ? overviewRefresh.error.message : String(overviewRefresh.error)}</p><button className="btn btn-secondary" onClick={() => void refreshAll()}>{t('inspection.retry')}</button></>}
            </div>
          </div>} />
        {loading && !stats ? <div className="flex items-center justify-center py-10"><LoadingSpinner /></div>
          : stats ? <UserDashboardStats workspace section="overview" stats={stats} balance={user?.balance || 0} frozenBalance={user?.frozen_balance}
            isSimple={simple} platformQuotas={platformQuotas} groupBalances={groupBalances} /> : null}
      </section>
      {stats && <div className="dashboard-bento">
        <section className="dashboard-bento-charts card-enter" data-testid="dashboard-charts-panel">
          <UserDashboardCharts workspace showToolbar={false} startDate={startDate} endDate={endDate} granularity={granularity} loading={loadingCharts}
            trend={trendData} models={modelStats}
            onDateRangeChange={next => { setStartDate(next.startDate); setEndDate(next.endDate) }} onGranularityChange={setGranularity} onRefresh={() => void refreshAll()} />
        </section>
        <section className="dashboard-bento-recent card-enter" data-testid="dashboard-recent-panel">
          <UserDashboardRecentUsage className="workspace-shell" data={recentUsage} loading={loadingUsage} startDate={startDate} endDate={endDate} />
        </section>
        <section className="dashboard-bento-platforms card-enter" data-testid="dashboard-quotas-panel">
          <UserDashboardStats section="platforms" stats={stats} balance={user?.balance || 0} frozenBalance={user?.frozen_balance} isSimple={simple} platformQuotas={platformQuotas} />
        </section>
      </div>}
    </UserCardScroll>
  </div>
}
