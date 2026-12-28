import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import grokAPI, { type GrokQuotaProbeResult } from '@/api/admin/grok'
import type { Account } from '@/types'

/** Port of components/account/GrokQuotaProbeCell.vue. */
export function GrokQuotaProbeCell({ account, compact = false, onProbed }: { account: Account; compact?: boolean; onProbed?: (result: GrokQuotaProbeResult) => void }) {
  const { t } = useTranslation()
  const visible = account.platform === 'grok' && account.type === 'oauth'
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<GrokQuotaProbeResult | null>(null)
  const loadingRef = useRef(false)
  useEffect(() => { setData(null); setError(null); setLoading(false); loadingRef.current = false }, [account.id])
  if (!visible) return null
  const extractErrorMessage = (e: unknown): string => {
    const err = e as { message?: string; reason?: string; response?: { data?: { message?: string; error?: string } } }
    return err?.message || err?.reason || err?.response?.data?.message || err?.response?.data?.error || t('common.error')
  }
  const summary = (() => {
    if (compact || !data) return ''
    const billing = data.billing
    if (billing?.period_type?.toLowerCase() === 'weekly' && billing.usage_percent != null) {
      return t('admin.accounts.usageWindow.grokWeeklyUsage', { percent: Math.round(Math.min(100, Math.max(0, billing.usage_percent))) })
    }
    return ''
  })()
  const truncatedError = !error ? '' : error.length > 80 ? `${error.slice(0, 80)}...` : error
  const handleProbe = async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    setError(null)
    try {
      const result = await grokAPI.queryQuota(account.id)
      setData(result)
      setError(result.probe_error || null)
      onProbed?.(result)
    } catch (e) {
      setError(extractErrorMessage(e))
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }
  return <div className="space-y-1">
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" disabled={loading} title={t('admin.accounts.usageWindow.grokProbeTooltip')} onClick={() => void handleProbe()}
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-cyan-700 transition-colors hover:bg-cyan-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-cyan-300 dark:hover:bg-cyan-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${loading ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
        {t('admin.accounts.usageWindow.grokProbe')}
      </button>
    </div>
    {!compact && summary && <div className="text-[10px] surface-muted">{summary}</div>}
    {error && <div className="truncate text-[10px] text-red-600 dark:text-red-400" title={error}>{truncatedError}</div>}
  </div>
}
export default GrokQuotaProbeCell
