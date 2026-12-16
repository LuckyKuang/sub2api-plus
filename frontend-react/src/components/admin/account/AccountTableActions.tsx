import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'

/** Port of components/admin/account/AccountTableActions.vue. */
export function AccountTableActions({ loading, onRefresh, onCreate, before, after, beforeCreate, afterCreate }: {
  loading?: boolean; onRefresh: () => void; onCreate: () => void
  before?: ReactNode; after?: ReactNode; beforeCreate?: ReactNode; afterCreate?: ReactNode
}) {
  const { t } = useTranslation()
  return <div className="filter-actions">
    {before}
    <button onClick={onRefresh} disabled={loading} className="btn btn-secondary" aria-label={t('common.refresh')}>
      <Icon name="refresh" size="md" className={loading ? 'animate-spin' : ''} />
    </button>
    {after}
    {beforeCreate}
    <button onClick={onCreate} className="btn btn-primary">{t('admin.accounts.createAccount')}</button>
    {afterCreate}
  </div>
}
export default AccountTableActions
