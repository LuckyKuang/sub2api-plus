import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { userAPI } from '@/api/user'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { formatCurrency, formatDateTime } from '@/utils/format'
import { Icon } from '@/components/common/Icon'
import { ErrorState } from '@/components/common/primitives'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { PageHead } from '@/components/layout/PageHead'
import { Pagination } from '@/components/common/Pagination'
import { useClipboard } from '@/hooks/useClipboard'
import { useSupportReadonly } from '@/hooks/useSupportReadonly'
import { userQueryKey } from './hooks/useUserData'
import './affiliate.css'

const inviteePageSize = 10
const affiliateTips = [
  { title: 'affiliate.tips.shareTitle', body: 'affiliate.tips.line1', icon: 'link', tone: 'tone-indigo' },
  { title: 'affiliate.tips.earnTitle', body: 'affiliate.tips.line2', icon: 'dollar', tone: 'tone-emerald' },
  { title: 'affiliate.tips.transferTitle', body: 'affiliate.tips.line3', icon: 'arrowRight', tone: 'tone-amber' },
  { title: 'affiliate.tips.frozenTitle', body: 'affiliate.tips.line4', icon: 'lock', tone: 'tone-pink' },
] as const

export default function AffiliateViewPage() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const refreshUser = useAuthStore(state => state.refreshUser)
  const showSuccess = useAppStore(state => state.showSuccess)
  const showError = useAppStore(state => state.showError)
  const { copyToClipboard } = useClipboard()
  const transferRef = useSupportReadonly<HTMLButtonElement>()
  const viewport = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(1)
  const detailQuery = useQuery({ queryKey: userQueryKey('affiliate'), queryFn: () => userAPI.getAffiliateDetail() })
  const detail = detailQuery.data ?? null
  const loading = detailQuery.isPending

  useEffect(() => {
    if (detailQuery.isError) showError(extractApiErrorMessage(detailQuery.error, t('affiliate.loadFailed')))
  }, [detailQuery.isError, detailQuery.errorUpdatedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const pageCount = Math.max(1, Math.ceil((detail?.invitees.length || 0) / inviteePageSize))
  const changePage = (next: number) => {
    setPage(Math.max(1, Math.min(pageCount, next)))
    if (viewport.current) viewport.current.scrollTop = 0
  }
  // Refreshed records may shrink; clamp like the legacy watcher on the page count.
  useEffect(() => { if (page > pageCount) setPage(pageCount) }, [page, pageCount])

  const transfer = useMutation({
    mutationFn: () => userAPI.transferAffiliateQuota(),
    onSuccess: async resp => {
      showSuccess(t('affiliate.transfer.success', { amount: formatCurrency(resp.transferred_quota) }))
      await Promise.all([
        client.invalidateQueries({ queryKey: ['user'] }),
        Promise.resolve(refreshUser()).catch(() => undefined),
      ])
    },
    onError: error => showError(extractApiErrorMessage(error, t('affiliate.transferFailed'))),
  })
  const transferring = transfer.isPending

  const inviteLink = detail ? `${window.location.origin}/register?aff=${encodeURIComponent(detail.aff_code)}` : ''
  // Rebate rate is a percentage in [0, 100]; trim trailing zeros (20.00 -> "20", 12.50 -> "12.5").
  const rounded = Math.round((detail?.effective_rebate_rate_percent ?? 0) * 100) / 100
  const formattedRebateRate = Number.isInteger(rounded) ? String(rounded) : rounded.toString()
  const paged = (detail?.invitees || []).slice((page - 1) * inviteePageSize, page * inviteePageSize)

  return <div className="workspace-page affiliate-workspace">
    <PageHead title={t('affiliate.title')} description={t('affiliate.description')} />
    {loading ? <div className="flex justify-center py-12">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
    </div> : detail ? <>
      <div className="affiliate-stats workspace-fixed grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card kpi-card tone-indigo card-enter">
          <div className="kpi-top">
            <span>{t('affiliate.stats.rebateRate')}</span>
            <span className="kpi-icon"><Icon name="dollar" size="sm" /></span>
          </div>
          <p className="kpi-value text-primary-600 dark:text-primary-400">
            <NumberFlowValue value={rounded} format={{ maximumFractionDigits: 2 }} suffix="%" locales="en-US" />
          </p>
          <p className="kpi-meta">{t('affiliate.stats.rebateRateHint')}</p>
        </div>
        <div className="card kpi-card affiliate-counts tone-cyan card-enter flex flex-wrap content-start gap-3 p-5">
          <div className="flex flex-1 flex-col justify-between">
            <p className="text-sm surface-muted">{t('affiliate.stats.invitedUsers')}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums"><NumberFlowValue value={detail.aff_count} format={{ maximumFractionDigits: 0 }} locales="en-US" /></p>
          </div>
          {detail.order_required && <div className="flex flex-1 flex-col justify-between">
            <p className="text-sm surface-muted">{t('affiliate.stats.successfulInvites')}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums"><NumberFlowValue value={detail.successful_invitee_count ?? 0} format={{ maximumFractionDigits: 0 }} locales="en-US" /></p>
          </div>}
        </div>
        <div className="card kpi-card tone-emerald card-enter">
          <div className="kpi-top">
            <span>{t('affiliate.stats.availableQuota')}</span>
            <span className="kpi-icon"><Icon name="creditCard" size="sm" /></span>
          </div>
          <p className="kpi-value text-emerald-600 dark:text-emerald-400">
            <NumberFlowValue value={detail.aff_quota} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} prefix="$" locales="en-US" />
          </p>
        </div>
        <div className="card kpi-card tone-amber card-enter">
          <div className="kpi-top">
            <span>{t('affiliate.stats.totalQuota')}</span>
            <span className="kpi-icon"><Icon name="chart" size="sm" /></span>
          </div>
          <p className="kpi-value">
            <NumberFlowValue value={detail.aff_history_quota} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} prefix="$" locales="en-US" />
          </p>
          {detail.aff_frozen_quota > 0 && <p className="kpi-meta text-amber-600 dark:text-amber-400">
            {t('affiliate.stats.frozenQuota')}: {formatCurrency(detail.aff_frozen_quota)}
          </p>}
        </div>
      </div>

      <div className="affiliate-top-row workspace-fixed">
        <section className="card affiliate-invitation card-enter">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-medium surface-muted">{t('affiliate.yourCode')}</p>
              <div className="surface-subcard flex flex-col items-stretch gap-2 px-3 py-2 sm:flex-row sm:items-center">
                <code className="min-w-0 break-all text-xs font-semibold sm:flex-1 sm:truncate">{detail.aff_code}</code>
                <button className="btn btn-secondary btn-sm w-full sm:w-auto sm:shrink-0" onClick={() => { if (detail.aff_code) void copyToClipboard(detail.aff_code, t('affiliate.codeCopied')) }}>
                  <Icon name="copy" size="sm" /><span>{t('affiliate.copyCode')}</span>
                </button>
              </div>
            </div>
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-medium surface-muted">{t('affiliate.inviteLink')}</p>
              <div className="surface-subcard flex flex-col items-stretch gap-2 px-3 py-2 sm:flex-row sm:items-center">
                <code className="min-w-0 break-all text-xs sm:flex-1 sm:truncate surface-muted">{inviteLink}</code>
                <button className="btn btn-secondary btn-sm w-full sm:w-auto sm:shrink-0" onClick={() => { if (inviteLink) void copyToClipboard(inviteLink, t('affiliate.linkCopied')) }}>
                  <Icon name="copy" size="sm" /><span>{t('affiliate.copyLink')}</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="card affiliate-transfer card-enter">
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold">{t('affiliate.transfer.title')}</h3>
              <p className="mt-1 text-sm surface-muted">{t('affiliate.transfer.description')}</p>
              <div className="affiliate-transfer-value">
                <strong>{formatCurrency(detail.aff_quota)}</strong>
                <span>{t('affiliate.stats.availableQuota')}</span>
              </div>
            </div>
            <button ref={transferRef} className="btn btn-primary" disabled={transferring || detail.aff_quota <= 0}
              onClick={() => { if (detail.aff_quota > 0 && !transferring) transfer.mutate() }}>
              {transferring ? <Icon name="refresh" size="sm" className="animate-spin" /> : <Icon name="dollar" size="sm" />}
              <span>{transferring ? t('affiliate.transfer.transferring') : t('affiliate.transfer.button')}</span>
            </button>
          </div>
          {detail.aff_quota <= 0 && <p className="mt-3 text-sm text-amber-600 dark:text-amber-400">{t('affiliate.transfer.empty')}</p>}
        </section>
      </div>

      <section className="workspace-fixed affiliate-guide" aria-label={t('affiliate.tips.title')}>
        <h3 className="mb-3 text-sm font-semibold">{t('affiliate.tips.title')}</h3>
        <ul className="affiliate-guide-grid">
          {affiliateTips.map((tip, index) => <li key={tip.body} className={`card affiliate-guide-card card-enter ${tip.tone}`}>
            <div className="affiliate-guide-top">
              <span className="affiliate-guide-icon"><Icon name={tip.icon} size="md" /></span>
              <span className="affiliate-guide-step">{String(index + 1).padStart(2, '0')}</span>
            </div>
            <h4 className="text-sm font-semibold">{t(tip.title)}</h4>
            <p className="text-[13px] leading-relaxed surface-muted">{t(tip.body, { rate: `${formattedRebateRate}%` })}</p>
          </li>)}
        </ul>
      </section>

      <section className="card workspace-table-card affiliate-invitees">
        <header className="affiliate-invitees-heading section-head workspace-fixed">
          <h3 className="card-title">{t('affiliate.invitees.title')}</h3>
          <span className="text-xs tabular-nums surface-muted">{t('common.total')}: {detail.invitees.length}</span>
        </header>
        {detail.invitees.length === 0 ? <div className="affiliate-invitees-empty state-card flex flex-1 flex-col items-center justify-center px-6 py-10 text-center" data-testid="affiliate-invitees-empty">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg surface-inset">
            <Icon name="users" size="lg" className="surface-muted" />
          </div>
          <p className="text-sm surface-muted">{t('affiliate.invitees.empty')}</p>
        </div> : <div ref={viewport} className="record-table-scroll workspace-table-viewport affiliate-invitees-viewport">
          <table className="record-table record-table-cards w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--surface-edge)] surface-muted">
                <th className="px-3 py-2 font-medium">{t('affiliate.invitees.columns.email')}</th>
                <th className="px-3 py-2 font-medium">{t('affiliate.invitees.columns.username')}</th>
                {detail.order_required && <th className="px-3 py-2 font-medium">{t('common.status')}</th>}
                <th className="px-3 py-2 font-medium text-right">{t('affiliate.invitees.columns.rebate')}</th>
                <th className="px-3 py-2 font-medium">{t('affiliate.invitees.columns.joinedAt')}</th>
              </tr>
            </thead>
            <tbody>
              {paged.map(item => <tr key={item.user_id} className="border-b border-[var(--surface-edge)] last:border-b-0">
                <td data-label={t('affiliate.invitees.columns.email')} data-primary className="px-3 py-3">{item.email || '-'}</td>
                <td data-label={t('affiliate.invitees.columns.username')} className="px-3 py-3 surface-muted">{item.username || '-'}</td>
                {detail.order_required && <td data-label={t('common.status')} className="px-3 py-3">{t(item.successful ? 'affiliate.invitees.successful' : 'affiliate.invitees.pendingOrder')}</td>}
                <td data-label={t('affiliate.invitees.columns.rebate')} className="px-3 py-3 text-right font-medium tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(item.total_rebate)}</td>
                <td data-label={t('affiliate.invitees.columns.joinedAt')} className="px-3 py-3 tabular-nums surface-muted">{formatDateTime(item.created_at) || '-'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>}
      </section>

      <Pagination className="workspace-fixed affiliate-pagination" total={detail.invitees.length} page={page} pageSize={inviteePageSize}
        showPageSizeSelector={false} onPageChange={changePage} />
    </> : detailQuery.isError ? <ErrorState title={t('affiliate.loadFailed')}
      message={extractApiErrorMessage(detailQuery.error, t('affiliate.loadFailed'))}
      onRetry={() => { void detailQuery.refetch() }} retryLabel={t('common.retry')} /> : null}
  </div>
}
