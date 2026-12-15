import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { hasActiveSubscriptions as selectHasActive, useSubscriptionStore } from '@/stores/subscriptions'
import { useAppStore } from '@/stores/app'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import type { UserSubscription } from '@/types'
import { Icon } from './Icon'

function getMaxUsagePercentage(sub: UserSubscription): number {
  const percentages: number[] = []
  if (sub.group?.daily_limit_usd) percentages.push(((sub.daily_usage_usd || 0) / sub.group.daily_limit_usd) * 100)
  if (sub.group?.weekly_limit_usd) percentages.push(((sub.weekly_usage_usd || 0) / sub.group.weekly_limit_usd) * 100)
  if (sub.group?.monthly_limit_usd) percentages.push(((sub.monthly_usage_usd || 0) / sub.group.monthly_limit_usd) * 100)
  if (sub.group?.five_hour_limit_usd) percentages.push(((sub.five_hour_usage_usd || 0) / sub.group.five_hour_limit_usd) * 100)
  return percentages.length > 0 ? Math.max(...percentages) : 0
}

function isUnlimited(sub: UserSubscription): boolean {
  return !sub.group?.daily_limit_usd && !sub.group?.weekly_limit_usd && !sub.group?.monthly_limit_usd && !sub.group?.five_hour_limit_usd
}

function getProgressDotClass(sub: UserSubscription): string {
  if (isUnlimited(sub)) return 'bg-emerald-500'
  const max = getMaxUsagePercentage(sub)
  if (max >= 90) return 'bg-red-500'
  if (max >= 70) return 'bg-orange-500'
  return 'bg-green-500'
}

function getProgressBarClass(used: number | undefined, limit: number | null | undefined): string {
  if (!limit || limit === 0) return 'bg-gray-400'
  const percentage = ((used || 0) / limit) * 100
  if (percentage >= 90) return 'bg-red-500'
  if (percentage >= 70) return 'bg-orange-500'
  return 'bg-green-500'
}

function getProgressWidth(used: number | undefined, limit: number | null | undefined): string {
  if (!limit || limit === 0) return '0%'
  return `${Math.min(((used || 0) / limit) * 100, 100)}%`
}

function formatUsage(used: number | undefined, limit: number | null | undefined): string {
  return `$${(used || 0).toFixed(2)}/$${limit?.toFixed(2) || '∞'}`
}

function getDaysRemainingClass(expiresAt: string): string {
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  if (days <= 3) return 'text-red-600 dark:text-red-400'
  if (days <= 7) return 'text-orange-600 dark:text-orange-400'
  return 'surface-muted'
}

export function SubscriptionProgressMini({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation()
  const activeSubscriptions = useSubscriptionStore(state => state.activeSubscriptions)
  const hasActive = useSubscriptionStore(selectHasActive)
  const settings = useAppStore(state => state.cachedPublicSettings)
  // The flag keeps the badge and the "view all" entry hidden once subscriptions are switched off.
  const featureEnabled = resolveFeatureFlag(settings, FeatureFlags.subscription)
  const containerRef = useRef<HTMLDivElement>(null)
  const [tooltipOpen, setTooltipOpen] = useState(false)

  const displaySubscriptions = useMemo(() => [...activeSubscriptions].sort((a, b) => getMaxUsagePercentage(b) - getMaxUsagePercentage(a)), [activeSubscriptions])

  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setTooltipOpen(false)
    }
    document.addEventListener('click', outside)
    // The actual data loading is handled globally by the app root.
    if (featureEnabled) {
      useSubscriptionStore.getState().fetchActiveSubscriptions().catch(error => console.error('Failed to load subscriptions in SubscriptionProgressMini:', error))
    }
    return () => document.removeEventListener('click', outside)
  }, [featureEnabled])

  const formatDaysRemaining = (expiresAt: string): string => {
    const diff = new Date(expiresAt).getTime() - Date.now()
    if (diff < 0) return t('subscriptionProgress.expired')
    const days = Math.ceil(diff / (1000 * 60 * 60 * 24))
    if (days === 0) return t('subscriptionProgress.expiresToday')
    if (days === 1) return t('subscriptionProgress.expiresTomorrow')
    return t('subscriptionProgress.daysRemaining', { days })
  }

  if (!featureEnabled || !hasActive) return null

  const rows: Array<{ key: 'fiveHour' | 'daily' | 'weekly' | 'monthly'; used: (s: UserSubscription) => number | undefined; limit: (s: UserSubscription) => number | null | undefined }> = [
    { key: 'fiveHour', used: s => s.five_hour_usage_usd, limit: s => s.group?.five_hour_limit_usd },
    { key: 'daily', used: s => s.daily_usage_usd, limit: s => s.group?.daily_limit_usd },
    { key: 'weekly', used: s => s.weekly_usage_usd, limit: s => s.group?.weekly_limit_usd },
    { key: 'monthly', used: s => s.monthly_usage_usd, limit: s => s.group?.monthly_limit_usd },
  ]

  return <div className="relative" ref={containerRef}>
    <button onClick={() => setTooltipOpen(open => !open)}
      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--surface-edge)] bg-purple-50/[0.15] px-3 py-1.5 transition-colors hover:bg-purple-100/25 dark:bg-purple-900/20 dark:hover:bg-purple-900/30"
      title={t('subscriptionProgress.viewDetails')}>
      <Icon name="creditCard" size="sm" className="text-purple-600 dark:text-purple-400" />
      <div className="flex items-center gap-1.5">
        <div className="flex items-center gap-0.5">
          {displaySubscriptions.slice(0, 3).map((sub, index) => <div key={index} className={'console-data-mark h-2 w-2 rounded-full ' + getProgressDotClass(sub)}></div>)}
        </div>
        <span className="tabular-nums text-xs font-medium text-purple-700 dark:text-purple-300">{activeSubscriptions.length}</span>
      </div>
    </button>

    {tooltipOpen && <div className={'glass-surface z-50 mt-2 overflow-hidden ' + (inline ? 'w-full' : 'absolute right-0 w-[340px] max-w-[calc(100vw-24px)]')}>
      <div className="border-b border-[var(--surface-edge)] p-3">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('subscriptionProgress.title')}</h3>
        <p className="mt-0.5 text-xs surface-muted">{t('subscriptionProgress.activeCount', { count: activeSubscriptions.length })}</p>
      </div>
      <div className="max-h-64 overflow-y-auto">
        {displaySubscriptions.map(subscription => <div key={subscription.id} className="border-b border-[var(--surface-edge)] p-3 last:border-b-0">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-gray-900 dark:text-white">{subscription.group?.name || `Group #${subscription.group_id}`}</span>
            {subscription.expires_at && <span className={'text-xs ' + getDaysRemainingClass(subscription.expires_at)}>{formatDaysRemaining(subscription.expires_at)}</span>}
          </div>
          <div className="space-y-1.5">
            {isUnlimited(subscription)
              ? <div className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-emerald-50 to-teal-50 px-2.5 py-1.5 dark:from-emerald-900/20 dark:to-teal-900/20">
                <span className="text-lg text-emerald-600 dark:text-emerald-400">∞</span>
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{t('subscriptionProgress.unlimited')}</span>
              </div>
              : rows.map(row => row.limit(subscription) ? <div key={row.key} className="flex items-center gap-2">
                <span className="w-8 flex-shrink-0 text-[10px] surface-muted">{t(`subscriptionProgress.${row.key}`)}</span>
                <div className="h-1.5 min-w-0 flex-1 rounded-full bg-gray-200 dark:bg-dark-600">
                  <div className={'console-data-mark h-1.5 rounded-full transition-all ' + getProgressBarClass(row.used(subscription), row.limit(subscription))}
                    style={{ width: getProgressWidth(row.used(subscription), row.limit(subscription)) }}></div>
                </div>
                <span className="w-24 flex-shrink-0 text-right text-[10px] surface-muted">{formatUsage(row.used(subscription), row.limit(subscription))}</span>
              </div> : null)}
          </div>
        </div>)}
      </div>
      <div className="border-t border-[var(--surface-edge)] p-2">
        <Link to="/subscriptions" onClick={() => setTooltipOpen(false)}
          className="block w-full rounded-lg py-1.5 text-center text-xs font-medium text-primary-600 transition-colors hover:surface-hover dark:text-primary-400">
          {t('subscriptionProgress.viewAll')}
        </Link>
      </div>
    </div>}
  </div>
}
