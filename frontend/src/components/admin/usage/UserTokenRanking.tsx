import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getUserBreakdown, type UserBreakdownParams } from '@/api/admin/dashboard'
import { Select, type SelectOption } from '@/components/common/Select'
import { EmptyState, LoadingSpinner } from '@/components/common/primitives'
import { formatCompactNumber, formatCostFixed } from '@/utils/format'
import { formatTokenShare } from '@/utils/tokenShare'
import type { UserBreakdownItem } from '@/types'

type SortKey = NonNullable<UserBreakdownParams['sort_by']>

const SORTABLE_COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'requests', label: 'admin.usage.tokenRanking.columns.requests' },
  { key: 'input_tokens', label: 'admin.usage.tokenRanking.columns.inputTokens' },
  { key: 'output_tokens', label: 'admin.usage.tokenRanking.columns.outputTokens' },
  { key: 'cache_tokens', label: 'admin.usage.tokenRanking.columns.cacheTokens' },
  { key: 'total_tokens', label: 'admin.usage.tokenRanking.columns.totalTokens' },
  { key: 'actual_cost', label: 'admin.usage.tokenRanking.columns.cost' },
]

const LIMIT_OPTIONS: SelectOption[] = [
  { value: 20, label: 'Top 20' },
  { value: 50, label: 'Top 50' },
  { value: 100, label: 'Top 100' },
  { value: 200, label: 'Top 200' },
]

const RANK_BADGE_CLASSES = [
  'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-500/20 dark:text-amber-400',
  'surface-inset surface-muted dark:bg-gray-500/20',
  'bg-orange-100/[0.15] text-orange-700 dark:bg-orange-500/20 dark:text-orange-400',
]

export interface UserTokenRankingProps {
  startDate: string
  endDate: string
  filters: Record<string, unknown>
  model?: string
  totalTokens?: number
  workspace?: boolean
  onSelectUser: (userId: number, email: string) => void
}

export interface UserTokenRankingHandle {
  reload: () => Promise<void>
}

export const UserTokenRanking = forwardRef<UserTokenRankingHandle, UserTokenRankingProps>(function UserTokenRanking(
  { startDate, endDate, filters, model, totalTokens, workspace = false, onSelectUser },
  ref,
) {
  const { t } = useTranslation()
  const [items, setItems] = useState<UserBreakdownItem[]>([])
  const [loading, setLoading] = useState(false)
  const [sortBy, setSortBy] = useState<SortKey>('total_tokens')
  const [limit, setLimit] = useState(50)
  const reqSeq = useRef(0)
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const filtersKey = JSON.stringify(filters)

  const load = useCallback(async () => {
    const seq = ++reqSeq.current
    setLoading(true)
    try {
      const params: UserBreakdownParams = {
        ...filtersRef.current,
        start_date: startDate,
        end_date: endDate,
        sort_by: sortBy,
        limit,
      }
      if (model) params.model = model
      const res = await getUserBreakdown(params)
      if (seq !== reqSeq.current) return
      setItems(res.users || [])
    } catch {
      if (seq !== reqSeq.current) return
      setItems([])
    } finally {
      if (seq === reqSeq.current) setLoading(false)
    }
  }, [startDate, endDate, model, sortBy, limit])

  useImperativeHandle(ref, () => ({ reload: load }), [load])

  useEffect(() => {
    void load()
  }, [load, filtersKey])

  useEffect(() => () => {
    reqSeq.current += 1
  }, [])

  const setSort = (key: SortKey) => {
    if (sortBy === key) return
    setSortBy(key)
  }

  const fmtTokens = (value: number) => formatCompactNumber(value)
  const fmtCost = (value: number) => formatCostFixed(value, 4)
  const tokenShare = (tokens: number | null | undefined) => formatTokenShare(tokens, totalTokens)

  return <div className={workspace ? 'workspace-body gap-0!' : undefined}>
    <div className={'section-head flex flex-wrap items-center justify-between gap-3' + (workspace ? ' workspace-fixed' : '')}>
      <p className="text-xs surface-muted">{t('admin.usage.tokenRanking.subtitle')}</p>
      <div className="flex items-center gap-3">
        {!loading && items.length > 0 ? <span className="text-xs tabular-nums surface-muted">
          {t('admin.usage.tokenRanking.userCount', { count: items.length })}
        </span> : null}
        <div className="w-28">
          <Select value={limit} options={LIMIT_OPTIONS} onChange={value => setLimit(Number(value))} data-testid="ranking-limit-select" />
        </div>
      </div>
    </div>

    <div className={'record-table-scroll overflow-x-auto' + (workspace ? ' workspace-table-viewport' : '')}>
      <table className="record-table record-table-cards w-full min-w-max divide-y divide-[var(--surface-edge)]">
        <thead>
          <tr>
            <th className="w-16 px-4 py-3 text-left text-xs font-medium uppercase tracking-wider sm:px-6 surface-muted">#</th>
            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">
              {t('admin.usage.tokenRanking.columns.user')}
            </th>
            {SORTABLE_COLUMNS.map(column => <th
              key={column.key}
              className={'cursor-pointer select-none whitespace-nowrap px-4 py-3 text-right text-xs font-medium uppercase tracking-wider transition-colors hover:surface-hover ' + (sortBy === column.key ? 'text-primary-600 dark:text-primary-400' : 'surface-muted')}
              onClick={() => setSort(column.key)}
            >
              {t(column.label)}
              {sortBy === column.key ? <span aria-hidden="true">↓</span> : null}
            </th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--surface-edge)]">
          {loading ? <tr>
            <td colSpan={SORTABLE_COLUMNS.length + 2} className="py-12 text-center">
              <LoadingSpinner />
            </td>
          </tr> : items.length === 0 ? <tr>
            <td colSpan={SORTABLE_COLUMNS.length + 2} className="py-10 text-center">
              <EmptyState
                size="sm"
                title={t('admin.dashboard.noDataAvailable')}
                description={t('admin.usage.tokenRanking.emptyDescription')}
              />
            </td>
          </tr> : items.map((item, index) => <tr
            key={item.user_id}
            className="cursor-pointer transition-colors hover:surface-hover"
            title={t('admin.usage.tokenRanking.rowHint')}
            onClick={() => onSelectUser(item.user_id, item.email)}
          >
            <td data-label="#" className="px-4 py-3 sm:px-6">
              {index < 3 ? <span
                className={'inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-semibold tabular-nums ' + RANK_BADGE_CLASSES[index]}
              >{index + 1}</span> : <span className="inline-block w-6 text-center text-sm tabular-nums surface-muted">{index + 1}</span>}
            </td>
            <td data-label={t('admin.usage.tokenRanking.columns.user')} data-primary className="max-w-[260px] truncate px-4 py-3 text-sm font-medium surface-muted" title={item.email}>
              {item.email || `User #${item.user_id}`}
              <span className="ml-1 font-normal surface-muted">#{item.user_id}</span>
            </td>
            <td data-label={t('admin.usage.tokenRanking.columns.requests')} className="whitespace-nowrap px-4 py-3 text-right text-sm tabular-nums surface-muted">{item.requests.toLocaleString()}</td>
            <td data-label={t('admin.usage.tokenRanking.columns.inputTokens')} className="whitespace-nowrap px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtTokens(item.input_tokens)}</td>
            <td data-label={t('admin.usage.tokenRanking.columns.outputTokens')} className="whitespace-nowrap px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtTokens(item.output_tokens)}</td>
            <td data-label={t('admin.usage.tokenRanking.columns.cacheTokens')} className="whitespace-nowrap px-4 py-3 text-right text-sm tabular-nums surface-muted">{fmtTokens(item.cache_tokens)}</td>
            <td data-label={t('admin.usage.tokenRanking.columns.totalTokens')} className="whitespace-nowrap px-4 py-3 text-right text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100">{fmtTokens(item.total_tokens)} {tokenShare(item.total_tokens) ? <span className="text-xs font-normal surface-muted">({tokenShare(item.total_tokens)})</span> : null}</td>
            <td data-label={t('admin.usage.tokenRanking.columns.cost')} className="whitespace-nowrap px-4 py-3 text-right text-sm font-medium tabular-nums text-emerald-600 dark:text-emerald-400">${fmtCost(item.actual_cost)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>
})

export default UserTokenRanking
