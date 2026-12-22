import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { getClaudeResetCredits, redeemClaudeResetCredit, type ClaudeResetCredits, type ClaudeResetOutcome } from '@/api/admin/claudeResetCredits'
import type { Account } from '@/types'
import { ConfirmDialog } from '@/components/common/overlay'
import { useAssistance } from '@/features/admin/hooks'

const preClaimRefusals = new Set(['CLAUDE_RESET_BUSY', 'CLAUDE_RESET_NOT_AVAILABLE', 'CLAUDE_RESET_UNRESOLVED', 'CLAUDE_RESET_UPSTREAM_UNAVAILABLE'])
const windowKeys: Record<string, string> = { five_hour: 'fiveHour', seven_day: 'sevenDay', seven_day_overage_included: 'sevenDayOverage' }

const formatTime = (value: string, style: 'short' | 'full'): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const options: Intl.DateTimeFormatOptions = { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }
  if (style === 'full') options.year = 'numeric'
  return new Intl.DateTimeFormat(undefined, options).format(date)
}
const expiryMs = (value?: string): number => {
  const ms = value ? new Date(value).getTime() : NaN
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms
}

/** Port of components/account/ClaudeResetCreditsCell.vue (`#pre-actions` slot -> `preActions`). */
export function ClaudeResetCreditsCell({ account, onRedeemed, preActions, className }: {
  account: Account
  onRedeemed?: (outcome: ClaudeResetOutcome) => void
  preActions?: ReactNode
  className?: string
}) {
  const { t } = useTranslation()
  const { readOnly } = useAssistance()
  const [status, setStatus] = useState<ClaudeResetCredits | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [redeeming, setRedeeming] = useState(false)
  const [showRedeemConfirm, setShowRedeemConfirm] = useState(false)
  const [redeemFeedback, setRedeemFeedback] = useState<{ kind: 'success' | 'warning' | 'error'; text: string } | null>(null)
  // One key per operator confirmation; it survives a failed request so retrying replays server-side.
  const pendingKey = useRef<string | null>(null)
  const generation = useRef(0)
  const mounted = useRef(true)
  const visible = account.platform === 'anthropic' && account.type === 'oauth'

  useEffect(() => {
    mounted.current = true
    generation.current += 1
    setStatus(null); setLoading(false); setError(false); setRedeeming(false); setShowRedeemConfirm(false); setRedeemFeedback(null)
    pendingKey.current = null
    return () => { mounted.current = false; generation.current += 1 }
  }, [account.id, account.platform, account.type])

  const windowLabels = (windows?: string[]): string => (windows ?? []).map(w => windowKeys[w] ? t(`admin.accounts.claudeResetCredits.windows.${windowKeys[w]}`) : w).join(', ')
  const credits = status?.credits ?? []
  const totalResets = credits.reduce((sum, c) => sum + c.resets_left, 0)
  const primaryCredit = credits.find(c => c.redeemable) ?? [...credits].sort((a, b) => expiryMs(a.expires_at) - expiryMs(b.expires_at))[0] ?? null
  const cooldownActive = !!status?.cooldown_until && new Date(status.cooldown_until).getTime() > Date.now()
  const creditTitle = (() => {
    if (!primaryCredit) return ''
    const lines = [primaryCredit.label]
    if (primaryCredit.expires_at) lines.push(t('admin.accounts.claudeResetCredits.expiresAtFull', { time: formatTime(primaryCredit.expires_at, 'full') }))
    if (primaryCredit.clears.length) lines.push(t('admin.accounts.claudeResetCredits.clears', { windows: windowLabels(primaryCredit.clears) }))
    if (primaryCredit.use_requires_limit) lines.push(t('admin.accounts.claudeResetCredits.requiresLimit'))
    return lines.join('\n')
  })()
  const countButtonTitle = !status ? t('admin.accounts.claudeResetCredits.countTooltipLoad')
    : [t('admin.accounts.claudeResetCredits.countTooltipRefresh'), t('admin.accounts.claudeResetCredits.fetched', { time: formatTime(status.fetched_at, 'full') })].join('\n')
  const canRedeem = (status?.available_count ?? 0) > 0
  const redeemButtonTitle = !status ? t('admin.accounts.claudeResetCredits.resetTooltipNeedQuery') : !canRedeem ? t('admin.accounts.claudeResetCredits.resetTooltipNone') : t('admin.accounts.claudeResetCredits.resetTooltipReady')
  const confirmMessage = (() => {
    const next = status?.credits.find(c => c.redeemable)
    return t('admin.accounts.claudeResetCredits.confirmMessage', { windows: windowLabels(next?.clears) || '—', count: Math.max(totalResets - 1, 0) })
  })()
  const feedbackClass = redeemFeedback?.kind === 'success' ? 'text-emerald-600 dark:text-emerald-400' : redeemFeedback?.kind === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'

  const outcomeFeedback = (result: ClaudeResetOutcome): { kind: 'success' | 'warning' | 'error'; text: string } => {
    const key = 'admin.accounts.claudeResetCredits.outcome'
    switch (result.outcome) {
      case 'reset': return { kind: 'success', text: t(`${key}.reset`, { windows: windowLabels(result.cleared) || '—' }) }
      case 'already_used': return { kind: 'warning', text: t(`${key}.alreadyUsed`) }
      case 'cooldown': return { kind: 'warning', text: result.cooldown_until ? t(`${key}.cooldownUntil`, { time: formatTime(result.cooldown_until, 'short') }) : t(`${key}.cooldown`) }
      case 'not_limited': return { kind: 'warning', text: t(`${key}.notLimited`) }
      case 'ineligible': return { kind: 'error', text: t(`${key}.ineligible`) }
      default:
        if (result.reason === 'upstream_unavailable') return { kind: 'warning', text: t(`${key}.unavailable`) }
        return { kind: 'warning', text: t(`${key}.unknown`) }
    }
  }
  const errorText = (e: unknown): string => {
    const err = e as { reason?: string; message?: string }
    switch (err?.reason) {
      case 'CLAUDE_RESET_UNRESOLVED': return t('admin.accounts.claudeResetCredits.outcome.unknown')
      case 'CLAUDE_RESET_BUSY': return t('admin.accounts.claudeResetCredits.outcome.busy')
      case 'CLAUDE_RESET_NOT_AVAILABLE': return t('admin.accounts.claudeResetCredits.outcome.notAvailable')
      case 'CLAUDE_RESET_UPSTREAM_UNAVAILABLE': return t('admin.accounts.claudeResetCredits.outcome.unavailable')
      case 'IDEMPOTENCY_IN_PROGRESS': return t('admin.accounts.claudeResetCredits.outcome.inProgress')
      case 'IDEMPOTENCY_RETRY_BACKOFF': return t('admin.accounts.claudeResetCredits.outcome.retryBackoff')
      default: return err?.message || t('admin.accounts.claudeResetCredits.outcome.failed')
    }
  }

  const refresh = async () => {
    if (loading || redeeming || readOnly) return
    const current = ++generation.current
    setLoading(true); setError(false)
    try {
      const result = await getClaudeResetCredits(account.id)
      if (mounted.current && current === generation.current) setStatus(result)
    } catch {
      if (mounted.current && current === generation.current) { setError(true); setStatus(null) }
    } finally {
      if (mounted.current && current === generation.current) setLoading(false)
    }
  }
  const confirmRedeem = async () => {
    setShowRedeemConfirm(false)
    if (redeeming || loading || !canRedeem || readOnly) return
    const accountID = account.id
    const current = generation.current
    pendingKey.current ??= `claude-reset-${accountID}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
    setRedeeming(true); setRedeemFeedback(null)
    try {
      const result = await redeemClaudeResetCredit(accountID, pendingKey.current)
      if (current !== generation.current) return
      pendingKey.current = null
      setRedeemFeedback(outcomeFeedback(result))
      setStatus(null)
      setRedeeming(false)
      onRedeemed?.(result)
      if (result.outcome !== 'unknown') await refresh()
    } catch (e) {
      if (current !== generation.current) return
      if (preClaimRefusals.has((e as { reason?: string })?.reason ?? '')) { pendingKey.current = null; setStatus(null) }
      setRedeemFeedback({ kind: 'error', text: errorText(e) })
    } finally {
      if (mounted.current && current === generation.current) setRedeeming(false)
    }
  }

  return <div className={`space-y-1${className ? ` ${className}` : ''}`}>
    <div className="flex flex-wrap items-center gap-1.5">
      {preActions}
      {visible && <button type="button" data-testid="claude-reset-count" disabled={loading || redeeming || readOnly} title={countButtonTitle} onClick={() => void refresh()}
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-blue-600 transition-colors hover:bg-blue-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${loading ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
        {t('admin.accounts.claudeResetCredits.count')}{status && <span className="ml-0.5 tabular-nums">{totalResets}</span>}
      </button>}
      {visible && <button type="button" data-testid="claude-reset-redeem" disabled={redeeming || loading || !canRedeem || readOnly} title={redeemButtonTitle}
        onClick={() => { if (!redeeming && !loading && canRedeem) setShowRedeemConfirm(true) }}
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-orange-600 transition-colors hover:bg-orange-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-orange-400 dark:hover:bg-orange-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${redeeming ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 12a8 8 0 11-2.343-5.657L20 8m0 0V4m0 4h-4" /></svg>
        {t('admin.accounts.claudeResetCredits.reset')}
      </button>}
    </div>
    {visible && status && (primaryCredit || !status.eligible || cooldownActive) && <div className="flex flex-wrap items-center gap-1">
      {primaryCredit?.expires_at && <span data-testid="claude-reset-expiry" title={creditTitle} className="inline-flex max-w-full items-center rounded surface-inset px-1.5 py-0.5 text-[10px] leading-4 tabular-nums surface-muted">
        {t('admin.accounts.claudeResetCredits.expiresAt', { time: formatTime(primaryCredit.expires_at, 'short') })}
      </span>}
      {status.eligible && totalResets > 0 && status.available_count === 0 && <span data-testid="claude-reset-not-usable" className="text-[10px] surface-muted">{t('admin.accounts.claudeResetCredits.notUsableNow')}</span>}
      {!status.eligible && <span className="text-[10px] text-amber-600 dark:text-amber-400">{t('admin.accounts.claudeResetCredits.ineligible')}</span>}
      {cooldownActive && <span data-testid="claude-reset-cooldown" className="text-[10px] text-amber-600 dark:text-amber-400">{t('admin.accounts.claudeResetCredits.cooldown', { time: formatTime(status.cooldown_until!, 'short') })}</span>}
    </div>}
    {visible && error && <div role="alert" className="text-[10px] text-red-600 dark:text-red-400">{t('admin.accounts.claudeResetCredits.error')}</div>}
    {visible && redeemFeedback && <div data-testid="claude-reset-feedback" role={redeemFeedback.kind === 'success' ? 'status' : 'alert'} className={`text-[10px] ${feedbackClass}`} title={redeemFeedback.text}>{redeemFeedback.text}</div>}
    {visible && <ConfirmDialog open={showRedeemConfirm} title={t('admin.accounts.claudeResetCredits.confirmTitle')} message={confirmMessage}
      confirmText={t('admin.accounts.claudeResetCredits.reset')} cancelText={t('common.cancel')} danger onConfirm={() => void confirmRedeem()} onClose={() => setShowRedeemConfirm(false)} />}
  </div>
}
export default ClaudeResetCreditsCell
