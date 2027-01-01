import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import adminPaymentAPI from '@/api/admin/payment'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { LoadingSpinner } from '@/components/common/primitives'
import { DailyRevenueChart } from '@/components/admin/payment/DailyRevenueChart'
import { OrderStatsCards } from '@/components/admin/payment/OrderStatsCards'
import { useAppStore } from '@/stores/app'
import { extractI18nErrorMessage } from '@/utils/apiError'
import type { CurrencyAmounts, DashboardStats, TopUserPaymentStats } from '@/types/payment'

const DAYS_OPTIONS = [7, 30, 90] as const

function methodColor(type: string): string {
  const c: Record<string, string> = {
    alipay: 'bg-indigo-500', wxpay: 'bg-emerald-500',
    alipay_direct: 'bg-indigo-400', wxpay_direct: 'bg-emerald-400',
    stripe: 'bg-pink-500',
  }
  return c[type] || 'bg-gray-400'
}
function rankClass(idx: number): string {
  if (idx === 0) return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
  if (idx === 1) return 'surface-inset surface-muted'
  if (idx === 2) return 'bg-orange-100/[0.15] text-orange-700 dark:bg-orange-900/30 dark:text-orange-400'
  return 'surface-inset surface-muted'
}
function sortedAmounts(amounts: CurrencyAmounts): [string, number][] {
  return Object.entries(amounts).sort(([left], [right]) => left.localeCompare(right))
}
function sortedTopUsers(usersByCurrency: Record<string, TopUserPaymentStats[]>): [string, TopUserPaymentStats[]][] {
  return Object.entries(usersByCurrency).sort(([left], [right]) => left.localeCompare(right))
}
function hasTopUsers(usersByCurrency: Record<string, TopUserPaymentStats[]>): boolean {
  return Object.values(usersByCurrency).some(users => users.length > 0)
}
function formatMoney(currency: string, amount: number): string {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)
}

export default function PaymentDashboardPage() {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const [days, setDays] = useState<number>(30)
  const [sourceFilter, setSourceFilter] = useState('')
  const [loading, setLoading] = useState(false)
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const sourceFilters = [
    { value: '', label: t('featureExtensions.allSources') },
    { value: 'payment', label: t('featureExtensions.paymentOrder') },
    { value: 'redeem', label: t('featureExtensions.redeemOrder') },
  ]
  const loadDashboard = useCallback(async (nextDays = days, nextSource = sourceFilter) => {
    setLoading(true)
    try {
      const res = await adminPaymentAPI.getDashboard(nextDays, nextSource)
      setStats(res.data)
    } catch (err) {
      showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error')))
    } finally {
      setLoading(false)
    }
  }, [days, sourceFilter, showError, t])
  useEffect(() => { void loadDashboard(days, sourceFilter) }, [days, sourceFilter]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="space-y-6">
    <div className="card card-compact px-4 py-3" data-testid="payment-dashboard-toolbar">
      <div className="filter-bar">
        <div className="filter-field">
          <span className="input-label">{t('featureExtensions.orderSource')}</span>
          <Select value={sourceFilter} options={sourceFilters} className="w-full" onChange={value => setSourceFilter(String(value ?? ''))} />
        </div>
        <div className="filter-field">
          <span className="input-label">{t('admin.dashboard.timeRange')}</span>
          <div className="filter-field-static inline-flex h-[var(--control-height)] overflow-hidden rounded-[var(--surface-radius-control)] border border-[var(--surface-edge)]">
            {DAYS_OPTIONS.map(d => <button key={d} type="button"
              className={'inline-flex h-full items-center px-3 text-xs font-medium transition-colors surface-control ' + (days === d
                ? 'bg-primary-600 text-white'
                : 'text-gray-600 hover:surface-hover dark:text-gray-300 dark:hover:surface-hover')}
              onClick={() => setDays(d)}>
              {d}{t('payment.admin.daySuffix')}
            </button>)}
          </div>
        </div>
        <div className="filter-actions">
          <button onClick={() => void loadDashboard()} disabled={loading} className="btn btn-secondary h-[var(--control-height)] px-2.5" title={t('common.refresh')}>
            <Icon name="refresh" size="sm" className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
    </div>
    {loading
      ? <div className="card state-card"><LoadingSpinner /></div>
      : stats && <>
        <OrderStatsCards stats={stats} />
        <DailyRevenueChart data={stats.daily_series || []} loading={loading} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="card">
            <div className="section-head"><h3 className="card-title">{t('payment.admin.paymentDistribution')}</h3></div>
            <div className="section-body">
              {!stats.payment_methods?.length
                ? <div className="state-card text-sm surface-muted">{t('payment.admin.noData')}</div>
                : <div className="space-y-3">
                  {stats.payment_methods.map(method => <div key={method.type} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={'console-data-mark inline-block h-3 w-3 rounded-full ' + methodColor(method.type)}></span>
                      <span className="text-sm surface-muted">{t('payment.methods.' + method.type, method.type)}</span>
                    </div>
                    <div className="space-y-1 text-right">
                      {sortedAmounts(method.amount).map(([currency, amount]) => <span key={currency} className="block text-sm font-medium text-gray-900 dark:text-white">{formatMoney(currency, amount)}</span>)}
                      <span className="ml-2 text-xs surface-muted">({method.count})</span>
                    </div>
                  </div>)}
                </div>}
            </div>
          </div>
          <div className="card">
            <div className="section-head"><h3 className="card-title">{t('payment.admin.topUsers')}</h3></div>
            <div className="section-body">
              {!hasTopUsers(stats.top_users)
                ? <div className="state-card text-sm surface-muted">{t('payment.admin.noData')}</div>
                : <div className="space-y-2">
                  {sortedTopUsers(stats.top_users).map(([currency, users]) => <div key={currency} className="space-y-2">
                    <p className="text-xs font-semibold surface-muted">{currency}</p>
                    {users.map((user, idx) => <div key={user.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--surface-radius-item)] px-3 py-2 hover:surface-hover">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className={'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ' + rankClass(idx)}>{idx + 1}</span>
                        <span className="min-w-0 break-all text-sm surface-muted">{user.email}</span>
                      </div>
                      <span className="text-sm font-medium text-gray-900 dark:text-white">{formatMoney(currency, user.amount)}</span>
                    </div>)}
                  </div>)}
                </div>}
            </div>
          </div>
        </div>
      </>}
  </div>
}
