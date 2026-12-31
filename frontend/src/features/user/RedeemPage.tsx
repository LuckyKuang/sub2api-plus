import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { redeemAPI, type RedeemHistoryItem } from '@/api/redeem'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { formatDateTime } from '@/utils/format'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { PageHead } from '@/components/layout/PageHead'
import { GroupBalanceList } from '@/components/user/GroupBalanceList'
import { cx } from '@/components/common/primitives'
import { Pagination as ConsolePagination } from '@/components/common/Pagination'
import { useSupportReadonly } from '@/hooks/useSupportReadonly'
import { useViewedUser } from '@/features/user/hooks/useViewedUser'
import { userQueryKey } from './hooks/useUserData'
import './redeem.css'

type Result = Awaited<ReturnType<typeof redeemAPI.redeem>>

const redeemRules = [
  { title: 'redeem.ruleTitles.once', body: 'redeem.codeRule1', icon: 'shield', tone: 'tone-indigo' },
  { title: 'redeem.ruleTitles.benefits', body: 'redeem.codeRule2', icon: 'gift', tone: 'tone-emerald' },
  { title: 'redeem.ruleTitles.support', body: 'redeem.codeRule3', icon: 'chat', tone: 'tone-cyan' },
  { title: 'redeem.ruleTitles.instant', body: 'redeem.codeRule4', icon: 'checkCircle', tone: 'tone-pink' },
] as const

const isBalanceType = (type: string) => type === 'balance' || type === 'admin_balance' || type === 'group_balance'
const isSubscriptionType = (type: string) => type === 'subscription'
const isAdminAdjustment = (type: string) => type === 'admin_balance' || type === 'admin_concurrency'

function Spinner({ className }: { className: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
  </svg>
}

export default function RedeemPage() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const user = useViewedUser()
  const refreshUser = useAuthStore(state => state.refreshUser)
  const showToast = useAppStore(state => state.showToast)
  const formRef = useSupportReadonly<HTMLFormElement>()
  const [code, setCode] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [items, setItems] = useState<RedeemHistoryItem[]>([])
  const [total, setTotal] = useState(0)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const contactInfo = useAppStore(state => state.cachedPublicSettings?.contact_info)
  const viewport = useRef<HTMLDivElement>(null)
  const historyRequest = useRef(0)
  const loadedPage = useRef(1)
  const loadedPageSize = useRef(20)
  const pageRef = useRef(page)
  const pageSizeRef = useRef(pageSize)
  const mounted = useRef(true)
  pageRef.current = page
  pageSizeRef.current = pageSize
  const balances = useQuery({ queryKey: userQueryKey('redeem-group-balances'), queryFn: () => redeemAPI.getGroupBalances() })
  const groupBalances = balances.data ?? []

  const fetchHistory = useCallback(async (nextPage: number, nextSize: number) => {
    const request = ++historyRequest.current
    setLoadingHistory(true)
    try {
      const result = await redeemAPI.getHistory(nextPage, nextSize)
      if (!mounted.current || request !== historyRequest.current) return
      setItems(result.items ?? [])
      setTotal(result.total ?? 0)
      setPage(nextPage)
      setPageSize(nextSize)
      loadedPage.current = nextPage
      loadedPageSize.current = nextSize
      if (viewport.current) viewport.current.scrollTop = 0
    } catch (error) {
      if (!mounted.current || request !== historyRequest.current) return
      setPageSize(loadedPageSize.current)
      setPage(loadedPage.current)
      showToast('error', t('redeem.historyLoadFailed'))
      console.error('Failed to fetch history:', error)
    } finally {
      if (mounted.current && request === historyRequest.current) setLoadingHistory(false)
    }
  }, [showToast, t])

  useEffect(() => {
    mounted.current = true
    void fetchHistory(1, 20)
    return () => { mounted.current = false; historyRequest.current += 1 }
  }, [fetchHistory])

  const redeem = useMutation({
    mutationFn: (value: string) => redeemAPI.redeem(value),
    onSuccess: async data => {
      setResult(data)
      try { await refreshUser() } catch (error) {
        console.error('Failed to refresh user after redeem:', error)
        showToast('warning', t('redeem.userRefreshFailed'))
      }
      if (data.type === 'subscription') {
        try {
          await useSubscriptionStore.getState().fetchActiveSubscriptions(true)
        } catch (error) {
          console.error('Failed to refresh subscriptions after redeem:', error)
          showToast('warning', t('redeem.subscriptionRefreshFailed'))
        }
      }
      setCode('')
      await fetchHistory(1, pageSizeRef.current)
      await client.invalidateQueries({ queryKey: ['user'] })
      showToast('success', t('redeem.codeRedeemSuccess'))
    },
    onError: error => {
      // A network failure or timeout cannot tell us whether the server committed
      // the redemption, so never claim it failed outright.
      if ((error as { status?: number }).status === 0) {
        setErrorMessage(t('redeem.uncertainResult'))
        showToast('warning', t('redeem.uncertainResult'))
      } else {
        setErrorMessage(extractI18nErrorMessage(error, t, 'redeem.errors', t('redeem.failedToRedeem')))
        showToast('error', t('redeem.redeemFailed'))
      }
    },
  })
  const submitting = redeem.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!code.trim()) { showToast('error', t('redeem.pleaseEnterCode')); return }
    setErrorMessage(''); setResult(null)
    redeem.mutate(code.trim())
  }
  const historyTitle = (item: RedeemHistoryItem) => {
    if (item.type === 'balance') return t('redeem.balanceAddedRedeem')
    if (item.type === 'group_balance') return t('redeem.groupBalanceAdded')
    if (item.type === 'admin_balance') return item.value >= 0 ? t('redeem.balanceAddedAdmin') : t('redeem.balanceDeductedAdmin')
    if (item.type === 'concurrency') return t('redeem.concurrencyAddedRedeem')
    if (item.type === 'admin_concurrency') return item.value >= 0 ? t('redeem.concurrencyAddedAdmin') : t('redeem.concurrencyReducedAdmin')
    if (item.type === 'subscription') return t('redeem.subscriptionAssigned')
    return t('common.unknown')
  }
  const historyValue = (item: RedeemHistoryItem) => {
    if (isBalanceType(item.type)) return `${item.value >= 0 ? '+' : ''}$${item.value.toFixed(2)}`
    if (isSubscriptionType(item.type)) {
      const days = item.validity_days || Math.round(item.value)
      const groupName = item.group?.name || ''
      return groupName ? `${days}${t('redeem.days')} - ${groupName}` : `${days}${t('redeem.days')}`
    }
    return `${item.value >= 0 ? '+' : ''}${item.value} ${t('redeem.requests')}`
  }

  return <div className="workspace-page redeem-workspace">
    <PageHead title={t('redeem.title')} description={t('redeem.description')} />
    <div className="redeem-top-row workspace-fixed">
      {/* Current Balance Card */}
      <div className="card redeem-balance-card overflow-hidden card-enter">
        <div className="redeem-balance">
          <div className="redeem-balance-main">
            <div className="redeem-balance-icon bg-linear-to-br from-indigo-500 to-cyan-500 text-white shadow-sm">
              <Icon name="creditCard" size="xl" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium surface-muted">{t('redeem.currentBalance')}</p>
              <p className="mt-1 text-4xl font-bold tabular-nums">
                <NumberFlowValue value={user?.balance ?? 0} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} prefix="$" locales="en-US" />
              </p>
              <p className="mt-2 text-sm tabular-nums surface-muted">{t('redeem.concurrency')}: <NumberFlowValue value={user?.concurrency ?? 0} format={{ maximumFractionDigits: 0 }} locales="en-US" /> {t('redeem.requests')}</p>
            </div>
          </div>
          {groupBalances.length > 0 && <GroupBalanceList balances={groupBalances} className="redeem-group-balances" />}
        </div>
      </div>

      {/* Redeem Form */}
      <div className="card redeem-form-card card-enter">
        <div className="p-6">
          <form ref={formRef} onSubmit={submit} className="space-y-5">
            <div>
              <label htmlFor="code" className="input-label">{t('redeem.redeemCodeLabel')}</label>
              <div className="relative mt-1">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4">
                  <Icon name="gift" size="md" className="text-primary-500" />
                </div>
                <input id="code" value={code} onChange={event => setCode(event.target.value)} type="text" required
                  placeholder={t('redeem.redeemCodePlaceholder')} disabled={submitting} className="input w-full py-3 pl-12 text-lg" />
              </div>
              <p className="input-hint">{t('redeem.redeemCodeHint')}</p>
            </div>
            <button type="submit" disabled={!code.trim() || submitting} className="btn btn-primary w-full py-3">
              {submitting ? <Spinner className="-ml-1 mr-2 h-5 w-5 animate-spin" /> : <Icon name="checkCircle" size="md" className="mr-2" />}
              {submitting ? t('redeem.redeeming') : t('redeem.redeemButton')}
            </button>
          </form>
        </div>
      </div>
    </div>

    {/* Success Message */}
    {result && <div className="card workspace-fixed redeem-feedback tone-emerald card-enter border-emerald-200 bg-emerald-50/[0.15] dark:border-emerald-800/50 dark:bg-emerald-900/20">
      <div className="p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-sm">
            <Icon name="checkCircle" size="md" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{t('redeem.redeemSuccess')}</h3>
            <div className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">
              <p>{result.message}</p>
              <div className="mt-3 space-y-1">
                {result.type === 'balance' ? <p className="font-medium">{t('redeem.added')}: ${result.value.toFixed(2)}</p>
                  : result.type === 'concurrency' ? <p className="font-medium">{t('redeem.added')}: {result.value} {t('redeem.concurrentRequests')}</p>
                  : result.type === 'group_balance' ? <p className="font-medium">
                    {t('redeem.groupBalanceAdded')}: ${result.value.toFixed(2)}
                    {result.group && <span> - {result.group.name}</span>}
                    <span className="block">{t('redeem.balanceExpiresAt')}: {result.balance_expires_at ? formatDateTime(result.balance_expires_at) : t('redeem.permanentBalance')}</span>
                  </p>
                  : result.type === 'subscription' ? <p className="font-medium">
                    {t('redeem.subscriptionAssigned')}
                    {(result as { group_name?: string }).group_name && <span> - {(result as { group_name?: string }).group_name}</span>}
                    {result.validity_days ? <span> ({t('redeem.subscriptionDays', { days: result.validity_days })})</span> : null}
                  </p> : null}
                {result.new_balance !== undefined && <p>{t('redeem.newBalance')}: <span className="font-semibold">${result.new_balance.toFixed(2)}</span></p>}
                {result.new_concurrency !== undefined && <p>{t('redeem.newConcurrency')}: <span className="font-semibold">{result.new_concurrency} {t('redeem.requests')}</span></p>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>}

    {/* Error Message */}
    {errorMessage && <div role="alert" className="card workspace-fixed redeem-feedback tone-rose card-enter border-red-200 bg-red-50/[0.15] dark:border-red-800/50 dark:bg-red-900/20">
      <div className="p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-rose-400 to-rose-600 text-white shadow-sm">
            <Icon name="exclamationCircle" size="md" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-semibold text-red-800 dark:text-red-300">{t('redeem.redeemFailed')}</h3>
            <p className="mt-2 text-sm text-red-700 dark:text-red-400">{errorMessage}</p>
          </div>
        </div>
      </div>
    </div>}

    <section className="workspace-fixed redeem-guidance" aria-label={t('redeem.aboutCodes')}>
      <h3 className="mb-3 text-sm font-semibold">{t('redeem.aboutCodes')}</h3>
      <ul className="redeem-guide-grid">
        {redeemRules.map((rule, index) => <li key={rule.body} className={`card redeem-guide-card card-enter ${rule.tone}`}>
          <div className="redeem-guide-top">
            <span className="redeem-guide-icon"><Icon name={rule.icon} size="md" /></span>
            <span className="redeem-guide-step">{String(index + 1).padStart(2, '0')}</span>
          </div>
          <h4 className="text-sm font-semibold">{t(rule.title)}</h4>
          <p className="text-[13px] leading-relaxed surface-muted">
            {t(rule.body)}
            {index === 2 && contactInfo && <span className="ml-1.5 inline-flex rounded-md surface-inset px-2 py-0.5 text-xs font-medium">{contactInfo}</span>}
          </p>
        </li>)}
      </ul>
    </section>

    {/* Recent Activity */}
    <div className="card workspace-table-card redeem-history-card">
      <div className="section-head">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-linear-to-br from-indigo-500 to-pink-500 text-white shadow-sm"><Icon name="clock" size="sm" /></span>
          <h2 className="card-title">{t('redeem.recentActivity')}</h2>
        </div>
      </div>
      <div ref={viewport} className="redeem-history workspace-table-viewport p-6">
        {loadingHistory ? <div className="flex items-center justify-center py-8">
          <Spinner className="h-6 w-6 animate-spin text-primary-500" />
        </div> : items.length > 0 ? <div className="space-y-3">
          {items.map(item => {
            const balance = isBalanceType(item.type)
            const subscription = isSubscriptionType(item.type)
            const positive = item.value >= 0
            return <div key={item.id} className="surface-subcard flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-4">
                <div className={cx('flex h-10 w-10 items-center justify-center rounded-lg',
                  balance ? positive ? 'bg-emerald-100/[0.15] dark:bg-emerald-900/30' : 'bg-red-100/[0.15] dark:bg-red-900/30'
                    : subscription ? 'bg-purple-100/[0.15] dark:bg-purple-900/30'
                      : positive ? 'bg-blue-100/[0.15] dark:bg-blue-900/30' : 'bg-orange-100/[0.15] dark:bg-orange-900/30')}>
                  {balance ? <Icon name="dollar" size="md" className={positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'} />
                    : subscription ? <Icon name="badge" size="md" className="text-purple-600 dark:text-purple-400" />
                      : <Icon name="bolt" size="md" className={positive ? 'text-blue-600 dark:text-blue-400' : 'text-orange-600 dark:text-orange-400'} />}
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">{historyTitle(item)}</p>
                  <p className="text-xs surface-muted">{formatDateTime(item.used_at)}</p>
                  {item.type === 'group_balance' && <p className="text-xs surface-muted">
                    {item.group && <span> {item.group.name} · </span>}
                    {t('redeem.balanceExpiresAt')}: {item.balance_expires_at ? formatDateTime(item.balance_expires_at) : t('redeem.permanentBalance')}
                  </p>}
                </div>
              </div>
              <div className="text-right">
                <p className={cx('text-sm font-semibold tabular-nums',
                  balance ? positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    : subscription ? 'text-purple-600 dark:text-purple-400'
                      : positive ? 'text-blue-600 dark:text-blue-400' : 'text-orange-600 dark:text-orange-400')}>{historyValue(item)}</p>
                {!isAdminAdjustment(item.type) ? <p className="font-mono text-xs surface-muted">{item.code.slice(0, 8)}...</p>
                  : <p className="text-xs surface-muted">{t('redeem.adminAdjustment')}</p>}
                {item.notes && <p className="mt-1 text-xs italic max-w-[200px] truncate surface-muted" title={item.notes}>{item.notes}</p>}
              </div>
            </div>
          })}
        </div> : <div className="state-card">
          <div className="flex h-16 w-16 items-center justify-center rounded-lg surface-inset">
            <Icon name="clock" size="xl" className="surface-muted" />
          </div>
          <p className="text-sm surface-muted">{t('redeem.historyWillAppear')}</p>
        </div>}
      </div>
    </div>

    <ConsolePagination className="workspace-fixed redeem-history-pagination" total={total} page={page} pageSize={pageSize}
      disabled={loadingHistory || submitting} onPageChange={next => { void fetchHistory(next, pageSizeRef.current) }}
      onPageSizeChange={size => { void fetchHistory(1, size) }} />
  </div>
}
