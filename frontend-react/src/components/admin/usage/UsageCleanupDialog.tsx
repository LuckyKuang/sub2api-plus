/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/usage/UsageCleanupDialog.vue
import { useSetup, ref, watch, onUnmounted, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminUsageAPI } from '@/api/admin/usage'
import type { AdminUsageQueryParams, UsageCleanupTask, CreateUsageCleanupTaskRequest } from '@/api/admin/usage'
import { requestTypeToLegacyStream } from '@/utils/usageRequestType'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { UsageFilters } from '@/components/admin/usage/UsageFilters'
import { Pagination } from '@/components/common/Pagination'
import { ConfirmDialog } from '@/components/common/overlay'

interface Props {
  show: boolean
  filters: AdminUsageQueryParams
  startDate: string
  endDate: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UsageCleanupDialog(props: Props) {
  const $s = useSetup((props: Props) => {


    interface Props {
      show: boolean
      filters: AdminUsageQueryParams
      startDate: string
      endDate: string
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const localFilters = ref<AdminUsageQueryParams>({})
    const localStartDate = ref('')
    const localEndDate = ref('')

    const tasks = ref<UsageCleanupTask[]>([])
    const tasksLoading = ref(false)
    const tasksPage = ref(1)
    const tasksPageSize = ref(5)
    const tasksTotal = ref(0)
    const submitting = ref(false)
    const confirmVisible = ref(false)
    const cancelConfirmVisible = ref(false)
    const canceling = ref(false)
    const cancelTarget = ref<UsageCleanupTask | null>(null)
    let pollTimer: number | null = null
    let taskRequestId = 0

    const noop = () => {}

    const resetFilters = () => {
      localFilters.value = { ...props.filters }
      localStartDate.value = props.startDate
      localEndDate.value = props.endDate
      localFilters.value.start_date = localStartDate.value
      localFilters.value.end_date = localEndDate.value
      tasksPage.value = 1
      tasksTotal.value = 0
    }

    const startPolling = () => {
      stopPolling()
      pollTimer = window.setInterval(() => {
        loadTasks()
      }, 10000)
    }

    const stopPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer)
        pollTimer = null
      }
    }

    const handleClose = () => {
      taskRequestId++
      stopPolling()
      confirmVisible.value = false
      cancelConfirmVisible.value = false
      canceling.value = false
      cancelTarget.value = null
      submitting.value = false
      emit('close')
    }

    const statusLabel = (status: string) => {
      const map: Record<string, string> = {
        pending: t('admin.usage.cleanup.status.pending'),
        running: t('admin.usage.cleanup.status.running'),
        succeeded: t('admin.usage.cleanup.status.succeeded'),
        failed: t('admin.usage.cleanup.status.failed'),
        canceled: t('admin.usage.cleanup.status.canceled')
      }
      return map[status] || status
    }

    const statusClass = (status: string) => {
      const map: Record<string, string> = {
        pending: 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-500/20 dark:text-amber-200',
        running: 'bg-blue-100/[0.15] text-blue-700 dark:bg-blue-500/20 dark:text-blue-200',
        succeeded: 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200',
        failed: 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
        canceled: 'surface-inset surface-muted'
      }
      return map[status] || 'surface-inset surface-muted'
    }

    const formatDateTime = (value?: string | null) => {
      if (!value) return '--'
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return value
      return date.toLocaleString()
    }

    const formatRange = (task: UsageCleanupTask) => {
      const start = formatDateTime(task.filters.start_time)
      const end = formatDateTime(task.filters.end_time)
      return `${start} ~ ${end}`
    }

    const getUserTimezone = () => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone
      } catch {
        return 'UTC'
      }
    }

    const loadTasks = async () => {
      if (!props.show) return
      const requestId = ++taskRequestId
      tasksLoading.value = true
      try {
        const res = await adminUsageAPI.listCleanupTasks({
          page: tasksPage.value,
          page_size: tasksPageSize.value
        })
        if (requestId !== taskRequestId) return
        tasks.value = res.items || []
        tasksTotal.value = res.total || 0
        if (res.page) {
          tasksPage.value = res.page
        }
        if (res.page_size) {
          tasksPageSize.value = res.page_size
        }
      } catch (error) {
        if (requestId !== taskRequestId) return
        console.error('Failed to load cleanup tasks:', error)
        appStore.showError(t('admin.usage.cleanup.loadFailed'))
      } finally {
        if (requestId === taskRequestId) tasksLoading.value = false
      }
    }

    const handleTaskPageChange = (page: number) => {
      tasksPage.value = page
      loadTasks()
    }

    const handleTaskPageSizeChange = (size: number) => {
      if (!Number.isFinite(size) || size <= 0) return
      tasksPageSize.value = size
      tasksPage.value = 1
      loadTasks()
    }

    const openConfirm = () => {
      confirmVisible.value = true
    }

    const canCancel = (task: UsageCleanupTask) => {
      return task.status === 'pending' || task.status === 'running'
    }

    const openCancelConfirm = (task: UsageCleanupTask) => {
      cancelTarget.value = task
      cancelConfirmVisible.value = true
    }

    const buildPayload = (): CreateUsageCleanupTaskRequest | null => {
      if (!localStartDate.value || !localEndDate.value) {
        appStore.showError(t('admin.usage.cleanup.missingRange'))
        return null
      }

      const payload: CreateUsageCleanupTaskRequest = {
        start_date: localStartDate.value,
        end_date: localEndDate.value,
        timezone: getUserTimezone()
      }

      if (localFilters.value.user_id && localFilters.value.user_id > 0) {
        payload.user_id = localFilters.value.user_id
      }
      if (localFilters.value.api_key_id && localFilters.value.api_key_id > 0) {
        payload.api_key_id = localFilters.value.api_key_id
      }
      if (localFilters.value.account_id && localFilters.value.account_id > 0) {
        payload.account_id = localFilters.value.account_id
      }
      if (localFilters.value.group_id && localFilters.value.group_id > 0) {
        payload.group_id = localFilters.value.group_id
      }
      if (localFilters.value.model) {
        payload.model = localFilters.value.model
      }
      if (localFilters.value.request_type) {
        payload.request_type = localFilters.value.request_type
        const legacyStream = requestTypeToLegacyStream(localFilters.value.request_type)
        if (legacyStream !== null && legacyStream !== undefined) {
          payload.stream = legacyStream
        }
      } else if (localFilters.value.stream !== null && localFilters.value.stream !== undefined) {
        payload.stream = localFilters.value.stream
      }
      if (localFilters.value.billing_type !== null && localFilters.value.billing_type !== undefined) {
        payload.billing_type = localFilters.value.billing_type
      }

      return payload
    }

    const submitCleanup = async () => {
      const payload = buildPayload()
      if (!payload) {
        confirmVisible.value = false
        return
      }
      submitting.value = true
      confirmVisible.value = false
      try {
        await adminUsageAPI.createCleanupTask(payload)
        appStore.showSuccess(t('admin.usage.cleanup.submitSuccess'))
        loadTasks()
      } catch (error) {
        console.error('Failed to create cleanup task:', error)
        appStore.showError(t('admin.usage.cleanup.submitFailed'))
      } finally {
        submitting.value = false
      }
    }

    const cancelTask = async () => {
      const task = cancelTarget.value
      if (!task) {
        cancelConfirmVisible.value = false
        return
      }
      canceling.value = true
      cancelConfirmVisible.value = false
      try {
        await adminUsageAPI.cancelCleanupTask(task.id)
        appStore.showSuccess(t('admin.usage.cleanup.cancelSuccess'))
        loadTasks()
      } catch (error) {
        console.error('Failed to cancel cleanup task:', error)
        appStore.showError(t('admin.usage.cleanup.cancelFailed'))
      } finally {
        canceling.value = false
        cancelTarget.value = null
      }
    }

    watch(
      () => props.show,
      (show) => {
        if (show) {
          resetFilters()
          loadTasks()
          startPolling()
        } else {
          taskRequestId++
          stopPolling()
        }
      }
    )

    onUnmounted(() => {
      taskRequestId++
      stopPolling()
    })

    return { t, handleClose, openConfirm, noop, loadTasks, statusClass, statusLabel, openCancelConfirm, canCancel, formatDateTime, formatRange, handleTaskPageChange, handleTaskPageSizeChange, submitCleanup, cancelTask, submitting, localFilters, localStartDate, localEndDate, tasksLoading, tasks, tasksTotal, tasksPage, tasksPageSize, confirmVisible, cancelConfirmVisible }
  }, props)
  const { t, handleClose, openConfirm, noop, loadTasks, statusClass, statusLabel, openCancelConfirm, canCancel, formatDateTime, formatRange, handleTaskPageChange, handleTaskPageSizeChange, submitCleanup, cancelTask, submitting, localFilters, localStartDate, localEndDate, tasksLoading, tasks, tasksTotal, tasksPage, tasksPageSize, confirmVisible, cancelConfirmVisible } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.usage.cleanup.title')}
              width="wide"
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.cancel')}</button>
                  <button className="btn btn-danger" type="button" disabled={submitting.value} onClick={openConfirm}>{submitting.value ? t('admin.usage.cleanup.submitting') : t('admin.usage.cleanup.submit')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                <div className="card p-6">
                <UsageFilters exporting={false} workspace={false}
                  filters={localFilters.value}
                  startDate={localStartDate.value}
                  endDate={localEndDate.value}
                  showActions={false}
                  onChange={(next: any) => { localFilters.value = next }}
                  onRefresh={() => {}} onReset={() => {}} />
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{t('admin.usage.cleanup.warning')}</div>
                <div className="surface-subcard p-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold surface-muted">{t('admin.usage.cleanup.recentTasks')}</h4>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={loadTasks}>{t('common.refresh')}</button>
                  </div>
                  <div className="mt-3 space-y-2">
                    {tasksLoading.value ? <div className="text-sm surface-muted">{t('admin.usage.cleanup.loadingTasks')}</div> : tasks.value.length === 0 ? <div className="text-sm surface-muted">{t('admin.usage.cleanup.noTasks')}</div> : <div className="space-y-2">
                        {vFor(tasks.value, (task) => (<div className="flex flex-col gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm tabular-nums surface-muted"
                            key={task.id}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className={cls("rounded-md px-2 py-0.5 text-xs font-semibold", statusClass(task.status))}>{statusLabel(task.status)}</span>
                                <span className="text-xs surface-muted">#{task.id}</span>
                                {canCancel(task) ? <button className="btn btn-ghost btn-xs text-rose-600 hover:text-rose-700 dark:text-rose-300"
                                    type="button"
                                    onClick={($event: any) => openCancelConfirm(task)}>{t('admin.usage.cleanup.cancel')}</button> : null}
                              </div>
                              <div className="text-xs surface-muted">{formatDateTime(task.created_at)}</div>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 text-xs surface-muted">
                              <span>{t('admin.usage.cleanup.range')}{": "}{formatRange(task)}</span>
                              <span>{t('admin.usage.cleanup.deletedRows')}{": "}{task.deleted_rows.toLocaleString()}</span>
                            </div>
                            {task.error_message ? <div className="text-xs text-rose-500">{task.error_message}</div> : null}
                          </div>))}
                      </div>}
                  </div>
                  {tasksTotal.value > tasksPageSize.value ? <Pagination className="mt-4"
                      total={tasksTotal.value}
                      page={tasksPage.value}
                      pageSize={tasksPageSize.value}
                      pageSizeOptions={[5]}
                      showPageSizeSelector={false}
                      showJump={true}
                      onPageChange={handleTaskPageChange}
                      onPageSizeChange={handleTaskPageSizeChange} /> : null}
                </div>
              </div>
            </BaseDialog>
      <ConfirmDialog open={confirmVisible.value}
              title={t('admin.usage.cleanup.confirmTitle')}
              message={t('admin.usage.cleanup.confirmMessage')}
              confirmText={t('admin.usage.cleanup.confirmSubmit')}
              danger
              onConfirm={submitCleanup}
              onClose={($event: any) => confirmVisible.value = false} />
      <ConfirmDialog open={cancelConfirmVisible.value}
              title={t('admin.usage.cleanup.cancelConfirmTitle')}
              message={t('admin.usage.cleanup.cancelConfirmMessage')}
              confirmText={t('admin.usage.cleanup.cancelConfirm')}
              danger
              onConfirm={cancelTask}
              onClose={($event: any) => cancelConfirmVisible.value = false} />
    </>
  )
}
