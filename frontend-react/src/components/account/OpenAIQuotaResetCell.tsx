import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import accountsAPI, { type OpenAIQuotaResetResult, type OpenAIQuotaUsage } from '@/api/admin/accounts'
import type { Account } from '@/types'
import { extractApiErrorCode, extractApiErrorMetadata } from '@/utils/apiError'
import { ConfirmDialog } from '@/components/common/overlay'

type AutoResetCreditState = NonNullable<NonNullable<Account['extra']>['codex_auto_reset_credit_state']>
const validAutoResetStatuses = new Set(['checking', 'available', 'resetting', 'success', 'no_credit', 'failed'])
const keyByStatus: Record<string, string> = { checking: 'checking', available: 'available', resetting: 'resetting', success: 'success', no_credit: 'noCredit', failed: 'failed' }

// Rehydrate from the persisted snapshot; expired credits are dropped and the count clamped.
const readCachedResetCredits = (account: Account): OpenAIQuotaUsage | null => {
  const cached = account.extra?.codex_reset_credit_snapshot
  if (!cached || typeof cached !== 'object' || Array.isArray(cached)) return null
  const { available_count: count, credits: rawCredits } = cached as { available_count?: unknown; credits?: unknown }
  if (typeof count !== 'number' || !Number.isFinite(count)) return null
  const now = Date.now()
  const credits: { expires_at?: string }[] = []
  if (Array.isArray(rawCredits)) {
    for (const credit of rawCredits) {
      if (!credit || typeof credit !== 'object') continue
      const expiresAt = (credit as { expires_at?: unknown }).expires_at
      if (typeof expiresAt !== 'string' || expiresAt.trim() === '') continue
      const expiryTime = new Date(expiresAt).getTime()
      if (!Number.isNaN(expiryTime) && expiryTime <= now) continue
      credits.push({ expires_at: expiresAt })
    }
  }
  const availableCount = Math.min(Math.max(count, 0), credits.length)
  if (count > 0 && availableCount <= 0) return null
  return { fetched_at: 0, rate_limit_reset_credits: { available_count: availableCount, credits } } as unknown as OpenAIQuotaUsage
}
const getExpiryTime = (value: string): number => { const time = new Date(value).getTime(); return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time }
const compareExpiry = (a: string, b: string): number => { const diff = getExpiryTime(a) - getExpiryTime(b); return diff !== 0 ? diff : a.localeCompare(b) }
const formatExpiry = (value: string, style: 'short' | 'full'): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const options: Intl.DateTimeFormatOptions = { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }
  if (style === 'full') options.year = 'numeric'
  return new Intl.DateTimeFormat(undefined, options).format(date)
}

/** Port of components/account/OpenAIQuotaResetCell.vue (`#pre-actions` slot -> `preActions`). */
export function OpenAIQuotaResetCell({ account, onAccountUpdated, onAccountError, preActions, className }: {
  account: Account
  onAccountUpdated?: (account: Account) => void
  onAccountError?: (failure: { id: number; message: string }) => void
  preActions?: ReactNode
  className?: string
}) {
  const { t } = useTranslation()
  const visible = account.platform === 'openai' && account.type === 'oauth'
  const [loading, setLoading] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<OpenAIQuotaUsage | null>(() => readCachedResetCredits(account))
  const [cachedData, setCachedData] = useState<OpenAIQuotaUsage | null>(() => readCachedResetCredits(account))
  const [resetMessage, setResetMessage] = useState<string | null>(null)
  const [resetWarning, setResetWarning] = useState<string | null>(null)
  const [showResetConfirm, setShowResetConfirm] = useState(false)
  const [showResetCreditDetails, setShowResetCreditDetails] = useState(false)
  const accountId = useRef(account.id)
  useEffect(() => {
    if (accountId.current === account.id) return
    accountId.current = account.id
    const cached = readCachedResetCredits(account)
    setCachedData(cached); setData(cached); setError(null); setResetMessage(null); setResetWarning(null)
    setLoading(false); setResetting(false); setShowResetConfirm(false); setShowResetCreditDetails(false)
  }, [account])

  const autoResetState = useMemo<AutoResetCreditState | null>(() => {
    if (account.extra?.auto_reset_credit_enabled !== true) return null
    const state = account.extra?.codex_auto_reset_credit_state
    if (!state || typeof state !== 'object' || !validAutoResetStatuses.has(String(state.status))) return null
    return state
  }, [account.extra])
  const autoResetStateLabel = autoResetState?.status ? t(`admin.accounts.openaiQuotaReset.autoStatus.${keyByStatus[autoResetState.status]}`) : ''
  const autoResetStateClass = (() => {
    switch (autoResetState?.status) {
      case 'available': return 'bg-blue-50/[0.15] text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
      case 'success': return 'bg-emerald-50/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
      case 'no_credit':
      case 'failed': return 'bg-red-50/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
      case 'resetting': return 'bg-orange-50/[0.15] text-orange-700 dark:bg-orange-900/30 dark:text-orange-300'
      default: return 'surface-inset surface-muted'
    }
  })()
  const isShadow = account.parent_account_id != null
  const availableResetCount = data?.rate_limit_reset_credits?.available_count ?? 0
  const resetCreditExpirations = ((data ?? cachedData)?.rate_limit_reset_credits?.credits ?? [])
    .map(credit => credit.expires_at?.trim() ?? '').filter(expiresAt => expiresAt.length > 0).sort(compareExpiry)
  const primaryResetCreditExpiry = resetCreditExpirations[0] ?? ''
  const hiddenResetCreditCount = Math.max(resetCreditExpirations.length - 1, 0)
  const canReset = availableResetCount > 0 && !isShadow
  useEffect(() => { if (hiddenResetCreditCount <= 0) setShowResetCreditDetails(false) }, [hiddenResetCreditCount])
  const resetCreditDetailsTitle = resetCreditExpirations.map(e => formatExpiry(e, 'full')).join('\n')
  const resetCreditDetailsToggleLabel = showResetCreditDetails ? t('admin.accounts.openaiQuotaReset.collapseExpirations') : t('admin.accounts.openaiQuotaReset.expandExpirations', { count: hiddenResetCreditCount })
  const resetButtonTitle = isShadow ? t('admin.accounts.openaiQuotaReset.resetTooltipShadow') : !data ? t('admin.accounts.openaiQuotaReset.resetTooltipNeedQuery') : !canReset ? t('admin.accounts.openaiQuotaReset.resetTooltipNoCredits') : t('admin.accounts.openaiQuotaReset.resetTooltipReady')
  const countButtonTitle = !data ? t('admin.accounts.openaiQuotaReset.countTooltipLoad') : t('admin.accounts.openaiQuotaReset.countTooltipRefresh')
  const truncatedError = !error ? '' : error.length > 80 ? `${error.slice(0, 80)}…` : error
  const extractErrorMessage = (e: unknown): string => {
    const err = e as { message?: string; reason?: string; response?: { data?: { message?: string; error?: string } } }
    return err?.message || err?.reason || err?.response?.data?.message || err?.response?.data?.error || t('common.error')
  }
  const accountIdRef = useRef(account.id)
  useEffect(() => { accountIdRef.current = account.id }, [account.id])
  const handleQuery = async () => {
    if (loading) return
    const accountID = account.id
    setLoading(true); setError(null); setResetMessage(null); setResetWarning(null); setShowResetCreditDetails(false)
    try {
      const result = await accountsAPI.refreshOpenAIQuota(accountID)
      setData(result)
      if (result.cache_persisted) setCachedData(result)
      else setResetWarning(t('admin.accounts.openaiQuotaReset.refreshCachePersistFailed'))
    } catch (e) {
      if (accountIdRef.current !== accountID) return
      const message = extractErrorMessage(e)
      setError(message)
      // Only patch the credential owner after the server confirms the status write.
      const ownerID = account.parent_account_id ?? accountID
      if (extractApiErrorCode(e) === 'OPENAI_QUOTA_UPSTREAM_ERROR' &&
          extractApiErrorMetadata(e)?.account_error_id === String(ownerID)) {
        onAccountError?.({ id: ownerID, message })
        setError(t('admin.accounts.needsReauth'))
      }
    } finally {
      if (accountIdRef.current === accountID) setLoading(false)
    }
  }
  const openResetConfirm = () => {
    if (resetting || loading) return
    if (!canReset) { setError(t('admin.accounts.openaiQuotaReset.noCreditsAvailable')); return }
    setShowResetConfirm(true)
  }
  const confirmReset = async () => {
    setShowResetConfirm(false)
    if (resetting) return
    if (!canReset) { setError(t('admin.accounts.openaiQuotaReset.noCreditsAvailable')); return }
    setResetting(true); setError(null); setResetMessage(null); setResetWarning(null)
    try {
      const result: OpenAIQuotaResetResult = await accountsAPI.resetOpenAIQuota(account.id)
      setShowResetCreditDetails(false)
      if (result.cache_refreshed && result.quota) { setData(result.quota); setCachedData(result.quota) } else setData(null)
      if (result.account) onAccountUpdated?.(result.account)
      if (result.warning_code === 'reset_credit_cache_refresh_failed') setResetWarning(t('admin.accounts.openaiQuotaReset.resetCacheRefreshFailed'))
      else if (result.warning_code === 'account_state_recovery_failed') setResetWarning(t('admin.accounts.openaiQuotaReset.resetAccountRecoveryFailed'))
      else if (result.warning_code === 'account_state_refresh_failed') setResetWarning(t('admin.accounts.openaiQuotaReset.resetAccountRefreshFailed'))
      else setResetMessage(t('admin.accounts.openaiQuotaReset.resetSuccess', { windows: result.windows_reset }))
    } catch (e) {
      setError(extractErrorMessage(e))
    } finally { setResetting(false) }
  }
  if (!visible) return null
  return <div className={`space-y-1${className ? ` ${className}` : ''}`}>
    <div className="flex flex-wrap items-center gap-1.5">
      {preActions}
      <button type="button" disabled={loading || resetting} title={countButtonTitle} onClick={() => void handleQuery()}
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-blue-600 transition-colors hover:bg-blue-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${loading ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
        {t('admin.accounts.openaiQuotaReset.count')}{data && <span> {availableResetCount}</span>}
      </button>
      <button type="button" disabled={resetting || loading || !canReset} title={resetButtonTitle} onClick={openResetConfirm}
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-orange-600 transition-colors hover:bg-orange-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-orange-400 dark:hover:bg-orange-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${resetting ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 12a8 8 0 11-2.343-5.657L20 8m0 0V4m0 4h-4" /></svg>
        {t('admin.accounts.openaiQuotaReset.reset')}
      </button>
    </div>
    {autoResetState && <div className="flex flex-wrap items-center gap-1 text-[10px]" data-testid="auto-reset-credit-state">
      <span className={`inline-flex items-center rounded px-1.5 py-0.5 font-medium ${autoResetStateClass}`}>
        {autoResetStateLabel}{autoResetState.trigger_window && <span className="ml-1 tabular-nums">{autoResetState.trigger_window}</span>}
      </span>
      {autoResetState.checked_at && <span className="surface-muted">{formatExpiry(autoResetState.checked_at, 'short')}</span>}
      {autoResetState.error_code && <span className="max-w-full truncate text-red-600 dark:text-red-400" title={autoResetState.error_code}>{autoResetState.error_code}</span>}
    </div>}
    {primaryResetCreditExpiry && <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        <span className="inline-flex max-w-full items-center rounded surface-inset px-1.5 py-0.5 text-[10px] leading-4 tabular-nums surface-muted" title={t('admin.accounts.openaiQuotaReset.expiresAtFull', { time: formatExpiry(primaryResetCreditExpiry, 'full') })}>
          {t('admin.accounts.openaiQuotaReset.expiresAt', { time: formatExpiry(primaryResetCreditExpiry, 'short') })}
        </span>
        {hiddenResetCreditCount > 0 && <button type="button" data-testid="reset-credit-expiry-toggle" aria-expanded={showResetCreditDetails} aria-label={resetCreditDetailsToggleLabel} title={resetCreditDetailsTitle}
          onClick={() => { if (hiddenResetCreditCount > 0) setShowResetCreditDetails(v => !v) }}
          className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-4 transition-colors hover:surface-hover surface-control surface-muted">+{hiddenResetCreditCount}</button>}
      </div>
      {showResetCreditDetails && resetCreditExpirations.length > 1 && <div data-testid="reset-credit-expiry-details" className="inline-grid max-w-full gap-0.5 rounded border border-[var(--surface-edge)] surface-inset px-1.5 py-1 text-[10px] leading-4 shadow-sm surface-muted">
        <span className="sr-only">{t('admin.accounts.openaiQuotaReset.expirationDetails')}</span>
        {resetCreditExpirations.map((expiresAt, index) => <span key={`${expiresAt}-${index}`} className="flex min-w-0 items-center gap-1 tabular-nums" title={t('admin.accounts.openaiQuotaReset.expiresAtFull', { time: formatExpiry(expiresAt, 'full') })}>
          <span className="h-1 w-1 shrink-0 rounded-full bg-gray-400 dark:bg-dark-500" />
          <span className="truncate">{formatExpiry(expiresAt, 'short')}</span>
        </span>)}
      </div>}
    </div>}
    {error ? <div className="text-[10px] text-red-600 dark:text-red-400" title={error}>{truncatedError}</div>
      : resetWarning ? <div className="text-[10px] text-amber-600 dark:text-amber-400">{resetWarning}</div>
      : resetMessage ? <div className="text-[10px] text-emerald-600 dark:text-emerald-400">{resetMessage}</div> : null}
    <ConfirmDialog open={showResetConfirm} title={t('admin.accounts.openaiQuotaReset.confirmTitle')} message={t('admin.accounts.openaiQuotaReset.confirmMessage', { count: availableResetCount })}
      confirmText={t('admin.accounts.openaiQuotaReset.reset')} cancelText={t('common.cancel')} danger onConfirm={() => void confirmReset()} onClose={() => setShowResetConfirm(false)} />
  </div>
}
export default OpenAIQuotaResetCell
