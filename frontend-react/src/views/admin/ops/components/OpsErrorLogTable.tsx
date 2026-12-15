/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsErrorLogTable.vue
import { useSetup, ref, computed, useI18n, cls, sty } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import type { OpsErrorLog } from '@/api/admin/ops'
import type { Column } from '@/components/common/types'
import { getSeverityClass, formatDateTime } from '../utils/opsFormatters'
import { mapErrorCategory } from '@/utils/errorCategory'
import { mapErrorSortKey, statusCodeBadgeClass } from '@/utils/errorBadges'
import IpGeoBatchToolbar from '@/components/common/IpGeoBatchToolbar'
import { DataTable } from '@/components/common/DataTable'
import { Icon } from '@/components/common/Icon'
import IpGeoCell from '@/components/common/IpGeoCell'
import VueEmptyState from '@/components/common/VueEmptyState'
import { Pagination } from '@/components/common/Pagination'

interface Emits {
  (e: 'openErrorDetail', id: number): void
  (e: 'update:page', value: number): void
  (e: 'update:pageSize', value: number): void
  (e: 'ipGeoBatchFailed'): void
  (e: 'sort', sortBy: string, sortOrder: 'asc' | 'desc'): void
  (e: 'userClick', userId: number, email?: string): void
}

interface Props {
  rows: OpsErrorLog[]
  total: number
  loading: boolean
  page: number
  pageSize: number
  /** 用户邮箱可点击(emit userClick),仅在有弹窗承接的使用方开启 */
  userClickable?: boolean
  /** 列设置:仅显示这些 key 的列;不传则全量 */
  visibleColumnKeys?: string[]
  /** 运维弹窗优先展示时间和响应内容 */
  summaryFirst?: boolean
  /** Keep filters and pagination outside the bounded table viewport. */
  workspace?: boolean
  compact?: boolean
  hideIpGeoToolbar?: boolean
  activeRowKey?: number

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsErrorLogTable(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const appStore = useAppStore()
    const copiedUserAgent = ref<string | null>(null)

    const copyUserAgent = async (userAgent: string) => {
      try {
        await navigator.clipboard.writeText(userAgent)
        copiedUserAgent.value = userAgent
        appStore.showSuccess(t('admin.usage.userAgentCopied'))
        window.setTimeout(() => {
          if (copiedUserAgent.value === userAgent) copiedUserAgent.value = null
        }, 2000)
      } catch {
        appStore.showError(t('common.copyFailed'))
      }
    }

    // 列序对齐管理端用量明细:身份(用户→Key→账号)→ 请求形态(平台→模型→端点→分组→类型)
    // → 结果(状态→消息)→ 时间→UA→IP→操作
    const allColumns = computed<Column[]>(() => [
      { key: 'user', label: t('admin.ops.errorLog.user') },
      { key: 'api_key', label: t('admin.ops.errorLog.apiKey') },
      { key: 'account', label: t('admin.ops.errorLog.account') },
      { key: 'platform', label: t('admin.ops.errorLog.platform') },
      { key: 'model', label: t('admin.ops.errorLog.model'), sortable: true },
      { key: 'endpoint', label: t('admin.ops.errorLog.endpoint') },
      { key: 'group', label: t('admin.ops.errorLog.group') },
      { key: 'type', label: t('admin.ops.errorLog.type') },
      { key: 'category', label: t('usage.errors.category') },
      { key: 'status', label: t('admin.ops.errorLog.status'), sortable: true },
      { key: 'message', label: t('admin.ops.errorLog.message') },
      { key: 'created_at', label: t('admin.ops.errorLog.time'), sortable: true },
      { key: 'user_agent', label: t('usage.userAgent') },
      { key: 'client_ip', label: t('admin.ops.errorLog.ip') },
      { key: 'actions', label: t('admin.ops.errorLog.action') },
    ])

    // 传入 visibleColumnKeys 时按其过滤(列设置);未传则全量(Ops 弹窗等使用方)
    const columns = computed<Column[]>(() => {
      const visibleColumns = props.visibleColumnKeys
        ? allColumns.value.filter((c) => props.visibleColumnKeys!.includes(c.key))
        : allColumns.value
      if (props.compact) return [
        ...visibleColumns.filter(column => column.key === 'created_at'),
        ...visibleColumns.filter(column => column.key !== 'created_at'),
      ]
      if (!props.summaryFirst) return visibleColumns

      return [
        ...visibleColumns.filter((c) => c.key === 'created_at'),
        ...visibleColumns.filter((c) => c.key === 'message'),
        ...visibleColumns.filter((c) => c.key !== 'created_at' && c.key !== 'message'),
      ]
    })

    const compactWidths: Record<string, number> = { created_at: 124, user: 140, account: 140, model: 160, category: 100, status: 120, message: 240 }
    const compactTableWidth = computed(() => columns.value.reduce((width, column) => width + (compactWidths[column.key] ?? 160), 0))

    function isUpstreamRow(log: OpsErrorLog): boolean {
      const phase = String(log.phase || '').toLowerCase()
      const owner = String(log.error_owner || '').toLowerCase()
      return phase === 'upstream' && owner === 'provider'
    }

    function hasModelMapping(log: OpsErrorLog): boolean {
      const requested = String(log.requested_model || '').trim()
      const upstream = String(log.upstream_model || '').trim()
      return !!requested && !!upstream && requested !== upstream
    }

    function displayModel(log: OpsErrorLog): string {
      const upstream = String(log.upstream_model || '').trim()
      if (upstream) return upstream
      const requested = String(log.requested_model || '').trim()
      if (requested) return requested
      return String(log.model || '').trim()
    }

    function formatRequestType(type: number | null | undefined): string {
      switch (type) {
        case 1: return t('admin.ops.errorLog.requestTypeSync')
        case 2: return t('admin.ops.errorLog.requestTypeStream')
        case 3: return t('admin.ops.errorLog.requestTypeWs')
        default: return ''
      }
    }

    // 徽章配色对齐用量明细(UsageTable)的 bg-X-100/text-X-800 体系
    function getTypeBadge(log: OpsErrorLog): { label: string; className: string } {
      const phase = String(log.phase || '').toLowerCase()
      const owner = String(log.error_owner || '').toLowerCase()

      if (isUpstreamRow(log)) {
        return { label: t('admin.ops.errorLog.typeUpstream'), className: 'bg-red-100/[0.15] text-red-800 dark:bg-red-900/25 dark:text-red-200' }
      }
      if (phase === 'request' && owner === 'client') {
        return { label: t('admin.ops.errorLog.typeRequest'), className: 'bg-amber-100/[0.15] text-amber-800 dark:bg-amber-900/25 dark:text-amber-200' }
      }
      if (phase === 'auth' && owner === 'client') {
        return { label: t('admin.ops.errorLog.typeAuth'), className: 'bg-blue-100/[0.15] text-blue-800 dark:bg-blue-900/25 dark:text-blue-200' }
      }
      if (phase === 'account_auth') {
        return { label: t('admin.ops.errorLog.typeAccountAuth'), className: 'bg-orange-100/[0.15] text-orange-800 dark:bg-orange-900/25 dark:text-orange-200' }
      }
      if (phase === 'routing' && owner === 'platform') {
        return { label: t('admin.ops.errorLog.typeRouting'), className: 'bg-purple-100/[0.15] text-purple-800 dark:bg-purple-900/25 dark:text-purple-200' }
      }
      if (phase === 'internal' && owner === 'platform') {
        return { label: t('admin.ops.errorLog.typeInternal'), className: 'border border-[var(--surface-edge)] text-gray-800 dark:text-gray-200' }
      }

      const fallback = phase || owner || t('common.unknown')
      return { label: fallback, className: 'border border-[var(--surface-edge)] text-gray-800 dark:text-gray-200' }
    }

    interface Props {
      rows: OpsErrorLog[]
      total: number
      loading: boolean
      page: number
      pageSize: number
      /** 用户邮箱可点击(emit userClick),仅在有弹窗承接的使用方开启 */
      userClickable?: boolean
      /** 列设置:仅显示这些 key 的列;不传则全量 */
      visibleColumnKeys?: string[]
      /** 运维弹窗优先展示时间和响应内容 */
      summaryFirst?: boolean
      /** Keep filters and pagination outside the bounded table viewport. */
      workspace?: boolean
      compact?: boolean
      hideIpGeoToolbar?: boolean
      activeRowKey?: number
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    function onSort(key: string, order: 'asc' | 'desc') {
      emit('sort', mapErrorSortKey(key), order)
    }

    const getStatusClass = statusCodeBadgeClass

    function formatSmartMessage(msg: string): string {
      if (!msg) return ''

      if (msg.startsWith('{') || msg.startsWith('[')) {
        try {
          const obj = JSON.parse(msg)
          if (obj?.error?.message) return String(obj.error.message)
          if (obj?.message) return String(obj.message)
          if (obj?.detail) return String(obj.detail)
          if (typeof obj === 'object') return JSON.stringify(obj).substring(0, 150)
        } catch {
          // ignore parse error
        }
      }

      if (msg.includes('context deadline exceeded')) return t('admin.ops.errorLog.commonErrors.contextDeadlineExceeded')
      if (msg.includes('connection refused')) return t('admin.ops.errorLog.commonErrors.connectionRefused')
      if (msg.toLowerCase().includes('rate limit')) return t('admin.ops.errorLog.commonErrors.rateLimit')

      return msg.length > 200 ? msg.substring(0, 200) + '...' : msg
    }

    return { emit, onSort, t, getTypeBadge, hasModelMapping, displayModel, getStatusClass, formatRequestType, formatSmartMessage, copyUserAgent, compactTableWidth, columns, copiedUserAgent }
  }, props)
  const { emit, onSort, t, getTypeBadge, hasModelMapping, displayModel, getStatusClass, formatRequestType, formatSmartMessage, copyUserAgent, compactTableWidth, columns, copiedUserAgent } = $s
  return (
    <>
      <div className={cls("flex h-full min-h-0 flex-col", { 'error-compact': props.compact, 'workspace-body gap-4': props.workspace }, props.className)}
              style={sty({ '--error-table-width': compactTableWidth.value + 'px' })}>
              <div className={cls("card flex min-h-0 flex-1 flex-col overflow-hidden", { 'workspace-table-card workspace-shell': props.workspace })}>
                {!props.hideIpGeoToolbar ? <IpGeoBatchToolbar className={cls({ 'workspace-fixed': props.workspace })}
                    ips={props.rows.map((r) => r.client_ip)}
                    onFailed={($event: any) => emit('ipGeoBatchFailed')} /> : null}
                <DataTable className={cls({ 'workspace-table-viewport': props.workspace })}
                  columns={columns.value}
                  data={props.rows}
                  loading={props.loading}
                  activeRowKey={props.activeRowKey}
                  clickableRows
                  serverSideSort
                  defaultSortKey="created_at"
                  defaultSortOrder="desc"
                  onSortChange={onSort}
                  onRowClick={(row) => emit('openErrorDetail', row.id)}
                  slots={{ "cell-created_at": ({ row }: any) => (<Fragment>{props.compact ? <button className="text-left text-sm tabular-nums text-primary-600 underline decoration-dotted surface-control"
                        type="button"
                        aria-label={t('inspection.view')}
                        onClick={($event: any) => { $event.stopPropagation(); emit('openErrorDetail', row.id) }}>{formatDateTime(row.created_at)}</button> : <span className="text-sm tabular-nums surface-muted" title={row.request_id || row.client_request_id}>{formatDateTime(row.created_at)}</span>}</Fragment>), "cell-type": ({ row }: any) => (<Fragment><span className={cls("inline-flex items-center rounded px-2 py-0.5 text-xs font-medium", getTypeBadge(row).className)}>{getTypeBadge(row).label}</span></Fragment>), "cell-endpoint": ({ row }: any) => (<Fragment><div className="max-w-[320px] space-y-1 text-xs">
                      <div className="break-all surface-muted">
                        <span className="font-medium surface-muted">{t('usage.inbound')}:</span>
                        <span className="ml-1">{row.inbound_endpoint?.trim() || '-'}</span>
                      </div>
                      {row.upstream_endpoint ? <div className="break-all surface-muted">
                          <span className="font-medium surface-muted">{t('usage.upstream')}:</span>
                          <span className="ml-1">{row.upstream_endpoint?.trim() || '-'}</span>
                        </div> : null}
                    </div></Fragment>), "cell-platform": ({ row }: any) => (<Fragment><span className="text-sm text-gray-900 dark:text-white">{row.platform || '-'}</span></Fragment>), "cell-model": ({ row }: any) => (<Fragment>{hasModelMapping(row) ? <div className="space-y-0.5 text-xs">
                        <div className="break-all font-medium text-gray-900 dark:text-white">{row.requested_model}</div>
                        <div className="break-all surface-muted"><span className="mr-0.5">↳</span>{row.upstream_model}</div>
                      </div> : displayModel(row) ? <span className="text-sm font-medium text-gray-900 dark:text-white">{displayModel(row)}</span> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-group": ({ row }: any) => (<Fragment>{row.group_id ? <span className="inline-flex items-center rounded px-2 py-0.5 text-xs font-medium bg-indigo-100/[0.15] text-indigo-800 dark:bg-indigo-900/25 dark:text-indigo-200"
                        title={t('admin.ops.errorLog.id') + ' ' + row.group_id}>{row.group_name || '#' + row.group_id}</span> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-user": ({ row }: any) => (<Fragment>{row.user_id ? <div className={cls("text-sm", props.compact ? 'max-w-[180px]' : '')}>
                        {props.userClickable && row.user_email ? <button className="max-w-full truncate font-medium text-primary-600 underline decoration-dashed underline-offset-2 transition-colors hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                            title={row.user_email + ' · ' + t('admin.usage.clickToViewBalance')}
                            onClick={($event: any) => { $event.stopPropagation(); emit('userClick', row.user_id, row.user_email) }}>{row.user_email}</button> : <span className={cls("font-medium text-gray-900 dark:text-white", props.compact ? 'block truncate' : '')}
                            title={row.user_email}>{row.user_email || '#' + row.user_id}</span>}
                        {!props.compact ? <span className="ml-1 surface-muted">#{row.user_id}</span> : null}
                        {props.compact && !columns.value.some(column => column.key === 'api_key') ? <div className="truncate text-xs surface-muted" title={row.api_key_name}>
                            {row.api_key_name || (row.api_key_id ? '#' + row.api_key_id : '—')}
                            {" "}
                            {row.api_key_deleted ? <span>{" · "}{t('admin.ops.errorLog.keyDeletedBadge')}</span> : null}
                          </div> : null}
                      </div> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-api_key": ({ row }: any) => (<Fragment>{row.api_key_id || row.api_key_name ? <div className="text-sm">
                        <span className="text-gray-900 dark:text-white">{row.api_key_name || '#' + row.api_key_id}</span>
                        {row.api_key_deleted ? <span className="ml-1 inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-rose-100/[0.15] text-rose-600 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/20 dark:text-rose-400 dark:ring-rose-500/30">{t('admin.ops.errorLog.keyDeletedBadge')}</span> : null}
                      </div> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-account": ({ row }: any) => (<Fragment>{row.account_id ? <span className={cls("text-sm text-gray-900 dark:text-white", props.compact ? 'block max-w-[160px] truncate' : '')}
                        title={(row.account_name || '') + ' · ' + t('admin.ops.errorLog.accountId') + ' ' + row.account_id}>{row.account_name || '#' + row.account_id}</span> : <span className="text-sm surface-muted">-</span>}{props.compact && !columns.value.some(column => column.key === 'group') ? <div className="max-w-[160px] truncate text-xs surface-muted" title={row.group_name}>{row.group_name || (row.group_id ? '#' + row.group_id : '—')}</div> : null}</Fragment>), "cell-category": ({ row }: any) => (<Fragment><span className="text-sm text-gray-900 dark:text-white">{t('usage.errors.categories.' + mapErrorCategory(row.phase, row.type))}</span></Fragment>), "cell-status": ({ row }: any) => (<Fragment><div className="flex items-center gap-1.5">
                      <span className={cls("inline-flex items-center rounded px-2 py-0.5 text-xs font-medium tabular-nums", getStatusClass(row.status_code))}>{row.status_code}</span>
                      {row.severity ? <span className={cls(['rounded px-1.5 py-0.5 text-[10px] font-medium', getSeverityClass(row.severity)])}>{row.severity}</span> : null}
                      {row.request_type != null && row.request_type > 0 ? <span className="inline-flex items-center rounded border border-[var(--surface-edge)] px-2 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-200">{formatRequestType(row.request_type)}</span> : null}
                    </div></Fragment>), "cell-message": ({ row }: any) => (<Fragment>{row.message ? <span className="block max-w-[280px] truncate text-sm surface-muted" title={row.message}>{formatSmartMessage(row.message) || '-'}</span> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-user_agent": ({ row }: any) => (<Fragment>{row.user_agent ? <div className="flex max-w-[320px] items-center gap-1.5" onClick={($event: any) => { $event.stopPropagation() }}>
                        <span className="truncate text-sm surface-muted" title={row.user_agent}>{row.user_agent}</span>
                        <button className={cls("shrink-0 rounded p-0.5 transition-colors hover:surface-hover hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted", copiedUserAgent.value === row.user_agent ? 'text-green-500 hover:text-green-500' : '')}
                          type="button"
                          title={copiedUserAgent.value === row.user_agent ? t('keys.copied') : t('keys.copyToClipboard')}
                          onClick={($event: any) => copyUserAgent(row.user_agent)}>
                          <Icon className="h-3.5 w-3.5" name={copiedUserAgent.value === row.user_agent ? 'check' : 'copy'} size="sm" />
                        </button>
                      </div> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-client_ip": ({ row }: any) => (<Fragment><div onClick={($event: any) => { $event.stopPropagation() }}>
                      {row.client_ip ? <div>
                          <span className="text-sm font-mono surface-muted">{row.client_ip}</span>
                          <IpGeoCell ip={row.client_ip} />
                        </div> : <span className="text-sm surface-muted">-</span>}
                    </div></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><button className="rounded p-1 transition-colors hover:surface-hover hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                      type="button"
                      title={t('admin.ops.errorLog.details')}
                      onClick={($event: any) => { $event.stopPropagation(); emit('openErrorDetail', row.id) }}>
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
                      </svg>
                    </button></Fragment>), "empty": () => (<Fragment><VueEmptyState message={t('admin.ops.errorLog.noErrors')} /></Fragment>) }} />
              </div>
              <div className={cls("flex-shrink-0", { 'workspace-fixed': props.workspace })}>
                {props.workspace || props.total > 0 ? <Pagination total={props.total}
                    page={props.page}
                    pageSize={props.pageSize}
                    onPageChange={($event: any) => emit('update:page', $event)}
                    onPageSizeChange={($event: any) => emit('update:pageSize', $event)} /> : null}
              </div>
            </div>
    </>
  )
}
