import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import opsAPI, { type OpsAccountAvailabilityStatsResponse, type OpsConcurrencyStatsResponse } from '@/api/admin/ops'
import { Icon } from '@/components/common/Icon'
import { useAdminQuery } from './hooks'

interface Load {
  current_in_use: number
  max_capacity: number
  waiting_in_queue: number
  load_percentage: number
}
interface Row extends Load {
  key: string
  name: string
  detail?: string
  availability?: string
  limited?: number
  errors?: number
}

function capacity(load?: Load): Load {
  return load ?? { current_in_use: 0, max_capacity: 0, waiting_in_queue: 0, load_percentage: 0 }
}

function summarize(stats: OpsConcurrencyStatsResponse, available: OpsAccountAvailabilityStatsResponse, platform: string, groupId?: number): Row[] {
  if (groupId) {
    const rows: Row[] = []
    for (const key of new Set([...Object.keys(stats.account), ...Object.keys(available.account)])) {
      const info = stats.account[key]
      const status = available.account[key]
      if (info?.group_id !== groupId && status?.group_id !== groupId) continue
      rows.push({ ...capacity(info), key, name: info?.account_name || status?.account_name || '#' + key,
        detail: info?.platform || status?.platform, errors: Number(!!status?.has_error), limited: Number(!!status?.is_rate_limited) })
    }
    return rows.sort((a, b) => (b.errors ?? 0) - (a.errors ?? 0) || (b.limited ?? 0) - (a.limited ?? 0) || b.load_percentage - a.load_percentage)
  }
  const dimension = platform ? 'group' : 'platform'
  const rows: Row[] = []
  for (const key of new Set([...Object.keys(stats[dimension]), ...Object.keys(available[dimension])])) {
    const info = stats[dimension][key]
    const status = available[dimension][key]
    if (platform && info?.platform !== platform && status?.platform !== platform) continue
    const load = capacity(info)
    rows.push({
      ...load, key, name: platform ? stats.group[key]?.group_name || available.group[key]?.group_name || '#' + key : key.toUpperCase(),
      detail: platform.toUpperCase(), availability: (status?.available_count ?? 0) + '/' + (status?.total_accounts ?? 0),
      limited: status?.rate_limit_count, errors: status?.error_count,
      load_percentage: load.max_capacity > 0 ? Math.round(load.current_in_use / load.max_capacity * 100) : 0,
    })
  }
  return rows.sort((a, b) => b.load_percentage - a.load_percentage)
}

export function OpsConcurrencyCard({ platform, groupId }: { platform: string; groupId?: number }) {
  const { t } = useTranslation()
  const [users, setUsers] = useState(false)
  const query = useAdminQuery(['ops-concurrency', users, platform, groupId], async signal => {
    if (users) {
      const data = await opsAPI.getUserConcurrencyStats({ signal })
      const rows: Row[] = Object.values(data.user).map(u => ({ ...u, key: String(u.user_id), name: u.username || u.user_email, detail: u.username ? u.user_email : '' }))
      rows.sort((a, b) => b.current_in_use - a.current_in_use || b.load_percentage - a.load_percentage)
      return { enabled: data.enabled, rows }
    }
    const [stats, available] = await Promise.all([
      opsAPI.getConcurrencyStats(platform || undefined, groupId, { signal }),
      opsAPI.getAccountAvailabilityStats(platform || undefined, groupId, { signal }),
    ])
    return { enabled: stats.enabled && available.enabled, rows: summarize(stats, available, platform, groupId) }
  })
  const rows = query.data?.rows ?? []
  const dimension = users ? 'byUser' : groupId ? 'byAccount' : platform ? 'byGroup' : 'byPlatform'
  return <div data-testid="ops-concurrency-card" className="card tone-indigo flex h-[360px] min-w-0 flex-col overflow-hidden">
    <div className="section-head flex shrink-0 items-center justify-between gap-3">
      <h3 className="card-title flex items-center gap-2"><Icon name="bolt" className="text-indigo-500" />{t('admin.ops.concurrency.title')}</h3>
      <div className="flex items-center gap-2">
        <button type="button" className="surface-control flex rounded-lg px-2 py-1 hover:surface-hover" aria-pressed={users}
          title={t(users ? 'admin.ops.concurrency.switchToPlatform' : 'admin.ops.concurrency.switchToUser')} onClick={() => setUsers(!users)}><Icon name="user" size="xs" /></button>
        <button type="button" className="surface-control flex rounded-lg px-2 py-1 hover:surface-hover surface-muted" disabled={query.isFetching}
          title={t('common.refresh')} onClick={() => void query.refetch()}><Icon name="refresh" size="xs" className={query.isFetching ? 'animate-spin' : ''} /></button>
      </div>
    </div>
    <div className="section-body flex min-h-0 flex-1 flex-col gap-3">
    {query.error && <p role="alert" className="text-xs text-red-600">{t('admin.ops.concurrency.loadFailed')}</p>}
    {query.data?.enabled === false ? <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[var(--surface-edge)] text-sm surface-muted">{t('admin.ops.concurrency.disabledHint')}</div> :
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[var(--surface-edge)]">
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--surface-edge)] px-3 py-2 text-[10px] surface-muted">
          <span className="font-bold uppercase tracking-wider">{t('admin.ops.concurrency.' + dimension)}</span>
          <span className="tabular-nums">{t('admin.ops.concurrency.totalRows', { count: rows.length })}</span>
        </div>
        {!rows.length ? <div className="flex flex-1 items-center justify-center text-sm surface-muted">{t(query.isLoading ? 'common.loading' : 'admin.ops.concurrency.empty')}</div> :
          <div className="custom-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto p-3">{rows.map(row => {
            const pct = Math.round(row.load_percentage)
            const tone = pct >= 90 ? 'bg-rose-500 dark:bg-rose-600' : pct >= 70 ? 'bg-orange-500 dark:bg-orange-600' : pct >= 50 ? 'bg-amber-500 dark:bg-amber-600' : 'bg-emerald-500 dark:bg-emerald-600'
            return <div key={row.key} className="surface-subcard p-3 text-[10px] tabular-nums">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-bold" title={row.name}>{row.name}</span>
                {row.detail && <span className="truncate surface-muted">{row.detail}</span>}
                <span className="shrink-0 font-mono font-bold">{row.current_in_use}/{row.max_capacity}</span>
                <span className="font-bold">{pct}%</span>
              </div>
              <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-700">
                <div className={'console-data-mark h-full rounded-full ' + tone} style={{ width: Math.max(0, Math.min(pct, 100)) + '%' }} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {row.availability && <span>{row.availability}</span>}
                {!!row.limited && <span className="text-orange-600">{t('admin.ops.concurrency.rateLimited', { count: row.limited })}</span>}
                {!!row.errors && <span className="text-red-600">{t('admin.ops.concurrency.errorAccounts', { count: row.errors })}</span>}
                {!!row.waiting_in_queue && <span>{t('admin.ops.concurrency.queued', { count: row.waiting_in_queue })}</span>}
              </div>
            </div>
          })}</div>}
      </div>}
    </div>
  </div>
}
