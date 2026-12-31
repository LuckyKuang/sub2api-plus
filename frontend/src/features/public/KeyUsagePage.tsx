import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { LocaleButton } from './components/LocaleButton'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { ErrorState, Input } from '@/components/common'
import { useAppStore } from '@/stores/app'
import { buildGatewayUrl } from '@/api/url'
import { sanitizeUrl } from '@/utils/url'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import './home.css'

type Range = 'today' | '7d' | '30d' | 'custom'
interface UsageTotals { requests?: number; input_tokens?: number; output_tokens?: number; cache_creation_tokens?: number; cache_read_tokens?: number; total_tokens?: number; actual_cost?: number }
interface RateLimit { window: string; used: number; limit: number; reset_at?: string; window_stats?: UsageTotals | null }
interface UsageResult {
  mode?: string; isValid?: boolean; status?: string; planName?: string; quota?: { used: number; limit: number; remaining: number }
  rate_limits?: RateLimit[]
  subscription?: { five_hour_usage_usd: number; five_hour_limit_usd: number; daily_usage_usd: number; daily_limit_usd: number; weekly_usage_usd: number; weekly_limit_usd: number; monthly_usage_usd: number; monthly_limit_usd: number; expires_at?: string }
  balance?: number; remaining?: number; expires_at?: string; days_until_expiry?: number
  usage?: { today?: UsageTotals; total?: UsageTotals; rpm?: number; tpm?: number; average_duration_ms?: number }
  model_stats?: Array<UsageTotals & { model?: string; cost?: number }>
  daily_usage?: Array<UsageTotals & { date: string; cost?: number; cache_write_tokens?: number }>
}
export interface RingItem { title: string; pct: number; amount: string; isBalance?: boolean; iconType: 'clock' | 'calendar' | 'dollar'; resetAt?: string | null }
export interface DetailRow { label: string; value: string; valueClass?: string }
export interface StatCell { label: string; value: string; share?: string | null }

const CIRCUMFERENCE = 2 * Math.PI * 68
const RING_GRADIENTS = [
  { from: '#6366f1', to: '#818cf8' },
  { from: '#6366F1', to: '#A5B4FC' },
  { from: '#10B981', to: '#6EE7B7' },
  { from: '#F59E0B', to: '#FCD34D' },
]

export const usd = (value?: number | null): string => value == null || value < 0 ? '-' : `$${Number(value).toFixed(2)}`
export const fmtNum = (value?: number | null): string => value == null ? '-' : value.toLocaleString()
export const formatDate = (iso: string | null | undefined, locale = 'en'): string => {
  if (!iso) return '-'
  const date = new Date(iso)
  return date.toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' })
}
export const getUsageColor = (pct: number): string => pct > 90 ? 'text-rose-500' : pct > 70 ? 'text-amber-500' : 'text-emerald-500'
export const getRingOffset = (ring: { pct: number; isBalance?: boolean }, ringAnimated: boolean): number => {
  if (!ringAnimated) return CIRCUMFERENCE
  if (ring.isBalance) return 0
  return CIRCUMFERENCE - (Math.min(ring.pct, 100) / 100) * CIRCUMFERENCE
}
export const formatResetTime = (resetAt: string | null | undefined, now: Date, t: (key: string) => string): string => {
  if (!resetAt) return ''
  const diff = new Date(resetAt).getTime() - now.getTime()
  if (diff <= 0) return t('keyUsage.resetNow')
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  const mins = Math.floor((diff % 3600000) / 60000)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}
export const buildRingGridClass = (ringItems: RingItem[]): string => {
  if (ringItems.length === 1) return 'grid grid-cols-1 max-w-md mx-auto gap-6'
  if (ringItems.length === 2) return 'grid grid-cols-1 md:grid-cols-2 gap-6'
  return 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6'
}
const localDate = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
const browserTimezone = (): string => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}
export const buildDateParams = (range: Range, customStart: string, customEnd: string, days: number, now = new Date(), timezone = browserTimezone()): string => {
  const params = new URLSearchParams()
  if (range === 'custom') {
    if (customStart && customEnd) { params.set('start_date', customStart); params.set('end_date', customEnd) }
  } else {
    const end = localDate(now)
    const start = range === 'today' ? end : localDate(new Date(now.getTime() - (range === '7d' ? 7 : 30) * 86400000))
    params.set('start_date', start); params.set('end_date', end)
  }
  params.set('days', String(days)); params.set('timezone', timezone)
  return params.toString()
}
export const dailyTokenShare = (row: { input_tokens?: number; output_tokens?: number; cache_read_tokens?: number; cache_write_tokens?: number }, tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, sumTokenBuckets(row.input_tokens, row.output_tokens, row.cache_read_tokens, row.cache_write_tokens))
export const modelTokenShare = (tokens: number | null | undefined, totalTokens: number | null | undefined): string | null => formatTokenShare(tokens, totalTokens)
export const totalTokenShare = (data: UsageResult | null, tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, data?.usage?.total?.total_tokens)

export const buildRingItems = (data: UsageResult | null, t: (key: string) => string): RingItem[] => {
  if (!data) return []
  const items: RingItem[] = []
  if (data.mode === 'quota_limited') {
    if (data.quota) {
      const pct = data.quota.limit > 0 ? Math.min(Math.round((data.quota.used / data.quota.limit) * 100), 100) : 0
      items.push({ title: t('keyUsage.totalQuota'), pct, amount: `${usd(data.quota.used)} / ${usd(data.quota.limit)}`, iconType: 'dollar' })
    }
    for (const rl of data.rate_limits || []) {
      const labels: Record<string, string> = { '5h': t('keyUsage.limit5h'), '1d': t('keyUsage.limitDaily'), '7d': t('keyUsage.limit7d') }
      const icons: Record<string, 'clock' | 'calendar'> = { '5h': 'clock', '1d': 'calendar', '7d': 'calendar' }
      const pct = rl.limit > 0 ? Math.min(Math.round((rl.used / rl.limit) * 100), 100) : 0
      items.push({ title: labels[rl.window] || rl.window, pct, amount: `${usd(rl.used)} / ${usd(rl.limit)}`, iconType: icons[rl.window] || 'clock', resetAt: rl.reset_at })
    }
  } else {
    if (data.subscription) {
      const sub = data.subscription
      const limits = [
        { label: t('keyUsage.limit5h'), usage: sub.five_hour_usage_usd, limit: sub.five_hour_limit_usd },
        { label: t('keyUsage.limitDaily'), usage: sub.daily_usage_usd, limit: sub.daily_limit_usd },
        { label: t('keyUsage.limitWeekly'), usage: sub.weekly_usage_usd, limit: sub.weekly_limit_usd },
        { label: t('keyUsage.limitMonthly'), usage: sub.monthly_usage_usd, limit: sub.monthly_limit_usd },
      ]
      for (const limit of limits) {
        if (limit.limit != null && limit.limit > 0) {
          const pct = Math.min(Math.round((limit.usage / limit.limit) * 100), 100)
          items.push({ title: limit.label, pct, amount: `${usd(limit.usage)} / ${usd(limit.limit)}`, iconType: 'calendar' })
        }
      }
    }
    if (!data.subscription && data.balance != null) {
      items.push({ title: t('keyUsage.walletBalance'), pct: 0, amount: usd(data.balance), isBalance: true, iconType: 'dollar' })
    }
  }
  return items
}

export const buildDetailRows = (data: UsageResult | null, t: (key: string, params?: Record<string, unknown>) => string, locale: string, subscriptionEnabled: boolean, now = new Date()): DetailRow[] => {
  if (!data) return []
  const rows: DetailRow[] = []
  if (data.mode === 'quota_limited') {
    if (data.quota) {
      const remainColor = data.quota.remaining <= 0 ? 'text-rose-500' : data.quota.remaining < data.quota.limit * 0.1 ? 'text-amber-500' : 'text-emerald-500'
      rows.push({ label: t('keyUsage.remainingQuota'), value: usd(data.quota.remaining), valueClass: remainColor })
    }
    if (data.expires_at) {
      const daysLeft = data.days_until_expiry
      let expiry = formatDate(data.expires_at, locale)
      if (daysLeft != null) expiry += daysLeft > 0 ? ` ${t('keyUsage.daysLeft', { days: daysLeft })}` : daysLeft === 0 ? ` ${t('keyUsage.todayExpires')}` : ''
      rows.push({ label: t('keyUsage.expiresAt'), value: expiry })
    }
    for (const rl of data.rate_limits || []) {
      const pct = rl.limit > 0 ? (rl.used / rl.limit) * 100 : 0
      let value = `${usd(rl.used)} / ${usd(rl.limit)}`
      const reset = formatResetTime(rl.reset_at, now, t)
      if (reset) value += ` (⟳ ${reset})`
      const map: Record<string, string> = { '5h': '5H', '1d': locale === 'zh' ? '日' : 'D', '7d': '7D' }
      rows.push({ label: `${t('keyUsage.usedQuota')} (${map[rl.window] || rl.window})`, value, valueClass: getUsageColor(pct) })
    }
  } else {
    rows.push({ label: subscriptionEnabled ? t('keyUsage.subscriptionType') : t('keyUsage.billingType'), value: data.planName || t('keyUsage.walletBalance') })
    if (data.subscription) {
      const sub = data.subscription
      const add = (label: string, used: number, limit: number) => {
        if (limit <= 0) return
        rows.push({ label: `${t('keyUsage.usedQuota')} (${label})`, value: `${usd(used)} / ${usd(limit)}`, valueClass: getUsageColor((used / limit) * 100) })
      }
      add(locale === 'zh' ? '5小时' : '5h', sub.five_hour_usage_usd, sub.five_hour_limit_usd)
      add(locale === 'zh' ? '日' : 'D', sub.daily_usage_usd, sub.daily_limit_usd)
      add(locale === 'zh' ? '周' : 'W', sub.weekly_usage_usd, sub.weekly_limit_usd)
      add(locale === 'zh' ? '月' : 'M', sub.monthly_usage_usd, sub.monthly_limit_usd)
      if (sub.expires_at) rows.push({ label: t('keyUsage.subscriptionExpires'), value: formatDate(sub.expires_at, locale) })
    }
    const remainColor = data.remaining != null ? (data.remaining <= 0 ? 'text-rose-500' : data.remaining < 10 ? 'text-amber-500' : 'text-emerald-500') : ''
    rows.push({ label: t('keyUsage.remainingQuota'), value: data.remaining != null ? usd(data.remaining) : '-', valueClass: remainColor })
  }
  return rows
}

export const buildUsageStatCells = (data: UsageResult | null, t: (key: string) => string): StatCell[] => {
  const usage = data?.usage
  if (!usage) return []
  const today = usage.today || {}
  const total = usage.total || {}
  return [
    { label: t('keyUsage.todayRequests'), value: fmtNum(today.requests) },
    { label: t('keyUsage.todayInputTokens'), value: fmtNum(today.input_tokens), share: formatTokenShare(today.input_tokens, today.total_tokens) },
    { label: t('keyUsage.todayOutputTokens'), value: fmtNum(today.output_tokens), share: formatTokenShare(today.output_tokens, today.total_tokens) },
    { label: t('keyUsage.todayTokens'), value: fmtNum(today.total_tokens) },
    { label: t('keyUsage.todayCacheCreation'), value: fmtNum(today.cache_creation_tokens), share: formatTokenShare(today.cache_creation_tokens, today.total_tokens) },
    { label: t('keyUsage.todayCacheRead'), value: fmtNum(today.cache_read_tokens), share: formatTokenShare(today.cache_read_tokens, today.total_tokens) },
    { label: t('keyUsage.todayCost'), value: usd(today.actual_cost) },
    { label: t('keyUsage.rpmTpm'), value: `${usage.rpm || 0} / ${usage.tpm || 0}` },
    { label: t('keyUsage.totalRequests'), value: fmtNum(total.requests) },
    { label: t('keyUsage.totalInputTokens'), value: fmtNum(total.input_tokens), share: formatTokenShare(total.input_tokens, total.total_tokens) },
    { label: t('keyUsage.totalOutputTokens'), value: fmtNum(total.output_tokens), share: formatTokenShare(total.output_tokens, total.total_tokens) },
    { label: t('keyUsage.totalTokensLabel'), value: fmtNum(total.total_tokens) },
    { label: t('keyUsage.totalCacheCreation'), value: fmtNum(total.cache_creation_tokens), share: formatTokenShare(total.cache_creation_tokens, total.total_tokens) },
    { label: t('keyUsage.totalCacheRead'), value: fmtNum(total.cache_read_tokens), share: formatTokenShare(total.cache_read_tokens, total.total_tokens) },
    { label: t('keyUsage.totalCost'), value: usd(total.actual_cost) },
    { label: t('keyUsage.avgDuration'), value: usage.average_duration_ms ? `${Math.round(usage.average_duration_ms)} ms` : '-' },
  ]
}

function statusInfo(data: UsageResult | null, t: (key: string) => string) {
  if (!data) return null
  if (data.mode === 'quota_limited') {
    const map: Record<string, string> = { active: 'Active', quota_exhausted: 'Quota Exhausted', expired: 'Expired' }
    return {
      label: t('keyUsage.quotaMode'),
      statusText: map[data.status || ''] || data.status || 'Unknown',
      isActive: data.isValid !== false && data.status === 'active',
    }
  }
  return { label: data.planName || t('keyUsage.walletBalance'), statusText: 'Active', isActive: true }
}

export default function KeyUsagePage() {
  const { t, i18n } = useTranslation()
  const locale = i18n?.language || 'en'
  const settings = useAppStore(state => state.cachedPublicSettings)
  const publicSettingsLoaded = useAppStore(state => state.publicSettingsLoaded)
  const fetchPublicSettings = useAppStore(state => state.fetchPublicSettings)
  const storeSiteName = useAppStore(state => state.siteName)
  const storeSiteLogo = useAppStore(state => state.siteLogo)
  const showSuccess = useAppStore(state => state.showSuccess)
  const showError = useAppStore(state => state.showError)
  const showInfo = useAppStore(state => state.showInfo)
  const subscriptionEnabled = resolveFeatureFlag(settings, FeatureFlags.subscription)
  const siteName = settings?.site_name || storeSiteName || 'Sub2API Plus'
  const siteLogo = sanitizeUrl(settings?.site_logo || storeSiteLogo || '', { allowRelative: true, allowDataUrl: true })
  const docUrl = sanitizeUrl(settings?.doc_url || '')
  const githubUrl = 'https://github.com/luckykuang/sub2api-plus'
  const currentYear = new Date().getFullYear()

  const [apiKey, setApiKey] = useState('')
  const [keyVisible, setKeyVisible] = useState(false)
  const [isQuerying, setIsQuerying] = useState(false)
  const [showResults, setShowResults] = useState(false)
  const [showLoading, setShowLoading] = useState(false)
  const [showDatePicker, setShowDatePicker] = useState(false)
  const [resultData, setResultData] = useState<UsageResult | null>(null)
  const [failed, setFailed] = useState(false)
  const [queryError, setQueryError] = useState('')
  const [currentRange, setCurrentRange] = useState<Range>('today')
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')
  const [dailyUsageDays, setDailyUsageDaysState] = useState<7 | 30 | 90>(30)
  const [now, setNow] = useState(() => new Date())
  const [ringAnimated, setRingAnimated] = useState(false)
  const generation = useRef(0)
  const queryingRef = useRef(false)

  useEffect(() => {
    if (!publicSettingsLoaded) void fetchPublicSettings()
  }, [publicSettingsLoaded, fetchPublicSettings])

  useEffect(() => {
    const savedTheme = localStorage.getItem('theme')
    if (savedTheme === 'dark' || (!savedTheme && window.matchMedia?.('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark')
    }
    const resetTimer = window.setInterval(() => setNow(new Date()), 60000)
    return () => {
      window.clearInterval(resetTimer)
      generation.current += 1
    }
  }, [])

  const query = useCallback(async (overrides?: { days?: number; range?: Range; customStart?: string; customEnd?: string }) => {
    if (queryingRef.current) return
    const key = apiKey.trim()
    if (!key) { showInfo(t('keyUsage.enterApiKey')); return }
    const range = overrides?.range ?? currentRange
    const days = overrides?.days ?? dailyUsageDays
    const customStart = overrides?.customStart ?? customStartDate
    const customEnd = overrides?.customEnd ?? customEndDate
    if (range === 'custom' && (!customStart || !customEnd || customStart > customEnd)) { showError(t('keyUsage.queryFailed')); return }
    queryingRef.current = true
    const current = ++generation.current
    setIsQuerying(true); setShowResults(true); setShowLoading(true); setResultData(null)
    setFailed(false); setQueryError(''); setRingAnimated(false)
    try {
      const dateParams = buildDateParams(range, customStart, customEnd, days)
      const url = buildGatewayUrl('/v1/usage') + (dateParams ? '?' + dateParams : '')
      const response = await fetch(url, { headers: { Authorization: 'Bearer ' + key } })
      if (current !== generation.current) return
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { message?: string }; message?: string } | null
        const msg = body?.error?.message || body?.message || `${t('keyUsage.queryFailed')} (${response.status})`
        throw new Error(msg)
      }
      const data = await response.json() as UsageResult
      if (current !== generation.current) return
      setResultData(data); setShowLoading(false); setShowDatePicker(true); setRingAnimated(true)
      showSuccess(t('keyUsage.querySuccess'))
    } catch (err) {
      if (current !== generation.current) return
      const message = err instanceof Error ? err.message || t('keyUsage.queryFailedRetry') : t('keyUsage.queryFailedRetry')
      setShowResults(false); setShowLoading(false); setResultData(null); setFailed(true); setQueryError(message)
      showError(message)
    } finally {
      if (current === generation.current) { queryingRef.current = false; setIsQuerying(false); setShowLoading(false) }
    }
  }, [apiKey, currentRange, customStartDate, customEndDate, dailyUsageDays, showInfo, showSuccess, showError, t])

  const setDateRange = (range: Range) => {
    setCurrentRange(range)
    if (range !== 'custom') void query({ range })
  }
  const setDailyUsageDays = (days: 7 | 30 | 90) => {
    if (dailyUsageDays === days) return
    setDailyUsageDaysState(days)
    if (resultData && apiKey.trim()) void query({ days })
  }

  const rings = useMemo(() => buildRingItems(resultData, t), [resultData, t])
  const detailRows = useMemo(() => buildDetailRows(resultData, t, locale, subscriptionEnabled, now), [resultData, t, locale, subscriptionEnabled, now])
  const statCells = useMemo(() => buildUsageStatCells(resultData, t), [resultData, t])
  const status = statusInfo(resultData, t)
  const dailyUsageRows = Array.isArray(resultData?.daily_usage) ? resultData!.daily_usage! : []
  const showDailyUsage = Boolean(resultData && Array.isArray(resultData.daily_usage))
  const modelStats = resultData?.model_stats || []
  const total = resultData?.usage?.total
  const cacheReadShare = total?.total_tokens && total.cache_read_tokens ? `${(total.cache_read_tokens / total.total_tokens * 100).toFixed(1)}%` : null
  const dateRanges: Array<{ key: Range; label: string }> = [
    { key: 'today', label: t('keyUsage.dateRangeToday') },
    { key: '7d', label: t('keyUsage.dateRange7d') },
    { key: '30d', label: t('keyUsage.dateRange30d') },
    { key: 'custom', label: t('keyUsage.dateRangeCustom') },
  ]
  const dailyUsageOptions: Array<{ value: 7 | 30 | 90; label: string }> = [
    { value: 7, label: t('keyUsage.dateRange7d') },
    { value: 30, label: t('keyUsage.dateRange30d') },
    { value: 90, label: t('keyUsage.dateRange90d') },
  ]
  const showDatePickerArea = showDatePicker || Boolean(apiKey.trim()) || Boolean(resultData)

  return <div className="home-page relative flex min-h-screen flex-col gap-[var(--shell-gap)] p-[var(--shell-gutter)]">
    <header className="card sticky top-[var(--shell-inset-top)] z-20 px-4 py-3.5 sm:px-6">
      <nav className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <Link to="/home" className="flex min-w-0 items-center gap-3">
          <div className="home-nav-logo flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border p-1">
            <img src={siteLogo || '/logo.svg'} alt="Logo" className="h-full w-full object-contain" />
          </div>
          <span className="truncate text-base font-semibold tracking-tight text-gray-950 dark:text-white">{siteName}</span>
        </Link>
        <div className="flex items-center gap-2">
          <LocaleButton />
          {docUrl && <a href={docUrl} target="_blank" rel="noopener noreferrer"
            className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:surface-hover hover:text-gray-900 dark:hover:text-white surface-muted"
            title={t('home.viewDocs')}>
            <Icon name="book" size="md" />
          </a>}
          <ThemeToggle large />
        </div>
      </nav>
    </header>

    <main className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col gap-[var(--shell-gap)]">
      <section className="card centered-card overflow-hidden bg-linear-to-br from-primary-500/[0.07] via-transparent to-cyan-500/[0.06]">
        <div className="section-head flex-col items-center justify-center gap-2 text-center">
          <h1 className="text-gradient text-2xl font-bold tracking-tight sm:text-3xl">{t('keyUsage.title')}</h1>
          <p className="max-w-md text-sm leading-relaxed surface-muted sm:text-base">{t('keyUsage.subtitle')}</p>
        </div>
        <div className="section-body">
        <form className="flex flex-col gap-3 sm:flex-row" onSubmit={event => { event.preventDefault(); void query() }}>
          <div className="relative min-w-0 flex-1">
            <Icon name="lock" strokeWidth={2} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 surface-muted" />
            <input id="usage-key" type={keyVisible ? 'text' : 'password'} autoComplete="off" spellCheck={false}
              aria-label={t('keyUsage.title')} placeholder={t('keyUsage.placeholder')}
              className="input-ring h-11 w-full rounded-lg border border-[var(--surface-edge)] surface-inset pl-10 pr-10 text-sm text-gray-900 placeholder:text-gray-400 transition-all dark:text-white dark:placeholder:text-dark-500"
              value={apiKey} onChange={event => setApiKey(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void query() } }} />
            <button type="button" aria-label={keyVisible ? t('common.hide') : t('common.show')} onClick={() => setKeyVisible(value => !value)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 surface-muted transition-colors hover:text-gray-900 dark:hover:text-white">
              <Icon name={keyVisible ? 'eye' : 'eyeOff'} strokeWidth={2} />
            </button>
          </div>
          <button type="submit" disabled={isQuerying} className="btn btn-primary h-11 px-6 whitespace-nowrap">
            {isQuerying ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Icon name="search" strokeWidth={2.5} />}
            {isQuerying ? t('keyUsage.querying') : t('keyUsage.query')}
          </button>
        </form>
        <p className="mt-3 text-center text-xs surface-muted">{t('keyUsage.privacyNote')}</p>
        {showDatePickerArea && <div className="mt-4 border-t border-[var(--surface-edge)] pt-4">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs surface-muted">{t('keyUsage.dateRange')}</span>
            {dateRanges.map(range => <button key={range.key} type="button" onClick={() => setDateRange(range.key)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${currentRange === range.key ? 'border-transparent bg-linear-to-r from-primary-500 to-primary-600 text-white shadow-sm' : 'border-[var(--surface-edge)] surface-inset text-gray-700 hover:border-primary-400 dark:text-dark-200'}`}>
              {range.label}
            </button>)}
            {currentRange === 'custom' && <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
              <Input aria-label={t('dates.startDate')} type="date" value={customStartDate} onChange={setCustomStartDate} max={customEndDate || undefined} />
              <span className="text-xs surface-muted">-</span>
              <Input aria-label={t('dates.endDate')} type="date" value={customEndDate} onChange={setCustomEndDate} min={customStartDate || undefined} />
              <button type="button" onClick={() => void query()} className="rounded-lg bg-primary-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-600">{t('keyUsage.apply')}</button>
            </div>}
          </div>
        </div>}
        </div>
      </section>

      {showResults && <div className="space-y-6">
        {showLoading ? <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="card p-5 sm:p-8"><div className="skeleton mb-6 h-5 w-24" /><div className="flex justify-center"><div className="skeleton h-44 w-44 rounded-full" /></div></div>
            <div className="card p-5 sm:p-8"><div className="skeleton mb-6 h-5 w-24" /><div className="flex justify-center"><div className="skeleton h-44 w-44 rounded-full" /></div></div>
          </div>
          <div className="card p-5 sm:p-8"><div className="skeleton mb-6 h-5 w-32" /><div className="space-y-4"><div className="skeleton h-4 w-full" /><div className="skeleton h-4 w-3/4" /><div className="skeleton h-4 w-5/6" /><div className="skeleton h-4 w-2/3" /></div></div>
        </div> : resultData ? <div className="space-y-6">
          {status && <div className="fade-up mb-2 flex items-center justify-center">
            <div className="inline-flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] surface-inset px-5 py-2.5 shadow-sm">
              <span className={`console-data-mark pulse-dot h-2.5 w-2.5 rounded-full ${status.isActive ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              <span className="text-sm font-medium text-gray-900 dark:text-white">{status.label} · {status.statusText}</span>
            </div>
          </div>}
          {rings.length > 0 && <div className={buildRingGridClass(rings)}>
            {rings.map((ring, index) => <div key={index} className={`card kpi-card fade-up tone-${['indigo', 'indigo', 'emerald', 'amber'][index % 4]} p-5 transition-all duration-300 sm:p-8`}>
              <div className="mb-6 flex items-center justify-between">
                {!ring.isBalance && <h3 className="text-sm font-semibold uppercase tracking-wider surface-muted">{ring.title}</h3>}
              </div>
              <div className="flex justify-center">
                <div className="relative">
                  <svg className="h-44 w-44" viewBox="0 0 160 160">
                    <circle cx="80" cy="80" r="68" fill="none" stroke={document.documentElement.classList.contains('dark') ? '#222222' : '#F0F0EE'} strokeWidth="10" />
                    <circle className="progress-ring" cx="80" cy="80" r="68" fill="none" stroke={`url(#ring-grad-${index})`} strokeWidth="10" strokeLinecap="round"
                      strokeDasharray={CIRCUMFERENCE.toFixed(2)} strokeDashoffset={getRingOffset(ring, ringAnimated)} />
                    <defs>
                      <linearGradient id={`ring-grad-${index}`} x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor={RING_GRADIENTS[index % 4]!.from} />
                        <stop offset="100%" stopColor={RING_GRADIENTS[index % 4]!.to} />
                      </linearGradient>
                    </defs>
                  </svg>
                  <div role="progressbar" aria-label={ring.title} aria-valuenow={ring.pct} aria-valuemin={0} aria-valuemax={100} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }} />
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    {ring.isBalance ? <span className="text-2xl font-bold tabular-nums" style={{ color: RING_GRADIENTS[index % 4]!.from }}>{ring.amount}</span>
                      : <><span className="text-3xl font-bold tabular-nums text-gray-900 dark:text-white"><NumberFlowValue value={ring.pct} locales="en-US" suffix="%" /></span>
                        <span className="mt-0.5 text-xs surface-muted">{t('keyUsage.used')}</span>
                        <span className="mt-1 text-sm font-semibold tabular-nums" style={{ color: RING_GRADIENTS[index % 4]!.from }}>{ring.amount}</span>
                        {ring.resetAt && formatResetTime(ring.resetAt, now, t) && <p className="mt-0.5 text-xs tabular-nums surface-muted">⟳ {formatResetTime(ring.resetAt, now, t)}</p>}</>}
                  </div>
                </div>
              </div>
            </div>)}
          </div>}
          {detailRows.length > 0 && <div className="card fade-up fade-up-delay-3 overflow-hidden">
            <div className="section-head"><h3 className="text-sm font-semibold uppercase tracking-wider surface-muted">{t('keyUsage.detailInfo')}</h3></div>
            <div className="divide-y divide-[var(--surface-edge)]">
              {detailRows.map((row, index) => <div key={index} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
                <span className="text-sm surface-muted">{row.label}</span>
                <span className={`text-sm font-semibold tabular-nums ${row.valueClass || 'text-gray-900 dark:text-white'}`}>{row.value}</span>
              </div>)}
            </div>
          </div>}
          {statCells.length > 0 && <div className="card fade-up fade-up-delay-3 overflow-hidden">
            <div className="section-head"><h3 className="text-sm font-semibold uppercase tracking-wider surface-muted">{t('keyUsage.tokenStats')}</h3></div>
            <div className="grid grid-cols-2 gap-px bg-[var(--surface-edge)] md:grid-cols-4">
              {statCells.map((cell, index) => <div key={index} className="surface-inset px-5 py-4 sm:px-6">
                <div className="mb-1 text-xs surface-muted">{cell.label}</div>
                <div className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{cell.value}{cell.share && <span className="text-xs font-normal surface-muted"> ({cell.share})</span>}</div>
              </div>)}
            </div>
          </div>}
          {showDailyUsage && <div className="card fade-up fade-up-delay-4 overflow-hidden">
            <div className="section-head flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wider surface-muted">{t('keyUsage.dailyDetail')}</h3>
              <div className="inline-flex rounded-lg border border-[var(--surface-edge)] surface-inset p-0.5">
                {dailyUsageOptions.map(option => <button key={option.value} type="button" onClick={() => setDailyUsageDays(option.value)}
                  className={`min-w-12 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${dailyUsageDays === option.value ? 'bg-primary-500 text-white' : 'text-gray-600 hover:surface-hover dark:text-dark-300'}`}>{option.label}</button>)}
              </div>
            </div>
            {dailyUsageRows.length > 0 ? <div className="record-table-scroll table-container overflow-x-auto">
              <table className="record-table w-full">
                <thead><tr className="border-b border-[var(--surface-edge)] surface-inset">
                  {[t('keyUsage.date'), t('keyUsage.requests'), t('keyUsage.inputTokens'), t('keyUsage.outputTokens'), t('keyUsage.cacheReadTokens'), t('keyUsage.cacheWriteTokens'), t('keyUsage.cost')].map(label =>
                    <th key={label} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider surface-muted">{label}</th>)}
                </tr></thead>
                <tbody>{dailyUsageRows.map(row => <tr key={row.date} className="border-b border-[var(--surface-edge)] last:border-b-0">
                  <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">{row.date}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(row.requests)}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(row.input_tokens)}{dailyTokenShare(row, row.input_tokens) && <span className="text-xs surface-muted"> ({dailyTokenShare(row, row.input_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(row.output_tokens)}{dailyTokenShare(row, row.output_tokens) && <span className="text-xs surface-muted"> ({dailyTokenShare(row, row.output_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(row.cache_read_tokens)}{dailyTokenShare(row, row.cache_read_tokens) && <span className="text-xs surface-muted"> ({dailyTokenShare(row, row.cache_read_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(row.cache_write_tokens)}{dailyTokenShare(row, row.cache_write_tokens) && <span className="text-xs surface-muted"> ({dailyTokenShare(row, row.cache_write_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm font-medium tabular-nums text-gray-900 dark:text-white">{usd(row.actual_cost != null ? row.actual_cost : row.cost)}</td>
                </tr>)}</tbody>
              </table>
              {cacheReadShare && <p className="mt-3 px-4 pb-4 text-xs surface-muted">{t('keyUsage.totalCacheRead')} / {t('keyUsage.totalTokensLabel')}: {cacheReadShare}</p>}
            </div> : <div className="px-8 py-8 text-center text-sm surface-muted">{t('keyUsage.noDailyUsage')}</div>}
          </div>}
          {modelStats.length > 0 && <div className="card fade-up fade-up-delay-4 overflow-hidden">
            <div className="section-head"><h3 className="text-sm font-semibold uppercase tracking-wider surface-muted">{t('keyUsage.modelStats')}</h3></div>
            <div className="record-table-scroll table-container overflow-x-auto">
              <table className="record-table w-full">
                <thead><tr className="border-b border-[var(--surface-edge)] surface-inset">
                  {[t('keyUsage.model'), t('keyUsage.requests'), t('keyUsage.inputTokens'), t('keyUsage.outputTokens'), t('keyUsage.cacheCreationTokens'), t('keyUsage.cacheReadTokens'), t('keyUsage.totalTokens'), t('keyUsage.cost')].map(label =>
                    <th key={label} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider surface-muted">{label}</th>)}
                </tr></thead>
                <tbody>{modelStats.map((model, index) => <tr key={index} className="border-b border-[var(--surface-edge)] last:border-b-0">
                  <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">{model.model || '-'}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(model.requests)}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(model.input_tokens)}{modelTokenShare(model.input_tokens, model.total_tokens) && <span className="text-xs surface-muted"> ({modelTokenShare(model.input_tokens, model.total_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(model.output_tokens)}{modelTokenShare(model.output_tokens, model.total_tokens) && <span className="text-xs surface-muted"> ({modelTokenShare(model.output_tokens, model.total_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(model.cache_creation_tokens)}{modelTokenShare(model.cache_creation_tokens, model.total_tokens) && <span className="text-xs surface-muted"> ({modelTokenShare(model.cache_creation_tokens, model.total_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(model.cache_read_tokens)}{modelTokenShare(model.cache_read_tokens, model.total_tokens) && <span className="text-xs surface-muted"> ({modelTokenShare(model.cache_read_tokens, model.total_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtNum(model.total_tokens)}{totalTokenShare(resultData, model.total_tokens) && <span className="text-xs surface-muted"> ({totalTokenShare(resultData, model.total_tokens)})</span>}</td>
                  <td className="px-4 py-3 text-right text-sm font-medium tabular-nums text-gray-900 dark:text-white">{usd(model.actual_cost != null ? model.actual_cost : model.cost)}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </div>}
        </div> : null}
      </div>}
      {failed && !showLoading && <ErrorState className="card state-card" title={t('keyUsage.queryFailed')} message={queryError || t('keyUsage.queryFailedRetry')} onRetry={() => void query()} />}
    </main>

    <footer className="shell-surface relative z-10 px-4 py-6 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-center gap-4 text-center sm:flex-row sm:text-left">
        <p className="text-sm surface-muted">&copy; {currentYear} {siteName}. {t('home.footer.allRightsReserved')}</p>
        <div className="flex items-center gap-4">
          {docUrl && <a href={docUrl} target="_blank" rel="noopener noreferrer" className="text-sm transition-colors hover:text-gray-700 dark:hover:text-white surface-muted">{t('home.docs')}</a>}
          <a href={githubUrl} target="_blank" rel="noopener noreferrer" className="text-sm transition-colors hover:text-gray-700 dark:hover:text-white surface-muted">GitHub</a>
        </div>
      </div>
    </footer>
  </div>
}
