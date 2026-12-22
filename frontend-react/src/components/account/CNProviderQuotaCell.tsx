import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import cnProvidersAPI, { type CNProviderQuotaProbeResult, type StepFunPlanUsage } from '@/api/admin/cnProviders'
import type { Account } from '@/types'
import { formatDateTime } from '@/utils/format'
import { cnQuotaCellVisible, stepFunUsageQueryMode } from './credentialsBuilder'
import { UsageProgressBar } from './UsageProgressBar'

const SNAPSHOT_STALE_MS = 15 * 60 * 1000
// Auto-probe debounce (module level, shared across instances).
const AUTO_PROBE_DEBOUNCE_MS = 5 * 60 * 1000
const lastAutoProbeAt = new Map<number, number>()

/** Port of components/account/CNProviderQuotaCell.vue. */
export function CNProviderQuotaCell({ account }: { account: Account }) {
  const { t, i18n } = useTranslation()
  const visible = cnQuotaCellVisible(account)
  const stepFunApiKey = account.platform === 'stepfun' && account.type === 'apikey'
  const stepFunMode = stepFunUsageQueryMode(account.credentials?.stepfun_usage_query)
  const formatCredits = (amount: string) => new Intl.NumberFormat(i18n.language).format(BigInt(amount))
  const formatPercent = (amount: number) => new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 2 }).format(amount / 100)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [probeData, setProbeData] = useState<CNProviderQuotaProbeResult | null>(null)
  const probeGeneration = useRef(0)
  const loadingRef = useRef(false)
  const accountRef = useRef(account)
  accountRef.current = account

  const readExtraNumber = (key: string): number | null => {
    const v = (account.extra as Record<string, unknown> | undefined)?.[key]
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  const readExtraString = (key: string): string => {
    const v = (account.extra as Record<string, unknown> | undefined)?.[key]
    return typeof v === 'string' ? v : ''
  }
  const snapshotData = useMemo<CNProviderQuotaProbeResult | null>(() => {
    const platform = account.platform
    const stepfunPlan = platform === 'stepfun' ? account.extra?.stepfun_plan_usage as StepFunPlanUsage | undefined : undefined
    const tiers: NonNullable<CNProviderQuotaProbeResult['tiers']> = []
    for (const window of ['5h', 'weekly', 'monthly', 'monthly_code'] as const) {
      const unlimited = account.extra?.[`${platform}_${window}_unlimited`] === true
      const used = readExtraNumber(`${platform}_${window}_used_percent`)
      if (unlimited) tiers.push({ window, unlimited: true, used_percent: 0 })
      else if (used != null) tiers.push({ window, used_percent: used, reset_at: readExtraString(`${platform}_${window}_reset_at`) || undefined })
    }
    if (!tiers.length && !stepfunPlan) return null
    const updatedAt = Date.parse(readExtraString(`${platform}_usage_updated_at`))
    return { success: true, tiers, stepfun_plan: stepfunPlan, fetched_at: updatedAt / 1000 } as CNProviderQuotaProbeResult
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.platform, account.extra])
  const data = probeData ?? snapshotData
  const updatedKey = readExtraString(`${account.platform}_usage_updated_at`)
  // A list refresh replaces account.extra even when its quota snapshot is unchanged; keep a manual probe until values change.
  const snapshotSignature = JSON.stringify([snapshotData, updatedKey])
  const previousSignature = useRef(snapshotSignature)
  useEffect(() => {
    if (previousSignature.current !== snapshotSignature) { previousSignature.current = snapshotSignature; setProbeData(null) }
  }, [snapshotSignature])

  const extractErrorMessage = (e: unknown): string => {
    const err = e as { message?: string; reason?: string; response?: { data?: { message?: string; error?: string } } }
    return err?.message || err?.reason || err?.response?.data?.message || err?.response?.data?.error || t('common.error')
  }
  const truncatedError = !error ? '' : error.length > 80 ? `${error.slice(0, 80)}...` : error
  const windowLabel = (window: string) => {
    if (window === 'weekly') return t('admin.accounts.cnProviders.windowWeekly')
    if (window === 'monthly_code') return t('admin.accounts.cnProviders.windowMonthlyCode')
    if (window === 'monthly' && account.platform === 'kimi') return t('admin.accounts.cnProviders.windowMonthlyTotal')
    if (window === 'monthly') return t('admin.accounts.cnProviders.windowMonthly')
    return t('admin.accounts.cnProviders.window5h')
  }
  const handleProbe = async () => {
    if (loadingRef.current) return
    const generation = ++probeGeneration.current
    loadingRef.current = true
    setLoading(true)
    setError(null)
    try {
      const result = await cnProvidersAPI.queryQuota(accountRef.current.id)
      if (generation !== probeGeneration.current) return
      if (result.success) setProbeData(result)
      else setError(result.error || t('common.error'))
    } catch (e) {
      if (generation === probeGeneration.current) setError(extractErrorMessage(e))
    } finally {
      if (generation === probeGeneration.current) { loadingRef.current = false; setLoading(false) }
    }
  }
  // Mount: render the persisted snapshot; probe once when missing or stale.
  useEffect(() => {
    if (!visible || stepFunApiKey) return
    const updatedAt = readExtraString(`${account.platform}_usage_updated_at`)
    const ts = updatedAt ? new Date(updatedAt).getTime() : NaN
    const stale = !updatedAt || Number.isNaN(ts) || Date.now() - ts > SNAPSHOT_STALE_MS
    if (!stale) return
    const last = lastAutoProbeAt.get(account.id) ?? 0
    if (Date.now() - last < AUTO_PROBE_DEBOUNCE_MS) return
    lastAutoProbeAt.set(account.id, Date.now())
    void handleProbe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const resetKey = JSON.stringify([account.id, account.platform, account.platform === 'stepfun' ? account.oauth_credential_owner : undefined, stepFunApiKey ? account.updated_at : undefined])
  const previousReset = useRef(resetKey)
  useEffect(() => {
    if (previousReset.current === resetKey) return
    previousReset.current = resetKey
    probeGeneration.current++
    setProbeData(null); setError(null); setLoading(false); loadingRef.current = false
  }, [resetKey])

  if (!visible) return null
  const plan = data?.success ? data.stepfun_plan : undefined
  return <div data-test="cn-provider-quota" className="min-w-[220px] space-y-1">
    {data?.success && data.tiers?.length ? <div className="space-y-1">
      {data.tiers.map(tier => tier.unlimited
        ? <div key={tier.window} data-test="cn-provider-quota-unlimited" className="flex gap-2 text-xs surface-muted"><span>{windowLabel(tier.window)}</span><span>{t('admin.accounts.cnProviders.unlimited')}</span></div>
        : <UsageProgressBar key={tier.window} data-test="cn-provider-quota-tier" label={windowLabel(tier.window)} color={tier.window === 'weekly' ? 'emerald' : 'indigo'} utilization={tier.used_percent} resetsAt={tier.reset_at} />)}
    </div> : null}
    {plan && <>
      {plan.name && <div className="text-xs surface-muted">{plan.name}</div>}
      {plan.expires_at_ms ? <div className="text-[10px] surface-muted">{t('admin.accounts.cnProviders.stepfun.expiresAt', { time: formatDateTime(new Date(plan.expires_at_ms)) })}</div> : null}
      {plan.family === 'none' ? <div className="text-xs surface-muted">{t('admin.accounts.cnProviders.stepfun.noPlan')}</div>
        : plan.family === 'token' ? (plan.quota_state === 'partial' ? <div className="text-xs surface-muted">{t('admin.accounts.cnProviders.stepfun.creditsUnavailable')}</div> : <>
          {plan.credits?.length ? <div className="text-xs surface-muted">{t('admin.accounts.cnProviders.stepfun.creditsRemaining')}</div> : null}
          {plan.credits?.map((bucket, index) => <div key={index} data-test="stepfun-credit" className="space-y-0.5">
            <UsageProgressBar label={t(`admin.accounts.cnProviders.stepfun.${bucket.type}`)} labelWidth="auto" color={bucket.type === 'subscription' ? 'indigo' : 'emerald'}
              utilization={bucket.remaining_percent ?? 0} utilizationUnknown={bucket.remaining_percent == null} remainingCapacity />
            {bucket.remaining != null && bucket.total != null && <div className="text-[10px] surface-muted">
              {t('admin.accounts.cnProviders.stepfun.creditAmounts', { remaining: formatCredits(bucket.remaining), total: formatCredits(bucket.total) })}
              {bucket.remaining_percent != null && <span> · {t('admin.accounts.cnProviders.stepfun.usedPercent', { percent: formatPercent(100 - bucket.remaining_percent) })}</span>}
            </div>}
            {bucket.resets_at_ms ? <div className="text-[10px] surface-muted">{t('admin.accounts.cnProviders.stepfun.resetsAt', { time: formatDateTime(new Date(bucket.resets_at_ms)) })}</div> : null}
            {bucket.expires_at_ms ? <div className="text-[10px] surface-muted">{t('admin.accounts.cnProviders.stepfun.expiresAt', { time: formatDateTime(new Date(bucket.expires_at_ms)) })}</div> : null}
          </div>)}
          {plan.unsupported_credits ? <div className="text-xs surface-muted">{t('admin.accounts.cnProviders.stepfun.unsupportedCredits')}</div>
            : !plan.credits?.length ? <div className="text-xs surface-muted">{t('admin.accounts.cnProviders.stepfun.noCredits')}</div> : null}
        </>) : null}
    </>}
    {account.platform === 'stepfun' && !data && !loading && !error && <div className="text-xs surface-muted">{t('admin.accounts.cnProviders.stepfun.noSnapshot')}</div>}
    {stepFunApiKey && data?.fetched_at ? <div className="text-[10px] surface-muted">{t('admin.accounts.cnProviders.stepfun.updatedAt', { time: formatDateTime(new Date(data.fetched_at * 1000)) })}</div> : null}
    {!stepFunApiKey || stepFunMode === 'manual' ? <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" data-test="cn-provider-quota-probe" disabled={loading} title={t('admin.accounts.cnProviders.probeTooltip')} onClick={() => void handleProbe()}
        className="inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium leading-4 text-blue-600 transition-colors hover:bg-blue-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${loading ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
        {t('admin.accounts.cnProviders.probe')}
      </button>
    </div> : <div className="text-[10px] surface-muted">{t('admin.accounts.cnProviders.stepfun.usageAuto')}</div>}
    {error ? <div className="truncate text-[10px] leading-4 text-red-600 dark:text-red-400" title={error}>{truncatedError}</div>
      : stepFunApiKey && !probeData && account.extra?.stepfun_usage_error === true ? <div className="text-[10px] text-red-600 dark:text-red-400">{t('admin.accounts.cnProviders.stepfun.refreshFailed')}</div> : null}
  </div>
}
export default CNProviderQuotaCell
