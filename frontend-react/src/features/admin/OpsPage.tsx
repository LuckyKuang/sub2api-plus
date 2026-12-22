import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import opsAPI, {
  type OpsDashboardOverview,
  type OpsErrorDistributionResponse,
  type OpsErrorTrendResponse,
  type OpsLatencyHistogramResponse,
  type OpsThroughputTrendResponse,
} from '@/api/admin/ops'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import OpsDashboardHeader from '@/views/admin/ops/components/OpsDashboardHeader'
import OpsConcurrencyCard from '@/views/admin/ops/components/OpsConcurrencyCard'
import OpsSwitchRateTrendChart from '@/views/admin/ops/components/OpsSwitchRateTrendChart'
import OpsThroughputTrendChart from '@/views/admin/ops/components/OpsThroughputTrendChart'
import OpsLatencyChart from '@/views/admin/ops/components/OpsLatencyChart'
import OpsErrorDistributionChart from '@/views/admin/ops/components/OpsErrorDistributionChart'
import OpsErrorTrendChart from '@/views/admin/ops/components/OpsErrorTrendChart'
import OpsOpenAITokenStatsCard from '@/views/admin/ops/components/OpsOpenAITokenStatsCard'

type TimeRange = '5m' | '30m' | '1h' | '6h' | '24h'
type QueryMode = 'auto' | 'raw' | 'preagg'
type OpsTab = 'overview' | 'alerts' | 'logs'

/** Port of views/admin/ops/OpsDashboard.vue using the shared header and chart components. */
export default function OpsPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<OpsTab>('overview')
  const [timeRange, setTimeRange] = useState<TimeRange>('1h')
  const [platform, setPlatform] = useState('')
  const [groupId, setGroupId] = useState<number | null>(null)
  const [queryMode] = useState<QueryMode>('auto')
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [overview, setOverview] = useState<OpsDashboardOverview | null>(null)
  const [throughputTrend, setThroughputTrend] = useState<OpsThroughputTrendResponse | null>(null)
  const [switchTrend, setSwitchTrend] = useState<OpsThroughputTrendResponse | null>(null)
  const [latencyHistogram, setLatencyHistogram] = useState<OpsLatencyHistogramResponse | null>(null)
  const [errorTrend, setErrorTrend] = useState<OpsErrorTrendResponse | null>(null)
  const [errorDistribution, setErrorDistribution] = useState<OpsErrorDistributionResponse | null>(null)
  const [loadingSwitchTrend, setLoadingSwitchTrend] = useState(false)
  const [loadingTrend, setLoadingTrend] = useState(false)
  const [loadingLatency, setLoadingLatency] = useState(false)
  const [loadingErrorTrend, setLoadingErrorTrend] = useState(false)
  const [loadingErrorDistribution, setLoadingErrorDistribution] = useState(false)
  const [showOpenAITokenStats, setShowOpenAITokenStats] = useState(false)
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(false)
  const [autoRefreshCountdown, setAutoRefreshCountdown] = useState(0)
  const [autoRefreshIntervalSeconds, setAutoRefreshIntervalSeconds] = useState(0)
  const [refreshToken, setRefreshToken] = useState(0)
  const fetchSeq = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const workspaceTabs = [
    { value: 'overview' as const, label: t('workspace.opsMonitoring'), panelId: 'ops-panel-overview' },
    { value: 'alerts' as const, label: t('workspace.alerts'), panelId: 'ops-panel-alerts' },
    { value: 'logs' as const, label: t('workspace.systemLogs'), panelId: 'ops-panel-logs' },
  ]

  const buildApiParams = useCallback(() => ({
    platform: platform || undefined,
    group_id: groupId ?? undefined,
    mode: queryMode,
    time_range: timeRange,
  }), [platform, groupId, queryMode, timeRange])

  const fetchData = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const seq = ++fetchSeq.current
    const signal = controller.signal
    const params = buildApiParams()

    setLoading(true)
    setLoadingTrend(true)
    setLoadingSwitchTrend(true)
    setLoadingLatency(true)
    setLoadingErrorTrend(true)
    setLoadingErrorDistribution(true)

    const end = new Date()
    const start = new Date(end.getTime() - 5 * 60 * 60 * 1000)
    const switchParams = {
      platform: platform || undefined,
      group_id: groupId ?? undefined,
      mode: queryMode,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
    }

    const tasks: Promise<unknown>[] = []
    tasks.push((async () => {
      try {
        const data = await opsAPI.getDashboardSnapshotV2(params, { signal })
        if (seq !== fetchSeq.current) return
        setOverview(data.overview)
        setThroughputTrend(data.throughput_trend)
        setErrorTrend(data.error_trend)
      } catch (error) {
        if (seq !== fetchSeq.current || signal.aborted) return
        try {
          const call = (name: string) => typeof (opsAPI as any)[name] === 'function' ? (opsAPI as any)[name](params, { signal }) : Promise.resolve(null)
          const [overviewData, throughputData, errorData] = await Promise.all([
            call('getDashboardOverview'),
            call('getThroughputTrend'),
            call('getErrorTrend'),
          ])
          if (seq !== fetchSeq.current) return
          setOverview(overviewData)
          setThroughputTrend(throughputData)
          setErrorTrend(errorData)
        } catch { /* keep prior data */ }
      } finally {
        if (seq === fetchSeq.current) { setLoading(false); setLoadingTrend(false); setLoadingErrorTrend(false) }
      }
    })())
    const safe = (name: string, args: any[]) => {
      const fn = (opsAPI as any)[name]
      return typeof fn === 'function' ? Promise.resolve(fn(...args)) : Promise.reject(new Error('unavailable'))
    }
    tasks.push(safe('getThroughputTrend', [switchParams, { signal }]).then(data => {
      if (seq === fetchSeq.current) setSwitchTrend(data)
    }).catch(() => { if (seq === fetchSeq.current) setSwitchTrend(null) }).finally(() => {
      if (seq === fetchSeq.current) setLoadingSwitchTrend(false)
    }))
    tasks.push(safe('getLatencyHistogram', [params, { signal }]).then(data => {
      if (seq === fetchSeq.current) setLatencyHistogram(data)
    }).catch(() => { if (seq === fetchSeq.current) setLatencyHistogram(null) }).finally(() => {
      if (seq === fetchSeq.current) setLoadingLatency(false)
    }))
    tasks.push(safe('getErrorDistribution', [params, { signal }]).then(data => {
      if (seq === fetchSeq.current) setErrorDistribution(data)
    }).catch(() => { if (seq === fetchSeq.current) setErrorDistribution(null) }).finally(() => {
      if (seq === fetchSeq.current) setLoadingErrorDistribution(false)
    }))
    tasks.push(safe('getAdvancedSettings', [{ signal }]).then(settings => {
      if (seq !== fetchSeq.current) return
      setShowOpenAITokenStats(Boolean((settings as any)?.display_openai_token_stats))
      const enabled = Boolean((settings as any)?.auto_refresh_enabled)
      const seconds = Number((settings as any)?.auto_refresh_interval_seconds) || 0
      setAutoRefreshEnabled(enabled && seconds > 0)
      setAutoRefreshIntervalSeconds(seconds)
      setAutoRefreshCountdown(enabled && seconds > 0 ? seconds : 0)
    }).catch(() => {}))
    await Promise.allSettled(tasks)
    if (seq === fetchSeq.current) {
      setLastUpdated(new Date())
      if (autoRefreshEnabled && autoRefreshIntervalSeconds > 0) setAutoRefreshCountdown(autoRefreshIntervalSeconds)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildApiParams, platform, groupId, queryMode])

  useEffect(() => {
    void fetchData()
    return () => { abortRef.current?.abort() }
  }, [fetchData])

  const refresh = useCallback(() => { setRefreshToken(value => value + 1); void fetchData() }, [fetchData])

  useEffect(() => {
    if (!autoRefreshEnabled || loading) return
    if (autoRefreshCountdown <= 0) { refresh(); return }
    const timer = window.setTimeout(() => setAutoRefreshCountdown(current => Math.max(0, current - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [autoRefreshEnabled, loading, autoRefreshCountdown, refresh])

  const header = <OpsDashboardHeader
    workspace
    showOverview={tab === 'overview'}
    overview={overview}
    platform={platform}
    groupId={groupId}
    timeRange={timeRange}
    queryMode={queryMode}
    loading={loading}
    lastUpdated={lastUpdated}
    thresholds={null}
    autoRefreshEnabled={autoRefreshEnabled}
    autoRefreshCountdown={autoRefreshCountdown}
    fullscreen={false}
    navigation={<WorkspaceTabs embedded tabs={workspaceTabs} value={tab} label={t('admin.ops.title')} onChange={value => setTab(value as OpsTab)} />}
    panels={<>
      <div style={{ display: tab === 'alerts' ? undefined : 'none' }} id="ops-panel-alerts" role="tabpanel" aria-label={t('workspace.alerts')} className="workspace-body">
        <div className="card p-6 text-sm surface-muted">{t('workspace.alerts')} · {t('common.disabled')}</div>
      </div>
      <div style={{ display: tab === 'logs' ? undefined : 'none' }} id="ops-panel-logs" role="tabpanel" aria-label={t('workspace.systemLogs')} className="workspace-shell workspace-body workspace-scroll">
        <div className="card p-6 text-sm surface-muted">{t('common.noData')}</div>
      </div>
    </>}
    onUpdatePlatform={(value: any) => { setPlatform(String(value || '')); }}
    onUpdateGroup={(value: any) => {
      if (value === null || value === '' || typeof value === 'boolean') { setGroupId(null); return }
      const id = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
      setGroupId(Number.isFinite(id) && id > 0 ? id : null)
    }}
    onUpdateTimeRange={(value: any) => { const next = String(value || '1h'); if (['5m', '30m', '1h', '6h', '24h'].includes(next)) setTimeRange(next as TimeRange) }}
    onRefresh={refresh}
    onOpenRequestDetails={() => {}}
    onOpenErrorDetails={() => {}}
    onOpenSettings={() => {}}
    onOpenAlertRules={() => {}}
    onEnterFullscreen={() => {}}
    onExitFullscreen={() => {}}
  >
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
      <div data-testid="ops-concurrency-card" className="h-[360px] lg:col-span-1">
        <OpsConcurrencyCard platformFilter={platform} groupIdFilter={groupId} refreshToken={refreshToken} />
      </div>
      <div className="h-[360px] lg:col-span-1">
        <OpsSwitchRateTrendChart points={switchTrend?.points ?? []} loading={loadingSwitchTrend} timeRange="5h" fullscreen={false} />
      </div>
      <div className="h-[360px] lg:col-span-2">
        <OpsThroughputTrendChart
          points={throughputTrend?.points ?? []}
          byPlatform={throughputTrend?.by_platform ?? []}
          topGroups={throughputTrend?.top_groups ?? []}
          loading={loadingTrend}
          timeRange={timeRange}
          fullscreen={false}
          onSelectPlatform={(next: string) => { setPlatform(next || ''); setGroupId(null) }}
          onSelectGroup={(next: number) => { setGroupId(Number.isFinite(next) && next > 0 ? next : null) }}
          onOpenDetails={() => {}}
        />
      </div>
    </div>

    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      <OpsLatencyChart latencyData={latencyHistogram} loading={loadingLatency} />
      <OpsErrorDistributionChart data={errorDistribution} loading={loadingErrorDistribution} onOpenDetails={() => {}} />
      <OpsErrorTrendChart points={errorTrend?.points ?? []} loading={loadingErrorTrend} timeRange={timeRange} onOpenRequestErrors={() => {}} onOpenUpstreamErrors={() => {}} />
    </div>

    {showOpenAITokenStats ? <div className="grid grid-cols-1 gap-6">
      <OpsOpenAITokenStatsCard platformFilter={platform} groupIdFilter={groupId} refreshToken={refreshToken} />
    </div> : null}
  </OpsDashboardHeader>

  return <div className="workspace-page">{header}</div>
}
