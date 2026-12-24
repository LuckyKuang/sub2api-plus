import { useTranslation } from 'react-i18next'
import type { GroupBalanceSummary } from '@/api/redeem'
import { formatDateTime } from '@/utils/format'
import './groupBalanceList.css'

const usdFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const formatAmount = (value: number) => usdFormatter.format(Number.isFinite(value) ? value : 0)

export function GroupBalanceList({ balances, compact = false }: {
  balances: GroupBalanceSummary[]
  compact?: boolean
}) {
  const { t } = useTranslation()
  return <section className="group-balance-list" data-testid="group-balance-list" aria-label={t('redeem.groupBalances')}>
    <p className="text-sm font-medium surface-muted">{t('redeem.groupBalances')}</p>
    <div className={compact ? 'group-balance-grid group-balance-grid--compact' : 'group-balance-grid'}>
      {balances.map(summary => <article key={summary.group_id} className="group-balance-item surface-subcard" data-testid="group-balance-item">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 truncate text-sm font-medium" title={summary.group_name}>{summary.group_name}</p>
          <p className="shrink-0 text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">${formatAmount(summary.available_balance)}</p>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {summary.grants.map((batch, index) => <span key={index} className="group-balance-batch">
            <span className="font-medium tabular-nums">${formatAmount(batch.available_balance)}</span>
            <span className="surface-muted"> · </span>
            <span>{batch.expires_at ? formatDateTime(batch.expires_at) : t('redeem.permanentBalance')}</span>
          </span>)}
        </div>
      </article>)}
    </div>
  </section>
}
