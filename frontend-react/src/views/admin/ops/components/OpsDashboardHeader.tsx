/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsDashboardHeader.vue
import { useSetup, ref, computed, watch, onMounted, useI18n, cls, sty, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { formatTpsNumber } from '@/utils/usageTiming'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import { adminAPI } from '@/api'
import opsAPI, { type OpsDashboardOverview, type OpsMetricThresholds, type OpsRealtimeTrafficSummary } from '@/api/admin/ops'
import type { OpsRequestDetailsPreset } from './OpsRequestDetailsModal'
import { useAdminSettingsStore } from '@/lib/vueCompatServices'
import { formatDateTimeLocalInput, formatNumber } from '@/utils/format'
import { formatMemorySizeMB } from '../utils/opsFormatters'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { DateTimePicker } from '@/components/common/DateTimePicker'

type RealtimeWindow = '1min' | '5min' | '30min' | '1h'

interface Emits {
  (e: 'update:platform', value: string): void
  (e: 'update:group', value: number | null): void
  (e: 'update:timeRange', value: string): void
  (e: 'update:queryMode', value: string): void
  (e: 'update:customTimeRange', startTime: string, endTime: string): void
  (e: 'refresh'): void
  (e: 'openRequestDetails', preset?: OpsRequestDetailsPreset): void
  (e: 'openErrorDetails', kind: 'request' | 'upstream'): void
  (e: 'openSettings'): void
  (e: 'openAlertRules'): void
  (e: 'enterFullscreen'): void
  (e: 'exitFullscreen'): void
}

type ThresholdLevel = 'normal' | 'warning' | 'critical'

interface DiagnosisItem {
  type: 'critical' | 'warning' | 'info'
  message: string
  impact: string
  action?: string
}

interface Props {
  overview?: OpsDashboardOverview | null
  platform: string
  groupId: number | null
  timeRange: string
  queryMode: string
  loading: boolean
  lastUpdated: Date | null
  thresholds?: OpsMetricThresholds | null // 阈值配置
  autoRefreshEnabled?: boolean
  autoRefreshCountdown?: number
  fullscreen?: boolean
  workspace?: boolean
  showOverview?: boolean
  customStartTime?: string | null
  customEndTime?: string | null

  className?: string
  children?: any
  navigation?: any
  panels?: any
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsDashboardHeader(rawProps: Props) {
  const props = withDefaults(rawProps, { showOverview: true })
  const $s = useSetup((props: Props) => {


    interface Props {
      overview?: OpsDashboardOverview | null
      platform: string
      groupId: number | null
      timeRange: string
      queryMode: string
      loading: boolean
      lastUpdated: Date | null
      thresholds?: OpsMetricThresholds | null // 阈值配置
      autoRefreshEnabled?: boolean
      autoRefreshCountdown?: number
      fullscreen?: boolean
      workspace?: boolean
      showOverview?: boolean
      customStartTime?: string | null
      customEndTime?: string | null
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const adminSettingsStore = useAdminSettingsStore()

    const realtimeWindow = ref<RealtimeWindow>('1min')

    const overview = computed(() => props.overview ?? null)
    const systemMetrics = computed(() => overview.value?.system_metrics ?? null)

    const REALTIME_WINDOW_MINUTES: Record<RealtimeWindow, number> = {
      '1min': 1,
      '5min': 5,
      '30min': 30,
      '1h': 60
    }

    const TOOLBAR_RANGE_MINUTES: Record<string, number> = {
      '5m': 5,
      '30m': 30,
      '1h': 60,
      '6h': 6 * 60,
      '24h': 24 * 60
    }

    const availableRealtimeWindows = computed(() => {
      const toolbarMinutes = TOOLBAR_RANGE_MINUTES[props.timeRange] ?? 60
      return (['1min', '5min', '30min', '1h'] as const).filter((w) => REALTIME_WINDOW_MINUTES[w] <= toolbarMinutes)
    })

    watch(
      () => props.timeRange,
      () => {
        // The realtime window must be inside the toolbar window; reset to keep UX predictable.
        realtimeWindow.value = '1min'
        // Keep realtime traffic consistent with toolbar changes even when the window is already 1min.
        loadRealtimeTrafficSummary()
      }
    )

    // --- Filters ---

    const showCustomTimeRangeDialog = ref(false)
    const customStartTimeInput = ref('')
    const customEndTimeInput = ref('')

    function formatCustomTimeRangeLabel(startTime: string, endTime: string): string {
      const start = new Date(startTime)
      const end = new Date(endTime)
      const formatDate = (d: Date) => {
        const month = String(d.getMonth() + 1).padStart(2, '0')
        const day = String(d.getDate()).padStart(2, '0')
        const hour = String(d.getHours()).padStart(2, '0')
        const minute = String(d.getMinutes()).padStart(2, '0')
        return `${month}-${day} ${hour}:${minute}`
      }
      return `${formatDate(start)} ~ ${formatDate(end)}`
    }

    const groups = ref<Array<{ id: number; name: string; platform: string }>>([])

    const platformOptions = computed(() => [
      { value: '', label: t('common.all') },
      ...CONCRETE_PLATFORM_OPTIONS
    ])

    const timeRangeOptions = computed(() => [
      { value: '5m', label: t('admin.ops.timeRange.5m') },
      { value: '30m', label: t('admin.ops.timeRange.30m') },
      { value: '1h', label: t('admin.ops.timeRange.1h') },
      { value: '6h', label: t('admin.ops.timeRange.6h') },
      { value: '24h', label: t('admin.ops.timeRange.24h') },
      {
        value: 'custom',
        label: props.timeRange === 'custom' && props.customStartTime && props.customEndTime
          ? `${t('admin.ops.timeRange.custom')} (${formatCustomTimeRangeLabel(props.customStartTime, props.customEndTime)})`
          : t('admin.ops.timeRange.custom')
      }
    ])

    const queryModeOptions = computed(() => [
      { value: 'auto', label: t('admin.ops.queryMode.auto') },
      { value: 'raw', label: t('admin.ops.queryMode.raw') },
      { value: 'preagg', label: t('admin.ops.queryMode.preagg') }
    ])

    const groupOptions = computed(() => {
      const filtered = props.platform ? groups.value.filter((g) => g.platform === props.platform) : groups.value
      return [{ value: null, label: t('common.all') }, ...filtered.map((g) => ({ value: g.id, label: g.name }))]
    })

    watch(
      () => props.platform,
      (newPlatform) => {
        if (!newPlatform) return
        const currentGroup = groups.value.find((g) => g.id === props.groupId)
        if (currentGroup && currentGroup.platform !== newPlatform) {
          emit('update:group', null)
        }
      }
    )

    onMounted(async () => {
      try {
        const list = await adminAPI.groups.getAll()
        groups.value = list.map((g) => ({ id: g.id, name: g.name, platform: g.platform }))
      } catch (e) {
        console.error('[OpsDashboardHeader] Failed to load groups', e)
        groups.value = []
      }
    })

    function handlePlatformChange(val: string | number | boolean | null) {
      emit('update:platform', String(val || ''))
    }

    function handleGroupChange(val: string | number | boolean | null) {
      if (val === null || val === '' || typeof val === 'boolean') {
        emit('update:group', null)
        return
      }
      const id = typeof val === 'number' ? val : Number.parseInt(String(val), 10)
      emit('update:group', Number.isFinite(id) && id > 0 ? id : null)
    }

    function handleTimeRangeChange(val: string | number | boolean | null) {
      const newValue = String(val || '1h')
      if (newValue === 'custom') {
        // 初始化为最近1小时
        const now = new Date()
        const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000)
        customStartTimeInput.value = formatDateTimeLocalInput(oneHourAgo.getTime() / 1000)
        customEndTimeInput.value = formatDateTimeLocalInput(now.getTime() / 1000)
        showCustomTimeRangeDialog.value = true
      } else {
        emit('update:timeRange', newValue)
      }
    }

    function handleCustomTimeRangeConfirm() {
      if (!customStartTimeInput.value || !customEndTimeInput.value) return
      const startTime = new Date(customStartTimeInput.value).toISOString()
      const endTime = new Date(customEndTimeInput.value).toISOString()
      // Emit custom time range first so the parent can build correct API params
      // when it reacts to timeRange switching to "custom".
      emit('update:customTimeRange', startTime, endTime)
      emit('update:timeRange', 'custom')
      showCustomTimeRangeDialog.value = false
    }

    function handleCustomTimeRangeCancel() {
      showCustomTimeRangeDialog.value = false
      // 如果当前不是 custom，不需要做任何事
      // 如果当前是 custom，保持不变
    }

    function handleQueryModeChange(val: string | number | boolean | null) {
      emit('update:queryMode', String(val || 'auto'))
    }

    function openDetails(preset?: OpsRequestDetailsPreset) {
      emit('openRequestDetails', preset)
    }

    function openErrorDetails(kind: 'request' | 'upstream') {
      emit('openErrorDetails', kind)
    }

    // --- Threshold checking helpers ---

    function getSLAThresholdLevel(slaPercent: number | null): ThresholdLevel {
      if (slaPercent == null) return 'normal'
      const threshold = props.thresholds?.sla_percent_min
      if (threshold == null) return 'normal'

      // SLA is "higher is better":
      // - below threshold => critical
      // - within +0.1% buffer => warning
      const warningBuffer = 0.1

      if (slaPercent < threshold) return 'critical'
      if (slaPercent < threshold + warningBuffer) return 'warning'
      return 'normal'
    }

    function getTTFTThresholdLevel(ttftMs: number | null): ThresholdLevel {
      if (ttftMs == null) return 'normal'
      const threshold = props.thresholds?.ttft_p99_ms_max
      if (threshold == null) return 'normal'
      if (ttftMs >= threshold) return 'critical'
      if (ttftMs >= threshold * 0.8) return 'warning'
      return 'normal'
    }

    function getRequestErrorRateThresholdLevel(errorRatePercent: number | null): ThresholdLevel {
      if (errorRatePercent == null) return 'normal'
      const threshold = props.thresholds?.request_error_rate_percent_max
      if (threshold == null) return 'normal'
      if (errorRatePercent >= threshold) return 'critical'
      if (errorRatePercent >= threshold * 0.8) return 'warning'
      return 'normal'
    }

    function getUpstreamErrorRateThresholdLevel(upstreamErrorRatePercent: number | null): ThresholdLevel {
      if (upstreamErrorRatePercent == null) return 'normal'
      const threshold = props.thresholds?.upstream_error_rate_percent_max
      if (threshold == null) return 'normal'
      if (upstreamErrorRatePercent >= threshold) return 'critical'
      if (upstreamErrorRatePercent >= threshold * 0.8) return 'warning'
      return 'normal'
    }

    function getThresholdColorClass(level: ThresholdLevel): string {
      switch (level) {
        case 'critical':
          return 'text-red-600 dark:text-red-400'
        case 'warning':
          return 'text-yellow-600 dark:text-yellow-400'
        default:
          return 'text-green-600 dark:text-green-400'
      }
    }

    // --- Realtime / Overview labels ---

    const totalRequestsLabel = computed(() => formatNumber(overview.value?.request_count_total ?? 0))
    const totalTokensLabel = computed(() => formatNumber(overview.value?.token_consumed ?? 0))

    const realtimeTrafficSummary = ref<OpsRealtimeTrafficSummary | null>(null)
    const realtimeTrafficLoading = ref(false)

    function makeZeroRealtimeTrafficSummary(): OpsRealtimeTrafficSummary {
      const now = new Date().toISOString()
      return {
        window: realtimeWindow.value,
        start_time: now,
        end_time: now,
        platform: props.platform,
        group_id: props.groupId,
        qps: { current: 0, peak: 0, avg: 0 },
        tps: { current: 0, peak: 0, avg: 0 }
      }
    }

    async function loadRealtimeTrafficSummary() {
      if (realtimeTrafficLoading.value) return
      if (!adminSettingsStore.opsRealtimeMonitoringEnabled) {
        realtimeTrafficSummary.value = makeZeroRealtimeTrafficSummary()
        return
      }
      if (typeof opsAPI.getRealtimeTrafficSummary !== 'function') {
        realtimeTrafficSummary.value = makeZeroRealtimeTrafficSummary()
        return
      }
      realtimeTrafficLoading.value = true
      try {
        const res = await opsAPI.getRealtimeTrafficSummary(realtimeWindow.value, props.platform, props.groupId)
        if (res && res.enabled === false) {
          adminSettingsStore.setOpsRealtimeMonitoringEnabledLocal(false)
        }
        realtimeTrafficSummary.value = res?.summary ?? null
      } catch (err) {
        console.error('[OpsDashboardHeader] Failed to load realtime traffic summary', err)
        realtimeTrafficSummary.value = null
      } finally {
        realtimeTrafficLoading.value = false
      }
    }

    watch(
      () => [realtimeWindow.value, props.platform, props.groupId] as const,
      () => {
        loadRealtimeTrafficSummary()
      },
      { immediate: true }
    )

    watch(
      () => adminSettingsStore.opsRealtimeMonitoringEnabled,
      (enabled) => {
        if (!enabled) {
          // Keep UI stable when realtime monitoring is turned off.
          realtimeTrafficSummary.value = makeZeroRealtimeTrafficSummary()
        } else {
          loadRealtimeTrafficSummary()
        }
      },
      { immediate: true }
    )

    // Realtime traffic refresh follows the parent (OpsDashboard) refresh cadence.
    watch(
      () => [props.autoRefreshEnabled, props.autoRefreshCountdown, props.loading] as const,
      ([enabled, countdown, loading]) => {
        if (!enabled) return
        if (loading) return
        // Treat countdown reset (or reaching 0) as a refresh boundary.
        if (countdown === 0) {
          loadRealtimeTrafficSummary()
        }
      }
    )

    // no-op: parent controls refresh cadence

    const displayRealTimeQps = computed(() => {
      const v = realtimeTrafficSummary.value?.qps?.current
      return typeof v === 'number' && Number.isFinite(v) ? v : 0
    })

    const displayRealTimeTps = computed(() => {
      const v = realtimeTrafficSummary.value?.tps?.current
      return typeof v === 'number' && Number.isFinite(v) ? v : 0
    })

    const realtimeQpsPeakLabel = computed(() => {
      const v = realtimeTrafficSummary.value?.qps?.peak
      return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '-'
    })
    const realtimeTpsPeakLabel = computed(() => {
      const v = realtimeTrafficSummary.value?.tps?.peak
      return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '-'
    })
    const realtimeQpsAvgLabel = computed(() => {
      const v = realtimeTrafficSummary.value?.qps?.avg
      return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '-'
    })
    const realtimeTpsAvgLabel = computed(() => {
      const v = realtimeTrafficSummary.value?.tps?.avg
      return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '-'
    })

    const qpsAvgLabel = computed(() => {
      const v = overview.value?.qps?.avg
      if (typeof v !== 'number') return '-'
      return v.toFixed(1)
    })

    const tpsAvgLabel = computed(() => {
      const v = overview.value?.tps?.avg
      if (typeof v !== 'number') return '-'
      return v.toFixed(1)
    })

    const slaPercent = computed(() => {
      const v = overview.value?.sla
      if (typeof v !== 'number') return null
      if ((overview.value?.request_count_sla ?? 0) <= 0) return null
      return v * 100
    })

    const errorRatePercent = computed(() => {
      const v = overview.value?.error_rate
      if (typeof v !== 'number') return null
      return v * 100
    })

    const upstreamErrorRatePercent = computed(() => {
      const v = overview.value?.upstream_error_rate
      if (typeof v !== 'number') return null
      return v * 100
    })

    const durationP99Ms = computed(() => overview.value?.duration?.p99_ms ?? null)
    const durationP95Ms = computed(() => overview.value?.duration?.p95_ms ?? null)
    const durationP90Ms = computed(() => overview.value?.duration?.p90_ms ?? null)
    const durationP50Ms = computed(() => overview.value?.duration?.p50_ms ?? null)
    const durationAvgMs = computed(() => overview.value?.duration?.avg_ms ?? null)
    const durationMaxMs = computed(() => overview.value?.duration?.max_ms ?? null)

    const ttftP99Ms = computed(() => overview.value?.ttft?.p99_ms ?? null)
    const ttftP95Ms = computed(() => overview.value?.ttft?.p95_ms ?? null)
    const ttftP90Ms = computed(() => overview.value?.ttft?.p90_ms ?? null)
    const ttftP50Ms = computed(() => overview.value?.ttft?.p50_ms ?? null)
    const ttftAvgMs = computed(() => overview.value?.ttft?.avg_ms ?? null)
    const ttftMaxMs = computed(() => overview.value?.ttft?.max_ms ?? null)

    // --- Health Score & Diagnosis (primary) ---

    const isSystemIdle = computed(() => {
      const ov = overview.value
      if (!ov) return true
      const qps = ov.qps?.current
      const errorRate = ov.error_rate ?? 0
      return (qps ?? 0) === 0 && errorRate === 0
    })

    const healthScoreValue = computed<number | null>(() => {
      const v = overview.value?.health_score
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const healthScoreColor = computed(() => {
      if (isSystemIdle.value) return '#9ca3af' // gray-400
      const score = healthScoreValue.value
      if (score == null) return '#9ca3af'
      if (score >= 90) return '#10b981' // green
      if (score >= 60) return '#f59e0b' // yellow
      return '#ef4444' // red
    })

    const healthScoreClass = computed(() => {
      if (isSystemIdle.value) return 'text-gray-400'
      const score = healthScoreValue.value
      if (score == null) return 'text-gray-400'
      if (score >= 90) return 'text-green-500'
      if (score >= 60) return 'text-yellow-500'
      return 'text-red-500'
    })

    const circleSize = computed(() => props.fullscreen ? 140 : 100)
    const strokeWidth = computed(() => props.fullscreen ? 10 : 8)
    const radius = computed(() => (circleSize.value - strokeWidth.value) / 2)
    const circumference = computed(() => 2 * Math.PI * radius.value)
    const dashOffset = computed(() => {
      if (isSystemIdle.value) return 0
      if (healthScoreValue.value == null) return 0
      const score = Math.max(0, Math.min(100, healthScoreValue.value))
      return circumference.value - (score / 100) * circumference.value
    })

    const diagnosisReport = computed<DiagnosisItem[]>(() => {
      const ov = overview.value
      if (!ov) return []

      const report: DiagnosisItem[] = []

      if (isSystemIdle.value) {
        report.push({
          type: 'info',
          message: t('admin.ops.diagnosis.idle'),
          impact: t('admin.ops.diagnosis.idleImpact')
        })
        return report
      }

      // Resource diagnostics (highest priority)
      const sm = ov.system_metrics
      if (sm) {
        if (sm.db_ok === false) {
          report.push({
            type: 'critical',
            message: t('admin.ops.diagnosis.dbDown'),
            impact: t('admin.ops.diagnosis.dbDownImpact'),
            action: t('admin.ops.diagnosis.dbDownAction')
          })
        }
        if (sm.redis_ok === false) {
          report.push({
            type: 'warning',
            message: t('admin.ops.diagnosis.redisDown'),
            impact: t('admin.ops.diagnosis.redisDownImpact'),
            action: t('admin.ops.diagnosis.redisDownAction')
          })
        }

        const cpuPct = sm.cpu_usage_percent ?? 0
        if (cpuPct > 90) {
          report.push({
            type: 'critical',
            message: t('admin.ops.diagnosis.cpuCritical', { usage: cpuPct.toFixed(1) }),
            impact: t('admin.ops.diagnosis.cpuCriticalImpact'),
            action: t('admin.ops.diagnosis.cpuCriticalAction')
          })
        } else if (cpuPct > 80) {
          report.push({
            type: 'warning',
            message: t('admin.ops.diagnosis.cpuHigh', { usage: cpuPct.toFixed(1) }),
            impact: t('admin.ops.diagnosis.cpuHighImpact'),
            action: t('admin.ops.diagnosis.cpuHighAction')
          })
        }

        const memPct = sm.memory_usage_percent ?? 0
        if (memPct > 90) {
          report.push({
            type: 'critical',
            message: t('admin.ops.diagnosis.memoryCritical', { usage: memPct.toFixed(1) }),
            impact: t('admin.ops.diagnosis.memoryCriticalImpact'),
            action: t('admin.ops.diagnosis.memoryCriticalAction')
          })
        } else if (memPct > 85) {
          report.push({
            type: 'warning',
            message: t('admin.ops.diagnosis.memoryHigh', { usage: memPct.toFixed(1) }),
            impact: t('admin.ops.diagnosis.memoryHighImpact'),
            action: t('admin.ops.diagnosis.memoryHighAction')
          })
        }
      }

      const ttftP99 = ov.ttft?.p99_ms ?? 0
      if (ttftP99 > 500) {
        report.push({
          type: 'warning',
          message: t('admin.ops.diagnosis.ttftHigh', { ttft: ttftP99.toFixed(0) }),
          impact: t('admin.ops.diagnosis.ttftHighImpact'),
          action: t('admin.ops.diagnosis.ttftHighAction')
        })
      }

      // Error rate diagnostics (adjusted thresholds)
      const upstreamRatePct = (ov.upstream_error_rate ?? 0) * 100
      if (upstreamRatePct > 5) {
        report.push({
          type: 'critical',
          message: t('admin.ops.diagnosis.upstreamCritical', { rate: upstreamRatePct.toFixed(2) }),
          impact: t('admin.ops.diagnosis.upstreamCriticalImpact'),
          action: t('admin.ops.diagnosis.upstreamCriticalAction')
        })
      } else if (upstreamRatePct > 2) {
        report.push({
          type: 'warning',
          message: t('admin.ops.diagnosis.upstreamHigh', { rate: upstreamRatePct.toFixed(2) }),
          impact: t('admin.ops.diagnosis.upstreamHighImpact'),
          action: t('admin.ops.diagnosis.upstreamHighAction')
        })
      }

      const errorPct = (ov.error_rate ?? 0) * 100
      if (errorPct > 3) {
        report.push({
          type: 'critical',
          message: t('admin.ops.diagnosis.errorHigh', { rate: errorPct.toFixed(2) }),
          impact: t('admin.ops.diagnosis.errorHighImpact'),
          action: t('admin.ops.diagnosis.errorHighAction')
        })
      } else if (errorPct > 0.5) {
        report.push({
          type: 'warning',
          message: t('admin.ops.diagnosis.errorElevated', { rate: errorPct.toFixed(2) }),
          impact: t('admin.ops.diagnosis.errorElevatedImpact'),
          action: t('admin.ops.diagnosis.errorElevatedAction')
        })
      }

      // SLA diagnostics
      const slaPct = (ov.sla ?? 0) * 100
      if (slaPct < 90) {
        report.push({
          type: 'critical',
          message: t('admin.ops.diagnosis.slaCritical', { sla: slaPct.toFixed(2) }),
          impact: t('admin.ops.diagnosis.slaCriticalImpact'),
          action: t('admin.ops.diagnosis.slaCriticalAction')
        })
      } else if (slaPct < 98) {
        report.push({
          type: 'warning',
          message: t('admin.ops.diagnosis.slaLow', { sla: slaPct.toFixed(2) }),
          impact: t('admin.ops.diagnosis.slaLowImpact'),
          action: t('admin.ops.diagnosis.slaLowAction')
        })
      }

      // Health score diagnostics (lowest priority)
      if (healthScoreValue.value != null) {
        if (healthScoreValue.value < 60) {
          report.push({
            type: 'critical',
            message: t('admin.ops.diagnosis.healthCritical', { score: healthScoreValue.value }),
            impact: t('admin.ops.diagnosis.healthCriticalImpact'),
            action: t('admin.ops.diagnosis.healthCriticalAction')
          })
        } else if (healthScoreValue.value < 90) {
          report.push({
            type: 'warning',
            message: t('admin.ops.diagnosis.healthLow', { score: healthScoreValue.value }),
            impact: t('admin.ops.diagnosis.healthLowImpact'),
            action: t('admin.ops.diagnosis.healthLowAction')
          })
        }
      }

      if (report.length === 0) {
        report.push({
          type: 'info',
          message: t('admin.ops.diagnosis.healthy'),
          impact: t('admin.ops.diagnosis.healthyImpact')
        })
      }

      return report
    })

    // --- System health (secondary) ---

    function formatTimeShort(ts?: string | null): string {
      if (!ts) return '-'
      const d = new Date(ts)
      if (Number.isNaN(d.getTime())) return '-'
      return d.toLocaleTimeString()
    }

    const cpuPercentValue = computed<number | null>(() => {
      const v = systemMetrics.value?.cpu_usage_percent
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const cpuPercentClass = computed(() => {
      const v = cpuPercentValue.value
      if (v == null) return 'text-gray-900 dark:text-white'
      if (v >= 95) return 'text-rose-600 dark:text-rose-400'
      if (v >= 80) return 'text-yellow-600 dark:text-yellow-400'
      return 'text-emerald-600 dark:text-emerald-400'
    })

    const memPercentValue = computed<number | null>(() => {
      const v = systemMetrics.value?.memory_usage_percent
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const memPercentClass = computed(() => {
      const v = memPercentValue.value
      if (v == null) return 'text-gray-900 dark:text-white'
      if (v >= 95) return 'text-rose-600 dark:text-rose-400'
      if (v >= 85) return 'text-yellow-600 dark:text-yellow-400'
      return 'text-emerald-600 dark:text-emerald-400'
    })

    const dbConnActiveValue = computed<number | null>(() => {
      const v = systemMetrics.value?.db_conn_active
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const dbConnIdleValue = computed<number | null>(() => {
      const v = systemMetrics.value?.db_conn_idle
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const dbConnWaitingValue = computed<number | null>(() => {
      const v = systemMetrics.value?.db_conn_waiting
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const dbConnOpenValue = computed<number | null>(() => {
      if (dbConnActiveValue.value == null || dbConnIdleValue.value == null) return null
      return dbConnActiveValue.value + dbConnIdleValue.value
    })

    const dbMaxOpenConnsValue = computed<number | null>(() => {
      const v = systemMetrics.value?.db_max_open_conns
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const dbUsagePercent = computed<number | null>(() => {
      if (dbConnOpenValue.value == null || dbMaxOpenConnsValue.value == null || dbMaxOpenConnsValue.value <= 0) return null
      return Math.min(100, Math.max(0, (dbConnOpenValue.value / dbMaxOpenConnsValue.value) * 100))
    })

    const dbMiddleLabel = computed(() => {
      if (systemMetrics.value?.db_ok === false) return 'FAIL'
      if (dbUsagePercent.value != null) return `${dbUsagePercent.value.toFixed(0)}%`
      if (systemMetrics.value?.db_ok === true) return t('admin.ops.ok')
      return t('admin.ops.noData')
    })

    const dbMiddleClass = computed(() => {
      if (systemMetrics.value?.db_ok === false) return 'text-rose-600 dark:text-rose-400'
      if (dbUsagePercent.value != null) {
        if (dbUsagePercent.value >= 90) return 'text-rose-600 dark:text-rose-400'
        if (dbUsagePercent.value >= 70) return 'text-yellow-600 dark:text-yellow-400'
        return 'text-emerald-600 dark:text-emerald-400'
      }
      if (systemMetrics.value?.db_ok === true) return 'text-emerald-600 dark:text-emerald-400'
      return 'text-gray-900 dark:text-white'
    })

    const redisConnTotalValue = computed<number | null>(() => {
      const v = systemMetrics.value?.redis_conn_total
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const redisConnIdleValue = computed<number | null>(() => {
      const v = systemMetrics.value?.redis_conn_idle
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const redisConnActiveValue = computed<number | null>(() => {
      if (redisConnTotalValue.value == null || redisConnIdleValue.value == null) return null
      return Math.max(redisConnTotalValue.value - redisConnIdleValue.value, 0)
    })

    const redisPoolSizeValue = computed<number | null>(() => {
      const v = systemMetrics.value?.redis_pool_size
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const redisUsagePercent = computed<number | null>(() => {
      if (redisConnTotalValue.value == null || redisPoolSizeValue.value == null || redisPoolSizeValue.value <= 0) return null
      return Math.min(100, Math.max(0, (redisConnTotalValue.value / redisPoolSizeValue.value) * 100))
    })

    const redisMiddleLabel = computed(() => {
      if (systemMetrics.value?.redis_ok === false) return 'FAIL'
      if (redisUsagePercent.value != null) return `${redisUsagePercent.value.toFixed(0)}%`
      if (systemMetrics.value?.redis_ok === true) return t('admin.ops.ok')
      return t('admin.ops.noData')
    })

    const redisMiddleClass = computed(() => {
      if (systemMetrics.value?.redis_ok === false) return 'text-rose-600 dark:text-rose-400'
      if (redisUsagePercent.value != null) {
        if (redisUsagePercent.value >= 90) return 'text-rose-600 dark:text-rose-400'
        if (redisUsagePercent.value >= 70) return 'text-yellow-600 dark:text-yellow-400'
        return 'text-emerald-600 dark:text-emerald-400'
      }
      if (systemMetrics.value?.redis_ok === true) return 'text-emerald-600 dark:text-emerald-400'
      return 'text-gray-900 dark:text-white'
    })

    const goroutineCountValue = computed<number | null>(() => {
      const v = systemMetrics.value?.goroutine_count
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    })

    const goroutinesWarnThreshold = 8_000
    const goroutinesCriticalThreshold = 15_000

    const goroutineStatus = computed<'ok' | 'warning' | 'critical' | 'unknown'>(() => {
      const n = goroutineCountValue.value
      if (n == null) return 'unknown'
      if (n >= goroutinesCriticalThreshold) return 'critical'
      if (n >= goroutinesWarnThreshold) return 'warning'
      return 'ok'
    })

    const goroutineStatusLabel = computed(() => {
      switch (goroutineStatus.value) {
        case 'ok':
          return t('admin.ops.ok')
        case 'warning':
          return t('common.warning')
        case 'critical':
          return t('common.critical')
        default:
          return t('admin.ops.noData')
      }
    })

    const goroutineStatusClass = computed(() => {
      switch (goroutineStatus.value) {
        case 'ok':
          return 'text-emerald-600 dark:text-emerald-400'
        case 'warning':
          return 'text-yellow-600 dark:text-yellow-400'
        case 'critical':
          return 'text-rose-600 dark:text-rose-400'
        default:
          return 'text-gray-900 dark:text-white'
      }
    })

    const jobHeartbeats = computed(() => overview.value?.job_heartbeats ?? [])

    const jobsStatus = computed<'ok' | 'warn' | 'unknown'>(() => {
      const list = jobHeartbeats.value
      if (!list.length) return 'unknown'
      for (const hb of list) {
        if (!hb) continue
        if (hb.last_error_at && (!hb.last_success_at || hb.last_error_at > hb.last_success_at)) return 'warn'
      }
      return 'ok'
    })

    const jobsWarnCount = computed(() => {
      let warn = 0
      for (const hb of jobHeartbeats.value) {
        if (!hb) continue
        if (hb.last_error_at && (!hb.last_success_at || hb.last_error_at > hb.last_success_at)) warn++
      }
      return warn
    })

    const jobsStatusLabel = computed(() => {
      switch (jobsStatus.value) {
        case 'ok':
          return t('admin.ops.ok')
        case 'warn':
          return t('common.warning')
        default:
          return t('admin.ops.noData')
      }
    })

    const jobsStatusClass = computed(() => {
      switch (jobsStatus.value) {
        case 'ok':
          return 'text-emerald-600 dark:text-emerald-400'
        case 'warn':
          return 'text-yellow-600 dark:text-yellow-400'
        default:
          return 'text-gray-900 dark:text-white'
      }
    })

    const showJobsDetails = ref(false)

    function openJobsDetails() {
      showJobsDetails.value = true
    }

    function handleToolbarRefresh() {
      loadRealtimeTrafficSummary()
      emit('refresh')
    }

    return { t, handlePlatformChange, handleGroupChange, handleTimeRangeChange, handleQueryModeChange, handleToolbarRefresh, emit, goroutinesWarnThreshold, goroutinesCriticalThreshold, openJobsDetails, openDetails, getSLAThresholdLevel, getThresholdColorClass, getTTFTThresholdLevel, openErrorDetails, getRequestErrorRateThresholdLevel, getUpstreamErrorRateThresholdLevel, formatTimeShort, handleCustomTimeRangeCancel, handleCustomTimeRangeConfirm, platformOptions, groupOptions, timeRangeOptions, queryModeOptions, diagnosisReport, circleSize, radius, strokeWidth, healthScoreColor, circumference, dashOffset, healthScoreClass, isSystemIdle, overview, availableRealtimeWindows, realtimeWindow, displayRealTimeQps, displayRealTimeTps, realtimeQpsPeakLabel, realtimeTpsPeakLabel, realtimeQpsAvgLabel, realtimeTpsAvgLabel, cpuPercentClass, cpuPercentValue, memPercentClass, memPercentValue, systemMetrics, dbMiddleClass, dbMiddleLabel, dbConnOpenValue, dbMaxOpenConnsValue, dbConnActiveValue, dbConnIdleValue, dbConnWaitingValue, redisMiddleClass, redisMiddleLabel, redisConnTotalValue, redisPoolSizeValue, redisConnActiveValue, redisConnIdleValue, goroutineStatusClass, goroutineStatusLabel, goroutineCountValue, jobsStatusClass, jobsStatusLabel, jobHeartbeats, jobsWarnCount, totalRequestsLabel, totalTokensLabel, qpsAvgLabel, tpsAvgLabel, slaPercent, durationP99Ms, durationP95Ms, durationP90Ms, durationP50Ms, durationAvgMs, durationMaxMs, ttftP99Ms, ttftP95Ms, ttftP90Ms, ttftP50Ms, ttftAvgMs, ttftMaxMs, errorRatePercent, upstreamErrorRatePercent, showJobsDetails, showCustomTimeRangeDialog, customStartTimeInput, customEndTimeInput }
  }, props)
  const { t, handlePlatformChange, handleGroupChange, handleTimeRangeChange, handleQueryModeChange, handleToolbarRefresh, emit, goroutinesWarnThreshold, goroutinesCriticalThreshold, openJobsDetails, openDetails, getSLAThresholdLevel, getThresholdColorClass, getTTFTThresholdLevel, openErrorDetails, getRequestErrorRateThresholdLevel, getUpstreamErrorRateThresholdLevel, formatTimeShort, handleCustomTimeRangeCancel, handleCustomTimeRangeConfirm, platformOptions, groupOptions, timeRangeOptions, queryModeOptions, diagnosisReport, circleSize, radius, strokeWidth, healthScoreColor, circumference, dashOffset, healthScoreClass, isSystemIdle, overview, availableRealtimeWindows, realtimeWindow, displayRealTimeQps, displayRealTimeTps, realtimeQpsPeakLabel, realtimeTpsPeakLabel, realtimeQpsAvgLabel, realtimeTpsAvgLabel, cpuPercentClass, cpuPercentValue, memPercentClass, memPercentValue, systemMetrics, dbMiddleClass, dbMiddleLabel, dbConnOpenValue, dbMaxOpenConnsValue, dbConnActiveValue, dbConnIdleValue, dbConnWaitingValue, redisMiddleClass, redisMiddleLabel, redisConnTotalValue, redisPoolSizeValue, redisConnActiveValue, redisConnIdleValue, goroutineStatusClass, goroutineStatusLabel, goroutineCountValue, jobsStatusClass, jobsStatusLabel, jobHeartbeats, jobsWarnCount, totalRequestsLabel, totalTokensLabel, qpsAvgLabel, tpsAvgLabel, slaPercent, durationP99Ms, durationP95Ms, durationP90Ms, durationP50Ms, durationAvgMs, durationMaxMs, ttftP99Ms, ttftP95Ms, ttftP90Ms, ttftP50Ms, ttftAvgMs, ttftMaxMs, errorRatePercent, upstreamErrorRatePercent, showJobsDetails, showCustomTimeRangeDialog, customStartTimeInput, customEndTimeInput } = $s
  return (
    <>
      <div className={cls(props.workspace ? 'workspace-body' : ['card flex flex-col gap-4', props.fullscreen ? 'p-8' : 'p-6'], props.className)}>
              <div className={cls("flex flex-col gap-3", props.workspace ? 'ops-workspace-toolbar workspace-fixed card px-5 py-4' : 'border-b border-[var(--surface-edge)] pb-4')}
                data-testid="ops-toolbar">
                <div className="ops-toolbar-summary flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="flex items-center gap-2 text-xl font-black text-gray-900 dark:text-white">
                    <svg className="h-6 w-6 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"></path>
                    </svg>
                    {" "}
                    {t('admin.ops.title')}
                  </h1>
                  {!props.fullscreen ? <div className="flex flex-wrap items-center gap-2 text-xs surface-muted">
                      <span className="flex items-center gap-1.5" title={props.loading ? t('admin.ops.loadingText') : t('admin.ops.ready')}>
                        <span className="relative flex h-2 w-2">
                          <span className={cls("console-data-mark relative inline-flex h-2 w-2 rounded-full", props.loading ? 'bg-gray-400' : 'bg-green-500')}></span>
                        </span>
                        {" "}
                        {props.loading ? t('admin.ops.loadingText') : t('admin.ops.ready')}
                      </span>
                      <span>·</span>
                      <span>
                        {t('common.refresh')}
                        {": "}
                        {props.lastUpdated ? props.lastUpdated.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/\//g, '-') : t('common.unknown')}
                      </span>
                      {props.autoRefreshEnabled && props.autoRefreshCountdown !== undefined ? <Fragment><span>·</span><span>{t('admin.ops.autoRefreshRemaining', { seconds: props.autoRefreshCountdown })}</span></Fragment> : null}
                    </div> : null}
                </div>
                <div className="ops-toolbar-row2 flex flex-wrap items-center justify-between gap-3">
                  {props.navigation}
                  <div className="ops-toolbar-controls flex flex-wrap items-center gap-2.5 lg:ml-auto">
                    {!props.fullscreen ? <Fragment><Select className="w-full sm:w-[140px]"
                          value={props.platform}
                          options={platformOptions.value}
                          onChange={handlePlatformChange} /><Select className="w-full sm:w-[160px]"
                          value={props.groupId}
                          options={groupOptions.value}
                          onChange={handleGroupChange} /><div className="ops-toolbar-separator mx-1 hidden h-4 w-[1px] bg-[var(--surface-edge)] sm:block"></div><Select className="relative w-full sm:w-[150px]"
                          value={props.timeRange}
                          options={timeRangeOptions.value}
                          onChange={handleTimeRangeChange} /></Fragment> : null}
                    
                    {!props.fullscreen ? <button className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:surface-hover surface-control surface-muted"
                        data-testid="ops-refresh"
                        type="button"
                        disabled={props.loading}
                        title={t('common.refresh')}
                        onClick={handleToolbarRefresh}>
                        <svg className={cls("h-4 w-4", { 'animate-spin': props.loading })} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                        </svg>
                      </button> : null}
                    {!props.fullscreen ? <div className="ops-toolbar-separator mx-1 hidden h-4 w-[1px] bg-[var(--surface-edge)] sm:block"></div> : null}
                    {!props.fullscreen ? <button className="flex h-8 items-center gap-1.5 rounded-lg bg-blue-100/[0.15] px-3 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-200/25 dark:bg-blue-900/30 dark:text-blue-400 dark:hover:bg-blue-900/50"
                        type="button"
                        title={t('admin.ops.alertRules.title')}
                        onClick={($event: any) => emit('openAlertRules')}>
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"></path>
                        </svg>
                        <span className="hidden sm:inline">{t('admin.ops.alertRules.manage')}</span>
                      </button> : null}
                    {!props.fullscreen ? <button className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors hover:surface-hover surface-control surface-muted"
                        type="button"
                        title={t('admin.ops.settings.title')}
                        onClick={($event: any) => emit('openSettings')}>
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"></path>
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path>
                        </svg>
                        <span className="hidden sm:inline">{t('common.settings')}</span>
                      </button> : null}
                    {!props.fullscreen ? <button className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:surface-hover surface-control surface-muted"
                        type="button"
                        title={t('admin.ops.fullscreen.enter')}
                        onClick={($event: any) => emit('enterFullscreen')}>
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"></path>
                        </svg>
                      </button> : null}
                  </div>
                </div>
              </div>
              <div className={cls(props.workspace ? 'workspace-body' : 'contents')}>
                <div className={cls(props.workspace ? 'workspace-shell workspace-body workspace-scroll' : 'contents')}
                  id="ops-panel-overview"
                  data-testid="ops-panel-overview"
                  role="tabpanel"
                  aria-label={t('workspace.opsMonitoring')}
                  style={sty({ display: (props.showOverview) ? undefined : 'none' })}>
                  <div className={cls(props.workspace ? 'card workspace-shell flex flex-col gap-4 p-6' : 'contents')}>
                    {overview.value ? <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <div className="flex flex-col gap-3 lg:col-span-5">
                          <div className={cls(['glass-surface flex-1', props.fullscreen ? 'p-6' : 'p-3.5'])} data-testid="ops-overview-card">
                            <div className="grid h-full grid-cols-1 gap-4 md:grid-cols-[190px_1fr] md:items-center">
                              <div className="group relative flex cursor-pointer flex-col items-center justify-center rounded-lg py-1 transition-all hover:surface-hover md:border-r md:border-[var(--surface-edge)] md:pr-4"
                                data-testid="ops-health-card">
                                <div className="pointer-events-none absolute left-1/2 top-full z-50 mt-2 w-72 -translate-x-1/2 opacity-0 transition-opacity duration-200 group-hover:pointer-events-auto group-hover:opacity-100 md:left-full md:top-0 md:ml-2 md:mt-0 md:translate-x-0">
                                  <div className="surface-panel rounded-lg border border-[var(--surface-edge)] p-4">
                                    <h4 className="mb-3 flex items-center gap-2 border-b border-[var(--surface-edge)] pb-2 text-sm font-bold text-gray-900 dark:text-white">
                                      <Icon className="text-blue-500" name="brain" size="sm" />
                                      {" "}
                                      {t('admin.ops.diagnosis.title')}
                                    </h4>
                                    <div className="space-y-3">
                                      {vFor(diagnosisReport.value, (item, idx) => (<div className="flex gap-3" key={idx}>
                                          <div className="mt-0.5 shrink-0">
                                            {item.type === 'critical' ? <svg className="h-4 w-4 text-red-500" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd"
                                                  d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                                                  clipRule="evenodd"></path>
                                              </svg> : item.type === 'warning' ? <svg className="h-4 w-4 text-yellow-500" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd"
                                                  d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                                                  clipRule="evenodd"></path>
                                              </svg> : <svg className="h-4 w-4 text-blue-500" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd"
                                                  d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-3a1 1 0 100 2 1 1 0 000-2zm-1 3a1 1 0 012 0v4a1 1 0 11-2 0v-4z"
                                                  clipRule="evenodd"></path>
                                              </svg>}
                                          </div>
                                          <div className="flex-1">
                                            <div className="text-xs font-semibold text-gray-900 dark:text-white">{item.message}</div>
                                            <div className="mt-0.5 text-[11px] surface-muted">{item.impact}</div>
                                            {item.action ? <div className="mt-1 text-[11px] text-blue-600 dark:text-blue-400 flex items-center gap-1"><Icon name="lightbulb" size="xs" />{" "}{item.action}</div> : null}
                                          </div>
                                        </div>))}
                                    </div>
                                    <div className="mt-3 border-t border-[var(--surface-edge)] pt-2 text-[10px] surface-muted">{t('admin.ops.diagnosis.footer')}</div>
                                  </div>
                                </div>
                                <div className="relative flex items-center justify-center">
                                  <svg className="-rotate-90 transform" width={circleSize.value} height={circleSize.value}>
                                    <circle className="text-gray-200 dark:text-dark-700"
                                      cx={circleSize.value / 2}
                                      cy={circleSize.value / 2}
                                      r={radius.value}
                                      strokeWidth={strokeWidth.value}
                                      fill="transparent"
                                      stroke="currentColor"></circle>
                                    <circle className="transition-all duration-1000 ease-out"
                                      cx={circleSize.value / 2}
                                      cy={circleSize.value / 2}
                                      r={radius.value}
                                      strokeWidth={strokeWidth.value}
                                      fill="transparent"
                                      stroke={healthScoreColor.value}
                                      strokeLinecap="round"
                                      strokeDasharray={circumference.value}
                                      strokeDashoffset={dashOffset.value}></circle>
                                  </svg>
                                  <div className="absolute flex flex-col items-center">
                                    <span className={cls([props.fullscreen ? 'text-5xl' : 'text-3xl', 'font-black', healthScoreClass.value])}>{isSystemIdle.value ? t('admin.ops.idleStatus') : (overview.value.health_score ?? '--')}</span>
                                    <span className={cls([props.fullscreen ? 'text-xs' : 'text-[10px]', 'font-bold uppercase tracking-wider text-gray-400'])}>{t('admin.ops.health')}</span>
                                  </div>
                                </div>
                                {!props.fullscreen ? <div className="mt-2.5 text-center">
                                    <div className="flex items-center justify-center gap-1 text-xs font-medium surface-muted">{t('admin.ops.healthCondition')}{" "}<HelpTooltip content={t('admin.ops.healthHelp')} /></div>
                                    <div className={cls("mt-0.5 text-xs font-bold", healthScoreClass.value)}>
                                      {isSystemIdle.value
                                  ? t('admin.ops.idleStatus')
                                  : typeof overview.value.health_score === 'number' && overview.value.health_score >= 90
                                    ? t('admin.ops.healthyStatus')
                                    : t('admin.ops.riskyStatus')}
                                    </div>
                                  </div> : null}
                              </div>
                              <div className="flex h-full flex-col justify-center py-1">
                                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <div className="relative flex h-3 w-3 shrink-0">
                                      <span className="console-data-mark absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75"></span>
                                      <span className="console-data-mark relative inline-flex h-3 w-3 rounded-full bg-blue-500"></span>
                                    </div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.realtime.title')}</h3>
                                    {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.qps')} /> : null}
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {vFor(availableRealtimeWindows.value, (window) => (<button className={cls("rounded px-1.5 py-0.5 text-[9px] font-bold transition-colors sm:px-2 sm:text-[10px] surface-control", realtimeWindow.value === window
                                  ? 'bg-blue-500 text-white'
                                  : 'surface-field text-gray-600 hover:bg-gray-300 dark:text-gray-400 dark:hover:surface-hover')}
                                        type="button"
                                        onClick={($event: any) => realtimeWindow.value = window}
                                        key={window}>{window}</button>))}
                                  </div>
                                </div>
                                <div className={cls(props.fullscreen ? 'space-y-4' : 'space-y-2')}>
                                  <div>
                                    <div className={cls([props.fullscreen ? 'text-xs' : 'text-[10px]', 'font-bold uppercase text-gray-400'])}>{t('admin.ops.current')}</div>
                                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                                      <div className="flex items-baseline gap-1.5">
                                        <span className={cls([props.fullscreen ? 'text-4xl' : 'text-xl sm:text-2xl', 'font-black text-gray-900 dark:text-white'])}>{displayRealTimeQps.value.toFixed(1)}</span>
                                        <span className={cls([props.fullscreen ? 'text-sm' : 'text-xs', 'font-bold surface-muted'])}>QPS</span>
                                      </div>
                                      <div className="flex items-baseline gap-1.5">
                                        <span className={cls([props.fullscreen ? 'text-4xl' : 'text-xl sm:text-2xl', 'font-black text-gray-900 dark:text-white'])}>{displayRealTimeTps.value.toFixed(1)}</span>
                                        <span className={cls([props.fullscreen ? 'text-sm' : 'text-xs', 'font-bold surface-muted'])}>{t('admin.ops.tps')}</span>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 gap-3">
                                    <div>
                                      <div className={cls([props.fullscreen ? 'text-xs' : 'text-[10px]', 'font-bold uppercase text-gray-400'])}>{t('admin.ops.peak')}</div>
                                      <div className={cls([props.fullscreen ? 'text-base' : 'text-sm', 'mt-0.5 space-y-0.5 font-medium surface-muted'])}>
                                        <div className="flex items-baseline gap-1.5">
                                          <span className="font-black text-gray-900 dark:text-white">{realtimeQpsPeakLabel.value}</span>
                                          <span className="text-xs">QPS</span>
                                        </div>
                                        <div className="flex items-baseline gap-1.5">
                                          <span className="font-black text-gray-900 dark:text-white">{realtimeTpsPeakLabel.value}</span>
                                          <span className="text-xs">{t('admin.ops.tps')}</span>
                                        </div>
                                      </div>
                                    </div>
                                    <div>
                                      <div className={cls([props.fullscreen ? 'text-xs' : 'text-[10px]', 'font-bold uppercase text-gray-400'])}>{t('admin.ops.average')}</div>
                                      <div className={cls([props.fullscreen ? 'text-base' : 'text-sm', 'mt-0.5 space-y-0.5 font-medium surface-muted'])}>
                                        <div className="flex items-baseline gap-1.5">
                                          <span className="font-black text-gray-900 dark:text-white">{realtimeQpsAvgLabel.value}</span>
                                          <span className="text-xs">QPS</span>
                                        </div>
                                        <div className="flex items-baseline gap-1.5">
                                          <span className="font-black text-gray-900 dark:text-white">{realtimeTpsAvgLabel.value}</span>
                                          <span className="text-xs">{t('admin.ops.tps')}</span>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="h-6 w-full overflow-hidden opacity-50">
                                    <svg className="h-full w-full" viewBox="0 0 280 32" preserveAspectRatio="none">
                                      <path d="M0 16 Q 20 16, 40 16 T 80 16 T 120 10 T 160 22 T 200 16 T 240 16 T 280 16"
                                        fill="none"
                                        stroke="#3b82f6"
                                        strokeWidth="2"
                                        vectorEffect="non-scaling-stroke">
                                        <animate attributeName="d"
                                          dur="2s"
                                          repeatCount="indefinite"
                                          values={"M0 16 Q 20 16, 40 16 T 80 16 T 120 10 T 160 22 T 200 16 T 240 16 T 280 16;\n                                      M0 16 Q 20 16, 40 16 T 80 16 T 120 16 T 160 16 T 200 10 T 240 22 T 280 16;\n                                      M0 16 Q 20 16, 40 16 T 80 16 T 120 16 T 160 16 T 200 16 T 240 16 T 280 16"}
                                          keyTimes="0;0.5;1" />
                                      </path>
                                    </svg>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" data-testid="ops-system-health-grid">
                            <div className="surface-subcard min-w-0 p-2.5 tabular-nums">
                              <div className="flex items-center gap-1">
                                <div className="text-[10px] font-bold uppercase tracking-wider surface-muted">CPU</div>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.cpu')} /> : null}
                              </div>
                              <div className={cls("mt-0.5 text-base font-black", cpuPercentClass.value)}>{cpuPercentValue.value == null ? '-' : `${cpuPercentValue.value.toFixed(1)}%`}</div>
                              {!props.fullscreen ? <div className="mt-0.5 truncate text-[10px] surface-muted" title={`${t('common.warning')} 80% · ${t('common.critical')} 95%`}>{t('common.warning')}{" 80% · "}{t('common.critical')}{" 95% "}</div> : null}
                            </div>
                            <div className="surface-subcard min-w-0 p-2.5 tabular-nums">
                              <div className="flex items-center gap-1">
                                <div className="text-[10px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.memory')}</div>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.memory')} /> : null}
                              </div>
                              <div className={cls("mt-0.5 text-base font-black", memPercentClass.value)}>{memPercentValue.value == null ? '-' : `${memPercentValue.value.toFixed(1)}%`}</div>
                              {!props.fullscreen ? <div className="mt-0.5 truncate text-[10px] surface-muted"
                                  title={systemMetrics.value?.memory_used_mb == null || systemMetrics.value?.memory_total_mb == null ? '-' : `${formatMemorySizeMB(systemMetrics.value.memory_used_mb)} / ${formatMemorySizeMB(systemMetrics.value.memory_total_mb)}`}>
                                  {systemMetrics.value?.memory_used_mb == null || systemMetrics.value?.memory_total_mb == null
                              ? '-'
                              : `${formatMemorySizeMB(systemMetrics.value.memory_used_mb)} / ${formatMemorySizeMB(systemMetrics.value.memory_total_mb)}`}
                                </div> : null}
                            </div>
                            <div className="surface-subcard min-w-0 p-2.5 tabular-nums">
                              <div className="flex items-center gap-1">
                                <div className="text-[10px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.db')}</div>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.db')} /> : null}
                              </div>
                              <div className={cls("mt-0.5 text-base font-black", dbMiddleClass.value)}>{dbMiddleLabel.value}</div>
                              {!props.fullscreen ? <div className="mt-0.5 truncate text-[10px] surface-muted"
                                  title={`${t('admin.ops.conns')} ${dbConnOpenValue.value ?? '-'} / ${dbMaxOpenConnsValue.value ?? '-'} · ${t('admin.ops.active')} ${dbConnActiveValue.value ?? '-'} · ${t('admin.ops.idle')} ${dbConnIdleValue.value ?? '-'}${dbConnWaitingValue.value != null ? ` · ${t('admin.ops.waiting')} ${dbConnWaitingValue.value}` : ''}`}>
                                  {t('admin.ops.conns')}
                                  {" "}
                                  {dbConnOpenValue.value ?? '-'}
                                  {" / "}
                                  {dbMaxOpenConnsValue.value ?? '-'}
                                  {" · "}
                                  {t('admin.ops.active')}
                                  {" "}
                                  {dbConnActiveValue.value ?? '-'}
                                  {" · "}
                                  {t('admin.ops.idle')}
                                  {" "}
                                  {dbConnIdleValue.value ?? '-'}
                                  {" "}
                                  {dbConnWaitingValue.value != null ? <span>{" · "}{t('admin.ops.waiting')}{" "}{dbConnWaitingValue.value}</span> : null}
                                </div> : null}
                            </div>
                            <div className="surface-subcard min-w-0 p-2.5 tabular-nums">
                              <div className="flex items-center gap-1">
                                <div className="text-[10px] font-bold uppercase tracking-wider surface-muted">Redis</div>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.redis')} /> : null}
                              </div>
                              <div className={cls("mt-0.5 text-base font-black", redisMiddleClass.value)}>{redisMiddleLabel.value}</div>
                              {!props.fullscreen ? <div className="mt-0.5 truncate text-[10px] surface-muted"
                                  title={`${t('admin.ops.conns')} ${redisConnTotalValue.value ?? '-'} / ${redisPoolSizeValue.value ?? '-'}${redisConnActiveValue.value != null ? ` · ${t('admin.ops.active')} ${redisConnActiveValue.value}` : ''}${redisConnIdleValue.value != null ? ` · ${t('admin.ops.idle')} ${redisConnIdleValue.value}` : ''}`}>
                                  {t('admin.ops.conns')}
                                  {" "}
                                  {redisConnTotalValue.value ?? '-'}
                                  {" / "}
                                  {redisPoolSizeValue.value ?? '-'}
                                  {" "}
                                  {redisConnActiveValue.value != null ? <span>{" · "}{t('admin.ops.active')}{" "}{redisConnActiveValue.value}</span> : null}
                                  {redisConnIdleValue.value != null ? <span>{" · "}{t('admin.ops.idle')}{" "}{redisConnIdleValue.value}</span> : null}
                                </div> : null}
                            </div>
                            <div className="surface-subcard min-w-0 p-2.5 tabular-nums">
                              <div className="flex items-center gap-1">
                                <div className="text-[10px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.goroutines')}</div>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.goroutines')} /> : null}
                              </div>
                              <div className={cls("mt-0.5 text-base font-black", goroutineStatusClass.value)}>{goroutineStatusLabel.value}</div>
                              {!props.fullscreen ? <div className="mt-0.5 truncate text-[10px] surface-muted"
                                  title={`${t('admin.ops.current')} ${goroutineCountValue.value ?? '-'} · ${t('common.warning')} ${goroutinesWarnThreshold} · ${t('common.critical')} ${goroutinesCriticalThreshold}${systemMetrics.value?.concurrency_queue_depth != null ? ` · ${t('admin.ops.queue')} ${systemMetrics.value.concurrency_queue_depth}` : ''}`}>
                                  {t('admin.ops.current')}
                                  {" "}
                                  <span className="font-mono">{goroutineCountValue.value ?? '-'}</span>
                                  {" · "}
                                  {t('common.warning')}
                                  {" "}
                                  <span className="font-mono">{goroutinesWarnThreshold}</span>
                                  {" · "}
                                  {t('common.critical')}
                                  {" "}
                                  <span className="font-mono">{goroutinesCriticalThreshold}</span>
                                  {systemMetrics.value?.concurrency_queue_depth != null ? <span>
                                      {" · "}
                                      {t('admin.ops.queue')}
                                      {" "}
                                      <span className="font-mono">{systemMetrics.value.concurrency_queue_depth}</span>
                                    </span> : null}
                                </div> : null}
                            </div>
                            <div className="surface-subcard min-w-0 p-2.5 tabular-nums">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1">
                                  <div className="text-[10px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.jobs')}</div>
                                  {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.jobs')} /> : null}
                                </div>
                                {!props.fullscreen ? <button className="text-[10px] font-bold text-blue-500 hover:underline surface-control" type="button" onClick={openJobsDetails}>{t('admin.ops.requestDetails.details')}</button> : null}
                              </div>
                              <div className={cls("mt-0.5 text-base font-black", jobsStatusClass.value)}>{jobsStatusLabel.value}</div>
                              {!props.fullscreen ? <div className="mt-0.5 truncate text-[10px] surface-muted"
                                  title={`${t('common.total')} ${jobHeartbeats.value.length} · ${t('common.warning')} ${jobsWarnCount.value}`}>
                                  {t('common.total')}
                                  {" "}
                                  <span className="font-mono">{jobHeartbeats.value.length}</span>
                                  {" · "}
                                  {t('common.warning')}
                                  {" "}
                                  <span className="font-mono">{jobsWarnCount.value}</span>
                                </div> : null}
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:h-full lg:col-span-7 lg:grid-cols-3">
                          <div className="glass-surface p-4" style={{ order: "1" }}>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] font-bold uppercase surface-muted">{t('admin.ops.requestsTitle')}</span>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.totalRequests')} /> : null}
                              </div>
                              {!props.fullscreen ? <button className="text-[10px] font-bold text-blue-500 hover:underline surface-control"
                                  type="button"
                                  onClick={($event: any) => openDetails({ title: t('admin.ops.requestDetails.title') })}>{t('admin.ops.requestDetails.details')}</button> : null}
                            </div>
                            <div className="mt-2 space-y-2 text-xs">
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.requests')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{totalRequestsLabel.value}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.tokens')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{totalTokensLabel.value}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.avgQps')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{qpsAvgLabel.value}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.avgTps')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{tpsAvgLabel.value}</span>
                              </div>
                            </div>
                          </div>
                          <div className="glass-surface p-4" style={{ order: "2" }}>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-bold uppercase surface-muted">{t('admin.ops.sla')}</span>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.sla')} /> : null}
                                <span className={cls("console-data-mark h-1.5 w-1.5 rounded-full", getSLAThresholdLevel(slaPercent.value) === 'critical' ? 'bg-red-500' : getSLAThresholdLevel(slaPercent.value) === 'warning' ? 'bg-yellow-500' : 'bg-green-500')}></span>
                              </div>
                              {!props.fullscreen ? <button className="text-[10px] font-bold text-blue-500 hover:underline surface-control"
                                  type="button"
                                  onClick={($event: any) => openDetails({ title: t('admin.ops.requestDetails.title'), kind: 'error' })}>{t('admin.ops.requestDetails.details')}</button> : null}
                            </div>
                            <div className={cls("mt-2 text-3xl font-black", getThresholdColorClass(getSLAThresholdLevel(slaPercent.value)))}>{slaPercent.value == null ? '-' : `${slaPercent.value.toFixed(3)}%`}</div>
                            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-700">
                              <div className={cls("console-data-mark h-full transition-all", getSLAThresholdLevel(slaPercent.value) === 'critical' ? 'bg-red-500' : getSLAThresholdLevel(slaPercent.value) === 'warning' ? 'bg-yellow-500' : 'bg-green-500')}
                                style={sty({ width: `${Math.max((slaPercent.value ?? 0) - 90, 0) * 10}%` })}></div>
                            </div>
                            <div className="mt-3 text-xs">
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.exceptions')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">
                                  {formatNumber((overview.value.request_count_sla ?? 0) - (overview.value.success_count ?? 0))}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="glass-surface p-4" style={{ order: "4" }}>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] font-bold uppercase surface-muted">{t('admin.ops.latencyDuration')}</span>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.latency')} /> : null}
                              </div>
                              {!props.fullscreen ? <button className="text-[10px] font-bold text-blue-500 hover:underline surface-control"
                                  type="button"
                                  onClick={($event: any) => openDetails({ title: t('admin.ops.latencyDuration'), sort: 'duration_desc' })}>{t('admin.ops.requestDetails.details')}</button> : null}
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                              <div className="text-3xl font-black text-gray-900 dark:text-white">{durationP99Ms.value ?? '-'}</div>
                              <span className="text-xs font-bold surface-muted">ms (P99)</span>
                            </div>
                            <div className="mt-3 grid grid-cols-1 gap-x-3 gap-y-1 text-xs 2xl:grid-cols-2">
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">P95:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{durationP95Ms.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">P90:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{durationP90Ms.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">P50:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{durationP50Ms.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">Avg:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{durationAvgMs.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">Max:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{durationMaxMs.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                            </div>
                          </div>
                          <div className="glass-surface p-4" style={{ order: "5" }}>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] font-bold uppercase surface-muted">TTFT</span>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.ttft')} /> : null}
                              </div>
                              {!props.fullscreen ? <button className="text-[10px] font-bold text-blue-500 hover:underline surface-control"
                                  type="button"
                                  onClick={($event: any) => openDetails({ title: t('admin.ops.ttftLabel'), kind: 'success', sort: 'ttft_desc' })}>{t('admin.ops.requestDetails.details')}</button> : null}
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                              <div className={cls("text-3xl font-black", getThresholdColorClass(getTTFTThresholdLevel(ttftP99Ms.value)))}>{ttftP99Ms.value ?? '-'}</div>
                              <span className="text-xs font-bold surface-muted">ms (P99)</span>
                            </div>
                            <div className="mt-3 grid grid-cols-1 gap-x-3 gap-y-1 text-xs 2xl:grid-cols-2">
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">P95:</span>
                                <span className={cls("font-bold", getThresholdColorClass(getTTFTThresholdLevel(ttftP95Ms.value)))}>{ttftP95Ms.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">P90:</span>
                                <span className={cls("font-bold", getThresholdColorClass(getTTFTThresholdLevel(ttftP90Ms.value)))}>{ttftP90Ms.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">P50:</span>
                                <span className={cls("font-bold", getThresholdColorClass(getTTFTThresholdLevel(ttftP50Ms.value)))}>{ttftP50Ms.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">Avg:</span>
                                <span className={cls("font-bold", getThresholdColorClass(getTTFTThresholdLevel(ttftAvgMs.value)))}>{ttftAvgMs.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                              <div className="flex items-baseline gap-1 whitespace-nowrap">
                                <span className="surface-muted">Max:</span>
                                <span className={cls("font-bold", getThresholdColorClass(getTTFTThresholdLevel(ttftMaxMs.value)))}>{ttftMaxMs.value ?? '-'}</span>
                                <span className="surface-muted">ms</span>
                              </div>
                            </div>
                          </div>
                          <div className="glass-surface p-4" style={{ order: "3" }}>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] font-bold uppercase surface-muted">{t('admin.ops.requestErrors')}</span>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.errors')} /> : null}
                              </div>
                              {!props.fullscreen ? <button className="text-[10px] font-bold text-blue-500 hover:underline surface-control"
                                  type="button"
                                  onClick={($event: any) => openErrorDetails('request')}>{t('admin.ops.requestDetails.details')}</button> : null}
                            </div>
                            <div className={cls("mt-2 text-3xl font-black", getThresholdColorClass(getRequestErrorRateThresholdLevel(errorRatePercent.value)))}>{errorRatePercent.value == null ? '-' : `${errorRatePercent.value.toFixed(2)}%`}</div>
                            <div className="mt-3 space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.errorCount')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{formatNumber(overview.value.error_count_sla ?? 0)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.businessLimited')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{formatNumber(overview.value.business_limited_count ?? 0)}</span>
                              </div>
                            </div>
                          </div>
                          <div className="glass-surface p-4" style={{ order: "6" }}>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] font-bold uppercase surface-muted">{t('admin.ops.upstreamErrors')}</span>
                                {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.upstreamErrors')} /> : null}
                              </div>
                              {!props.fullscreen ? <button className="text-[10px] font-bold text-blue-500 hover:underline surface-control"
                                  type="button"
                                  onClick={($event: any) => openErrorDetails('upstream')}>{t('admin.ops.requestDetails.details')}</button> : null}
                            </div>
                            <div className={cls("mt-2 text-3xl font-black", getThresholdColorClass(getUpstreamErrorRateThresholdLevel(upstreamErrorRatePercent.value)))}>
                              {upstreamErrorRatePercent.value == null ? '-' : `${upstreamErrorRatePercent.value.toFixed(2)}%`}
                            </div>
                            <div className="mt-3 space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="surface-muted">{t('admin.ops.errorCountExcl429529')}:</span>
                                <span className="font-bold text-gray-900 dark:text-white">{formatNumber(overview.value.upstream_error_count_excl_429_529 ?? 0)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="surface-muted">429/529:</span>
                                <span className="font-bold text-gray-900 dark:text-white">
                                  {formatNumber((overview.value.upstream_429_count ?? 0) + (overview.value.upstream_529_count ?? 0))}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="glass-surface p-4" data-testid="output-tps-card" style={{ order: "7" }}>
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-bold uppercase surface-muted">{t('admin.ops.outputTps')}</span>
                              {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.outputTps')} /> : null}
                            </div>
                            <div className="mt-2 flex flex-wrap items-baseline gap-2">
                              <div className="text-3xl font-black text-gray-900 dark:text-white" data-testid="output-tps-p50">
                                {overview.value.output_tps?.p50 == null ? '—' : formatTpsNumber(overview.value.output_tps.p50)}
                              </div>
                              <span className="text-xs font-bold surface-muted">tok/s (P50)</span>
                            </div>
                            <div className="mt-3 grid grid-cols-1 gap-x-3 gap-y-1 text-xs 2xl:grid-cols-2">
                              {vFor(['p5', 'p10', 'avg'] as const, (metric) => (<div className="flex items-baseline gap-1 whitespace-nowrap" key={metric}>
                                  <span className="surface-muted">{metric === 'avg' ? 'Avg' : metric.toUpperCase()}:</span>
                                  <span className="font-bold text-gray-900 dark:text-white" data-testid={`output-tps-${metric}`}>
                                    {overview.value.output_tps?.[metric] == null ? '—' : formatTpsNumber(overview.value.output_tps[metric]!)}
                                  </span>
                                  <span className="surface-muted">tok/s</span>
                                </div>))}
                            </div>
                            <div className="mt-2 text-xs surface-muted" data-testid="output-tps-samples">
                              {t('admin.ops.outputTpsSamples', { count: overview.value.output_tps == null ? '—' : formatNumber(overview.value.output_tps.sample_count) })}
                            </div>
                          </div>
                        </div>
                      </div> : null}
                  </div>
                  {props.children}
                </div>
                {props.panels}
              </div>
              <BaseDialog open={showJobsDetails.value}
                title={t('admin.ops.jobs')}
                width="wide"
                onClose={($event: any) => showJobsDetails.value = false}>
                {!jobHeartbeats.value.length ? <div className="text-sm surface-muted">{t('admin.ops.noData')}</div> : <div className="space-y-3">
                    {vFor(jobHeartbeats.value, (hb) => (<div className="surface-subcard p-4 tabular-nums" key={hb.job_name}>
                        <div className="flex items-center justify-between gap-3">
                          <div className="truncate text-sm font-semibold text-gray-900 dark:text-white">{hb.job_name}</div>
                          <div className="flex items-center gap-3 text-xs surface-muted">
                            {hb.last_duration_ms != null ? <span className="font-mono">{hb.last_duration_ms}ms</span> : null}
                            <span>{formatTimeShort(hb.updated_at)}</span>
                          </div>
                        </div>
                        <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 surface-muted">
                          <div>
                            {t('admin.ops.lastSuccess')}
                            {" "}
                            <span className="font-mono">{formatTimeShort(hb.last_success_at)}</span>
                          </div>
                          <div>
                            {t('admin.ops.lastError')}
                            {" "}
                            <span className="font-mono">{formatTimeShort(hb.last_error_at)}</span>
                          </div>
                          <div>{t('admin.ops.result')}{" "}<span className="font-mono">{hb.last_result || '-'}</span></div>
                        </div>
                        {hb.last_error ? <div className="mt-3 rounded-lg bg-rose-50/[0.15] p-2 text-xs text-rose-700 dark:bg-rose-900/20 dark:text-rose-300">{hb.last_error}</div> : null}
                      </div>))}
                  </div>}
              </BaseDialog>
              <BaseDialog open={showCustomTimeRangeDialog.value}
                title={t('admin.ops.timeRange.custom')}
                width="narrow"
                onClose={handleCustomTimeRangeCancel}>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1 surface-muted">{t('admin.ops.customTimeRange.startTime')}</label>
                    <DateTimePicker className="w-full rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:text-white"
                      aria-label={t('admin.ops.customTimeRange.startTime')}
                      type="datetime-local"
                      value={customStartTimeInput.value}
                      onChange={(v: any) => { customStartTimeInput.value = v }} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 surface-muted">{t('admin.ops.customTimeRange.endTime')}</label>
                    <DateTimePicker className="w-full rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:text-white"
                      aria-label={t('admin.ops.customTimeRange.endTime')}
                      type="datetime-local"
                      value={customEndTimeInput.value}
                      onChange={(v: any) => { customEndTimeInput.value = v }} />
                  </div>
                  <div className="flex justify-end gap-3 pt-2">
                    <button className="rounded-lg px-4 py-2 text-sm font-medium hover:surface-hover surface-control surface-muted"
                      type="button"
                      onClick={handleCustomTimeRangeCancel}>{t('common.cancel')}</button>
                    <button className="rounded-lg bg-blue-500 px-4 py-2 text-sm font-medium text-white hover:bg-blue-600"
                      type="button"
                      onClick={handleCustomTimeRangeConfirm}>{t('common.confirm')}</button>
                  </div>
                </div>
              </BaseDialog>
            </div>
    </>
  )
}
