import attributesAPI from '@/api/admin/userAttributes'
import { useAppStore } from '@/stores/app'
import { assertSupportGeneration } from './safety'
import { supportRequestGeneration } from '@/utils/adminSupportContext'
import { useAdminListCache } from './hooks'
import { AttributeDialog, formatAttribute, QuotaCell } from './UserListFields'
type DetailTab = 'keys' | 'history' | 'groups'
import { ActionMenu } from '@/components/common/ActionMenu'
import { Icon } from '@/components/common/Icon'
import { DataTable as RecordDataTable } from '@/components/common/DataTable'
import { buildApiKeyGroupFilterOptions } from './apiKeyGroupFilterOptions'
import { Pagination as RecordPagination } from '@/components/common/Pagination'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import usersAPI from '@/api/admin/users'
import groupsAPI from '@/api/admin/groups'
import dashboardAPI from '@/api/admin/dashboard'
import type { AdminUser } from '@/types'
import { Dialog, ConfirmDialog, Popover } from '@/components/common/overlay'
import { Button, Checkbox, Input, Textarea } from '@/components/common/primitives'
import { formatCurrency, formatDateTime, formatDate, formatNumber } from '@/utils/format'
import { DataTable, FilterField, Pagination, Select, SortButton, StatusBadge, type Column } from './AdminUI'
import { useAdminMutation, useAdminQuery, usePageState } from './hooks'

interface UserDraft { id?: number; email: string; password: string; username: string; notes: string; role: 'admin' | 'user'; balance: string; concurrency: number; rpm_limit: number; status: 'active' | 'disabled'; attributes?: Record<number, string> }
const emptyDraft: UserDraft = { email: '', password: '', username: '', notes: '', role: 'user', balance: '', concurrency: 1, rpm_limit: 0, status: 'active' }
const DEFAULT_HIDDEN_COLUMNS = ['notes', 'groups', 'subscriptions', 'usage', 'concurrency', 'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity', 'balance_platform_quota']
const VERSION_NEW_HIDDEN_COLUMNS: Record<number, string[]> = { 2: ['usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity'], 3: ['balance_platform_quota'] }
const SORTABLE_COLUMNS = new Set(['email', 'id', 'username', 'role', 'balance', 'concurrency', 'status', 'last_used_at', 'last_active_at', 'created_at'])
type UsageSort = { key: string; metric: 'today' | 'total'; order: 'asc' | 'desc' } | null
const USAGE_COLUMNS = ['usage', 'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity']

function loadUsageSort(): UsageSort {
  try {
    const saved = JSON.parse(localStorage.getItem('admin-users-usage-sort') || 'null') as { key?: string; metric?: string; order?: string } | null
    if (saved?.key && USAGE_COLUMNS.includes(saved.key)) return { key: saved.key, metric: saved.metric === 'total' ? 'total' : 'today', order: saved.order === 'asc' ? 'asc' : 'desc' }
  } catch { /* Invalid preferences use server-default ordering. */ }
  return null
}

function loadSort(): { key: string; order: 'asc' | 'desc' } {
  try {
    const saved = JSON.parse(localStorage.getItem('admin-users-table-sort') || 'null') as { key?: string; order?: string } | null
    if (saved && SORTABLE_COLUMNS.has(saved.key || '')) return { key: saved.key!, order: saved.order === 'asc' ? 'asc' : 'desc' }
  } catch { /* Invalid preferences use the default sort. */ }
  return { key: 'created_at', order: 'desc' }
}

function loadHiddenColumns(): Set<string> {
  const hidden = new Set<string>()
  try {
    const saved = localStorage.getItem('user-hidden-columns')
    if (saved) {
      JSON.parse(saved).filter((key: unknown) => typeof key === 'string' && key !== 'last_login_at').forEach((key: string) => hidden.add(key))
      const storedVersion = Number(localStorage.getItem('user-column-settings-version') || 1)
      for (let version = storedVersion + 1; version <= 3; version++) (VERSION_NEW_HIDDEN_COLUMNS[version] || []).forEach(key => hidden.add(key))
    } else DEFAULT_HIDDEN_COLUMNS.forEach(key => hidden.add(key))
  } catch { DEFAULT_HIDDEN_COLUMNS.forEach(key => hidden.add(key)) }
  return hidden
}

function loadFilters() {
  try {
    const values = JSON.parse(localStorage.getItem('user-filter-values') || '{}') as { role?: string; status?: string; group?: string; apiKeyGroup?: number; attributes?: Record<number,string> }
    const visible = JSON.parse(localStorage.getItem('user-visible-filters') || '[]') as unknown[]
    return { group: typeof values.group === 'string' ? values.group : '', apiKeyGroup: typeof values.apiKeyGroup === 'number' ? String(values.apiKeyGroup) : '', attributes:values.attributes ?? {}, role: values.role === 'admin' || values.role === 'user' ? values.role : '', status: values.status === 'active' || values.status === 'disabled' ? values.status : '', visible: visible.filter((key): key is string => typeof key === 'string') }
  } catch { return { group:'', apiKeyGroup:'', attributes:{}, role: '', status: '', visible: [] } }
}


function generateRandomPasswordValue(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*'
  let password = ''
  for (let index = 0; index < 16; index += 1) password += chars.charAt(Math.floor(Math.random() * chars.length))
  return password
}

export default function UsersPage() {
  const { t } = useTranslation()
  const pagination = usePageState()
  const [savedFilters] = useState(loadFilters)
  const [appliedSearch, setAppliedSearch] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [showFilterDropdown, setShowFilterDropdown] = useState(false)
  const [showColumnDropdown, setShowColumnDropdown] = useState(false)
  const filterDropdownRef = useRef<HTMLDivElement>(null)
  const columnDropdownRef = useRef<HTMLDivElement>(null)
  const [isMobileLayout, setIsMobileLayout] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024)
  const [mobileFiltersExpanded, setMobileFiltersExpanded] = useState(false)
  const [detailTab, setDetailTab] = useState<DetailTab>('keys')
  const [group, setGroup] = useState(savedFilters.group)
  const [apiKeyGroup, setApiKeyGroup] = useState(savedFilters.apiKeyGroup)
  const [attributes, setAttributes] = useState<Record<number,string>>(savedFilters.attributes)
  const { refresh } = useAdminListCache(['admin-users'])
  const [status, setStatus] = useState(savedFilters.status)
  const [role, setRole] = useState(savedFilters.role)
  const [visibleFilters, setVisibleFilters] = useState<string[]>(savedFilters.visible)
  const [sort, setSort] = useState(loadSort)
  const [usageSort, setUsageSort] = useState<UsageSort>(loadUsageSort)
  const [hiddenColumns, setHiddenColumns] = useState(loadHiddenColumns)
  const [selected, setSelected] = useState<number[]>([])
  const [draft, setDraft] = useState<UserDraft | null>(null)
  const [balanceUser, setBalanceUser] = useState<AdminUser | null>(null)
  const [balance, setBalance] = useState('0')
  const [balanceOperation, setBalanceOperation] = useState<'set' | 'add' | 'subtract'>('set')
  const [balanceNotes, setBalanceNotes] = useState('')
  const [deleteUser, setDeleteUser] = useState<AdminUser | null>(null)
  const [detailUser, setDetailUser] = useState<AdminUser | null>(null)
  const [batch, setBatch] = useState(false)
  const [batchConcurrency, setBatchConcurrency] = useState('1')
  const [batchRpm, setBatchRpm] = useState('0')
  const users = useAdminQuery(['admin-users', pagination.page, pagination.pageSize, appliedSearch, status, role, group, apiKeyGroup, attributes, sort, usageSort], signal => usersAPI.list(pagination.page, pagination.pageSize, { group_name:group || undefined, api_key_group_id:apiKeyGroup ? Number(apiKeyGroup) : undefined, include_subscriptions:true, attributes, search: appliedSearch || undefined, status: status as 'active' | 'disabled' | undefined, role: role as 'admin' | 'user' | undefined, sort_by: usageSort ? `${usageSort.key}_${usageSort.metric}` : sort.key, sort_order: usageSort?.order ?? sort.order }, { signal }))
  const groups = useAdminQuery(['admin-users-groups'], groupsAPI.getAllIncludingInactive)
  const userIds = (users.data?.items ?? []).map(user => user.id)
  const hasVisibleUsage = USAGE_COLUMNS.some(key => !hiddenColumns.has(key))
  const usageStats = useAdminQuery(['admin-users-usage', userIds.join(','), hasVisibleUsage], () => dashboardAPI.getBatchUsersUsage(userIds), hasVisibleUsage && userIds.length > 0)
  useEffect(() => { try { if (usageSort) localStorage.setItem('admin-users-usage-sort', JSON.stringify(usageSort)); else localStorage.removeItem('admin-users-usage-sort') } catch { /* Preferences are optional. */ } }, [usageSort])
  useEffect(() => { try { localStorage.setItem('admin-users-table-sort', JSON.stringify(sort)) } catch { /* Preferences are optional. */ } }, [sort])
  useEffect(() => { try { localStorage.setItem('user-hidden-columns', JSON.stringify([...hiddenColumns])); localStorage.setItem('user-column-settings-version', '3') } catch { /* Preferences are optional. */ } }, [hiddenColumns])
  useEffect(() => { try { localStorage.setItem('user-visible-filters', JSON.stringify(visibleFilters)); localStorage.setItem('user-filter-values', JSON.stringify({ role, status, group, apiKeyGroup: apiKeyGroup ? Number(apiKeyGroup) : null, attributes })) } catch { /* Preferences are optional. */ } }, [visibleFilters, role, status, group, apiKeyGroup, attributes])

  useEffect(() => {
    const timer = window.setTimeout(() => { setAppliedSearch(searchQuery.trim()); pagination.setPage(1) }, 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery])
  useEffect(() => {
    const onResize = () => setIsMobileLayout(window.innerWidth < 1024)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(target)) setShowFilterDropdown(false)
      if (columnDropdownRef.current && !columnDropdownRef.current.contains(target)) setShowColumnDropdown(false)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [])
  const save = useAdminMutation({ mutate: async (value: UserDraft) => value.id ? (await usersAPI.update(value.id, { email: value.email, username: value.username || undefined, notes: value.notes, role: value.role, concurrency: value.concurrency, rpm_limit: value.rpm_limit, status: value.status, ...(value.password ? { password: value.password } : {}) }), value.attributes && Object.keys(value.attributes).length > 0 && (attributesAPI as any).updateUserAttributeValues ? await (attributesAPI as any).updateUserAttributeValues(value.id, value.attributes) : undefined) : usersAPI.create({ email: value.email, password: value.password, username: value.username || undefined, notes: value.notes, role: value.role, concurrency: value.concurrency, rpm_limit: value.rpm_limit, ...(value.balance.trim() !== '' ? { balance: Number(value.balance) } : {}) }), successMessage: t('adminConsole.userSaved', { defaultValue: 'User saved' }), onSuccess: () => { setDraft(null); void refresh() } })
  const adjustBalance = useAdminMutation({ mutate: () => usersAPI.updateBalance(balanceUser!.id, Number(balance), balanceOperation, balanceNotes), successMessage: t('adminConsole.balanceUpdated', { defaultValue: 'Balance updated' }), onSuccess: () => { setBalanceUser(null); void refresh() } })
  const remove = useAdminMutation({ mutate: (user: AdminUser) => usersAPI.delete(user.id), successMessage: t('adminConsole.userDeleted', { defaultValue: 'User deleted' }), onSuccess: () => { setDeleteUser(null); void refresh() } })
  const updateLimits = useAdminMutation({ mutate: () => usersAPI.batchUpdateLimits({ user_ids: selected, concurrency: Number(batchConcurrency), rpm_limit: Number(batchRpm) }), successMessage: t('adminConsole.userLimitsUpdated', { defaultValue: 'User limits updated' }), onSuccess: () => { setSelected([]); setBatch(false); void refresh() } })
  const toggle = useAdminMutation({ mutate: (user: AdminUser) => usersAPI.toggleStatus(user.id, user.status === 'active' ? 'disabled' : 'active'), successMessage: t('adminConsole.userStatusUpdated', { defaultValue: 'User status updated' }), onSuccess: () => void refresh() })
  const toggleSort = (key: string) => { setUsageSort(null); pagination.setPage(1); setSort(current => ({ key, order: current.key === key && current.order === 'asc' ? 'desc' : 'asc' })) }
  const toggleUsageSort = (key: string, metric: 'today' | 'total') => { setUsageSort(current => current?.key === key && current.metric === metric ? current.order === 'desc' ? { key, metric, order: 'asc' } : null : { key, metric, order: 'desc' }); pagination.setPage(1) }
  const toggleColumn = (key: string) => setHiddenColumns(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const toggleFilter = (key: string) => setVisibleFilters(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key])
  const edit = (user: AdminUser) => {
    setDraft({ id: user.id, email: user.email, password: '', username: user.username, notes: user.notes ?? '', role: user.role, balance: user.balance != null ? String(user.balance) : '', concurrency: user.concurrency, rpm_limit: user.rpm_limit ?? 0, status: user.status, attributes: {} })
    const getValues = (attributesAPI as any).getUserAttributeValues
    if (typeof getValues === 'function') {
      void getValues(user.id).then((items: Array<{ attribute_id: number; value: string }>) => {
        const map: Record<number, string> = {}
        for (const item of items) map[item.attribute_id] = item.value
        setDraft(current => current && current.id === user.id ? { ...current, attributes: map } : current)
      }).catch(() => {})
    }
  }
  const usageLabels = { usage_anthropic: 'usageAnthropic', usage_openai: 'usageOpenAI', usage_gemini: 'usageGemini', usage_antigravity: 'usageAntigravity' } as const
  const [pendingDelete, setPendingDelete] = useState<number[]>([])
  const toast = useAppStore(state => state.showToast)
  const bulkDelete = useAdminMutation({
    mutate: async (ids: number[]) => {
      const generation = supportRequestGeneration()
      const deleted = new Set<number>()
      for (const id of ids) {
        assertSupportGeneration(generation)
        try { await usersAPI.delete(id); deleted.add(id) } catch { /* Failed rows stay selected. */ }
      }
      return deleted
    },
    onSuccess: (deleted, ids) => {
      if (deleted.size) {
        setSelected(current => current.filter(id => !deleted.has(id)))
        toast('success', t('admin.users.bulkDelete.success', { count: deleted.size }))
        pagination.setPage(1)
        void refresh()
      }
      if (deleted.size < ids.length) toast('error', t('admin.users.bulkDelete.failed', { count: ids.length - deleted.size }))
    },
  })
  const [attributesOpen, setAttributesOpen] = useState(false)
  const definitions = useAdminQuery(['admin-user-attributes'], () => attributesAPI.listDefinitions())
  const enabled = (Array.isArray(definitions.data) ? definitions.data : []).filter(attr => attr.enabled)
  const values = useAdminQuery(['admin-user-values',userIds], () => attributesAPI.getBatchUserAttributes(userIds),
    userIds.length > 0 && enabled.some(attr => !hiddenColumns.has('attr_' + attr.id)))
  const groupOptions = (Array.isArray(groups.data) ? groups.data : []).map(group => ({ value: group.id, label: group.name }))
  const groupName = (id: number) => groupOptions.find(option => option.value === id)?.label ?? '#' + id
  const labels: Record<string,string> = {
    id: t('admin.users.columns.id'), username:t('admin.users.username'), notes:t('admin.users.columns.notes'),
    ...Object.fromEntries(enabled.map(attr => ['attr_'+attr.id, attr.name])),
    role:t('admin.users.columns.role'), groups:t('admin.users.columns.groups'), subscriptions:t('admin.users.columns.subscriptions'),
    balance:t('admin.users.columns.balance'), balance_platform_quota:t('admin.users.columns.balancePlatformQuota'),
    usage:t('admin.users.columns.usage'), ...Object.fromEntries(Object.entries(usageLabels).map(([key,name]) => [key,t('admin.users.columns.'+name)])),
    concurrency:t('admin.users.columns.concurrency'), status:t('admin.users.columns.status'),
    last_active_at:t('admin.users.columns.lastActive'), last_used_at:t('admin.users.columns.lastUsed'), created_at:t('admin.users.columns.created'),
  }
  const heading = (key: string) => <SortButton label={key === 'email' ? t('admin.users.columns.user') : labels[key]}
    sortLabel={key === 'email' ? undefined : t('admin.users.sortBy')+' '+labels[key]} active={!usageSort && sort.key === key} order={sort.order} onSort={() => toggleSort(key)} />
  const startBalance = (row: AdminUser) => { setBalanceUser(row); setBalance('0'); setBalanceOperation('add'); setBalanceNotes('') }
  const rows = users.data?.items ?? []
  const columns: Column<AdminUser>[] = [
    { key:'email', header:heading('email'), render: row => <div className="flex items-center gap-2">
      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-100/[0.15] dark:bg-primary-900/30">
        <span className="text-sm font-medium text-primary-700 dark:text-primary-300">{row.email?.charAt(0).toUpperCase()}</span>
      </div>
      <span className="min-w-0 [overflow-wrap:anywhere] font-medium text-gray-900 dark:text-white">{row.email}</span>
    </div> },
    { key:'id', header:heading('id'), render: row => <span className="text-sm surface-muted">{row.id}</span> },
    { key:'username', header:heading('username'), render: row => <span className="text-sm surface-muted">{row.username || '-'}</span> },
    { key:'notes', header:labels.notes, render: row => <span className="block max-w-48 truncate" title={row.notes}>{row.notes || '-'}</span> },
    ...enabled.map(attr => ({ key:'attr_'+attr.id, header:attr.name, render: (row: AdminUser) => <div className="max-w-xs"><span className="block truncate text-sm surface-muted" title={formatAttribute(attr, values.data?.attributes?.[row.id]?.[attr.id])}>{formatAttribute(attr, values.data?.attributes?.[row.id]?.[attr.id])}</span></div> })),
    { key:'role', header:heading('role'), render: row => <span className={'badge ' + (row.role === 'admin' ? 'badge-purple' : 'badge-gray')}>{t('admin.users.roles.'+row.role)}</span> },
    { key:'groups', header:labels.groups, render: row => row.allowed_groups?.map(groupName).join(', ') || '-' },
    { key:'subscriptions', header:labels.subscriptions, render: row => row.subscriptions?.map(sub => groupName(sub.group_id)).join(', ') || t('admin.users.noSubscription') },
    { key:'balance', header:heading('balance'), render: row => <div className="flex items-center gap-2"><div className="group relative"><button className="font-medium text-gray-900 underline decoration-dashed decoration-gray-300 underline-offset-4 transition-colors hover:text-primary-600 dark:text-white dark:decoration-dark-500 dark:hover:text-primary-400 surface-control" onClick={() => { setDetailTab('history'); setDetailUser(row) }}>{'$'+(row.balance ?? 0).toFixed(2)}</button><div className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 -translate-x-1/2 whitespace-nowrap px-3 py-2 text-xs opacity-0 shadow-lg transition-opacity duration-75 group-hover:opacity-100 surface-panel">{t('admin.users.balanceHistoryTip')}</div></div>
      <button className="rounded px-2 py-0.5 text-xs font-medium text-emerald-600 transition-colors hover:bg-primary-50/25 dark:text-emerald-400 dark:hover:bg-primary-900/20 surface-control" onClick={() => startBalance(row)} title={t('admin.users.deposit')}>{t('admin.users.deposit')}</button></div> },
    { key:'balance_platform_quota', header:labels.balance_platform_quota, render: row => <QuotaCell user={row} /> },
    { key: 'usage', header: <UsageSortHeader label={t('admin.users.columns.usage')} column="usage" value={usageSort} onSort={toggleUsageSort} />, render: row => { const stats = usageStats.data?.stats[String(row.id)]; return `${formatCurrency(stats?.today_actual_cost)} / ${formatCurrency(stats?.total_actual_cost)}` } },
    ...(['usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity'] as const).map(key => ({ key, header: <UsageSortHeader label={t(`admin.users.columns.${usageLabels[key]}`)} column={key} value={usageSort} onSort={toggleUsageSort} />, render: (row: AdminUser) => { const stats = usageStats.data?.stats[String(row.id)]?.by_platform?.find(item => item.platform === key.slice('usage_'.length)); return formatCurrency(stats?.today_actual_cost) } })),
    { key:'concurrency', header:heading('concurrency'), render: row => (row.current_concurrency ?? 0)+' / '+row.concurrency },
    { key:'status', header:heading('status'), render: row => <div className="flex items-center gap-1.5"><span className={'console-data-mark inline-block h-2 w-2 rounded-full ' + (row.status === 'active' ? 'bg-green-500' : 'bg-red-500')}></span><span className="text-sm surface-muted">{row.status === 'active' ? t('common.active') : t('admin.users.disabled')}</span></div> },
    ...(['last_active_at','last_used_at','created_at'] as const).map(key => ({ key, header:heading(key), render:(row:AdminUser) => <span className="text-sm surface-muted">{row[key] ? formatDateTime(row[key]) : '-'}</span> })),
    { key:'actions', header:t('admin.users.columns.actions'), render: row => <div className="table-actions">
      <button className="table-action" onClick={() => edit(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
      {row.role !== 'admin' && <button className={'table-action' + (row.status === 'active' ? ' table-action-warning' : '')} disabled={toggle.isPending} onClick={() => toggle.mutate(row)}>
        <Icon name={row.status === 'active' ? 'ban' : 'checkCircle'} size="sm" /><span className="text-xs">{t(row.status === 'active' ? 'admin.users.disable' : 'admin.users.enable')}</span></button>}
      <ActionMenu label={t('common.more')} items={[
        {key:'keys',label:t('admin.users.viewApiKeys')}, {key:'groups',label:t('admin.users.groups')},
        {key:'history',label:t('admin.users.balanceHistory')}, {key:'balance',label:t('admin.users.adjustBalance')},
        {key:'delete',label:t('common.delete'),tone:'danger',hidden:row.role === 'admin'},
      ]} onSelect={key => {
        if (key === 'delete') setDeleteUser(row)
        else if (key === 'balance') startBalance(row)
        else { setDetailTab(key as DetailTab); setDetailUser(row) }
      }} />
    </div> },
  ]
  const visibleColumns = columns.filter(col => ['email','actions'].includes(col.key) || !hiddenColumns.has(col.key))
  const tableColumns = visibleColumns.map(column => {
    const label = column.key === 'email' ? t('admin.users.columns.user') : labels[column.key] ?? (column.header as string)
    const sortable = SORTABLE_COLUMNS.has(column.key)
    return {
      key: column.key,
      label: label as any,
      sortable,
      renderHeader: USAGE_COLUMNS.includes(column.key)
        ? () => <UsageSortHeader label={labels[column.key]} column={column.key} value={usageSort} onSort={toggleUsageSort} />
        : sortable ? () => <button type="button" aria-label={`${t('admin.users.sortBy')} ${label}`} className="text-left uppercase">{label}</button> : undefined,
      render: (row: AdminUser) => column.render(row),
    }
  })
  const changeFilter = (key:string, value:string) => {
    if (key === 'role') setRole(value)
    else if (key === 'status') setStatus(value)
    else if (key === 'group') setGroup(value)
    else if (key === 'apiKeyGroup') setApiKeyGroup(value)
    else setAttributes(prev => ({ ...prev, [Number(key.slice(5))]:value }))
    pagination.setPage(1)
  }
  const filterTitle = t('admin.users.filterSettings', { defaultValue:'Filters' })
  const builtInFilters = [
    { key: 'role', name: t('admin.users.columns.role'), aria: t('admin.users.roleFilter') },
    { key: 'status', name: t('admin.users.columns.status'), aria: t('admin.users.statusFilter') },
    { key: 'group', name: t('admin.users.authorizedGroupFilter'), aria: t('admin.users.authorizedGroupFilter') },
    { key: 'apiKeyGroup', name: t('admin.users.apiKeyGroupFilter'), aria: t('admin.users.apiKeyGroupFilter') },
  ]
  const allGroupsData = Array.isArray(groups.data) ? groups.data : []
  const groupFilterOptions = [
    { value: '', label: t('admin.users.allAuthorizedGroups') },
    ...allGroupsData.filter(group => group.status === 'active' && group.is_exclusive && group.subscription_type === 'standard').map(group => ({ value: group.name, label: group.name })),
  ]
  const apiKeyGroupFilterOptions = buildApiKeyGroupFilterOptions(allGroupsData, {
    all: t('admin.users.allApiKeyGroups'), exclusive: t('admin.users.apiKeyGroupExclusive'), public: t('admin.users.apiKeyGroupPublic'),
    subscription: t('admin.users.apiKeyGroupSubscription'), disabled: t('admin.users.apiKeyGroupDisabled'),
  }) as any
  const toggleableColumnDefs = [
    { key: 'id', label: labels.id }, { key: 'username', label: labels.username }, { key: 'notes', label: labels.notes },
    ...enabled.map(attr => ({ key: 'attr_' + attr.id, label: attr.name })),
    { key: 'role', label: labels.role }, { key: 'groups', label: labels.groups }, { key: 'subscriptions', label: labels.subscriptions },
    { key: 'balance', label: labels.balance }, { key: 'balance_platform_quota', label: labels.balance_platform_quota },
    { key: 'usage', label: labels.usage }, { key: 'usage_anthropic', label: labels.usage_anthropic }, { key: 'usage_openai', label: labels.usage_openai },
    { key: 'usage_gemini', label: labels.usage_gemini }, { key: 'usage_antigravity', label: labels.usage_antigravity },
    { key: 'concurrency', label: labels.concurrency }, { key: 'status', label: labels.status },
    { key: 'last_used_at', label: labels.last_used_at }, { key: 'last_active_at', label: labels.last_active_at }, { key: 'created_at', label: labels.created_at },
  ]
  const filterFieldCount = 1 + visibleFilters.filter(key => builtInFilters.some(item => item.key === key) || key.startsWith('attr_')).length
  const shouldCollapseMobileFilters = isMobileLayout && filterFieldCount >= 3
  const activeFilterCount = searchQuery.trim() ? 1 : 0
  const visibleAttrDefs = enabled.filter(attr => visibleFilters.includes('attr_' + attr.id))
  const renderFilterField = (key: string) => {
    if (key === 'role') return <div key="role" className="filter-field">
      <Select ariaLabel={t('admin.users.roleFilter')} label={t('admin.users.roleFilter')} placeholder={t('admin.users.allRoles')} value={role}
        options={[{ value: '', label: t('admin.users.allRoles') }, { value: 'admin', label: t('admin.users.admin') }, { value: 'user', label: t('admin.users.user') }]}
        onChange={value => changeFilter('role', String(value ?? ''))} /></div>
    if (key === 'status') return <div key="status" className="filter-field">
      <Select ariaLabel={t('admin.users.statusFilter')} label={t('admin.users.statusFilter')} placeholder={t('admin.users.allStatus')} value={status}
        options={[{ value: '', label: t('admin.users.allStatus') }, { value: 'active', label: t('common.active') }, { value: 'disabled', label: t('admin.users.disabled') }]}
        onChange={value => changeFilter('status', String(value ?? ''))} /></div>
    if (key === 'group') return <div key="group" className="filter-field">
      <Select ariaLabel={t('admin.users.authorizedGroupFilter')} label={t('admin.users.authorizedGroupFilter')} placeholder={t('admin.users.allAuthorizedGroups')} value={group}
        options={groupFilterOptions} searchable
        onChange={value => changeFilter('group', String(value ?? ''))} /></div>
    if (key === 'apiKeyGroup') return <div key="apiKeyGroup" className="filter-field">
      <Select ariaLabel={t('admin.users.apiKeyGroupFilter')} label={t('admin.users.apiKeyGroupFilter')} placeholder={t('admin.users.allApiKeyGroups')} value={apiKeyGroup}
        options={apiKeyGroupFilterOptions.map((option: any) => ({ value: option.value === null || option.value === undefined ? '' : String(option.value), label: option.label, disabled: option.disabled }))} searchable
        onChange={value => changeFilter('apiKeyGroup', String(value ?? ''))} /></div>
    return null
  }
  return <div className={'table-page-layout workspace-page' + (isMobileLayout ? ' mobile-mode' : '')}>
    <div className="layout-section-fixed workspace-fixed">
      {shouldCollapseMobileFilters ? <button type="button" className="mobile-filters-toggle" aria-expanded={mobileFiltersExpanded} onClick={() => setMobileFiltersExpanded(value => !value)}>
        <span className="flex items-center gap-2 font-medium">
          <Icon name="filter" size="sm" /><span>{t('common.filters')}</span>
          {activeFilterCount > 0 ? <span className="badge badge-primary">{activeFilterCount}</span> : null}
        </span>
        <span className="flex items-center gap-1 text-xs surface-muted">
          <span>{mobileFiltersExpanded ? t('common.hideFilters') : t('common.showFilters')}</span>
          <Icon name="chevronDown" size="sm" className={'transition-transform duration-200' + (mobileFiltersExpanded ? ' rotate-180' : '')} />
        </span>
      </button> : null}
      <div className={shouldCollapseMobileFilters ? 'mt-3' + (mobileFiltersExpanded ? '' : ' mobile-filters-collapsed') : undefined}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="filter-bar flex-1">
          <div className="filter-field filter-field--search relative">
            <Icon name="search" size="md" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={searchQuery} type="text" placeholder={t('admin.users.searchUsersShort')} title={t('admin.users.searchUsers')} aria-label={t('admin.users.searchUsers')}
              className="input pl-10" onChange={event => setSearchQuery(event.target.value)} />
          </div>
          {visibleFilters.includes('role') ? renderFilterField('role') : null}
          {visibleFilters.includes('status') ? renderFilterField('status') : null}
          {visibleFilters.includes('group') ? renderFilterField('group') : null}
          {visibleFilters.includes('apiKeyGroup') ? renderFilterField('apiKeyGroup') : null}
          {visibleAttrDefs.map(attr => {
            const type = attr.type
            const value = attributes[attr.id] ?? ''
            if (type === 'select' || type === 'multi_select') return <div key={'attr_' + attr.id} className="filter-field relative">
              <Select ariaLabel={attr.name} label={attr.name} value={value} options={[{ value: '', label: attr.name }, ...(attr.options ?? []).map(option => ({ value: String(option.value), label: option.label }))]}
                onChange={next => changeFilter('attr_' + attr.id, String(next ?? ''))} />
            </div>
            return <div key={'attr_' + attr.id} className="filter-field relative">
              <input value={value} type={type === 'number' ? 'number' : 'text'} placeholder={attr.name} className="input w-full"
                onChange={event => changeFilter('attr_' + attr.id, event.target.value)} onKeyUp={event => { if (event.key === 'Enter') pagination.setPage(1) }} />
            </div>
          })}
        </div>
        <div className="flex w-full flex-wrap items-center justify-end gap-2 md:w-auto">
          <div className="flex items-center gap-2 md:contents">
            <button onClick={() => void users.refetch()} disabled={users.isFetching} className="btn btn-secondary px-2 md:px-3" title={t('common.refresh')}>
              <Icon name="refresh" size="md" className={users.isFetching ? 'animate-spin' : ''} />
            </button>
            <div className="relative" ref={filterDropdownRef}>
              <button onClick={() => setShowFilterDropdown(value => !value)} className="btn btn-secondary px-2 md:px-3" title={filterTitle}>
                <Icon name="filter" size="sm" className="md:mr-1.5" />
                <span className="hidden md:inline">{filterTitle}</span>
              </button>
              {showFilterDropdown ? <div className="absolute right-0 top-full z-50 mt-1 w-48 rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                {builtInFilters.map(filter => <button key={filter.key} type="button" aria-label={filter.aria} onClick={() => { if (visibleFilters.includes(filter.key)) changeFilter(filter.key, ''); toggleFilter(filter.key) }}
                  className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:surface-hover surface-control surface-muted">
                  <span>{filter.name}</span>
                  {visibleFilters.includes(filter.key) ? <Icon name="check" size="sm" className="text-primary-500" strokeWidth={2} /> : null}
                </button>)}
                {enabled.length > 0 ? <div className="my-1 border-t border-[var(--surface-edge)]"></div> : null}
                {enabled.map(attr => <button key={attr.id} type="button" aria-label={attr.name} onClick={() => { if (visibleFilters.includes('attr_' + attr.id)) changeFilter('attr_' + attr.id, ''); toggleFilter('attr_' + attr.id) }}
                  className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:surface-hover surface-control surface-muted">
                  <span>{attr.name}</span>
                  {visibleFilters.includes('attr_' + attr.id) ? <Icon name="check" size="sm" className="text-primary-500" strokeWidth={2} /> : null}
                </button>)}
              </div> : null}
            </div>
            <div className="relative" ref={columnDropdownRef}>
              <button onClick={() => setShowColumnDropdown(value => !value)} className="btn btn-secondary px-2 md:px-3" title={t('admin.users.columnSettings', { defaultValue: 'Columns' })}>
                <svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z" /></svg>
                <span className="hidden md:inline">{t('admin.users.columnSettings', { defaultValue: 'Columns' })}</span>
              </button>
              {showColumnDropdown ? <div role="dialog" aria-label={t('admin.users.columnSettings')} className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 overflow-y-auto rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                {toggleableColumnDefs.map(col => <button key={col.key} type="button" onClick={() => { toggleColumn(col.key); setShowColumnDropdown(false) }}
                  className="flex w-full items-center justify-between px-4 py-2 text-left text-sm text-gray-700 hover:surface-hover dark:text-gray-300 dark:hover:surface-hover">
                  <span>{col.label}</span>
                  {!hiddenColumns.has(col.key) ? <Icon name="check" size="sm" className="text-primary-500" strokeWidth={2} /> : null}
                </button>)}
              </div> : null}
            </div>
            <button onClick={() => setAttributesOpen(true)} className="btn btn-secondary px-2 md:px-3" title={t('admin.users.attributes.configButton')}>
              <Icon name="cog" size="sm" className="md:mr-1.5" />
              <span className="hidden md:inline">{t('admin.users.attributes.configButton')}</span>
            </button>
          </div>
          {selected.length > 0 ? <button className="btn btn-secondary min-w-max flex-1 whitespace-nowrap md:flex-initial" data-test="bulk-edit-limits" onClick={() => setBatch(true)}>
            <Icon name="users" size="md" className="mr-2" />{t('admin.users.bulkLimits.action', { count: selected.length })}
          </button> : null}
          {selected.length > 0 ? <button className="btn btn-danger min-w-max flex-1 whitespace-nowrap md:flex-initial" data-test="bulk-delete-users" disabled={bulkDelete.isPending} onClick={() => setPendingDelete([...selected])}>
            <Icon name="trash" size="md" className="mr-2" />{t('admin.users.bulkDelete.action', { count: selected.length })}
          </button> : null}
          <button onClick={() => setDraft({ ...emptyDraft })} className="btn btn-primary min-w-max flex-1 whitespace-nowrap md:flex-initial">
            <Icon name="plus" size="md" className="mr-2" />{t('admin.users.createUser')}
          </button>
        </div>
      </div>
      </div>
    </div>
    <div className="layout-section-scrollable workspace-scroll">
      <div className="card table-scroll-container workspace-shell workspace-table-card">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={users.isLoading}>
          <RecordDataTable<AdminUser>
            columns={tableColumns as any}
            data={rows}
            loading={users.isLoading}
            rowKey="id"
            selectable
            selectedKeys={selected}
            onSelectionChange={keys => setSelected(keys.filter((key): key is number => typeof key === 'number'))}
            selectionLabel={row => t('admin.users.bulkLimits.selectUser', { email: row.email })}
            serverSideSort
            defaultSortKey="created_at"
            defaultSortOrder="desc"
            sortStorageKey="admin-users-table-sort"
            onSortChange={(key, order) => { setUsageSort(null); setSort({ key, order }); pagination.setPage(1) }}
            emptyState={<span className="text-sm surface-muted">{t('admin.users.noUsersYet', { defaultValue: 'adminConsole.noRecords' })}</span>}
          />
          {users.error && <p role="alert" className="p-3 text-red-600">{(users.error as Error).message}</p>}
        </div>
      </div>
    </div>
    {(users.data?.total ?? 0) > 0 ? <div className="layout-section-fixed table-page-pagination workspace-fixed">
      <RecordPagination total={users.data?.total ?? 0} page={pagination.page} pageSize={pagination.pageSize}
        onPageChange={next => { setSelected([]); pagination.setPagination(next, pagination.pageSize) }}
        onPageSizeChange={size => { setSelected([]); pagination.setPagination(1, size) }} />
    </div> : null}
    {attributesOpen && <AttributeDialog definitions={Array.isArray(definitions.data) ? definitions.data : []} error={definitions.error} onClose={() => setAttributesOpen(false)} onChange={() => void definitions.refetch()} />}
    <ConfirmDialog open={!!pendingDelete.length} danger title={t('admin.users.bulkDelete.title')}
      message={t('admin.users.bulkDelete.confirm', { count:pendingDelete.length })} confirmText={t('common.delete')} cancelText={t('common.cancel')}
      onClose={() => setPendingDelete([])} onConfirm={() => { bulkDelete.mutate(pendingDelete); setPendingDelete([]) }} />
    <Dialog open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? t('admin.users.editUser') : t('admin.users.createUser')} width="normal"
      footer={<div className="flex justify-end gap-3">
        <button onClick={() => setDraft(null)} type="button" className="btn btn-secondary">{t('common.cancel')}</button>
        <button type="submit" form={draft?.id ? 'edit-user-form' : 'create-user-form'} disabled={save.isPending} className="btn btn-primary">
          {save.isPending ? (draft?.id ? t('admin.users.updating') : t('admin.users.creating')) : (draft?.id ? t('common.update') : t('common.create'))}
        </button>
      </div>}>
      {draft?.id ? <form id="edit-user-form" className="space-y-5" onSubmit={event => { event.preventDefault(); save.mutate(draft) }}>
        <div><label className="input-label">{t('admin.users.email')}</label><input value={draft.email} type="email" className="input" onChange={event => setDraft({ ...draft, email: event.target.value })} /></div>
        <div>
          <label className="input-label">{t('admin.users.password')}</label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input value={draft.password} type="text" className="input pr-10" placeholder={t('admin.users.enterNewPassword')} onChange={event => setDraft({ ...draft, password: event.target.value })} />
            </div>
            <button type="button" className="btn btn-secondary px-3" onClick={() => setDraft({ ...draft, password: generateRandomPasswordValue() })}><Icon name="refresh" size="md" /></button>
          </div>
        </div>
        <div><label className="input-label">{t('admin.users.username')}</label><input value={draft.username} type="text" className="input" onChange={event => setDraft({ ...draft, username: event.target.value })} /></div>
        <div>
          <label className="input-label">{t('admin.users.form.roleLabel')}</label>
          <Select value={draft.role} searchable={false} options={[{ value: 'user', label: t('admin.users.roles.user') }, { value: 'admin', label: t('admin.users.roles.admin') }]} onChange={value => setDraft({ ...draft, role: value as UserDraft['role'] })} />
        </div>
        <div><label className="input-label">{t('admin.users.notes')}</label><textarea value={draft.notes} rows={3} className="input" onChange={event => setDraft({ ...draft, notes: event.target.value })} /></div>
        <div>
          <label className="input-label">{t('admin.users.columns.concurrency')}</label>
          <input value={draft.concurrency} type="number" min="0" step="1" className="input" placeholder={t('admin.users.form.concurrencyPlaceholder')} data-test="concurrency-input" onChange={event => setDraft({ ...draft, concurrency: Number(event.target.value) })} />
          <p className="input-hint">{t('admin.users.form.concurrencyHint')}</p>
        </div>
        <div>
          <label className="input-label">{t('admin.users.form.rpmLimit')}</label>
          <input value={draft.rpm_limit} type="number" min="0" step="1" className="input" placeholder={t('admin.users.form.rpmLimitPlaceholder')} onChange={event => setDraft({ ...draft, rpm_limit: Number(event.target.value) })} />
          <p className="input-hint">{t('admin.users.form.rpmLimitHint')}</p>
        </div>
        {enabled.length > 0 ? <div className="space-y-4">
          {enabled.map(attr => {
            const value = draft.attributes?.[attr.id] ?? ''
            const updateAttr = (next: string) => setDraft({ ...draft, attributes: { ...(draft.attributes ?? {}), [attr.id]: next } })
            return <div key={attr.id}>
              <label className="input-label">{attr.name}{attr.required ? <span className="text-red-500">*</span> : null}</label>
              {attr.type === 'textarea' ? <textarea value={value} rows={3} required={attr.required} placeholder={attr.placeholder} className="input" onChange={event => updateAttr(event.target.value)} />
                : attr.type === 'select' ? <Select value={value} options={(attr.options ?? []).map(option => ({ value: option.value, label: option.label }))} onChange={next => updateAttr(String(next ?? ''))} />
                  : attr.type === 'multi_select' ? <div className="space-y-2">{(attr.options ?? []).map(option => {
                    let selected: string[] = []
                    try { const parsed = JSON.parse(value || '[]'); if (Array.isArray(parsed)) selected = parsed } catch { /* ignore */ }
                    return <label key={option.value} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(option.value)} className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600" onChange={event => { const next = event.target.checked ? [...selected, option.value] : selected.filter(item => item !== option.value); updateAttr(JSON.stringify(next)) }} /><span className="text-sm surface-muted">{option.label}</span></label>
                  })}</div>
                    : <input value={value} type={attr.type === 'number' ? 'number' : attr.type === 'email' ? 'email' : attr.type === 'url' ? 'url' : 'text'} required={attr.required} placeholder={attr.placeholder} className="input" onChange={event => updateAttr(event.target.value)} />}
              {attr.description ? <p className="input-hint">{attr.description}</p> : null}
            </div>
          })}
        </div> : null}
      </form> : draft ? <form id="create-user-form" className="space-y-5" onSubmit={event => { event.preventDefault(); save.mutate(draft) }}>
        <div>
          <label className="input-label">{t('admin.users.email')}</label>
          <input value={draft.email} type="email" required className="input" placeholder={t('admin.users.enterEmail')} onChange={event => setDraft({ ...draft, email: event.target.value })} />
        </div>
        <div>
          <label className="input-label">{t('admin.users.password')}</label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input value={draft.password} type="text" required className="input pr-10" placeholder={t('admin.users.enterPassword')} onChange={event => setDraft({ ...draft, password: event.target.value })} />
            </div>
            <button type="button" className="btn btn-secondary px-3" onClick={() => setDraft({ ...draft, password: generateRandomPasswordValue() })}><Icon name="refresh" size="md" /></button>
          </div>
        </div>
        <div>
          <label className="input-label">{t('admin.users.username')}</label>
          <input value={draft.username} type="text" className="input" placeholder={t('admin.users.enterUsername')} onChange={event => setDraft({ ...draft, username: event.target.value })} />
        </div>
        <div>
          <label className="input-label">{t('admin.users.form.roleLabel')}</label>
          <Select value={draft.role} searchable={false} options={[{ value: 'user', label: t('admin.users.roles.user') }, { value: 'admin', label: t('admin.users.roles.admin') }]} onChange={value => setDraft({ ...draft, role: value as UserDraft['role'] })} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="input-label">{t('admin.users.columns.balance')}</label>
            <input value={draft.balance} type="number" step="any" className="input" onChange={event => setDraft({ ...draft, balance: event.target.value })} />
          </div>
          <div>
            <label className="input-label">{t('admin.users.columns.concurrency')}</label>
            <input value={draft.concurrency} type="number" className="input" onChange={event => setDraft({ ...draft, concurrency: Number(event.target.value) })} />
          </div>
        </div>
        <div>
          <label className="input-label">{t('admin.users.form.rpmLimit')}</label>
          <input value={draft.rpm_limit} type="number" min="0" step="1" className="input" placeholder={t('admin.users.form.rpmLimitPlaceholder')} onChange={event => setDraft({ ...draft, rpm_limit: Number(event.target.value) })} />
          <p className="input-hint">{t('admin.users.form.rpmLimitHint')}</p>
        </div>
      </form> : null}
    </Dialog>
    <Dialog open={!!balanceUser} onClose={() => setBalanceUser(null)} title={`${t('admin.users.adjustBalance')} · ${balanceUser?.email ?? ''}`} footer={<><Button variant="secondary" onClick={() => setBalanceUser(null)}>{t('common.cancel')}</Button><Button loading={adjustBalance.isPending} onClick={() => adjustBalance.mutate()}>{t('common.apply')}</Button></>}><div className="space-y-3"><FilterField label={t('admin.users.adjustBalance')}><Select label={t('admin.users.adjustBalance')} value={balanceOperation} onChange={value => setBalanceOperation(value as typeof balanceOperation)} options={[{ value: 'set', label: t('common.set') }, { value: 'add', label: t('common.add') }, { value: 'subtract', label: t('common.subtract') }]} /></FilterField><Input label={t('admin.users.adjustmentAmount')} type="number" step="0.01" value={balance} onChange={setBalance} /><Textarea label={t('admin.users.form.notesLabel')} value={balanceNotes} onChange={setBalanceNotes} /></div></Dialog>
    <ConfirmDialog open={!!deleteUser} onClose={() => setDeleteUser(null)} title={t('admin.users.deleteUser')} message={t('admin.users.deleteConfirm', { email: deleteUser?.email ?? '' })} danger confirmText={t('common.delete')} loading={remove.isPending} onConfirm={() => deleteUser && remove.mutate(deleteUser)} />
    <Dialog open={batch} onClose={() => setBatch(false)} title={t('admin.users.bulkLimits.title')} footer={<><Button variant="secondary" onClick={() => setBatch(false)}>{t('common.cancel')}</Button><Button loading={updateLimits.isPending} onClick={() => updateLimits.mutate()}>{t('admin.users.bulkLimits.apply')}</Button></>}><div className="space-y-3"><Input label={t('admin.users.form.concurrencyLabel')} type="number" min={0} value={batchConcurrency} onChange={setBatchConcurrency} /><Input label={t('admin.users.form.rpmLimit')} type="number" min={0} value={batchRpm} onChange={setBatchRpm} /></div></Dialog>
    <UserDetails key={detailUser?.id} initialTab={detailTab} user={detailUser} onClose={() => { setDetailUser(null); setDetailTab("keys") }} groups={groups.data ?? []} />
  </div>
}

function UsageSortHeader({ label, column, value, onSort }: { label: string; column: string; value: UsageSort; onSort: (key: string, metric: 'today' | 'total') => void }) {
  const { t } = useTranslation()
  const active = value?.key === column ? value : null
  return <Popover label={label} align="start" trigger={props => <Button {...props} variant="ghost" size="sm">{label} <span aria-hidden="true">{active ? active.order === 'asc' ? '↑' : '↓' : '↕'}</span></Button>}>{close => <div className="space-y-1 p-1">{(['today', 'total'] as const).map(metric => <button key={metric} type="button" className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:surface-hover" onClick={() => { onSort(column, metric); close() }}><span>{metric === 'today' ? t('common.today', { defaultValue: 'Today' }) : t('common.total', { defaultValue: 'Total' })}</span><span aria-hidden="true">{active?.metric === metric ? active.order === 'asc' ? '↑' : '↓' : ''}</span></button>)}</div>}</Popover>
}

function UserDetails({ user, onClose, groups, initialTab }: { initialTab: DetailTab; user: AdminUser | null; onClose: () => void; groups: import('@/types').AdminGroup[] }) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<DetailTab>(initialTab)
  const [page, setPage] = useState(1)
  const keys = useAdminQuery(['admin-user-keys', user?.id, page], () => usersAPI.getUserApiKeys(user!.id), !!user && tab === 'keys')
  const history = useAdminQuery(['admin-user-history', user?.id, page], () => usersAPI.getUserBalanceHistory(user!.id, page), !!user)
  const [allowed, setAllowed] = useState<number[] | null>(user?.allowed_groups ?? null)
  const updateGroups = useAdminMutation({ mutate: () => usersAPI.update(user!.id, { allowed_groups: allowed }), successMessage: t('adminConsole.allowedGroupsUpdated', { defaultValue: 'Allowed groups updated' }), onSuccess: () => setAllowed(null) })
  return <Dialog open={!!user} onClose={onClose} title={user?.email ?? 'User details'} width="wide">
    {!user ? null : <><div className="grid gap-3 sm:grid-cols-3"><div><span className="surface-muted">ID</span><p>{user.id}</p></div><div><span className="surface-muted">{t('common.balance', { defaultValue: 'Balance' })}</span><p>{formatCurrency(user.balance)}</p></div><div><span className="surface-muted">{t('admin.users.columns.created', { defaultValue: 'Created' })}</span><p>{formatDate(user.created_at)}</p></div></div>
      <div className="my-4 flex gap-2">{(['keys', 'history', 'groups'] as const).map(value => <Button key={value} size="sm" variant={tab === value ? 'primary' : 'secondary'} onClick={() => { setTab(value); setPage(1) }}>{t(value === 'keys' ? 'admin.users.apiKeys' : value === 'history' ? 'admin.users.balanceHistory' : 'admin.users.groups')}</Button>)}</div>
      {tab === 'keys' && <DataTable rows={keys.data?.items ?? []} loading={keys.isLoading} columns={[{ key: 'name', header: t('common.name', { defaultValue: 'Name' }), render: row => row.name }, { key: 'group', header: t('admin.dashboard.group', { defaultValue: 'Group' }), render: row => row.group?.name || row.group_id || '—' }, { key: 'status', header: t('common.status', { defaultValue: 'Status' }), render: row => <StatusBadge status={row.status} /> }, { key: 'used', header: t('admin.redeem.used', { defaultValue: 'Used' }), render: row => formatCurrency(row.quota_used) }]} />}
      {tab === 'history' && <DataTable rows={history.data?.items ?? []} loading={history.isLoading} columns={[{ key: 'code', header: t('adminConsole.code', { defaultValue: 'Code' }), render: row => row.code }, { key: 'type', header: t('admin.dataManagement.history.columns.type', { defaultValue: 'Type' }), render: row => row.type }, { key: 'value', header: t('adminConsole.value', { defaultValue: 'Value' }), render: row => formatNumber(row.value) }, { key: 'status', header: t('common.status', { defaultValue: 'Status' }), render: row => row.status }, { key: 'time', header: t('admin.riskControl.table.time', { defaultValue: 'Time' }), render: row => formatDate(row.created_at) }]} />}
      {tab === 'groups' && <div className="space-y-3"><p className="text-sm surface-muted">{t('adminConsole.leaveAllUncheckedAndSaveToAllow', { defaultValue: 'Leave all unchecked and save to allow all non-exclusive groups.' })}</p>{groups.map(group => <Checkbox key={group.id} label={group.name} checked={(allowed ?? user.allowed_groups ?? []).includes(group.id)} onChange={checked => { const current = allowed ?? user.allowed_groups ?? []; setAllowed(checked ? [...current, group.id] : current.filter(id => id !== group.id)) }} />)}<Button loading={updateGroups.isPending} onClick={() => updateGroups.mutate()}>{t('adminConsole.saveGroups', { defaultValue: 'Save groups' })}</Button></div>}
      <Pagination fixed page={page} pageSize={20} total={(tab === 'keys' ? keys.data?.total : history.data?.total) ?? 0} pages={(tab === 'keys' ? keys.data?.pages : history.data?.pages) ?? 1} onChange={setPage} />
    </>}
  </Dialog>
}
