/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsErrorDetailsModal.vue
import { useSetup, ref, computed, watch, useI18n } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { opsAPI, type OpsErrorLog } from '@/api/admin/ops'
import { buildOpsErrorTimeParams } from '../utils/opsErrorParams'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import OpsErrorLogTable from '@/views/admin/ops/components/OpsErrorLogTable'

interface Props {
  show: boolean
  timeRange: string
  customStartTime?: string | null
  customEndTime?: string | null
  platform?: string
  groupId?: number | null
  errorType: 'request' | 'upstream'
  resumeState?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsErrorDetailsModal(props: Props) {
  const $s = useSetup((props: Props) => {


    interface Props {
      show: boolean
      timeRange: string
      customStartTime?: string | null
      customEndTime?: string | null
      platform?: string
      groupId?: number | null
      errorType: 'request' | 'upstream'
      resumeState?: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()

    const loading = ref(false)
    const rows = ref<OpsErrorLog[]>([])
    const total = ref(0)
    const page = ref(1)
    const pageSize = ref(10)

    const q = ref('')
    const statusCode = ref<number | 'other' | null>(null)
    const phase = ref<string>('')
    const errorOwner = ref<string>('')
    const viewMode = ref<'errors' | 'excluded' | 'all'>('errors')

    const modalTitle = computed(() => {
      return props.errorType === 'upstream' ? t('admin.ops.errorDetails.upstreamErrors') : t('admin.ops.errorDetails.requestErrors')
    })

    const statusCodeSelectOptions = computed(() => {
      const codes = [400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504, 529]
      return [
        { value: null, label: t('common.all') },
        ...codes.map((c) => ({ value: c, label: String(c) })),
        { value: 'other', label: t('admin.ops.errorDetails.statusCodeOther') || 'Other' }
      ]
    })

    const ownerSelectOptions = computed(() => {
      return [
        { value: '', label: t('common.all') },
        { value: 'provider', label: t('admin.ops.errorDetails.owner.provider') || 'provider' },
        { value: 'client', label: t('admin.ops.errorDetails.owner.client') || 'client' },
        { value: 'platform', label: t('admin.ops.errorDetails.owner.platform') || 'platform' }
      ]
    })

    const viewModeSelectOptions = computed(() => {
      return [
        { value: 'errors', label: t('admin.ops.errorDetails.viewErrors') || 'errors' },
        { value: 'excluded', label: t('admin.ops.errorDetails.viewExcluded') || 'excluded' },
        { value: 'all', label: t('common.all') }
      ]
    })

    const phaseSelectOptions = computed(() => {
      const options = [
        { value: '', label: t('common.all') },
        { value: 'request', label: t('admin.ops.errorDetails.phase.request') || 'request' },
        { value: 'auth', label: t('admin.ops.errorDetails.phase.auth') || 'auth' },
        { value: 'account_auth', label: t('admin.ops.errorDetails.phase.account_auth') || 'account_auth' },
        { value: 'routing', label: t('admin.ops.errorDetails.phase.routing') || 'routing' },
        { value: 'upstream', label: t('admin.ops.errorDetails.phase.upstream') || 'upstream' },
        { value: 'network', label: t('admin.ops.errorDetails.phase.network') || 'network' },
        { value: 'internal', label: t('admin.ops.errorDetails.phase.internal') || 'internal' }
      ]
      return options
    })

    function close() {
      emit('update:show', false)
    }

    const sortBy = ref('created_at')
    const sortOrder = ref<'asc' | 'desc'>('desc')

    function onSort(nextSortBy: string, nextSortOrder: 'asc' | 'desc') {
      sortBy.value = nextSortBy
      sortOrder.value = nextSortOrder
      page.value = 1
      void fetchErrorLogs()
    }

    async function fetchErrorLogs() {
      if (!props.show) return

      loading.value = true
      try {
        const params: Record<string, any> = {
          page: page.value,
          page_size: pageSize.value,
          view: viewMode.value,
          sort_by: sortBy.value,
          sort_order: sortOrder.value
        }
        Object.assign(params, buildOpsErrorTimeParams(props.timeRange, props.customStartTime, props.customEndTime))

        if (props.timeRange === 'custom') {
          if (props.customStartTime && props.customEndTime) {
            params.start_time = props.customStartTime
            params.end_time = props.customEndTime
            delete params.time_range
          } else {
            // Safety fallback: avoid sending time_range=custom (backend doesn't support it)
            params.time_range = '1h'
          }
        }

        const platform = String(props.platform || '').trim()
        if (platform) params.platform = platform
        if (typeof props.groupId === 'number' && props.groupId > 0) params.group_id = props.groupId

        if (q.value.trim()) params.q = q.value.trim()
        if (statusCode.value === 'other') params.status_codes_other = '1'
        else if (typeof statusCode.value === 'number') params.status_codes = String(statusCode.value)

        const phaseVal = String(phase.value || '').trim()
        if (phaseVal) params.phase = phaseVal

        const ownerVal = String(errorOwner.value || '').trim()
        if (ownerVal) params.error_owner = ownerVal

        const res = props.errorType === 'upstream'
          ? await opsAPI.listUpstreamErrors(params)
          : await opsAPI.listRequestErrors(params)
        rows.value = res.items || []
        total.value = res.total || 0
      } catch (err) {
        console.error('[OpsErrorDetailsModal] Failed to fetch error logs', err)
        rows.value = []
        total.value = 0
      } finally {
        loading.value = false
      }
    }

      function resetFilters() {
        q.value = ''
        statusCode.value = null
        phase.value = props.errorType === 'upstream' ? 'upstream' : ''
        errorOwner.value = ''
        viewMode.value = 'errors'
        page.value = 1
        fetchErrorLogs()
      }

    watch(
      () => props.show,
      (open) => {
        if (!open) return
        if (props.resumeState) return
        page.value = 1
        pageSize.value = 10
        resetFilters()
      }
    )

    watch(
      () => [props.timeRange, props.customStartTime, props.customEndTime, props.platform, props.groupId] as const,
      () => {
        if (!props.show) return
        page.value = 1
        fetchErrorLogs()
      }
    )

    watch(
      () => [page.value, pageSize.value] as const,
      () => {
        if (!props.show) return
        fetchErrorLogs()
      }
    )

    let searchTimeout: number | null = null
    watch(
      () => q.value,
      () => {
        if (!props.show) return
        if (searchTimeout) window.clearTimeout(searchTimeout)
        searchTimeout = window.setTimeout(() => {
          page.value = 1
          fetchErrorLogs()
        }, 350)
      }
    )

    watch(
      () => [statusCode.value, phase.value, errorOwner.value, viewMode.value] as const,
      () => {
        if (!props.show) return
        page.value = 1
        fetchErrorLogs()
      }
    )

    return { close, t, resetFilters, emit, onSort, modalTitle, q, statusCode, statusCodeSelectOptions, phase, phaseSelectOptions, errorOwner, ownerSelectOptions, viewMode, viewModeSelectOptions, total, rows, loading, page, pageSize }
  }, props)
  const { close, t, resetFilters, emit, onSort, modalTitle, q, statusCode, statusCodeSelectOptions, phase, phaseSelectOptions, errorOwner, ownerSelectOptions, viewMode, viewModeSelectOptions, total, rows, loading, page, pageSize } = $s
  return (
    <>
      <BaseDialog open={props.show} title={modalTitle.value} width="full" onClose={close}>
              <div className="flex h-full min-h-0 flex-col">
                <div className="mb-4 flex-shrink-0 border-b border-[var(--surface-edge)] pb-4">
                  <div className="grid grid-cols-2 gap-2 md:grid-cols-8">
                    <div className="col-span-2 compact-select">
                      <div className="relative group">
                        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                          <svg className="h-3.5 w-3.5 text-gray-400 transition-colors group-focus-within:text-blue-500"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                          </svg>
                        </div>
                        <input className="w-full rounded-lg border border-[var(--surface-edge)] surface-field py-1.5 pl-9 pr-3 text-xs font-medium transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 surface-muted"
                          type="text"
                          placeholder={t('admin.ops.errorDetails.searchPlaceholder')}
                          value={q.value ?? ''}
                          onChange={($event: any) => { q.value = $event.target.value }} />
                      </div>
                    </div>
                    <div className="compact-select">
                      <Select value={statusCode.value}
                        options={statusCodeSelectOptions.value}
                        onChange={($event: any) => statusCode.value = $event as any} />
                    </div>
                    <div className="compact-select">
                      <Select value={phase.value}
                        options={phaseSelectOptions.value}
                        onChange={($event: any) => phase.value = String($event ?? '')} />
                    </div>
                    <div className="compact-select">
                      <Select value={errorOwner.value}
                        options={ownerSelectOptions.value}
                        onChange={($event: any) => errorOwner.value = String($event ?? '')} />
                    </div>
                    <div className="compact-select">
                      <Select value={viewMode.value}
                        options={viewModeSelectOptions.value}
                        onChange={($event: any) => viewMode.value = $event as any} />
                    </div>
                    <div className="flex items-center justify-end">
                      <button className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors hover:surface-hover surface-control surface-muted"
                        type="button"
                        onClick={resetFilters}>{t('common.reset')}</button>
                    </div>
                  </div>
                </div>
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="mb-2 flex-shrink-0 text-xs surface-muted">{t('admin.ops.errorDetails.total')}{" "}{total.value}</div>
                  <OpsErrorLogTable className="min-h-0 flex-1"
                    summaryFirst
                    rows={rows.value}
                    total={total.value}
                    loading={loading.value}
                    page={page.value}
                    pageSize={pageSize.value}
                    onOpenErrorDetail={($event: any) => emit('openErrorDetail', $event)}
                    onSort={onSort}
                    onUpdatePage={($event: any) => page.value = $event}
                    onUpdatePageSize={($event: any) => pageSize.value = $event} />
                </div>
              </div>
            </BaseDialog>
    </>
  )
}
