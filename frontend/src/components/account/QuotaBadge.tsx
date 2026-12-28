import { useTranslation } from 'react-i18next'

/** Port of components/account/QuotaBadge.vue. */
export function QuotaBadge({ used, limit, label }: { used: number; limit: number; label?: string }) {
  const { t } = useTranslation()
  const badgeClass = used >= limit ? 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-400'
    : used >= limit * 0.8 ? 'bg-yellow-100/[0.15] text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
    : 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
  const tooltip = used >= limit ? t('admin.accounts.capacity.quota.exceeded') : t('admin.accounts.capacity.quota.normal')
  const fmt = (v: number) => v.toFixed(2)
  return <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-px text-[10px] font-medium leading-tight ${badgeClass}`} title={tooltip}>
    {label ? <span className="font-semibold opacity-70">{label}</span>
      : <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z" />
      </svg>}
    <span className="font-mono">${fmt(used)}</span>
    <span className="surface-muted">/</span>
    <span className="font-mono">${fmt(limit)}</span>
  </span>
}
export default QuotaBadge
