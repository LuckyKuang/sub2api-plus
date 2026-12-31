import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import type { AdminSupportUser } from '@/api/admin/supportView'

export function AdminSupportBanner({ target, className = '' }: { target: AdminSupportUser; className?: string }) {
  const { t } = useTranslation()
  const targetLabel = target.username?.trim() || target.email
  return <section className={'card tone-amber flex flex-col gap-3 bg-amber-50/60 p-4 dark:bg-amber-950/25 sm:flex-row sm:items-center sm:justify-between ' + className} role="status">
    <div className="flex min-w-0 items-start gap-3">
      <span className="kpi-icon shrink-0">
        <Icon name="eye" size="md" />
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-amber-950 dark:text-amber-100">{t('admin.support.bannerTitle')}</p>
        <p className="mt-0.5 break-words text-sm text-amber-800 dark:text-amber-200">{t('admin.support.bannerDescription', { account: targetLabel, id: target.id })}</p>
      </div>
    </div>
    <span className="badge badge-warning shrink-0">
      {t('admin.support.readOnly')}
    </span>
  </section>
}
