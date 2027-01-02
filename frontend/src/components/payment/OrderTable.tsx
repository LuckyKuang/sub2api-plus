import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { PaymentOrder } from '@/types/payment'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { OrderStatusBadge } from '@/components/payment/OrderStatusBadge'
import { currencySymbol } from '@/features/payment/paymentUtils'

const AMOUNT_FORMAT = { minimumFractionDigits: 2, maximumFractionDigits: 2 }

export function OrderTable({ orders, loading, showUser, className, actions }: {
  orders: PaymentOrder[]; loading: boolean; showUser?: boolean; className?: string; actions?: (row: PaymentOrder) => ReactNode
}) {
  const { t } = useTranslation()
  const creditedAmountSymbol = currencySymbol('USD')
  const columns = useMemo<DataColumn<PaymentOrder>[]>(() => {
    const cols: DataColumn<PaymentOrder>[] = [
      { key: 'id', label: t('payment.orders.orderId'), render: row => <span className="font-mono text-sm">#{row.id}</span> },
      { key: 'out_trade_no', label: t('payment.orders.orderNo'), render: row => <span className="break-all text-sm text-gray-900 dark:text-white">{row.out_trade_no}</span> },
    ]
    if (showUser) {
      cols.push({ key: 'user_email', label: t('payment.admin.colUser'), render: row => {
        const r = row as PaymentOrder & { user_email?: string; user_name?: string; user_notes?: string }
        return <div className="min-w-0 break-words text-sm">
          <span className="text-gray-900 dark:text-white">{r.user_email || r.user_name || '#' + r.user_id}</span>
          {r.user_notes && <span className="ml-1 text-xs surface-muted">({r.user_notes})</span>}
        </div>
      } })
    }
    cols.push(
      { key: 'order_source', label: t('featureExtensions.orderSource'), render: row => <span className="badge badge-gray">{t(row.order_source === 'redeem' ? 'featureExtensions.redeemOrder' : 'featureExtensions.paymentOrder')}</span> },
      { key: 'order_type', label: t('featureExtensions.orderType'), render: row => <>
        <span>{t(row.order_type === 'subscription' ? 'payment.tabSubscribe' : 'payment.tabTopUp')}</span>
        {row.plan_name && <p className="mt-1 text-xs surface-muted">{row.plan_name}</p>}
      </> },
      { key: 'pay_amount', label: t('payment.orders.payAmount'), render: row => <div className="text-sm">
        <NumberFlowValue value={row.pay_amount} format={AMOUNT_FORMAT} locales="en-US" prefix={currencySymbol(row.currency)} className="font-medium text-gray-900 dark:text-white" />
        {row.fee_rate > 0 && <span className="ml-1 text-xs surface-muted" title={t('payment.orders.fee') + ': ' + row.fee_rate + '%'}>({t('payment.orders.fee')} {row.fee_rate}%)</span>}
        {((row.order_source === 'redeem' && row.order_type === 'balance') || row.amount !== row.pay_amount || (row.bonus_amount ?? 0) > 0) && <div className="text-xs surface-muted">
          {t('payment.orders.creditedAmount')}: {creditedAmountSymbol}{row.amount.toFixed(2)}
          {(row.bonus_amount ?? 0) > 0 && <span className="ml-1 text-amber-600 dark:text-amber-400">
            ({t('payment.orders.bonusIncluded', { amount: creditedAmountSymbol + (row.bonus_amount ?? 0).toFixed(2) })})
          </span>}
        </div>}
      </div> },
      { key: 'payment_type', label: t('payment.orders.paymentMethod'), render: row => <span className="text-sm surface-muted">{row.payment_type === 'redeem' ? t('featureExtensions.redeemOrder') : t('payment.methods.' + row.payment_type, { defaultValue: row.payment_type })}</span> },
      { key: 'status', label: t('payment.orders.status'), render: row => <OrderStatusBadge status={row.status} /> },
      { key: 'created_at', label: t('payment.orders.createdAt'), render: row => <span className="text-xs surface-muted">{new Date(row.created_at).toLocaleString()}</span> },
      { key: 'actions', label: t('common.actions'), render: row => actions?.(row) },
    )
    return cols
  }, [t, showUser, actions, creditedAmountSymbol])
  return <DataTable columns={columns} data={orders} loading={loading} className={className} rowKey="id" />
}
