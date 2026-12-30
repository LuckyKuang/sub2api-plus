/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import type { MatrixViewState } from '@/features/channel-monitor-v2/monitorZoom'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { isChannelMonitorThroughputHidden, isChannelMonitorUserRankingHidden } from '@/utils/featureFlags'
import * as api from '@/api/channelMonitorV2'
import type {
  HealthState,
  MonitorDimensions,
  MonitorErrorRow,
  MonitorFilter,
  MonitorHealth,
  MonitorMatrixGroupBy,
  MonitorMatrixResponse,
  MonitorModelRow,
  MonitorRange,
  MonitorSnapshot,
  MonitorUserRow,
} from '@/api/channelMonitorV2'
import {
  formatLatencyKpiSecondary,
  formatLatencyPrivacy,
  formatMonitorMs,
  formatMonitorPercent,
  formatMonitorThroughput,
  formatMonitorTokensPerSecond,
  tokensPerSecondFromTpm,
  healthScoreClass,
  monitorErrorCategoryLabel,
  ttftDisplayState,
} from '@/features/channel-monitor-v2/monitorFormat'
import { Icon } from '@/components/common/Icon'
import { LoadingSpinner } from '@/components/common/primitives'
import FilterMultiSelect from '@/features/channel-monitor-v2/FilterMultiSelect'
import { Select } from '@/components/common/Select'
import MetricCell from '@/features/channel-monitor-v2/MetricCell'
import MonitorTrendChart from '@/features/channel-monitor-v2/MonitorTrendChart'
import RelayPulseMatrix from '@/features/channel-monitor-v2/RelayPulseMatrix'
import MonitorRankBadge from '@/features/channel-monitor-v2/MonitorRankBadge'
import MonitorStaticTable from '@/features/channel-monitor-v2/MonitorStaticTable'
import './channelStatusV2.css'

type Tab = 'models' | 'errors' | 'users'

type HealthMode = 'overall' | 'success' | 'ttft' | 'cache'

type TrendView = 'pulse' | 'line'

function csv(value: unknown) {
  return typeof value === 'string' ? value.split(',').filter(Boolean) : []
}
function parseRange(value: unknown): MonitorRange {
  return ['90m', '24h', '7d', '30d'].includes(String(value)) ? (value as MonitorRange) : '90m'
}
function parseMatrixGroupBy(value: unknown): MonitorMatrixGroupBy {
  const allowed: MonitorMatrixGroupBy[] = [
    'platform',
    'platform_group',
    'platform_model',
    'platform_group_model',
  ]
  return allowed.includes(value as MonitorMatrixGroupBy)
    ? (value as MonitorMatrixGroupBy)
    : 'platform_group'
}
function parseTab(value: unknown, allowUsers: boolean): Tab {
  const allowed: Tab[] = allowUsers ? ['models', 'errors', 'users'] : ['models', 'errors']
  return allowed.includes(value as Tab) ? (value as Tab) : 'models'
}
function parseHealthMode(value: unknown): HealthMode {
  const allowed: HealthMode[] = ['overall', 'success', 'ttft', 'cache']
  return allowed.includes(value as HealthMode) ? (value as HealthMode) : 'overall'
}
function parseTrendView(value: unknown): TrendView {
  return value === 'line' ? 'line' : 'pulse'
}
function pathWithQuery(pathname: string, query: Record<string, string | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue
    params.set(key, String(value))
  }
  const search = params.toString()
  return `${pathname}${search ? `?${search}` : ''}`
}

export default function ChannelStatusV2View() {
  const location = useLocation()
  const navigate = useNavigate()
  const locationRef = useRef(location)
  locationRef.current = location
  const { t, i18n } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const te = (key: string) => i18n?.exists?.(key) ?? false
  const teRef = useRef(te)
  teRef.current = te
  const locale = i18n?.resolvedLanguage || i18n?.language || 'zh'
  const localeRef = useRef(locale)
  localeRef.current = locale

  const isAdmin = useAuthStore(state => state.isAdmin)
  const isAdminRef = useRef(isAdmin)
  isAdminRef.current = isAdmin
  /** Admins always see RPM/TPM; users honor the hide-throughput system setting. */
  const showThroughput = isAdmin || !isChannelMonitorThroughputHidden()
  /** Admins always see ranking; users honor the hide-user-ranking system setting. */
  const showUserRanking = isAdmin || !isChannelMonitorUserRankingHidden()
  const showUserRankingRef = useRef(showUserRanking)
  showUserRankingRef.current = showUserRanking

  const initialQuery = (() => {
    const params = new URLSearchParams(location.search)
    return {
      range: params.get('range') ?? undefined,
      platform: params.get('platform') ?? undefined,
      group: params.get('group') ?? undefined,
      model: params.get('model') ?? undefined,
      tab: params.get('tab') ?? undefined,
      group_by: params.get('group_by') ?? undefined,
      health_mode: params.get('health_mode') ?? undefined,
      trend_view: params.get('trend_view') ?? undefined,
    }
  })()

  const ranges: { value: MonitorRange; label: string }[] = [
    { value: '90m', label: t('channelMonitorV2.ranges.90m') },
    { value: '24h', label: t('channelMonitorV2.ranges.24h') },
    { value: '7d', label: t('channelMonitorV2.ranges.7d') },
    { value: '30d', label: t('channelMonitorV2.ranges.30d') },
  ]
  const tabs: Array<{ value: Tab; label: string }> = (() => {
    const items: Array<{ value: Tab; label: string }> = [
      { value: 'models', label: t('channelMonitorV2.tabs.models') },
      { value: 'errors', label: t('channelMonitorV2.tabs.errors') },
    ]
    if (showUserRanking) {
      items.push({ value: 'users', label: t('channelMonitorV2.tabs.users') })
    }
    return items
  })()
  const matrixGroupOptions: { value: MonitorMatrixGroupBy; label: string }[] = [
    { value: 'platform', label: t('channelMonitorV2.groupBy.platform') },
    { value: 'platform_group', label: t('channelMonitorV2.groupBy.platformGroup') },
    { value: 'platform_model', label: t('channelMonitorV2.groupBy.platformModel') },
    { value: 'platform_group_model', label: t('channelMonitorV2.groupBy.platformGroupModel') },
  ]
  const healthModeOptions: { value: HealthMode; label: string }[] = [
    { value: 'overall', label: t('channelMonitorV2.healthMode.overall') },
    { value: 'success', label: t('channelMonitorV2.healthMode.success') },
    { value: 'ttft', label: t('channelMonitorV2.healthMode.ttft') },
    { value: 'cache', label: t('channelMonitorV2.healthMode.cache') },
  ]

  const [filter, setFilter] = useState<MonitorFilter>({
    range: parseRange(initialQuery.range),
    platforms: csv(initialQuery.platform),
    groupIds: csv(initialQuery.group).map(Number).filter(Boolean),
    models: csv(initialQuery.model),
  })
  const filterRef = useRef(filter)
  filterRef.current = filter
  const [activeTab, setActiveTab] = useState<Tab>(() => parseTab(initialQuery.tab, showUserRanking))
  const activeTabRef = useRef(activeTab)
  activeTabRef.current = activeTab
  const [matrixGroupBy, setMatrixGroupBy] = useState<MonitorMatrixGroupBy>(() => parseMatrixGroupBy(initialQuery.group_by))
  const matrixGroupByRef = useRef(matrixGroupBy)
  matrixGroupByRef.current = matrixGroupBy
  const [healthMode, setHealthMode] = useState<HealthMode>(() => parseHealthMode(initialQuery.health_mode))
  const healthModeRef = useRef(healthMode)
  healthModeRef.current = healthMode
  const [trendView, setTrendView] = useState<TrendView>(() => parseTrendView(initialQuery.trend_view))
  const trendViewRef = useRef(trendView)
  trendViewRef.current = trendView
  const [dimensions, setDimensions] = useState<MonitorDimensions>({ platforms: [], groups: [], models: [] })
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null)
  const snapshotRef = useRef<MonitorSnapshot | null>(null)
  const [matrix, setMatrix] = useState<MonitorMatrixResponse | null>(null)
  const [matrixViewState, setMatrixViewState] = useState<MatrixViewState | undefined>(undefined)
  const [matrixDimensionKey, setMatrixDimensionKey] = useState('')
  const [modelRows, setModelRows] = useState<MonitorModelRow[]>([])
  const [errorRows, setErrorRows] = useState<MonitorErrorRow[]>([])
  const [userRows, setUserRows] = useState<MonitorUserRow[]>([])
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)
  const [tabLoading, setTabLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refreshingRef = useRef(false)
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(() => new Set())
  const controller = useRef<AbortController | null>(null)
  const sequence = useRef(0)
  const autoRefreshTimer = useRef<number | null>(null)

  const hasDimensionFilter = filter.platforms.length + filter.groupIds.length + filter.models.length > 0
  // Full platform catalog (never pruned). Groups/models cascade by selected platforms
  // so choosing a platform narrows the other pickers without collapsing platforms.
  const platformOptions = (dimensions.platforms || []).map((item) => ({
    value: item.value,
    label: item.label,
  }))
  const selectedPlatforms = new Set(filter.platforms)
  const groupOptions = (dimensions.groups || [])
    .filter(
      (item) =>
        selectedPlatforms.size === 0 ||
        !item.platform ||
        selectedPlatforms.has(item.platform),
    )
    .map((item) => ({
      value: String(item.id),
      label: item.platform ? `${item.platform} / ${item.name || `#${item.id}`}` : item.name || `#${item.id}`,
    }))
  const modelOptions = (dimensions.models || [])
    .filter(
      (item) =>
        selectedPlatforms.size === 0 ||
        !item.platform ||
        selectedPlatforms.has(item.platform),
    )
    .map((item) => ({
      value: item.value,
      label:
        item.platform && !item.label.includes(item.platform)
          ? `${item.platform} / ${item.label}`
          : item.label,
    }))
  const selectedGroupIds = filter.groupIds.map(String)
  const activeRowsEmpty = activeTab === 'models'
    ? modelRows.length === 0
    : activeTab === 'errors'
      ? errorRows.length === 0
      : userRows.length === 0
  /** First-upgrade backfill toward 90m/24h/7d/30d; banner hides when backend omits bootstrap. */
  const bootstrapActive = Boolean(snapshot?.coverage?.bootstrap?.active)
  const bootstrapPercent = (() => {
    const raw = snapshot?.coverage?.bootstrap?.progress_percent
    if (typeof raw !== 'number' || Number.isNaN(raw)) return 0
    return Math.min(100, Math.max(0, Math.round(raw)))
  })()
  const matrixRows = (() => {
    const items = matrix?.items || []
    // platform_group views should only show real groups, never bare platform placeholders.
    if (matrix?.group_by === 'platform_group' || matrix?.group_by === 'platform_group_model') {
      return items.filter((row) => row.group_id != null && Number(row.group_id) > 0)
    }
    return items
  })()

  function syncQuery(filterOverride?: MonitorFilter) {
    const f = filterOverride ?? filterRef.current
    void navigate(pathWithQuery(locationRef.current.pathname, {
      range: f.range,
      platform: f.platforms.join(',') || undefined,
      group: f.groupIds.join(',') || undefined,
      model: f.models.join(',') || undefined,
      group_by: matrixGroupByRef.current,
      health_mode: healthModeRef.current,
      trend_view: trendViewRef.current === 'line' ? 'line' : undefined,
      tab: activeTabRef.current,
    }), { replace: true })
  }

  const lastRange = useRef(filter.range)

  function applyFilterPatch(patch: Partial<MonitorFilter>) {
    const next = { ...filterRef.current, ...patch }
    filterRef.current = next
    setFilter(next)
    syncQuery(next)
    const rangeChanged = next.range !== lastRange.current
    lastRange.current = next.range
    if (rangeChanged) void reload(true)
    else void reloadMetricsOnly(true)
  }

  function applyMatrixGroupBy(value: MonitorMatrixGroupBy) {
    if (matrixGroupByRef.current === value) return
    matrixGroupByRef.current = value
    setMatrixGroupBy(value)
    syncQuery()
    void reloadMetricsOnly(true)
  }

  function applyHealthMode(value: HealthMode) {
    if (healthModeRef.current === value) return
    healthModeRef.current = value
    setHealthMode(value)
    syncQuery()
  }

  function applyTrendView(value: TrendView) {
    if (trendViewRef.current === value) return
    trendViewRef.current = value
    setTrendView(value)
    syncQuery()
  }

  function applyActiveTab(value: Tab) {
    if (activeTabRef.current === value) return
    activeTabRef.current = value
    setActiveTab(value)
    syncQuery()
    void loadTab()
  }

  /** Dimensions catalog: range only — never re-filtered by platform/group/model selection. */
  async function loadDimensions(signal?: AbortSignal, id = sequence.current) {
    const rangeOnly: MonitorFilter = {
      range: filterRef.current.range,
      platforms: [],
      groupIds: [],
      models: [],
    }
    const next = await api.getDimensions(rangeOnly, isAdminRef.current, signal)
    if (id !== sequence.current) return
    setDimensions(next)
  }

  async function loadMetrics(signal?: AbortSignal, id = sequence.current) {
    const f = filterRef.current
    // Keep the visible payload and its dimension identity together while a new request is pending.
    const dimensionKey = JSON.stringify([
      f.range,
      [...f.platforms].sort(),
      [...f.groupIds].sort((a, b) => a - b),
      [...f.models].sort(),
      matrixGroupByRef.current,
    ])
    const [nextSnapshot, nextMatrix] = await Promise.all([
      api.getSnapshot(f, isAdminRef.current, signal),
      api.getMatrix(f, matrixGroupByRef.current, isAdminRef.current, signal),
    ])
    if (id !== sequence.current) return
    snapshotRef.current = nextSnapshot
    setSnapshot(nextSnapshot)
    setMatrix(nextMatrix)
    setMatrixDimensionKey(dimensionKey)
    scheduleAutoRefresh()
    await loadTab(signal, id)
  }

  async function reload(silent = true) {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    const id = ++sequence.current
    refreshingRef.current = true
    setRefreshing(true)
    if (!silent) {
      loadingRef.current = true
      setLoading(true)
    }
    try {
      // Catalog + metrics in parallel; catalog ignores dimension filters so options never shrink.
      await Promise.all([
        loadDimensions(request.signal, id),
        loadMetrics(request.signal, id),
      ])
    } catch (error) {
      if ((error as { name?: string }).name !== 'CanceledError') {
        useAppStore.getState().showError(extractApiErrorMessage(error, tRef.current('channelMonitorV2.loadFailed')))
      }
    } finally {
      if (id === sequence.current) {
        loadingRef.current = false
        setLoading(false)
        setTabLoading(false)
        refreshingRef.current = false
        setRefreshing(false)
      }
    }
  }

  /** When only range changes, still refresh dimensions; dimension filters only re-load metrics. */
  async function reloadMetricsOnly(silent = true) {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    const id = ++sequence.current
    refreshingRef.current = true
    setRefreshing(true)
    if (!silent) {
      loadingRef.current = true
      setLoading(true)
    }
    try {
      await loadMetrics(request.signal, id)
    } catch (error) {
      if ((error as { name?: string }).name !== 'CanceledError') {
        useAppStore.getState().showError(extractApiErrorMessage(error, tRef.current('channelMonitorV2.loadFailed')))
      }
    } finally {
      if (id === sequence.current) {
        loadingRef.current = false
        setLoading(false)
        setTabLoading(false)
        refreshingRef.current = false
        setRefreshing(false)
      }
    }
  }

  async function loadTab(signal?: AbortSignal, id = sequence.current) {
    setTabLoading(true)
    try {
      if (activeTabRef.current === 'models') {
        setModelRows((await api.getModels(filterRef.current, isAdminRef.current, signal)).items || [])
      } else if (activeTabRef.current === 'errors') {
        setErrorRows((await api.getErrors(filterRef.current, isAdminRef.current, signal)).items || [])
      } else if (showUserRankingRef.current) {
        setUserRows((await api.getUsers(filterRef.current, isAdminRef.current, signal)).items || [])
      } else {
        setUserRows([])
      }
    } catch (error) {
      const e = error as { name?: string; code?: string }
      if (e?.name === 'AbortError' || e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return
      useAppStore.getState().showError(extractApiErrorMessage(error, tRef.current('channelMonitorV2.detailLoadFailed')))
    } finally {
      if (id === sequence.current) setTabLoading(false)
    }
  }

  function setRange(value: MonitorRange) {
    applyFilterPatch({ range: value })
  }

  function clearDimensions() {
    applyFilterPatch({ platforms: [], groupIds: [], models: [] })
  }

  function scheduleAutoRefresh() {
    if (autoRefreshTimer.current) {
      window.clearInterval(autoRefreshTimer.current)
      autoRefreshTimer.current = null
    }
    // Poll faster while first-upgrade bootstrap is filling 90m→30d so the progress bar moves.
    const bootstrap = Boolean(snapshotRef.current?.coverage?.bootstrap?.active)
    const seconds = bootstrap
      ? 10
      : snapshotRef.current?.config?.refresh_interval_seconds || 300
    autoRefreshTimer.current = window.setInterval(() => {
      if (!loadingRef.current && !refreshingRef.current) {
        void reload(true)
      }
    }, Math.max(bootstrap ? 10 : 60, seconds) * 1000)
  }

  function drillModel(row: MonitorModelRow) {
    applyFilterPatch({ platforms: [row.platform], models: [row.model] })
  }

  function formatRate(value: number) {
    return formatMonitorThroughput(value)
  }

  function exactRate(value: number) {
    return Intl.NumberFormat(localeRef.current || undefined, { maximumFractionDigits: 2 }).format(value || 0)
  }

  function formatTps(tpm: number | null | undefined) {
    return formatMonitorTokensPerSecond(tpm)
  }

  function exactTps(tpm: number | null | undefined) {
    return Intl.NumberFormat(localeRef.current || undefined, { maximumFractionDigits: 3 }).format(
      tokensPerSecondFromTpm(tpm),
    )
  }

  function formatPercent(value: number) {
    return formatMonitorPercent(value)
  }

  function formatMs(value: number | null) {
    return formatMonitorMs(value)
  }

  function ttftCellState(state: HealthState | undefined, metric: { p50_ms: number | null; sample_count?: number }) {
    return ttftDisplayState(state, metric)
  }

  function latencyDetail(metric: {
    p50_ms: number | null
    p90_ms?: number | null
    p95_ms: number | null
    avg_ms?: number | null
  }) {
    return formatLatencyPrivacy(metric.p50_ms, metric.p90_ms, metric.avg_ms, metric.p95_ms)
  }

  /** KPI secondary: AVG · P90 under the P50 primary value. */
  function latencyKpiSecondary(metric: {
    p90_ms?: number | null
    p95_ms: number | null
    avg_ms?: number | null
  }) {
    return formatLatencyKpiSecondary(metric.avg_ms, metric.p90_ms, metric.p95_ms)
  }

  function formatTime(value: string) {
    return new Intl.DateTimeFormat(localeRef.current || undefined, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value))
  }

  function statusDot(health?: MonitorHealth | HealthState) {
    if (!health || typeof health === 'string') {
      return `status-dot health-${health || 'unknown'}`
    }
    // Prefer multi-band score when available; otherwise fall back to the coarse
    // overall state for mixed-version/older payloads.
    const klass =
      health.score != null
        ? healthScoreClass(health, 'overall', 0)
        : `health-${health.overall || 'unknown'}`
    return `status-dot ${klass}`
  }

  function errorLabel(value: string) {
    const key = `channelMonitorV2.errorCategories.${value}`
    return teRef.current(key) ? tRef.current(key) : monitorErrorCategoryLabel(value)
  }

  function toggleError(category: string) {
    setExpandedErrors(current => {
      const next = new Set(current)
      if (next.has(category)) next.delete(category)
      else next.add(category)
      return next
    })
  }

  // Soft-prune group/model selections that fall outside the platform cascade.
  // Do NOT wipe when options are temporarily empty (loading); only drop invalid ids.
  const groupOptionKey = groupOptions.map(item => item.value).join('\u0001')
  const modelOptionKey = modelOptions.map(item => item.value).join('\u0001')
  useEffect(() => {
    const current = filterRef.current
    const patch: Partial<MonitorFilter> = {}
    if (groupOptions.length > 0) {
      const allowed = new Set(groupOptions.map((item) => item.value))
      const next = current.groupIds.filter((id) => allowed.has(String(id)))
      if (next.length !== current.groupIds.length) {
        patch.groupIds = next
      }
    }
    if (modelOptions.length > 0) {
      const allowed = new Set(modelOptions.map((item) => item.value))
      const next = current.models.filter((model) => allowed.has(model))
      if (next.length !== current.models.length) {
        patch.models = next
      }
    }
    if (Object.keys(patch).length) applyFilterPatch(patch)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupOptionKey, modelOptionKey])

  const previousShowUserRanking = useRef(showUserRanking)
  useEffect(() => {
    const prev = previousShowUserRanking.current
    previousShowUserRanking.current = showUserRanking
    if (prev === showUserRanking) return
    if (!showUserRanking && activeTabRef.current === 'users') {
      applyActiveTab('models')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showUserRanking])

  useEffect(() => {
    void reload(false)
    return () => {
      controller.current?.abort()
      if (autoRefreshTimer.current) window.clearInterval(autoRefreshTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className={cls("workspace-page")}>
              <section className="channel-monitor-toolbar card workspace-shell workspace-fixed p-0">
                <header className="page-header mb-0 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--surface-edge)] px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <h1 className="page-title flex items-center gap-2 text-lg font-black text-gray-900 dark:text-white">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50/[0.15] text-blue-500 dark:bg-blue-900/30 dark:text-blue-400"><Icon name="chart" size="sm" /></span>
                      {" "}
                      {t('channelMonitorV2.title')}
                    </h1>
                    <div className="page-description mt-1 flex flex-wrap items-center gap-2 text-xs surface-muted">
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className={cls("console-data-mark relative inline-flex h-2 w-2 rounded-full", loading || refreshing ? 'bg-gray-400' : 'bg-green-500')}></span>
                      </span>
                      {refreshing ? <span className="inline-flex items-center gap-1 text-primary-600 dark:text-primary-300"><LoadingSpinner size="sm" />{" "}{t('channelMonitorV2.updating')}</span> : snapshot?.coverage.data_through ? <span>
                          {t('channelMonitorV2.updatedTo', { time: formatTime(snapshot.coverage.data_through) })}
                        </span> : <span className="surface-muted">{t('common.loading')}</span>}
                      {snapshot && !snapshot.coverage.coverage_complete && !bootstrapActive ? <span className="badge badge-warning">{t('channelMonitorV2.partialCoverage')}</span> : null}
                      {bootstrapActive ? <span className="badge badge-primary inline-flex items-center gap-1">
                          <LoadingSpinner size="sm" />
                          {" "}
                          {t('channelMonitorV2.bootstrap.progress', { percent: bootstrapPercent })}
                        </span> : null}
                    </div>
                  </div>
                  <button className="btn btn-secondary btn-icon flex h-8 w-8 items-center justify-center rounded-lg surface-inset hover:surface-hover surface-muted"
                    type="button"
                    title={t('common.refresh')}
                    disabled={loading}
                    onClick={() => reload(false)}><Icon className={cls(loading ? 'animate-spin' : '')} name="refresh" size="sm" /></button>
                </header>
                {bootstrapActive ? <div className="bg-blue-50/90 px-4 py-2.5 dark:bg-blue-950/40 sm:px-5" role="status" aria-live="polite">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-blue-900 dark:text-blue-100">{t('channelMonitorV2.bootstrap.title')}</p>
                        <p className="mt-0.5 text-xs text-blue-800/80 dark:text-blue-200/80">{t('channelMonitorV2.bootstrap.description')}</p>
                      </div>
                      <span className="shrink-0 text-xs font-medium tabular-nums text-blue-700 dark:text-blue-300">{t('channelMonitorV2.bootstrap.progress', { percent: bootstrapPercent })}</span>
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-blue-200/80 dark:bg-blue-900/60"
                      role="progressbar"
                      aria-valuenow={bootstrapPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t('channelMonitorV2.bootstrap.working')}>
                      <div className="console-data-mark h-full rounded-full bg-blue-500 transition-[width] duration-500 ease-out dark:bg-blue-400"
                        style={sty({ width: `${bootstrapPercent}%` })}></div>
                    </div>
                  </div> : null}
                <div className="monitor-toolbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3 py-2 sm:gap-2 sm:px-4">
                  <div className="tabs inline-flex shrink-0" role="group" aria-label={t('channelMonitorV2.timeRange')}>
                    {ranges.map((option) => (<button className={cls("tab px-2! py-1! text-xs sm:px-2!.5", filter.range === option.value ? 'tab-active' : '')}
                        type="button"
                        onClick={() => setRange(option.value)}
                        key={option.value}>{option.label}</button>))}
                  </div>
                  <span className="mx-0.5 hidden h-5 w-px shrink-0 surface-inset sm:block" aria-hidden="true"></span>
                  <FilterMultiSelect compact
                    label={t('channelMonitorV2.filters.platform')}
                    allLabel={t('channelMonitorV2.filters.allPlatforms')}
                    options={platformOptions}
                    value={filter.platforms}
                    onChange={(v: any) => { applyFilterPatch({ platforms: v }) }} />
                  <FilterMultiSelect compact
                    label={t('channelMonitorV2.filters.group')}
                    allLabel={t('channelMonitorV2.filters.allGroups')}
                    options={groupOptions}
                    value={selectedGroupIds}
                    onChange={(v: any) => { applyFilterPatch({ groupIds: v.map(Number).filter((id: number) => Number.isInteger(id) && id > 0) }) }} />
                  <FilterMultiSelect compact
                    label={t('channelMonitorV2.filters.model')}
                    allLabel={t('channelMonitorV2.filters.allModels')}
                    options={modelOptions}
                    value={filter.models}
                    onChange={(v: any) => { applyFilterPatch({ models: v }) }} />
                  <button className={cls("btn btn-ghost btn-sm shrink-0 px-2! py-1! text-xs", !hasDimensionFilter ? 'opacity-40' : '')}
                    type="button"
                    disabled={!hasDimensionFilter}
                    onClick={clearDimensions}>{t('channelMonitorV2.clearFilters')}</button>
                  <span className="mx-0.5 hidden h-5 w-px shrink-0 surface-inset md:block" aria-hidden="true"></span>
                  <Select className="monitor-toolbar-select w-[7.5rem] shrink-0 sm:w-[8.5rem]"
                    options={matrixGroupOptions}
                    placeholder={t('channelMonitorV2.groupBy.label')}
                    value={matrixGroupBy}
                    onChange={(v: any) => { applyMatrixGroupBy(v) }} />
                  <div className="tabs inline-flex shrink-0" role="group" aria-label={t('channelMonitorV2.trendView.label')}>
                    <button className={cls("tab px-2! py-1! text-xs", trendView === 'pulse' ? 'tab-active' : '')}
                      type="button"
                      onClick={() => applyTrendView('pulse')}>{t('channelMonitorV2.trendView.pulse')}</button>
                    <button className={cls("tab px-2! py-1! text-xs", trendView === 'line' ? 'tab-active' : '')}
                      type="button"
                      onClick={() => applyTrendView('line')}>{t('channelMonitorV2.trendView.line')}</button>
                  </div>
                  {trendView === 'pulse' ? <div className="tabs inline-flex shrink-0" role="group" aria-label={t('channelMonitorV2.healthMode.label')}>
                      {healthModeOptions.map((option) => (<button className={cls("tab px-2! py-1! text-xs", healthMode === option.value ? 'tab-active' : '')}
                          type="button"
                          onClick={() => applyHealthMode(option.value)}
                          key={option.value}>{option.label}</button>))}
                    </div> : null}
                </div>
              </section>
              <div className="workspace-shell workspace-scroll" data-testid="channel-status-activity">
                {snapshot ? <section className={cls("grid grid-cols-2 gap-2.5 sm:grid-cols-3", showThroughput ? 'xl:grid-cols-5' : 'xl:grid-cols-4')}
                    aria-label={t('channelMonitorV2.summaryAria')}>
                    <MetricCell label={t('channelMonitorV2.metrics.successRate')}
                      value={formatPercent(1 - snapshot.metrics.error_rate)}
                      detail={t('channelMonitorV2.metrics.errorRateValue', { value: formatPercent(snapshot.metrics.error_rate) })}
                      state={snapshot.health.error_rate} />
                    <MetricCell label={t('channelMonitorV2.metrics.ttftP50')}
                      value={formatMs(snapshot.metrics.ttft.p50_ms)}
                      detail={latencyKpiSecondary(snapshot.metrics.ttft)}
                      title={latencyDetail(snapshot.metrics.ttft)}
                      state={ttftCellState(snapshot.health.ttft, snapshot.metrics.ttft)} />
                    {showThroughput ? <MetricCell label={t('channelMonitorV2.metrics.tps')}
                        value={formatTps(snapshot.metrics.tpm)}
                        detail={t('channelMonitorV2.metrics.tpsDetail')}
                        title={exactTps(snapshot.metrics.tpm)} /> : null}
                    <MetricCell label={t('channelMonitorV2.metrics.cacheRate')}
                      value={formatPercent(snapshot.metrics.cache_rate)}
                      detail={t('channelMonitorV2.metrics.cacheDetail')}
                      state={snapshot.health.cache || snapshot.health.overall} />
                    {showThroughput ? <MetricCell label={t('channelMonitorV2.metrics.rpm')}
                        value={formatRate(snapshot.metrics.rpm)}
                        detail={t('channelMonitorV2.metrics.rpmDetail')}
                        title={exactRate(snapshot.metrics.rpm)} /> : null}
                  </section> : loading ? <section className={cls("grid grid-cols-2 gap-3 sm:grid-cols-3", showThroughput ? 'xl:grid-cols-5' : 'xl:grid-cols-4')}
                    aria-hidden="true">
                    {Array.from({ length: showThroughput ? 5 : 4 }, (_, i) => (<div className="card h-24 animate-pulse" key={i}></div>))}
                  </section> : null}
                <div className="relative min-h-[320px]">
                  {trendView === 'line' ? <MonitorTrendChart className="workspace-shell"
                      trend={snapshot?.trend || []}
                      coverage={snapshot?.coverage || null}
                      loading={loading && !snapshot} /> : matrix ? <RelayPulseMatrix dimensionKey={matrixDimensionKey}
                      rows={matrixRows}
                      coverage={matrix.coverage}
                      healthMode={healthMode}
                      showThroughput={showThroughput}
                      viewState={matrixViewState}
                      onUpdateViewState={(v: any) => { setMatrixViewState(v) }} /> : loading ? <div className="card workspace-shell flex min-h-[320px] items-center justify-center text-sm surface-muted"><span className="animate-pulse">{t('common.loading')}</span></div> : null}
                </div>
                <section className="card workspace-shell flex min-h-0 flex-col overflow-hidden">
                  <div className="px-4 pt-3 sm:px-5">
                    <nav className="card-tabs w-full max-w-md sm:w-auto" role="tablist" aria-label={t('channelMonitorV2.tabs.aria')}>
                      {tabs.map((item) => (<button className="card-tab flex-1 sm:flex-none"
                          type="button"
                          role="tab"
                          aria-selected={activeTab === item.value}
                          onClick={() => applyActiveTab(item.value)}
                          key={item.value}>{item.label}</button>))}
                    </nav>
                  </div>
                  <div className="min-h-0 p-3 sm:p-4">
                    {activeTab === 'models' ? <MonitorStaticTable
                      tableClassName="record-table table monitor-table min-w-[720px]"
                      viewportClassName="monitor-tab-viewport record-table-scroll table-container min-h-0 overflow-auto border-0"
                      columns={[
                        t('channelMonitorV2.table.platformModel'),
                        t('channelMonitorV2.metrics.successRate'),
                        t('channelMonitorV2.metrics.ttftP50'),
                        ...(showThroughput ? [t('channelMonitorV2.metrics.tps')] : []),
                        t('channelMonitorV2.metrics.cacheRate'),
                        ...(showThroughput ? [t('channelMonitorV2.metrics.rpm')] : []),
                      ]}
                      rows={modelRows.map((row) => ({
                        key: `${row.platform}:${row.model}`,
                        className: 'cursor-pointer',
                        onClick: () => drillModel(row),
                        cells: [
                          <div className="flex items-center gap-2" key="model">
                            <span className={statusDot(row.health)} aria-hidden="true"></span>
                            <div>
                              <span className="block text-xs surface-muted">{row.platform}</span>
                              <strong className="font-semibold text-gray-900 dark:text-white">{row.model === '__other__' ? t('channelMonitorV2.otherModels') : row.model}</strong>
                            </div>
                          </div>,
                          <>
                            <span className="block">{formatPercent(1 - row.metrics.error_rate)}</span>
                            <small className="text-xs surface-muted">{t('channelMonitorV2.metrics.errorRateValue', { value: formatPercent(row.metrics.error_rate) })}</small>
                          </>,
                          <>
                            <span className="block">{formatMs(row.metrics.ttft.p50_ms)}</span>
                            <small className="text-xs surface-muted">{latencyDetail(row.metrics.ttft)}</small>
                          </>,
                          ...(showThroughput ? [<span title={exactTps(row.metrics.tpm)} key="tps">{formatTps(row.metrics.tpm)}</span>] : []),
                          formatPercent(row.metrics.cache_rate),
                          ...(showThroughput ? [formatRate(row.metrics.rpm)] : []),
                        ],
                      }))}
                    /> : activeTab === 'errors' ? <div className="monitor-tab-viewport min-h-0 space-y-2 overflow-auto">
                        {errorRows.map((row) => (<div className={cls("surface-subcard p-3 text-sm", row.ignored ? 'opacity-60' : '')} key={row.category}>
                            <button className="grid w-full grid-cols-[minmax(100px,200px)_1fr_auto_auto] items-center gap-3 text-left"
                              type="button"
                              onClick={() => toggleError(row.category)}>
                              <span className="flex min-w-0 items-center gap-1.5 truncate surface-muted">
                                <span className="truncate">{errorLabel(row.category)}</span>
                                {row.ignored ? <span className="badge badge-gray shrink-0 px-1.5! py-0! text-[10px]">{t('channelMonitorV2.ignored')}</span> : null}
                              </span>
                              <span className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-dark-700">
                                <i className={cls("console-data-mark block h-full rounded-full", row.ignored ? 'bg-gray-400 dark:bg-gray-500' : 'bg-linear-to-r from-red-400 to-red-500')}
                                  style={sty({ width: `${Math.max(2, row.rate * 100)}%` })}></i>
                              </span>
                              <small className={cls("w-14 text-right text-xs tabular-nums", row.ignored ? 'text-gray-400' : 'text-gray-500')}>{formatPercent(row.rate)}</small>
                              <Icon className={cls(['text-gray-400 transition-transform', expandedErrors.has(row.category) ? 'rotate-180' : ''])}
                                name="chevronDown"
                                size="sm" />
                            </button>
                            {expandedErrors.has(row.category) ? <div className="mt-3 space-y-2 border-t border-[var(--surface-edge)] pt-3">
                                {isAdmin && (row.details || []).length ? <Fragment>{(row.details || []).map((detail, index) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset px-3 py-2 text-xs surface-muted"
                                        key={`${row.category}:${index}:${detail.message}`}>
                                        <div className="mb-1 flex flex-wrap items-center gap-2">
                                          <span className="badge badge-gray px-1.5! py-0! text-[10px]">{detail.platform || '-'}</span>
                                          <span className="truncate font-medium">{detail.model || '-'}</span>
                                          {detail.status_code ? <span className="surface-muted">{t('channelMonitorV2.errorDetail.http', { code: detail.status_code })}</span> : null}
                                          {detail.upstream_status_code ? <span className="surface-muted">{t('channelMonitorV2.errorDetail.upstream', { code: detail.upstream_status_code })}</span> : null}
                                          <span className="ml-auto surface-muted">×{detail.count}</span>
                                        </div>
                                        <p className="break-words leading-relaxed">{detail.message || detail.error_type || t('channelMonitorV2.errorDetail.noMessage')}</p>
                                      </div>))}</Fragment> : <p className="text-xs surface-muted">{t('channelMonitorV2.errorDetail.empty')}</p>}
                              </div> : null}
                          </div>))}
                      </div> : <MonitorStaticTable
                      tableClassName="record-table table monitor-table min-w-[640px]"
                      viewportClassName="monitor-tab-viewport record-table-scroll table-container min-h-0 overflow-auto border-0"
                      columns={[
                        <span className="w-16" key="rank">{t('channelMonitorV2.table.rank')}</span>,
                        t('channelMonitorV2.table.user'),
                        t('channelMonitorV2.metrics.successRate'),
                        t('channelMonitorV2.metrics.ttftP50'),
                        ...(showThroughput ? [t('channelMonitorV2.metrics.tps')] : []),
                        t('channelMonitorV2.metrics.cacheRate'),
                        ...(showThroughput ? [t('channelMonitorV2.metrics.rpm')] : []),
                      ]}
                      rows={userRows.map((row) => ({
                        key: row.user_id || row.display_label,
                        className: row.is_self ? 'bg-primary-50/[0.15] ring-1 ring-inset ring-primary-200/80 dark:bg-primary-900/25 dark:ring-primary-700/50' : '',
                        cells: [
                          <MonitorRankBadge rank={row.rank} key="rank" />,
                          <strong className={'font-semibold ' + (row.is_self ? 'text-primary-700 dark:text-primary-300' : 'text-gray-900 dark:text-white')} key="user">
                            {row.display_label}{' '}
                            {row.is_self ? <span className="badge badge-primary ml-2 px-1.5! py-0! text-[10px]">{t('channelMonitorV2.currentUser')}</span> : null}
                          </strong>,
                          <>
                            <span className="block">{formatPercent(1 - row.metrics.error_rate)}</span>
                            <small className="text-xs surface-muted">{t('channelMonitorV2.metrics.errorRateValue', { value: formatPercent(row.metrics.error_rate) })}</small>
                          </>,
                          <>
                            <span className="block">{formatMs(row.metrics.ttft.p50_ms)}</span>
                            <small className="text-xs surface-muted">{latencyDetail(row.metrics.ttft)}</small>
                          </>,
                          ...(showThroughput ? [<span title={exactTps(row.metrics.tpm)} key="tps">{formatTps(row.metrics.tpm)}</span>] : []),
                          formatPercent(row.metrics.cache_rate),
                          ...(showThroughput ? [formatRate(row.metrics.rpm)] : []),
                        ],
                      }))}
                    />}
                    {tabLoading ? <div className="empty-state py-10 text-sm surface-muted">{t('common.loading')}</div> : activeRowsEmpty ? <div className="empty-state py-10">
                        <p className="empty-state-title text-base">
                          {bootstrapActive
                        ? t('channelMonitorV2.bootstrap.title')
                        : t('channelMonitorV2.empty.title')}
                        </p>
                        <p className="empty-state-description">
                          {bootstrapActive
                        ? t('channelMonitorV2.bootstrap.description')
                        : t('channelMonitorV2.empty.description')}
                        </p>
                      </div> : null}
                  </div>
                </section>
              </div>
            </div>
    </>
  )
}
