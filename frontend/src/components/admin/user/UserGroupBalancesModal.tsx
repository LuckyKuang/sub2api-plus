import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AdminUser } from '@/types'
import type { AdminGroupBalanceBatch, AdminUserGroupBalancesResponse } from '@/api/admin'
import { adminAPI } from '@/api/admin'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { platformLabel } from '@/utils/platformColors'
import { formatDateTime } from '@/utils/format'

interface Props {
  show: boolean
  user: AdminUser | null
  onClose: () => void
}

type BatchStatus = 'available' | 'partially_reserved' | 'fully_reserved' | 'exhausted' | 'expired' | 'group_unavailable'

function formatAmount(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2)
}

function isSpendable(b: AdminGroupBalanceBatch): boolean {
  return b.group_available && (!b.expires_at || new Date(b.expires_at).getTime() > Date.now())
}

function batchStatus(b: AdminGroupBalanceBatch): BatchStatus {
  if (b.expires_at && new Date(b.expires_at).getTime() <= Date.now()) return 'expired'
  if (!b.group_available) return 'group_unavailable'
  if (b.available > 0) return b.reserved > 0 ? 'partially_reserved' : 'available'
  if (b.remaining <= 1e-8) return 'exhausted'
  return 'fully_reserved'
}

const STATUS_BADGE_CLASS: Record<BatchStatus, string> = {
  available: 'bg-emerald-500/10 text-emerald-600 ring-emerald-500/20 dark:text-emerald-400',
  partially_reserved: 'bg-sky-500/10 text-sky-600 ring-sky-500/20 dark:text-sky-400',
  fully_reserved: 'bg-amber-500/10 text-amber-600 ring-amber-500/20 dark:text-amber-400',
  exhausted: 'bg-gray-500/10 text-gray-500 ring-gray-500/20 dark:text-gray-400',
  expired: 'bg-rose-500/10 text-rose-600 ring-rose-500/20 dark:text-rose-400',
  group_unavailable: 'bg-orange-500/10 text-orange-600 ring-orange-500/20 dark:text-orange-400'
}

const PLATFORM_BADGE_CLASS: Record<string, string> = {
  anthropic: 'bg-orange-500/10 text-orange-700 ring-orange-500/20 dark:text-orange-400',
  openai: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-400',
  gemini: 'bg-blue-500/10 text-blue-700 ring-blue-500/20 dark:text-blue-400',
  antigravity: 'bg-purple-500/10 text-purple-700 ring-purple-500/20 dark:text-purple-400',
  grok: 'bg-zinc-500/10 text-zinc-700 ring-zinc-500/20 dark:text-zinc-300',
  kimi: 'bg-pink-500/10 text-pink-700 ring-pink-500/20 dark:text-pink-400',
  zhipu: 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/20 dark:text-indigo-400',
  deepseek: 'bg-teal-500/10 text-teal-700 ring-teal-500/20 dark:text-teal-400',
  stepfun: 'bg-cyan-500/10 text-cyan-700 ring-cyan-500/20 dark:text-cyan-400',
  minimax: 'bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-400',
  composite: 'bg-violet-500/10 text-violet-700 ring-violet-500/20 dark:text-violet-400'
}
const PLATFORM_BADGE_FALLBACK = 'bg-blue-500/10 text-blue-700 ring-blue-500/20 dark:text-blue-400'

// 弹窗 Portal 到 document.body，脱离 .app-layout-admin 表格内边距作用域，需显式指定单元格内边距避免列内容贴在一起
const TH_CELL_STYLE = { padding: '8px 12px', textAlign: 'left' } as const
const TD_CELL_STYLE = { padding: '8px 12px' } as const
const TH_NUM_STYLE = { padding: '8px 12px', textAlign: 'right' } as const
const TD_NUM_STYLE = { padding: '8px 12px', textAlign: 'right' } as const

function GroupNoticeIcon({ label }: { label: string }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  return (
    <span
      className="inline-flex shrink-0 cursor-help text-amber-500 dark:text-amber-400"
      data-testid="group-notice"
      aria-label={label}
      onMouseEnter={e => {
        const rect = e.currentTarget.getBoundingClientRect()
        // Phones: center the notice in the viewport so it cannot be clipped by the screen edge.
        const left = window.innerWidth < 768 ? window.innerWidth / 2 : rect.left + rect.width / 2
        setPos({ top: Math.max(rect.top - 6, 44), left })
      }}
      onMouseLeave={() => setPos(null)}
    >
      <Icon name="exclamationTriangle" size="xs" />
      {pos ? (
        <span
          className="pointer-events-none fixed z-[9999] max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-full whitespace-normal rounded bg-gray-900 px-2.5 py-1.5 text-center text-xs font-normal text-white shadow-lg sm:whitespace-nowrap dark:bg-gray-100 dark:text-gray-900"
          style={{ top: pos.top, left: pos.left }}
        >
          {label}
        </span>
      ) : null}
    </span>
  )
}

export default function UserGroupBalancesModal({ show, user, onClose }: Props) {
  const { t } = useTranslation()
  const [data, setData] = useState<AdminUserGroupBalancesResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')

  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setErrorMessage('')
    try {
      const res = await adminAPI.users.getUserGroupBalances(user.id)
      setData(res)
    } catch (error) {
      console.error('Failed to load user group balances:', error)
      setData(null)
      setErrorMessage((error as { message?: string })?.message || t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [user, t])

  useEffect(() => {
    if (show && user) {
      setStatusFilter('')
      setGroupFilter('')
      setData(null)
    }
  }, [show, user])

  useEffect(() => {
    if (show && user) {
      void load()
    }
  }, [show, user, load])

  const statusOptions = useMemo(() => [
    { value: '', label: t('admin.users.groupBalances.statusAll') },
    { value: 'available', label: t('admin.users.groupBalances.statusAvailable') },
    { value: 'partially_reserved', label: t('admin.users.groupBalances.statusPartiallyReserved') },
    { value: 'fully_reserved', label: t('admin.users.groupBalances.statusFullyReserved') },
    { value: 'exhausted', label: t('admin.users.groupBalances.statusExhausted') },
    { value: 'expired', label: t('admin.users.groupBalances.statusExpired') },
    { value: 'group_unavailable', label: t('admin.users.groupBalances.statusGroupUnavailable') }
  ], [t])

  const groupOptions = useMemo(() => {
    return [
      { value: '', label: t('admin.users.groupBalances.allGroups') },
      ...(data?.groups ?? []).map(g => ({
        value: String(g.group_id),
        label: g.platform ? `${g.group_name} · ${platformLabel(g.platform)}` : g.group_name
      }))
    ]
  }, [data, t])

  const filteredBatches = useMemo(() => {
    return (data?.batches ?? []).filter(b => {
      if (statusFilter && batchStatus(b) !== statusFilter) return false
      if (groupFilter && String(b.group_id) !== groupFilter) return false
      return true
    })
  }, [data, statusFilter, groupFilter])

  const statusLabel = (s: BatchStatus) => t(`admin.users.groupBalances.${{
    available: 'statusAvailable',
    partially_reserved: 'statusPartiallyReserved',
    fully_reserved: 'statusFullyReserved',
    exhausted: 'statusExhausted',
    expired: 'statusExpired',
    group_unavailable: 'statusGroupUnavailable'
  }[s]}`)

  return (
    <BaseDialog
      open={show}
      title={t('admin.users.groupBalances.title')}
      width="extra-wide"
      closeOnClickOutside
      onClose={onClose}
      footer={user ? (
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary" onClick={onClose}>{t('common.close')}</button>
        </div>
      ) : undefined}
    >
      {user ? (
        <div className="space-y-4">
          {/* 用户信息栏 */}
          <div className="flex items-center gap-3 rounded-lg surface-inset px-4 py-3">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-primary-100/15 text-base font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
              {user.email.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate font-medium text-gray-900 dark:text-white">{user.email}</p>
                {user.username ? <span className="rounded bg-primary-500/10 px-1.5 py-0.5 text-xs text-primary-600 dark:text-primary-400">{user.username}</span> : null}
              </div>
              <p className="text-xs surface-muted">{t('admin.users.groupBalances.subtitle')}</p>
            </div>
          </div>

          {/* 筛选与工具行 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="filter-bar">
              <div className="filter-field">
                <Select
                  options={statusOptions}
                  value={statusFilter}
                  searchable={false}
                  ariaLabel={t('admin.users.groupBalances.statusFilterLabel')}
                  onChange={v => setStatusFilter(String(v ?? ''))}
                />
              </div>
              <div className="filter-field">
                <Select
                  options={groupOptions}
                  value={groupFilter}
                  searchable={false}
                  ariaLabel={t('admin.users.groupBalances.groupFilterLabel')}
                  onChange={v => setGroupFilter(String(v ?? ''))}
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs tabular-nums surface-muted">
                {t('admin.users.groupBalances.showingBatches', { shown: filteredBatches.length, total: data?.batches.length ?? 0 })}
              </span>
              <button type="button" className="table-action table-action-neutral" onClick={() => void load()} disabled={loading}>
                <Icon name="refresh" size="sm" />
                <span className="text-xs">{t('common.refresh')}</span>
              </button>
            </div>
          </div>

          {errorMessage ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-4 text-center text-xs text-rose-600 dark:text-rose-400">
              <p>{t('admin.users.groupBalances.loadFailed')}: {errorMessage}</p>
              <button type="button" className="btn btn-secondary mt-2 text-xs" onClick={() => void load()}>{t('common.retry')}</button>
            </div>
          ) : loading ? (
            <div className="flex justify-center py-10" data-testid="group-balances-loading">
              <svg className="h-7 w-7 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            </div>
          ) : filteredBatches.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--surface-edge)] py-10 text-center text-sm surface-muted" data-testid="group-balances-empty">
              {t('admin.users.groupBalances.empty')}
            </div>
          ) : (
            <div className="record-table-scroll max-h-[28rem] overflow-auto rounded-lg border border-[var(--surface-edge)]">
              <table className="record-table record-table-cards record-table-compact w-full text-left text-xs">
                <thead>
                  <tr>
                    <th style={TH_CELL_STYLE}>{t('admin.users.groupBalances.colPlatform')}</th>
                    <th style={TH_CELL_STYLE}>{t('admin.users.groupBalances.colGroup')}</th>
                    <th style={TH_CELL_STYLE}>{t('admin.users.groupBalances.colSourceCode')}</th>
                    <th style={TH_NUM_STYLE}>{t('admin.users.groupBalances.colAmount')}</th>
                    <th style={TH_NUM_STYLE}>{t('admin.users.groupBalances.colAvailable')}</th>
                    <th style={TH_CELL_STYLE}>{t('admin.users.groupBalances.colExpiresAt')}</th>
                    <th style={TH_CELL_STYLE}>{t('admin.users.groupBalances.colStatus')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBatches.map(b => {
                    const status = batchStatus(b)
                    const expired = status === 'expired'
                    const soon = b.expires_at && !expired && new Date(b.expires_at).getTime() - Date.now() < 7 * 86400 * 1000
                    const noticeText = !b.group_available
                      ? t(b.group_billing_type === 'subscription'
                        ? 'admin.users.groupBalances.billingSubscription'
                        : 'admin.users.groupBalances.groupDisabled')
                      : null
                    return (
                      <tr key={b.id} data-testid="group-balance-row">
                        <td data-label={t('admin.users.groupBalances.colPlatform')} style={TD_CELL_STYLE} className="whitespace-nowrap">
                          {b.platform ? (
                            <span className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium ring-1 ring-inset ${PLATFORM_BADGE_CLASS[b.platform] ?? PLATFORM_BADGE_FALLBACK}`}>
                              <PlatformIcon platform={b.platform} size="xs" />
                              <span>{platformLabel(b.platform)}</span>
                            </span>
                          ) : (
                            <span className="surface-muted">—</span>
                          )}
                        </td>
                        <td data-label={t('admin.users.groupBalances.colGroup')} data-primary style={TD_CELL_STYLE} className="whitespace-nowrap">
                          <div className="flex items-center gap-1.5 font-medium text-gray-900 dark:text-white">
                            <span>{b.group_name}</span>
                            {noticeText ? <GroupNoticeIcon label={noticeText} /> : null}
                          </div>
                        </td>
                        <td data-label={t('admin.users.groupBalances.colSourceCode')} style={TD_CELL_STYLE} className="whitespace-nowrap">
                          {b.source_code ? (
                            <span className="font-mono text-xs" title={b.source_redeem_code_id ? `ID: ${b.source_redeem_code_id}` : undefined}>{b.source_code}</span>
                          ) : (
                            <span className="surface-muted">{t('admin.users.groupBalances.manualGrant')}</span>
                          )}
                        </td>
                        <td data-label={t('admin.users.groupBalances.colAmount')} style={TD_NUM_STYLE} className="whitespace-nowrap tabular-nums">${formatAmount(b.amount)}</td>
                        <td data-label={t('admin.users.groupBalances.colAvailable')} style={TD_NUM_STYLE} className={isSpendable(b) && b.available > 0 ? 'whitespace-nowrap tabular-nums font-semibold text-emerald-600 dark:text-emerald-400' : 'whitespace-nowrap tabular-nums surface-muted'}>
                          ${formatAmount(isSpendable(b) ? b.available : 0)}
                        </td>
                        <td data-label={t('admin.users.groupBalances.colExpiresAt')} style={TD_CELL_STYLE} className="whitespace-nowrap tabular-nums">
                          {b.expires_at ? (
                            <span className={expired ? 'text-rose-500 line-through' : soon ? 'font-medium text-amber-600 dark:text-amber-400' : ''} title={expired ? t('admin.users.groupBalances.expiredHint') : undefined}>
                              {formatDateTime(b.expires_at)}
                            </span>
                          ) : (
                            <span className="surface-muted">{t('admin.users.groupBalances.permanent')}</span>
                          )}
                        </td>
                        <td data-label={t('admin.users.groupBalances.colStatus')} style={TD_CELL_STYLE} className="whitespace-nowrap">
                          <span className={`inline-flex whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${STATUS_BADGE_CLASS[status]}`}>
                            {statusLabel(status)}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </BaseDialog>
  )
}
