import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import channelMonitorAPI, { type ChannelMonitor, type CheckResult, type Provider } from '@/api/admin/channelMonitor'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { Pagination as RecordPagination } from '@/components/common/Pagination'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { Toggle } from '@/components/common/Toggle'
import { Icon } from '@/components/common/Icon'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { ConfirmDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import { useAdminQuery, usePageState } from './hooks'
import { useAppStore } from '@/stores/app'
import { useChannelMonitorFormat } from '@/hooks/useChannelMonitorFormat'
import { isChannelMonitorActiveProbeEnabled } from '@/utils/featureFlags'
import { extractApiErrorMessage, extractApiErrorCode } from '@/utils/apiError'
import MonitorPrimaryModelCell from '@/components/admin/monitor/MonitorPrimaryModelCell'
import MonitorActionsCell from '@/components/admin/monitor/MonitorActionsCell'
import MonitorRunResultDialog from '@/components/admin/monitor/MonitorRunResultDialog'
import MonitorFormDialog from '@/components/admin/monitor/MonitorFormDialog'
import MonitorTemplateManagerDialog from '@/components/admin/monitor/MonitorTemplateManagerDialog'
import './legacyMonitor.css'

const providers: Provider[] = ['openai', 'anthropic', 'gemini', 'grok', 'antigravity', 'kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'ollama_cloud']

export default function LegacyMonitorList() {
  const { t } = useTranslation()
  const pagination = usePageState()
  const { providerLabel, providerBadgeClass, checkModeLabel, checkModeBadgeClass, formatLatency, formatAvailability } = useChannelMonitorFormat()
  const activeProbesEnabled = isChannelMonitorActiveProbeEnabled()
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [provider, setProvider] = useState('')
  const [enabled, setEnabled] = useState('')
  const [runningId, setRunningId] = useState<number | null>(null)
  const [duplicatingIds, setDuplicatingIds] = useState<Set<number>>(() => new Set())
  const duplicatingRef = useRef<Set<number>>(new Set())
  const [deleting, setDeleting] = useState<ChannelMonitor | null>(null)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showRunResult, setShowRunResult] = useState(false)
  const [runResults, setRunResults] = useState<CheckResult[]>([])
  const [showDialog, setShowDialog] = useState(false)
  const [editing, setEditing] = useState<ChannelMonitor | null>(null)
  const [showTemplateManager, setShowTemplateManager] = useState(false)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  const monitors = useAdminQuery(['admin-monitors-legacy', pagination.page, pagination.pageSize, appliedSearch, provider, enabled], signal => channelMonitorAPI.list({
    page: pagination.page, page_size: pagination.pageSize, search: appliedSearch || undefined,
    provider: (provider || undefined) as Provider | undefined, enabled: enabled === '' ? undefined : enabled === 'true',
  }, { signal }))
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => { setAppliedSearch(searchInput.trim()); pagination.setPagination(1, pagination.pageSize) }, 300)
    return () => { if (searchTimer.current) clearTimeout(searchTimer.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput])
  useEffect(() => () => { if (searchTimer.current) clearTimeout(searchTimer.current) }, [])
  useEffect(() => {
    if (monitors.isError) useAppStore.getState().showError(extractApiErrorMessage(monitors.error, t('common.error')))
  }, [monitors.isError, monitors.error, t])
  const reload = () => { void monitors.refetch() }
  const toggleEnabled = async (row: ChannelMonitor) => {
    try {
      await channelMonitorAPI.update(row.id, { enabled: !row.enabled })
      reload()
    } catch (err) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    }
  }
  const handleRunNow = async (row: ChannelMonitor) => {
    if (!activeProbesEnabled) { useAppStore.getState().showError(t('admin.channelMonitor.probesDisabledHint')); return }
    if (runningId != null) return
    setRunningId(row.id)
    try {
      const res = await channelMonitorAPI.runNow(row.id)
      setRunResults(res.results || [])
      setShowRunResult(true)
      useAppStore.getState().showSuccess(t('admin.channelMonitor.runSuccess'))
      reload()
    } catch (err) {
      useAppStore.getState().showError(extractApiErrorCode(err) === 'CHANNEL_MONITOR_OUTSIDE_WINDOW'
        ? t('admin.channelMonitor.outsideWindow')
        : extractApiErrorMessage(err, t('admin.channelMonitor.runFailed')))
    } finally { setRunningId(null) }
  }
  const handleDuplicate = async (row: ChannelMonitor) => {
    if (row.api_key_decrypt_failed) { useAppStore.getState().showError(t('admin.channelMonitor.duplicateKeyUnavailable')); return }
    if (duplicatingRef.current.has(row.id)) return
    duplicatingRef.current.add(row.id)
    setDuplicatingIds(new Set(duplicatingRef.current))
    try {
      const duplicate = await channelMonitorAPI.duplicate(row.id)
      useAppStore.getState().showSuccess(t('admin.channelMonitor.duplicateSuccess', { name: duplicate.name }))
      reload()
    } catch (err) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.channelMonitor.duplicateFailed')))
    } finally {
      duplicatingRef.current.delete(row.id)
      setDuplicatingIds(new Set(duplicatingRef.current))
    }
  }
  const handleDelete = (row: ChannelMonitor) => { setDeleting(row); setShowDeleteDialog(true) }
  const confirmDelete = async () => {
    if (!deleting) return
    try {
      await channelMonitorAPI.del(deleting.id)
      useAppStore.getState().showSuccess(t('admin.channelMonitor.deleteSuccess'))
      setShowDeleteDialog(false); setDeleting(null); reload()
    } catch (err) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    }
  }
  const rows = monitors.data?.items ?? []
  const monitorTimezone = monitors.data?.timezone
  const systemTime = (() => {
    if (!monitorTimezone) return undefined
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: monitorTimezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
    } catch {
      // Older browsers may lack this time zone. The server still enforces the window.
      return undefined
    }
  })()
  const columns: DataColumn<ChannelMonitor>[] = [
    { key: 'name', label: t('admin.channelMonitor.columns.name'), render: row => <div className="flex items-center gap-1.5">
      <span className="font-medium text-gray-900 dark:text-white">{row.name}</span>
      {row.api_key_decrypt_failed && <HelpTooltip content={t('admin.channelMonitor.apiKeyDecryptFailed')}><Icon name="exclamationTriangle" size="sm" className="text-red-500" /></HelpTooltip>}
      {row.daily_window && <div className="mt-1 text-xs tabular-nums surface-muted">{row.daily_window} {monitorTimezone}</div>}
    </div> },
    { key: 'provider', label: t('admin.channelMonitor.columns.provider'), render: row => <>
      <span className={'badge ' + providerBadgeClass(row.provider)}>{providerLabel(row.provider)}</span>
      <span className={'badge ml-1 ' + checkModeBadgeClass(row.check_mode)}>{checkModeLabel(row.check_mode)}</span>
    </> },
    { key: 'primary_model', label: t('admin.channelMonitor.columns.primaryModel'), render: row => <MonitorPrimaryModelCell row={row} /> },
    { key: 'availability_7d', label: t('admin.channelMonitor.columns.availability7d'), render: row => <span className="text-sm tabular-nums text-gray-900 dark:text-gray-100">{formatAvailability(row)}</span> },
    { key: 'latency', label: t('admin.channelMonitor.columns.latency'), render: row => <div className="text-xs tabular-nums text-gray-900 dark:text-gray-100" title={t('monitorCommon.timingHint')}>
      <div>{t('monitorCommon.firstText')} {formatLatency(row.primary_first_text_ms)} ms</div>
      <div>{t('monitorCommon.firstByte')} {formatLatency(row.primary_first_byte_ms)} ms</div>
      <div>{t('usage.latencyDuration')} {formatLatency(row.primary_latency_ms)} ms</div>
    </div> },
    { key: 'enabled', label: t('admin.channelMonitor.columns.enabled'), render: row => <Toggle modelValue={row.enabled} onChange={() => void toggleEnabled(row)} /> },
    { key: 'actions', label: t('admin.channelMonitor.columns.actions'), render: row => <MonitorActionsCell row={row} running={runningId === row.id} probesEnabled={activeProbesEnabled} systemTime={systemTime}
      duplicating={duplicatingIds.has(row.id)} onRun={handleRunNow} onDuplicate={handleDuplicate} onEdit={row => { setEditing(row); setShowDialog(true) }} onDelete={handleDelete} /> },
  ]
  const providerOptions = [{ value: '', label: t('admin.channelMonitor.allProviders') }, ...providers.map(value => ({ value, label: providerLabel(value) }))]
  const enabledOptions = [{ value: '', label: t('admin.channelMonitor.allStatus') }, { value: 'true', label: t('admin.channelMonitor.onlyEnabled') }, { value: 'false', label: t('admin.channelMonitor.onlyDisabled') }]
  const filters = <>
    {!activeProbesEnabled && <p className="monitor-legacy-notice mb-3 surface-subcard border-amber-200/70 bg-amber-50/[0.15] p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200" role="status">{t('admin.channelMonitor.probesDisabledHint')}</p>}
    <div className="monitor-filters-bar flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
      <div className="filter-bar flex-1">
        <div className="filter-field filter-field--search">
          <span className="input-label">{t('common.search')}</span>
          <div className="relative">
            <Icon name="search" size="md" className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" />
            <input value={searchInput} type="text" placeholder={t('admin.channelMonitor.searchPlaceholder')} className="input pl-10" onChange={event => setSearchInput(event.target.value)} />
          </div>
        </div>
        <div className="filter-field"><span className="input-label">{t('common.provider')}</span><Select value={provider} placeholder={t('admin.channelMonitor.allProviders')} options={providerOptions} onChange={value => { setProvider(String(value)); pagination.setPagination(1, pagination.pageSize) }} /></div>
        <div className="filter-field"><span className="input-label">{t('common.status')}</span><Select value={enabled} placeholder={t('admin.channelMonitor.enabledFilter')} options={enabledOptions} onChange={value => { setEnabled(String(value)); pagination.setPagination(1, pagination.pageSize) }} /></div>
      </div>
      <div className="monitor-filter-actions flex w-full shrink-0 flex-wrap items-center justify-end gap-3 lg:w-auto">
        <button onClick={reload} disabled={monitors.isFetching} className="btn btn-secondary" title={t('common.refresh')}><Icon name="refresh" size="md" className={monitors.isFetching ? 'animate-spin' : ''} /></button>
        <button className="btn btn-secondary" title={t('admin.channelMonitor.template.manageButton')} onClick={() => setShowTemplateManager(true)}><Icon name="cog" size="md" className="mr-2" />{t('admin.channelMonitor.template.manageButton')}</button>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setShowDialog(true) }}><Icon name="plus" size="md" className="mr-2" />{t('admin.channelMonitor.createButton')}</button>
      </div>
    </div>
  </>
  return <>
    <TablePageLayout
      filters={filters}
      table={<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <DataTable columns={columns} data={rows} loading={monitors.isLoading} rowKey="id"
          emptyState={<span className="text-sm surface-muted">{t('admin.channelMonitor.noMonitorsYet')}</span>} />
      </div>}
      pagination={(monitors.data?.total ?? 0) > 0 ? <RecordPagination className="monitor-legacy-pagination" total={monitors.data?.total ?? 0} page={pagination.page} pageSize={pagination.pageSize}
        onPageChange={next => pagination.setPagination(next, pagination.pageSize)} onPageSizeChange={size => pagination.setPagination(1, size)} /> : undefined}
    />
    <MonitorRunResultDialog show={showRunResult} results={runResults} onClose={() => setShowRunResult(false)} />
    <MonitorFormDialog show={showDialog} monitor={editing} timezone={monitorTimezone} onClose={() => { setShowDialog(false); setEditing(null) }} onSaved={() => { reload() }} />
    <MonitorTemplateManagerDialog show={showTemplateManager} onClose={() => setShowTemplateManager(false)} onUpdated={() => reload()} />
    <ConfirmDialog open={showDeleteDialog} title={t('common.delete')} message={t('admin.channelMonitor.deleteConfirm', { name: deleting?.name || '' })}
      confirmText={t('common.delete')} cancelText={t('common.cancel')} danger onClose={() => setShowDeleteDialog(false)} onConfirm={() => void confirmDelete()} />
  </>
}
