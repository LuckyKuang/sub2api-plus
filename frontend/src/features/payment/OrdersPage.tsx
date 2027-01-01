import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { paymentAPI } from '@/api/payment'
import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/common/overlay'
import { Pagination } from '@/components/common/Pagination'
import { Select } from '@/components/common/Select'
import { OrderTable } from '@/components/payment/OrderTable'
import { useSignal } from '@/lib/useSignal'
import { useAppStore } from '@/stores/app'
import type { PaymentOrder } from '@/types/payment'
import { adminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'
import { supportPathForPersonalPath } from '@/utils/adminSupport'
import { extractI18nErrorMessage } from '@/utils/apiError'

type OrderAction = { kind: 'cancel' | 'refund'; order: PaymentOrder }

export default function OrdersPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const client = useQueryClient()
  const support = useSignal(adminSupportContext)
  const transitioning = useSignal(supportTransitioning)
  const readOnly = !!support || transitioning
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [status, setStatus] = useState('')
  const [source, setSource] = useState('')
  const [type, setType] = useState('')
  const [action, setAction] = useState<OrderAction | null>(null)
  const [reason, setReason] = useState('')
  const writeLock = useRef(false)
  const params = { page, page_size: pageSize, status: status || undefined, order_source: source || undefined, order_type: type || undefined }
  const orders = useQuery({
    queryKey: ['payment', 'orders', support?.userId, params],
    queryFn: async () => (await paymentAPI.getMyOrders(params)).data,
    staleTime: 0,
    placeholderData: keepPreviousData,
  })
  const eligibility = useQuery({
    queryKey: ['payment', 'refund-eligibility', support?.userId],
    queryFn: async () => new Set((await paymentAPI.getRefundEligibleProviders()).data.provider_instance_ids || []),
    staleTime: 60_000,
  })
  useEffect(() => {
    if (orders.error) useAppStore.getState().showError(extractI18nErrorMessage(orders.error, t, 'payment.errors', t('common.error')))
  }, [orders.error, t])

  const mutation = useMutation({
    mutationFn: async ({ kind, order }: OrderAction) => {
      if (kind === 'cancel') await paymentAPI.cancelOrder(order.id)
      else await paymentAPI.requestRefund(order.id, { reason: reason.trim() })
    },
    onSuccess: () => {
      setAction(null)
      useAppStore.getState().showSuccess(t('common.success'))
      return client.invalidateQueries({ queryKey: ['payment', 'orders'] })
    },
    onError: error => useAppStore.getState().showError(extractI18nErrorMessage(error, t, 'payment.errors', t('common.error'))),
    onSettled: () => { writeLock.current = false },
  })
  const canRefund = (row: PaymentOrder) => row.order_source !== 'redeem' && row.status === 'COMPLETED' &&
    !!row.provider_instance_id && eligibility.data?.has(row.provider_instance_id)
  const title = t(action?.kind === 'cancel' ? 'payment.orders.cancel' : 'payment.orders.requestRefund')
  const disabled = readOnly || mutation.isPending || (action?.kind === 'refund' && !reason.trim())
  const confirm = () => {
    if (disabled || !action || writeLock.current || adminSupportContext.value || supportTransitioning.value) return
    writeLock.current = true
    mutation.mutate(action)
  }
  const close = () => { if (!writeLock.current) setAction(null) }
  const filter = (label: string, value: string, change: (value: string) => void, options: [string, string][]) =>
    <div className="filter-field">
      <span className="input-label">{label}</span>
      <Select ariaLabel={label} value={value} options={options.map(([key, text]) => ({ value: key, label: text }))}
        onChange={next => { change(String(next ?? '')); setPage(1) }} />
    </div>
  const purchasePath = support ? supportPathForPersonalPath(support.userId, '/purchase') : '/purchase'

  return <>
    <div className="workspace-page">
      <div className="card card-compact workspace-fixed bg-linear-to-r from-primary-500/[0.05] via-transparent to-transparent p-4" data-test="user-orders-filters" data-testid="user-orders-filters">
        <div className="filter-bar">
          {filter(t('featureExtensions.orderSource'), source, setSource, [
            ['', t('featureExtensions.allSources')], ['payment', t('featureExtensions.paymentOrder')], ['redeem', t('featureExtensions.redeemOrder')],
          ])}
          {filter(t('featureExtensions.orderType'), type, setType, [
            ['', t('common.all')], ['balance', t('payment.tabTopUp')], ['subscription', t('payment.tabSubscribe')],
          ])}
          {filter(t('common.status'), status, setStatus, [
            ['', t('common.all')], ['PENDING', t('payment.status.pending')], ['COMPLETED', t('payment.status.completed')],
            ['FAILED', t('payment.status.failed')], ['REFUNDED', t('payment.status.refunded')],
          ])}
          <div className="flex flex-1 items-center justify-end gap-2">
            <button type="button" className="btn btn-secondary" aria-label={t('common.refresh')} title={t('common.refresh')}
              disabled={orders.isFetching} onClick={() => void orders.refetch()}>
              <Icon name="refresh" size="md" className={orders.isFetching ? 'animate-spin' : ''} />
            </button>
            <button type="button" className="btn btn-primary" onClick={() => purchasePath && navigate(purchasePath)}>{t('payment.result.backToRecharge')}</button>
          </div>
        </div>
      </div>
      <div className="card workspace-table-card workspace-shell" data-test="user-orders-table" data-testid="user-orders-table">
        <OrderTable className="workspace-table-viewport" orders={orders.data?.items ?? []} loading={orders.isFetching}
          actions={row => <div className="table-actions">
            {row.status === 'PENDING' && <button type="button" className="table-action table-action-warning" disabled={readOnly}
              onClick={() => setAction({ kind: 'cancel', order: row })}>
              <Icon name="x" size="sm" /><span>{t('payment.orders.cancel')}</span>
            </button>}
            {canRefund(row) && <button type="button" className="table-action" disabled={readOnly}
              onClick={() => { setReason(''); setAction({ kind: 'refund', order: row }) }}>
              <Icon name="dollar" size="sm" /><span>{t('payment.orders.requestRefund')}</span>
            </button>}
          </div>} />
      </div>
      <Pagination className="workspace-fixed" dataTest="user-orders-pagination" page={page} total={orders.data?.total ?? 0}
        pageSize={pageSize} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1) }} />
    </div>
    <Dialog open={!!action} onClose={close} title={title} width={action?.kind === 'cancel' ? 'narrow' : 'normal'}
      footer={<div className="flex justify-end gap-3">
        <button type="button" className="btn btn-secondary" disabled={mutation.isPending} onClick={close}>{t('common.cancel')}</button>
        <button type="button" className={action?.kind === 'cancel' ? 'btn btn-danger' : 'btn btn-primary'} disabled={disabled} onClick={confirm}>
          {mutation.isPending ? t('common.processing') : title}
        </button>
      </div>}>
      {action?.kind === 'cancel' && <p className="text-sm surface-muted">{t('payment.confirmCancel')}</p>}
      {action?.kind === 'refund' && <div className="space-y-4">
        <div className="modal-section text-sm tabular-nums">
          <div className="flex justify-between">
            <span className="surface-muted">{t('payment.orders.orderId')}</span>
            <span className="font-mono text-gray-900 dark:text-white">#{action.order.id}</span>
          </div>
          <div className="flex justify-between">
            <span className="surface-muted">{t('payment.orders.amount')}</span>
            <span className="font-medium text-gray-900 dark:text-white">${action.order.amount.toFixed(2)}</span>
          </div>
        </div>
        <div>
          <label className="input-label" htmlFor="refund-reason">{t('payment.refundReason')}</label>
          <textarea id="refund-reason" rows={3} className="input mt-1 w-full" value={reason}
            onChange={event => setReason(event.target.value)} placeholder={t('payment.refundReasonPlaceholder')} />
        </div>
      </div>}
    </Dialog>
  </>
}
