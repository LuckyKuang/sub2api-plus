import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { adminUsageAPI } from '@/api/admin/usage'
import type { AdminUsageQueryParams, UsageCleanupTask, CreateUsageCleanupTaskRequest } from '@/api/admin/usage'
import { requestTypeToLegacyStream, resolveUsageRequestType } from '@/utils/usageRequestType'
import { requestTypeLabelKey } from '@/utils/errorBadges'
import { Dialog as BaseDialog, ConfirmDialog } from '@/components/common/overlay'
import { UsageFilters } from './UsageFilters'
import { Pagination } from '@/components/common/Pagination'
import { DateRangePicker } from '@/components/common/DateRangePicker'

interface Props {
  show: boolean
  filters: AdminUsageQueryParams
  modelOptions?: string[]
  startDate: string
  endDate: string
  onClose: () => void
}

export default function UsageCleanupDialog({ show, filters, modelOptions = [], startDate, endDate, onClose }: Props) {
  const { t } = useTranslation()
  const appStore = useAppStore()
  const [localFilters, setLocalFilters] = useState<AdminUsageQueryParams>({})
  const [localStartDate, setLocalStartDate] = useState('')
  const [localEndDate, setLocalEndDate] = useState('')
  const [tasks, setTasks] = useState<UsageCleanupTask[]>([])
  const [tasksLoading, setTasksLoading] = useState(false)
  const [tasksPage, setTasksPage] = useState(1)
  const [tasksTotal, setTasksTotal] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [confirmVisible, setConfirmVisible] = useState(false)
  const [cancelConfirmVisible, setCancelConfirmVisible] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<UsageCleanupTask | null>(null)
  const taskRequestId = useRef(0)
  const operationId = useRef(0)
  const cancelOperationId = useRef(0)
  const submitLock = useRef(false)
  const cancelLock = useRef(false)

  const loadTasks = useCallback(async (page = tasksPage) => {
    if (!show) return
    const requestId = ++taskRequestId.current
    setTasksLoading(true)
    try {
      const res = await adminUsageAPI.listCleanupTasks({ page, page_size: 5 })
      if (requestId !== taskRequestId.current) return
      setTasks(res.items || [])
      setTasksTotal(res.total || 0)
      if (res.page) setTasksPage(res.page)
    } catch (error) {
      if (requestId !== taskRequestId.current) return
      console.error('Failed to load cleanup tasks:', error)
      appStore.showError(t('admin.usage.cleanup.loadFailed'))
    } finally {
      if (requestId === taskRequestId.current) setTasksLoading(false)
    }
  }, [show, tasksPage, appStore, t])

  useEffect(() => {
    if (!show) return
    const requestType = filters.request_type || (filters.stream != null ? resolveUsageRequestType(filters) : undefined)
    setLocalFilters({
      start_date: startDate, end_date: endDate,
      user_id: filters.user_id, api_key_id: filters.api_key_id, account_id: filters.account_id,
      group_id: filters.group_id, model: filters.model, request_type: requestType,
      billing_type: filters.billing_type,
    })
    setLocalStartDate(startDate)
    setLocalEndDate(endDate)
    setTasksPage(1)
    setTasksTotal(0)
    setTasks([])
    setConfirmVisible(false)
    setCancelConfirmVisible(false)
    setCancelTarget(null)
    void loadTasks(1)
    const timer = window.setInterval(() => { void loadTasks() }, 10000)
    return () => { window.clearInterval(timer); taskRequestId.current += 1 }
    // Snapshot the page query only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show])

  useEffect(() => () => { operationId.current += 1; cancelOperationId.current += 1; taskRequestId.current += 1 }, [])

  const handleClose = () => {
    taskRequestId.current += 1
    operationId.current += 1
    cancelOperationId.current += 1
    submitLock.current = false
    cancelLock.current = false
    setSubmitting(false)
    setCanceling(false)
    setConfirmVisible(false)
    setCancelConfirmVisible(false)
    setCancelTarget(null)
    onClose()
  }

  const statusLabel = (status: string) => {
    const labels: Record<string, string> = {
      pending: 'admin.usage.cleanup.status.pending', running: 'admin.usage.cleanup.status.running',
      succeeded: 'admin.usage.cleanup.status.succeeded', failed: 'admin.usage.cleanup.status.failed', canceled: 'admin.usage.cleanup.status.canceled',
    }
    return t(labels[status] || status)
  }
  const statusClass = (status: string) => ({
    pending: 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-500/20 dark:text-amber-200',
    running: 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200',
    succeeded: 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200',
    failed: 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
    canceled: 'surface-inset surface-muted',
  }[status] || 'surface-inset surface-muted')
  const formatDateTime = (value?: string | null) => {
    if (!value) return '--'
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
  }
  const formatRange = (task: UsageCleanupTask) => `${formatDateTime(task.filters.start_time)} ~ ${formatDateTime(task.filters.end_time)}`

  const cleanupModelOptions = useMemo(() => {
    const model = localFilters.model
    return model && !modelOptions.includes(model) ? [model, ...modelOptions] : modelOptions
  }, [localFilters.model, modelOptions])

  const cleanupPayload = useMemo<CreateUsageCleanupTaskRequest | null>(() => {
    if (!localStartDate || !localEndDate) return null
    const payload: CreateUsageCleanupTaskRequest = {
      start_date: localStartDate,
      end_date: localEndDate,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
    for (const key of ['user_id', 'api_key_id', 'account_id', 'group_id'] as const) {
      if (localFilters[key] && localFilters[key]! > 0) payload[key] = localFilters[key]
    }
    if (localFilters.model) payload.model = localFilters.model
    if (localFilters.request_type) {
      payload.request_type = localFilters.request_type
      const legacyStream = requestTypeToLegacyStream(localFilters.request_type)
      if (legacyStream !== null && legacyStream !== undefined) payload.stream = legacyStream
    }
    if (localFilters.billing_type !== null && localFilters.billing_type !== undefined) payload.billing_type = localFilters.billing_type
    return payload
  }, [localEndDate, localFilters, localStartDate])

  const cleanupScope = useMemo(() => {
    if (!cleanupPayload) return t('admin.usage.cleanup.missingRange')
    const billingTypes = [t('admin.usage.billingTypeBalance'), t('admin.usage.billingTypeSubscription')]
    return [
      `${t('admin.usage.cleanup.range')}: ${cleanupPayload.start_date} – ${cleanupPayload.end_date} (${cleanupPayload.timezone})`,
      `${t('usage.model')}: ${cleanupPayload.model?.trim() || t('admin.usage.allModels')}`,
      cleanupPayload.user_id && `${t('admin.usage.userFilter')} #${cleanupPayload.user_id}`,
      cleanupPayload.api_key_id && `${t('usage.apiKeyFilter')} #${cleanupPayload.api_key_id}`,
      cleanupPayload.account_id && `${t('admin.usage.account')} #${cleanupPayload.account_id}`,
      cleanupPayload.group_id && `${t('admin.usage.group')} #${cleanupPayload.group_id}`,
      cleanupPayload.request_type && `${t('usage.type')}: ${t(requestTypeLabelKey(cleanupPayload.request_type))}`,
      cleanupPayload.billing_type != null && `${t('admin.usage.billingType')}: ${billingTypes[cleanupPayload.billing_type] ?? cleanupPayload.billing_type}`,
    ].filter(Boolean).join(' · ')
  }, [cleanupPayload, t])

  const submitCleanup = async () => {
    if (submitLock.current) return
    const payload = cleanupPayload
    setConfirmVisible(false)
    if (!payload) {
      appStore.showError(t('admin.usage.cleanup.missingRange'))
      return
    }
    submitLock.current = true
    setSubmitting(true)
    const operation = ++operationId.current
    try {
      await adminUsageAPI.createCleanupTask(payload)
      if (operation !== operationId.current) return
      appStore.showSuccess(t('admin.usage.cleanup.submitSuccess'))
      await loadTasks()
    } catch (error) {
      if (operation !== operationId.current) return
      console.error('Failed to create cleanup task:', error)
      appStore.showError(t('admin.usage.cleanup.submitFailed'))
    } finally {
      if (operation === operationId.current) { submitLock.current = false; setSubmitting(false) }
    }
  }

  const cancelTask = async () => {
    const task = cancelTarget
    setCancelConfirmVisible(false)
    if (!task || cancelLock.current) return
    cancelLock.current = true
    setCanceling(true)
    const operation = ++cancelOperationId.current
    try {
      await adminUsageAPI.cancelCleanupTask(task.id)
      if (operation !== cancelOperationId.current) return
      appStore.showSuccess(t('admin.usage.cleanup.cancelSuccess'))
      await loadTasks()
    } catch (error) {
      if (operation !== cancelOperationId.current) return
      console.error('Failed to cancel cleanup task:', error)
      appStore.showError(t('admin.usage.cleanup.cancelFailed'))
    } finally {
      if (operation === cancelOperationId.current) { cancelLock.current = false; setCanceling(false); setCancelTarget(null) }
    }
  }

  return <>
    <BaseDialog open={show} title={t('admin.usage.cleanup.title')} width="wide" onClose={handleClose}
      footer={<div className="flex justify-end gap-3">
        <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.cancel')}</button>
        <button className="btn btn-danger" type="button" disabled={submitting} onClick={() => setConfirmVisible(true)}>{submitting ? t('admin.usage.cleanup.submitting') : t('admin.usage.cleanup.submit')}</button>
      </div>}>
      <div className="space-y-4">
        <p className="break-words text-sm surface-muted">{cleanupScope}</p>
        <div className="modal-section">
          <DateRangePicker startDate={localStartDate} endDate={localEndDate} onChange={range => {
            setLocalStartDate(range.startDate); setLocalEndDate(range.endDate)
            setLocalFilters(current => ({ ...current, start_date: range.startDate, end_date: range.endDate }))
          }} />
          <UsageFilters exporting={false} workspace={false} filters={localFilters} startDate={localStartDate} endDate={localEndDate}
            modelOptions={cleanupModelOptions} mode="cleanup" showActions={false} onChange={setLocalFilters} onRefresh={() => {}} onReset={() => {}} />
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{t('admin.usage.cleanup.warning')}</div>
        <div className="modal-section">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold surface-muted">{t('admin.usage.cleanup.recentTasks')}</h4>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => void loadTasks()}>{t('common.refresh')}</button>
          </div>
          <div className="mt-3 space-y-2">
            {tasksLoading ? <div className="text-sm surface-muted">{t('admin.usage.cleanup.loadingTasks')}</div> : tasks.length === 0 ? <div className="text-sm surface-muted">{t('admin.usage.cleanup.noTasks')}</div> : <div className="space-y-2">
              {tasks.map(task => <div className="flex flex-col gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm tabular-nums surface-muted" key={task.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={statusClass(task.status) + ' rounded-md px-2 py-0.5 text-xs font-semibold'}>{statusLabel(task.status)}</span>
                    <span className="text-xs surface-muted">#{task.id}</span>
                    {task.status === 'pending' || task.status === 'running' ? <button className="btn btn-ghost btn-xs text-rose-600 hover:text-rose-700 dark:text-rose-300" type="button" disabled={canceling}
                      onClick={() => { setCancelTarget(task); setCancelConfirmVisible(true) }}>{t('admin.usage.cleanup.cancel')}</button> : null}
                  </div>
                  <span className="text-xs surface-muted">{formatDateTime(task.created_at)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs surface-muted">
                  <span>{t('admin.usage.cleanup.range')}: {formatRange(task)}</span>
                  <span>{t('admin.usage.cleanup.deletedRows')}: {task.deleted_rows.toLocaleString()}</span>
                </div>
                {task.error_message ? <div className="text-xs text-rose-500">{task.error_message}</div> : null}
              </div>)}
            </div>}
          </div>
          {tasksTotal > 5 ? <Pagination className="mt-4" total={tasksTotal} page={tasksPage} pageSize={5} pageSizeOptions={[5]}
            showPageSizeSelector={false} showJump onPageChange={page => { setTasksPage(page); void loadTasks(page) }} /> : null}
        </div>
      </div>
    </BaseDialog>
    <ConfirmDialog open={confirmVisible} title={t('admin.usage.cleanup.confirmTitle')} message={t('admin.usage.cleanup.confirmMessage')}
      confirmText={t('admin.usage.cleanup.confirmSubmit')} danger onConfirm={() => void submitCleanup()} onClose={() => setConfirmVisible(false)}>
      <p className="break-words text-sm surface-muted">{cleanupScope}</p>
    </ConfirmDialog>
    <ConfirmDialog open={cancelConfirmVisible} title={t('admin.usage.cleanup.cancelConfirmTitle')} message={t('admin.usage.cleanup.cancelConfirmMessage')}
      confirmText={t('admin.usage.cleanup.cancelConfirm')} danger onConfirm={() => void cancelTask()} onClose={() => setCancelConfirmVisible(false)} />
  </>
}
