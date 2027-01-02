/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<OpsErrorLog[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const [q, setQ] = useState('')
  const [statusCode, setStatusCode] = useState<number | 'other' | null>(null)
  const [phase, setPhase] = useState<string>('')
  const [errorOwner, setErrorOwner] = useState<string>('')
  const [viewMode, setViewMode] = useState<'errors' | 'excluded' | 'all'>('errors')

  const [sortBy, setSortBy] = useState('created_at')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  const pageRef = useRef(page)
  pageRef.current = page
  const pageSizeRef = useRef(pageSize)
  pageSizeRef.current = pageSize
  const qRef = useRef(q)
  qRef.current = q
  const statusCodeRef = useRef(statusCode)
  statusCodeRef.current = statusCode
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const errorOwnerRef = useRef(errorOwner)
  errorOwnerRef.current = errorOwner
  const viewModeRef = useRef(viewMode)
  viewModeRef.current = viewMode
  const sortByRef = useRef(sortBy)
  sortByRef.current = sortBy
  const sortOrderRef = useRef(sortOrder)
  sortOrderRef.current = sortOrder
  const searchTimeout = useRef<number | null>(null)

  const modalTitle = props.errorType === 'upstream' ? t('admin.ops.errorDetails.upstreamErrors') : t('admin.ops.errorDetails.requestErrors')

  const statusCodeSelectOptions = (() => {
    const codes = [400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504, 529]
    return [
      { value: null, label: t('common.all') },
      ...codes.map((c) => ({ value: c, label: String(c) })),
      { value: 'other', label: t('admin.ops.errorDetails.statusCodeOther') || 'Other' }
    ]
  })()

  const ownerSelectOptions = [
    { value: '', label: t('common.all') },
    { value: 'provider', label: t('admin.ops.errorDetails.owner.provider') || 'provider' },
    { value: 'client', label: t('admin.ops.errorDetails.owner.client') || 'client' },
    { value: 'platform', label: t('admin.ops.errorDetails.owner.platform') || 'platform' }
  ]

  const viewModeSelectOptions = [
    { value: 'errors', label: t('admin.ops.errorDetails.viewErrors') || 'errors' },
    { value: 'excluded', label: t('admin.ops.errorDetails.viewExcluded') || 'excluded' },
    { value: 'all', label: t('common.all') }
  ]

  const phaseSelectOptions = [
    { value: '', label: t('common.all') },
    { value: 'request', label: t('admin.ops.errorDetails.phase.request') || 'request' },
    { value: 'auth', label: t('admin.ops.errorDetails.phase.auth') || 'auth' },
    { value: 'account_auth', label: t('admin.ops.errorDetails.phase.account_auth') || 'account_auth' },
    { value: 'routing', label: t('admin.ops.errorDetails.phase.routing') || 'routing' },
    { value: 'upstream', label: t('admin.ops.errorDetails.phase.upstream') || 'upstream' },
    { value: 'network', label: t('admin.ops.errorDetails.phase.network') || 'network' },
    { value: 'internal', label: t('admin.ops.errorDetails.phase.internal') || 'internal' }
  ]

  function close() {
    emit('update:show', false)
  }

  const fetchErrorLogs = useCallback(async () => {
    const current = propsRef.current
    if (!current.show) return

    setLoading(true)
    try {
      const params: Record<string, any> = {
        page: pageRef.current,
        page_size: pageSizeRef.current,
        view: viewModeRef.current,
        sort_by: sortByRef.current,
        sort_order: sortOrderRef.current
      }
      Object.assign(params, buildOpsErrorTimeParams(current.timeRange, current.customStartTime, current.customEndTime))

      if (current.timeRange === 'custom') {
        if (current.customStartTime && current.customEndTime) {
          params.start_time = current.customStartTime
          params.end_time = current.customEndTime
          delete params.time_range
        } else {
          // Safety fallback: avoid sending time_range=custom (backend doesn't support it)
          params.time_range = '1h'
        }
      }

      const platform = String(current.platform || '').trim()
      if (platform) params.platform = platform
      if (typeof current.groupId === 'number' && current.groupId > 0) params.group_id = current.groupId

      if (qRef.current.trim()) params.q = qRef.current.trim()
      if (statusCodeRef.current === 'other') params.status_codes_other = '1'
      else if (typeof statusCodeRef.current === 'number') params.status_codes = String(statusCodeRef.current)

      const phaseVal = String(phaseRef.current || '').trim()
      if (phaseVal) params.phase = phaseVal

      const ownerVal = String(errorOwnerRef.current || '').trim()
      if (ownerVal) params.error_owner = ownerVal

      const res = current.errorType === 'upstream'
        ? await opsAPI.listUpstreamErrors(params)
        : await opsAPI.listRequestErrors(params)
      setRows(res.items || [])
      setTotal(res.total || 0)
    } catch (err) {
      console.error('[OpsErrorDetailsModal] Failed to fetch error logs', err)
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  function resetFilters() {
    qRef.current = ''
    statusCodeRef.current = null
    phaseRef.current = propsRef.current.errorType === 'upstream' ? 'upstream' : ''
    errorOwnerRef.current = ''
    viewModeRef.current = 'errors'
    pageRef.current = 1
    setQ('')
    setStatusCode(null)
    setPhase(propsRef.current.errorType === 'upstream' ? 'upstream' : '')
    setErrorOwner('')
    setViewMode('errors')
    setPage(1)
    void fetchErrorLogs()
  }

  function onSort(nextSortBy: string, nextSortOrder: 'asc' | 'desc') {
    sortByRef.current = nextSortBy
    sortOrderRef.current = nextSortOrder
    pageRef.current = 1
    setSortBy(nextSortBy)
    setSortOrder(nextSortOrder)
    setPage(1)
    void fetchErrorLogs()
  }

  const previousShow = useRef(props.show)
  useEffect(() => {
    if (props.show === previousShow.current) return
    previousShow.current = props.show
    if (!props.show) return
    if (props.resumeState) return
    pageRef.current = 1
    pageSizeRef.current = 10
    setPage(1)
    setPageSize(10)
    resetFilters()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  const previousTimeProps = useRef({
    timeRange: props.timeRange,
    customStartTime: props.customStartTime,
    customEndTime: props.customEndTime,
    platform: props.platform,
    groupId: props.groupId
  })
  useEffect(() => {
    const prev = previousTimeProps.current
    const next = { timeRange: props.timeRange, customStartTime: props.customStartTime, customEndTime: props.customEndTime, platform: props.platform, groupId: props.groupId }
    previousTimeProps.current = next
    const changed = next.timeRange !== prev.timeRange || next.customStartTime !== prev.customStartTime || next.customEndTime !== prev.customEndTime || next.platform !== prev.platform || next.groupId !== prev.groupId
    if (!changed || !propsRef.current.show) return
    pageRef.current = 1
    setPage(1)
    void fetchErrorLogs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.timeRange, props.customStartTime, props.customEndTime, props.platform, props.groupId])

  const previousPaging = useRef({ page, pageSize })
  useEffect(() => {
    const prev = previousPaging.current
    previousPaging.current = { page, pageSize }
    if ((prev.page === page && prev.pageSize === pageSize) || !propsRef.current.show) return
    void fetchErrorLogs()
  }, [page, pageSize, fetchErrorLogs])

  const previousQ = useRef(q)
  useEffect(() => {
    if (previousQ.current === q) return
    previousQ.current = q
    if (!propsRef.current.show) return
    if (searchTimeout.current) window.clearTimeout(searchTimeout.current)
    searchTimeout.current = window.setTimeout(() => {
      pageRef.current = 1
      setPage(1)
      void fetchErrorLogs()
    }, 350)
  }, [q, fetchErrorLogs])

  const previousFilterValues = useRef({ statusCode, phase, errorOwner, viewMode })
  useEffect(() => {
    const prev = previousFilterValues.current
    previousFilterValues.current = { statusCode, phase, errorOwner, viewMode }
    if ((prev.statusCode === statusCode && prev.phase === phase && prev.errorOwner === errorOwner && prev.viewMode === viewMode) || !propsRef.current.show) return
    pageRef.current = 1
    setPage(1)
    void fetchErrorLogs()
  }, [statusCode, phase, errorOwner, viewMode, fetchErrorLogs])

  useEffect(() => () => {
    if (searchTimeout.current) window.clearTimeout(searchTimeout.current)
  }, [])

  return (
    <>
      <BaseDialog open={props.show} title={modalTitle} width="full" onClose={close}>
        <div className="flex h-full min-h-0 flex-col">
          <div className="mb-4 shrink-0 border-b border-[var(--surface-edge)] pb-4">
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
                    value={q ?? ''}
                    onChange={($event: any) => setQ($event.target.value)} />
                </div>
              </div>
              <div className="compact-select">
                <Select value={statusCode}
                  options={statusCodeSelectOptions}
                  onChange={($event: any) => setStatusCode($event as any)} />
              </div>
              <div className="compact-select">
                <Select value={phase}
                  options={phaseSelectOptions}
                  onChange={($event: any) => setPhase(String($event ?? ''))} />
              </div>
              <div className="compact-select">
                <Select value={errorOwner}
                  options={ownerSelectOptions}
                  onChange={($event: any) => setErrorOwner(String($event ?? ''))} />
              </div>
              <div className="compact-select">
                <Select value={viewMode}
                  options={viewModeSelectOptions}
                  onChange={($event: any) => setViewMode($event as any)} />
              </div>
              <div className="flex items-center justify-end">
                <button className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors hover:surface-hover surface-control surface-muted"
                  type="button"
                  onClick={resetFilters}>{t('common.reset')}</button>
              </div>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="mb-2 shrink-0 text-xs surface-muted">{t('admin.ops.errorDetails.total')}{" "}{total}</div>
            <OpsErrorLogTable className="min-h-0 flex-1"
              summaryFirst
              rows={rows}
              total={total}
              loading={loading}
              page={page}
              pageSize={pageSize}
              onOpenErrorDetail={($event: any) => emit('openErrorDetail', $event)}
              onSort={onSort}
              onUpdatePage={($event: any) => { pageRef.current = $event; setPage($event) }}
              onUpdatePageSize={($event: any) => { pageSizeRef.current = $event; setPageSize($event) }} />
          </div>
        </div>
      </BaseDialog>
    </>
  )
}
