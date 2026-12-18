import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import subscriptionsAPI, { type BulkAssignSubscriptionResult, type SubscriptionBulkAction, type SubscriptionBulkActionResult } from '@/api/admin/subscriptions'
import groupsAPI from '@/api/admin/groups'
import usageAPI from '@/api/admin/usage'
import usersAPI from '@/api/admin/users'
import { useAppStore } from '@/stores/app'
import type { AdminUser, ExtendSubscriptionRequest, UserSubscription } from '@/types'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { Pagination as RecordPagination } from '@/components/common/Pagination'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { GroupBadge } from '@/components/common/GroupBadge'
import { EmptyState, Input } from '@/components/common/primitives'
import { GROUP_PLATFORM_OPTIONS } from '@/constants/platforms'
import { formatDateTimeToMinute, getBrowserTimeZone, parseDateTimeLocalInput } from '@/utils/format'
import { configuredQuotaWindows, getRemainingDurationParts, getRemainingExpiryDuration, isOneTimeDailyQuota, type RemainingDurationParts, type SubscriptionQuotaWindow } from '@/utils/subscriptionQuota'
import { useAdminQuery, usePageState } from './hooks'
import { subscriptionOperationKey } from './safety'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import './subscriptionsPage.css'

type QuotaWindows = Record<SubscriptionQuotaWindow, boolean>
const ALL_QUOTA_WINDOWS: SubscriptionQuotaWindow[] = ['fiveHour', 'daily', 'weekly', 'monthly']
const bulkActions: SubscriptionBulkAction[] = ['extend', 'reset_quota', 'revoke', 'restore']
const QUOTA_WINDOW_REQUEST_KEYS: Record<SubscriptionQuotaWindow, 'five_hour_reset_at' | 'daily_reset_at' | 'weekly_reset_at' | 'monthly_reset_at'> = {
  fiveHour: 'five_hour_reset_at', daily: 'daily_reset_at', weekly: 'weekly_reset_at', monthly: 'monthly_reset_at',
}

function toDateTimeLocalSeconds(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
function parseLocalDateTime(value: string): Date | null {
  const timestamp = parseDateTimeLocalInput(value)
  return timestamp === null ? null : new Date(timestamp * 1000)
}
function isServerMidnight(date: Date): boolean | null {
  const timeZone = useAppStore.getState().cachedPublicSettings?.server_timezone
  if (!timeZone) return null
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(date)
    return parts.filter(part => ['hour', 'minute', 'second'].includes(part.type)).every(part => part.value === '00')
  } catch {
    // The API remains authoritative when cached timezone data is unavailable.
    return null
  }
}
function getUserSelectionLabel() { return '' }

function GroupOptionItem({ name, description, platform, subscriptionType, rate, selected }: { name: string; description?: string | null; platform?: any; subscriptionType?: any; rate?: number; selected?: boolean }) {
  return <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
    <div className="flex min-w-0 flex-1 flex-col items-start">
      <GroupBadge name={name} platform={platform} subscriptionType={subscriptionType} showRate={false} />
      {description ? <span className="mt-1.5 w-full whitespace-pre-line [overflow-wrap:anywhere] text-left text-xs leading-relaxed line-clamp-3 surface-muted">{description}</span> : null}
    </div>
    <div className="flex shrink-0 items-center gap-2 pt-0.5">
      {rate !== undefined ? <span className="inline-flex items-center whitespace-nowrap rounded-md bg-primary-100/[0.15] px-3 py-1 text-xs font-semibold text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{rate}x</span> : null}
      {selected ? <svg className="h-4 w-4 shrink-0 text-primary-600 dark:text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg> : null}
    </div>
  </div>
}

export default function SubscriptionsPage() {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const pagination = usePageState()
  const [filters, setFilters] = useState<{ status: string; groupId: string; platform: string; userId: number | null }>({ status: 'active', groupId: '', platform: '', userId: null })
  const [sort, setSort] = useState<{ key: string; order: 'asc' | 'desc' }>({ key: 'created_at', order: 'desc' })
  const [userColumnMode, setUserColumnMode] = useState<'email' | 'username'>(() => { try { return localStorage.getItem('subscription-user-column-mode') === 'username' ? 'username' : 'email' } catch { return 'email' } })
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem('subscription-hidden-columns') || '[]') as string[]) } catch { return new Set() } })
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [showColumnDropdown, setShowColumnDropdown] = useState(false)
  const columnDropdownRef = useRef<HTMLDivElement>(null)
  const [showGuideModal, setShowGuideModal] = useState(false)
  const [isMobileLayout, setIsMobileLayout] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024)
  const [mobileFiltersExpanded, setMobileFiltersExpanded] = useState(false)
  useEffect(() => {
    const onResize = () => setIsMobileLayout(window.innerWidth < 1024)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const subscriptions = useAdminQuery(
    ['admin-subscriptions', pagination.page, pagination.pageSize, filters.status, filters.groupId, filters.platform, filters.userId, sort.key, sort.order],
    signal => subscriptionsAPI.list(pagination.page, pagination.pageSize, {
      status: (filters.status || undefined) as 'active' | 'expired' | 'revoked' | 'suspended' | undefined,
      group_id: filters.groupId ? Number.parseInt(filters.groupId, 10) : undefined,
      platform: filters.platform || undefined,
      user_id: filters.userId || undefined,
      sort_by: sort.key, sort_order: sort.order,
    }, { signal })
  )
  const groups = useAdminQuery(['admin-subscription-groups'], () => groupsAPI.getAllIncludingInactive())
  const rows = subscriptions.data?.items ?? []
  const total = subscriptions.data?.total ?? 0
  const loading = subscriptions.isLoading

  useEffect(() => { try { localStorage.setItem('subscription-user-column-mode', userColumnMode) } catch { /* Preferences are optional. */ } }, [userColumnMode])
  useEffect(() => { try { localStorage.setItem('subscription-hidden-columns', JSON.stringify([...hiddenColumns])) } catch { /* Preferences are optional. */ } }, [hiddenColumns])
  useEffect(() => {
    const visible = new Set((subscriptions.data?.items ?? []).map(subscription => subscription.id))
    setSelectedIds(current => {
      if (current.length === 0) return current
      const next = current.filter(id => visible.has(id))
      return next.length === current.length ? current : next
    })
  }, [subscriptions.data])

  // Filter user search
  const [filterUserKeyword, setFilterUserKeyword] = useState('')
  const [filterUserResults, setFilterUserResults] = useState<Awaited<ReturnType<typeof usageAPI.searchUsers>>>([])
  const [filterUserLoading, setFilterUserLoading] = useState(false)
  const [showFilterUserDropdown, setShowFilterUserDropdown] = useState(false)
  const [selectedFilterUser, setSelectedFilterUser] = useState<{ id: number; email: string } | null>(null)
  const filterUserTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const filterUserRequestSequence = useRef(0)
  const filterSearchRef = useRef<HTMLDivElement>(null)

  const applyFilters = useCallback((patch: Partial<typeof filters> = {}) => {
    setSelectedIds([])
    pagination.setPage(1)
    setFilters(previous => ({ ...previous, ...patch }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const searchFilterUsers = useCallback(async (keyword: string) => {
    const request = ++filterUserRequestSequence.current
    if (!keyword) { setFilterUserResults([]); setFilterUserLoading(false); return }
    setFilterUserLoading(true)
    try { const result = await usageAPI.searchUsers(keyword); if (request === filterUserRequestSequence.current) setFilterUserResults(result) }
    catch { if (request === filterUserRequestSequence.current) setFilterUserResults([]) }
    finally { if (request === filterUserRequestSequence.current) setFilterUserLoading(false) }
  }, [])
  const onFilterUserInput = (value: string) => {
    setFilterUserKeyword(value)
    if (selectedFilterUser && value.trim() !== selectedFilterUser.email) {
      setSelectedFilterUser(null)
      applyFilters({ userId: null })
    }
    if (filterUserTimeout.current) clearTimeout(filterUserTimeout.current)
    const keyword = value.trim()
    if (!keyword) { filterUserRequestSequence.current += 1; setFilterUserResults([]); setFilterUserLoading(false); return }
    filterUserTimeout.current = setTimeout(() => { void searchFilterUsers(keyword) }, 300)
  }
  const selectFilterUser = (user: { id: number; email: string }) => {
    filterUserRequestSequence.current += 1
    setSelectedFilterUser(user); setFilterUserKeyword(user.email); setShowFilterUserDropdown(false); applyFilters({ userId: user.id })
  }
  const clearFilterUser = () => {
    filterUserRequestSequence.current += 1
    setSelectedFilterUser(null); setFilterUserKeyword(''); setFilterUserResults([]); setShowFilterUserDropdown(false); applyFilters({ userId: null })
  }

  useEffect(() => {
    const onClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (!filterSearchRef.current?.contains(target)) setShowFilterUserDropdown(false)
      if (columnDropdownRef.current && !columnDropdownRef.current.contains(target)) setShowColumnDropdown(false)
    }
    document.addEventListener('click', onClickOutside)
    return () => { document.removeEventListener('click', onClickOutside); if (filterUserTimeout.current) clearTimeout(filterUserTimeout.current) }
  }, [])
  useEffect(() => {
    if (!showColumnDropdown) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowColumnDropdown(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [showColumnDropdown])

  // Column preferences
  const allColumns = useMemo(() => [
    { key: 'user', label: userColumnMode === 'email' ? t('admin.subscriptions.columns.user', { defaultValue: 'User' }) : t('admin.users.columns.username', { defaultValue: 'Username' }), sortable: false },
    { key: 'group', label: t('admin.subscriptions.columns.group', { defaultValue: 'Group' }), sortable: false },
    { key: 'usage', label: t('admin.subscriptions.columns.usage', { defaultValue: 'Usage 5h / daily / weekly / monthly' }), sortable: false },
    { key: 'expires_at', label: t('admin.subscriptions.columns.expires', { defaultValue: 'Expires' }), sortable: true },
    { key: 'status', label: t('admin.subscriptions.columns.status', { defaultValue: 'Status' }), sortable: true },
    { key: 'actions', label: t('admin.subscriptions.columns.actions', { defaultValue: 'Actions' }), sortable: false },
  ], [userColumnMode, t])
  const toggleableColumns = allColumns.filter(col => col.key !== 'user' && col.key !== 'actions')
  const toggleColumn = (key: string) => setHiddenColumns(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const visibleColumns = allColumns.filter(col => col.key === 'user' || col.key === 'actions' || !hiddenColumns.has(col.key))

  // Row helpers
  const getDaysRemaining = (expiresAt: string): number | null => {
    const now = new Date(); const expires = new Date(expiresAt); const diff = expires.getTime() - now.getTime()
    if (diff < 0) return null
    return Math.ceil(diff / (1000 * 60 * 60 * 24))
  }
  const formatRemainingExpiry = (expiresAt: string): string | null => {
    const duration = getRemainingExpiryDuration(expiresAt)
    if (!duration) return null
    if (duration.unit === 'days') return t('admin.subscriptions.daysRemaining', { days: duration.days })
    if (duration.hours) return t('admin.subscriptions.hoursMinutesRemaining', { hours: duration.hours, minutes: duration.minutes })
    return t('admin.subscriptions.minutesRemaining', { minutes: duration.minutes })
  }
  const isExpiringSoon = (expiresAt: string) => { const days = getDaysRemaining(expiresAt); return days !== null && days <= 7 }
  const getProgressWidth = (used: number | null | undefined, limit: number | null | undefined) => {
    if (!limit || limit === 0) return '0%'
    return `${Math.min(((used ?? 0) / limit) * 100, 100)}%`
  }
  const getProgressClass = (used: number | null | undefined, limit: number | null | undefined) => {
    if (!limit || limit === 0) return 'bg-gray-400'
    const percentage = ((used ?? 0) / limit) * 100
    if (percentage >= 90) return 'bg-red-500'
    if (percentage >= 70) return 'bg-orange-500'
    return 'bg-green-500'
  }
  const formatResetDuration = (parts: RemainingDurationParts) => {
    if (parts.days > 0) return t('admin.subscriptions.resetInDaysHours', { days: parts.days, hours: parts.hours })
    if (parts.hours > 0) return t('admin.subscriptions.resetInHoursMinutes', { hours: parts.hours, minutes: parts.minutes })
    return t('admin.subscriptions.resetInMinutes', { minutes: parts.minutes })
  }
  const formatQuotaEndDuration = (parts: RemainingDurationParts) => {
    if (parts.days > 0) return t('admin.subscriptions.quotaEndsInDaysHours', { days: parts.days, hours: parts.hours })
    if (parts.hours > 0) return t('admin.subscriptions.quotaEndsInHoursMinutes', { hours: parts.hours, minutes: parts.minutes })
    return t('admin.subscriptions.quotaEndsInMinutes', { minutes: parts.minutes })
  }
  const formatResetTime = (windowStart: string | null, period: 'daily' | 'weekly' | 'monthly' | 'five_hour'): string => {
    if (!windowStart) return t('admin.subscriptions.windowNotActive')
    const start = new Date(windowStart); const now = new Date()
    let resetTime: Date
    switch (period) {
      case 'daily': resetTime = new Date(start.getTime() + 24 * 60 * 60 * 1000); break
      case 'weekly': resetTime = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000); break
      case 'monthly': resetTime = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000); break
      default: resetTime = new Date(start.getTime() + 5 * 60 * 60 * 1000); break
    }
    const parts = getRemainingDurationParts(resetTime, now)
    return parts ? formatResetDuration(parts) : t('admin.subscriptions.windowNotActive')
  }
  const formatDailyUsageWindow = (subscription: UserSubscription) => {
    if (isOneTimeDailyQuota(subscription) && subscription.expires_at) {
      const parts = getRemainingDurationParts(subscription.expires_at)
      return parts ? formatQuotaEndDuration(parts) : t('admin.subscriptions.windowNotActive')
    }
    return formatResetTime(subscription.daily_window_start, 'daily')
  }
  const clockSvg = <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>

  const usageCell = (row: UserSubscription) => {
    const group = row.group
    return <div className="min-w-0 space-y-2 sm:min-w-[280px]">
      {group?.five_hour_limit_usd ? <div className="usage-row">
        <div className="flex items-center gap-2">
          <span className="usage-label">{t('admin.subscriptions.fiveHour')}</span>
          <div className="h-1.5 flex-1 rounded-full bg-gray-200 dark:bg-dark-600">
            <div className={'console-data-mark h-1.5 rounded-full transition-all ' + getProgressClass(row.five_hour_usage_usd, group.five_hour_limit_usd)} style={{ width: getProgressWidth(row.five_hour_usage_usd, group.five_hour_limit_usd) }} />
          </div>
          <span className="usage-amount">&#36;{row.five_hour_usage_usd?.toFixed(2) || '0.00'}{' '}<span className="surface-muted">/</span>{' '}&#36;{group.five_hour_limit_usd?.toFixed(2)}</span>
        </div>
        {row.five_hour_window_start ? <div className="reset-info">{clockSvg}<span>{formatResetTime(row.five_hour_window_start, 'five_hour')}</span></div>
          : <div className="reset-info"><span>{t('admin.subscriptions.windowNotActive')}</span></div>}
      </div> : null}
      {group?.daily_limit_usd ? <div className="usage-row">
        <div className="flex items-center gap-2">
          <span className="usage-label">{t('admin.subscriptions.daily')}</span>
          <div className="h-1.5 flex-1 rounded-full bg-gray-200 dark:bg-dark-600">
            <div className={'console-data-mark h-1.5 rounded-full transition-all ' + getProgressClass(row.daily_usage_usd, group.daily_limit_usd)} style={{ width: getProgressWidth(row.daily_usage_usd, group.daily_limit_usd) }} />
          </div>
          <span className="usage-amount">&#36;{row.daily_usage_usd?.toFixed(2) || '0.00'}{' '}<span className="surface-muted">/</span>{' '}&#36;{group.daily_limit_usd?.toFixed(2)}</span>
        </div>
        {row.daily_window_start ? <div className="reset-info">{clockSvg}<span>{formatDailyUsageWindow(row)}</span></div> : null}
      </div> : null}
      {group?.weekly_limit_usd ? <div className="usage-row">
        <div className="flex items-center gap-2">
          <span className="usage-label">{t('admin.subscriptions.weekly')}</span>
          <div className="h-1.5 flex-1 rounded-full bg-gray-200 dark:bg-dark-600">
            <div className={'console-data-mark h-1.5 rounded-full transition-all ' + getProgressClass(row.weekly_usage_usd, group.weekly_limit_usd)} style={{ width: getProgressWidth(row.weekly_usage_usd, group.weekly_limit_usd) }} />
          </div>
          <span className="usage-amount">&#36;{row.weekly_usage_usd?.toFixed(2) || '0.00'}{' '}<span className="surface-muted">/</span>{' '}&#36;{group.weekly_limit_usd?.toFixed(2)}</span>
        </div>
        {row.weekly_window_start ? <div className="reset-info">{clockSvg}<span>{formatResetTime(row.weekly_window_start, 'weekly')}</span></div> : null}
      </div> : null}
      {group?.monthly_limit_usd ? <div className="usage-row">
        <div className="flex items-center gap-2">
          <span className="usage-label">{t('admin.subscriptions.monthly')}</span>
          <div className="h-1.5 flex-1 rounded-full bg-gray-200 dark:bg-dark-600">
            <div className={'console-data-mark h-1.5 rounded-full transition-all ' + getProgressClass(row.monthly_usage_usd, group.monthly_limit_usd)} style={{ width: getProgressWidth(row.monthly_usage_usd, group.monthly_limit_usd) }} />
          </div>
          <span className="usage-amount">&#36;{row.monthly_usage_usd?.toFixed(2) || '0.00'}{' '}<span className="surface-muted">/</span>{' '}&#36;{group.monthly_limit_usd?.toFixed(2)}</span>
        </div>
        {row.monthly_window_start ? <div className="reset-info">{clockSvg}<span>{formatResetTime(row.monthly_window_start, 'monthly')}</span></div> : null}
      </div> : null}
      {!group?.daily_limit_usd && !group?.weekly_limit_usd && !group?.monthly_limit_usd && !group?.five_hour_limit_usd ? <div className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-emerald-50 to-teal-50 px-3 py-2 dark:from-emerald-900/20 dark:to-teal-900/20">
        <span className="text-lg text-emerald-600 dark:text-emerald-400">∞</span>
        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{t('admin.subscriptions.unlimited')}</span>
      </div> : null}
    </div>
  }

  // Dialogs state
  const [showAssignModal, setShowAssignModal] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [batchAssignEnabled, setBatchAssignEnabled] = useState(false)
  const [assignUsers, setAssignUsers] = useState<AdminUser[]>([])
  const [userSearchKeyword, setUserSearchKeyword] = useState('')
  const [userSearchResults, setUserSearchResults] = useState<AdminUser[]>([])
  const [userSearchLoading, setUserSearchLoading] = useState(false)
  const [showUserDropdown, setShowUserDropdown] = useState(false)
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null)
  const [assignUserId, setAssignUserId] = useState<number | null>(null)
  const [assignGroupId, setAssignGroupId] = useState<number | null>(null)
  const [assignValidityDays, setAssignValidityDays] = useState<number | string>(30)
  const [batchAssignResult, setBatchAssignResult] = useState<BulkAssignSubscriptionResult | null>(null)
  const userSearchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const assignUserSearchRef = useRef<HTMLDivElement>(null)

  const [adjusting, setAdjusting] = useState<UserSubscription | null>(null)
  const [adjustMode, setAdjustMode] = useState<'days' | 'absolute' | 'windows'>('days')
  const [adjustDays, setAdjustDays] = useState<number | string>(30)
  const [adjustExpiresAtLocal, setAdjustExpiresAtLocal] = useState('')
  const [extendQuotaWindows, setExtendQuotaWindows] = useState<SubscriptionQuotaWindow[]>([])
  const [loadingExtendQuotaWindows, setLoadingExtendQuotaWindows] = useState(false)
  const [extendResets, setExtendResets] = useState<Record<SubscriptionQuotaWindow, string>>({ fiveHour: '', daily: '', weekly: '', monthly: '' })
  const [extendResetBaseline, setExtendResetBaseline] = useState<Record<SubscriptionQuotaWindow, string>>({ fiveHour: '', daily: '', weekly: '', monthly: '' })
  const [resettingSubscription, setResettingSubscription] = useState<UserSubscription | null>(null)
  const [resetQuotaWindows, setResetQuotaWindows] = useState<SubscriptionQuotaWindow[]>([])
  const [loadingResetQuotaWindows, setLoadingResetQuotaWindows] = useState(false)
  const [resetQuotaForm, setResetQuotaForm] = useState<QuotaWindows>({ fiveHour: false, daily: false, weekly: false, monthly: false })
  const [resettingQuota, setResettingQuota] = useState(false)
  const [revokingSubscription, setRevokingSubscription] = useState<UserSubscription | null>(null)
  const [restoringSubscription, setRestoringSubscription] = useState<UserSubscription | null>(null)
  const [bulkAction, setBulkAction] = useState<SubscriptionBulkAction | null>(null)
  const [bulkSubscriptions, setBulkSubscriptions] = useState<UserSubscription[]>([])
  const [bulkDays, setBulkDays] = useState('30')
  const [bulkWindows, setBulkWindows] = useState<QuotaWindows>({ fiveHour: true, daily: true, weekly: true, monthly: true })
  const operationKeys = useRef(new Map<string, string>())

  const groupOptions = [{ value: '', label: t('admin.subscriptions.allGroups') }, ...(groups.data ?? []).map(group => ({ value: group.id.toString(), label: group.name }))]
  const platformFilterOptions = [{ value: '', label: t('admin.subscriptions.allPlatforms') }, ...GROUP_PLATFORM_OPTIONS.map(option => ({ value: String(option.value), label: option.label }))]
  const statusOptions = [
    { value: '', label: t('admin.subscriptions.allStatus') },
    { value: 'active', label: t('admin.subscriptions.status.active') },
    { value: 'expired', label: t('admin.subscriptions.status.expired') },
    { value: 'revoked', label: t('admin.subscriptions.status.revoked') },
  ]
  const subscriptionGroupOptions = (groups.data ?? []).filter(group => group.subscription_type === 'subscription' && group.status === 'active').map(group => ({
    value: group.id, label: group.name, description: group.description ?? undefined, platform: group.platform, subscriptionType: group.subscription_type, rate: group.rate_multiplier,
  }))

  const clearSelection = () => setSelectedIds([])
  const selectedSubscriptions = rows.filter(row => selectedIds.includes(row.id))
  const bulkTargets = {
    extend: selectedSubscriptions.filter(row => ['active', 'expired'].includes(row.status)),
    reset_quota: selectedSubscriptions.filter(row => row.status === 'active'),
    revoke: selectedSubscriptions.filter(row => row.status === 'active'),
    restore: selectedSubscriptions.filter(row => row.status === 'revoked'),
  }
  const openBulkAction = (action: SubscriptionBulkAction) => {
    if (loading || bulkTargets[action].length === 0) return
    setBulkSubscriptions([...bulkTargets[action]])
    setBulkAction(action)
  }

  const handleSort = (key: string, order: 'asc' | 'desc') => { clearSelection(); setSort({ key, order }); pagination.setPage(1) }

  const columns: DataColumn<UserSubscription>[] = visibleColumns.map(column => {
    switch (column.key) {
      case 'user': return { key: 'user', label: column.label, render: (row: UserSubscription) => {
        const initial = userColumnMode === 'email' ? (row.user?.email?.charAt(0).toUpperCase() || '?') : (row.user?.username?.charAt(0).toUpperCase() || '?')
        const text = userColumnMode === 'email' ? (row.user?.email || t('admin.redeem.userPrefix', { id: row.user_id })) : (row.user?.username || t('admin.redeem.userPrefix', { id: row.user_id }))
        return <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-100/[0.15] dark:bg-primary-900/30">
            <span className="text-sm font-medium text-primary-700 dark:text-primary-300">{initial}</span>
          </div>
          <a href={`/admin/usage?user_id=${row.user_id}`} className="rounded font-medium text-gray-900 hover:text-primary-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:text-white dark:hover:text-primary-400 dark:focus-visible:ring-offset-dark-800">{text}</a>
        </div>
      } }
      case 'group': return { key: 'group', label: column.label, render: (row: UserSubscription) => row.group
        ? <GroupBadge className="max-w-full" name={row.group.name} platform={row.group.platform} subscriptionType={row.group.subscription_type} rateMultiplier={row.group.rate_multiplier} showRate={false} />
        : <span className="text-sm surface-muted">-</span> }
      case 'usage': return { key: 'usage', label: column.label, render: (row: UserSubscription) => usageCell(row) }
      case 'expires_at': return { key: 'expires_at', label: column.label, sortable: true, render: (row: UserSubscription) => row.expires_at ? <div>
        <span className={'text-sm ' + (isExpiringSoon(row.expires_at) ? 'text-orange-600 dark:text-orange-400' : 'surface-muted')}>{formatDateTimeToMinute(row.expires_at)}</span>
        {formatRemainingExpiry(row.expires_at) ? <div className="text-xs surface-muted">{formatRemainingExpiry(row.expires_at)}</div> : null}
      </div> : <span className="text-sm surface-muted">{t('admin.subscriptions.noExpiration')}</span> }
      case 'status': return { key: 'status', label: column.label, sortable: true, render: (row: UserSubscription) => <span className={'badge ' + (row.status === 'active' ? 'badge-success' : row.status === 'expired' ? 'badge-warning' : 'badge-danger')}>{t(`admin.subscriptions.status.${row.status}`)}</span> }
      case 'actions': return { key: 'actions', label: column.label, render: (row: UserSubscription) => <div className="table-actions">
        {row.status === 'active' || row.status === 'expired' ? <button data-test="adjust-subscription" onClick={() => void handleExtend(row)} className="table-action"><Icon name="calendar" size="sm" /><span className="text-xs">{t('admin.subscriptions.adjust')}</span></button> : null}
        {row.status === 'active' ? <button data-test="reset-quota" onClick={() => void handleResetQuota(row)} disabled={resettingQuota && resettingSubscription?.id === row.id} className="table-action table-action-warning"><Icon name="refresh" size="sm" /><span className="text-xs">{t('admin.subscriptions.resetQuota')}</span></button> : null}
        {row.status === 'active' ? <button onClick={() => setRevokingSubscription(row)} className="table-action table-action-danger"><Icon name="ban" size="sm" /><span className="text-xs">{t('admin.subscriptions.revoke')}</span></button> : null}
        {row.status === 'revoked' ? <button onClick={() => setRestoringSubscription(row)} className="table-action"><Icon name="refresh" size="sm" /><span className="text-xs">{t('admin.subscriptions.restore')}</span></button> : null}
      </div> }
      default: return { key: column.key, label: column.label, render: () => null }
    }
  })

  // Assign modal logic
  const resetAssignUsers = () => { setSelectedUser(null); setUserSearchKeyword(''); setUserSearchResults([]); setAssignUserId(null); setAssignUsers([]); setBatchAssignResult(null) }
  const closeAssignModal = () => {
    if (submitting) return
    setShowAssignModal(false); setBatchAssignEnabled(false); setAssignUsers([]); setBatchAssignResult(null); setAssignUserId(null); setAssignGroupId(null); setAssignValidityDays(30); setSelectedUser(null); setUserSearchKeyword(''); setUserSearchResults([]); setShowUserDropdown(false)
  }
  const searchAssignUsers = useCallback(async (keyword: string) => {
    if (!keyword) { setUserSearchResults([]); return }
    setUserSearchLoading(true)
    try {
      const result = await usersAPI.list(1, 30, { search: keyword, sort_by: 'email', sort_order: 'asc' })
      setUserSearchResults(result.items)
    } catch { setUserSearchResults([]) } finally { setUserSearchLoading(false) }
  }, [])
  const onUserSearchInput = (value: string) => {
    setUserSearchKeyword(value)
    if (selectedUser && value.trim() !== selectedUser.email) { setSelectedUser(null); setAssignUserId(null) }
    if (userSearchTimeout.current) clearTimeout(userSearchTimeout.current)
    const keyword = value.trim()
    if (!keyword) { setUserSearchResults([]); return }
    userSearchTimeout.current = setTimeout(() => { void searchAssignUsers(keyword) }, 300)
  }
  const selectUser = (user: AdminUser) => {
    if (submitting) return
    if (batchAssignEnabled) {
      if (assignUsers.length < 100 && !assignUsers.some(item => item.id === user.id)) setAssignUsers([...assignUsers, user])
      setUserSearchKeyword(''); setUserSearchResults([]); setShowUserDropdown(false); return
    }
    setSelectedUser(user); setUserSearchKeyword(user.email); setShowUserDropdown(false); setAssignUserId(user.id)
  }
  const clearUserSelection = () => { setSelectedUser(null); setUserSearchKeyword(''); setUserSearchResults([]); setAssignUserId(null) }

  const handleAssignSubscription = async () => {
    if (submitting) return
    if (batchAssignEnabled ? assignUsers.length === 0 : !assignUserId) { showToast('error', t('admin.subscriptions.pleaseSelectUser')); return }
    if (!assignGroupId) { showToast('error', t('admin.subscriptions.pleaseSelectGroup')); return }
    const days = Number(assignValidityDays)
    if (!Number.isInteger(days) || days < 1 || days > 36500) { showToast('error', t('admin.subscriptions.validityDaysRequired')); return }
    setSubmitting(true)
    try {
      if (batchAssignEnabled) {
        const result = await subscriptionsAPI.bulkAssign({ user_ids: assignUsers.map(user => user.id), group_id: assignGroupId, validity_days: days })
        setBatchAssignResult(result)
        const successIds = new Set(result.subscriptions.map(subscription => subscription.user_id))
        setAssignUsers(assignUsers.filter(user => !successIds.has(user.id)))
        if (result.success_count > 0) { showToast('success', t('admin.subscriptions.batchAssign.result', { success: result.success_count, failed: result.failed_count })); await subscriptions.refetch() }
        return
      }
      await subscriptionsAPI.assign({ user_id: assignUserId!, group_id: assignGroupId, validity_days: days })
      showToast('success', t('admin.subscriptions.subscriptionAssigned'))
      setSubmitting(false); closeAssignModal(); void subscriptions.refetch()
    } catch (error: any) {
      showToast('error', error?.response?.data?.detail || t('admin.subscriptions.failedToAssign'))
    } finally { setSubmitting(false) }
  }

  // Adjust / reset logic
  const resolveQuotaWindows = async (subscription: UserSubscription): Promise<SubscriptionQuotaWindow[]> => {
    if (subscription.group && typeof subscription.group.id === 'number') return configuredQuotaWindows(subscription.group)
    const detail = await subscriptionsAPI.getById(subscription.id)
    return configuredQuotaWindows(detail.group)
  }
  const handleExtend = async (subscription: UserSubscription) => {
    setAdjusting(subscription); setAdjustMode('days'); setAdjustDays(30); setAdjustExpiresAtLocal(subscription.expires_at ? toDateTimeLocalSeconds(new Date(subscription.expires_at)) : '')
    setExtendResets({ fiveHour: '', daily: '', weekly: '', monthly: '' }); setExtendResetBaseline({ fiveHour: '', daily: '', weekly: '', monthly: '' })
    setExtendQuotaWindows([]); setLoadingExtendQuotaWindows(true)
    try {
      const [windows, progress] = await Promise.all([resolveQuotaWindows(subscription), subscriptionsAPI.getProgress(subscription.id).catch(() => null)])
      setExtendQuotaWindows(windows)
      const oneTimeDaily = isOneTimeDailyQuota(subscription)
      const resetsByWindow: Record<SubscriptionQuotaWindow, string | null | undefined> = { fiveHour: progress?.five_hour?.resets_at, daily: oneTimeDaily ? null : progress?.daily?.resets_at, weekly: progress?.weekly?.resets_at, monthly: progress?.monthly?.resets_at }
      const nextResets = { ...extendResets }; const baseline = { ...extendResetBaseline }
      for (const window of windows) {
        const raw = resetsByWindow[window]
        if (!raw) continue
        const resetAt = new Date(raw)
        if (Number.isNaN(resetAt.getTime()) || resetAt.getTime() <= Date.now()) continue
        const local = toDateTimeLocalSeconds(resetAt)
        if (local === '') continue
        nextResets[window] = local; baseline[window] = local
      }
      setExtendResets(nextResets); setExtendResetBaseline(baseline)
    } catch {
      setExtendQuotaWindows([...ALL_QUOTA_WINDOWS])
    } finally { setLoadingExtendQuotaWindows(false) }
  }
  const closeExtendModal = () => { if (submitting) return; setAdjusting(null) }
  const handleExtendSubscription = async () => {
    if (!adjusting) return
    const request: ExtendSubscriptionRequest = {}
    const now = new Date()
    if (adjustMode === 'days') {
      const raw = adjustDays
      if (raw === '' || raw === null || raw === undefined || !Number.isFinite(Number(raw))) { showToast('error', t('admin.subscriptions.daysRequired')); return }
      const days = Number(raw)
      if (!Number.isInteger(days) || days === 0 || Math.abs(days) > 36500) { showToast('error', t('admin.subscriptions.adjustOutOfRange')); return }
      if (adjusting.expires_at) { const newExpiresAt = new Date(new Date(adjusting.expires_at).getTime() + days * 24 * 60 * 60 * 1000); if (newExpiresAt <= now) { showToast('error', t('admin.subscriptions.adjustWouldExpire')); return } }
      request.days = days
    } else if (adjustMode === 'absolute') {
      const expiresAt = parseLocalDateTime(adjustExpiresAtLocal)
      if (!expiresAt) { showToast('error', t('admin.subscriptions.expiresAtRequired')); return }
      if (expiresAt <= now) { showToast('error', t('admin.subscriptions.expiresAtMustBeFuture')); return }
      request.expires_at = expiresAt.toISOString()
    } else {
      for (const window of extendQuotaWindows) {
        const value = extendResets[window]
        if (!value || value === extendResetBaseline[window]) continue
        const resetAt = parseLocalDateTime(value)
        if (!resetAt || resetAt <= now) { showToast('error', t('admin.subscriptions.windowResetMustBeFuture')); return }
        if (adjusting.expires_at) { const expiresTime = new Date(adjusting.expires_at).getTime(); if (Number.isFinite(expiresTime) && resetAt.getTime() >= expiresTime) { showToast('error', t('admin.subscriptions.resetAfterExpiry', { time: formatDateTimeToMinute(toDateTimeLocalSeconds(new Date(adjusting.expires_at))) })); return } }
        if (window === 'daily' && isServerMidnight(resetAt) === false) { showToast('error', t('admin.subscriptions.dailyResetMustBeMidnight')); return }
        request[QUOTA_WINDOW_REQUEST_KEYS[window]] = resetAt.toISOString()
      }
      if (!request.five_hour_reset_at && !request.daily_reset_at && !request.weekly_reset_at && !request.monthly_reset_at) { showToast('error', t('admin.subscriptions.resetTimeRequired')); return }
    }
    setSubmitting(true)
    try {
      await subscriptionsAPI.extend(adjusting.id, request)
      showToast('success', t('admin.subscriptions.subscriptionAdjusted'))
      setAdjusting(null); void subscriptions.refetch()
    } catch (error: any) {
      showToast('error', error?.response?.data?.detail || error?.response?.data?.message || t('admin.subscriptions.failedToAdjust'))
    } finally { setSubmitting(false) }
  }
  const handleResetQuota = async (subscription: UserSubscription) => {
    setResettingSubscription(subscription); setResetQuotaWindows([]); setLoadingResetQuotaWindows(true)
    const initial: QuotaWindows = { fiveHour: false, daily: false, weekly: false, monthly: false }
    setResetQuotaForm(initial)
    try {
      const windows = await resolveQuotaWindows(subscription)
      setResetQuotaWindows(windows)
      const next = { ...initial }; for (const window of windows) next[window] = true
      setResetQuotaForm(next)
    } catch {
      setResetQuotaWindows([...ALL_QUOTA_WINDOWS])
      setResetQuotaForm({ fiveHour: true, daily: true, weekly: true, monthly: true })
    } finally { setLoadingResetQuotaWindows(false) }
  }
  const closeResetQuotaModal = () => { if (resettingQuota) return; setResettingSubscription(null) }
  const selectedResetWindows = resetQuotaWindows.filter(window => resetQuotaForm[window])
  const confirmResetQuota = async () => {
    if (!resettingSubscription || resettingQuota) return
    if (selectedResetWindows.length === 0) { showToast('error', t('admin.subscriptions.selectResetWindow')); return }
    setResettingQuota(true)
    try {
      await subscriptionsAPI.resetQuota(resettingSubscription.id, { five_hour: resetQuotaForm.fiveHour, daily: resetQuotaForm.daily, weekly: resetQuotaForm.weekly, monthly: resetQuotaForm.monthly })
      showToast('success', t('admin.subscriptions.quotaResetSuccess'))
      setResettingSubscription(null); await subscriptions.refetch()
    } catch (error: any) {
      showToast('error', error?.response?.data?.detail || t('admin.subscriptions.failedToResetQuota'))
    } finally { setResettingQuota(false) }
  }
  const confirmRevoke = async () => {
    if (!revokingSubscription) return
    try { await subscriptionsAPI.revoke(revokingSubscription.id); showToast('success', t('admin.subscriptions.subscriptionRevoked')); setRevokingSubscription(null); void subscriptions.refetch() }
    catch (error: any) { showToast('error', error?.response?.data?.detail || t('admin.subscriptions.failedToRevoke')) }
  }
  const confirmRestore = async () => {
    if (!restoringSubscription) return
    try { await subscriptionsAPI.restore(restoringSubscription.id); showToast('success', t('admin.subscriptions.subscriptionRestored')); setRestoringSubscription(null); void subscriptions.refetch() }
    catch (error: any) { showToast('error', error?.response?.data?.detail || t('admin.subscriptions.failedToRestore')) }
  }
  const executeBulkAction = async () => {
    if (!bulkAction) return
    const scope = bulkSubscriptions.map(row => row.id).sort((a, b) => a - b).join(',')
    const signature = `${bulkAction}:${bulkDays}:${JSON.stringify(bulkWindows)}`
    const idempotencyKey = subscriptionOperationKey(operationKeys.current, scope, signature, () => crypto.randomUUID())
    try {
      const result: SubscriptionBulkActionResult = await subscriptionsAPI.bulkAction({ subscription_ids: bulkSubscriptions.map(row => row.id), action: bulkAction, days: bulkAction === 'extend' ? Number(bulkDays) : undefined, five_hour: bulkWindows.fiveHour, daily: bulkWindows.daily, weekly: bulkWindows.weekly, monthly: bulkWindows.monthly }, idempotencyKey)
      operationKeys.current.delete(`${scope}:${signature}`)
      const successIds = result.results.filter(item => item.success).map(item => item.subscription_id)
      setSelectedIds(current => current.filter(id => !successIds.includes(id)))
      showToast('success', t('adminConsole.bulkSubscriptionActionCompleted', { defaultValue: 'Bulk subscription action completed' }))
      setBulkAction(null); await subscriptions.refetch()
    } catch (error: any) { showToast('error', error?.response?.data?.detail || error?.message || t('common.error')) }
  }

  const columnLabel = t('admin.users.columnSettings', { defaultValue: 'Columns' })
  const adjustModeOptions = [
    { value: 'days', label: t('admin.subscriptions.expiryModeDays') },
    { value: 'absolute', label: t('admin.subscriptions.expiryModeAbsolute') },
    { value: 'windows', label: t('admin.subscriptions.expiryModeWindows') },
  ]
  const browserTimeZone = getBrowserTimeZone()
  const extendExpiresAtLocal = adjusting?.expires_at ? toDateTimeLocalSeconds(new Date(adjusting.expires_at)) : ''
  const guideActionRows = [
    { action: t('admin.subscriptions.guide.actions.adjust'), desc: t('admin.subscriptions.guide.actions.adjustDesc') },
    { action: t('admin.subscriptions.guide.actions.resetQuota'), desc: t('admin.subscriptions.guide.actions.resetQuotaDesc') },
    { action: t('admin.subscriptions.guide.actions.revoke'), desc: t('admin.subscriptions.guide.actions.revokeDesc') },
  ]
  const filterGroupOptions = [{
    value: assignGroupId, label: '', description: '', platform: '', subscriptionType: 'subscription', rate: 0,
  }]
  void filterGroupOptions
  void getUserSelectionLabel

  const shouldCollapseFilters = isMobileLayout && 4 >= 3
  const activeFilterCount = filterUserKeyword.trim() ? 1 : 0
  return <div className={'table-page-layout workspace-page' + (isMobileLayout ? ' mobile-mode' : '')}>
    <div className="layout-section-fixed workspace-fixed">
      {shouldCollapseFilters ? <button type="button" className="mobile-filters-toggle" aria-expanded={mobileFiltersExpanded} onClick={() => setMobileFiltersExpanded(value => !value)}>
        <span className="flex items-center gap-2 font-medium">
          <Icon name="filter" size="sm" />
          <span>{t('common.filters')}</span>
          {activeFilterCount > 0 ? <span className="badge badge-primary">{activeFilterCount}</span> : null}
        </span>
        <span className="flex items-center gap-1 text-xs surface-muted">
          <span>{mobileFiltersExpanded ? t('common.hideFilters') : t('common.showFilters')}</span>
          <Icon name="chevronDown" size="sm" className={'transition-transform duration-200' + (mobileFiltersExpanded ? ' rotate-180' : '')} />
        </span>
      </button> : null}
      <div className={shouldCollapseFilters ? 'mt-3' + (mobileFiltersExpanded ? '' : ' mobile-filters-collapsed') : undefined}>
      <div className="filter-bar">
        <div className="filter-bar filter-bar--inline">
          <div className="filter-field filter-field--search relative" data-filter-user-search ref={filterSearchRef}>
            <Icon name="search" size="md" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={filterUserKeyword} type="text" placeholder={t('admin.users.searchUsersShort')} title={t('admin.users.searchUsers')} aria-label={t('admin.users.searchUsers')}
              className="input pl-10 pr-8" onChange={event => onFilterUserInput(event.target.value)} onFocus={() => setShowFilterUserDropdown(true)} />
            {selectedFilterUser ? <button type="button" onClick={clearFilterUser} title={t('common.clear')} className="absolute right-2 top-1/2 -translate-y-1/2 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"><Icon name="x" size="sm" strokeWidth={2} /></button> : null}
            {showFilterUserDropdown && (filterUserResults.length > 0 || filterUserKeyword) ? <div className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
              {filterUserLoading ? <div className="px-4 py-3 text-sm surface-muted">{t('common.loading')}</div>
                : filterUserResults.length === 0 && filterUserKeyword ? <div className="px-4 py-3 text-sm surface-muted">{t('common.noOptionsFound')}</div>
                  : filterUserResults.map(user => <button key={user.id} type="button" onClick={() => selectFilterUser(user)} className="w-full px-4 py-2 text-left text-sm hover:surface-hover surface-control">
                    <span className="font-medium text-gray-900 dark:text-white">{user.email}</span><span className="ml-2 surface-muted">#{user.id}</span>
                  </button>)}
            </div> : null}
          </div>
          <div className="filter-field"><Select value={filters.status} options={statusOptions} placeholder={t('admin.subscriptions.allStatus')} onChange={value => applyFilters({ status: String(value ?? '') })} /></div>
          <div className="filter-field"><Select value={filters.groupId} options={groupOptions} placeholder={t('admin.subscriptions.allGroups')} onChange={value => applyFilters({ groupId: String(value ?? '') })} /></div>
          <div className="filter-field"><Select value={filters.platform} options={platformFilterOptions} placeholder={t('admin.subscriptions.allPlatforms')} onChange={value => applyFilters({ platform: String(value ?? '') })} /></div>
        </div>
        <div className="filter-actions">
          <button onClick={() => void subscriptions.refetch()} disabled={loading} className="btn btn-secondary" title={t('common.refresh')}>
            <Icon name="refresh" size="md" className={loading ? 'animate-spin' : ''} />
          </button>
          <div className="relative" ref={columnDropdownRef}>
            <button onClick={() => setShowColumnDropdown(value => !value)} className="btn btn-secondary px-2 md:px-3" title={columnLabel}>
              <svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z" /></svg>
              <span className="hidden md:inline">{columnLabel}</span>
            </button>
            {showColumnDropdown ? <div role="dialog" aria-label={columnLabel} className="absolute right-0 z-50 mt-2 w-48 origin-top-right rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
              <div className="p-2">
                <div className="mb-2 border-b border-[var(--surface-edge)] pb-2">
                  <div className="px-3 py-1 text-xs font-medium surface-muted">{t('admin.subscriptions.columns.user')}</div>
                  <button onClick={() => setUserColumnMode('email')} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:surface-hover surface-control surface-muted">
                    <span>{t('admin.users.columns.email', { defaultValue: 'Email' })}</span>
                    {userColumnMode === 'email' ? <Icon name="check" size="sm" className="text-primary-500" /> : null}
                  </button>
                  <button onClick={() => setUserColumnMode('username')} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:surface-hover surface-control surface-muted">
                    <span>{t('admin.users.columns.username', { defaultValue: 'Username' })}</span>
                    {userColumnMode === 'username' ? <Icon name="check" size="sm" className="text-primary-500" /> : null}
                  </button>
                </div>
                {toggleableColumns.map(col => <button key={col.key} onClick={() => toggleColumn(col.key)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:surface-hover surface-control surface-muted">
                  <span>{col.label}</span>
                  {!hiddenColumns.has(col.key) ? <Icon name="check" size="sm" className="text-primary-500" /> : null}
                </button>)}
              </div>
            </div> : null}
          </div>
          <button onClick={() => setShowGuideModal(true)} className="btn btn-secondary" title={t('admin.subscriptions.guide.showGuide')}>
            <Icon name="questionCircle" size="md" />
          </button>
          <button onClick={() => setShowAssignModal(true)} className="btn btn-primary">
            <Icon name="plus" size="md" className="mr-2" />
            {t('admin.subscriptions.assignSubscription')}
          </button>
        </div>
      </div>
      {selectedIds.length > 0 ? <div className="mt-3 space-y-2 rounded-lg border border-primary-200 bg-primary-50/[0.15] p-3 dark:border-primary-800 dark:bg-primary-900/20" data-test="subscription-bulk-actions">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-2 text-sm font-medium text-primary-800 dark:text-primary-200">{t('admin.subscriptions.bulk.selected', { count: selectedIds.length })}</span>
          {bulkActions.map(action => <button key={action} type="button" className={action === 'revoke' ? 'btn btn-danger btn-sm' : 'btn btn-secondary btn-sm'} data-test={`bulk-${action}`} disabled={loading || bulkTargets[action].length === 0} onClick={() => openBulkAction(action)}>
            {t(`admin.subscriptions.bulk.${action}`)} ({bulkTargets[action].length})
          </button>)}
          <button type="button" className="btn btn-secondary btn-sm" onClick={clearSelection}>{t('admin.subscriptions.bulk.clearSelection')}</button>
        </div>
        <p className="text-xs surface-muted">{t('admin.subscriptions.bulk.selectionHint')}</p>
      </div> : null}
      </div>
    </div>
    <div className="layout-section-scrollable workspace-scroll">
      <div className="card table-scroll-container workspace-shell workspace-table-card">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={loading}>
          <DataTable<UserSubscription>
            columns={columns}
            data={rows}
            loading={loading}
            rowKey="id"
            selectable
            selectedKeys={selectedIds}
            onSelectionChange={keys => { const visibleIds = new Set(rows.map(row => row.id)); setSelectedIds(keys.filter((key): key is number => typeof key === 'number' && visibleIds.has(key))) }}
            selectionLabel={row => t('admin.subscriptions.bulk.selectSubscription', { id: row.id })}
            serverSideSort
            defaultSortKey="created_at"
            defaultSortOrder="desc"
            onSortChange={handleSort}
            emptyState={<EmptyState title={t('admin.subscriptions.noSubscriptionsYet')} description={t('admin.subscriptions.assignFirstSubscription')} action={<button className="btn btn-primary" onClick={() => setShowAssignModal(true)}>{t('admin.subscriptions.assignSubscription')}</button>} />}
          />
          {subscriptions.error ? <p role="alert" className="p-3 text-red-600">{(subscriptions.error as Error).message}</p> : null}
        </div>
      </div>
    </div>
    <div className="layout-section-fixed table-page-pagination workspace-fixed">
      {total > 0 ? <RecordPagination total={total} page={pagination.page} pageSize={pagination.pageSize}
        onPageChange={next => { clearSelection(); pagination.setPage(next) }}
        onPageSizeChange={size => { clearSelection(); pagination.setPagination(1, size) }} /> : null}
    </div>

    {/* Assign Subscription Modal */}
    <Dialog open={showAssignModal} onClose={closeAssignModal} title={t('admin.subscriptions.assignSubscription')} width="normal"
      footer={<div className="flex justify-end gap-3">
        <button onClick={closeAssignModal} type="button" disabled={submitting} className="btn btn-secondary">{batchAssignResult ? t('common.close') : t('common.cancel')}</button>
        <button type="submit" form="assign-subscription-form" disabled={submitting || (batchAssignEnabled && assignUsers.length === 0)} className="btn btn-primary">
          {submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg> : null}
          {submitting ? t('admin.subscriptions.assigning') : t('admin.subscriptions.assign')}
        </button>
      </div>}>
      <form id="assign-subscription-form" onSubmit={event => { event.preventDefault(); void handleAssignSubscription() }} className="space-y-5">
        <label className="flex items-center gap-2 text-sm surface-muted">
          <input type="checkbox" checked={batchAssignEnabled} disabled={submitting} onChange={event => { setBatchAssignEnabled(event.target.checked); resetAssignUsers() }} />
          {t('admin.subscriptions.batchAssign.enable')}
        </label>
        {batchAssignEnabled ? <p className="input-hint">{t('admin.subscriptions.batchAssign.hint')}</p> : null}
        <div>
          <label className="input-label">{t('admin.subscriptions.form.user')}</label>
          <div className="relative" data-assign-user-search ref={assignUserSearchRef}>
            <input value={userSearchKeyword} type="text" disabled={submitting || (batchAssignEnabled && assignUsers.length >= 100)} className="input pr-8" placeholder={t('admin.usage.searchUserPlaceholder')}
              onChange={event => onUserSearchInput(event.target.value)} onFocus={() => setShowUserDropdown(true)} />
            {selectedUser ? <button onClick={clearUserSelection} type="button" className="absolute right-2 top-1/2 -translate-y-1/2 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"><Icon name="x" size="sm" strokeWidth={2} /></button> : null}
            {showUserDropdown && (userSearchResults.length > 0 || userSearchKeyword) ? <div className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
              {userSearchLoading ? <div className="px-4 py-3 text-sm surface-muted">{t('common.loading')}</div>
                : userSearchResults.length === 0 && userSearchKeyword ? <div className="px-4 py-3 text-sm surface-muted">{t('common.noOptionsFound')}</div>
                  : userSearchResults.map(user => <button key={user.id} type="button" disabled={submitting || (batchAssignEnabled && assignUsers.some(selected => selected.id === user.id))} onClick={() => selectUser(user)} className="w-full px-4 py-2 text-left text-sm hover:surface-hover disabled:opacity-50 surface-control">
                    <span className="font-medium text-gray-900 dark:text-white">{user.email}</span><span className="ml-2 surface-muted">#{user.id}</span>
                  </button>)}
            </div> : null}
          </div>
          {batchAssignEnabled && assignUsers.length > 0 ? <div className="mt-2 space-y-2" data-test="assign-users">
            <p className="text-sm surface-muted">{t('admin.subscriptions.batchAssign.selected', { count: assignUsers.length })}</p>
            <ul className="max-h-40 space-y-1 overflow-y-auto">{assignUsers.map(user => <li key={user.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-edge)] surface-inset px-3 py-1 text-sm">
              <span className="truncate">{user.email} <span className="surface-muted">#{user.id}</span></span>
              <button type="button" disabled={submitting} aria-label={t('admin.subscriptions.batchAssign.removeUser', { email: user.email })} onClick={() => setAssignUsers(assignUsers.filter(selected => selected.id !== user.id))}><Icon name="x" size="sm" /></button>
            </li>)}</ul>
          </div> : null}
        </div>
        <div>
          <label className="input-label">{t('admin.subscriptions.form.group')}</label>
          <Select value={assignGroupId} disabled={submitting} options={subscriptionGroupOptions} placeholder={t('admin.subscriptions.selectGroup')}
            onChange={value => setAssignGroupId(typeof value === 'number' ? value : value ? Number(value) : null)}
            renderSelected={option => option ? <GroupBadge name={String(option.label)} platform={(option as any).platform} subscriptionType={(option as any).subscriptionType} rateMultiplier={(option as any).rate} /> : <span className="surface-muted">{t('admin.subscriptions.selectGroup')}</span>}
            renderOption={(option, selected) => <GroupOptionItem name={String(option.label)} description={(option as any).description} platform={(option as any).platform} subscriptionType={(option as any).subscriptionType} rate={(option as any).rate} selected={selected} />} />
          <p className="input-hint">{t('admin.subscriptions.groupHint')}</p>
        </div>
        <div>
          <label className="input-label">{t('admin.subscriptions.form.validityDays')}</label>
          <input value={assignValidityDays} type="number" min="1" max="36500" step="1" disabled={submitting} className="input" onChange={event => setAssignValidityDays(event.target.value === '' ? '' : Number(event.target.value))} />
          <p className="input-hint">{t('admin.subscriptions.validityHint')}</p>
        </div>
        {batchAssignResult ? <div className="space-y-2 text-sm" role="status" data-test="batch-assign-result">
          <p>{t('admin.subscriptions.batchAssign.result', { success: batchAssignResult.success_count, failed: batchAssignResult.failed_count })}</p>
          {batchAssignResult.errors.length ? <ul className="max-h-40 space-y-1 overflow-y-auto text-red-600 dark:text-red-400">{batchAssignResult.errors.map((error, index) => <li key={index}>{error}</li>)}</ul> : null}
          {batchAssignResult.failed_count > 0 ? <p className="input-hint">{t('admin.subscriptions.batchAssign.retryHint')}</p> : null}
        </div> : null}
      </form>
    </Dialog>

    {/* Adjust Subscription Modal */}
    <Dialog open={!!adjusting} onClose={closeExtendModal} title={t('admin.subscriptions.adjustSubscription')} width="normal"
      footer={adjusting ? <div className="flex justify-end gap-3">
        <button onClick={closeExtendModal} type="button" className="btn btn-secondary">{t('common.cancel')}</button>
        <button type="submit" form="extend-subscription-form" disabled={submitting} className="btn btn-primary">{submitting ? t('admin.subscriptions.adjusting') : t('admin.subscriptions.adjust')}</button>
      </div> : undefined}>
      {adjusting ? <form id="extend-subscription-form" onSubmit={event => { event.preventDefault(); void handleExtendSubscription() }} className="space-y-5">
        <div className="rounded-lg surface-inset p-4">
          <p className="text-sm surface-muted">{t('admin.subscriptions.adjustingFor')} <span className="font-medium text-gray-900 dark:text-white">{adjusting.user?.email}</span></p>
          <p className="mt-1 text-sm surface-muted">{t('admin.subscriptions.currentExpiration')}: <span className="font-medium text-gray-900 dark:text-white">{adjusting.expires_at ? formatDateTimeToMinute(adjusting.expires_at) : t('admin.subscriptions.noExpiration')}</span></p>
          {adjusting.expires_at ? <p className="mt-1 text-sm surface-muted">{t('admin.subscriptions.remainingDays')}: <span className="font-medium text-gray-900 dark:text-white">{getDaysRemaining(adjusting.expires_at) ?? 0}</span></p> : null}
        </div>
        <div>
          <label className="input-label">{t('admin.subscriptions.form.adjustMode')}</label>
          <Select value={adjustMode} data-test="extend-adjust-mode" options={adjustModeOptions} searchable={false} ariaLabel={t('admin.subscriptions.form.adjustMode')} onChange={value => setAdjustMode(value as typeof adjustMode)} />
        </div>
        {adjustMode === 'days' ? <div>
          <label className="input-label">{t('admin.subscriptions.form.adjustDays')}</label>
          <input value={adjustDays} data-test="extend-days" type="number" className="input text-center" placeholder={t('admin.subscriptions.adjustDaysPlaceholder')} onChange={event => setAdjustDays(event.target.value === '' ? '' : Number(event.target.value))} />
          <p className="input-hint">{t('admin.subscriptions.adjustHint')}</p>
        </div> : adjustMode === 'absolute' ? <div>
          <label className="input-label">{t('admin.subscriptions.form.expiresAt')}</label>
          <DateTimePicker value={adjustExpiresAtLocal} onChange={setAdjustExpiresAtLocal} type="datetime-local" step="1" aria-label={t('admin.subscriptions.form.expiresAt')} />
          <p className="input-hint">{t('admin.subscriptions.expiresAtHint', { timezone: browserTimeZone })}</p>
        </div> : <div className="space-y-3">
          <p className="input-label">{t('admin.subscriptions.form.windowResets')}</p>
          <p className="input-hint">{t('admin.subscriptions.windowResetHint')}</p>
          {loadingExtendQuotaWindows ? <p className="text-sm surface-muted">{t('admin.subscriptions.loadingQuotaWindows')}</p>
            : extendQuotaWindows.length === 0 ? <p className="text-sm surface-muted">{t('admin.subscriptions.extendNoQuotaWindows')}</p>
              : <>{extendQuotaWindows.map(window => <div key={window}>
                <label className="input-label">{t(`admin.subscriptions.form.${window}Reset`)}</label>
                <DateTimePicker value={extendResets[window]} onChange={value => setExtendResets(previous => ({ ...previous, [window]: value }))} type="datetime-local" step="1" max={extendExpiresAtLocal || undefined} aria-label={t(`admin.subscriptions.form.${window}Reset`)} />
              </div>)}
              {extendExpiresAtLocal ? <p className="input-hint">{t('admin.subscriptions.resetBeforeExpiry', { time: formatDateTimeToMinute(extendExpiresAtLocal) })}</p> : null}</>}
        </div>}
      </form> : null}
    </Dialog>

    {/* Revoke / Restore confirmation */}
    <ConfirmDialog open={!!revokingSubscription} onClose={() => setRevokingSubscription(null)} onConfirm={() => void confirmRevoke()} title={t('admin.subscriptions.revokeSubscription')}
      message={t('admin.subscriptions.revokeConfirm', { user: revokingSubscription?.user?.email })} confirmText={t('admin.subscriptions.revoke')} cancelText={t('common.cancel')} danger />
    <ConfirmDialog open={!!restoringSubscription} onClose={() => setRestoringSubscription(null)} onConfirm={() => void confirmRestore()} title={t('admin.subscriptions.restoreSubscription')}
      message={t('admin.subscriptions.restoreConfirm', { user: restoringSubscription?.user?.email })} confirmText={t('admin.subscriptions.restore')} cancelText={t('common.cancel')} />

    {/* Reset Quota Modal */}
    <Dialog open={!!resettingSubscription} onClose={closeResetQuotaModal} title={t('admin.subscriptions.resetQuotaTitle')} width="narrow"
      footer={resettingSubscription ? <div className="flex justify-end gap-3">
        <button type="button" className="btn btn-secondary" disabled={resettingQuota} onClick={closeResetQuotaModal}>{t('common.cancel')}</button>
        <button type="submit" form="reset-quota-form" className="btn btn-primary" disabled={resettingQuota || loadingResetQuotaWindows || selectedResetWindows.length === 0}>{resettingQuota ? t('common.processing') : t('admin.subscriptions.resetQuota')}</button>
      </div> : undefined}>
      {resettingSubscription ? <form id="reset-quota-form" data-test="reset-quota-form" className="space-y-4" onSubmit={event => { event.preventDefault(); void confirmResetQuota() }}>
        <p className="text-sm surface-muted">{t('admin.subscriptions.resetQuotaConfirm', { user: resettingSubscription.user?.email })}</p>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium surface-muted">{t('admin.subscriptions.bulk.resetWindows')}</legend>
          {loadingResetQuotaWindows ? <p className="text-sm surface-muted">{t('admin.subscriptions.loadingQuotaWindows')}</p>
            : resetQuotaWindows.length === 0 ? <p className="text-sm surface-muted">{t('admin.subscriptions.noQuotaWindows')}</p>
              : <div className="flex flex-wrap gap-5">{resetQuotaWindows.map(window => <label key={window} className="flex items-center gap-2 text-sm surface-muted">
                <input type="checkbox" checked={resetQuotaForm[window]} name={window} disabled={resettingQuota} className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500" onChange={event => setResetQuotaForm(previous => ({ ...previous, [window]: event.target.checked }))} />
                {t(`admin.subscriptions.${window}`)}
              </label>)}</div>}
          {!loadingResetQuotaWindows && resetQuotaWindows.length > 0 ? <p className="text-xs surface-muted">{t('admin.subscriptions.bulk.resetHint')}</p> : null}
        </fieldset>
      </form> : null}
    </Dialog>

    {/* Bulk action dialog */}
    <Dialog open={!!bulkAction} onClose={() => setBulkAction(null)} title={`${bulkAction ?? ''} · ${bulkSubscriptions.length}`} width="normal"
      footer={<div className="flex justify-end gap-3">
        <button type="button" className="btn btn-secondary" onClick={() => setBulkAction(null)}>{t('common.cancel')}</button>
        <button type="button" className="btn btn-primary" onClick={() => void executeBulkAction()}>{t('common.confirm')}</button>
      </div>}>
      <div className="space-y-3">
        {bulkAction === 'extend' ? <Input label={t('adminConsole.additionalDays', { defaultValue: 'Additional days' })} type="number" min={1} value={bulkDays} onChange={setBulkDays} /> : null}
        {bulkAction === 'reset_quota' ? <div className="space-y-2">{ALL_QUOTA_WINDOWS.map(window => <label key={window} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bulkWindows[window]} onChange={event => setBulkWindows({ ...bulkWindows, [window]: event.target.checked })} />{t(`admin.subscriptions.${window}`)}</label>)}</div> : null}
        <p className="text-sm surface-muted">{t('admin.subscriptions.bulk.selectionHint')}</p>
      </div>
    </Dialog>

    {/* Subscription Guide Modal */}
    {showGuideModal ? createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={event => { if (event.target === event.currentTarget) setShowGuideModal(false) }}>
      <div className="fixed inset-0 surface-overlay" onClick={() => setShowGuideModal(false)} />
      <div className="relative max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6 shadow-2xl surface-panel">
        <button type="button" className="absolute right-4 top-4 hover:text-gray-600 dark:hover:text-gray-200 surface-control surface-muted" onClick={() => setShowGuideModal(false)}>
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
        <h2 className="mb-4 text-lg font-bold text-gray-900 dark:text-white">{t('admin.subscriptions.guide.title')}</h2>
        <p className="mb-5 text-sm surface-muted">{t('admin.subscriptions.guide.subtitle')}</p>
        <div className="mb-5">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-100/[0.15] text-xs font-bold text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">1</span>
            {t('admin.subscriptions.guide.step1.title')}
          </h3>
          <ol className="ml-8 list-decimal space-y-1 text-sm surface-muted">
            <li>{t('admin.subscriptions.guide.step1.line1')}</li><li>{t('admin.subscriptions.guide.step1.line2')}</li><li>{t('admin.subscriptions.guide.step1.line3')}</li>
          </ol>
          <div className="ml-8 mt-2"><a href="/admin/groups" onClick={() => setShowGuideModal(false)} className="inline-flex items-center gap-1 text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300">
            {t('admin.subscriptions.guide.step1.link')}<Icon name="arrowRight" size="xs" />
          </a></div>
        </div>
        <div className="mb-5">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-100/[0.15] text-xs font-bold text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">2</span>
            {t('admin.subscriptions.guide.step2.title')}
          </h3>
          <ol className="ml-8 list-decimal space-y-1 text-sm surface-muted">
            <li>{t('admin.subscriptions.guide.step2.line1')}</li><li>{t('admin.subscriptions.guide.step2.line2')}</li><li>{t('admin.subscriptions.guide.step2.line3')}</li>
          </ol>
        </div>
        <div className="mb-5">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-100/[0.15] text-xs font-bold text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">3</span>
            {t('admin.subscriptions.guide.step3.title')}
          </h3>
          <div className="record-table-scroll ml-8 overflow-hidden rounded-lg border border-[var(--surface-edge)]">
            <table className="record-table w-full text-sm"><tbody>
              {guideActionRows.map((row, index) => <tr key={index} className="border-b border-[var(--surface-edge)] last:border-0">
                <td className="whitespace-nowrap surface-inset px-3 py-2 font-medium surface-muted">{row.action}</td>
                <td className="px-3 py-2 surface-muted">{row.desc}</td>
              </tr>)}
            </tbody></table>
          </div>
        </div>
        <div className="rounded-lg bg-blue-50/[0.15] p-3 text-xs text-blue-700 dark:bg-blue-900/20 dark:text-blue-300">{t('admin.subscriptions.guide.tip')}</div>
        <div className="mt-4 text-right"><button type="button" className="btn btn-primary btn-sm" onClick={() => setShowGuideModal(false)}>{t('common.close')}</button></div>
      </div>
    </div>, document.body) : null}
  </div>
}
