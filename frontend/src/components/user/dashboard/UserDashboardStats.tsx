import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'
import type { PlatformDashboardStats, UserDashboardStats as UserStatsType } from '@/api/usage'
import type { PlatformQuotaItem } from '@/types'
import type { GroupBalanceSummary } from '@/api/redeem'
import { GroupBalanceList } from '@/components/user/GroupBalanceList'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { platformGradientClass } from '@/utils/platformColors'
import './userDashboard.css'

interface FusedPlatformCard {
  platform: string
  total_actual_cost: number
  today_actual_cost: number
  total_requests: number
  total_tokens: number
  isOther?: boolean
  quota?: PlatformQuotaItem
}

type Section = 'summary' | 'details' | 'overview' | 'platforms' | 'all'

const PLATFORM_LABELS: Record<string, string> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
  antigravity: 'Antigravity',
  grok: 'Grok',
  kimi: 'Kimi',
  zhipu: 'Zhipu GLM',
  deepseek: 'DeepSeek',
  minimax: 'MiniMax',
  stepfun: 'StepFun',
  typesafe: 'TypeSafe / Jev',
}
const platformLabel = (p: string) => PLATFORM_LABELS[p] ?? p

const OTHER_THRESHOLD = 0.0001
const PLATFORM_ORDER = ['anthropic', 'openai', 'gemini', 'antigravity', 'grok', 'typesafe']

type QuotaWindow = 'daily' | 'weekly' | 'monthly'
type QuotaField = `${QuotaWindow}_limit_usd` | `${QuotaWindow}_usage_usd` | `${QuotaWindow}_window_resets_at`
const quotaVal = (q: PlatformQuotaItem | undefined, key: QuotaField) => q?.[key]

function hasAnyLimit(q: PlatformQuotaItem | undefined): boolean {
  if (!q) return false
  return q.daily_limit_usd != null || q.weekly_limit_usd != null || q.monthly_limit_usd != null
}
const calcPercent = (usage: number, limit: number): number => !limit || limit <= 0 ? 0 : Math.min(100, Math.max(0, Math.round((usage / limit) * 100)))
const quotaBarClass = (p: number) => p >= 95 ? 'bg-red-500' : p >= 75 ? 'bg-amber-500' : 'bg-green-500'

const usdFormatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatUsd = (n: number) => Number.isFinite(n) ? usdFormatter.format(n) : '0.00'

function formatResetTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
}

const balanceFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatNumber = (n = 0) => n.toLocaleString()
const formatCost = (c = 0) => c.toFixed(4)
const formatTokens = (t = 0) => t >= 1_000_000 ? `${(t / 1_000_000).toFixed(1)}M` : t >= 1000 ? `${(t / 1000).toFixed(1)}K` : t.toString()

export function UserDashboardStats({ section = 'all', workspace = false, stats, balance, frozenBalance, isSimple, platformQuotas, groupBalances = [] }: {
  section?: Section
  workspace?: boolean
  stats: UserStatsType
  balance: number
  frozenBalance?: number
  isSimple: boolean
  platformQuotas?: PlatformQuotaItem[] | null
  groupBalances?: GroupBalanceSummary[]
}) {
  const { t } = useTranslation()
  const showSummary = section === 'all' || section === 'summary' || section === 'overview'
  const showPerformance = section === 'all' || section === 'details' || section === 'overview'
  const showPlatforms = section === 'all' || section === 'details' || section === 'platforms'
  const kpiCardClass = (tone: string) => cls('card kpi-card card-enter min-w-0', tone)
  const kpiValueClass = 'kpi-value'

  const platformCards = useMemo<FusedPlatformCard[]>(() => {
    const byPlat = new Map<string, PlatformDashboardStats>()
    for (const item of stats?.by_platform ?? []) byPlat.set(item.platform, item)
    const byQuota = new Map<string, PlatformQuotaItem>()
    for (const q of platformQuotas ?? []) byQuota.set(q.platform, q)
    const platforms = new Set<string>(byPlat.keys())
    for (const [platform, q] of byQuota) if (hasAnyLimit(q)) platforms.add(platform)
    const cards: FusedPlatformCard[] = []
    for (const p of platforms) {
      const stat = byPlat.get(p)
      cards.push({
        platform: p,
        total_actual_cost: stat?.total_actual_cost ?? 0,
        today_actual_cost: stat?.today_actual_cost ?? 0,
        total_requests: stat?.total_requests ?? 0,
        total_tokens: stat?.total_tokens ?? 0,
        quota: byQuota.get(p),
      })
    }
    cards.sort((a, b) => {
      const ai = PLATFORM_ORDER.indexOf(a.platform)
      const bi = PLATFORM_ORDER.indexOf(b.platform)
      if (ai === -1 && bi === -1) return a.platform.localeCompare(b.platform)
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    })
    const total = stats?.total_actual_cost ?? 0
    const today = stats?.today_actual_cost ?? 0
    const sumTotal = cards.reduce((s, c) => s + c.total_actual_cost, 0)
    const sumToday = cards.reduce((s, c) => s + c.today_actual_cost, 0)
    const diffTotal = Math.max(0, total - sumTotal)
    const diffToday = Math.max(0, today - sumToday)
    const summedTokens = cards.reduce((sum, card) => sum + card.total_tokens, 0)
    const diffTotalTokens = Math.max(0, (stats?.total_tokens ?? 0) - summedTokens)
    if (diffTotal > OTHER_THRESHOLD || diffToday > OTHER_THRESHOLD || diffTotalTokens > 0) {
      cards.push({ platform: '__other__', total_actual_cost: diffTotal, today_actual_cost: diffToday, total_requests: 0, total_tokens: diffTotalTokens, isOther: true })
    }
    return cards
  }, [stats, platformQuotas])

  const todayCacheTokens = sumTokenBuckets(stats?.today_cache_creation_tokens, stats?.today_cache_read_tokens)
  const totalCacheTokens = sumTokenBuckets(stats?.total_cache_creation_tokens, stats?.total_cache_read_tokens)
  const todayTokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, stats?.today_tokens)
  const totalTokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, stats?.total_tokens)
  const platformTokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, stats?.total_tokens)
  const platformCount = platformCards.filter(c => !c.isOther).length
  const share = (value: string | null) => value ? ` (${value})` : ''

  return <>
    {showSummary && <div className={['grid grid-cols-1 gap-3 sm:grid-cols-2', workspace && section !== 'overview' ? 'dashboard-kpis workspace-fixed' : '', isSimple ? 'xl:grid-cols-3' : 'xl:grid-cols-4'].filter(Boolean).join(' ')}>
      {!isSimple && <div className={kpiCardClass('tone-emerald')} data-testid="kpi-card">
        <div className="kpi-top">
          <span>{t('dashboard.balance')} · {t('common.available')}</span>
          <span className="kpi-icon"><Icon name="creditCard" size="sm" /></span>
        </div>
        <p className={cls(kpiValueClass, 'text-emerald-600 dark:text-emerald-400')}>
          <NumberFlowValue value={balance} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} prefix="$" locales="en-US" />
        </p>
        {!!frozenBalance && <p className="kpi-meta text-amber-600">{t('inspection.frozen')} ${balanceFormat.format(frozenBalance)}</p>}
      </div>}
      <div className={kpiCardClass('tone-indigo')} data-testid="kpi-card">
        <div className="kpi-top">
          <span>{t('inspection.todayRecords')}</span>
          <span className="kpi-icon"><Icon name="chart" size="sm" /></span>
        </div>
        <p className={kpiValueClass}><NumberFlowValue value={stats.today_requests} format={{ maximumFractionDigits: 0 }} locales="en-US" /></p>
        <p className="kpi-meta">{t('inspection.recordsHint')}</p>
      </div>
      <div className={kpiCardClass('tone-cyan')} data-testid="kpi-card">
        <div className="kpi-top">
          <span>{t('dashboard.todayCost')} · {t('dashboard.actual')}</span>
          <span className="kpi-icon"><Icon name="dollar" size="sm" /></span>
        </div>
        <p className={kpiValueClass}>
          <NumberFlowValue value={stats.today_actual_cost} format={{ minimumFractionDigits: 2, maximumFractionDigits: 8 }} prefix="$" locales="en-US" />
        </p>
        <p className="kpi-meta">{t('dashboard.standard')} ${formatCost(stats.today_cost)}</p>
      </div>
      <div className={kpiCardClass('tone-amber')} data-testid="kpi-card">
        <div className="kpi-top">
          <span>{t('dashboard.todayTokens')}</span>
          <span className="kpi-icon"><Icon name="cube" size="sm" /></span>
        </div>
        <p className={kpiValueClass}><NumberFlowValue value={stats.today_tokens} format={{ notation: 'compact', maximumFractionDigits: 1 }} locales="en-US" /></p>
        <div className="kpi-meta tabular-nums">
          <span>{t('dashboard.input')}: {formatTokens(stats.today_input_tokens)}{share(todayTokenShare(stats.today_input_tokens))}</span>
          <span>{t('dashboard.output')}: {formatTokens(stats.today_output_tokens)}{share(todayTokenShare(stats.today_output_tokens))}</span>
          <span>{t('dashboard.cache')}: {formatTokens(todayCacheTokens)}{share(todayTokenShare(todayCacheTokens))}</span>
        </div>
      </div>
    </div>}
    {showSummary && groupBalances.length > 0 && <div className={section === 'overview' ? '' : 'mt-3'} data-testid="dashboard-group-balances">
      <GroupBalanceList balances={groupBalances} compact />
    </div>}
    {showPerformance && <section className="card card-enter" data-testid="dashboard-performance" aria-label={t('dashboard.performance')}>
      <div className="section-head">
        <h3 className="card-title">{t('dashboard.performance')}</h3>
      </div>
      <div className="section-body grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div data-testid="performance-card" className="surface-subcard min-w-0 p-3"><p className="text-xs surface-muted">{t('dashboard.apiKeys')}</p><p className="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white">{stats.active_api_keys} / {stats.total_api_keys}</p></div>
        <div data-testid="performance-card" className="surface-subcard min-w-0 p-3"><p className="text-xs surface-muted">RPM / TPM</p><p className="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white"><NumberFlowValue value={stats.rpm} format={{ maximumFractionDigits: 0 }} locales="en-US" /> / <NumberFlowValue value={stats.tpm} format={{ notation: 'compact', maximumFractionDigits: 1 }} locales="en-US" /></p><p className="mt-1 text-xs surface-muted">{t('inspection.performanceHint')}</p></div>
        <div data-testid="performance-card" className="surface-subcard min-w-0 p-3"><p className="text-xs surface-muted">{t('dashboard.avgResponse')}</p><p className="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white">{stats.total_requests ? stats.average_duration_ms >= 1000
          ? <NumberFlowValue value={stats.average_duration_ms / 1000} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} suffix="s" locales="en-US" />
          : <NumberFlowValue value={stats.average_duration_ms} format={{ maximumFractionDigits: 0 }} suffix="ms" locales="en-US" /> : '—'}</p><p className="mt-1 text-xs surface-muted">{t('inspection.durationHint')}</p></div>
        <div data-testid="performance-card" className="surface-subcard min-w-0 p-3"><p className="text-xs surface-muted">{t('dashboard.totalTokens')}</p><p className="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white"><NumberFlowValue value={stats.total_tokens} format={{ notation: 'compact', maximumFractionDigits: 1 }} locales="en-US" /></p><p className="mt-1 text-xs tabular-nums surface-muted">{t('dashboard.cache')} {formatTokens(totalCacheTokens)}{share(totalTokenShare(totalCacheTokens))}</p></div>
      </div>
    </section>}
    {showPlatforms && !isSimple && platformCards.length > 0 && <div className="card card-enter">
      <div className="section-head">
        <h3 className="card-title">{t('dashboard.platformBreakdown')}</h3>
        <span className="badge badge-primary">{t('dashboard.platformCount', { count: platformCount })}</span>
      </div>
      <div className="section-body grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5">
        {platformCards.map(item => <div key={item.platform} data-testid="platform-card" data-platform={item.platform}
          className={'surface-subcard min-w-0 p-3' + (item.isOther ? ' border-dashed' : '')}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
              {item.isOther ? <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md surface-inset surface-muted"><Icon name="cube" size="xs" /></span>
                : <span className={cls('grid h-7 w-7 shrink-0 place-items-center rounded-md bg-linear-to-br text-white shadow-sm', platformGradientClass(item.platform))}><PlatformIcon platform={item.platform} size="sm" /></span>}
              <span className="truncate">{item.isOther ? t('dashboard.platformOther') : platformLabel(item.platform)}</span>
            </span>
            <span className="shrink-0 font-mono text-sm text-primary-600 dark:text-primary-400" title={t('dashboard.actual')}>${formatCost(item.total_actual_cost)}</span>
          </div>
          <div className="mt-2 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="surface-muted">{t('dashboard.todayCost')}</span>
              <span className="font-mono text-gray-900 dark:text-white">${formatCost(item.today_actual_cost)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="surface-muted">{t('dashboard.requests')}</span>
              <span className="font-mono surface-muted">{item.total_requests > 0 ? formatNumber(item.total_requests) : '-'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="surface-muted">{t('dashboard.tokens')}</span>
              <span className="font-mono surface-muted">
                {item.total_tokens > 0 ? <>{formatTokens(item.total_tokens)} {platformTokenShare(item.total_tokens) && <span className="surface-muted">({platformTokenShare(item.total_tokens)})</span>}</> : '-'}
              </span>
            </div>
          </div>
          {hasAnyLimit(item.quota) && !item.isOther && <div className="mt-3 space-y-1.5 border-t border-[var(--surface-edge)] pt-2.5">
            <p className="text-[10px] uppercase tracking-wide surface-muted">{t('dashboard.platformQuota.title')}</p>
            {(['daily', 'weekly', 'monthly'] as const).map(w => {
              const limit = quotaVal(item.quota, `${w}_limit_usd`) as number | null | undefined
              if (limit == null) return null
              const usage = (quotaVal(item.quota, `${w}_usage_usd`) as number | null | undefined) ?? 0
              const resets = quotaVal(item.quota, `${w}_window_resets_at`) as string | null | undefined
              if (limit === 0) return <div key={w} className="space-y-0.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="surface-muted">{t(`dashboard.platformQuota.${w}`)}</span>
                  <span className="font-mono text-red-500">{t('dashboard.platformQuota.disabled')}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-700">
                  <div className="console-data-mark h-full w-full rounded-full bg-red-500" />
                </div>
              </div>
              const percent = calcPercent(usage, limit)
              return <div key={w} className="space-y-0.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="surface-muted">{t(`dashboard.platformQuota.${w}`)}</span>
                  <span className="font-mono surface-muted">${formatUsd(usage)} / ${formatUsd(limit)}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-700">
                  <div className={'console-data-mark h-full rounded-full transition-all ' + quotaBarClass(percent)} style={{ width: percent + '%' }} />
                </div>
                {resets && <p className="text-[10px] surface-muted">{t('dashboard.platformQuota.resetsAt', { time: formatResetTime(resets) })}</p>}
              </div>
            })}
          </div>}
        </div>)}
      </div>
    </div>}
  </>
}
