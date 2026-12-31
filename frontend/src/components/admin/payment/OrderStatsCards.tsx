import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import type { CurrencyAmounts, DashboardStats } from '@/types/payment'

function sortedAmounts(amounts: CurrencyAmounts): [string, number][] {
  return Object.entries(amounts).sort(([left], [right]) => left.localeCompare(right))
}
function formatMoney(currency: string, amount: number): string {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)
}

export function OrderStatsCards({ stats }: { stats: DashboardStats }) {
  const { t } = useTranslation()
  return <div className="grid grid-cols-1 gap-4 min-[375px]:grid-cols-2 lg:grid-cols-4">
    <div className="card kpi-card">
      <div className="kpi-top">
        <span className="min-w-0 truncate">{t('payment.admin.todayRevenue')}</span>
        <span className="kpi-icon"><Icon name="dollar" size="sm" /></span>
      </div>
      <div className="kpi-value">
        {sortedAmounts(stats.today_amount).map(([currency, amount]) => <span key={currency} className="block">{formatMoney(currency, amount)}</span>)}
      </div>
      <p className="kpi-meta">{stats.today_count} {t('payment.admin.orders')}</p>
    </div>
    <div className="card kpi-card">
      <div className="kpi-top">
        <span className="min-w-0 truncate">{t('payment.admin.totalRevenue')}</span>
        <span className="kpi-icon"><Icon name="creditCard" size="sm" /></span>
      </div>
      <div className="kpi-value">
        {sortedAmounts(stats.total_amount).map(([currency, amount]) => <span key={currency} className="block">{formatMoney(currency, amount)}</span>)}
      </div>
      <p className="kpi-meta">{stats.total_count} {t('payment.admin.orders')}</p>
    </div>
    <div className="card kpi-card">
      <div className="kpi-top">
        <span className="min-w-0 truncate">{t('payment.admin.todayOrders')}</span>
        <span className="kpi-icon"><Icon name="chart" size="sm" /></span>
      </div>
      <p className="kpi-value">{stats.today_count}</p>
    </div>
    <div className="card kpi-card">
      <div className="kpi-top">
        <span className="min-w-0 truncate">{t('payment.admin.avgAmount')}</span>
        <span className="kpi-icon"><Icon name="chart" size="sm" /></span>
      </div>
      <div className="kpi-value">
        {sortedAmounts(stats.avg_amount).map(([currency, amount]) => <span key={currency} className="block">{formatMoney(currency, amount)}</span>)}
      </div>
    </div>
  </div>
}
