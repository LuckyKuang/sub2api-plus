/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { useProductAppearance } from '@/hooks/useProductAppearance'
import {
  opsAPI,
  type OpsDashboardOverview,
  type OpsErrorDistributionResponse,
  type OpsErrorTrendResponse,
  type OpsLatencyHistogramResponse,
  type OpsThroughputTrendResponse,
  type OpsMetricThresholds
} from '@/api/admin/ops'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { useAppStore } from '@/stores/app'
import OpsDashboardSkeleton from '@/views/admin/ops/components/OpsDashboardSkeleton'
import OpsDashboardHeader from '@/views/admin/ops/components/OpsDashboardHeader'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import OpsConcurrencyCard from '@/views/admin/ops/components/OpsConcurrencyCard'
import OpsSwitchRateTrendChart from '@/views/admin/ops/components/OpsSwitchRateTrendChart'
import OpsThroughputTrendChart from '@/views/admin/ops/components/OpsThroughputTrendChart'
import OpsLatencyChart from '@/views/admin/ops/components/OpsLatencyChart'
import OpsErrorDistributionChart from '@/views/admin/ops/components/OpsErrorDistributionChart'
import OpsErrorTrendChart from '@/views/admin/ops/components/OpsErrorTrendChart'
import OpsOpenAITokenStatsCard from '@/views/admin/ops/components/OpsOpenAITokenStatsCard'
import OpsAlertEventsCard from '@/views/admin/ops/components/OpsAlertEventsCard'
import OpsSystemLogTable from '@/views/admin/ops/components/OpsSystemLogTable'
import OpsSettingsDialog from '@/views/admin/ops/components/OpsSettingsDialog'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import OpsAlertRulesCard from '@/views/admin/ops/components/OpsAlertRulesCard'
import OpsErrorDetailsModal from '@/views/admin/ops/components/OpsErrorDetailsModal'
import OpsErrorDetailModal from '@/views/admin/ops/components/OpsErrorDetailModal'
import OpsRequestDetailsModal, { type OpsRequestDetailsPreset } from '@/views/admin/ops/components/OpsRequestDetailsModal'
import '@/views/admin/ops/opsCharts.css'

type TimeRange = '5m' | '30m' | '1h' | '6h' | '24h' | 'custom'

type QueryMode = 'auto' | 'raw' | 'preagg'

type DetailReturnTarget = 'errorList' | 'requestList' | null

const allowedTimeRanges = new Set<TimeRange>(['5m', '30m', '1h', '6h', '24h', 'custom'])
const allowedQueryModes = new Set<QueryMode>(['auto', 'raw', 'preagg'])

const QUERY_KEYS = {
  timeRange: 'tr',
  platform: 'platform',
  groupId: 'group_id',
  queryMode: 'mode',
  fullscreen: 'fullscreen',

  // Deep links
  openErrorDetails: 'open_error_details',
  errorType: 'error_type',
  alertRuleId: 'alert_rule_id',
  openAlertRules: 'open_alert_rules'
} as const

function parseQuery(search: string): Record<string, string> {
  const out: Record<string, string> = {}
  new URLSearchParams(search).forEach((value, key) => { out[key] = value })
  return out
}

function readQueryString(query: Record<string, string>, key: string): string {
  const value = query[key]
  return typeof value === 'string' ? value : ''
}

function readQueryNumber(query: Record<string, string>, key: string): number | null {
  const raw = readQueryString(query, key)
  if (!raw) return null
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) ? n : null
}

function isCanceledRequest(err: unknown): boolean {
  return (
    !!err &&
    typeof err === 'object' &&
    'code' in err &&
    (err as Record<string, unknown>).code === 'ERR_CANCELED'
  )
}

function isOpsDisabledError(err: unknown): boolean {
  return (
    !!err &&
    typeof err === 'object' &&
    'code' in err &&
    typeof (err as Record<string, unknown>).code === 'string' &&
    (err as Record<string, unknown>).code === 'OPS_DISABLED'
  )
}

function pathWithQuery(pathname: string, nextQuery: Record<string, any>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(nextQuery)) {
    if (value == null) continue
    if (Array.isArray(value)) value.forEach((item) => params.append(key, String(item)))
    else params.set(key, String(value))
  }
  const search = params.toString()
  return `${pathname}${search ? `?${search}` : ''}`
}

export default function OpsDashboard() {
  // Fullscreen replaces AppLayout, so the view must keep owning its palette.
  useProductAppearance()
  const location = useLocation()
  const navigate = useNavigate()
  const locationRef = useRef(location)
  locationRef.current = location
  const query = parseQuery(location.search)
  const queryRef = useRef(query)
  queryRef.current = query
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  const opsEnabled = useAdminSettingsStore(state => state.opsMonitoringEnabled)
  const opsQueryModeDefault = useAdminSettingsStore(state => state.opsQueryModeDefault)
  const fetchAdminSettings = useAdminSettingsStore(state => state.fetch)
  const opsEnabledRef = useRef(opsEnabled)
  opsEnabledRef.current = opsEnabled
  const opsQueryModeDefaultRef = useRef(opsQueryModeDefault)
  opsQueryModeDefaultRef.current = opsQueryModeDefault

  const [activeTab, setActiveTab] = useState('overview')
  const workspaceTabs = [
    { value: 'overview', label: t('workspace.opsMonitoring'), panelId: 'ops-panel-overview' },
    { value: 'alerts', label: t('workspace.alerts'), panelId: 'ops-panel-alerts' },
    { value: 'logs', label: t('workspace.systemLogs'), panelId: 'ops-panel-logs' },
  ]

  const initialRoute = (() => {
    const q = queryRef.current
    const nextTimeRange = readQueryString(q, QUERY_KEYS.timeRange)
    const initTimeRange: TimeRange = nextTimeRange && allowedTimeRanges.has(nextTimeRange as TimeRange)
      ? nextTimeRange as TimeRange
      : '1h'
    const initPlatform = readQueryString(q, QUERY_KEYS.platform) || ''
    const groupIdRaw = readQueryNumber(q, QUERY_KEYS.groupId)
    const initGroupId = typeof groupIdRaw === 'number' && groupIdRaw > 0 ? groupIdRaw : null
    const nextMode = readQueryString(q, QUERY_KEYS.queryMode)
    let initQueryMode: QueryMode
    if (nextMode && allowedQueryModes.has(nextMode as QueryMode)) {
      initQueryMode = nextMode as QueryMode
    } else {
      const fallback = opsQueryModeDefaultRef.current || 'auto'
      initQueryMode = allowedQueryModes.has(fallback as QueryMode) ? fallback as QueryMode : 'auto'
    }
    const openRules = readQueryString(q, QUERY_KEYS.openAlertRules)
    const ruleID = readQueryNumber(q, QUERY_KEYS.alertRuleId)
    const openErr = readQueryString(q, QUERY_KEYS.openErrorDetails)
    const typ = readQueryString(q, QUERY_KEYS.errorType)
    return {
      timeRange: initTimeRange,
      platform: initPlatform,
      groupId: initGroupId,
      queryMode: initQueryMode,
      showAlertRulesCard: openRules === '1' || openRules === 'true' || (typeof ruleID === 'number' && ruleID > 0),
      showErrorDetails: openErr === '1' || openErr === 'true',
      errorDetailsType: (typ === 'upstream' ? 'upstream' : 'request') as 'request' | 'upstream',
    }
  })()

  const [loading, setLoading] = useState(true)
  const loadingRef = useRef(true)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [lastUpdated, setLastUpdated] = useState<Date | null>(() => new Date())

  const [timeRange, setTimeRange] = useState<TimeRange>(initialRoute.timeRange)
  const timeRangeRef = useRef<TimeRange>(initialRoute.timeRange)
  function updateTimeRange(value: TimeRange) {
    timeRangeRef.current = value
    setTimeRange(value)
  }
  const [platform, setPlatform] = useState<string>(initialRoute.platform)
  const platformRef = useRef<string>(initialRoute.platform)
  function updatePlatform(value: string) {
    platformRef.current = value
    setPlatform(value)
  }
  const [groupId, setGroupId] = useState<number | null>(initialRoute.groupId)
  const groupIdRef = useRef<number | null>(initialRoute.groupId)
  function updateGroupId(value: number | null) {
    groupIdRef.current = value
    setGroupId(value)
  }
  const [queryMode, setQueryMode] = useState<QueryMode>(initialRoute.queryMode)
  const queryModeRef = useRef<QueryMode>(initialRoute.queryMode)
  function updateQueryMode(value: QueryMode) {
    queryModeRef.current = value
    setQueryMode(value)
  }
  const [customStartTime, setCustomStartTime] = useState<string | null>(null)
  const customStartTimeRef = useRef<string | null>(null)
  function updateCustomStartTime(value: string | null) {
    customStartTimeRef.current = value
    setCustomStartTime(value)
  }
  const [customEndTime, setCustomEndTime] = useState<string | null>(null)
  const customEndTimeRef = useRef<string | null>(null)
  function updateCustomEndTime(value: string | null) {
    customEndTimeRef.current = value
    setCustomEndTime(value)
  }
  const switchTrendWindowHours = 5
  const switchTrendTimeRange = `${switchTrendWindowHours}h`
  const switchTrendWindowMs = switchTrendWindowHours * 60 * 60 * 1000

  const isApplyingRouteQuery = useRef(false)
  const isSyncingRouteQuery = useRef(false)
  const skipNextFilterSync = useRef(false)

  // Fullscreen mode
  const isFullscreen = (() => {
    const val = query[QUERY_KEYS.fullscreen]
    return val === '1' || val === 'true'
  })()
  const isFullscreenRef = useRef(isFullscreen)
  isFullscreenRef.current = isFullscreen
  // Set while we are leaving browser fullscreen ourselves so the matching
  // fullscreenchange event does not remove the query a second time.
  const exitingFullscreenRef = useRef(false)

  function replaceRouteQuery(nextQuery: Record<string, any>) {
    void navigate(pathWithQuery(locationRef.current.pathname, nextQuery), { replace: true })
  }

  function exitFullscreen() {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      exitingFullscreenRef.current = true
      try {
        const pending = document.exitFullscreen()
        if (pending && typeof pending.catch === 'function') pending.catch(() => {})
      } catch {
        // The browser may reject leaving fullscreen without a user gesture.
      }
      window.setTimeout(() => { exitingFullscreenRef.current = false }, 400)
    }
    const nextQuery = { ...queryRef.current }
    delete nextQuery[QUERY_KEYS.fullscreen]
    replaceRouteQuery(nextQuery)
  }

  function enterFullscreen() {
    if (!document.fullscreenElement && typeof document.documentElement.requestFullscreen === 'function') {
      try {
        const pending = document.documentElement.requestFullscreen({ navigationUI: 'hide' })
        if (pending && typeof pending.catch === 'function') pending.catch(() => {})
      } catch {
        // Page-level fullscreen still applies when the browser API is unavailable.
      }
    }
    replaceRouteQuery({ ...queryRef.current, [QUERY_KEYS.fullscreen]: '1' })
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && isFullscreenRef.current) {
      exitFullscreen()
    }
  }

  const dashboardFetchController = useRef<AbortController | null>(null)
  const dashboardFetchSeq = useRef(0)

  function abortDashboardFetch() {
    if (dashboardFetchController.current) {
      dashboardFetchController.current.abort()
      dashboardFetchController.current = null
    }
  }

  function applyRouteQueryToState(q: Record<string, string>) {
    let changed = false
    const nextTimeRange = readQueryString(q, QUERY_KEYS.timeRange)
    if (nextTimeRange && allowedTimeRanges.has(nextTimeRange as TimeRange) && nextTimeRange !== timeRangeRef.current) {
      updateTimeRange(nextTimeRange as TimeRange)
      changed = true
    }

    const nextPlatform = readQueryString(q, QUERY_KEYS.platform) || ''
    if (nextPlatform !== platformRef.current) {
      updatePlatform(nextPlatform)
      changed = true
    }

    const groupIdRaw = readQueryNumber(q, QUERY_KEYS.groupId)
    const nextGroupId = typeof groupIdRaw === 'number' && groupIdRaw > 0 ? groupIdRaw : null
    if (nextGroupId !== groupIdRef.current) {
      updateGroupId(nextGroupId)
      changed = true
    }

    const nextMode = readQueryString(q, QUERY_KEYS.queryMode)
    let resolvedMode: QueryMode
    if (nextMode && allowedQueryModes.has(nextMode as QueryMode)) {
      resolvedMode = nextMode as QueryMode
    } else {
      const fallback = opsQueryModeDefaultRef.current || 'auto'
      resolvedMode = allowedQueryModes.has(fallback as QueryMode) ? fallback as QueryMode : 'auto'
    }
    if (resolvedMode !== queryModeRef.current) {
      updateQueryMode(resolvedMode)
      changed = true
    }

    // Deep links
    const openRules = readQueryString(q, QUERY_KEYS.openAlertRules)
    if (openRules === '1' || openRules === 'true') {
      setShowAlertRulesCard(true)
    }

    const ruleID = readQueryNumber(q, QUERY_KEYS.alertRuleId)
    if (typeof ruleID === 'number' && ruleID > 0) {
      setShowAlertRulesCard(true)
    }

    const openErr = readQueryString(q, QUERY_KEYS.openErrorDetails)
    if (openErr === '1' || openErr === 'true') {
      const typ = readQueryString(q, QUERY_KEYS.errorType)
      setErrorDetailsType(typ === 'upstream' ? 'upstream' : 'request')
      setShowErrorDetails(true)
    }
    return changed
  }

  function buildQueryFromState() {
    const next: Record<string, any> = { ...queryRef.current }

    Object.values(QUERY_KEYS).forEach((k) => {
      delete next[k]
    })

    if (timeRangeRef.current !== '1h') next[QUERY_KEYS.timeRange] = timeRangeRef.current
    if (platformRef.current) next[QUERY_KEYS.platform] = platformRef.current
    if (typeof groupIdRef.current === 'number' && groupIdRef.current > 0) next[QUERY_KEYS.groupId] = String(groupIdRef.current)
    if (queryModeRef.current !== 'auto') next[QUERY_KEYS.queryMode] = queryModeRef.current

    return next
  }

  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function scheduleSyncQueryToRoute() {
    if (syncTimer.current) clearTimeout(syncTimer.current)
    syncTimer.current = setTimeout(async () => {
      syncTimer.current = null
      if (isApplyingRouteQuery.current) return
      const nextQuery = buildQueryFromState()

      const curr = queryRef.current as Record<string, any>
      const nextKeys = Object.keys(nextQuery)
      const currKeys = Object.keys(curr)
      const sameLength = nextKeys.length === currKeys.length
      const sameValues = sameLength && nextKeys.every((k) => String(curr[k] ?? '') === String(nextQuery[k] ?? ''))
      if (sameValues) return

      try {
        isSyncingRouteQuery.current = true
        await navigate(pathWithQuery(locationRef.current.pathname, nextQuery), { replace: true })
      } finally {
        isSyncingRouteQuery.current = false
      }
    }, 250)
  }

  const [overview, setOverview] = useState<OpsDashboardOverview | null>(null)
  const [metricThresholds, setMetricThresholds] = useState<OpsMetricThresholds | null>(null)

  const [throughputTrend, setThroughputTrend] = useState<OpsThroughputTrendResponse | null>(null)
  const [loadingTrend, setLoadingTrend] = useState(false)

  const [switchTrend, setSwitchTrend] = useState<OpsThroughputTrendResponse | null>(null)
  const [loadingSwitchTrend, setLoadingSwitchTrend] = useState(false)

  const [latencyHistogram, setLatencyHistogram] = useState<OpsLatencyHistogramResponse | null>(null)
  const [loadingLatency, setLoadingLatency] = useState(false)

  const [errorTrend, setErrorTrend] = useState<OpsErrorTrendResponse | null>(null)
  const [loadingErrorTrend, setLoadingErrorTrend] = useState(false)

  const [errorDistribution, setErrorDistribution] = useState<OpsErrorDistributionResponse | null>(null)
  const [loadingErrorDistribution, setLoadingErrorDistribution] = useState(false)

  const [selectedErrorId, setSelectedErrorId] = useState<number | null>(null)
  const [showErrorModal, setShowErrorModal] = useState(false)

  const [showErrorDetails, setShowErrorDetails] = useState(initialRoute.showErrorDetails)
  const [errorDetailsType, setErrorDetailsType] = useState<'request' | 'upstream'>(initialRoute.errorDetailsType)

  const [showRequestDetails, setShowRequestDetails] = useState(false)
  const [requestDetailsPreset, setRequestDetailsPreset] = useState<OpsRequestDetailsPreset>({
    title: '',
    kind: 'all',
    sort: 'created_at_desc'
  })

  // 记录单条错误详情来自哪个列表，便于"返回列表"时重新打开对应弹窗并保留状态。
  const [detailReturnTarget, setDetailReturnTarget] = useState<DetailReturnTarget>(null)

  // 从详情返回时，列表弹窗应保留上一次的筛选/分页状态而非重置。
  const [resumeListState, setResumeListState] = useState(false)

  const [showSettingsDialog, setShowSettingsDialog] = useState(false)
  const [showAlertRulesCard, setShowAlertRulesCard] = useState(initialRoute.showAlertRulesCard)

  // Auto refresh settings
  const [showAlertEvents, setShowAlertEvents] = useState(true)
  const [showOpenAITokenStats, setShowOpenAITokenStats] = useState(false)
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(false)
  const autoRefreshEnabledRef = useRef(false)
  const autoRefreshIntervalMsRef = useRef(30000)
  const [autoRefreshCountdown, setAutoRefreshCountdown] = useState(0)
  const autoRefreshCountdownRef = useRef(0)

  function updateCountdown(value: number) {
    autoRefreshCountdownRef.current = value
    setAutoRefreshCountdown(value)
  }

  // Used to trigger child component refreshes in a single shared cadence.
  const [dashboardRefreshToken, setDashboardRefreshToken] = useState(0)

  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const fetchDataRef = useRef<() => Promise<void>>(async () => {})

  function startCountdown() {
    if (countdownTimer.current) return
    countdownTimer.current = setInterval(() => {
      if (!autoRefreshEnabledRef.current) return
      if (!opsEnabledRef.current) return
      if (loadingRef.current) return

      if (autoRefreshCountdownRef.current <= 0) {
        // Fetch immediately when the countdown reaches 0.
        // fetchData() will reset the countdown to the full interval.
        void fetchDataRef.current()
        return
      }

      updateCountdown(autoRefreshCountdownRef.current - 1)
    }, 1000)
  }

  function stopCountdown() {
    if (countdownTimer.current) {
      clearInterval(countdownTimer.current)
      countdownTimer.current = null
    }
  }

  function applyAutoRefreshEnabled(enabled: boolean) {
    autoRefreshEnabledRef.current = enabled
    setAutoRefreshEnabled(enabled)
    if (enabled) {
      const seconds = Math.floor(autoRefreshIntervalMsRef.current / 1000)
      updateCountdown(seconds)
      startCountdown()
    } else {
      stopCountdown()
      updateCountdown(0)
    }
  }

  // Load ops dashboard presentation settings from backend.
  async function loadDashboardAdvancedSettings() {
    try {
      const settings = await opsAPI.getAdvancedSettings()
      setShowAlertEvents(settings.display_alert_events)
      setShowOpenAITokenStats(settings.display_openai_token_stats)
      autoRefreshIntervalMsRef.current = settings.auto_refresh_interval_seconds * 1000
      updateCountdown(settings.auto_refresh_interval_seconds)
      applyAutoRefreshEnabled(settings.auto_refresh_enabled)
    } catch (err) {
      console.error('[OpsDashboard] Failed to load dashboard advanced settings', err)
      setShowAlertEvents(true)
      setShowOpenAITokenStats(false)
      autoRefreshIntervalMsRef.current = 30000
      applyAutoRefreshEnabled(false)
    }
  }

  function handleThroughputSelectPlatform(nextPlatform: string) {
    updatePlatform(nextPlatform || '')
    updateGroupId(null)
  }

  function handleThroughputSelectGroup(nextGroupId: number) {
    const id = Number.isFinite(nextGroupId) && nextGroupId > 0 ? nextGroupId : null
    updateGroupId(id)
  }

  function handleOpenRequestDetails(preset?: OpsRequestDetailsPreset) {
    const basePreset: OpsRequestDetailsPreset = {
      title: t('admin.ops.requestDetails.title'),
      kind: 'all',
      sort: 'created_at_desc'
    }

    const nextPreset = { ...basePreset, ...(preset ?? {}) }
    if (!nextPreset.title) nextPreset.title = basePreset.title
    setRequestDetailsPreset(nextPreset)
    // Ensure only one modal visible at a time.
    setShowErrorDetails(false)
    setShowErrorModal(false)
    setShowRequestDetails(true)
  }

  function openErrorDetails(kind: 'request' | 'upstream') {
    setErrorDetailsType(kind)
    // Ensure only one modal visible at a time.
    setShowRequestDetails(false)
    setShowErrorModal(false)
    setShowErrorDetails(true)
  }

  function onTimeRangeChange(v: string | number | boolean | null) {
    if (typeof v !== 'string') return
    if (!allowedTimeRanges.has(v as TimeRange)) return
    updateTimeRange(v as TimeRange)
  }

  function onCustomTimeRangeChange(startTime: string, endTime: string) {
    updateCustomStartTime(startTime)
    updateCustomEndTime(endTime)
  }

  async function onSettingsSaved() {
    await loadDashboardAdvancedSettings()
    void loadThresholds()
    await fetchData()
  }

  function onPlatformChange(v: string | number | boolean | null) {
    updatePlatform(typeof v === 'string' ? v : '')
  }

  function onGroupChange(v: string | number | boolean | null) {
    if (v === null) {
      updateGroupId(null)
      return
    }
    if (typeof v === 'number') {
      updateGroupId(v > 0 ? v : null)
      return
    }
    if (typeof v === 'string') {
      const n = Number.parseInt(v, 10)
      updateGroupId(Number.isFinite(n) && n > 0 ? n : null)
    }
  }

  function onQueryModeChange(v: string | number | boolean | null) {
    if (typeof v !== 'string') return
    if (!allowedQueryModes.has(v as QueryMode)) return
    updateQueryMode(v as QueryMode)
  }

  function openError(id: number) {
    setSelectedErrorId(id)
    // 记录来源列表，便于详情页"返回列表"。
    setDetailReturnTarget(showRequestDetails ? 'requestList' : showErrorDetails ? 'errorList' : null)
    // Ensure only one modal visible at a time.
    setShowErrorDetails(false)
    setShowRequestDetails(false)
    setShowErrorModal(true)
  }

  // 从单条错误详情返回其来源列表，重新打开关联弹窗（保留筛选/分页状态）。
  function handleBackToList() {
    const target = detailReturnTarget
    setResumeListState(true)
    if (target === 'requestList') {
      setShowErrorModal(false)
      setShowErrorDetails(false)
      setShowRequestDetails(true)
    } else if (target === 'errorList') {
      setShowErrorModal(false)
      setShowRequestDetails(false)
      setShowErrorDetails(true)
    }
    setDetailReturnTarget(null)
    // 子组件 watch 在本次 show 变化中消费 resumeState 后复位，保证下次手动打开仍会重置筛选。
    window.setTimeout(() => {
      setResumeListState(false)
    }, 0)
  }

  function buildApiParams() {
    const params: any = {
      platform: platformRef.current || undefined,
      group_id: groupIdRef.current ?? undefined,
      mode: queryModeRef.current
    }

    if (timeRangeRef.current === 'custom') {
      if (customStartTimeRef.current && customEndTimeRef.current) {
        params.start_time = customStartTimeRef.current
        params.end_time = customEndTimeRef.current
      } else {
        // Safety fallback: avoid sending time_range=custom (backend may not support it)
        params.time_range = '1h'
      }
    } else {
      params.time_range = timeRangeRef.current
    }

    return params
  }

  function buildSwitchTrendParams() {
    const params: any = {
      platform: platformRef.current || undefined,
      group_id: groupIdRef.current ?? undefined,
      mode: queryModeRef.current
    }
    const endTime = new Date()
    const startTime = new Date(endTime.getTime() - switchTrendWindowMs)
    params.start_time = startTime.toISOString()
    params.end_time = endTime.toISOString()
    return params
  }

  async function refreshOverviewWithCancel(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    try {
      const data = await opsAPI.getDashboardOverview(buildApiParams(), { signal })
      if (fetchSeq !== dashboardFetchSeq.current) return
      setOverview(data)
    } catch (err: any) {
      if (fetchSeq !== dashboardFetchSeq.current || isCanceledRequest(err)) return
      setOverview(null)
      useAppStore.getState().showError(err?.message || tRef.current('admin.ops.failedToLoadOverview'))
    }
  }

  async function refreshSwitchTrendWithCancel(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    setLoadingSwitchTrend(true)
    try {
      const data = await opsAPI.getThroughputTrend(buildSwitchTrendParams(), { signal })
      if (fetchSeq !== dashboardFetchSeq.current) return
      setSwitchTrend(data)
    } catch (err: any) {
      if (fetchSeq !== dashboardFetchSeq.current || isCanceledRequest(err)) return
      setSwitchTrend(null)
      useAppStore.getState().showError(err?.message || tRef.current('admin.ops.failedToLoadSwitchTrend'))
    } finally {
      if (fetchSeq === dashboardFetchSeq.current) {
        setLoadingSwitchTrend(false)
      }
    }
  }

  async function refreshThroughputTrendWithCancel(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    setLoadingTrend(true)
    try {
      const data = await opsAPI.getThroughputTrend(buildApiParams(), { signal })
      if (fetchSeq !== dashboardFetchSeq.current) return
      setThroughputTrend(data)
    } catch (err: any) {
      if (fetchSeq !== dashboardFetchSeq.current || isCanceledRequest(err)) return
      setThroughputTrend(null)
      useAppStore.getState().showError(err?.message || tRef.current('admin.ops.failedToLoadThroughputTrend'))
    } finally {
      if (fetchSeq === dashboardFetchSeq.current) {
        setLoadingTrend(false)
      }
    }
  }

  async function refreshCoreSnapshotWithCancel(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    setLoadingTrend(true)
    setLoadingErrorTrend(true)
    try {
      const data = await opsAPI.getDashboardSnapshotV2(buildApiParams(), { signal })
      if (fetchSeq !== dashboardFetchSeq.current) return
      setOverview(data.overview)
      setThroughputTrend(data.throughput_trend)
      setErrorTrend(data.error_trend)
    } catch (err) {
      if (fetchSeq !== dashboardFetchSeq.current || isCanceledRequest(err)) return
      // Fallback to legacy split endpoints when snapshot endpoint is unavailable.
      await Promise.all([
        refreshOverviewWithCancel(fetchSeq, signal),
        refreshThroughputTrendWithCancel(fetchSeq, signal),
        refreshErrorTrendWithCancel(fetchSeq, signal)
      ])
    } finally {
      if (fetchSeq === dashboardFetchSeq.current) {
        setLoadingTrend(false)
        setLoadingErrorTrend(false)
      }
    }
  }

  async function refreshLatencyHistogramWithCancel(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    setLoadingLatency(true)
    try {
      const data = await opsAPI.getLatencyHistogram(buildApiParams(), { signal })
      if (fetchSeq !== dashboardFetchSeq.current) return
      setLatencyHistogram(data)
    } catch (err: any) {
      if (fetchSeq !== dashboardFetchSeq.current || isCanceledRequest(err)) return
      setLatencyHistogram(null)
      useAppStore.getState().showError(err?.message || tRef.current('admin.ops.failedToLoadLatencyHistogram'))
    } finally {
      if (fetchSeq === dashboardFetchSeq.current) {
        setLoadingLatency(false)
      }
    }
  }

  async function refreshErrorTrendWithCancel(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    setLoadingErrorTrend(true)
    try {
      const data = await opsAPI.getErrorTrend(buildApiParams(), { signal })
      if (fetchSeq !== dashboardFetchSeq.current) return
      setErrorTrend(data)
    } catch (err: any) {
      if (fetchSeq !== dashboardFetchSeq.current || isCanceledRequest(err)) return
      setErrorTrend(null)
      useAppStore.getState().showError(err?.message || tRef.current('admin.ops.failedToLoadErrorTrend'))
    } finally {
      if (fetchSeq === dashboardFetchSeq.current) {
        setLoadingErrorTrend(false)
      }
    }
  }

  async function refreshErrorDistributionWithCancel(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    setLoadingErrorDistribution(true)
    try {
      const data = await opsAPI.getErrorDistribution(buildApiParams(), { signal })
      if (fetchSeq !== dashboardFetchSeq.current) return
      setErrorDistribution(data)
    } catch (err: any) {
      if (fetchSeq !== dashboardFetchSeq.current || isCanceledRequest(err)) return
      setErrorDistribution(null)
      useAppStore.getState().showError(err?.message || tRef.current('admin.ops.failedToLoadErrorDistribution'))
    } finally {
      if (fetchSeq === dashboardFetchSeq.current) {
        setLoadingErrorDistribution(false)
      }
    }
  }

  async function refreshDeferredPanels(fetchSeq: number, signal: AbortSignal) {
    if (!opsEnabledRef.current) return
    await Promise.all([
      refreshLatencyHistogramWithCancel(fetchSeq, signal),
      refreshErrorDistributionWithCancel(fetchSeq, signal)
    ])
  }

  async function fetchData() {
    if (!opsEnabledRef.current) return

    abortDashboardFetch()
    dashboardFetchSeq.current += 1
    const fetchSeq = dashboardFetchSeq.current
    dashboardFetchController.current = new AbortController()

    loadingRef.current = true
    setLoading(true)
    setErrorMessage('')
    // Trigger child component refreshes using the same cadence as the header,
    // even when the core snapshot is still pending.
    setDashboardRefreshToken(v => v + 1)
    try {
      await Promise.all([
        refreshCoreSnapshotWithCancel(fetchSeq, dashboardFetchController.current.signal),
        refreshSwitchTrendWithCancel(fetchSeq, dashboardFetchController.current.signal),
      ])
      if (fetchSeq !== dashboardFetchSeq.current) return

      setLastUpdated(new Date())

      // Reset auto refresh countdown after successful fetch
      if (autoRefreshEnabledRef.current) {
        updateCountdown(Math.floor(autoRefreshIntervalMsRef.current / 1000))
      }

      // Defer non-core visual panels to reduce initial blocking.
      void refreshDeferredPanels(fetchSeq, dashboardFetchController.current.signal)
    } catch (err) {
      if (!isOpsDisabledError(err)) {
        console.error('[ops] failed to fetch dashboard data', err)
        setErrorMessage(tRef.current('admin.ops.failedToLoadData'))
      }
    } finally {
      if (fetchSeq === dashboardFetchSeq.current) {
        loadingRef.current = false
        setLoading(false)
        setHasLoadedOnce(true)
      }
    }
  }
  fetchDataRef.current = fetchData

  // Filter changes: refetch and sync the route (debounced).
  const previousFilterKey = useRef(JSON.stringify([initialRoute.timeRange, initialRoute.platform, initialRoute.groupId, initialRoute.queryMode]))
  useEffect(() => {
    const key = JSON.stringify([timeRange, platform, groupId, queryMode])
    if (previousFilterKey.current === key) return
    previousFilterKey.current = key
    if (skipNextFilterSync.current) {
      skipNextFilterSync.current = false
      return
    }
    if (opsEnabledRef.current) {
      void fetchData()
    }
    scheduleSyncQueryToRoute()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeRange, platform, groupId, queryMode])

  // Route query changes: apply to state and refetch when the filters changed.
  const previousSearch = useRef(location.search)
  useEffect(() => {
    const prevSearch = previousSearch.current
    previousSearch.current = location.search
    if (prevSearch === location.search) return
    if (isSyncingRouteQuery.current) return

    isApplyingRouteQuery.current = true
    const changed = applyRouteQueryToState(queryRef.current)
    isApplyingRouteQuery.current = false

    if (changed) {
      skipNextFilterSync.current = true
      if (opsEnabledRef.current) {
        void fetchData()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search])

  useEffect(() => {
    // Fullscreen mode: listen for ESC key
    window.addEventListener('keydown', handleKeydown)

    void (async () => {
      await fetchAdminSettings()
      if (!opsEnabledRef.current) {
        await navigate('/admin/settings', { replace: true })
        return
      }

      // Load thresholds configuration
      void loadThresholds()

      // Load auto refresh settings
      await loadDashboardAdvancedSettings()

      if (opsEnabledRef.current) {
        await fetchData()
      }

      // Start auto refresh if enabled
      if (autoRefreshEnabledRef.current) {
        startCountdown()
      }
    })()

    return () => {
      window.removeEventListener('keydown', handleKeydown)
      abortDashboardFetch()
      stopCountdown()
      if (syncTimer.current) {
        clearTimeout(syncTimer.current)
        syncTimer.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function loadThresholds() {
    try {
      const thresholds = await opsAPI.getMetricThresholds()
      setMetricThresholds(thresholds || null)
    } catch (err) {
      console.warn('[OpsDashboard] Failed to load thresholds', err)
      setMetricThresholds(null)
    }
  }

  // Reload auto refresh settings after settings dialog is closed
  const previousShowSettings = useRef(showSettingsDialog)
  useEffect(() => {
    const prev = previousShowSettings.current
    previousShowSettings.current = showSettingsDialog
    if (prev === showSettingsDialog) return
    if (!showSettingsDialog) {
      void loadDashboardAdvancedSettings()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettingsDialog])

  // True fullscreen: hide the console shell (header, sidebar, mobile nav) so
  // the dashboard fills the whole screen while the fullscreen query is active.
  useEffect(() => {
    document.documentElement.classList.toggle('ops-fullscreen', isFullscreen)
    return () => {
      document.documentElement.classList.remove('ops-fullscreen')
    }
  }, [isFullscreen])

  // Leaving browser fullscreen (Escape, browser UI) also leaves the page-level
  // fullscreen so the dashboard returns to the normal workspace layout.
  useEffect(() => {
    function handleFullscreenChange() {
      if (!document.fullscreenElement && isFullscreenRef.current && !exitingFullscreenRef.current) {
        const nextQuery = { ...queryRef.current }
        delete nextQuery[QUERY_KEYS.fullscreen]
        replaceRouteQuery(nextQuery)
      }
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      {isFullscreen ? <button type="button" className="ops-fullscreen-exit" data-testid="ops-exit-fullscreen"
        title={t('admin.ops.fullscreen.exit')} aria-label={t('admin.ops.fullscreen.exit')} onClick={exitFullscreen}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>
        <span>{t('admin.ops.fullscreen.exit')}</span>
      </button> : null}
      <div className={cls(isFullscreen ? 'flex min-h-screen flex-col justify-center bg-[var(--console-canvas)] text-[var(--surface-text)]' : '')}
              style={isFullscreen ? undefined : { display: 'contents' }}>
              <div className={cls([isFullscreen ? 'space-y-6 p-4 md:p-6' : 'workspace-page'])}>
                {errorMessage ? <div className="card workspace-fixed border-red-200/70 bg-red-50/[0.15] p-4 text-sm text-red-600 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400">{errorMessage}</div> : null}
                {loading && !hasLoadedOnce ? <OpsDashboardSkeleton fullscreen={isFullscreen} /> : opsEnabled ? <OpsDashboardHeader workspace={!isFullscreen}
                    showOverview={activeTab === 'overview'}
                    overview={overview}
                    platform={platform}
                    groupId={groupId}
                    timeRange={timeRange}
                    queryMode={queryMode}
                    loading={loading}
                    lastUpdated={lastUpdated}
                    thresholds={metricThresholds}
                    autoRefreshEnabled={autoRefreshEnabled}
                    autoRefreshCountdown={autoRefreshCountdown}
                    fullscreen={isFullscreen}
                    customStartTime={customStartTime}
                    customEndTime={customEndTime}
                    onUpdateTimeRange={onTimeRangeChange}
                    onUpdatePlatform={onPlatformChange}
                    onUpdateGroup={onGroupChange}
                    onUpdateQueryMode={onQueryModeChange}
                    onUpdateCustomTimeRange={onCustomTimeRangeChange}
                    onRefresh={fetchData}
                    onOpenRequestDetails={handleOpenRequestDetails}
                    onOpenErrorDetails={openErrorDetails}
                    onOpenSettings={() => setShowSettingsDialog(true)}
                    onOpenAlertRules={() => setShowAlertRulesCard(true)}
                    onEnterFullscreen={enterFullscreen}
                    onExitFullscreen={exitFullscreen}
                    navigation={<Fragment><WorkspaceTabs embedded
                        tabs={workspaceTabs}
                        label={t('admin.ops.title')}
                        value={activeTab}
                        onChange={(v: any) => { setActiveTab(v) }} /></Fragment>}
                    panels={<Fragment><div className={cls(isFullscreen ? '' : 'workspace-body')}
                        id="ops-panel-alerts"
                        data-testid="ops-panel-alerts"
                        role="tabpanel"
                        aria-label={t('workspace.alerts')}
                        style={sty({ display: (activeTab === 'alerts') ? undefined : 'none' })}>
                        {showAlertEvents ? <OpsAlertEventsCard workspace={!isFullscreen} /> : <p className="card state-card text-sm surface-muted">{t('workspace.alerts')}{" · "}{t('common.disabled')}</p>}
                      </div><div className={cls(isFullscreen ? '' : 'workspace-shell workspace-body workspace-scroll')}
                        id="ops-panel-logs"
                        data-testid="ops-panel-logs"
                        role="tabpanel"
                        aria-label={t('workspace.systemLogs')}
                        style={sty({ display: (activeTab === 'logs') ? undefined : 'none' })}>
                        <OpsSystemLogTable className="workspace-shell" platformFilter={platform} refreshToken={dashboardRefreshToken} />
                      </div></Fragment>}>
                    {opsEnabled && !(loading && !hasLoadedOnce) ? <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
                          <div className="lg:col-span-1 h-[360px]" data-testid="ops-concurrency-card">
                            <OpsConcurrencyCard platformFilter={platform} groupIdFilter={groupId} refreshToken={dashboardRefreshToken} />
                          </div>
                          <div className="lg:col-span-1 h-[360px]">
                            <OpsSwitchRateTrendChart points={switchTrend?.points ?? []}
                              loading={loadingSwitchTrend}
                              timeRange={switchTrendTimeRange}
                              fullscreen={isFullscreen} />
                          </div>
                          <div className="lg:col-span-2 h-[360px]">
                            <OpsThroughputTrendChart points={throughputTrend?.points ?? []}
                              byPlatform={throughputTrend?.by_platform ?? []}
                              topGroups={throughputTrend?.top_groups ?? []}
                              loading={loadingTrend}
                              timeRange={timeRange}
                              fullscreen={isFullscreen}
                              onSelectPlatform={handleThroughputSelectPlatform}
                              onSelectGroup={handleThroughputSelectGroup}
                              onOpenDetails={handleOpenRequestDetails} />
                          </div>
                        </div> : null}{opsEnabled && !(loading && !hasLoadedOnce) ? <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                          <OpsLatencyChart latencyData={latencyHistogram} loading={loadingLatency} />
                          <OpsErrorDistributionChart data={errorDistribution}
                            loading={loadingErrorDistribution}
                            onOpenDetails={() => openErrorDetails('request')} />
                          <OpsErrorTrendChart points={errorTrend?.points ?? []}
                            loading={loadingErrorTrend}
                            timeRange={timeRange}
                            onOpenRequestErrors={() => openErrorDetails('request')}
                            onOpenUpstreamErrors={() => openErrorDetails('upstream')} />
                        </div> : null}{opsEnabled && showOpenAITokenStats && !(loading && !hasLoadedOnce) ? <div className="grid grid-cols-1 gap-6">
                          <OpsOpenAITokenStatsCard platformFilter={platform} groupIdFilter={groupId} refreshToken={dashboardRefreshToken} />
                        </div> : null}
                  </OpsDashboardHeader> : null}
                {!isFullscreen ? <Fragment><OpsSettingsDialog show={showSettingsDialog} onClose={() => setShowSettingsDialog(false)} onSaved={onSettingsSaved} /><BaseDialog open={showAlertRulesCard}
                      title={t('admin.ops.alertRules.title')}
                      width="extra-wide"
                      onClose={() => setShowAlertRulesCard(false)}><OpsAlertRulesCard /></BaseDialog><OpsErrorDetailsModal show={showErrorDetails}
                      timeRange={timeRange}
                      customStartTime={customStartTime}
                      customEndTime={customEndTime}
                      platform={platform}
                      groupId={groupId}
                      errorType={errorDetailsType}
                      resumeState={resumeListState}
                      onUpdateShow={($event: any) => setShowErrorDetails($event)}
                      onOpenErrorDetail={openError} /><OpsErrorDetailModal errorId={selectedErrorId}
                      errorType={errorDetailsType}
                      backToList={detailReturnTarget !== null}
                      onBack={handleBackToList}
                      show={showErrorModal}
                      onUpdateShow={(v: any) => { setShowErrorModal(v) }} /><OpsRequestDetailsModal timeRange={timeRange}
                      preset={requestDetailsPreset}
                      platform={platform}
                      groupId={groupId}
                      resumeState={resumeListState}
                      onOpenErrorDetail={openError}
                      modelValue={showRequestDetails}
                      onUpdateModelValue={(v: any) => { setShowRequestDetails(v) }} /></Fragment> : null}
              </div>
            </div>
    </>
  )
}
