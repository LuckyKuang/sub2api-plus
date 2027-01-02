import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import affiliatesAPI, { type AffiliateInviteRecord, type AffiliateRebateRecord, type AffiliateTransferRecord, type AffiliateUserOverview, type ListAffiliateRecordsParams } from '@/api/admin/affiliates'
import type { PaginatedResponse } from '@/types'
import { useAppStore } from '@/stores/app'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { formatDateTime as formatDisplayDateTime } from '@/utils/format'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Dialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { Pagination } from '@/components/common/Pagination'
import { OrderStatusBadge } from '@/components/payment/OrderStatusBadge'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'

type RecordType = 'invites' | 'rebates' | 'transfers'
type AffiliateRecord = AffiliateInviteRecord | AffiliateRebateRecord | AffiliateTransferRecord
type SortOrder = 'asc' | 'desc'
type OverviewTone = 'indigo' | 'emerald' | 'amber' | 'pink' | 'cyan' | 'rose'

const formatAmount = (value: number | null | undefined) => Number(value || 0).toFixed(2)
const formatDateTime = (value: string | null | undefined) => value ? formatDisplayDateTime(value) : '-'
const userTimezone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' } }

function UserCell({ id, email = '', username = '', clickable = false, onOpen }: { id: number; email?: string; username?: string; clickable?: boolean; onOpen: (id: number) => void }) {
  return <div className="space-y-0.5">
    <div className="font-mono text-sm text-gray-900 dark:text-white">#{id}</div>
    {clickable
      ? <button type="button" onClick={() => onOpen(id)} className="max-w-56 truncate text-left text-sm font-medium text-primary-600 hover:text-primary-700 hover:underline dark:text-primary-400 dark:hover:text-primary-300">{email || '-'}</button>
      : <div className="max-w-56 truncate text-sm surface-muted">{email || '-'}</div>}
    <div className="max-w-56 truncate text-sm surface-muted">{username || '-'}</div>
  </div>
}
function AmountText({ value = 0, strong = false }: { value?: number; strong?: boolean }) {
  return <span className={strong ? 'text-sm font-semibold text-emerald-600 dark:text-emerald-400' : 'text-sm text-gray-900 dark:text-white'}>${formatAmount(value)}</span>
}
function NullableAmountText({ value }: { value?: number | null }) {
  return value === null || value === undefined ? <span className="text-sm surface-muted">-</span> : <AmountText value={value} />
}
function OverviewStat({ label, value, tone = 'indigo', icon, mono = false }: { label: string; value: ReactNode; tone?: OverviewTone; icon?: ReactNode; mono?: boolean }) {
  return <div className={`card kpi-card tone-${tone}`}>
    <div className="kpi-top"><span>{label}</span>{icon && <span className="kpi-icon">{icon}</span>}</div>
    <div className={mono ? 'kpi-value font-mono text-base' : 'kpi-value'}>{value}</div>
  </div>
}

export default function AffiliateRecordsPage({ type }: { type: RecordType }) {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const sortStorageKey = `admin-affiliate-${type}-table-sort`
  const [loading, setLoading] = useState(false)
  const [records, setRecords] = useState<AffiliateRecord[]>([])
  const [filters, setFilters] = useState({ search: '', start_at: '', end_at: '' })
  const [pagination, setPagination] = useState({ page: 1, page_size: 20, total: 0 })
  const [overviewDialog, setOverviewDialog] = useState(false)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [selectedOverview, setSelectedOverview] = useState<AffiliateUserOverview | null>(null)

  const columns = useMemo<DataColumn<AffiliateRecord>[]>(() => {
    const openUser = (id: number) => void openUserOverview(id)
    const cell = <R extends AffiliateRecord>(fn: (row: R) => React.ReactNode) => (row: AffiliateRecord) => fn(row as R)
    const inviter = cell<AffiliateInviteRecord>(row => <UserCell id={row.inviter_id} email={row.inviter_email} username={row.inviter_username} clickable={type !== 'transfers'} onOpen={openUser} />)
    const invitee = cell<AffiliateInviteRecord>(row => <UserCell id={row.invitee_id} email={row.invitee_email} username={row.invitee_username} clickable={type !== 'transfers'} onOpen={openUser} />)
    const created = (key: string, labelKey: string): DataColumn<AffiliateRecord> => ({ key, label: t(labelKey), sortable: true, render: row => <span className="text-sm surface-muted">{formatDateTime(row.created_at)}</span> })
    if (type === 'invites') return [
      { key: 'inviter', label: t('admin.affiliates.records.inviter'), sortable: true, render: inviter },
      { key: 'invitee', label: t('admin.affiliates.records.invitee'), sortable: true, render: invitee },
      { key: 'aff_code', label: t('admin.affiliates.records.affCode'), sortable: true, render: cell<AffiliateInviteRecord>(row => <span className="font-mono text-sm surface-muted">{row.aff_code || '-'}</span>) },
      { key: 'successful', label: t('common.status'), render: cell<AffiliateInviteRecord>(row => <span className={'badge ' + (row.successful ? 'badge-success' : 'badge-warning')}>{t(row.successful ? 'affiliate.invitees.successful' : 'affiliate.invitees.pendingOrder')}</span>) },
      { key: 'total_rebate', label: t('admin.affiliates.records.totalRebate'), sortable: true, render: cell<AffiliateInviteRecord>(row => <AmountText value={row.total_rebate} />) },
      created('created_at', 'admin.affiliates.records.invitedAt'),
    ]
    if (type === 'rebates') return [
      { key: 'order', label: t('admin.affiliates.records.order'), sortable: true, render: cell<AffiliateRebateRecord>(row => <div className="space-y-0.5">
        <div className="font-mono text-sm text-gray-900 dark:text-white">#{row.order_id}</div>
        <div className="max-w-56 truncate text-sm surface-muted">{row.out_trade_no}</div>
      </div>) },
      { key: 'inviter', label: t('admin.affiliates.records.inviter'), sortable: true, render: inviter },
      { key: 'invitee', label: t('admin.affiliates.records.invitee'), sortable: true, render: invitee },
      { key: 'order_amount', label: t('admin.affiliates.records.orderAmount'), sortable: true, render: cell<AffiliateRebateRecord>(row => <AmountText value={row.order_amount} />) },
      { key: 'pay_amount', label: t('admin.affiliates.records.payAmount'), sortable: true, render: cell<AffiliateRebateRecord>(row => <span className="text-sm text-gray-900 dark:text-white">{row.pay_amount != null ? `${formatAmount(row.pay_amount)} ${row.order_currency || ''}` : '-'}</span>) },
      { key: 'rebate_amount', label: t('admin.affiliates.records.rebateAmount'), render: cell<AffiliateRebateRecord>(row => <>
        <AmountText value={row.rebate_amount} strong />
        {row.reversed_amount > 0 && <p className="text-xs surface-muted">{t('admin.affiliates.records.reversed', { amount: formatAmount(row.reversed_amount) })}</p>}
      </>) },
      { key: 'payment_type', label: t('admin.affiliates.records.paymentType'), sortable: true, render: cell<AffiliateRebateRecord>(row => t('payment.methods.' + row.payment_type, { defaultValue: row.payment_type || '-' })) },
      { key: 'order_status', label: t('admin.affiliates.records.orderStatus'), sortable: true, render: cell<AffiliateRebateRecord>(row => <OrderStatusBadge status={row.order_status as never} />) },
      created('created_at', 'admin.affiliates.records.rebatedAt'),
    ]
    return [
      { key: 'user', label: t('admin.affiliates.records.user'), sortable: true, render: cell<AffiliateTransferRecord>(row => <UserCell id={row.user_id} email={row.user_email} username={row.username} clickable onOpen={openUser} />) },
      { key: 'amount', label: t('admin.affiliates.records.transferAmount'), sortable: true, render: cell<AffiliateTransferRecord>(row => <AmountText value={row.amount} strong />) },
      { key: 'balance_after', label: t('admin.affiliates.records.balanceAfter'), sortable: true, render: cell<AffiliateTransferRecord>(row => <NullableAmountText value={row.balance_after} />) },
      { key: 'available_quota_after', label: t('admin.affiliates.records.availableQuotaAfter'), sortable: true, render: cell<AffiliateTransferRecord>(row => <NullableAmountText value={row.available_quota_after} />) },
      { key: 'frozen_quota_after', label: t('admin.affiliates.records.frozenQuotaAfter'), sortable: true, render: cell<AffiliateTransferRecord>(row => <NullableAmountText value={row.frozen_quota_after} />) },
      { key: 'history_quota_after', label: t('admin.affiliates.records.historyQuotaAfter'), sortable: true, render: cell<AffiliateTransferRecord>(row => <NullableAmountText value={row.history_quota_after} />) },
      created('created_at', 'admin.affiliates.records.transferredAt'),
    ]
    // openUserOverview only touches stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, type])

  const loadInitialSortState = (): { sort_by: string; sort_order: SortOrder } => {
    const fallback = { sort_by: 'created_at', sort_order: 'desc' as SortOrder }
    try {
      const raw = localStorage.getItem(sortStorageKey)
      if (!raw) return fallback
      const parsed = JSON.parse(raw) as { key?: string; order?: string; sort?: { key?: string; order?: string } | null }
      const saved = parsed.sort && typeof parsed.sort === 'object' ? parsed.sort : parsed
      const key = typeof saved.key === 'string' ? saved.key : ''
      if (!columns.some(column => column.key === key && column.sortable)) return fallback
      return { sort_by: key, sort_order: saved.order === 'asc' ? 'asc' : 'desc' }
    } catch { return fallback }
  }

  const state = useRef<{ filters: typeof filters; page: number; pageSize: number; sort: { sort_by: string; sort_order: SortOrder } }>({ filters, page: 1, pageSize: 20, sort: loadInitialSortState() })
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestSeq = useRef(0)
  const overviewSeq = useRef(0)

  const loadRecords = useCallback(async () => {
    const { filters: f, page, pageSize, sort } = state.current
    const params: ListAffiliateRecordsParams = {
      page, page_size: pageSize, search: f.search.trim() || undefined, start_at: f.start_at || undefined, end_at: f.end_at || undefined,
      sort_by: sort.sort_by, sort_order: sort.sort_order, timezone: userTimezone(),
    }
    const seq = ++requestSeq.current
    setLoading(true)
    try {
      const res: PaginatedResponse<AffiliateRecord> = type === 'invites' ? await affiliatesAPI.listInviteRecords(params)
        : type === 'rebates' ? await affiliatesAPI.listRebateRecords(params) : await affiliatesAPI.listTransferRecords(params)
      if (seq !== requestSeq.current) return
      setRecords(res.items || [])
      setPagination({ page, page_size: pageSize, total: res.total || 0 })
    } catch (error) {
      if (seq === requestSeq.current) showError(extractI18nErrorMessage(error, t, 'admin.affiliates.errors', t('common.error')))
    } finally { if (seq === requestSeq.current) setLoading(false) }
  }, [showError, t, type])

  useEffect(() => { void loadRecords() }, [loadRecords])
  useEffect(() => () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    requestSeq.current++
    overviewSeq.current++
  }, [])

  const reloadFromFirstPage = () => { state.current.page = 1; setPagination(current => ({ ...current, page: 1 })); void loadRecords() }
  const setFilter = (patch: Partial<typeof filters>) => { const next = { ...state.current.filters, ...patch }; state.current.filters = next; setFilters(next) }
  const debounceLoad = () => { if (debounceTimer.current) clearTimeout(debounceTimer.current); debounceTimer.current = setTimeout(reloadFromFirstPage, 300) }
  const handlePageChange = (page: number) => { state.current.page = page; setPagination(current => ({ ...current, page })); void loadRecords() }
  const handlePageSizeChange = (size: number) => { state.current.pageSize = size; state.current.page = 1; setPagination(current => ({ ...current, page_size: size, page: 1 })); void loadRecords() }
  const handleSort = (key: string, order: SortOrder) => { state.current.sort = { sort_by: key, sort_order: order }; state.current.page = 1; setPagination(current => ({ ...current, page: 1 })); void loadRecords() }

  async function openUserOverview(userId: number) {
    if (!userId) return
    const seq = ++overviewSeq.current
    setOverviewDialog(true); setOverviewLoading(true); setSelectedOverview(null)
    try {
      const data = await affiliatesAPI.getUserOverview(userId)
      if (seq !== overviewSeq.current) return
      setSelectedOverview(data)
    } catch (error) {
      if (seq !== overviewSeq.current) return
      setOverviewDialog(false); showError(extractI18nErrorMessage(error, t, 'admin.affiliates.errors', t('common.error')))
    } finally { if (seq === overviewSeq.current) setOverviewLoading(false) }
  }
  const closeOverview = () => { overviewSeq.current++; setOverviewDialog(false); setOverviewLoading(false); setSelectedOverview(null) }

  const initialSort = useMemo(() => state.current.sort, [])
  const pageHead = type === 'invites'
    ? { title: t('nav.affiliateInviteRecords'), description: t('admin.affiliates.invitesDescription') }
    : type === 'rebates'
      ? { title: t('nav.affiliateRebateRecords'), description: t('admin.affiliates.rebatesDescription') }
      : { title: t('nav.affiliateTransferRecords'), description: t('admin.affiliates.transfersDescription') }
  return <>
    <TablePageLayout
      actions={<PageHead title={pageHead.title} description={pageHead.description} />}
      filters={<div className="filter-bar">
        <div className="filter-field filter-field--search">
          <span className="input-label">{t('common.search')}</span>
          <div className="relative">
            <Icon name="search" size="md" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={filters.search} onChange={event => { setFilter({ search: event.target.value }); debounceLoad() }} type="text" className="input pl-10" placeholder={t('admin.affiliates.records.searchPlaceholder')} />
          </div>
        </div>
        <div className="filter-field filter-field--date">
          <span className="input-label">{t('admin.affiliates.records.startAt')}</span>
          <DateTimePicker aria-label={t('admin.affiliates.records.startAt')} value={filters.start_at} type="date" onChange={value => { setFilter({ start_at: value }); reloadFromFirstPage() }} />
        </div>
        <div className="filter-field filter-field--date">
          <span className="input-label">{t('admin.affiliates.records.endAt')}</span>
          <DateTimePicker aria-label={t('admin.affiliates.records.endAt')} value={filters.end_at} type="date" onChange={value => { setFilter({ end_at: value }); reloadFromFirstPage() }} />
        </div>
        <button className="btn btn-secondary px-2 md:px-3 ml-auto" disabled={loading} title={t('common.refresh')} onClick={() => void loadRecords()}>
          <Icon name="refresh" size="md" className={loading ? 'animate-spin' : ''} />
        </button>
      </div>}
      table={<DataTable key={type} columns={columns} data={records} loading={loading} serverSideSort defaultSortKey={initialSort.sort_by} defaultSortOrder={initialSort.sort_order}
        sortStorageKey={sortStorageKey} onSortChange={handleSort} />}
      pagination={pagination.total > 0 ? <Pagination total={pagination.total} page={pagination.page} pageSize={pagination.page_size} onPageChange={handlePageChange} onPageSizeChange={handlePageSizeChange} /> : undefined} />

    <Dialog open={overviewDialog} title={t('admin.affiliates.overview.title')} width="normal" onClose={closeOverview}>
      {overviewLoading ? <div className="flex justify-center py-8"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" /></div>
        : selectedOverview && <div className="space-y-4">
          <div className="modal-section">
            <div className="font-mono text-sm text-gray-900 dark:text-white">#{selectedOverview.user_id}</div>
            <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{selectedOverview.email || '-'}</div>
            <div className="mt-0.5 text-sm surface-muted">{selectedOverview.username || '-'}</div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <OverviewStat label={t('admin.affiliates.overview.affCode')} value={selectedOverview.aff_code || '-'} mono icon={<Icon name="link" size="sm" />} />
            <OverviewStat label={t('admin.affiliates.overview.rebateRate')} tone="pink" icon={<Icon name="chart" size="sm" />}
              value={<NumberFlowValue value={Number(selectedOverview.rebate_rate_percent ?? 0)} format={{ maximumFractionDigits: 2 }} suffix="%" locales="en-US" />} />
            <OverviewStat label={t('admin.affiliates.overview.invitedCount')} tone="cyan" icon={<Icon name="users" size="sm" />}
              value={<NumberFlowValue value={selectedOverview.invited_count} locales="en-US" />} />
            <OverviewStat label={t('affiliate.stats.successfulInvites')} tone="emerald" icon={<Icon name="checkCircle" size="sm" />}
              value={<NumberFlowValue value={selectedOverview.successful_invitee_count} locales="en-US" />} />
            <OverviewStat label={t('admin.affiliates.overview.rebatedInviteeCount')} tone="amber" icon={<Icon name="dollar" size="sm" />}
              value={<NumberFlowValue value={selectedOverview.rebated_invitee_count} locales="en-US" />} />
            <OverviewStat label={t('admin.affiliates.overview.availableQuota')} tone="emerald" icon={<Icon name="creditCard" size="sm" />}
              value={<NumberFlowValue value={Number(selectedOverview.available_quota ?? 0)} prefix="$" format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} locales="en-US" />} />
            <OverviewStat label={t('admin.affiliates.overview.historyQuota')} icon={<Icon name="chart" size="sm" />}
              value={<NumberFlowValue value={Number(selectedOverview.history_quota ?? 0)} prefix="$" format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} locales="en-US" />} />
          </div>
        </div>}
    </Dialog>
  </>
}
