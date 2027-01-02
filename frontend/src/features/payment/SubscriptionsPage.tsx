import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { getMySubscriptions } from '@/api/subscriptions'
import type { UserSubscription } from '@/types'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { cx } from '@/components/common/primitives'
import { UserCardScroll } from '@/components/user/UserCardScroll'
import { useAppStore } from '@/stores/app'
import { formatDateTimeToMinute } from '@/utils/format'
import { formatPeakRateWindow, hasPeakRate, serverTimezoneLabel } from '@/utils/peak-rate'
import { platformBadgeClass, platformBorderClass, platformButtonClass, platformLabel } from '@/utils/platformColors'
import { getExpirationDateRelation, getRemainingDurationParts, isOneTimeDailyQuota, type RemainingDurationParts } from '@/utils/subscriptionQuota'
import { userQueryKey } from '@/features/user/hooks/useUserData'
import './subscriptions.css'

function platformAccentDotClass(p: string): string {
  switch (p) {
    case 'anthropic': return 'bg-orange-500'
    case 'openai': return 'bg-emerald-500'
    case 'antigravity': return 'bg-purple-500'
    case 'gemini': return 'bg-blue-500'
    default: return 'bg-gray-400'
  }
}

function expirationTimestamp(expiresAt: string | null): number {
  const timestamp = Date.parse(expiresAt ?? '')
  return Number.isNaN(timestamp) ? Number.MIN_SAFE_INTEGER : timestamp
}

function getProgressWidth(used: number | undefined, limit: number | null | undefined): string {
  if (!limit || limit === 0) return '0%'
  return `${Math.min(((used || 0) / limit) * 100, 100)}%`
}

function getProgressBarClass(used: number | undefined, limit: number | null | undefined): string {
  if (!limit || limit === 0) return 'bg-gray-400'
  const percentage = ((used || 0) / limit) * 100
  if (percentage >= 90) return 'bg-red-500'
  if (percentage >= 70) return 'bg-orange-500'
  return 'bg-green-500'
}

function getExpirationClass(expiresAt: string): string {
  const diff = new Date(expiresAt).getTime() - Date.now()
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24))
  if (diff <= 0) return 'text-red-600 dark:text-red-400 font-medium'
  if (days <= 3) return 'text-red-600 dark:text-red-400'
  if (days <= 7) return 'text-orange-600 dark:text-orange-400'
  return 'surface-muted'
}

function formatDurationParts(parts: RemainingDurationParts): string {
  if (parts.days > 0) return `${parts.days}d ${parts.hours}h`
  if (parts.hours > 0) return `${parts.hours}h ${parts.minutes}m`
  return `${parts.minutes}m`
}

type Translate = (key: string, params?: Record<string, unknown>) => string

function UsageRow({ label, used, limit, children }: { label: string; used: number | undefined; limit: number; children?: React.ReactNode }) {
  return <div className="space-y-1.5">
    <div className="flex items-center justify-between">
      <span className="text-xs font-medium surface-muted">{label}</span>
      <span className="text-xs tabular-nums surface-muted">${(used || 0).toFixed(2)} / ${limit.toFixed(2)}</span>
    </div>
    <div className="relative h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
      <div className={cx('console-data-mark absolute inset-y-0 left-0 rounded-full transition-all duration-300', getProgressBarClass(used, limit))}
        style={{ width: getProgressWidth(used, limit) }} />
    </div>
    {children}
  </div>
}

export default function SubscriptionsPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const showError = useAppStore(state => state.showError)
  const serverUtcOffset = useAppStore(state => state.cachedPublicSettings?.server_utc_offset)
  const query = useQuery({ queryKey: userQueryKey('subscriptions', i18n.language), queryFn: getMySubscriptions })
  const loading = query.isPending
  const [historyOpen, setHistoryOpen] = useState(false)
  const current = useMemo(() => (query.data || []).filter(item => item.status !== 'expired'), [query.data])
  const history = useMemo(() => (query.data || []).filter(item => item.status === 'expired').sort((a, b) => expirationTimestamp(b.expires_at) - expirationTimestamp(a.expires_at)), [query.data])

  useEffect(() => {
    if (query.isError) { console.error('Failed to load subscriptions:', query.error); showError(t('userSubscriptions.failedToLoad')) }
  }, [query.isError, query.errorUpdatedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const tr = t as unknown as Translate

  const formatResetTime = (windowStart: string | null, windowHours: number): string => {
    if (!windowStart) return tr('userSubscriptions.windowNotActive')
    const end = new Date(new Date(windowStart).getTime() + windowHours * 60 * 60 * 1000)
    const parts = getRemainingDurationParts(end)
    return parts ? formatDurationParts(parts) : tr('userSubscriptions.windowNotActive')
  }
  const formatDailyUsageWindow = (subscription: UserSubscription): string => {
    if (isOneTimeDailyQuota(subscription) && subscription.expires_at) {
      const parts = getRemainingDurationParts(subscription.expires_at)
      if (!parts) return tr('userSubscriptions.windowNotActive')
      return tr('userSubscriptions.quotaEndsIn', { time: formatDurationParts(parts) })
    }
    return tr('userSubscriptions.resetIn', { time: formatResetTime(subscription.daily_window_start, 24) })
  }
  const formatExpirationDate = (expiresAt: string): string => {
    const now = new Date()
    const expires = new Date(expiresAt)
    const days = Math.ceil((expires.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    const relation = getExpirationDateRelation(expires, now)
    if (relation === null) return ''
    if (relation === 'expired') return tr('userSubscriptions.status.expired')
    const dateStr = formatDateTimeToMinute(expires)
    if (relation === 'today') return `${dateStr} (${tr('common.today')})`
    if (relation === 'tomorrow') return `${dateStr} (${tr('common.tomorrow')})`
    return tr('userSubscriptions.daysRemaining', { days }) + ` (${dateStr})`
  }

  const formatExpiredDate = (expiresAt: string | null): string => {
    if (!expiresAt) return '–'
    const date = new Date(expiresAt)
    if (Number.isNaN(date.getTime())) return expiresAt
    return date.toLocaleDateString(i18n.language.startsWith('zh') ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' })
  }

  return <div className="workspace-page subscriptions-page">
    <UserCardScroll label={t('userSubscriptions.title')} data-testid="subscriptions-activity">
      {!loading && <header className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h3 id="current-subscriptions-title" className="text-sm font-semibold">{t('userSubscriptions.currentTitle')}</h3>
        {current.length > 0 && <span className="text-xs tabular-nums surface-muted">
          {t('userSubscriptions.count', { count: current.length })}
        </span>}
      </header>}

      {loading ? <div role="status" className="flex justify-center py-10">
        <span className="sr-only">{t('common.loading')}</span>
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
      </div> : current.length === 0 ? <div className="card workspace-shell state-card">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary-500 text-white shadow-lg shadow-primary-500/25">
          <Icon name="creditCard" size="lg" />
        </div>
        <h4 className="text-base font-semibold text-gray-900 dark:text-white">{t('userSubscriptions.noActiveSubscriptions')}</h4>
        <p className="text-[13px] surface-muted">{t('userSubscriptions.noActiveSubscriptionsDesc')}</p>
      </div> : <section aria-labelledby="current-subscriptions-title" className="subscriptions-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {current.map(subscription => {
          const platform = subscription.group?.platform || ''
          const group = subscription.group
          return <div key={subscription.id} data-testid="subscription-card" className={cx('subscription-card-item card overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-lg', platformBorderClass(platform))}>
            <div className="flex flex-col items-stretch gap-2.5 border-b border-[var(--surface-edge)] p-3.5">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <div className={cx('console-data-mark mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', platformAccentDotClass(platform))} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="break-words text-[13px] font-semibold text-gray-900 dark:text-white [overflow-wrap:anywhere]">{group?.name || `Group #${subscription.group_id}`}</h3>
                    <span className={cx('badge border', platformBadgeClass(platform))}>{platformLabel(platform)}</span>
                  </div>
                  {group?.description && <p className="mt-0.5 break-words text-xs surface-muted [overflow-wrap:anywhere]">{group.description}</p>}
                  <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums surface-muted">
                    <span>{t('payment.planCard.rate')}: ×{group?.rate_multiplier ?? 1}</span>
                    {hasPeakRate(group) && <span className="text-amber-700 dark:text-amber-300">
                      {t('payment.planCard.peakRate')}: {formatPeakRateWindow(group, serverTimezoneLabel(serverUtcOffset))}
                    </span>}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <span className={cx('badge', subscription.status === 'active'
                  ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/40 dark:text-red-300')}>
                  {t(`userSubscriptions.status.${subscription.status}`)}
                </span>
                {subscription.status === 'active' && <button className={cx('rounded-lg px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition-colors', platformButtonClass(platform))}
                  onClick={() => navigate({ pathname: '/purchase', search: `?tab=subscription&group=${encodeURIComponent(String(subscription.group_id))}` })}>
                  {t('payment.renewNow')}
                </button>}
              </div>
            </div>

            <div className="space-y-3 p-3.5">
              <div className="flex items-start justify-between gap-2.5 text-xs" data-testid="subscription-expiration">
                <span className="shrink-0 whitespace-nowrap surface-muted">{t('userSubscriptions.expires')}</span>
                {subscription.expires_at
                  ? <span className={cx('min-w-0 text-right', getExpirationClass(subscription.expires_at))}>{formatExpirationDate(subscription.expires_at)}</span>
                  : <span className="surface-muted">{t('userSubscriptions.noExpiration')}</span>}
              </div>

              {!!group?.five_hour_limit_usd && <UsageRow label={t('userSubscriptions.fiveHour')} used={subscription.five_hour_usage_usd} limit={group.five_hour_limit_usd}>
                <p className="text-[11px] surface-muted">{subscription.five_hour_window_start
                  ? t('userSubscriptions.resetIn', { time: formatResetTime(subscription.five_hour_window_start, 5) })
                  : t('userSubscriptions.windowNotActive')}</p>
              </UsageRow>}
              {!!group?.daily_limit_usd && <UsageRow label={t('userSubscriptions.daily')} used={subscription.daily_usage_usd} limit={group.daily_limit_usd}>
                {subscription.daily_window_start && <p className="text-[11px] surface-muted">{formatDailyUsageWindow(subscription)}</p>}
              </UsageRow>}
              {!!group?.weekly_limit_usd && <UsageRow label={t('userSubscriptions.weekly')} used={subscription.weekly_usage_usd} limit={group.weekly_limit_usd}>
                {subscription.weekly_window_start && <p className="text-[11px] surface-muted">{t('userSubscriptions.resetIn', { time: formatResetTime(subscription.weekly_window_start, 168) })}</p>}
              </UsageRow>}
              {!!group?.monthly_limit_usd && <UsageRow label={t('userSubscriptions.monthly')} used={subscription.monthly_usage_usd} limit={group.monthly_limit_usd}>
                {subscription.monthly_window_start && <p className="text-[11px] surface-muted">{t('userSubscriptions.resetIn', { time: formatResetTime(subscription.monthly_window_start, 720) })}</p>}
              </UsageRow>}

              {!group?.daily_limit_usd && !group?.weekly_limit_usd && !group?.monthly_limit_usd && !group?.five_hour_limit_usd && <div className="surface-subcard flex items-center justify-center bg-emerald-500/10 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="text-3xl text-emerald-600 dark:text-emerald-400">∞</span>
                  <div>
                    <p className="text-[13px] font-medium text-emerald-700 dark:text-emerald-300">{t('userSubscriptions.unlimited')}</p>
                    <p className="text-[11px] text-emerald-600/70 dark:text-emerald-400/70">{t('userSubscriptions.unlimitedDesc')}</p>
                  </div>
                </div>
              </div>}
            </div>
          </div>
        })}
      </section>}

      {!loading && history.length > 0 && <section className="card workspace-shell subscription-history-card" aria-labelledby="subscription-history-title" data-testid="subscription-history">
        <button type="button" className="subscription-history-toggle" aria-expanded={historyOpen} aria-controls="subscription-history-list"
          onClick={() => setHistoryOpen(open => !open)}>
          <span className="subscription-history-toggle-title">
            <span id="subscription-history-title">{t('userSubscriptions.historyTitle')}</span>
            <span className="subscription-history-count">{history.length}</span>
          </span>
          <svg className="subscription-history-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        {historyOpen && <div id="subscription-history-list" className="subscription-history-list">
          {history.map(item => {
            const platform = item.group?.platform || ''
            const platformClass = platform.replace(/[^a-z0-9_-]/gi, '').toLowerCase()
            return <div key={item.id} className="subscription-history-item" data-testid="subscription-history-item">
              <div className="subscription-history-main">
                <span className={cx('subscription-history-icon', platformClass && `is-${platformClass}`)}>
                  <PlatformIcon platform={platform} size="sm" />
                </span>
                <div className="min-w-0">
                  <p className="subscription-history-name">{item.group?.name || `Group #${item.group_id}`}</p>
                  <p className="subscription-history-sub">{t('userSubscriptions.expiredOn', { date: formatExpiredDate(item.expires_at) })}</p>
                </div>
              </div>
              <button type="button" className="subscription-history-buy"
                onClick={() => navigate({ pathname: '/purchase', search: `?tab=subscription&group=${encodeURIComponent(String(item.group_id))}` })}>
                {t('userSubscriptions.buyAgain')}
              </button>
            </div>
          })}
        </div>}
      </section>}
    </UserCardScroll>
  </div>
}
