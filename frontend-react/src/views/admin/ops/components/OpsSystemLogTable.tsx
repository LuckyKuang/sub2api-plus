/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsSystemLogTable.vue
import { useSetup, ref, reactive, computed, watch, onMounted, useI18n, cls, sty, vFor, toNumber, chkChecked, chkNext, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useMediaQuery } from '@/lib/vueCompatServices'
import { opsAPI, type OpsRuntimeLogConfig, type OpsSystemLog, type OpsSystemLogSinkHealth } from '@/api/admin/ops'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import { Select } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props {
  platformFilter?: string
  refreshToken?: number

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsSystemLogTable(rawProps: Props) {
  const props = withDefaults(rawProps, {
  platformFilter: '',
  refreshToken: 0
})
  const $s = useSetup((props: Props) => {


    const appStore = useAppStore()
    const { t } = useI18n()

    // 与 DataTable 一致：< 768px 切换为卡片视图，避免宽表在移动端被截断。
    const isDesktopViewport = useMediaQuery('(min-width: 768px)')

    const loading = ref(false)
    const logs = ref<OpsSystemLog[]>([])
    const total = ref(0)
    const page = ref(1)
    const pageSize = ref(20)

    const health = ref<OpsSystemLogSinkHealth>({
      queue_depth: 0,
      queue_capacity: 0,
      dropped_count: 0,
      write_failed_count: 0,
      written_count: 0,
      avg_write_delay_ms: 0
    })

    const runtimeLoading = ref(false)
    const runtimeSaving = ref(false)
    const showRuntimeConfigDialog = ref(false)
    const showAdvancedFilters = ref(false)
    const runtimeConfig = reactive<OpsRuntimeLogConfig>({
      level: 'info',
      persist_access_logs: false,
      enable_sampling: false,
      sampling_initial: 100,
      sampling_thereafter: 100,
      caller: true,
      stacktrace_level: 'error',
      retention_days: 30
    })

    const filters = reactive({
      time_range: '1h' as '5m' | '30m' | '1h' | '6h' | '24h' | '7d' | '30d',
      start_time: '',
      end_time: '',
      host: '',
      level: '',
      component: '',
      request_id: '',
      client_request_id: '',
      user_id: '',
      api_key_id: '',
      account_id: '',
      platform: '',
      model: '',
      q: ''
    })

    const runtimeLevelOptions = [
      { value: 'debug', label: 'debug' },
      { value: 'info', label: 'info' },
      { value: 'warn', label: 'warn' },
      { value: 'error', label: 'error' }
    ]

    const stacktraceLevelOptions = [
      { value: 'none', label: 'none' },
      { value: 'error', label: 'error' },
      { value: 'fatal', label: 'fatal' }
    ]

    const timeRangeOptions = [
      { value: '5m', label: '5m' },
      { value: '30m', label: '30m' },
      { value: '1h', label: '1h' },
      { value: '6h', label: '6h' },
      { value: '24h', label: '24h' },
      { value: '7d', label: '7d' },
      { value: '30d', label: '30d' }
    ]

    const filterLevelOptions = computed(() => [
      { value: '', label: t('admin.ops.systemLogs.all') },
      { value: 'debug', label: 'debug' },
      { value: 'info', label: 'info' },
      { value: 'warn', label: 'warn' },
      { value: 'error', label: 'error' }
    ])

    const levelBadgeClass = (level: string) => {
      const v = String(level || '').toLowerCase()
      if (v === 'error' || v === 'fatal') return 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
      if (v === 'warn' || v === 'warning') return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
      if (v === 'debug') return 'border border-[var(--surface-edge)] text-slate-700 dark:text-slate-300'
      return 'bg-blue-100/[0.15] text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
    }

    const formatTime = (value: string) => {
      if (!value) return '-'
      const d = new Date(value)
      if (Number.isNaN(d.getTime())) return value
      return d.toLocaleString()
    }

    const getExtraString = (extra: Record<string, any> | undefined, key: string) => {
      if (!extra) return ''
      const v = extra[key]
      if (v == null) return ''
      if (typeof v === 'string') return v.trim()
      if (typeof v === 'number' || typeof v === 'boolean') return String(v)
      return ''
    }

    const formatSystemLogDetail = (row: OpsSystemLog) => {
      const parts: string[] = []
      const msg = String(row.message || '').trim()
      if (msg) parts.push(msg)

      const extra = row.extra || {}
      const statusCode = getExtraString(extra, 'status_code')
      const latencyMs = getExtraString(extra, 'latency_ms')
      const method = getExtraString(extra, 'method')
      const path = getExtraString(extra, 'path')
      const clientIP = getExtraString(extra, 'client_ip')
      const protocol = getExtraString(extra, 'protocol')

      const accessParts: string[] = []
      if (statusCode) accessParts.push(`status=${statusCode}`)
      if (latencyMs) accessParts.push(`latency_ms=${latencyMs}`)
      if (method) accessParts.push(`method=${method}`)
      if (path) accessParts.push(`path=${path}`)
      if (clientIP) accessParts.push(`ip=${clientIP}`)
      if (protocol) accessParts.push(`proto=${protocol}`)
      if (accessParts.length > 0) parts.push(accessParts.join(' '))

      const corrParts: string[] = []
      if (row.request_id) corrParts.push(`req=${row.request_id}`)
      if (row.client_request_id) corrParts.push(`client_req=${row.client_request_id}`)
      if (row.user_id != null) corrParts.push(`user=${row.user_id}`)
      if (row.api_key_id != null) corrParts.push(`key=${row.api_key_id}`)
      if (row.account_id != null) corrParts.push(`acc=${row.account_id}`)
      if (row.platform) corrParts.push(`platform=${row.platform}`)
      if (row.model) corrParts.push(`model=${row.model}`)
      if (corrParts.length > 0) parts.push(corrParts.join(' '))

      const errors = getExtraString(extra, 'errors')
      if (errors) parts.push(`errors=${errors}`)
      const err = getExtraString(extra, 'err') || getExtraString(extra, 'error')
      if (err) parts.push(`error=${err}`)

      // 用空格拼接，交给 CSS 自动换行，尽量“填满再换行”。
      return parts.join('  ')
    }

    const toRFC3339 = (value: string) => {
      if (!value) return undefined
      const d = new Date(value)
      if (Number.isNaN(d.getTime())) return undefined
      return d.toISOString()
    }

    const buildQuery = () => {
      const query: Record<string, any> = {
        page: page.value,
        page_size: pageSize.value,
        time_range: filters.time_range
      }

      if (filters.time_range === '30d') {
        query.time_range = '30d'
      }
      if (filters.start_time) query.start_time = toRFC3339(filters.start_time)
      if (filters.end_time) query.end_time = toRFC3339(filters.end_time)
      if (filters.host.trim()) query.host = filters.host.trim()
      if (filters.level.trim()) query.level = filters.level.trim()
      if (filters.component.trim()) query.component = filters.component.trim()
      if (filters.request_id.trim()) query.request_id = filters.request_id.trim()
      if (filters.client_request_id.trim()) query.client_request_id = filters.client_request_id.trim()
      if (filters.user_id.trim()) {
        const v = Number.parseInt(filters.user_id.trim(), 10)
        if (Number.isFinite(v) && v > 0) query.user_id = v
      }
      if (filters.api_key_id.trim()) {
        const v = Number.parseInt(filters.api_key_id.trim(), 10)
        if (Number.isFinite(v) && v > 0) query.api_key_id = v
      }
      if (filters.account_id.trim()) {
        const v = Number.parseInt(filters.account_id.trim(), 10)
        if (Number.isFinite(v) && v > 0) query.account_id = v
      }
      if (filters.platform.trim()) query.platform = filters.platform.trim()
      if (filters.model.trim()) query.model = filters.model.trim()
      if (filters.q.trim()) query.q = filters.q.trim()
      return query
    }

    const fetchLogs = async () => {
      loading.value = true
      try {
        const res = await opsAPI.listSystemLogs(buildQuery())
        logs.value = res.items || []
        total.value = res.total || 0
      } catch (err: any) {
        console.error('[OpsSystemLogTable] Failed to fetch logs', err)
        appStore.showError(err?.response?.data?.detail || t('admin.ops.systemLogs.loadFailed'))
      } finally {
        loading.value = false
      }
    }

    const fetchHealth = async () => {
      try {
        health.value = await opsAPI.getSystemLogSinkHealth()
      } catch {
        // 忽略健康数据读取失败，不影响主流程。
      }
    }

    const loadRuntimeConfig = async () => {
      runtimeLoading.value = true
      try {
        const cfg = await opsAPI.getRuntimeLogConfig()
        runtimeConfig.level = cfg.level
        runtimeConfig.persist_access_logs = cfg.persist_access_logs
        runtimeConfig.enable_sampling = cfg.enable_sampling
        runtimeConfig.sampling_initial = cfg.sampling_initial
        runtimeConfig.sampling_thereafter = cfg.sampling_thereafter
        runtimeConfig.caller = cfg.caller
        runtimeConfig.stacktrace_level = cfg.stacktrace_level
        runtimeConfig.retention_days = cfg.retention_days
      } catch (err: any) {
        console.error('[OpsSystemLogTable] Failed to load runtime log config', err)
      } finally {
        runtimeLoading.value = false
      }
    }

    const saveRuntimeConfig = async () => {
      runtimeSaving.value = true
      try {
        const saved = await opsAPI.updateRuntimeLogConfig({ ...runtimeConfig })
        runtimeConfig.level = saved.level
        runtimeConfig.persist_access_logs = saved.persist_access_logs
        runtimeConfig.enable_sampling = saved.enable_sampling
        runtimeConfig.sampling_initial = saved.sampling_initial
        runtimeConfig.sampling_thereafter = saved.sampling_thereafter
        runtimeConfig.caller = saved.caller
        runtimeConfig.stacktrace_level = saved.stacktrace_level
        runtimeConfig.retention_days = saved.retention_days
        appStore.showSuccess(t('admin.ops.systemLogs.runtimeConfigActive'))
      } catch (err: any) {
        console.error('[OpsSystemLogTable] Failed to save runtime log config', err)
        appStore.showError(err?.response?.data?.detail || t('admin.ops.systemLogs.runtimeConfigSaveFailed'))
      } finally {
        runtimeSaving.value = false
      }
    }

    const resetRuntimeConfig = async () => {
      const ok = window.confirm(t('admin.ops.systemLogs.resetRuntimeConfigConfirm'))
      if (!ok) return

      runtimeSaving.value = true
      try {
        const saved = await opsAPI.resetRuntimeLogConfig()
        runtimeConfig.level = saved.level
        runtimeConfig.persist_access_logs = saved.persist_access_logs
        runtimeConfig.enable_sampling = saved.enable_sampling
        runtimeConfig.sampling_initial = saved.sampling_initial
        runtimeConfig.sampling_thereafter = saved.sampling_thereafter
        runtimeConfig.caller = saved.caller
        runtimeConfig.stacktrace_level = saved.stacktrace_level
        runtimeConfig.retention_days = saved.retention_days
        appStore.showSuccess(t('admin.ops.systemLogs.runtimeConfigReset'))
        await fetchHealth()
      } catch (err: any) {
        console.error('[OpsSystemLogTable] Failed to reset runtime log config', err)
        appStore.showError(err?.response?.data?.detail || t('admin.ops.systemLogs.runtimeConfigResetFailed'))
      } finally {
        runtimeSaving.value = false
      }
    }

    const cleanupCurrentFilter = async () => {
      const ok = window.confirm(t('admin.ops.systemLogs.cleanupConfirm'))
      if (!ok) return
      try {
        const payload = {
          start_time: toRFC3339(filters.start_time),
          end_time: toRFC3339(filters.end_time),
          host: filters.host.trim() || undefined,
          level: filters.level.trim() || undefined,
          component: filters.component.trim() || undefined,
          request_id: filters.request_id.trim() || undefined,
          client_request_id: filters.client_request_id.trim() || undefined,
          user_id: filters.user_id.trim() ? Number.parseInt(filters.user_id.trim(), 10) : undefined,
          api_key_id: filters.api_key_id.trim() ? Number.parseInt(filters.api_key_id.trim(), 10) : undefined,
          account_id: filters.account_id.trim() ? Number.parseInt(filters.account_id.trim(), 10) : undefined,
          platform: filters.platform.trim() || undefined,
          model: filters.model.trim() || undefined,
          q: filters.q.trim() || undefined
        }
        const res = await opsAPI.cleanupSystemLogs(payload)
        appStore.showSuccess(t('admin.ops.systemLogs.cleanupSuccess', { count: res.deleted || 0 }))
        page.value = 1
        await Promise.all([fetchLogs(), fetchHealth()])
      } catch (err: any) {
        console.error('[OpsSystemLogTable] Failed to cleanup logs', err)
        appStore.showError(
          extractApiErrorMessage(err, t('admin.ops.systemLogs.cleanupFailed'), {
            OPS_SYSTEM_LOG_CLEANUP_FILTER_REQUIRED: t('admin.ops.systemLogs.cleanupFilterRequired')
          })
        )
      }
    }

    const resetFilters = () => {
      filters.time_range = '1h'
      filters.start_time = ''
      filters.end_time = ''
      filters.host = ''
      filters.level = ''
      filters.component = ''
      filters.request_id = ''
      filters.client_request_id = ''
      filters.user_id = ''
      filters.api_key_id = ''
      filters.account_id = ''
      filters.platform = props.platformFilter || ''
      filters.model = ''
      filters.q = ''
      page.value = 1
      fetchLogs()
    }

    watch(() => props.platformFilter, (v) => {
      if (v && !filters.platform) {
        filters.platform = v
        page.value = 1
        fetchLogs()
      }
    })

    watch(() => props.refreshToken, () => {
      fetchLogs()
      fetchHealth()
    })

    const onPageChange = (next: number) => {
      page.value = next
      fetchLogs()
    }

    const onPageSizeChange = (next: number) => {
      pageSize.value = next
      page.value = 1
      fetchLogs()
    }

    const applyFilters = () => {
      page.value = 1
      fetchLogs()
    }

    const hasData = computed(() => logs.value.length > 0)

    const activeAdvancedFilterCount = computed(() => {
      const keys = [
        filters.start_time,
        filters.end_time,
        filters.host,
        filters.platform,
        filters.model,
        filters.request_id,
        filters.client_request_id,
        filters.user_id,
        filters.api_key_id,
        filters.account_id
      ]
      return keys.filter((value) => String(value ?? '').trim() !== '').length
    })

    onMounted(async () => {
      if (props.platformFilter) {
        filters.platform = props.platformFilter
      }
      await Promise.all([fetchLogs(), fetchHealth(), loadRuntimeConfig()])
    })

    return { t, timeRangeOptions, filters, applyFilters, resetFilters, cleanupCurrentFilter, fetchHealth, levelBadgeClass, formatTime, formatSystemLogDetail, isDesktopViewport, onPageChange, onPageSizeChange, resetRuntimeConfig, saveRuntimeConfig, runtimeLevelOptions, runtimeConfig, stacktraceLevelOptions, health, filterLevelOptions, showAdvancedFilters, activeAdvancedFilterCount, showRuntimeConfigDialog, loading, hasData, logs, total, page, pageSize, runtimeSaving, runtimeLoading }
  }, props)
  const { t, timeRangeOptions, filters, applyFilters, resetFilters, cleanupCurrentFilter, fetchHealth, levelBadgeClass, formatTime, formatSystemLogDetail, isDesktopViewport, onPageChange, onPageSizeChange, resetRuntimeConfig, saveRuntimeConfig, runtimeLevelOptions, runtimeConfig, stacktraceLevelOptions, health, filterLevelOptions, showAdvancedFilters, activeAdvancedFilterCount, showRuntimeConfigDialog, loading, hasData, logs, total, page, pageSize, runtimeSaving, runtimeLoading } = $s
  return (
    <>
      <section className={cls("glass-surface border p-4", props.className)}>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('admin.ops.systemLogs.title')}</h3>
                  <p className="mt-1 text-xs surface-muted">{t('admin.ops.systemLogs.description')}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 text-xs tabular-nums">
                  <span className="rounded-md border border-[var(--surface-edge)] px-2 py-1 surface-muted">
                    {t('admin.ops.systemLogs.queue')}
                    {" "}
                    {health.value.queue_depth}
                    /
                    {health.value.queue_capacity}
                  </span>
                  <span className="rounded-md border border-[var(--surface-edge)] px-2 py-1 surface-muted">{t('admin.ops.systemLogs.written')}{" "}{health.value.written_count}</span>
                  <span className="rounded-md bg-amber-100/[0.15] px-2 py-1 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{t('admin.ops.systemLogs.dropped')}{" "}{health.value.dropped_count}</span>
                  <span className="rounded-md bg-red-100/[0.15] px-2 py-1 text-red-700 dark:bg-red-900/30 dark:text-red-300">{t('admin.ops.systemLogs.failed')}{" "}{health.value.write_failed_count}</span>
                </div>
              </div>
              {health.value.last_error ? <p className="mb-3 text-xs text-red-600 dark:text-red-400">{t('admin.ops.systemLogs.latestWriteError')}{" "}{health.value.last_error}</p> : null}
              <div className="mb-3 flex flex-wrap items-end gap-2.5" data-testid="ops-system-logs-main-filters">
                <label className="w-full text-xs surface-muted sm:w-[110px]">
                  {t('admin.ops.systemLogs.timeRange')}
                  {" "}
                  <Select className="mt-1" options={timeRangeOptions} value={filters.time_range} onChange={(v: any) => { filters.time_range = v }} />
                </label>
                <label className="w-full text-xs surface-muted sm:w-[116px]">
                  {t('admin.ops.systemLogs.level')}
                  {" "}
                  <Select className="mt-1" options={filterLevelOptions.value} value={filters.level} onChange={(v: any) => { filters.level = v }} />
                </label>
                <label className="w-full text-xs surface-muted sm:w-[152px]">
                  {t('admin.ops.systemLogs.component')}
                  {" "}
                  <input className="input mt-1"
                    type="text"
                    placeholder={t('admin.ops.systemLogs.componentPlaceholder')}
                    value={filters.component ?? ''}
                    onChange={($event: any) => { filters.component = $event.target.value }} />
                </label>
                <label className="w-full text-xs surface-muted sm:w-[180px]">
                  {t('admin.ops.systemLogs.keyword')}
                  {" "}
                  <input className="input mt-1"
                    type="text"
                    placeholder={t('admin.ops.systemLogs.keywordPlaceholder')}
                    value={filters.q ?? ''}
                    onChange={($event: any) => { filters.q = $event.target.value }} />
                </label>
                <button className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                  type="button"
                  data-testid="ops-system-logs-advanced-toggle"
                  aria-expanded={showAdvancedFilters.value}
                  onClick={($event: any) => showAdvancedFilters.value = !showAdvancedFilters.value}>
                  <span>{t('admin.ops.systemLogs.advancedFilters')}</span>
                  {activeAdvancedFilterCount.value > 0 ? <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-blue-600 dark:text-blue-300"
                      data-testid="ops-system-logs-advanced-count">{activeAdvancedFilterCount.value}</span> : null}
                </button>
                <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  <button className="btn btn-primary btn-sm" type="button" onClick={applyFilters}>{t('admin.ops.systemLogs.search')}</button>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={resetFilters}>{t('common.reset')}</button>
                  <button className="btn btn-danger btn-sm" type="button" onClick={cleanupCurrentFilter}>{t('admin.ops.systemLogs.cleanCurrentFilters')}</button>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={fetchHealth}>{t('admin.ops.systemLogs.refreshHealth')}</button>
                  <button className="btn btn-secondary btn-sm"
                    type="button"
                    data-testid="ops-system-logs-runtime-config-btn"
                    onClick={($event: any) => showRuntimeConfigDialog.value = true}>{t('admin.ops.systemLogs.runtimeConfigBtn')}</button>
                </div>
              </div>
              <div className="surface-subcard mb-4 p-3"
                data-testid="ops-system-logs-advanced-panel"
                style={sty({ display: (showAdvancedFilters.value) ? undefined : 'none' })}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.startTime')}
                    {" "}
                    <DateTimePicker className="input mt-1"
                      aria-label={t('admin.ops.systemLogs.startTime')}
                      type="datetime-local"
                      value={filters.start_time}
                      onChange={(v: any) => { filters.start_time = v }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.endTime')}
                    {" "}
                    <DateTimePicker className="input mt-1"
                      aria-label={t('admin.ops.systemLogs.endTime')}
                      type="datetime-local"
                      value={filters.end_time}
                      onChange={(v: any) => { filters.end_time = v }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.host')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.host ?? ''}
                      onChange={($event: any) => { filters.host = $event.target.value }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.platform')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.platform ?? ''}
                      onChange={($event: any) => { filters.platform = $event.target.value }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.model')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.model ?? ''}
                      onChange={($event: any) => { filters.model = $event.target.value }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" request_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.request_id ?? ''}
                      onChange={($event: any) => { filters.request_id = $event.target.value }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" client_request_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.client_request_id ?? ''}
                      onChange={($event: any) => { filters.client_request_id = $event.target.value }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" user_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.user_id ?? ''}
                      onChange={($event: any) => { filters.user_id = $event.target.value }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.keyId')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.api_key_id ?? ''}
                      onChange={($event: any) => { filters.api_key_id = $event.target.value }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" account_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.account_id ?? ''}
                      onChange={($event: any) => { filters.account_id = $event.target.value }} />
                  </label>
                </div>
              </div>
              <div className="workspace-shell overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                {loading.value ? <div className="px-4 py-8 text-center text-sm surface-muted">{t('common.loading')}</div> : !hasData.value ? <div className="px-4 py-8 text-center text-sm surface-muted">{t('admin.ops.systemLogs.empty')}</div> : !isDesktopViewport ? <div className="divide-y divide-[var(--surface-edge)]">
                    {vFor(logs.value, (row) => (<div className="space-y-1.5 p-3" key={row.id}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={cls("inline-flex rounded-md px-2 py-0.5 text-xs font-semibold", levelBadgeClass(row.level))}>{row.level}</span>
                          <span className="text-xs tabular-nums surface-muted">{formatTime(row.created_at)}</span>
                        </div>
                        {row.host ? <div className="truncate text-xs surface-muted" title={row.host}>{row.host}</div> : null}
                        <div className="whitespace-normal break-all text-xs surface-muted">{formatSystemLogDetail(row)}</div>
                      </div>))}
                  </div> : <div className="record-table-scroll table-container overflow-auto">
                    <table className="record-table min-w-full table-fixed divide-y divide-[var(--surface-edge)]">
                      <thead className="sticky top-0 z-10">
                        <tr>
                          <th className="w-[170px] px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.time')}</th>
                          <th className="w-[160px] px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.host')}</th>
                          <th className="w-[80px] px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.level')}</th>
                          <th className="px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.logDetails')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {vFor(logs.value, (row) => (<tr className="align-top" key={row.id}>
                            <td className="px-3 py-2 text-xs surface-muted">{formatTime(row.created_at)}</td>
                            <td className="px-3 py-2 text-xs surface-muted"><span className="block truncate" title={row.host || '-'}>{row.host || '-'}</span></td>
                            <td className="px-3 py-2 text-xs">
                              <span className={cls("inline-flex rounded-md px-2 py-0.5 font-semibold", levelBadgeClass(row.level))}>{row.level}</span>
                            </td>
                            <td className="px-3 py-2 text-xs whitespace-normal break-all surface-muted">{formatSystemLogDetail(row)}</td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>}
                <Pagination total={total.value}
                  page={page.value}
                  pageSize={pageSize.value}
                  onPageChange={onPageChange}
                  onUpdatePageSize={onPageSizeChange} />
              </div>
              <BaseDialog open={showRuntimeConfigDialog.value}
                title={t('admin.ops.systemLogs.runtimeConfig')}
                width="wide"
                onClose={($event: any) => showRuntimeConfigDialog.value = false}
                footer={<Fragment><div className="flex flex-wrap items-center justify-end gap-2">
                    <button className="btn btn-secondary btn-sm" type="button" disabled={runtimeSaving.value} onClick={resetRuntimeConfig}>{t('admin.ops.systemLogs.resetDefaults')}</button>
                    <button className="btn btn-primary btn-sm" type="button" disabled={runtimeSaving.value} onClick={saveRuntimeConfig}>{runtimeSaving.value ? t('common.saving') : t('admin.ops.systemLogs.saveAndApply')}</button>
                  </div></Fragment>}>
                <div className="space-y-4" data-testid="ops-system-logs-runtime-config-form">
                  {runtimeLoading.value ? <div className="text-xs surface-muted">{t('common.loading')}</div> : null}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.level')}
                      {" "}
                      <Select className="mt-1"
                        options={runtimeLevelOptions}
                        value={runtimeConfig.level}
                        onChange={(v: any) => { runtimeConfig.level = v }} />
                    </label>
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.stacktraceThreshold')}
                      {" "}
                      <Select className="mt-1"
                        options={stacktraceLevelOptions}
                        value={runtimeConfig.stacktrace_level}
                        onChange={(v: any) => { runtimeConfig.stacktrace_level = v }} />
                    </label>
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.samplingInitial')}
                      {" "}
                      <input className="input mt-1"
                        type="number"
                        min="1"
                        value={runtimeConfig.sampling_initial ?? ''}
                        onChange={($event: any) => { runtimeConfig.sampling_initial = toNumber($event.target.value) }} />
                    </label>
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.samplingThereafter')}
                      {" "}
                      <input className="input mt-1"
                        type="number"
                        min="1"
                        value={runtimeConfig.sampling_thereafter ?? ''}
                        onChange={($event: any) => { runtimeConfig.sampling_thereafter = toNumber($event.target.value) }} />
                    </label>
                    <label className="text-xs surface-muted sm:col-span-2">
                      {t('admin.ops.systemLogs.retentionDays')}
                      {" "}
                      <input className="input mt-1"
                        type="number"
                        min="1"
                        max="3650"
                        value={runtimeConfig.retention_days ?? ''}
                        onChange={($event: any) => { runtimeConfig.retention_days = toNumber($event.target.value) }} />
                      <span className="mt-1 block text-[11px] surface-muted">{t('admin.ops.systemLogs.retentionDaysHint')}</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--surface-edge)] pt-3">
                    <label className="inline-flex items-center gap-2 text-xs surface-muted">
                      <input type="checkbox"
                        checked={chkChecked(runtimeConfig.caller, undefined, undefined)}
                        onChange={($event: any) => { runtimeConfig.caller = chkNext(runtimeConfig.caller, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('admin.ops.systemLogs.caller')}
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs surface-muted">
                      <input type="checkbox"
                        checked={chkChecked(runtimeConfig.enable_sampling, undefined, undefined)}
                        onChange={($event: any) => { runtimeConfig.enable_sampling = chkNext(runtimeConfig.enable_sampling, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('admin.ops.systemLogs.sampling')}
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs surface-muted">
                      <input type="checkbox"
                        checked={chkChecked(runtimeConfig.persist_access_logs, undefined, undefined)}
                        onChange={($event: any) => { runtimeConfig.persist_access_logs = chkNext(runtimeConfig.persist_access_logs, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('admin.ops.systemLogs.persistAccessLogs')}
                    </label>
                  </div>
                  <p className="text-xs surface-muted">{t('admin.ops.systemLogs.persistAccessLogsHint')}</p>
                  {health.value.last_error ? <p className="text-xs text-red-600 dark:text-red-400">{t('admin.ops.systemLogs.latestWriteError')}{" "}{health.value.last_error}</p> : null}
                </div>
              </BaseDialog>
            </section>
    </>
  )
}
