import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import adminPaymentAPI from '@/api/admin/payment'
import type { PaymentOrder } from '@/types/payment'
import { useAppStore } from '@/stores/app'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { Dialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Pagination } from '@/components/common/Pagination'
import { Select } from '@/components/common/Select'
import { AdminRefundDialog, type RefundSubmission } from '@/components/admin/payment/AdminRefundDialog'
import { OrderStatusBadge } from '@/components/payment/OrderStatusBadge'
import { OrderTable } from '@/components/payment/OrderTable'
import { formatOrderDateTime } from '@/components/payment/orderUtils'
import { currencySymbol } from '@/features/payment/paymentUtils'
import { PageHead } from '@/components/layout/PageHead'

interface AuditLog { id: number; action: string; detail: string | null; operator: string | null; created_at: string }
const creditedAmountSymbol = currencySymbol('USD')
const paymentAmountSymbol = (order: PaymentOrder | null | undefined) => currencySymbol(order?.currency)
const isRefundPendingWarning = (warning: string | undefined) => /pending|处理中|待/.test(String(warning || '').toLowerCase())

export default function OrdersPage() {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const showSuccess = useAppStore(state => state.showSuccess)

  const [ordersLoading, setOrdersLoading] = useState(false)
  const [orders, setOrders] = useState<PaymentOrder[]>([])
  const [orderSearch, setOrderSearch] = useState('')
  const [filters, setFilters] = useState({ status: '', payment_type: '', order_type: '', order_source: '' })
  const [pagination, setPagination] = useState({ page: 1, page_size: 20, total: 0 })
  const [selectedOrder, setSelectedOrder] = useState<PaymentOrder | null>(null)
  const [showDetailDialog, setShowDetailDialog] = useState(false)
  const [showRefundDialog, setShowRefundDialog] = useState(false)
  const [refundSubmitting, setRefundSubmitting] = useState(false)
  const [refundRequireForce, setRefundRequireForce] = useState(false)
  const [refundWarning, setRefundWarning] = useState('')
  const [refundQueryingIds, setRefundQueryingIds] = useState<Set<number>>(new Set())
  const [orderAuditLogs, setOrderAuditLogs] = useState<AuditLog[]>([])

  // Latest query state, readable synchronously from timers and handlers.
  const tRef = useRef(t)
  tRef.current = t
  const query = useRef({ search: '', filters, page: 1, pageSize: 20 })
  query.current.search = orderSearch
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestSeq = useRef(0)

  const loadOrders = useCallback(async (override?: Partial<{ filters: typeof filters; page: number; pageSize: number }>) => {
    if (override?.filters) query.current.filters = override.filters
    if (override?.page !== undefined) query.current.page = override.page
    if (override?.pageSize !== undefined) query.current.pageSize = override.pageSize
    const { search, filters: f, page, pageSize } = query.current
    const seq = ++requestSeq.current
    setOrdersLoading(true)
    try {
      const res = await adminPaymentAPI.getOrders({
        page, page_size: pageSize,
        keyword: search || undefined, status: f.status || undefined,
        payment_type: f.payment_type || undefined, order_type: f.order_type || undefined,
        order_source: f.order_source || undefined,
      })
      if (seq !== requestSeq.current) return
      setOrders(res.data.items || [])
      setPagination(current => ({ ...current, page, page_size: pageSize, total: res.data.total || 0 }))
    } catch (err: unknown) {
      if (seq === requestSeq.current) showError(extractI18nErrorMessage(err, tRef.current, 'payment.errors', tRef.current('common.error')))
    } finally {
      if (seq === requestSeq.current) setOrdersLoading(false)
    }
  }, [showError])

  useEffect(() => { void loadOrders() }, [loadOrders])
  useEffect(() => () => { if (debounceTimer.current) clearTimeout(debounceTimer.current) }, [])

  const debounceLoadOrders = () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => void loadOrders(), 300)
  }
  const handleOrderPageChange = (page: number) => { setPagination(current => ({ ...current, page })); void loadOrders({ page }) }
  const handleOrderPageSizeChange = (size: number) => { setPagination(current => ({ ...current, page_size: size, page: 1 })); void loadOrders({ pageSize: size, page: 1 }) }
  const changeFilter = (key: keyof typeof filters, value: string, resetPage = false) => {
    const next = { ...filters, [key]: value }
    setFilters(next)
    if (resetPage) { setPagination(current => ({ ...current, page: 1 })); void loadOrders({ filters: next, page: 1 }) }
    else void loadOrders({ filters: next })
  }

  const sourceFilters = useMemo(() => [{ value: '', label: t('featureExtensions.allSources') }, { value: 'payment', label: t('featureExtensions.paymentOrder') }, { value: 'redeem', label: t('featureExtensions.redeemOrder') }], [t])
  const statusFilterOptions = useMemo(() => [
    { value: '', label: t('payment.admin.allStatuses') },
    ...(['pending', 'paid', 'completed', 'expired', 'cancelled', 'failed', 'refunded', 'refund_requested', 'refund_pending', 'refund_failed'] as const)
      .map(status => ({ value: status.toUpperCase(), label: t('payment.status.' + status) })),
  ], [t])
  const paymentTypeFilterOptions = useMemo(() => [
    { value: '', label: t('payment.admin.allPaymentTypes') },
    ...(['alipay', 'wxpay', 'stripe', 'airwallex'] as const).map(type => ({ value: type, label: t('payment.methods.' + type) })),
  ], [t])
  const orderTypeFilterOptions = useMemo(() => [
    { value: '', label: t('payment.admin.allOrderTypes') },
    { value: 'balance', label: t('payment.admin.balanceOrder') },
    { value: 'subscription', label: t('payment.admin.subscriptionOrder') },
  ], [t])

  const showOrderDetail = async (order: PaymentOrder) => {
    setSelectedOrder(order)
    setOrderAuditLogs([])
    setShowDetailDialog(true)
    try {
      const res = await adminPaymentAPI.getOrder(order.id)
      const data = res.data as unknown as Record<string, unknown>
      if (data.order) setSelectedOrder(data.order as PaymentOrder)
      setOrderAuditLogs((data.auditLogs || data.audit_logs || []) as AuditLog[])
    } catch { /* keep cached order data */ }
  }

  const handleCancelOrder = async (order: PaymentOrder) => {
    try { await adminPaymentAPI.cancelOrder(order.id); showSuccess(t('payment.admin.orderCancelled')); void loadOrders() }
    catch (err: unknown) { showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error'))) }
  }
  const handleRetryOrder = async (order: PaymentOrder) => {
    try { await adminPaymentAPI.retryRecharge(order.id); showSuccess(t('payment.admin.retrySuccess')); void loadOrders() }
    catch (err: unknown) { showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error'))) }
  }
  const openRefundDialog = (order: PaymentOrder) => {
    setSelectedOrder(order); setRefundRequireForce(false); setRefundWarning(''); setShowRefundDialog(true)
  }
  const closeRefundDialog = () => { setShowRefundDialog(false); setRefundRequireForce(false); setRefundWarning('') }

  const handleRefund = async (data: RefundSubmission) => {
    if (!selectedOrder) return
    setRefundSubmitting(true)
    try {
      const res = await adminPaymentAPI.refundOrder(selectedOrder.id, { amount: data.amount, reason: data.reason, deduct_balance: data.deduct_balance, force: data.force })
      if (res.data.success) { showSuccess(t('payment.admin.refundSuccess')); closeRefundDialog(); void loadOrders(); return }
      if (isRefundPendingWarning(res.data.warning)) { showSuccess(t('payment.admin.refundPending')); closeRefundDialog(); void loadOrders(); return }
      if (res.data.require_force) {
        // Backend needs an explicit force confirmation (e.g. the user spent their
        // balance after requesting the refund). Keep the dialog open and surface
        // the force checkbox instead of dropping the admin back to the list.
        setRefundRequireForce(true); setRefundWarning(res.data.warning || ''); return
      }
      showError(res.data.warning || t('common.error'))
    } catch (err: unknown) { showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error'))) }
    finally { setRefundSubmitting(false) }
  }

  const handleQueryRefund = async (order: PaymentOrder) => {
    setRefundQueryingIds(current => new Set(current).add(order.id))
    try {
      const res = await adminPaymentAPI.queryRefund(order.id)
      if (res.data.success) showSuccess(t('payment.admin.refundSuccess'))
      else if (isRefundPendingWarning(res.data.warning)) showSuccess(t('payment.admin.refundPending'))
      else showError(res.data.warning || t('common.error'))
      void loadOrders()
    } catch (err: unknown) {
      showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error')))
    } finally {
      setRefundQueryingIds(current => { const next = new Set(current); next.delete(order.id); return next })
    }
  }

  const renderActions = useCallback((row: PaymentOrder) => <div className="table-actions">
    <button onClick={() => void showOrderDetail(row)} className="table-action table-action-neutral">
      <Icon name="eye" size="sm" />{t('common.view')}
    </button>
    {row.status === 'PENDING' && <button onClick={() => void handleCancelOrder(row)} className="table-action table-action-warning">
      <Icon name="x" size="sm" />{t('payment.orders.cancel')}
    </button>}
    {row.status === 'FAILED' && <button onClick={() => void handleRetryOrder(row)} className="table-action">
      <Icon name="refresh" size="sm" />{t('payment.admin.retry')}
    </button>}
    {row.order_source !== 'redeem' && row.status === 'REFUND_REQUESTED' ? <>
      {!!row.refund_amount && <span className="rounded-md bg-purple-100/[0.15] px-1.5 py-0.5 text-xs font-medium text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">{creditedAmountSymbol}{row.refund_amount.toFixed(2)}</span>}
      <button onClick={() => openRefundDialog(row)} className="table-action">
        <Icon name="check" size="sm" />{t('payment.admin.approveRefund')}
      </button>
    </> : row.order_source !== 'redeem' && row.status === 'REFUND_FAILED' ? <button onClick={() => openRefundDialog(row)} className="table-action">
      <Icon name="refresh" size="sm" />{t('payment.admin.retryRefund')}
    </button> : row.order_source !== 'redeem' && row.status === 'REFUND_PENDING' ? <button disabled={refundQueryingIds.has(row.id)} onClick={() => void handleQueryRefund(row)} className="table-action table-action-warning">
      <Icon name="refresh" size="sm" className={refundQueryingIds.has(row.id) ? 'animate-spin' : ''} />{t('payment.admin.queryRefundStatus')}
    </button> : row.order_source !== 'redeem' && (row.status === 'COMPLETED' || row.status === 'PARTIALLY_REFUNDED') ? <button onClick={() => openRefundDialog(row)} className="table-action table-action-danger">
      <Icon name="dollar" size="sm" />{t('payment.admin.refund')}
    </button> : null}
  </div>,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [t, refundQueryingIds, loadOrders])

  const order = selectedOrder
  const field = (label: string, value: React.ReactNode, className?: string, valueClass = 'text-sm surface-muted') => <div className={className}>
    <p className="text-xs surface-muted">{label}</p><p className={valueClass}>{value}</p>
  </div>
  const strong = 'text-sm font-medium text-gray-900 dark:text-white'

  return <>
    <div className="workspace-page">
      <PageHead title={t('nav.orderManagement')} />
      <div className="card card-compact workspace-fixed p-4" data-test="admin-orders-filters">
        <div className="filter-bar">
          <div className="filter-field filter-field--search">
            <span className="input-label">{t('common.search')}</span>
            <input value={orderSearch} onChange={event => { setOrderSearch(event.target.value); query.current.search = event.target.value; debounceLoadOrders() }}
              type="text" placeholder={t('payment.admin.searchOrders')} className="input" />
          </div>
          <div className="filter-field"><span className="input-label">{t('featureExtensions.orderSource')}</span><Select value={filters.order_source} options={sourceFilters} onChange={value => changeFilter('order_source', String(value ?? ''), true)} /></div>
          <div className="filter-field"><span className="input-label">{t('common.status')}</span><Select value={filters.status} options={statusFilterOptions} onChange={value => changeFilter('status', String(value ?? ''))} /></div>
          <div className="filter-field"><span className="input-label">{t('payment.orders.paymentMethod')}</span><Select value={filters.payment_type} options={paymentTypeFilterOptions} onChange={value => changeFilter('payment_type', String(value ?? ''))} /></div>
          <div className="filter-field"><span className="input-label">{t('payment.admin.orderType')}</span><Select value={filters.order_type} options={orderTypeFilterOptions} onChange={value => changeFilter('order_type', String(value ?? ''))} /></div>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <button onClick={() => void loadOrders()} disabled={ordersLoading} className="btn btn-secondary" title={t('common.refresh')}>
              <Icon name="refresh" size="md" className={ordersLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      <div className="card workspace-table-card workspace-shell" data-test="admin-orders-table">
        <OrderTable className="workspace-table-viewport" orders={orders} loading={ordersLoading} showUser actions={renderActions} />
      </div>
      {pagination.total > 0 && <Pagination className="workspace-fixed" dataTest="admin-orders-pagination" total={pagination.total} page={pagination.page} pageSize={pagination.page_size}
        onPageChange={handleOrderPageChange} onPageSizeChange={handleOrderPageSizeChange} />}
    </div>

    <Dialog open={showDetailDialog} title={t('payment.admin.orderDetail')} width="wide" onClose={() => setShowDetailDialog(false)}>
      {order && <div className="modal-section">
        <div className="grid grid-cols-1 gap-4 break-words sm:grid-cols-2">
          {field(t('featureExtensions.orderSource'), t(order.order_source === 'redeem' ? 'featureExtensions.redeemOrder' : 'featureExtensions.paymentOrder'), undefined, '')}
          {order.plan_name && field(t('featureExtensions.orderPlan'), order.plan_name, undefined, '')}
          {field(t('payment.orders.orderId'), '#' + order.id, undefined, 'font-mono text-sm font-medium text-gray-900 dark:text-white')}
          {field(t('payment.orders.orderNo'), order.out_trade_no, 'min-w-0', 'break-all text-sm font-medium text-gray-900 dark:text-white')}
          <div><p className="text-xs surface-muted">{t('payment.orders.status')}</p><OrderStatusBadge status={order.status} /></div>
          {field(t('payment.orders.baseAmount'), <>{paymentAmountSymbol(order)}{(() => { const rate = Number(order.fee_rate) || 0; return (rate > 0 ? order.pay_amount / (1 + rate / 100) : order.pay_amount).toFixed(2) })()}</>, undefined, strong)}
          {(Number(order.fee_rate) || 0) > 0 && field(t('payment.orders.fee') + ` (${order.fee_rate}%)`, <>{paymentAmountSymbol(order)}{(() => { const rate = Number(order.fee_rate) || 0; return (order.pay_amount - order.pay_amount / (1 + rate / 100)).toFixed(2) })()}</>, undefined, strong)}
          {field(t('payment.orders.payAmount'), <>{paymentAmountSymbol(order)}{order.pay_amount.toFixed(2)}</>, undefined, strong)}
          {(order.bonus_amount ?? 0) > 0 && field(t('payment.orders.bonusAmount'), <>+{creditedAmountSymbol}{(order.bonus_amount ?? 0).toFixed(2)}</>, undefined, 'text-sm font-medium text-amber-600 dark:text-amber-400')}
          {((order.order_source === 'redeem' && order.order_type === 'balance') || order.amount !== order.pay_amount || (order.bonus_amount ?? 0) > 0) && field(t('payment.orders.creditedAmount'), <>{creditedAmountSymbol}{order.amount.toFixed(2)}</>, undefined, strong)}
          {field(t('payment.orders.paymentMethod'), t('payment.methods.' + order.payment_type, { defaultValue: order.payment_type }))}
          {field(t('payment.admin.feeRate'), `${order.fee_rate}%`)}
          {field(t('payment.orders.createdAt'), formatOrderDateTime(order.created_at))}
          {field(t('payment.admin.expiresAt'), formatOrderDateTime(order.expires_at))}
          {order.paid_at && field(t('payment.admin.paidAt'), formatOrderDateTime(order.paid_at))}
          {!!order.refund_amount && field(t('payment.admin.refundAmount'), <>{creditedAmountSymbol}{order.refund_amount.toFixed(2)}</>, undefined, 'text-sm font-medium text-red-600 dark:text-red-400')}
          {order.refund_reason && field(t('payment.admin.refundReason'), order.refund_reason, 'sm:col-span-2')}
          {order.refund_requested_at && <div className="border-t border-[var(--surface-edge)] pt-3 sm:col-span-2">
            <p className="mb-2 text-xs font-medium text-purple-600 dark:text-purple-400">{t('payment.admin.refundRequestInfo')}</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {field(t('payment.admin.refundRequestedAt'), formatOrderDateTime(order.refund_requested_at))}
              {field(t('payment.admin.refundRequestedBy'), '#' + order.refund_requested_by)}
              {field(t('payment.admin.refundRequestReason'), order.refund_request_reason, 'sm:col-span-2')}
            </div>
          </div>}
        </div>
        {orderAuditLogs.length > 0 && <div className="border-t border-[var(--surface-edge)] pt-4">
          <p className="mb-2 text-xs font-medium surface-muted">{t('payment.admin.auditLogs')}</p>
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {orderAuditLogs.map(log => <div key={log.id} className="surface-subcard p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium surface-muted">{log.action}</span>
                <span className="text-xs surface-muted">{formatOrderDateTime(log.created_at)}</span>
              </div>
              {log.detail && <div className="mt-1 break-all text-xs surface-muted">{log.detail}</div>}
              {log.operator && <div className="mt-1 text-xs surface-muted">{t('payment.admin.operator')}: {log.operator}</div>}
            </div>)}
          </div>
        </div>}
      </div>}
    </Dialog>

    <AdminRefundDialog show={showRefundDialog} order={selectedOrder} submitting={refundSubmitting} requireForce={refundRequireForce} warning={refundWarning}
      onConfirm={data => void handleRefund(data)} onCancel={closeRefundDialog} />
  </>
}
