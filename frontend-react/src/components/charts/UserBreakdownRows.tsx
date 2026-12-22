import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadingSpinner } from '@/components/common/primitives'
import type { UserBreakdownItem } from '@/types'
import { formatTokenShare } from '@/utils/tokenShare'
import { formatCost, formatTokens } from './chartFormat'

/** Port of components/charts/UserBreakdownRows.vue. */
export function UserBreakdownRows({ items, loading = false, showAccountCost = true, totalTokens = 0 }: {
  items: UserBreakdownItem[]
  loading?: boolean
  showAccountCost?: boolean
  totalTokens?: number
}) {
  const { t } = useTranslation()
  const tokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, totalTokens)
  const userLabel = (user: UserBreakdownItem) => user.email || `User #${user.user_id}`
  const userInitial = (user: UserBreakdownItem) => {
    const label = userLabel(user).trim()
    return label ? label.charAt(0) : 'U'
  }
  return <div className="dist-children" data-testid="distribution-breakdown">
    {loading ? <div className="dist-leaf-empty" data-testid="distribution-breakdown-loading">
      <div className="flex justify-center py-1"><LoadingSpinner size="sm" /></div>
    </div> : items.length === 0 ? <div className="dist-leaf-empty" data-testid="distribution-breakdown-empty">
      {t('admin.dashboard.noDataAvailable')}
    </div> : <>
      <div className="dist-children-head">
        <span>{t('admin.dashboard.userBreakdownCount', { count: items.length })}</span>
      </div>
      {items.map(user => <div key={user.user_id} className="dist-leaf" data-testid="distribution-breakdown-item">
        <div className="dist-leaf-top">
          <div className="dist-leaf-user">
            <span className="dist-leaf-avatar" aria-hidden="true">{userInitial(user)}</span>
            <span className="dist-leaf-email" title={userLabel(user)}>{userLabel(user)}</span>
          </div>
          <div className="dist-card-primary">
            <span className="dist-primary-val dist-primary-val-sm">{formatTokens(user.total_tokens)}</span>
            {tokenShare(user.total_tokens) && <span className="dist-share-pill">{tokenShare(user.total_tokens)}</span>}
          </div>
        </div>
        <div className="dist-card-meta">
          <span className="dist-metric">
            <span className="dist-metric-label">{t('admin.dashboard.requests')}</span>
            <span className="dist-metric-val">{user.requests.toLocaleString()}</span>
          </span>
          <div className="dist-meta-group">
            <span className="dist-metric">
              <span className="dist-metric-label">{t('admin.dashboard.actual')}</span>
              <span className="dist-metric-val is-actual">${formatCostOrZero(user.actual_cost)}</span>
            </span>
            {showAccountCost && <Fragment>
              <span className="dist-meta-sep" aria-hidden="true">·</span>
              <span className="dist-metric">
                <span className="dist-metric-label">{t('admin.dashboard.accountCost')}</span>
                <span className="dist-metric-val is-account">${formatCostOrZero(user.account_cost)}</span>
              </span>
            </Fragment>}
            <span className="dist-meta-sep" aria-hidden="true">·</span>
            <span className="dist-metric">
              <span className="dist-metric-label">{t('admin.dashboard.standard')}</span>
              <span className="dist-metric-val is-standard">${formatCostOrZero(user.cost)}</span>
            </span>
          </div>
        </div>
      </div>)}
    </>}
  </div>
}

// Vue's UserBreakdownRows.formatCost renders null/undefined as "0.0000" (same as formatCost(0)).
const formatCostOrZero = (value: number | null | undefined) => value == null ? '0.0000' : formatCost(value)
