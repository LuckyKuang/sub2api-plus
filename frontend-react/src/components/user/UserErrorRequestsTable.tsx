import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { DetailWorkspace } from '@/components/common/DetailWorkspace'
import VueEmptyState from '@/components/common/VueEmptyState'
import { Pagination } from '@/components/common/Pagination'
import UserErrorDetailModal from '@/components/user/UserErrorDetailModal'
import { IpGeoCell } from '@/features/user/components/UserKeyTools'
import { formatDateTime } from '@/utils/format'
import { mapErrorSortKey, numericRequestTypeKind, requestTypeBadgeClass, requestTypeLabelKey, statusCodeBadgeClass } from '@/utils/errorBadges'
import type { UserErrorRequest } from '@/types'
import './UserErrorRequestsTable.css'

interface Props {
  rows: UserErrorRequest[]
  total: number
  loading: boolean
  page: number
  pageSize: number
  workspace?: boolean
  visibleColumnKeys?: string[]
  onPage?: (page: number) => void
  onPageSize?: (pageSize: number) => void
  onSort?: (sortBy: string, sortOrder: 'asc' | 'desc') => void
}

/** Port of components/user/UserErrorRequestsTable.vue */
export default function UserErrorRequestsTable({ rows, total, loading, page, pageSize, workspace, visibleColumnKeys, onPage, onPageSize, onSort }: Props) {
  const { t } = useTranslation()
  const [showDetail, setShowDetail] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const allColumns: DataColumn<UserErrorRequest>[] = useMemo(() => [
    { key: 'created_at', label: t('usage.errors.time'), sortable: true },
    { key: 'key_name', label: t('usage.errors.keyName') },
    { key: 'model', label: t('usage.errors.model'), sortable: true },
    { key: 'endpoint', label: t('usage.errors.endpoint') },
    { key: 'client_ip', label: 'IP' },
    { key: 'group', label: t('admin.usage.group') },
    { key: 'type', label: t('usage.type') },
    { key: 'platform', label: t('usage.errors.platform') },
    { key: 'category', label: t('usage.errors.category') },
    { key: 'status', label: t('usage.errors.status'), sortable: true },
    { key: 'message', label: t('usage.errors.message') },
    { key: 'user_agent', label: t('usage.userAgent') },
  ], [t])
  const columns = useMemo<DataColumn<UserErrorRequest>[]>(() => (visibleColumnKeys ? allColumns.filter(c => visibleColumnKeys.includes(c.key)) : allColumns), [allColumns, visibleColumnKeys])
  const compactWidths: Record<string, number> = { created_at: 124, key_name: 140, model: 160, category: 100, status: 90, message: 240 }
  const compactTableWidth = columns.reduce((width, column) => width + (compactWidths[column.key] ?? 160), 0)

  const requestTypeBadge = (row: UserErrorRequest): { label: string; className: string } | null => {
    const kind = numericRequestTypeKind(row.request_type, row.stream)
    if (!kind) return null
    return { label: t(requestTypeLabelKey(kind)), className: requestTypeBadgeClass(kind) }
  }
  const openDetail = (id: number) => { setSelectedId(id); setShowDetail(true) }
  const statusClass = statusCodeBadgeClass

  return <DetailWorkspace workspace={workspace} show={showDetail} title={t('usage.errors.detail.title')} onClose={() => setShowDetail(false)}
    detail={<UserErrorDetailModal embedded show={showDetail} errorId={selectedId} onClose={() => setShowDetail(false)} />}>
    <div className="error-compact flex min-h-0 flex-1 flex-col gap-4" style={{ '--error-table-width': compactTableWidth + 'px' } as React.CSSProperties}>
      <div className={'card flex min-h-0 flex-1 flex-col overflow-hidden' + (workspace ? ' workspace-shell' : '')}>
        <DataTable<UserErrorRequest>
          className={workspace ? 'workspace-table-viewport' : undefined}
          columns={columns}
          data={rows}
          loading={loading}
          activeRowKey={showDetail ? selectedId : undefined}
          clickableRows
          serverSideSort
          defaultSortKey="created_at"
          defaultSortOrder="desc"
          onSortChange={(key, order) => onSort?.(mapErrorSortKey(key), order)}
          onRowClick={row => openDetail(row.id)}
          slots={{
            'cell-model': ({ row }: { row: UserErrorRequest }) => row.model
              ? <span className="text-sm font-medium text-gray-900 dark:text-white">{row.model}</span>
              : <span className="text-sm surface-muted">-</span>,
            'cell-key_name': ({ row }: { row: UserErrorRequest }) => <div className="text-sm">
              <span className="block max-w-[160px] truncate text-gray-900 dark:text-white" title={row.key_name}>{row.key_name || '-'}</span>
              {row.key_deleted && <span className="ml-1 inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-rose-100/[0.15] text-rose-600 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/20 dark:text-rose-400 dark:ring-rose-500/30">{t('usage.errors.keyDeleted')}</span>}
              {!columns.some(column => column.key === 'group') && <span className="block max-w-[160px] truncate text-xs surface-muted" title={row.group_name}>{row.group_name || '—'}</span>}
            </div>,
            'cell-endpoint': ({ row }: { row: UserErrorRequest }) => <div className="max-w-[320px] text-xs">
              <div className="break-all surface-muted"><span className="font-medium surface-muted">{t('usage.inbound')}:</span><span className="ml-1">{row.inbound_endpoint?.trim() || '-'}</span></div>
            </div>,
            'cell-status': ({ row }: { row: UserErrorRequest }) => <span className={'inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ' + statusClass(row.status_code)}>{row.status_code || '-'}</span>,
            'cell-category': ({ row }: { row: UserErrorRequest }) => <span className="text-sm text-gray-900 dark:text-white">{t('usage.errors.categories.' + row.category)}</span>,
            'cell-message': ({ row }: { row: UserErrorRequest }) => row.message
              ? <span className="block max-w-[280px] truncate text-sm surface-muted" title={row.message}>{row.message}</span>
              : <span className="text-sm surface-muted">-</span>,
            'cell-group': ({ row }: { row: UserErrorRequest }) => row.group_name
              ? <span className="inline-flex items-center rounded bg-indigo-100/[0.15] px-2 py-0.5 text-xs font-medium text-indigo-800 dark:bg-indigo-900/25 dark:text-indigo-200">{row.group_name}</span>
              : <span className="text-sm surface-muted">-</span>,
            'cell-type': ({ row }: { row: UserErrorRequest }) => {
              const badge = requestTypeBadge(row)
              return badge ? <span className={'inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ' + badge.className}>{badge.label}</span> : <span className="text-sm surface-muted">-</span>
            },
            'cell-platform': ({ row }: { row: UserErrorRequest }) => <span className="text-sm text-gray-900 dark:text-white">{row.platform || '-'}</span>,
            'cell-client_ip': ({ row }: { row: UserErrorRequest }) => <div onClick={event => event.stopPropagation()}>
              {row.client_ip ? <div><span className="font-mono text-sm surface-muted">{row.client_ip}</span><IpGeoCell ip={row.client_ip} /></div> : <span className="text-sm surface-muted">-</span>}
            </div>,
            'cell-created_at': ({ row }: { row: UserErrorRequest }) => <button type="button" className="text-left text-sm text-primary-600 underline decoration-dotted hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300" aria-label={t('inspection.view')} onClick={event => { event.stopPropagation(); openDetail(row.id) }}>{formatDateTime(row.created_at)}</button>,
            'cell-user_agent': ({ row }: { row: UserErrorRequest }) => row.user_agent
              ? <span className="block max-w-[320px] truncate text-sm surface-muted" title={row.user_agent}>{row.user_agent}</span>
              : <span className="text-sm surface-muted">-</span>,
            empty: () => <VueEmptyState message={t('usage.errors.empty')} />,
          }}
        />
      </div>
      <div className="workspace-fixed flex-shrink-0">
        <Pagination page={page} pageSize={pageSize} total={total} onPageChange={next => onPage?.(next)} onPageSizeChange={next => onPageSize?.(next)} />
      </div>
    </div>
  </DetailWorkspace>
}
