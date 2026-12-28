import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import accountsAPI from '@/api/admin/accounts'
import type { Account, OllamaCloudUsageState } from '@/types'
import { UsageProgressBar } from './UsageProgressBar'

/** Port of components/account/OllamaCloudUsageCell.vue. */
export function OllamaCloudUsageCell({ account, onUpdated }: { account: Account; onUpdated?: (state: OllamaCloudUsageState) => void }) {
  const { t } = useTranslation()
  const [state, setState] = useState(account.ollama_cloud_usage)
  const [refreshing, setRefreshing] = useState(false)
  useEffect(() => { setState(account.ollama_cloud_usage) }, [account.ollama_cloud_usage])
  const snapshot = state?.snapshot
  const isCredits = state?.mode === 'ollama_credits'
  const balanceNumber = ((): number | null => {
    const raw = snapshot?.data?.balance
    if (!raw) return null
    let s = raw.trim()
    let sign = 1
    if (s.startsWith('-')) { sign = -1; s = s.slice(1).trim() } else if (s.startsWith('+')) s = s.slice(1).trim()
    s = s.replace(/^USD\s*/i, '').replace(/^\$\s*/, '').replace(/,/g, '').trim()
    if (!/^\d+(?:\.\d+)?$/.test(s)) return null
    const parsed = sign * Number.parseFloat(s)
    return Number.isFinite(parsed) ? parsed : null
  })()
  const pool = state?.monthly_credit_usd
  const creditsPoolUtilization = !isCredits || typeof pool !== 'number' || !Number.isFinite(pool) || pool <= 0 || balanceNumber === null ? null
    : Math.min(Math.max(((pool - balanceNumber) / pool) * 100, 0), 100)
  const balanceText = snapshot?.data?.balance ?? ''
  const balanceLabel = (() => {
    const prefix = `${t('admin.accounts.ollamaCloud.balance')}: ${balanceText}`
    return isCredits && pool && pool > 0 ? `${prefix} / $${pool}` : prefix
  })()
  const eligibleReasonLabel = state?.eligible_reason ? t(`admin.accounts.ollamaCloud.eligibleReason.${state.eligible_reason}`) : ''
  const snapshotTimeLabel = (() => {
    const raw = snapshot?.fetched_at
    if (!raw) return ''
    const date = new Date(raw)
    return `${t('admin.accounts.ollamaCloud.updatedAt')}: ${Number.isNaN(date.getTime()) ? raw : date.toLocaleString()}`
  })()
  const refreshUsage = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      const next = await accountsAPI.refreshOllamaCloudUsage(account.id)
      setState(next)
      onUpdated?.(next)
    } catch (error) {
      console.error('Failed to refresh Ollama Cloud usage:', error)
    } finally { setRefreshing(false) }
  }
  if (state?.eligible) return <div className="min-w-0 max-w-full space-y-1" data-testid="ollama-cloud-usage-cell">
    {!isCredits && <>
      {snapshot?.data?.five_hour && <UsageProgressBar label="5h" utilization={snapshot.data.five_hour.used_percent} resetsAt={snapshot.data.five_hour.reset_at} color="indigo" data-testid="ollama-cloud-five-hour" />}
      {snapshot?.data?.seven_day && <UsageProgressBar label="7d" utilization={snapshot.data.seven_day.used_percent} resetsAt={snapshot.data.seven_day.reset_at} color="emerald" data-testid="ollama-cloud-seven-day" />}
    </>}
    {creditsPoolUtilization !== null && <UsageProgressBar label={t('admin.accounts.ollamaCloud.monthlyPoolShort')} utilization={creditsPoolUtilization} color="amber" data-testid="ollama-cloud-monthly-pool" />}
    {balanceText && <div className="truncate text-[10px] text-gray-500 dark:text-gray-400" data-testid="ollama-cloud-balance">{balanceLabel}</div>}
    {isCredits && snapshotTimeLabel && <div className="truncate text-[10px] text-gray-400 dark:text-dark-500" data-testid="ollama-cloud-snapshot-time">{snapshotTimeLabel}</div>}
    {state.configured && <div className="flex items-center pt-0.5">
      <button type="button" disabled={refreshing} data-testid="ollama-cloud-usage-query" onClick={() => void refreshUsage()}
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-blue-600 transition-colors hover:bg-blue-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${refreshing ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
        {t('admin.accounts.usageWindow.activeQuery')}
      </button>
    </div>}
  </div>
  if (eligibleReasonLabel) return <span className="inline-block max-w-full truncate text-[10px] text-amber-600 dark:text-amber-400" title={eligibleReasonLabel} data-testid="ollama-cloud-usage-ineligible">{eligibleReasonLabel}</span>
  return <span className="text-sm text-gray-400 dark:text-dark-500">-</span>
}
export default OllamaCloudUsageCell
