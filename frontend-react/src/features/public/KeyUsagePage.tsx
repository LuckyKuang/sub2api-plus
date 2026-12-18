import { Icon } from '@/components/common/Icon'
import { sanitizeUrl } from '@/utils/url'
import { LocaleButton } from './components/LocaleButton'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, ErrorState, Input, LoadingSpinner, Select } from '@/components/common'
import { useAppStore } from '@/stores/app'
import { buildGatewayUrl } from '@/api/url'

type Range = 'today' | '7d' | '30d' | 'custom'
interface UsageTotals { requests?: number; input_tokens?: number; output_tokens?: number; cache_creation_tokens?: number; cache_read_tokens?: number; total_tokens?: number; actual_cost?: number }
interface UsageResult {
  mode?: 'quota_limited'; isValid?: boolean; status?: string; planName?: string; quota?: { used: number; limit: number; remaining: number }; rate_limits?: Array<{ window: string; used: number; limit: number; reset_at?: string }>
  subscription?: { five_hour_usage_usd: number; five_hour_limit_usd: number; daily_usage_usd: number; daily_limit_usd: number; weekly_usage_usd: number; weekly_limit_usd: number; monthly_usage_usd: number; monthly_limit_usd: number; expires_at?: string }
  balance?: number; remaining?: number; expires_at?: string; days_until_expiry?: number; usage?: { today?: UsageTotals; total?: UsageTotals; rpm?: number; tpm?: number; average_duration_ms?: number }
  model_stats?: Array<UsageTotals & { model?: string; cost?: number }>; daily_usage?: Array<UsageTotals & { date: string; cost: number; cache_write_tokens?: number }>
}
const usd = (value?: number | null) => value == null || value < 0 ? '-' : `$${Number(value).toFixed(2)}`
const num = (value?: number | null) => value == null ? '-' : value.toLocaleString()
function localDate(date: Date) { const pad = (value: number) => String(value).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
function totalsCells(total: UsageTotals = {}) {
  return [['Requests', num(total.requests)], ['Input tokens', num(total.input_tokens)], ['Output tokens', num(total.output_tokens)], ['Cache creation', num(total.cache_creation_tokens)], ['Cache read', num(total.cache_read_tokens)], ['Total tokens', num(total.total_tokens)], ['Cost', usd(total.actual_cost)]]
}
export default function KeyUsagePage() {
  const defaultLogo = useAppStore(state => state.siteLogo)
  const { t } = useTranslation(); const settings = useAppStore(state => state.cachedPublicSettings)
  const showToast = useAppStore(state => state.showToast); const publicSettingsLoaded = useAppStore(state => state.publicSettingsLoaded); const fetchPublicSettings = useAppStore(state => state.fetchPublicSettings); const siteName = useAppStore(state => state.siteName)
  const [apiKey, setApiKey] = useState(''); const [visible, setVisible] = useState(false); const [range, setRange] = useState<Range>('today'); const [customStart, setCustomStart] = useState(''); const [customEnd, setCustomEnd] = useState('')
  const [days, setDays] = useState(30); const [result, setResult] = useState<UsageResult | null>(null); const [loading, setLoading] = useState(false); const [failed, setFailed] = useState(false); const [queryError, setQueryError] = useState('')
  const generation = useRef(0); const controller = useRef<AbortController | null>(null)
  const invalidate = useCallback(() => { generation.current++; controller.current?.abort() }, [])
  useEffect(() => { if (!publicSettingsLoaded) void fetchPublicSettings(); return invalidate }, [publicSettingsLoaded, fetchPublicSettings, invalidate])
  const query = useCallback(async (overrideDays?: number) => {
    const key = apiKey.trim()
    if (!key) { showToast('info', t('keyUsage.enterApiKey')); return }
    if (range === 'custom' && (!customStart || !customEnd || customStart > customEnd)) { showToast('error', t('keyUsage.queryFailed')); return }
    const current = ++generation.current; controller.current?.abort(); const abort = new AbortController(); controller.current = abort
    setLoading(true); setFailed(false); setQueryError(''); setResult(null)
    const now = new Date(); const params = new URLSearchParams()
    if (range === 'custom') { params.set('start_date', customStart); params.set('end_date', customEnd) }
    else { params.set('start_date', range === 'today' ? localDate(now) : localDate(new Date(now.getTime() - (range === '7d' ? 7 : 30) * 86400000))); params.set('end_date', localDate(now)) }
    params.set('days', String(overrideDays ?? days)); try { params.set('timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') } catch { params.set('timezone', 'UTC') }
    try {
      const response = await fetch(`${buildGatewayUrl('/v1/usage')}?${params}`, { headers: { Authorization: `Bearer ${key}` }, signal: abort.signal })
      const body = await response.json().catch(() => null) as { error?: { message?: string }; message?: string } | null
      if (!response.ok) throw new Error(body?.error?.message || body?.message || `${t('keyUsage.queryFailed')} (${response.status})`)
      if (current !== generation.current) return
      setResult(body as UsageResult); showToast('success', t('keyUsage.querySuccess'))
    } catch (err) {
      if (current !== generation.current || abort.signal.aborted) return
      const message = err instanceof Error ? err.message : t('keyUsage.queryFailedRetry'); setQueryError(message); setFailed(true); showToast('error', message)
    } finally { if (current === generation.current) setLoading(false) }
  }, [apiKey, range, customStart, customEnd, days, showToast, t])
  const rings: Array<{ label: string; used: number; limit: number }> = []
  if (result?.mode === 'quota_limited') {
    if (result.quota) rings.push({ label: t('keyUsage.totalQuota'), ...result.quota })
    for (const limit of result.rate_limits || []) rings.push({ label: limit.window, used: limit.used, limit: limit.limit })
  } else if (result?.subscription) {
    const sub = result.subscription
    for (const [label, usage, limit] of [[t('keyUsage.limit5h'), sub.five_hour_usage_usd, sub.five_hour_limit_usd], [t('keyUsage.limitDaily'), sub.daily_usage_usd, sub.daily_limit_usd], [t('keyUsage.limitWeekly'), sub.weekly_usage_usd, sub.weekly_limit_usd], [t('keyUsage.limitMonthly'), sub.monthly_usage_usd, sub.monthly_limit_usd]] as const) if (limit > 0) rings.push({ label, used: usage, limit })
  }
  const quotaStatus = result?.mode === 'quota_limited' ? result.status || 'unknown' : 'active'
  const isActive = result?.mode !== 'quota_limited' || (result.isValid !== false && quotaStatus === 'active')
  const siteLogo = sanitizeUrl(settings?.site_logo || defaultLogo || '', { allowRelative: true, allowDataUrl: true })
  const docUrl = sanitizeUrl(settings?.doc_url || '')
  const total = result?.usage?.total
  const cacheReadShare = total?.total_tokens && total.cache_read_tokens ? `${(total.cache_read_tokens / total.total_tokens * 100).toFixed(1)}%` : null
  return <div className="home-page relative flex min-h-screen flex-col gap-[var(--shell-gap)] p-[var(--shell-gutter)]">
    <header className="shell-surface sticky top-[var(--shell-inset-top)] z-20 px-4 py-3.5 sm:px-6">
      <nav className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <Link to="/home" className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset p-1">
            <img src={siteLogo || '/logo.svg'} alt="Logo" className="h-full w-full object-contain" />
          </div>
          <span className="truncate text-base font-semibold tracking-tight text-gray-950 dark:text-white">{siteName}</span>
        </Link>
        <div className="flex items-center gap-2">
          <LocaleButton />
          {docUrl && <a href={docUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:surface-hover hover:text-gray-900 dark:hover:text-white surface-muted"
            title={t('home.viewDocs')}
          >
            <Icon name="book" size="md" />
          </a>}
          <ThemeToggle large />
        </div>
      </nav>
    </header>

    <main className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col gap-[var(--shell-gap)]">
      <div className="card px-5 py-7 text-center sm:p-8">
        <h1 className="mb-2.5 text-2xl font-bold tracking-tight text-gray-950 dark:text-white sm:text-4xl">
          {t('keyUsage.title')}
        </h1>
        <p className="mx-auto max-w-md text-sm leading-relaxed sm:text-base surface-muted">
          {t('keyUsage.subtitle')}
        </p>
      </div>

      <div className="card mx-auto w-full min-w-0 max-w-2xl p-4 sm:p-6">
        <form className="flex flex-col gap-3 sm:flex-row" onSubmit={event => { event.preventDefault(); void query() }}>
          <div className="relative min-w-0 flex-1">
            <Icon name="lock" strokeWidth={2} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 surface-muted" />
            <input id="usage-key" type={visible ? 'text' : 'password'} autoComplete="off" spellCheck={false}
              aria-label={t('keyUsage.title')} placeholder={t('keyUsage.placeholder')}
              className="input-ring h-11 w-full rounded-lg border border-[var(--surface-edge)] surface-inset pl-10 pr-10 text-sm text-gray-900 placeholder:text-gray-400 transition-all dark:text-white dark:placeholder:text-dark-500"
              value={apiKey} onChange={event => setApiKey(event.target.value)} required />
            <button type="button" aria-label={visible ? t('common.hide') : t('common.show')} onClick={() => setVisible(value => !value)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 surface-muted transition-colors hover:text-gray-900 dark:hover:text-white">
              <Icon name={visible ? 'eye' : 'eyeOff'} strokeWidth={2} />
            </button>
          </div>
          <button type="submit" disabled={loading} className="btn btn-primary h-11 px-6 whitespace-nowrap">
            {loading ? <LoadingSpinner /> : <Icon name="search" strokeWidth={2.5} />}
            {loading ? t('keyUsage.querying') : t('keyUsage.query')}
          </button>
        </form>
        <p className="mt-3 text-center text-xs surface-muted">{t('keyUsage.privacyNote')}</p>
        {(apiKey.trim() || result) && <div className="mt-4 border-t border-[var(--surface-edge)] pt-4">
          <fieldset className="flex flex-wrap justify-center gap-2" disabled={loading}><legend className="input-label">{t('keyUsage.dateRange')}</legend>{([['today', 'keyUsage.dateRangeToday'], ['7d', 'keyUsage.dateRange7d'], ['30d', 'keyUsage.dateRange30d'], ['custom', 'keyUsage.dateRangeCustom']] as const).map(([value, label]) => <Button key={value} size="sm" variant={range === value ? 'primary' : 'secondary'} onClick={() => setRange(value)}>{t(label)}</Button>)}</fieldset>
          {range === 'custom' && <div className="mt-3 flex flex-wrap gap-3"><Input label={t('dates.startDate')} type="date" value={customStart} onChange={setCustomStart} max={customEnd || undefined} /><Input label={t('dates.endDate')} type="date" value={customEnd} onChange={setCustomEnd} min={customStart || undefined} /></div>}
          {result && <label className="mt-3 flex items-center gap-2 text-sm">{t('keyUsage.dateRange90d')}<Select className="max-w-24" value={days} searchable={false} options={[7, 30, 90].map(value => ({ value, label: String(value) }))} onChange={value => { const next = Number(value); setDays(next); void query(next) }} /></label>}
        </div>}
      </div>
    {loading && <div className="card flex min-h-52 items-center justify-center"><LoadingSpinner label={t('common.loading')} /></div>}
    {failed && !loading && <ErrorState title={t('keyUsage.queryFailed')} message={queryError || t('keyUsage.queryFailedRetry')} onRetry={() => void query()} />}
    {result && !loading && <div className="space-y-5"><section className="card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs surface-muted">{settings?.subscription_enabled === false ? t('keyUsage.billingType') : t('keyUsage.subscriptionType')}</p><h2 className="text-lg font-semibold">{result.planName || t('keyUsage.walletBalance')}</h2></div><span className={`badge ${isActive ? 'badge-success' : 'badge-danger'}`}>{result.mode === 'quota_limited' ? t('keyUsage.quotaMode') : t('keyUsage.walletBalance')} · {quotaStatus}</span></div>
      <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">{rings.map((ring, index) => { const pct = ring.limit > 0 ? Math.min(100, Math.round(ring.used / ring.limit * 100)) : 0; return <div key={`${ring.label}-${index}`} className="surface-subcard p-3"><div className="flex justify-between text-sm"><span>{ring.label}</span><span className="tabular-nums">{pct}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full surface-inset" role="progressbar" aria-label={ring.label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-primary-500" style={{ width: `${pct}%` }} /></div><p className="mt-2 text-sm tabular-nums">{usd(ring.used)} / {usd(ring.limit)}</p></div> })}</div>
      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3"><div><dt className="surface-muted">{t('keyUsage.remainingQuota')}</dt><dd className="font-medium">{result.mode === 'quota_limited' ? usd(result.quota?.remaining) : usd(result.remaining ?? result.balance)}</dd></div>{result.expires_at && <div><dt className="surface-muted">{t('keyUsage.expiresAt')}</dt><dd>{new Date(result.expires_at).toLocaleDateString()}</dd></div>}</dl>
    </section>
      <section className="card p-5"><h2 className="mb-4 text-lg font-semibold">{t('keyUsage.tokenStats')}</h2><div className="grid gap-5 md:grid-cols-2">{[['today', result.usage?.today], ['total', result.usage?.total]].map(([key, total]) => <div key={String(key)}><h3 className="mb-2 font-medium capitalize">{String(key)}</h3><dl className="grid grid-cols-2 gap-2 text-sm">{totalsCells(total as UsageTotals).map(([label, value]) => <div key={label} className="surface-subcard p-2"><dt className="text-xs surface-muted">{label}</dt><dd className="tabular-nums">{value}</dd></div>)}</dl></div>)}</div></section>
      {!!result.model_stats?.length && <section className="card overflow-x-auto p-5"><h2 className="mb-3 text-lg font-semibold">{t('keyUsage.modelStats')}</h2><table className="w-full text-sm"><thead className="surface-muted"><tr><th className="p-2 text-left">Model</th><th className="p-2 text-right">Requests</th><th className="p-2 text-right">Input</th><th className="p-2 text-right">Output</th><th className="p-2 text-right">Total</th><th className="p-2 text-right">Cost</th></tr></thead><tbody>{result.model_stats.map((model, index) => <tr key={`${model.model}-${index}`} className="border-t border-[var(--surface-edge)]"><td className="p-2 font-mono text-xs">{model.model || '-'}</td><td className="p-2 text-right">{num(model.requests)}</td><td className="p-2 text-right">{num(model.input_tokens)}</td><td className="p-2 text-right">{num(model.output_tokens)}</td><td className="p-2 text-right">{num(model.total_tokens)}</td><td className="p-2 text-right">{usd(model.actual_cost ?? model.cost)}</td></tr>)}</tbody></table></section>}
      {Array.isArray(result.daily_usage) && <section className="card overflow-x-auto p-5"><h2 className="mb-3 text-lg font-semibold">{t('keyUsage.dailyDetail')}</h2><table className="w-full text-sm"><thead className="surface-muted"><tr><th className="p-2 text-left">{t('keyUsage.date')}</th><th className="p-2 text-right">{t('keyUsage.requests')}</th><th className="p-2 text-right">{t('keyUsage.inputTokens')}</th><th className="p-2 text-right">{t('keyUsage.outputTokens')}</th><th className="p-2 text-right">{t('keyUsage.cacheReadTokens')}</th><th className="p-2 text-right">{t('keyUsage.cacheWriteTokens')}</th><th className="p-2 text-right">{t('keyUsage.cost')}</th></tr></thead><tbody>{result.daily_usage.map(row => <tr key={row.date} className="border-t border-[var(--surface-edge)]"><td className="p-2">{row.date}</td><td className="p-2 text-right">{num(row.requests)}</td><td className="p-2 text-right">{num(row.input_tokens)}</td><td className="p-2 text-right">{num(row.output_tokens)}</td><td className="p-2 text-right">{num(row.cache_read_tokens)}</td><td className="p-2 text-right">{num(row.cache_write_tokens)}</td><td className="p-2 text-right">{usd(row.actual_cost ?? row.cost)}</td></tr>)}</tbody></table>{cacheReadShare && <p className="mt-3 text-xs surface-muted">{t('keyUsage.totalCacheRead')} / {t('keyUsage.totalTokensLabel')}: {cacheReadShare}</p>}</section>}
    </div>}
    </main>
    <footer className="shell-surface relative z-10 px-4 py-6 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-center gap-4 text-center sm:flex-row sm:text-left">
        <p className="text-sm surface-muted">
          &copy; {new Date().getFullYear()} {siteName}. {t('home.footer.allRightsReserved')}
        </p>
        <div className="flex items-center gap-4">
          {docUrl && <a href={docUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm transition-colors hover:text-gray-700 dark:hover:text-white surface-muted"
          >{t('home.docs')}</a>}
          <a
            href="https://github.com/luckykuang/sub2api-plus"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm transition-colors hover:text-gray-700 dark:hover:text-white surface-muted"
          >GitHub</a>
        </div>
      </div>
    </footer>
  </div>
}
