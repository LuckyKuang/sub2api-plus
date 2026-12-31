import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EmptyState, LoadingSpinner } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { formatDateTime } from '@/utils/format'
import { usageMoney } from '@/utils/usageInspection'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'
import type { UsageLog } from '@/types'

const requestCacheTokens = (log: UsageLog) => sumTokenBuckets(log.cache_creation_tokens, log.cache_read_tokens)
const requestTokenTotal = (log: UsageLog) => sumTokenBuckets(log.input_tokens, log.output_tokens, log.cache_creation_tokens, log.cache_read_tokens)
const requestTokenShare = (log: UsageLog, tokens: number | null | undefined) => formatTokenShare(tokens, requestTokenTotal(log))

export function UserDashboardRecentUsage({ data, loading, startDate, endDate, className }: {
  data: UsageLog[]
  loading: boolean
  startDate?: string
  endDate?: string
  className?: string
}) {
  const { t } = useTranslation()
  return <div className={'card' + (className ? ' ' + className : '')}>
    <div className="section-head">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-linear-to-br from-indigo-500 to-cyan-500 text-white shadow-sm"><Icon name="clock" size="sm" /></span>
        <h2 className="card-title">{t('dashboard.recentUsage')}</h2>
      </div>
      <span className="badge badge-primary">{startDate && endDate ? `${startDate} – ${endDate}` : t('dashboard.last7Days')}</span>
    </div>
    <div className="section-body">
      {loading && !data.length ? <div className="flex items-center justify-center py-12"><LoadingSpinner size="lg" /></div>
        : data.length === 0 ? <div className="py-8"><EmptyState title={t('dashboard.noUsageRecords')} description={t('dashboard.startUsingApi')} /></div>
        : <div className="space-y-2.5">
          {data.map(log => <div key={log.id} className="surface-subcard surface-subcard-interactive flex flex-wrap items-center justify-between gap-3 p-3.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-gray-900 dark:text-white" title={log.model}>{log.model}</p>
              <p className="text-xs surface-muted">{formatDateTime(log.created_at)}</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold">
                <span className="text-emerald-600 dark:text-emerald-400" title={t('dashboard.actual')}>{usageMoney(log.actual_cost)}</span>
                <span className="font-normal surface-muted" title={t('dashboard.standard')}> / {usageMoney(log.total_cost)}</span>
              </p>
              <p className="text-xs surface-muted">
                {requestTokenTotal(log).toLocaleString()} Token{' '}
                {requestTokenShare(log, log.input_tokens) && <span>&middot; {t('dashboard.input')} {requestTokenShare(log, log.input_tokens)}</span>}{' '}
                {requestTokenShare(log, log.output_tokens) && <span>&middot; {t('dashboard.output')} {requestTokenShare(log, log.output_tokens)}</span>}{' '}
                {requestTokenShare(log, requestCacheTokens(log)) && <span>&middot; {t('dashboard.cache')} {requestTokenShare(log, requestCacheTokens(log))}</span>}
              </p>
            </div>
          </div>)}
          <Link to="/usage" className="flex items-center justify-center gap-2 py-3 text-sm font-medium text-primary-600 transition-colors hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300">
            {t('dashboard.viewAllUsage')}
            <Icon name="arrowRight" size="sm" />
          </Link>
        </div>}
    </div>
  </div>
}
