/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsErrorDetailModal.vue
import { useSetup, ref, computed, watch, onBeforeUnmount, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { opsAPI, type OpsErrorDetail } from '@/api/admin/ops'
import { formatDateTime } from '@/utils/format'
import { useClipboard } from '@/lib/vueCompatServices'
import { extractReportedHeaderGroups, resolveUpstreamPayload } from '../utils/errorDetailResponse'
import DetailContentHost from '@/components/common/DetailContentHost'
import { Icon } from '@/components/common/Icon'

interface Emits {
  (e: 'update:show', value: boolean): void
  (e: 'back'): void
}

type DiagnosticPayloadKey = 'client' | 'upstream_message' | 'upstream_detail' | 'upstream_events'

interface Props {
  embedded?: boolean
  placement?: 'center' | 'right'
  show: boolean
  errorId: number | null
  errorType?: 'request' | 'upstream'
  backToList?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsErrorDetailModal(props: Props) {
  const $s = useSetup((props: Props) => {


    interface Props {
      embedded?: boolean
      placement?: 'center' | 'right'
      show: boolean
      errorId: number | null
      errorType?: 'request' | 'upstream'
      backToList?: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const loading = ref(false)
    const detail = ref<OpsErrorDetail | null>(null)

    const showUpstreamList = computed(() => props.errorType === 'request')

    const requestId = computed(() => detail.value?.request_id || detail.value?.client_request_id || '')

    const rootCauseMessage = computed(() => {
      const current = detail.value
      if (!current) return ''
      for (const candidate of [current.upstream_error_message, current.upstream_error_detail, current.message, current.error_body]) {
        const value = meaningfulPayload(candidate)
        if (value) return value
      }
      return ''
    })

    const diagnosticPayloadSections = computed(() => {
      const current = detail.value
      if (!current) return []
      const candidates: Array<{ key: DiagnosticPayloadKey; value: string }> = [
        { key: 'client', value: meaningfulPayload(current.error_body) },
        { key: 'upstream_message', value: meaningfulPayload(current.upstream_error_message) },
        { key: 'upstream_detail', value: meaningfulPayload(current.upstream_error_detail) },
        { key: 'upstream_events', value: meaningfulPayload(current.upstream_errors) }
      ]
      return candidates.filter((section, index, all) => {
        return section.value && all.findIndex(candidate => candidate.value === section.value) === index
      })
    })

    const { copyToClipboard } = useClipboard()

    const reportedHeaderGroups = computed(() => extractReportedHeaderGroups(detail.value?.upstream_errors))

    function copyReportedHeader(name: string, value: string) {
      void copyToClipboard(`${name}: ${value}`, t('admin.ops.errorDetail.reportedHeaders.copied'))
    }

    function meaningfulPayload(candidate: unknown): string {
      const value = String(candidate || '').trim()
      if (!value || value === '[]' || value === '{}' || value.toLowerCase() === 'null') return ''
      return value
    }

    function diagnosticPayloadLabel(key: DiagnosticPayloadKey): string {
      return t(`admin.ops.errorDetail.payloads.${key}`)
    }

    const title = computed(() => {
      if (!props.errorId) return t('admin.ops.errorDetail.title')
      return t('admin.ops.errorDetail.titleWithId', { id: String(props.errorId) })
    })

    const emptyText = computed(() => t('admin.ops.errorDetail.noErrorSelected'))

    function isUpstreamError(d: OpsErrorDetail | null): boolean {
      if (!d) return false
      const phase = String(d.phase || '').toLowerCase()
      const owner = String(d.error_owner || '').toLowerCase()
      return phase === 'upstream' && owner === 'provider'
    }

    function formatRequestTypeLabel(type: number | null | undefined): string {
      switch (type) {
        case 1: return t('admin.ops.errorDetail.requestTypeSync')
        case 2: return t('admin.ops.errorDetail.requestTypeStream')
        case 3: return t('admin.ops.errorDetail.requestTypeWs')
        default: return t('admin.ops.errorDetail.requestTypeUnknown')
      }
    }

    function hasModelMapping(d: OpsErrorDetail | null): boolean {
      if (!d) return false
      const requested = String(d.requested_model || '').trim()
      const upstream = String(d.upstream_model || '').trim()
      return !!requested && !!upstream && requested !== upstream
    }

    function displayModel(d: OpsErrorDetail | null): string {
      if (!d) return ''
      const upstream = String(d.upstream_model || '').trim()
      if (upstream) return upstream
      const requested = String(d.requested_model || '').trim()
      if (requested) return requested
      return String(d.model || '').trim()
    }

    const correlatedUpstream = ref<OpsErrorDetail[]>([])
    const correlatedUpstreamLoading = ref(false)

    const correlatedUpstreamErrors = computed<OpsErrorDetail[]>(() => correlatedUpstream.value)

    const expandedUpstreamDetailIds = ref(new Set<number>())

    function getUpstreamResponsePreview(ev: OpsErrorDetail): string {
      const upstreamPayload = resolveUpstreamPayload(ev)
      if (upstreamPayload) return upstreamPayload
      return String(ev.error_body || '').trim()
    }

    function toggleUpstreamDetail(id: number) {
      const next = new Set(expandedUpstreamDetailIds.value)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      expandedUpstreamDetailIds.value = next
    }

    let detailGeneration = 0
    onBeforeUnmount(() => { detailGeneration++ })
    async function fetchCorrelatedUpstreamErrors(requestErrorId: number) {
      const seq = detailGeneration
      correlatedUpstreamLoading.value = true
      try {
        const res = await opsAPI.listRequestErrorUpstreamErrors(
          requestErrorId,
          { page: 1, page_size: 100, view: 'all' },
          { include_detail: true }
        )
        if (seq === detailGeneration) correlatedUpstream.value = res.items || []
      } catch (err) {
        console.error('[OpsErrorDetailModal] Failed to load correlated upstream errors', err)
        if (seq === detailGeneration) correlatedUpstream.value = []
      } finally {
        if (seq === detailGeneration) correlatedUpstreamLoading.value = false
      }
    }

    function close() {
      emit('update:show', false)
    }

    function goBack() {
      emit('update:show', false)
      emit('back')
    }

    function prettyJSON(raw?: string): string {
      if (!raw) return 'N/A'
      try {
        return JSON.stringify(JSON.parse(raw), null, 2)
      } catch {
        return raw
      }
    }

    function prettyObject(value: unknown): string {
      return JSON.stringify(value, null, 2)
    }

    async function fetchDetail(id: number) {
      const seq = detailGeneration
      loading.value = true
      try {
        const kind = props.errorType || (detail.value?.phase === 'upstream' ? 'upstream' : 'request')
        const d = kind === 'upstream' ? await opsAPI.getUpstreamErrorDetail(id) : await opsAPI.getRequestErrorDetail(id)
        if (seq === detailGeneration) detail.value = d
      } catch (err: any) {
        if (seq === detailGeneration) {
          detail.value = null
          appStore.showError(err?.message || t('admin.ops.failedToLoadErrorDetail'))
        }
      } finally {
        if (seq === detailGeneration) loading.value = false
      }
    }

    watch(
      () => [props.show, props.errorId, props.errorType] as const,
      ([show, id]) => {
        detailGeneration++
        detail.value = null
        correlatedUpstream.value = []
        if (!show) {
          detail.value = null
          return
        }
        if (typeof id === 'number' && id > 0) {
          expandedUpstreamDetailIds.value = new Set()
          fetchDetail(id)
          if (props.errorType === 'request') {
            fetchCorrelatedUpstreamErrors(id)
          } else {
            correlatedUpstream.value = []
          }
        }
      },
      { immediate: true }
    )

    function statusBadgeClass(code: number): string {
      if (code >= 500) return 'bg-red-50/[0.15] text-red-700 ring-red-600/20 dark:bg-red-900/30 dark:text-red-400 dark:ring-red-500/30'
      if (code === 429) return 'bg-purple-50/[0.15] text-purple-700 ring-purple-600/20 dark:bg-purple-900/30 dark:text-purple-400 dark:ring-purple-500/30'
      if (code >= 400) return 'bg-amber-50/[0.15] text-amber-700 ring-amber-600/20 dark:bg-amber-900/30 dark:text-amber-400 dark:ring-amber-500/30'
      return 'border border-[var(--surface-edge)] surface-muted ring-gray-600/20 dark:ring-gray-500/30'
    }

    const statusClass = computed(() => statusBadgeClass(detail.value?.status_code ?? 0))

    const upstreamStatusClass = computed(() => statusBadgeClass(detail.value?.upstream_status_code ?? 0))


    return { close, goBack, t, isUpstreamError, hasModelMapping, displayModel, formatRequestTypeLabel, copyReportedHeader, diagnosticPayloadLabel, prettyJSON, prettyObject, getUpstreamResponsePreview, toggleUpstreamDetail, title, loading, emptyText, detail, requestId, statusClass, upstreamStatusClass, rootCauseMessage, reportedHeaderGroups, diagnosticPayloadSections, correlatedUpstreamLoading, correlatedUpstreamErrors, expandedUpstreamDetailIds, showUpstreamList }
  }, props)
  const { close, goBack, t, isUpstreamError, hasModelMapping, displayModel, formatRequestTypeLabel, copyReportedHeader, diagnosticPayloadLabel, prettyJSON, prettyObject, getUpstreamResponsePreview, toggleUpstreamDetail, title, loading, emptyText, detail, requestId, statusClass, upstreamStatusClass, rootCauseMessage, reportedHeaderGroups, diagnosticPayloadSections, correlatedUpstreamLoading, correlatedUpstreamErrors, expandedUpstreamDetailIds, showUpstreamList } = $s
  return (
    <>
      <DetailContentHost embedded={props.embedded}
              show={props.show}
              title={title.value}
              width="full"
              placement={props.placement}
              closeOnClickOutside={true}
              onClose={close}
              footer={<Fragment><button className="btn btn-secondary" type="button" data-testid="error-detail-back-to-list" onClick={goBack}>{t('admin.ops.errorDetail.backToList')}</button></Fragment>}>
              {loading.value ? <div className="flex items-center justify-center py-16">
                  <div className="flex flex-col items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-600"></div>
                    <div className="text-sm font-medium surface-muted">{t('admin.ops.errorDetail.loading')}</div>
                  </div>
                </div> : !detail.value ? <div className="py-10 text-center text-sm surface-muted">{emptyText.value}</div> : <div className={cls("space-y-6", props.placement !== 'right' ? 'p-6' : '')}>
                  <div className={cls("grid grid-cols-1 gap-4 sm:grid-cols-2", props.placement !== 'right' ? 'lg:grid-cols-4' : '')}>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.requestId')}</div>
                      <div className="mt-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{requestId.value || '—'}</div>
                    </div>
                    {detail.value.async_task_id ? <div className="surface-subcard p-4">
                        <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.asyncTaskId')}</div>
                        <div className="mt-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{detail.value.async_task_id}</div>
                      </div> : null}
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.time')}</div>
                      <div className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{formatDateTime(detail.value.created_at)}</div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">
                        {isUpstreamError(detail.value) ? t('admin.ops.errorDetail.account') : t('admin.ops.errorDetail.user')}
                      </div>
                      <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                        {isUpstreamError(detail.value) ? <Fragment>{detail.value.account_name || (detail.value.account_id != null ? String(detail.value.account_id) : '—')}</Fragment> : <Fragment>{detail.value.user_email || (detail.value.user_id != null ? String(detail.value.user_id) : '—')}</Fragment>}
                      </div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.platform')}</div>
                      <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{detail.value.platform || '—'}</div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.group')}</div>
                      <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                        {detail.value.group_name || (detail.value.group_id != null ? String(detail.value.group_id) : '—')}
                      </div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.model')}</div>
                      <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                        {hasModelMapping(detail.value) ? <Fragment><span className="font-mono">{detail.value.requested_model}</span><span className="mx-1 surface-muted">→</span><span className="font-mono text-primary-600 dark:text-primary-400">{detail.value.upstream_model}</span></Fragment> : <Fragment>{displayModel(detail.value) || '—'}</Fragment>}
                      </div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.inboundEndpoint')}</div>
                      <div className="mt-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{detail.value.inbound_endpoint || '—'}</div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.upstreamEndpoint')}</div>
                      <div className="mt-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{detail.value.upstream_endpoint || '—'}</div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.status')}</div>
                      <div className="mt-1">
                        <span className={cls(['inline-flex items-center rounded-md px-2 py-1 text-xs font-black tabular-nums ring-1 ring-inset shadow-sm', statusClass.value])}>{detail.value.status_code}</span>
                      </div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.upstreamStatus')}</div>
                      <div className="mt-1">
                        <span className={cls(['inline-flex items-center rounded-md px-2 py-1 text-xs font-black tabular-nums ring-1 ring-inset shadow-sm', upstreamStatusClass.value])}>{detail.value.upstream_status_code ?? '—'}</span>
                      </div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.requestType')}</div>
                      <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{formatRequestTypeLabel(detail.value.request_type)}</div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.message')}</div>
                      <div className="mt-1 break-words text-sm font-medium text-gray-900 dark:text-white" title={rootCauseMessage.value}>{rootCauseMessage.value || '—'}</div>
                    </div>
                    {detail.value.api_key_prefix ? <div className="surface-subcard p-4">
                        <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.errorDetail.apiKeyPrefix')}</div>
                        <div className="mt-1 font-mono text-sm font-medium text-gray-900 dark:text-white">{detail.value.api_key_prefix}</div>
                      </div> : null}
                  </div>
                  {rootCauseMessage.value ? <div className="rounded-lg border border-amber-200/70 bg-amber-50/[0.15] p-6 dark:border-amber-900/50 dark:bg-amber-900/10">
                      <h3 className="text-sm font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">{t('admin.ops.errorDetail.rootCause')}</h3>
                      <div className="mt-3 break-words text-sm font-medium text-amber-900 dark:text-amber-100">{rootCauseMessage.value}</div>
                    </div> : null}
                  {reportedHeaderGroups.value.length ? <div className="surface-subcard p-6" data-testid="error-detail-reported-headers">
                      <h3 className="text-sm font-black uppercase tracking-wider text-gray-900 dark:text-white">{t('admin.ops.errorDetail.reportedHeaders.title')}</h3>
                      <p className="mt-1 text-xs surface-muted">{t('admin.ops.errorDetail.reportedHeaders.hint')}</p>
                      <div className="mt-4 space-y-3">
                        {vFor(reportedHeaderGroups.value, (group) => (<div className="overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-field" key={group.key}>
                            {group.accountName || group.accountId != null ? <div className="flex items-center gap-2 border-b border-[var(--surface-edge)] px-4 py-2 text-xs">
                                <span className="surface-muted">{t('admin.ops.errorDetail.account')}</span>
                                <span className="font-medium text-gray-900 dark:text-white">{group.accountName || '—'}</span>
                                {group.accountId != null ? <span className="font-mono surface-muted">#{group.accountId}</span> : null}
                              </div> : null}
                            <div className="divide-y divide-[var(--surface-edge)]">
                              {vFor(group.headers, (header) => (<div className="flex items-center gap-3 px-4 py-2" key={header.name}>
                                  <span className="w-2/5 min-w-0 flex-shrink-0 break-all font-mono text-xs surface-muted sm:w-1/3">{header.name}</span>
                                  <span className="min-w-0 flex-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{header.value}</span>
                                  <button className="flex-shrink-0 rounded-md px-2 py-1 text-[10px] font-bold text-primary-700 transition-colors hover:bg-primary-50 dark:text-primary-200 dark:hover:surface-hover"
                                    type="button"
                                    onClick={($event: any) => copyReportedHeader(header.name, header.value)}>{t('admin.ops.errorDetail.reportedHeaders.copy')}</button>
                                </div>))}
                            </div>
                          </div>))}
                      </div>
                    </div> : null}
                  <div className="surface-subcard p-6">
                    <h3 className="text-sm font-black uppercase tracking-wider text-gray-900 dark:text-white">{t('admin.ops.errorDetail.diagnosticPayloads')}</h3>
                    {!diagnosticPayloadSections.value.length ? <div className="mt-4 text-sm surface-muted">{t('common.noData')}</div> : <div className="mt-4 space-y-4">
                        {vFor(diagnosticPayloadSections.value, (section) => (<div key={section.key}>
                            <div className="mb-2 text-xs font-bold uppercase tracking-wider surface-muted">{diagnosticPayloadLabel(section.key)}</div>
                            <pre className="max-h-[520px] overflow-auto rounded-lg border border-[var(--surface-edge)] surface-field p-4 text-xs text-gray-800 dark:text-gray-100"><code>{prettyJSON(section.value)}</code></pre>
                          </div>))}
                      </div>}
                  </div>
                  {detail.value.routing_diagnostics ? <div className="surface-subcard p-6">
                      <h3 className="text-sm font-black uppercase tracking-wider text-gray-900 dark:text-white">{t('admin.ops.errorDetail.routingDiagnostics')}</h3>
                      {detail.value.routing_diagnostics.selection_decision ? <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
                          <dt className="surface-muted">{t('admin.ops.errorDetail.candidatePool')}</dt>
                          <dd data-testid="candidate-pool">
                            {detail.value.routing_diagnostics.candidate_pool ?? t('admin.ops.errorDetail.unknownDiagnostic')}
                          </dd>
                          <dt className="surface-muted">{t('admin.ops.errorDetail.selectionReason')}</dt>
                          <dd data-testid="selection-reason">
                            {detail.value.routing_diagnostics.selection_reason || t('admin.ops.errorDetail.unknownDiagnostic')}
                          </dd>
                        </dl> : null}
                      <pre className="mt-4 max-h-[360px] overflow-auto rounded-lg border border-[var(--surface-edge)] surface-field p-4 text-xs text-gray-800 dark:text-gray-100"><code>{prettyObject(detail.value.routing_diagnostics)}</code></pre>
                    </div> : null}
                  {showUpstreamList.value ? <div className="surface-subcard p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-black uppercase tracking-wider text-gray-900 dark:text-white">{t('admin.ops.errorDetails.upstreamErrors')}</h3>
                        {correlatedUpstreamLoading.value ? <div className="text-xs surface-muted">{t('common.loading')}</div> : null}
                      </div>
                      {!correlatedUpstreamLoading.value && !correlatedUpstreamErrors.value.length ? <div className="mt-3 text-sm surface-muted">{t('common.noData')}</div> : <div className="mt-4 space-y-3">
                          {vFor(correlatedUpstreamErrors.value, (ev, idx) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-field p-4" key={ev.id}>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs font-black text-gray-900 dark:text-white">
                                  {" #"}
                                  {idx + 1}
                                  {" "}
                                  {ev.type ? <span className="ml-2 rounded-md border border-[var(--surface-edge)] px-2 py-0.5 font-mono text-[10px] font-bold surface-muted">{ev.type}</span> : null}
                                </div>
                                <div className="flex items-center gap-2">
                                  <div className="font-mono text-xs tabular-nums surface-muted">{ev.status_code ?? '—'}</div>
                                  <button className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[10px] font-bold text-primary-700 hover:bg-primary-50/25 disabled:cursor-not-allowed disabled:opacity-60 dark:text-primary-200 dark:hover:surface-hover surface-control"
                                    type="button"
                                    disabled={!getUpstreamResponsePreview(ev)}
                                    title={getUpstreamResponsePreview(ev) ? '' : t('common.noData')}
                                    onClick={($event: any) => toggleUpstreamDetail(ev.id)}>
                                    <Icon name={expandedUpstreamDetailIds.value.has(ev.id) ? 'chevronDown' : 'chevronRight'} size="xs" strokeWidth={2} />
                                    <span>
                                      {expandedUpstreamDetailIds.value.has(ev.id)
                              ? t('admin.ops.errorDetail.responsePreview.collapse')
                              : t('admin.ops.errorDetail.responsePreview.expand')}
                                    </span>
                                  </button>
                                </div>
                              </div>
                              <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 surface-muted">
                                <div>
                                  <span className="surface-muted">{t('admin.ops.errorDetail.upstreamEvent.status')}:</span>
                                  <span className="ml-1 font-mono">{ev.status_code ?? '—'}</span>
                                </div>
                                <div>
                                  <span className="surface-muted">{t('admin.ops.errorDetail.upstreamEvent.requestId')}:</span>
                                  <span className="ml-1 font-mono">{ev.request_id || ev.client_request_id || '—'}</span>
                                </div>
                              </div>
                              {ev.message ? <div className="mt-3 break-words text-sm font-medium text-gray-900 dark:text-white">{ev.message}</div> : null}
                              {expandedUpstreamDetailIds.value.has(ev.id) ? <pre className="mt-3 max-h-[240px] overflow-auto rounded-lg border border-[var(--surface-edge)] surface-field p-3 text-xs text-gray-800 dark:text-gray-100"><code>{prettyJSON(getUpstreamResponsePreview(ev))}</code></pre> : null}
                            </div>))}
                        </div>}
                    </div> : null}
                </div>}
            </DetailContentHost>
    </>
  )
}
