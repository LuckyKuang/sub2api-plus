import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import cnProvidersAPI, { type CNProviderBalanceEntry, type CNProviderBalanceResult } from '@/api/admin/cnProviders'
import type { Account } from '@/types'
import { platformTextClass } from '@/utils/platformColors'
import { cnBalanceCellVisible } from './credentialsBuilder'

const formatEntry = (entry: CNProviderBalanceEntry): string => `${entry.currency || '¥'} ${entry.balance >= 100 ? entry.balance.toFixed(0) : entry.balance.toFixed(2)}`
const readEntries = (value: unknown, finiteOnly = false): CNProviderBalanceEntry[] => {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): CNProviderBalanceEntry[] => {
    if (!item || typeof item !== 'object') return []
    const { currency, balance } = item as Record<string, unknown>
    if (typeof currency !== 'string' || typeof balance !== 'number' || (finiteOnly && !Number.isFinite(balance))) return []
    return [{ currency, balance }]
  })
}

/** Port of components/account/CNProviderBalanceCell.vue. */
export function CNProviderBalanceCell({ account }: { account: Account }) {
  const { t } = useTranslation()
  const visible = cnBalanceCellVisible(account)
  const nativeDeepSeek = account.platform === 'deepseek' && account.type === 'oauth'
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<CNProviderBalanceResult | null>(null)
  useEffect(() => { setData(null); setError(null); setLoading(false) }, [account.id])
  if (!visible) return null
  const extraKey = (suffix: string) => `${account.platform}_${suffix}`
  const snapshotBalance = typeof account.extra?.[extraKey('balance')] === 'number' ? account.extra![extraKey('balance')] as number : null
  const snapshotCurrency = typeof account.extra?.[extraKey('balance_currency')] === 'string' ? account.extra![extraKey('balance_currency')] as string : ''
  const snapshotBalances = readEntries(account.extra?.[extraKey('balances')])
  const snapshotBonusBalances = readEntries(account.extra?.[extraKey('bonus_balances')], true)
  const balanceLow = account.extra?.[extraKey('balance_low')] === true
  const currentEntries: CNProviderBalanceEntry[] = (() => {
    if (data && data.success) {
      if (data.balances && data.balances.length > 0) return data.balances
      return [{ currency: data.currency || '', balance: data.balance }]
    }
    if (snapshotBalances.length > 0) return snapshotBalances
    if (snapshotBalance != null) return [{ currency: snapshotCurrency, balance: snapshotBalance }]
    return []
  })()
  const currentBonusEntries: CNProviderBalanceEntry[] = !nativeDeepSeek ? [] : data?.success ? data.bonus_balances ?? [] : snapshotBonusBalances
  const balanceLabel = (() => {
    if (currentEntries.length === 0) return t('admin.accounts.cnProviders.balance')
    const label = currentEntries.map(formatEntry).join(' · ')
    return nativeDeepSeek ? `${t('admin.accounts.cnProviders.normalBalance')}: ${label}` : label
  })()
  const bonusBalanceLabel = currentBonusEntries.map(formatEntry).join(' · ')
  const extractErrorMessage = (e: unknown): string => {
    const err = e as { message?: string; reason?: string; response?: { data?: { message?: string; error?: string } } }
    return err?.message || err?.reason || err?.response?.data?.message || err?.response?.data?.error || t('common.error')
  }
  const truncatedError = !error ? '' : error.length > 80 ? `${error.slice(0, 80)}...` : error
  const handleProbe = async () => {
    if (loading) return
    setLoading(true)
    setError(null)
    try {
      const result = await cnProvidersAPI.queryBalance(account.id)
      if (result.success) setData(result)
      else setError(result.error || t('common.error'))
    } catch (e) {
      setError(extractErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }
  return <div className="space-y-1">
    <div className="flex flex-wrap items-center gap-1.5">
      <span data-test="cn-provider-balance-value" className={`text-[10px] font-medium leading-4 ${platformTextClass(account.platform)}`} title={t('admin.accounts.cnProviders.balanceProbeTooltip')}>{balanceLabel}</span>
      {balanceLow && <span className="inline-flex items-center rounded bg-red-100/[0.15] px-1 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-900/30 dark:text-red-300">{t('admin.accounts.cnProviders.balanceLow')}</span>}
    </div>
    {currentBonusEntries.length > 0 && <div className={`text-[10px] font-medium leading-4 ${platformTextClass(account.platform)}`}>
      <span data-test="cn-provider-bonus-balance-value">{t('admin.accounts.cnProviders.bonusBalance')}: {bonusBalanceLabel}</span>
    </div>}
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" data-test="cn-provider-balance-probe" disabled={loading} title={t('admin.accounts.cnProviders.balanceProbeTooltip')} onClick={() => void handleProbe()}
        className="inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium leading-4 text-blue-600 transition-colors hover:bg-blue-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-900/30 surface-control">
        <svg className={`h-2.5 w-2.5${loading ? ' animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
        {t('admin.accounts.cnProviders.probe')}
      </button>
    </div>
    {error && <div className="truncate text-[10px] text-red-600 dark:text-red-400" title={error}>{truncatedError}</div>}
  </div>
}
export default CNProviderBalanceCell
