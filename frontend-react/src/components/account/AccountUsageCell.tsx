import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import accountsAPI from '@/api/admin/accounts'
import type { Account, AccountUsageInfo, GeminiCredentials, WindowStats } from '@/types'
import { buildAccountUsageRefreshKey } from '@/utils/accountUsageRefresh'
import { enqueueUsageRequest } from '@/utils/usageLoadQueue'
import { formatCompactNumber, formatDateTime } from '@/utils/format'
import { isOfficialGeminiBaseUrl } from '@/utils/geminiExplicitCache'
import { supportsAccountQuota } from '@/utils/accountQuota'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { ClaudeResetCreditsCell } from './ClaudeResetCreditsCell'
import { UsageProgressBar } from './UsageProgressBar'
import { AccountQuotaInfo } from './AccountQuotaInfo'
import { OpenAIQuotaResetCell } from './OpenAIQuotaResetCell'
import { GrokQuotaProbeCell } from './GrokQuotaProbeCell'
import { CNProviderQuotaCell } from './CNProviderQuotaCell'
import { CNProviderBalanceCell } from './CNProviderBalanceCell'
import { ZhipuStartPlanCell } from './ZhipuStartPlanCell'
import { OllamaCloudUsageCell } from './OllamaCloudUsageCell'
import { cnBalanceCellVisible, cnQuotaCellVisible, isMultiProtocolApiKeyPlatform, stepFunAPIKeyUsageAvailable } from './credentialsBuilder'

// Component-local cache for repeated reads of the same account snapshot.
type UsageSnapshot = { data: AccountUsageInfo; ts: number; refreshKey: string }
const USAGE_CACHE_TTL = 5 * 60 * 1000

const BLUE_BTN = 'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-blue-600 hover:bg-blue-50/25 dark:text-blue-400 dark:hover:bg-blue-900/30 transition-colors disabled:cursor-not-allowed disabled:opacity-50 surface-control'
const SKELETON_ROW = <div className="flex items-center gap-1">
  <div className="h-3 w-[32px] animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
  <div className="h-1.5 w-8 animate-pulse rounded-full bg-gray-200 dark:bg-gray-700" />
  <div className="h-3 w-[32px] animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
</div>

function estimateWindowTotalCost(window?: AccountUsageInfo['seven_day'] | null) {
  const utilization = window?.utilization
  const currentCost = window?.window_stats?.cost
  if (window?.utilization_unknown || typeof utilization !== 'number' || typeof currentCost !== 'number' ||
    !Number.isFinite(utilization) || !Number.isFinite(currentCost) || utilization <= 0 || currentCost <= 0) return null
  const estimate = (currentCost * 100) / utilization
  return Number.isFinite(estimate) && estimate > 0 ? estimate : null
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return <svg className={`h-2.5 w-2.5${spinning ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
  </svg>
}

function TodayStatsRow({ stats, className = 'mb-0.5 flex items-center' }: { stats: WindowStats; className?: string }) {
  const { t } = useTranslation()
  return <div className={className}>
    <div className="flex items-center gap-1.5 text-[9px] surface-muted">
      <span className="rounded surface-inset px-1.5 py-0.5">{formatCompactNumber(stats.requests, { allowBillions: false })} req</span>
      <span className="rounded surface-inset px-1.5 py-0.5">{formatCompactNumber(stats.tokens)}</span>
      <span className="rounded surface-inset px-1.5 py-0.5" title={t('usage.accountBilled')}>A ${stats.cost.toFixed(2)}</span>
      {stats.user_cost != null && <span className="rounded surface-inset px-1.5 py-0.5" title={t('usage.userBilled')}>U ${stats.user_cost.toFixed(2)}</span>}
    </div>
  </div>
}
const TodayStatsSkeleton = <div className="mb-0.5 flex items-center gap-1">
  <div className="h-3 w-10 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
  <div className="h-3 w-8 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
  <div className="h-3 w-12 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
</div>

export interface AccountUsageCellProps {
  account: Account
  todayStats?: WindowStats | null
  todayStatsLoading?: boolean
  manualRefreshToken?: number
  batchedUsage?: AccountUsageInfo | null
  batchedUsageError?: string | null
  batchedUsageLoading?: boolean
  requestBatchedUsage?: ((account: Account, options?: { force?: boolean }) => void) | null
  onAccountUpdated?: (account: Account) => void
  onAccountError?: (failure: { id: number; message: string }) => void
  onUsageLoading?: () => void
  onUsageLoaded?: (usage: AccountUsageInfo) => void
}

/** Port of components/account/AccountUsageCell.vue. */
export default function AccountUsageCell(props: AccountUsageCellProps) {
  const { id, platform, type } = props.account
  // A recycled row cannot reuse a pending request or a snapshot owned by
  // another account. Changing the loading mode also resets its queue.
  return <AccountUsageContent key={`${id}|${platform}|${type}|${!!props.requestBatchedUsage}`} {...props} />
}

function AccountUsageContent({ account, todayStats = null, todayStatsLoading = false, manualRefreshToken = 0, batchedUsage = null, batchedUsageError = null, batchedUsageLoading = false, requestBatchedUsage = null, onAccountUpdated, onAccountError, onUsageLoading, onUsageLoaded }: AccountUsageCellProps) {
  const { t } = useTranslation()
  const usageCache = useRef(new Map<number, UsageSnapshot>()).current
  const [loading, setLoading] = useState(false)
  const [activeQueryLoading, setActiveQueryLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [usageInfo, setUsageInfo] = useState<AccountUsageInfo | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)
  const [desktop, setDesktop] = useState(() => typeof window === 'undefined' ? true : window.matchMedia('(min-width: 768px)').matches)
  const [hasEnteredViewport, setHasEnteredViewport] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const unmounted = useRef(false)
  const usageRequestID = useRef(0)
  const pendingAutoLoad = useRef<{ source?: 'passive' | 'active' } | null>(null)
  const latest = useRef({ account, onUsageLoaded, onUsageLoading, requestBatchedUsage })
  latest.current = { account, onUsageLoaded, onUsageLoading, requestBatchedUsage }
  const isBatchManaged = typeof requestBatchedUsage === 'function'
  const isGeminiThirdPartyApiKey = account.platform === 'gemini' && account.type === 'apikey' && !isOfficialGeminiBaseUrl((account.credentials as GeminiCredentials | undefined)?.base_url)
  const isGeminiVertex = account.platform === 'gemini' && account.type === 'service_account'
  const isAnthropicOAuthOrSetupToken = account.platform === 'anthropic' && (account.type === 'oauth' || account.type === 'setup-token')
  const showUsageWindows = (() => {
    if (account.platform === 'gemini') return !isGeminiThirdPartyApiKey
    if (account.platform === 'ollama_cloud' && account.type === 'apikey') return false
    if (isMultiProtocolApiKeyPlatform(account.platform)) return true
    return account.type === 'oauth' || account.type === 'setup-token'
  })()
  const shouldFetchUsage = (() => {
    if (account.platform === 'anthropic') return account.type === 'oauth' || account.type === 'setup-token'
    if (account.platform === 'gemini') return !isGeminiThirdPartyApiKey && !isGeminiVertex
    if (account.platform === 'antigravity' || account.platform === 'grok' || account.platform === 'openai') return account.type === 'oauth'
    return false
  })()
  const usageRefreshKey = buildAccountUsageRefreshKey(account)
  const shouldLazyLoadOnMobile = shouldFetchUsage && !desktop
  const refreshKeyRef = useRef(usageRefreshKey)
  refreshKeyRef.current = usageRefreshKey

  const isCurrent = (requestID: number, accountID: number, refreshKey: string) =>
    !unmounted.current && requestID === usageRequestID.current && latest.current.account.id === accountID && refreshKeyRef.current === refreshKey
  useEffect(() => { unmounted.current = false; return () => { unmounted.current = true } }, [])

  const requestParentBatchUsage = useCallback((options?: { force?: boolean }) => {
    if (typeof latest.current.requestBatchedUsage !== 'function' || !shouldFetchUsage) return
    usageRequestID.current++
    setActiveQueryLoading(false)
    latest.current.requestBatchedUsage(latest.current.account, options)
  }, [shouldFetchUsage])

  const loadUsage = useCallback(async (options?: { source?: 'passive' | 'active'; bypassCache?: boolean }) => {
    if (!shouldFetchUsage) return
    if (isBatchManaged) { requestParentBatchUsage({ force: options?.bypassCache === true }); return }
    const requestID = ++usageRequestID.current
    const acc = latest.current.account
    const accountID = acc.id
    const refreshKey = refreshKeyRef.current
    setActiveQueryLoading(false)
    setError(null)
    if (!options?.bypassCache) {
      const cached = usageCache.get(accountID)
      if (cached && cached.refreshKey === refreshKey && Date.now() - cached.ts < USAGE_CACHE_TTL) { setUsageInfo(cached.data); setLoading(false); return }
    }
    setLoading(true)
    try {
      const fetchFn = () => options?.source ? accountsAPI.getUsage(accountID, options.source, options.bypassCache === true) : accountsAPI.getUsage(accountID)
      const result = await enqueueUsageRequest(acc, fetchFn)
      if (isCurrent(requestID, accountID, refreshKey)) { setUsageInfo(result); usageCache.set(accountID, { data: result, ts: Date.now(), refreshKey }) }
    } catch (e) {
      if (isCurrent(requestID, accountID, refreshKey)) { setError(t('common.error')); console.error('Failed to load usage:', e) }
    } finally {
      if (isCurrent(requestID, accountID, refreshKey)) setLoading(false)
    }
  }, [shouldFetchUsage, isBatchManaged, requestParentBatchUsage, t, usageCache])

  const loadActiveUsage = useCallback(async () => {
    const requestID = ++usageRequestID.current
    const accountID = latest.current.account.id
    const refreshKey = refreshKeyRef.current
    setLoading(false)
    setActiveQueryLoading(true)
    setError(null)
    latest.current.onUsageLoading?.()
    try {
      const result = await accountsAPI.getUsage(accountID, 'active', true)
      if (isCurrent(requestID, accountID, refreshKey)) { setUsageInfo(result); usageCache.set(accountID, { data: result, ts: Date.now(), refreshKey }) }
    } catch (e) {
      if (isCurrent(requestID, accountID, refreshKey)) { setError(t('common.error')); console.error('Failed to load active usage:', e) }
    } finally {
      if (isCurrent(requestID, accountID, refreshKey)) setActiveQueryLoading(false)
    }
  }, [t, usageCache])

  const requestAutoLoad = useCallback((source?: 'passive' | 'active') => {
    if (!shouldFetchUsage) return
    if (shouldLazyLoadOnMobile && !hasEnteredViewport) { pendingAutoLoad.current = { source }; return }
    loadUsage({ source }).catch(e => console.error('Failed to auto load usage:', e))
  }, [shouldFetchUsage, shouldLazyLoadOnMobile, hasEnteredViewport, loadUsage])

  // Managed (batched) state mirrors the parent's snapshot.
  useEffect(() => {
    if (!isBatchManaged) return
    setUsageInfo(batchedUsage ?? null)
    setError(batchedUsageError ?? null)
    setLoading(batchedUsageLoading === true)
  }, [isBatchManaged, batchedUsage, batchedUsageError, batchedUsageLoading])

  // Desktop viewport tracking.
  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)')
    const listener = (event: MediaQueryListEvent) => setDesktop(event.matches)
    setDesktop(query.matches)
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', listener)
      return () => query.removeEventListener('change', listener)
    }
    query.addListener?.(listener)
    return () => query.removeListener?.(listener)
  }, [])
  useEffect(() => { setHasEnteredViewport(desktop) }, [desktop])
  useEffect(() => {
    if (!shouldLazyLoadOnMobile || hasEnteredViewport) return
    if (typeof IntersectionObserver === 'undefined') { setHasEnteredViewport(true); return }
    const element = rootRef.current
    if (!element) return
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setHasEnteredViewport(true); observer.disconnect() } }, { root: null, rootMargin: '200px 0px', threshold: 0.01 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [shouldLazyLoadOnMobile, hasEnteredViewport])
  useEffect(() => {
    if (!hasEnteredViewport) return
    const pending = pendingAutoLoad.current
    if (pending) { pendingAutoLoad.current = null; loadUsage({ source: pending.source }).catch(e => console.error('Failed to load deferred usage:', e)) }
  }, [hasEnteredViewport, loadUsage])

  // Notify once per committed reading, including parent batch results.
  useEffect(() => {
    if (usageInfo) latest.current.onUsageLoaded?.(usageInfo)
  }, [usageInfo])

  const started = useRef(false)
  useEffect(() => {
    if (!shouldFetchUsage) return
    // StrictMode cancels the parent's batch timer during effect replay.
    if (isBatchManaged) { requestParentBatchUsage(); return }
    if (started.current) return
    started.current = true
    requestAutoLoad(isAnthropicOAuthOrSetupToken ? 'passive' : undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldFetchUsage, isBatchManaged])

  // Refresh-key change: reload.
  const previousKey = useRef(usageRefreshKey)
  useEffect(() => {
    if (previousKey.current === usageRefreshKey) return
    previousKey.current = usageRefreshKey
    if (!shouldFetchUsage) return
    if (isBatchManaged) { requestParentBatchUsage(account.platform === 'openai' ? { force: true } : undefined); return }
    usageCache.delete(account.id)
    requestAutoLoad(isAnthropicOAuthOrSetupToken ? 'passive' : undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usageRefreshKey])

  // Manual refresh token.
  const previousToken = useRef(manualRefreshToken)
  useEffect(() => {
    if (previousToken.current === manualRefreshToken) return
    previousToken.current = manualRefreshToken
    if (!shouldFetchUsage) return
    if (isBatchManaged) { requestParentBatchUsage({ force: true }); return }
    usageCache.delete(account.id)
    loadUsage({ source: isAnthropicOAuthOrSetupToken ? 'passive' : undefined, bypassCache: true }).catch(e => console.error('Failed to refresh usage after manual refresh:', e))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualRefreshToken])

  const handleGrokProbed = async () => { await loadUsage({ source: 'active', bypassCache: true }) }

  // ===== derived state =====
  const geminiCreds = account.platform === 'gemini' ? account.credentials as GeminiCredentials | undefined : undefined
  const geminiTier = geminiCreds?.tier_id || null
  const geminiOAuthType = account.platform === 'gemini' ? ((geminiCreds?.oauth_type || '').trim() || null) : null
  const isGeminiCodeAssist = account.platform === 'gemini' && (geminiCreds?.oauth_type === 'code_assist' || (!geminiCreds?.oauth_type && !!geminiCreds?.project_id))
  const geminiChannelShort = ((): 'ai studio' | 'vertex' | 'gcp' | 'google one' | 'client' | null => {
    if (account.platform !== 'gemini') return null
    if (isGeminiVertex) return 'vertex'
    if (account.type === 'apikey') return 'ai studio'
    if (geminiOAuthType === 'google_one') return 'google one'
    if (isGeminiCodeAssist) return 'gcp'
    if (geminiOAuthType === 'ai_studio') return 'client'
    return 'ai studio'
  })()
  const geminiUserLevel = ((): string | null => {
    if (account.platform !== 'gemini' || isGeminiVertex) return null
    const tier = (geminiTier || '').toString().trim()
    const lower = tier.toLowerCase()
    const upper = tier.toUpperCase()
    if (geminiOAuthType === 'google_one') {
      if (lower === 'google_one_free') return 'free'
      if (lower === 'google_ai_pro') return 'pro'
      if (lower === 'google_ai_ultra') return 'ultra'
      if (upper === 'AI_PREMIUM' || upper === 'GOOGLE_ONE_STANDARD') return 'pro'
      if (upper === 'GOOGLE_ONE_UNLIMITED') return 'ultra'
      if (upper === 'FREE' || upper === 'GOOGLE_ONE_BASIC' || upper === 'GOOGLE_ONE_UNKNOWN' || upper === '') return 'free'
      return null
    }
    if (isGeminiCodeAssist) {
      if (lower === 'gcp_enterprise') return 'enterprise'
      if (lower === 'gcp_standard') return 'standard'
      if (upper.includes('ULTRA') || upper.includes('ENTERPRISE')) return 'enterprise'
      return 'standard'
    }
    if (account.type === 'apikey' || geminiOAuthType === 'ai_studio') {
      if (lower === 'aistudio_paid') return 'paid'
      if (lower === 'aistudio_free') return 'free'
      if (upper.includes('PAID') || upper.includes('PAYG') || upper.includes('PAY')) return 'paid'
      if (upper.includes('FREE')) return 'free'
      if (account.type === 'apikey') return 'free'
      return null
    }
    return null
  })()
  const geminiAuthTypeLabel = account.platform !== 'gemini' || !geminiChannelShort ? null : geminiUserLevel ? `${geminiChannelShort} ${geminiUserLevel}` : geminiChannelShort
  const geminiTierClass = (() => {
    if (geminiChannelShort === 'client' || geminiChannelShort === 'ai studio' || geminiChannelShort === 'vertex') return 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/40 dark:text-blue-300'
    if (geminiChannelShort === 'google one') {
      if (geminiUserLevel === 'ultra') return 'bg-purple-100/[0.15] text-purple-600 dark:bg-purple-900/40 dark:text-purple-300'
      if (geminiUserLevel === 'pro') return 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/40 dark:text-blue-300'
      return 'surface-inset surface-muted'
    }
    if (geminiChannelShort === 'gcp') return geminiUserLevel === 'enterprise' ? 'bg-purple-100/[0.15] text-purple-600 dark:bg-purple-900/40 dark:text-purple-300' : 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/40 dark:text-blue-300'
    return ''
  })()
  const geminiTierLower = (geminiTier || '').toString().trim().toLowerCase()
  const geminiQuotaPolicyChannel = geminiOAuthType === 'google_one' ? t('admin.accounts.gemini.quotaPolicy.rows.googleOne.channel') : isGeminiCodeAssist ? t('admin.accounts.gemini.quotaPolicy.rows.gcp.channel') : t('admin.accounts.gemini.quotaPolicy.rows.aiStudio.channel')
  const geminiQuotaPolicyLimits = (() => {
    if (geminiOAuthType === 'google_one') {
      if (geminiTierLower === 'google_ai_ultra' || geminiUserLevel === 'ultra') return t('admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsUltra')
      if (geminiTierLower === 'google_ai_pro' || geminiUserLevel === 'pro') return t('admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsPro')
      return t('admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree')
    }
    if (isGeminiCodeAssist) return geminiTierLower === 'gcp_enterprise' || geminiUserLevel === 'enterprise' ? t('admin.accounts.gemini.quotaPolicy.rows.gcp.limitsEnterprise') : t('admin.accounts.gemini.quotaPolicy.rows.gcp.limitsStandard')
    return geminiTierLower === 'aistudio_paid' || geminiUserLevel === 'paid' ? t('admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsPaid') : t('admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsFree')
  })()
  const geminiQuotaPolicyDocsUrl = geminiOAuthType === 'google_one' || isGeminiCodeAssist ? 'https://developers.google.com/gemini-code-assist/resources/quotas' : 'https://ai.google.dev/pricing'
  const geminiUsageAvailable = !!(usageInfo?.gemini_shared_daily || usageInfo?.gemini_pro_daily || usageInfo?.gemini_flash_daily || usageInfo?.gemini_shared_minute || usageInfo?.gemini_pro_minute || usageInfo?.gemini_flash_minute)
  const geminiUsesSharedDaily = account.platform === 'gemini' && (!!usageInfo?.gemini_shared_daily || !!usageInfo?.gemini_shared_minute || geminiOAuthType === 'google_one' || isGeminiCodeAssist)
  const geminiUsageBars = useMemo(() => {
    if (account.platform !== 'gemini' || !usageInfo) return []
    const bars: Array<{ key: string; label: string; utilization: number; resetsAt: string | null; windowStats?: WindowStats | null; color: 'indigo' | 'emerald' }> = []
    if (geminiUsesSharedDaily) {
      const shared = usageInfo.gemini_shared_daily
      if (shared) bars.push({ key: 'shared_daily', label: '1d', utilization: shared.utilization, resetsAt: shared.resets_at, windowStats: shared.window_stats, color: 'indigo' })
      return bars
    }
    const pro = usageInfo.gemini_pro_daily
    if (pro) bars.push({ key: 'pro_daily', label: 'pro', utilization: pro.utilization, resetsAt: pro.resets_at, windowStats: pro.window_stats, color: 'indigo' })
    const flash = usageInfo.gemini_flash_daily
    if (flash) bars.push({ key: 'flash_daily', label: 'flash', utilization: flash.utilization, resetsAt: flash.resets_at, windowStats: flash.window_stats, color: 'emerald' })
    return bars
  }, [account.platform, usageInfo, geminiUsesSharedDaily])

  const hasOpenAIUsageFallback = account.platform === 'openai' && account.type === 'oauth' && (!!usageInfo?.five_hour || !!usageInfo?.seven_day)
  const hasOpenAIQuotaObservation = [usageInfo?.five_hour, usageInfo?.seven_day].some(window => window && !window.utilization_unknown)

  // Antigravity
  const antigravityQuotaGroupBars = (() => {
    const groups = usageInfo?.antigravity_quota_groups
    if (!groups || groups.length === 0) return []
    const bars: Array<{ key: string; label: string; title: string; utilization: number; resetsAt: string | null; color: 'indigo' | 'emerald' | 'purple' | 'amber' }> = []
    for (const group of groups) {
      const family = group.key === 'gemini' ? 'Gemini' : group.key.startsWith('gemini-argon') ? 'Argon' : 'Other'
      for (const window of group.windows || []) {
        const weekly = window.window === 'weekly'
        const color: 'indigo' | 'emerald' | 'purple' | 'amber' = family === 'Gemini' ? (weekly ? 'indigo' : 'emerald') : family === 'Argon' ? 'indigo' : weekly ? 'purple' : 'amber'
        bars.push({ key: `${group.key}-${window.window}`, label: t(`admin.accounts.usageWindow.antigravity${family}${weekly ? 'Weekly' : '5h'}`), title: group.name, utilization: Math.round(window.utilization ?? 0), resetsAt: window.resets_at ?? null, color })
      }
    }
    return bars
  })()
  const hasAntigravityQuotaFromAPI = !!usageInfo?.antigravity_quota && Object.keys(usageInfo.antigravity_quota).length > 0
  const getAntigravityUsageFromAPI = (modelNames: string[]) => {
    const quota = usageInfo?.antigravity_quota
    if (!quota) return null
    let maxUtilization = 0
    let earliestReset: string | null = null
    for (const model of modelNames) {
      const modelQuota = quota[model]
      if (!modelQuota) continue
      if (modelQuota.utilization > maxUtilization) maxUtilization = modelQuota.utilization
      if (modelQuota.reset_time && (!earliestReset || modelQuota.reset_time < earliestReset)) earliestReset = modelQuota.reset_time
    }
    if (maxUtilization === 0 && earliestReset === null && !modelNames.some(m => quota[m])) return null
    return { utilization: maxUtilization, resetTime: earliestReset }
  }
  const aiCreditsDisplay = (() => {
    const credits = usageInfo?.ai_credits
    if (!credits || credits.length === 0) return null
    const total = credits.reduce((sum, credit) => sum + (credit.amount ?? 0), 0)
    return total <= 0 ? null : total.toFixed(0)
  })()
  const loadCodeAssist = (account.extra as Record<string, unknown> | undefined)?.load_code_assist as Record<string, unknown> | undefined
  const antigravityTier = (() => {
    if (!loadCodeAssist) return null
    const paid = loadCodeAssist.paidTier as Record<string, unknown> | undefined
    if (paid && typeof paid.id === 'string') return paid.id
    const current = loadCodeAssist.currentTier as Record<string, unknown> | undefined
    return current && typeof current.id === 'string' ? current.id : null
  })()
  const antigravityTierLabel = antigravityTier === 'free-tier' ? t('admin.accounts.tier.free') : antigravityTier === 'g1-pro-tier' ? t('admin.accounts.tier.pro') : antigravityTier === 'g1-ultra-tier' ? t('admin.accounts.tier.ultra') : null
  const antigravityTierClass = antigravityTier === 'free-tier' ? 'surface-inset surface-muted' : antigravityTier === 'g1-pro-tier' ? 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/40 dark:text-blue-300' : antigravityTier === 'g1-ultra-tier' ? 'bg-purple-100/[0.15] text-purple-600 dark:bg-purple-900/40 dark:text-purple-300' : ''
  const hasIneligibleTiers = Array.isArray(loadCodeAssist?.ineligibleTiers) && (loadCodeAssist!.ineligibleTiers as unknown[]).length > 0
  const isForbidden = !!usageInfo?.is_forbidden
  const forbiddenType = usageInfo?.forbidden_type || 'forbidden'
  const validationURL = usageInfo?.validation_url || ''
  const needsReauth = !!usageInfo?.needs_reauth
  const usageErrorLabel = (() => {
    const code = usageInfo?.error_code
    if (code === 'access_token_expired') return t('admin.accounts.accessTokenExpired')
    if (code === 'unauthenticated') return t('admin.accounts.usageAuthenticationFailed')
    if (code === 'rate_limited') return t('admin.accounts.rateLimited')
    return t('admin.accounts.usageError')
  })()
  const forbiddenLabel = forbiddenType === 'validation' ? t('admin.accounts.forbiddenValidation') : forbiddenType === 'violation' ? t('admin.accounts.forbiddenViolation') : t('admin.accounts.forbidden')
  const forbiddenBadgeClass = forbiddenType === 'validation' ? 'bg-yellow-100/[0.15] text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300' : 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/40 dark:text-red-300'
  const copyValidationURL = async () => {
    if (!validationURL) return
    try { await navigator.clipboard.writeText(validationURL); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 2000) } catch { /* clipboard unavailable */ }
  }

  // Grok
  const grokBilling = usageInfo?.grok_billing || null
  const grokLocalUsage7d = usageInfo?.grok_local_usage_7d || usageInfo?.seven_day?.window_stats || null
  const grokLocalUsageMonthly = usageInfo?.grok_local_usage_monthly || usageInfo?.thirty_day?.window_stats || null
  const grokWeeklyBillingBar = (() => {
    if (grokBilling?.period_type?.toLowerCase() !== 'weekly' || grokBilling.usage_percent == null) return null
    return { utilization: Math.min(100, Math.max(0, grokBilling.usage_percent)), resetsAt: grokBilling.period_end || null, windowStats: grokLocalUsage7d }
  })()
  const grokMonthlyBillingBar = (() => {
    const billing = grokBilling
    if (!billing) return null
    let utilization: number | null = null
    if (billing.used_percent != null && Number.isFinite(billing.used_percent)) utilization = billing.used_percent
    else if (billing.monthly_limit_cents != null && billing.monthly_limit_cents > 0 && billing.used_cents != null) utilization = (billing.used_cents / billing.monthly_limit_cents) * 100
    if (utilization == null) return null
    if (billing.period_type?.toLowerCase() === 'weekly' && billing.monthly_limit_cents == null) return null
    return { utilization: Math.min(100, Math.max(0, utilization)), resetsAt: billing.billing_period_end || billing.period_end || null, windowStats: grokLocalUsageMonthly }
  })()
  const formatGrokMoney = (value?: number | null) => {
    if (value == null || Number.isNaN(value)) return '0'
    if (value >= 1000) return formatCompactNumber(value)
    if (value >= 100) return value.toFixed(0)
    if (value >= 10) return value.toFixed(1)
    return value.toFixed(2)
  }
  const grokPrepaidMoneyLine = (() => {
    const billing = grokBilling
    if (!billing) return null
    const prepaid = billing.prepaid_balance
    const showPrepaid = prepaid != null && Number.isFinite(prepaid) && prepaid > 0
    const limitRaw = billing.monthly_limit != null ? billing.monthly_limit : billing.monthly_limit_cents != null ? billing.monthly_limit_cents / 100 : null
    const showUsedLimit = limitRaw != null && Number.isFinite(limitRaw) && limitRaw > 0
    if (!showPrepaid && !showUsedLimit) return null
    const used = billing.monthly_used != null ? billing.monthly_used : billing.used_cents != null ? billing.used_cents / 100 : 0
    return { showPrepaid, showUsedLimit, prepaid: showPrepaid ? formatGrokMoney(prepaid) : null, used: showUsedLimit ? formatGrokMoney(used) : null, limit: showUsedLimit ? formatGrokMoney(limitRaw) : null }
  })()
  const grokPlanLabelIsFree = (value: string) => value.includes('free') || value.includes('basic')
  const grokPlanLabelIsPaid = (value: string) => value !== '' && !grokPlanLabelIsFree(value) && !value.includes('unknown')
  const grokIsFree = (() => {
    if (account.platform !== 'grok' || account.type !== 'oauth') return false
    const plan = (grokBilling?.plan || '').trim().toLowerCase()
    const tier = (usageInfo?.subscription_tier || '').trim().toLowerCase()
    const entitlement = (usageInfo?.grok_entitlement_status || '').toLowerCase()
    if (grokPlanLabelIsFree(tier)) return true
    if (grokPlanLabelIsPaid(tier)) return false
    if (grokBilling?.usage_percent != null || grokBilling?.used_percent != null || (grokBilling?.monthly_limit_cents != null && grokBilling.monthly_limit_cents > 0)) return false
    if (grokPlanLabelIsPaid(plan)) return false
    if (grokPlanLabelIsFree(plan) || grokPlanLabelIsFree(entitlement)) return true
    return grokBilling != null
  })()
  const grokFreeQuotaUsage = usageInfo?.grok_local_usage_24h || null
  const grokFreeTokenBar = (() => {
    if (!grokIsFree || !grokFreeQuotaUsage) return null
    const limit = usageInfo?.grok_free_token_limit
    if (typeof limit !== 'number' || limit <= 0) return null
    const used = Math.max(0, grokFreeQuotaUsage.tokens || 0)
    return { utilization: Math.min(100, (used / limit) * 100), limit }
  })()
  const grokHeaderQuotaBars = (() => {
    if (grokIsFree || grokWeeklyBillingBar || grokMonthlyBillingBar) return []
    return [
      { key: 'requests', label: t('admin.accounts.usageWindow.grokRequests'), quota: usageInfo?.grok_request_quota },
      { key: 'tokens', label: t('admin.accounts.usageWindow.grokTokens'), quota: usageInfo?.grok_token_quota },
    ].flatMap(({ key, label, quota }) => {
      const limit = quota?.limit
      const remaining = quota?.remaining
      if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0 || typeof remaining !== 'number' || !Number.isFinite(remaining)) return []
      const boundedRemaining = Math.min(limit, Math.max(0, remaining))
      const reset = new Date(quota?.reset_at || (quota?.reset_unix ?? NaN) * 1000)
      return [{ key, label, limit, remaining: boundedRemaining, utilization: (boundedRemaining / limit) * 100, resetsAt: Number.isFinite(reset.getTime()) ? reset.toISOString() : null, title: t('admin.accounts.usageWindow.grokHeaderQuotaHint', { remaining, limit }) }]
    })
  })()
  const grokQuotaUnknown = account.platform === 'grok' && (grokIsFree ? !grokFreeTokenBar : !grokWeeklyBillingBar && !grokMonthlyBillingBar && !grokPrepaidMoneyLine && grokHeaderQuotaBars.length === 0)
  const grokQuotaUnknownLabel = grokBilling && !grokIsFree ? t('admin.accounts.usageWindow.grokBillingQuotaUnavailable') : usageInfo?.grok_quota_snapshot_state === 'no_headers' ? t('admin.accounts.usageWindow.grokNoHeaders') : t('admin.accounts.usageWindow.grokUnknown')
  const grokRetryAfterLabel = (() => {
    const seconds = usageInfo?.grok_retry_after_seconds
    if (seconds == null || seconds <= 0) return null
    return seconds < 60 ? `${seconds}s` : `${Math.ceil(seconds / 60)}m`
  })()

  // API-key quota bars
  const extra = account.extra as Record<string, unknown> | undefined
  const makeQuotaBar = (used: number, limit: number, startKey?: string) => {
    const utilization = limit > 0 ? (used / limit) * 100 : 0
    let resetsAt: string | null = null
    if (startKey) {
      const isDaily = startKey.includes('daily')
      const mode = isDaily ? (extra?.quota_daily_reset_mode as string) || 'rolling' : (extra?.quota_weekly_reset_mode as string) || 'rolling'
      if (mode === 'fixed') resetsAt = (extra?.[isDaily ? 'quota_daily_reset_at' : 'quota_weekly_reset_at'] as string) || null
      else {
        const startStr = extra?.[startKey] as string | undefined
        if (startStr) resetsAt = new Date(new Date(startStr).getTime() + (isDaily ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000)).toISOString()
      }
    }
    return { utilization, resetsAt }
  }
  const hasApiKeyQuota = supportsAccountQuota(account.type) && ((account.quota_daily_limit ?? 0) > 0 || (account.quota_weekly_limit ?? 0) > 0 || (account.quota_limit ?? 0) > 0)
  const quotaDailyBar = (account.quota_daily_limit ?? 0) > 0 ? makeQuotaBar(account.quota_daily_used ?? 0, account.quota_daily_limit!, 'quota_daily_start') : null
  const quotaWeeklyBar = (account.quota_weekly_limit ?? 0) > 0 ? makeQuotaBar(account.quota_weekly_used ?? 0, account.quota_weekly_limit!, 'quota_weekly_start') : null
  const quotaTotalBar = (account.quota_limit ?? 0) > 0 ? makeQuotaBar(account.quota_used ?? 0, account.quota_limit!) : null
  const localQuotaBars = ([
    { bar: quotaDailyBar, label: '1d', color: 'indigo' }, { bar: quotaWeeklyBar, label: '7d', color: 'emerald' }, { bar: quotaTotalBar, label: 'total', color: 'purple' },
  ] as const).flatMap(({ bar, label, color }) => bar ? [{ ...bar, label, color }] : [])

  const cnQuotaVisible = cnQuotaCellVisible(account)
  const cnBalanceVisible = cnBalanceCellVisible(account)
  const zhipuStartPlanVisible = account.platform === 'zhipu' && account.type === 'oauth' && account.credentials?.plan_kind === 'start-plan' && ['bigmodel', 'zai'].includes(String(account.credentials?.oauth_provider))
  const handleOllamaUpdated = (state: NonNullable<Account['ollama_cloud_usage']>) => onAccountUpdated?.({ ...account, ollama_cloud_usage: state })

  const activeQueryButton = (disabled: boolean, spinning: boolean, testId?: string): ReactNode =>
    <button type="button" className={BLUE_BTN} data-testid={testId} disabled={disabled} onClick={() => void loadActiveUsage()}>
      <RefreshIcon spinning={spinning} />{t('admin.accounts.usageWindow.activeQuery')}
    </button>
  const infoIcon = (path: string, className: string) => <svg className={className} fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d={path} clipRule="evenodd" /></svg>

  if (showUsageWindows) {
    const root = (children: ReactNode) => <div ref={rootRef} aria-busy={loading || activeQueryLoading}>{children}</div>
    // Anthropic OAuth / Setup Token
    if (isAnthropicOAuthOrSetupToken) return root(<>
      {loading && !usageInfo ? <div className="space-y-1.5">
        {SKELETON_ROW}{account.type === 'oauth' && <>{SKELETON_ROW}{SKELETON_ROW}</>}
      </div> : error ? <div className="text-xs text-red-500">{error}</div>
      : usageInfo ? <div className="space-y-1">
        {usageInfo.error && <div className="text-xs text-amber-600 dark:text-amber-400 truncate max-w-[200px]" title={usageInfo.error}>{usageInfo.error}</div>}
        {usageInfo.five_hour && <UsageProgressBar label="5h" utilization={usageInfo.five_hour.utilization} resetsAt={usageInfo.five_hour.resets_at} windowStats={usageInfo.five_hour.window_stats} estimatedTotalCost={estimateWindowTotalCost(usageInfo.five_hour)} color="indigo" />}
        {usageInfo.seven_day && <UsageProgressBar label="7d" utilization={usageInfo.seven_day.utilization} resetsAt={usageInfo.seven_day.resets_at} windowStats={usageInfo.seven_day.window_stats} estimatedTotalCost={estimateWindowTotalCost(usageInfo.seven_day)} color="emerald" />}
        {usageInfo.seven_day_sonnet && <UsageProgressBar label="7d S" utilization={usageInfo.seven_day_sonnet.utilization} resetsAt={usageInfo.seven_day_sonnet.resets_at} color="purple" />}
        {usageInfo.seven_day_fable && <UsageProgressBar label="7d F" utilization={usageInfo.seven_day_fable.utilization} resetsAt={usageInfo.seven_day_fable.resets_at} color="amber" />}
      </div> : <div className="space-y-1"><div className="text-xs surface-muted">-</div></div>}
      <ClaudeResetCreditsCell account={account} onRedeemed={() => void loadActiveUsage()} className="mt-1"
        preActions={usageInfo ? <>
          {usageInfo.source === 'passive' && <span className="text-[9px] italic surface-muted">{t('admin.accounts.usageWindow.passiveSampled')}</span>}
          {activeQueryButton(activeQueryLoading || loading, activeQueryLoading || loading)}
        </> : undefined} />
    </>)
    // OpenAI OAuth
    if (account.platform === 'openai' && account.type === 'oauth') return root(<>
      {(error || usageInfo?.error || usageInfo?.error_code) && <div role="alert" className="mb-1 text-[10px] text-amber-700 dark:text-amber-300">
        {t(hasOpenAIQuotaObservation ? 'admin.accounts.usageWindow.quotaRefreshFailedCached' : 'admin.accounts.usageWindow.quotaRefreshFailedUnknown')}
      </div>}
      {hasOpenAIUsageFallback ? <div className="space-y-1">
        {usageInfo?.five_hour && <UsageProgressBar label="5h" utilization={usageInfo.five_hour.utilization} utilizationUnknown={usageInfo.five_hour.utilization_unknown} resetsAt={usageInfo.five_hour.resets_at} windowStats={usageInfo.five_hour.window_stats} showNowWhenIdle color="indigo" />}
        {usageInfo?.seven_day && <UsageProgressBar label="7d" utilization={usageInfo.seven_day.utilization} utilizationUnknown={usageInfo.seven_day.utilization_unknown} resetsAt={usageInfo.seven_day.resets_at} windowStats={usageInfo.seven_day.window_stats} estimatedTotalCost={estimateWindowTotalCost(usageInfo.seven_day)} showNowWhenIdle color="emerald" />}
        {hasOpenAIQuotaObservation && <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('admin.accounts.usageWindow.quotaObservedAt')}{' '}
          {usageInfo?.updated_at ? <time dateTime={usageInfo.updated_at}>{formatDateTime(usageInfo.updated_at)}</time> : <span>{t('admin.accounts.usageWindow.quotaObservationUnknown')}</span>}
        </div>}
        <OpenAIQuotaResetCell account={account} onAccountUpdated={onAccountUpdated} onAccountError={onAccountError} preActions={activeQueryButton(activeQueryLoading || loading, activeQueryLoading || loading)} />
      </div> : loading ? <div className="space-y-1.5">{SKELETON_ROW}{SKELETON_ROW}</div>
      : <div>
        <div className="text-xs surface-muted">-</div>
        <OpenAIQuotaResetCell account={account} className="mt-1" onAccountUpdated={onAccountUpdated} onAccountError={onAccountError} />
      </div>}
    </>)
    // Antigravity OAuth
    if (account.platform === 'antigravity' && account.type === 'oauth') {
      const bars3 = [
        { label: t('admin.accounts.usageWindow.gemini3Pro'), v: getAntigravityUsageFromAPI(['gemini-3-pro-low', 'gemini-3-pro-high', 'gemini-3-pro-preview']), color: 'indigo' as const },
        { label: t('admin.accounts.usageWindow.gemini3Flash'), v: getAntigravityUsageFromAPI(['gemini-3-flash']), color: 'emerald' as const },
        { label: t('admin.accounts.usageWindow.gemini3Image'), v: getAntigravityUsageFromAPI(['gemini-2.5-flash-image', 'gemini-3.1-flash-image', 'gemini-3-pro-image']), color: 'purple' as const },
        { label: t('admin.accounts.usageWindow.claude'), v: getAntigravityUsageFromAPI(['claude-fable-5-1', 'claude-fable-5', 'claude-sonnet-4-5', 'claude-opus-4-5-thinking', 'claude-sonnet-4-6', 'claude-opus-4-6', 'claude-opus-4-6-thinking', 'claude-opus-4-7', 'claude-opus-4-8']), color: 'amber' as const },
      ]
      return root(<>
        {todayStats && <div className="mb-1 text-[10px] surface-muted">
          {formatCompactNumber(todayStats.requests, { allowBillions: false })} req · {formatCompactNumber(todayStats.tokens)} ·{' '}
          <span title={t('usage.accountBilled')}>A ${todayStats.cost.toFixed(2)}</span>
          {todayStats.user_cost != null && <span title={t('usage.userBilled')}> · U ${todayStats.user_cost.toFixed(2)}</span>}
        </div>}
        {antigravityTierLabel && <div className="mb-1 flex items-center gap-1">
          <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${antigravityTierClass}`}>{antigravityTierLabel}</span>
          {hasIneligibleTiers && <HelpTooltip widthClass="w-80" triggerContent={infoIcon('M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z', 'h-3.5 w-3.5 text-red-500')}>{t('admin.accounts.ineligibleWarning')}</HelpTooltip>}
        </div>}
        {isForbidden ? <div className="space-y-1">
          <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${forbiddenBadgeClass}`}>{forbiddenLabel}</span>
          {validationURL && <div className="flex items-center gap-1">
            <a href={validationURL} target="_blank" rel="noopener noreferrer" className="text-[10px] text-blue-600 hover:text-blue-800 hover:underline dark:text-blue-400 dark:hover:text-blue-300" title={t('admin.accounts.openVerification')}>{t('admin.accounts.openVerification')}</a>
            <button type="button" className="text-[10px] hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted" title={t('admin.accounts.copyLink')} onClick={() => void copyValidationURL()}>{linkCopied ? t('admin.accounts.linkCopied') : t('admin.accounts.copyLink')}</button>
          </div>}
        </div> : needsReauth ? <div className="space-y-1">
          <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-orange-100/[0.15] text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">{t('admin.accounts.needsReauth')}</span>
        </div> : usageInfo?.error ? <div className="space-y-1">
          <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{usageErrorLabel}</span>
        </div> : loading ? <div className="space-y-1.5">{SKELETON_ROW}</div>
        : error ? <div className="text-xs text-red-500">{error}</div>
        : antigravityQuotaGroupBars.length > 0 ? <div className="space-y-1">
          {antigravityQuotaGroupBars.map(bar => <UsageProgressBar key={bar.key} label={bar.label} title={bar.title} utilization={bar.utilization} resetsAt={bar.resetsAt} color={bar.color} />)}
          {aiCreditsDisplay && <div className="mt-1 text-[10px] text-gray-500 dark:text-gray-400">💳 {t('admin.accounts.aiCreditsBalance')}: {aiCreditsDisplay}</div>}
        </div> : hasAntigravityQuotaFromAPI ? <div className="space-y-1">
          {bars3.map(bar => bar.v !== null && <UsageProgressBar key={bar.label} label={bar.label} utilization={bar.v.utilization} resetsAt={bar.v.resetTime} color={bar.color} />)}
          {aiCreditsDisplay && <div className="mt-1 text-[10px] surface-muted">💳 {t('admin.accounts.aiCreditsBalance')}: {aiCreditsDisplay}</div>}
        </div> : aiCreditsDisplay ? <div className="text-[10px] surface-muted">💳 {t('admin.accounts.aiCreditsBalance')}: {aiCreditsDisplay}</div>
        : <div className="text-xs surface-muted">-</div>}
        {!loading && <div className="mt-1">{activeQueryButton(activeQueryLoading, activeQueryLoading, 'antigravity-active-query')}</div>}
      </>)
    }
    // Grok OAuth
    if (account.platform === 'grok' && account.type === 'oauth') return root(
      loading ? <div className="space-y-1.5">{SKELETON_ROW}</div>
      : error ? <div className="text-xs text-red-500">{error}</div>
      : needsReauth ? <div className="space-y-1"><span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-orange-100/[0.15] text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">{t('admin.accounts.needsReauth')}</span></div>
      : isForbidden ? <div className="space-y-1"><span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-red-100/[0.15] text-red-700 dark:bg-red-900/40 dark:text-red-300">{usageInfo?.grok_entitlement_status || t('admin.accounts.forbidden')}</span></div>
      : usageInfo ? <div className="space-y-1">
        {grokIsFree ? <>
          {grokFreeTokenBar ? <UsageProgressBar label="24h" title={t('admin.accounts.usageWindow.grokFreeQuota24hHint', { limit: formatCompactNumber(grokFreeTokenBar.limit) })} utilization={grokFreeTokenBar.utilization} windowStats={grokFreeQuotaUsage} showNowWhenIdle color="emerald" />
            : grokQuotaUnknown ? <div className="text-[10px] surface-muted">{grokQuotaUnknownLabel}</div> : null}
        </> : <>
          {grokWeeklyBillingBar && <UsageProgressBar label="7d" utilization={grokWeeklyBillingBar.utilization} resetsAt={grokWeeklyBillingBar.resetsAt} windowStats={grokWeeklyBillingBar.windowStats} showNowWhenIdle color="indigo" />}
          {grokMonthlyBillingBar && <UsageProgressBar label="30d" utilization={grokMonthlyBillingBar.utilization} resetsAt={grokMonthlyBillingBar.resetsAt} windowStats={grokMonthlyBillingBar.windowStats} showNowWhenIdle color="indigo" />}
          {grokHeaderQuotaBars.length > 0 && <div className="space-y-1">
            <div className="text-[10px] surface-muted">{t('admin.accounts.usageWindow.grokHeaderQuota')}</div>
            {grokHeaderQuotaBars.map(bar => <div key={bar.key} title={bar.title}>
              <UsageProgressBar label={bar.label} utilization={bar.utilization} resetsAt={bar.resetsAt} remainingCapacity color="emerald" />
              <div className="text-[10px] surface-muted">{formatCompactNumber(bar.remaining)} / {formatCompactNumber(bar.limit)}</div>
            </div>)}
          </div>}
          {grokPrepaidMoneyLine && <div className="flex flex-wrap items-center gap-1 text-[10px] surface-muted">
            {grokPrepaidMoneyLine.showPrepaid && <span className="rounded bg-emerald-50/[0.15] px-1 py-0.5 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" title={t('admin.accounts.usageWindow.grokPrepaid')}>{t('admin.accounts.usageWindow.grokPrepaid')} ${grokPrepaidMoneyLine.prepaid}</span>}
            {grokPrepaidMoneyLine.showUsedLimit && <span title={t('admin.accounts.usageWindow.grokMonthlyLimit')}>{t('admin.accounts.usageWindow.grokUsed')} {grokPrepaidMoneyLine.used}/{grokPrepaidMoneyLine.limit}</span>}
          </div>}
          {grokQuotaUnknown && <div className="text-[10px] surface-muted">{grokQuotaUnknownLabel}</div>}
        </>}
        {usageInfo.error && <div className="truncate text-xs text-amber-600 dark:text-amber-400 max-w-[200px]" title={usageInfo.error}>{usageErrorLabel}</div>}
        {grokRetryAfterLabel && <div className="text-[10px] text-amber-600 dark:text-amber-400">{t('admin.accounts.usageWindow.grokRetryAfter', { time: grokRetryAfterLabel })}</div>}
        <GrokQuotaProbeCell account={account} compact onProbed={handleGrokProbed} />
      </div> : <div className="space-y-1"><div className="text-xs surface-muted">-</div><GrokQuotaProbeCell account={account} compact onProbed={handleGrokProbed} /></div>
    )
    // Multi-protocol API-key providers
    if (isMultiProtocolApiKeyPlatform(account.platform)) return root(
      account.ollama_cloud_usage?.eligible ? <OllamaCloudUsageCell account={account} onUpdated={handleOllamaUpdated} />
      : account.platform === 'stepfun' && account.type === 'apikey' ? <div className="space-y-1">
        {cnQuotaVisible ? <CNProviderQuotaCell account={account} /> : <div className="text-xs surface-muted">{t(stepFunAPIKeyUsageAvailable(account) ? 'admin.accounts.cnProviders.stepfun.usageNotConfigured' : 'admin.accounts.cnProviders.stepfun.apiKeyUsageUnsupported')}</div>}
        {hasApiKeyQuota && <>
          <div className="text-xs surface-muted">{t('admin.accounts.cnProviders.stepfun.localQuota')}</div>
          {localQuotaBars.map(bar => <UsageProgressBar key={bar.label} label={bar.label} utilization={bar.utilization} resetsAt={bar.resetsAt} color={bar.color} />)}
        </>}
      </div> : <div className="space-y-1">
        {!cnQuotaVisible && !cnBalanceVisible && !zhipuStartPlanVisible && <div className="text-xs surface-muted" title={t('admin.accounts.cnProviders.noBalanceEndpoint')}>-</div>}
        <CNProviderQuotaCell account={account} />
        <CNProviderBalanceCell account={account} />
        <ZhipuStartPlanCell account={account} />
      </div>
    )
    // Gemini
    if (account.platform === 'gemini') return root(<>
      {geminiAuthTypeLabel && <div className="mb-1 flex items-center gap-1">
        <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${geminiTierClass}`}>{geminiAuthTypeLabel}</span>
        {!isGeminiVertex && <HelpTooltip widthClass="w-80" triggerContent={infoIcon('M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-3a1 1 0 00-.867.5 1 1 0 11-1.731-1A3 3 0 0113 8a3.001 3.001 0 01-2 2.83V11a1 1 0 11-2 0v-1a1 1 0 011-1 1 1 0 100-2zm0 8a1 1 0 100-2 1 1 0 000 2z', 'h-3.5 w-3.5 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300')}>
          <div className="font-semibold mb-1">{t('admin.accounts.gemini.quotaPolicy.title')}</div>
          <div className="mb-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.note')}</div>
          <div className="space-y-1">
            <div><strong>{geminiQuotaPolicyChannel}:</strong></div>
            <div className="pl-2">• {geminiQuotaPolicyLimits}</div>
            <div className="mt-2"><a href={geminiQuotaPolicyDocsUrl} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300 underline">{t('admin.accounts.gemini.quotaPolicy.columns.docs')} →</a></div>
          </div>
        </HelpTooltip>}
      </div>}
      <div className="space-y-1">
        {isGeminiVertex && todayStats ? <TodayStatsRow stats={todayStats} /> : isGeminiVertex && todayStatsLoading ? TodayStatsSkeleton : null}
        {isGeminiVertex && <>
          {quotaDailyBar && <UsageProgressBar label="1d" utilization={quotaDailyBar.utilization} resetsAt={quotaDailyBar.resetsAt} color="indigo" />}
          {quotaWeeklyBar && <UsageProgressBar label="7d" utilization={quotaWeeklyBar.utilization} resetsAt={quotaWeeklyBar.resetsAt} color="emerald" />}
          {quotaTotalBar && <UsageProgressBar label="total" utilization={quotaTotalBar.utilization} color="purple" />}
        </>}
        {loading && !usageInfo ? <div className="space-y-1">{SKELETON_ROW}</div>
          : error ? <div className="text-xs text-red-500">{error}</div>
          : geminiUsageAvailable ? <div className="space-y-1">
            {geminiUsageBars.map(bar => <UsageProgressBar key={bar.key} label={bar.label} utilization={bar.utilization} resetsAt={bar.resetsAt} windowStats={bar.windowStats} color={bar.color} />)}
            <p className="mt-1 text-[9px] leading-tight italic surface-muted">* {t('admin.accounts.gemini.quotaPolicy.simulatedNote') || 'Simulated quota'}</p>
          </div> : !isGeminiVertex ? <div className="text-xs surface-muted">{t('admin.accounts.gemini.rateLimit.unlimited')}</div> : null}
      </div>
    </>)
    return root(<div className="text-xs surface-muted">-</div>)
  }

  // Non-OAuth/Setup-Token accounts
  return <div ref={rootRef}>
    {account.platform === 'gemini' && !isGeminiThirdPartyApiKey ? <AccountQuotaInfo account={account} /> : <div className="space-y-1">
      {account.ollama_cloud_usage && <OllamaCloudUsageCell account={account} onUpdated={handleOllamaUpdated} />}
      {todayStats ? <TodayStatsRow stats={todayStats} /> : todayStatsLoading ? TodayStatsSkeleton : null}
      {localQuotaBars.map(bar => <UsageProgressBar key={bar.label} label={bar.label} utilization={bar.utilization} resetsAt={bar.resetsAt} color={bar.color} />)}
      {!todayStats && !todayStatsLoading && !hasApiKeyQuota && !account.ollama_cloud_usage?.eligible && <div className="text-xs surface-muted">-</div>}
    </div>}
  </div>
}
