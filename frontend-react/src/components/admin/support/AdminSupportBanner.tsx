import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import type { AdminSupportUser } from '@/api/admin/supportView'

export function AdminSupportBanner({ target, className = '' }: { target: AdminSupportUser; className?: string }) {
  const { t } = useTranslation()
  const targetLabel = target.username?.trim() || target.email
  return <section className={'rounded-xl border border-amber-200 bg-amber-50/90 p-4 shadow-sm dark:border-amber-800/70 dark:bg-amber-950/30 ' + className} role="status">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
          <Icon name="eye" size="md" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-amber-950 dark:text-amber-100">{t('admin.support.bannerTitle')}</p>
          <p className="mt-0.5 break-words text-sm text-amber-800 dark:text-amber-200">{t('admin.support.bannerDescription', { account: targetLabel, id: target.id })}</p>
        </div>
      </div>
      <span className="inline-flex flex-shrink-0 items-center rounded-md border border-amber-300 bg-amber-100/40 px-3 py-1 text-xs font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-200">
        {t('admin.support.readOnly')}
      </span>
    </div>
  </section>
}
