/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsRequestDetailsModal.vue
import { useSetup, ref, computed, watch, onBeforeUnmount, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useMediaQuery } from '@/lib/vueCompatServices'
import { useClipboard } from '@/lib/vueCompatServices'
import { useAppStore } from '@/lib/vueCompatServices'
import { opsAPI, type OpsRequestDetailsParams, type OpsRequestDetail } from '@/api/admin/ops'
import { parseTimeRangeMinutes, formatDateTime } from '../utils/opsFormatters'
import { getAccountNameMap } from '../utils/accountNameMap'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Pagination } from '@/components/common/Pagination'

interface Props {
  modelValue: boolean
  timeRange: string
  preset: OpsRequestDetailsPreset
  platform?: string
  groupId?: number | null
  resumeState?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsRequestDetailsModal(props: Props) {
  const $s = useSetup((props: Props) => {


    interface OpsRequestDetailsPreset {
      title: string
      kind?: OpsRequestDetailsParams['kind']
      sort?: OpsRequestDetailsParams['sort']
      min_duration_ms?: number
      max_duration_ms?: number
    }

    interface Props {
      modelValue: boolean
      timeRange: string
      preset: OpsRequestDetailsPreset
      platform?: string
      groupId?: number | null
      resumeState?: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()
    const { copyToClipboard } = useClipboard()

    // 与 DataTable 一致：< 768px 切换为卡片视图，避免宽表在移动端被截断。
    const isDesktopViewport = useMediaQuery('(min-width: 768px)')

    const loading = ref(false)
    const items = ref<OpsRequestDetail[]>([])
    const total = ref(0)
    const page = ref(1)
    const pageSize = ref(10)
    const accountNameById = ref<Map<number, string>>(new Map())
    let refreshVersion = 0
    let namesController: AbortController | undefined
    onBeforeUnmount(() => { ++refreshVersion; namesController?.abort() })

    const close = () => emit('update:modelValue', false)

    const showTTFT = computed(() => props.preset.sort === 'ttft_desc')
    const latencyLabel = computed(() => t(showTTFT.value ? 'admin.ops.ttftLabel' : 'admin.ops.requestDetails.table.duration'))

    function formatLatency(row: OpsRequestDetail): string {
      const value = showTTFT.value ? row.first_token_ms : row.duration_ms
      return typeof value === 'number' ? `${value} ms` : '-'
    }

    const rangeLabel = computed(() => {
      const minutes = parseTimeRangeMinutes(props.timeRange)
      if (minutes >= 60) return t('admin.ops.requestDetails.rangeHours', { n: Math.round(minutes / 60) })
      return t('admin.ops.requestDetails.rangeMinutes', { n: minutes })
    })

    function buildTimeParams(): Pick<OpsRequestDetailsParams, 'start_time' | 'end_time'> {
      const minutes = parseTimeRangeMinutes(props.timeRange)
      const endTime = new Date()
      const startTime = new Date(endTime.getTime() - minutes * 60 * 1000)
      return {
        start_time: startTime.toISOString(),
        end_time: endTime.toISOString()
      }
    }

    const fetchData = async () => {
      if (!props.modelValue) return
      const version = ++refreshVersion
      namesController?.abort()
      accountNameById.value = new Map()
      loading.value = true
      try {
        const params: OpsRequestDetailsParams = {
          ...buildTimeParams(),
          page: page.value,
          page_size: pageSize.value,
          kind: props.preset.kind ?? 'all',
          sort: props.preset.sort ?? 'created_at_desc'
        }

        const platform = (props.platform || '').trim()
        if (platform) params.platform = platform
        if (typeof props.groupId === 'number' && props.groupId > 0) params.group_id = props.groupId

        if (typeof props.preset.min_duration_ms === 'number') params.min_duration_ms = props.preset.min_duration_ms
        if (typeof props.preset.max_duration_ms === 'number') params.max_duration_ms = props.preset.max_duration_ms

        const res = await opsAPI.listRequestDetails(params)
        if (version !== refreshVersion) return
        items.value = res.items || []
        total.value = res.total || 0
        void refreshAccountNames(version)
      } catch (e: any) {
        if (version !== refreshVersion) return
        console.error('[OpsRequestDetailsModal] Failed to fetch request details', e)
        appStore.showError(e?.message || t('admin.ops.requestDetails.failedToLoad'))
        items.value = []
        total.value = 0
      } finally {
        if (version === refreshVersion) loading.value = false
      }
    }

    watch(
      () => props.modelValue,
      (open) => {
        if (!open) {
          ++refreshVersion
          namesController?.abort()
          accountNameById.value = new Map()
        }
        if (open) {
          if (props.resumeState) return
          page.value = 1
          pageSize.value = 10
          fetchData()
        }
      }
    )

    watch(
      () => [
        props.timeRange,
        props.platform,
        props.groupId,
        props.preset.kind,
        props.preset.sort,
        props.preset.min_duration_ms,
        props.preset.max_duration_ms
      ],
      () => {
        if (!props.modelValue) return
        page.value = 1
        fetchData()
      }
    )

    function handlePageChange(next: number) {
      page.value = next
      fetchData()
    }

    function handlePageSizeChange(next: number) {
      pageSize.value = next
      page.value = 1
      fetchData()
    }

    async function handleCopyRequestId(requestId: string) {
      const ok = await copyToClipboard(requestId, t('admin.ops.requestDetails.requestIdCopied'))
      if (ok) return
      // `useClipboard` already shows toast on failure; this keeps UX consistent with older ops modal.
      appStore.showWarning(t('admin.ops.requestDetails.copyFailed'))
    }

    function openErrorDetail(errorId: number | null | undefined) {
      if (!errorId) return
      emit('openErrorDetail', errorId)
    }

    const kindBadgeClass = (kind: string) => {
      if (kind === 'error') return 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
      return 'bg-green-100/[0.15] text-green-700 dark:bg-green-900/30 dark:text-green-300'
    }

    // Missing/deleted accounts retain their ID fallback. Each refresh reads a new
    // map and late responses from a closed/reopened dialog cannot overwrite it.
    async function refreshAccountNames(version: number) {
      const ids = items.value
        .map(row => row.account_id)
        .filter((id): id is number => typeof id === 'number' && id > 0)
      if (ids.length === 0) return
      const controller = new AbortController()
      namesController = controller
      try {
        const map = await getAccountNameMap(controller.signal)
        if (version === refreshVersion) accountNameById.value = map
      } catch (e) {
        if (controller.signal.aborted || version !== refreshVersion) return
        console.warn('[OpsRequestDetailsModal] Failed to load account names', e)
      }
    }

    function accountLabel(row: OpsRequestDetail): string {
      const id = row.account_id
      if (typeof id !== 'number' || id <= 0) return '-'
      return accountNameById.value.get(id) || `#${id}`
    }

    return { t, close, fetchData, kindBadgeClass, accountLabel, formatLatency, handleCopyRequestId, openErrorDetail, isDesktopViewport, handlePageChange, handlePageSizeChange, rangeLabel, loading, items, latencyLabel, total, page, pageSize }
  }, props)
  const { t, close, fetchData, kindBadgeClass, accountLabel, formatLatency, handleCopyRequestId, openErrorDetail, isDesktopViewport, handlePageChange, handlePageSizeChange, rangeLabel, loading, items, latencyLabel, total, page, pageSize } = $s
  return (
    <>
      <BaseDialog open={props.modelValue} title={props.preset.title || t('admin.ops.requestDetails.title')} width="full" onClose={close}>
              <div className="flex h-full min-h-0 flex-col">
                  <div className="mb-4 flex flex-shrink-0 items-center justify-between">
                    <div className="text-xs surface-muted">{t('admin.ops.requestDetails.rangeLabel', { range: rangeLabel.value })}</div>
                    <button className="btn btn-secondary btn-sm" type="button" onClick={fetchData}>{t('common.refresh')}</button>
                  </div>
                  {loading.value ? <div className="flex flex-1 items-center justify-center py-16">
                      <div className="flex flex-col items-center gap-3">
                        <svg className="h-8 w-8 animate-spin text-blue-500" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        <span className="text-sm font-medium surface-muted">{t('common.loading')}</span>
                      </div>
                    </div> : <div className="flex min-h-0 flex-1 flex-col">
                      {items.value.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] p-10 text-center">
                          <div className="text-sm font-medium surface-muted">{t('admin.ops.requestDetails.empty')}</div>
                          <div className="mt-1 text-xs surface-muted">{t('admin.ops.requestDetails.emptyHint')}</div>
                        </div> : <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                          <div className="record-table-scroll min-h-0 flex-1 overflow-auto">
                            {!isDesktopViewport ? <div className="divide-y divide-[var(--surface-edge)]">
                                {vFor(items.value, (row, idx) => (<div className="space-y-2 p-4" key={idx}>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className={cls("rounded-md px-2 py-1 text-[10px] font-bold", kindBadgeClass(row.kind))}>
                                        {row.kind === 'error' ? t('admin.ops.requestDetails.kind.error') : t('admin.ops.requestDetails.kind.success')}
                                      </span>
                                      <span className="text-xs font-medium surface-muted">{(row.platform || 'unknown').toUpperCase()}</span>
                                      <span className="ml-auto text-[11px] tabular-nums surface-muted">{formatDateTime(row.created_at)}</span>
                                    </div>
                                    <div className="break-all text-xs surface-muted">{row.model || '-'}</div>
                                    {typeof row.account_id === 'number' && row.account_id > 0 ? <div className="break-all text-xs surface-muted" title={accountLabel(row)}>{t('admin.ops.requestDetails.table.account')}{": "}{accountLabel(row)}</div> : null}
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums surface-muted">
                                      <span>{latencyLabel.value}{": "}{formatLatency(row)}</span>
                                      <span>{row.status_code ?? '-'}</span>
                                    </div>
                                    {row.request_id ? <div className="flex items-center gap-2">
                                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] surface-muted" title={row.request_id}>{row.request_id}</span>
                                        <button className="shrink-0 rounded-md px-2 py-1 text-[10px] font-bold hover:surface-hover surface-control surface-muted"
                                          onClick={($event: any) => handleCopyRequestId(row.request_id)}>{t('admin.ops.requestDetails.copy')}</button>
                                      </div> : null}
                                    {row.kind === 'error' && row.error_id ? <button className="w-full rounded-lg bg-red-50/[0.15] px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100/25 dark:bg-red-900/20 dark:text-red-300 dark:hover:bg-red-900/30"
                                        onClick={($event: any) => openErrorDetail(row.error_id)}>{t('admin.ops.requestDetails.viewError')}</button> : null}
                                  </div>))}
                              </div> : <table className="record-table min-w-full divide-y divide-[var(--surface-edge)]">
                                <thead className="sticky top-0 z-10">
                                  <tr>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.time')}</th>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.kind')}</th>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.platform')}</th>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.model')}</th>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.account')}</th>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{latencyLabel.value}</th>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.status')}</th>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.requestId')}</th>
                                    <th className="px-4 py-3 text-right text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.requestDetails.table.actions')}</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--surface-edge)]">
                                  {vFor(items.value, (row, idx) => (<tr className="hover:surface-hover" key={idx}>
                                      <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">{formatDateTime(row.created_at)}</td>
                                      <td className="whitespace-nowrap px-4 py-3">
                                        <span className={cls("rounded-md px-2 py-1 text-[10px] font-bold", kindBadgeClass(row.kind))}>
                                          {row.kind === 'error' ? t('admin.ops.requestDetails.kind.error') : t('admin.ops.requestDetails.kind.success')}
                                        </span>
                                      </td>
                                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium surface-muted">{(row.platform || 'unknown').toUpperCase()}</td>
                                      <td className="max-w-[240px] truncate px-4 py-3 text-xs surface-muted" title={row.model || ''}>{row.model || '-'}</td>
                                      <td className="max-w-[180px] truncate px-4 py-3 text-xs surface-muted" title={accountLabel(row)}>{accountLabel(row)}</td>
                                      <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">{formatLatency(row)}</td>
                                      <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">{row.status_code ?? '-'}</td>
                                      <td className="px-4 py-3">
                                        {row.request_id ? <div className="flex items-center gap-2">
                                            <span className="max-w-[220px] truncate font-mono text-[11px] surface-muted" title={row.request_id}>{row.request_id}</span>
                                            <button className="rounded-md px-2 py-1 text-[10px] font-bold hover:surface-hover surface-control surface-muted"
                                              onClick={($event: any) => handleCopyRequestId(row.request_id)}>{t('admin.ops.requestDetails.copy')}</button>
                                          </div> : <span className="text-xs surface-muted">-</span>}
                                      </td>
                                      <td className="whitespace-nowrap px-4 py-3 text-right">
                                        {row.kind === 'error' && row.error_id ? <button className="rounded-lg bg-red-50/[0.15] px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100/25 dark:bg-red-900/20 dark:text-red-300 dark:hover:bg-red-900/30"
                                            onClick={($event: any) => openErrorDetail(row.error_id)}>{t('admin.ops.requestDetails.viewError')}</button> : <span className="text-xs surface-muted">-</span>}
                                      </td>
                                    </tr>))}
                                </tbody>
                              </table>}
                          </div>
                          <Pagination total={total.value}
                            page={page.value}
                            pageSize={pageSize.value}
                            onPageChange={handlePageChange}
                            onPageSizeChange={handlePageSizeChange} />
                        </div>}
                    </div>}
                </div>
            </BaseDialog>
    </>
  )
}
