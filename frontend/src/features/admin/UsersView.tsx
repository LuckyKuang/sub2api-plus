/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { Portal } from '@/components/common/overlay'
import { useAppStore } from '@/stores/app'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { formatDateTime } from '@/utils/format'
import { adminAPI } from '@/api/admin'
import type { AdminUser, AdminGroup, UserAttributeDefinition } from '@/types'
import type { BatchUserUsageStats } from '@/api/admin/dashboard'
import type { PlatformQuotaItem } from '@/api/admin/users'
import type { SelectOption } from '@/components/common/Select'
import { buildApiKeyGroupFilterOptions } from './apiKeyGroupFilterOptions'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn as Column } from '@/components/common/DataTable'
import { GroupBadge } from '@/components/common/GroupBadge'
import UserPlatformQuotaCell from '@/components/user/UserPlatformQuotaCell'
import PlatformUsageBreakdown from '@/components/user/PlatformUsageBreakdown'
import PlatformCostCell from '@/components/user/PlatformCostCell'
import UserConcurrencyCell from '@/components/user/UserConcurrencyCell'
import EmptyStateAdapter from '@/components/common/EmptyStateAdapter'
import { Pagination } from '@/components/common/Pagination'
import { ConfirmDialog } from '@/components/common/overlay'
import UserCreateModal from '@/components/admin/user/UserCreateModal'
import UserEditModal from '@/components/admin/user/UserEditModal'
import BulkEditUserModal from '@/components/admin/user/BulkEditUserModal'
import UserPlatformQuotaModal from '@/components/admin/user/UserPlatformQuotaModal'
import UserApiKeysModal from '@/components/admin/user/UserApiKeysModal'
import UserAllowedGroupsModal from '@/components/admin/user/UserAllowedGroupsModal'
import UserBalanceModal from '@/components/admin/user/UserBalanceModal'
import UserBalanceHistoryModal from '@/components/admin/user/UserBalanceHistoryModal'
import UserGroupBalancesModal from '@/components/admin/user/UserGroupBalancesModal'
import GroupReplaceModal from '@/components/admin/user/GroupReplaceModal'
import UserAttributesConfigModal from '@/components/user/UserAttributesConfigModal'

type UsageMetric = 'today' | 'total'

type UsageSortState = { key: string; metric: UsageMetric; order: 'asc' | 'desc' } | null

// Columns hidden by default on first load
const DEFAULT_HIDDEN_COLUMNS = [
  'notes', 'groups', 'subscriptions', 'usage', 'concurrency',
  'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity',
  'balance_platform_quota'
]
const REMOVED_COLUMNS = new Set(['last_login_at'])
// 强制可见列：加载时会被强制移出 hiddenColumns，并在列设置 UI 上 disabled。
// 当前没有列需要强制可见 —— last_active_at 已改为可被用户隐藏。
const FORCED_VISIBLE_COLUMNS = new Set<string>()

// localStorage keys for column settings
const HIDDEN_COLUMNS_KEY = 'user-hidden-columns'
// 列设置 schema 版本号。每次给 DEFAULT_HIDDEN_COLUMNS 新增列时 bump 一次，
// 并在 VERSION_NEW_HIDDEN_COLUMNS 中登记该版本新增的 key。
// 这样老用户升级后这些新列会被自动隐藏一次，而不会影响他们对其它老列的偏好。
const COLUMN_SETTINGS_VERSION_KEY = 'user-column-settings-version'
const COLUMN_SETTINGS_VERSION = 3
const VERSION_NEW_HIDDEN_COLUMNS: Record<number, string[]> = {
  2: ['usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity'],
  3: ['balance_platform_quota']
}

const USER_SORT_STORAGE_KEY = 'admin-users-table-sort'
const USAGE_SORT_STORAGE_KEY = 'admin-users-usage-sort'
const FILTER_VALUES_KEY = 'user-filter-values'
const VISIBLE_FILTERS_KEY = 'user-visible-filters'

// 列 key → 平台名（'usage' 主列汇总所有平台时为 null）
// 显式数组取代 Object.keys()：保证迭代顺序（决定列头排序按钮渲染顺序）
// 不会因 JS 引擎差异或对象属性顺序调整而静默变化。
const USAGE_COLUMN_KEYS: readonly string[] = ['usage', 'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity']
const PLATFORM_USAGE_COLUMNS = USAGE_COLUMN_KEYS.filter((k) => k !== 'usage')

function loadInitialSortState(): { sort_by: string; sort_order: 'asc' | 'desc' } {
  const fallback = { sort_by: 'created_at', sort_order: 'desc' as 'asc' | 'desc' }
  const sortable = new Set(['email', 'id', 'username', 'role', 'balance', 'concurrency', 'status', 'last_used_at', 'last_active_at', 'created_at'])
  try {
    const raw = localStorage.getItem(USER_SORT_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as { key?: string; order?: string }
    const key = typeof parsed.key === 'string' ? parsed.key : ''
    if (!sortable.has(key)) return fallback
    return {
      sort_by: key,
      sort_order: parsed.order === 'asc' ? 'asc' : 'desc'
    }
  } catch {
    return fallback
  }
}

function loadInitialUsageSort(): UsageSortState {
  try {
    const raw = localStorage.getItem(USAGE_SORT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<{ key: string; metric: string; order: string }>
    if (!parsed.key || !USAGE_COLUMN_KEYS.includes(parsed.key)) return null
    const metric: UsageMetric = parsed.metric === 'total' ? 'total' : 'today'
    const order: 'asc' | 'desc' = parsed.order === 'asc' ? 'asc' : 'desc'
    return { key: parsed.key, metric, order }
  } catch {
    return null
  }
}

interface UsersState {
  users: AdminUser[]
  loading: boolean
  searchQuery: string
  pagination: { page: number; page_size: number; total: number; pages: number }
  sortState: { sort_by: string; sort_order: 'asc' | 'desc' }
  allGroups: AdminGroup[]
  allGroupsForApiKeyFilter: AdminGroup[]
  usageStats: Record<string, BatchUserUsageStats>
  platformQuotaStats: Record<number, PlatformQuotaItem[]>
  usageSort: UsageSortState
  openUsageSortMenu: string | null
  attributeDefinitions: UserAttributeDefinition[]
  userAttributeValues: Record<number, Record<number, string>>
  hiddenColumns: Set<string>
  filters: { role: string; status: string; group: string; apiKeyGroup: number | null }
  activeAttributeFilters: Record<number, string>
  visibleFilters: Set<string>
  showFilterDropdown: boolean
  showColumnDropdown: boolean
  activeMenuId: number | null
  menuPosition: { top: number; left: number } | null
  expandedGroupUserId: number | null
  selectedIds: number[]
  showCreateModal: boolean
  showEditModal: boolean
  showBulkEditModal: boolean
  showDeleteDialog: boolean
  bulkDeleteIds: number[]
  bulkDeleting: boolean
  showApiKeysModal: boolean
  showAttributesModal: boolean
  showPlatformQuotaModal: boolean
  editingUser: AdminUser | null
  deletingUser: AdminUser | null
  viewingUser: AdminUser | null
  platformQuotaUser: AdminUser | null
  showAllowedGroupsModal: boolean
  allowedGroupsUser: AdminUser | null
  showGroupReplaceModal: boolean
  groupReplaceUser: AdminUser | null
  groupReplaceOldGroup: { id: number; name: string } | null
  showBalanceModal: boolean
  balanceUser: AdminUser | null
  balanceOperation: 'add' | 'subtract'
  showBalanceHistoryModal: boolean
  balanceHistoryUser: AdminUser | null
  showGroupBalancesModal: boolean
  groupBalancesUser: AdminUser | null
  groupBalanceAvailable: Record<number, number>
}

function createInitialState(): UsersState {
  return {
    users: [],
    loading: false,
    searchQuery: '',
    pagination: { page: 1, page_size: getPersistedPageSize(), total: 0, pages: 0 },
    sortState: loadInitialSortState(),
    allGroups: [],
    allGroupsForApiKeyFilter: [],
    usageStats: {},
    platformQuotaStats: {},
    usageSort: loadInitialUsageSort(),
    openUsageSortMenu: null,
    attributeDefinitions: [],
    userAttributeValues: {},
    hiddenColumns: new Set(),
    filters: { role: '', status: '', group: '', apiKeyGroup: null },
    activeAttributeFilters: {},
    visibleFilters: new Set(),
    showFilterDropdown: false,
    showColumnDropdown: false,
    activeMenuId: null,
    menuPosition: null,
    expandedGroupUserId: null,
    selectedIds: [],
    showCreateModal: false,
    showEditModal: false,
    showBulkEditModal: false,
    showDeleteDialog: false,
    bulkDeleteIds: [],
    bulkDeleting: false,
    showApiKeysModal: false,
    showAttributesModal: false,
    showPlatformQuotaModal: false,
    editingUser: null,
    deletingUser: null,
    viewingUser: null,
    platformQuotaUser: null,
    showAllowedGroupsModal: false,
    allowedGroupsUser: null,
    showGroupReplaceModal: false,
    groupReplaceUser: null,
    groupReplaceOldGroup: null,
    showBalanceModal: false,
    balanceUser: null,
    balanceOperation: 'add',
    showBalanceHistoryModal: false,
    balanceHistoryUser: null,
    showGroupBalancesModal: false,
    groupBalancesUser: null,
    groupBalanceAvailable: {}
  }
}

function hasVisibleUsageColumnFor(state: UsersState): boolean {
  return !state.hiddenColumns.has('usage') || PLATFORM_USAGE_COLUMNS.some((k) => !state.hiddenColumns.has(k))
}
function hasVisibleGroupsColumnFor(state: UsersState): boolean {
  return !state.hiddenColumns.has('groups')
}
function hasVisiblePlatformQuotaColumnFor(state: UsersState): boolean {
  return !state.hiddenColumns.has('balance_platform_quota')
}
function hasVisibleAttributeColumnsFor(state: UsersState): boolean {
  return state.attributeDefinitions.some((def) => def.enabled && !state.hiddenColumns.has(`attr_${def.id}`))
}

export default function UsersView() {
  const { t } = useTranslation()
  const [state, setState] = useState<UsersState>(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<UsersState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }

  // Generate dynamic attribute columns from enabled definitions
  const attributeColumns: Column<AdminUser>[] = state.attributeDefinitions
    .filter(def => def.enabled)
    .map(def => ({
      key: `attr_${def.id}`,
      label: def.name,
      sortable: false
    }))

  // All possible columns (for column settings)
  const allColumns: Column<AdminUser>[] = [
    { key: 'email', label: t('admin.users.columns.user'), sortable: true },
    { key: 'id', label: t('admin.users.columns.id'), sortable: true },
    { key: 'username', label: t('admin.users.columns.username'), sortable: true },
    { key: 'notes', label: t('admin.users.columns.notes'), sortable: false },
    // Dynamic attribute columns
    ...attributeColumns,
    { key: 'role', label: t('admin.users.columns.role'), sortable: true },
    { key: 'groups', label: t('admin.users.columns.groups'), sortable: false },
    { key: 'subscriptions', label: t('admin.users.columns.subscriptions'), sortable: false },
    { key: 'balance', label: t('admin.users.columns.balance'), sortable: true },
    { key: 'balance_platform_quota', label: t('admin.users.columns.balancePlatformQuota'), sortable: false },
    { key: 'usage', label: t('admin.users.columns.usage'), sortable: false },
    { key: 'usage_anthropic', label: t('admin.users.columns.usageAnthropic'), sortable: false },
    { key: 'usage_openai', label: t('admin.users.columns.usageOpenAI'), sortable: false },
    { key: 'usage_gemini', label: t('admin.users.columns.usageGemini'), sortable: false },
    { key: 'usage_antigravity', label: t('admin.users.columns.usageAntigravity'), sortable: false },
    { key: 'concurrency', label: t('admin.users.columns.concurrency'), sortable: true },
    { key: 'status', label: t('admin.users.columns.status'), sortable: true },
    { key: 'last_active_at', label: t('admin.users.columns.lastActive'), sortable: true },
    { key: 'last_used_at', label: t('admin.users.columns.lastUsed'), sortable: true },
    { key: 'created_at', label: t('admin.users.columns.created'), sortable: true },
    { key: 'actions', label: t('admin.users.columns.actions'), sortable: false }
  ]

  // Columns that can be toggled (exclude email and actions which are always visible)
  const toggleableColumns = allColumns.filter(col => col.key !== 'email' && col.key !== 'actions')

  const isForcedVisibleColumn = (key: string) => FORCED_VISIBLE_COLUMNS.has(key)
  const isColumnVisible = (key: string) => !state.hiddenColumns.has(key)

  // Filtered columns based on visibility
  const columns = allColumns.filter(col =>
    col.key === 'email' || col.key === 'actions' || !state.hiddenColumns.has(col.key)
  )

  const filterableAttributes = state.attributeDefinitions.filter(def => def.enabled)

  // Built-in filter definitions
  const builtInFilters = [
    { key: 'role', name: t('admin.users.columns.role'), type: 'select' as const },
    { key: 'status', name: t('admin.users.columns.status'), type: 'select' as const },
    { key: 'group', name: t('admin.users.authorizedGroupFilter'), type: 'select' as const },
    { key: 'apiKeyGroup', name: t('admin.users.apiKeyGroupFilter'), type: 'select' as const }
  ]

  // Group filter options: "All Groups" + active exclusive groups (value = group name for fuzzy match)
  const groupFilterOptions = (() => {
    const options: { value: string; label: string }[] = [
      { value: '', label: t('admin.users.allAuthorizedGroups') }
    ]
    for (const g of state.allGroups) {
      if (g.status !== 'active' || !g.is_exclusive || g.subscription_type !== 'standard') continue
      options.push({ value: g.name, label: g.name })
    }
    return options
  })()

  // API Key group filter options: "All" + groups partitioned by type (value = group id).
  // Uses allGroupsForApiKeyFilter which includes disabled groups.
  const apiKeyGroupFilterOptions = buildApiKeyGroupFilterOptions(state.allGroupsForApiKeyFilter, {
    all: t('admin.users.allApiKeyGroups'),
    exclusive: t('admin.users.apiKeyGroupExclusive'),
    public: t('admin.users.apiKeyGroupPublic'),
    subscription: t('admin.users.apiKeyGroupSubscription'),
    disabled: t('admin.users.apiKeyGroupDisabled'),
  }) as SelectOption[]

  // Get formatted attribute value for display in table
  const getAttributeValue = (userId: number, attrId: number): string => {
    const current = stateRef.current
    const userAttrs = current.userAttributeValues[userId]
    if (!userAttrs) return '-'
    const value = userAttrs[attrId]
    if (!value) return '-'

    // Find definition for this attribute
    const def = current.attributeDefinitions.find(d => d.id === attrId)
    if (!def) return value

    // Format based on type
    if (def.type === 'multi_select' && value) {
      try {
        const arr = JSON.parse(value)
        if (Array.isArray(arr)) {
          // Map values to labels
          return arr.map(v => {
            const opt = def.options?.find(o => o.value === v)
            return opt?.label || v
          }).join(', ')
        }
      } catch {
        return value
      }
    }

    if (def.type === 'select' && value && def.options) {
      const opt = def.options.find(o => o.value === value)
      return opt?.label || value
    }

    return value
  }

  const getAttributeDefinition = (attrId: number): UserAttributeDefinition | undefined => {
    return stateRef.current.attributeDefinitions.find(d => d.id === attrId)
  }

  // Filter helpers
  const getAttributeDefinitionName = (attrId: number): string => {
    const def = stateRef.current.attributeDefinitions.find(d => d.id === attrId)
    return def?.name || String(attrId)
  }

  // Resolve user's accessible groups: exclusive groups first, then public groups
  const getUserGroups = (user: AdminUser) => {
    const exclusive: AdminGroup[] = []
    const publicGroups: AdminGroup[] = []
    for (const g of stateRef.current.allGroups) {
      if (g.status !== 'active' || g.subscription_type !== 'standard') continue
      if (g.is_exclusive) {
        if (user.allowed_groups?.includes(g.id)) {
          exclusive.push(g)
        }
      } else {
        publicGroups.push(g)
      }
    }
    return { exclusive, publicGroups }
  }

  const getPlatformUsage = (userId: number, platform: string) =>
    stateRef.current.usageStats[userId]?.by_platform?.find((p) => p.platform === platform)

  // Usage ordering is applied by the server before pagination.
  const persistUsageSort = (value: UsageSortState) => {
    try {
      if (value) {
        localStorage.setItem(USAGE_SORT_STORAGE_KEY, JSON.stringify(value))
      } else {
        localStorage.removeItem(USAGE_SORT_STORAGE_KEY)
      }
    } catch (e) {
      console.error('Failed to persist usage sort:', e)
    }
  }
  const clearUsageSort = () => {
    if (!stateRef.current.usageSort) return
    update({ usageSort: null, openUsageSortMenu: null })
    persistUsageSort(null)
  }

  const isUsageSortActive = (key: string, metric: UsageMetric) => {
    const current = stateRef.current.usageSort
    return !!current && current.key === key && current.metric === metric
  }
  const getUsageSortOrder = (key: string, metric: UsageMetric): 'asc' | 'desc' | null =>
    isUsageSortActive(key, metric) ? stateRef.current.usageSort!.order : null

  // 三态循环：desc → asc → off。选完即关闭菜单（用户大多希望"选中即应用"，
  // 想再切换 order 时重新打开菜单点同一项即可）。
  const toggleUsageSort = (key: string, metric: UsageMetric) => {
    const cur = stateRef.current.usageSort
    let next: UsageSortState
    if (cur && cur.key === key && cur.metric === metric) {
      next = cur.order === 'desc' ? { key, metric, order: 'asc' } : null
    } else {
      next = { key, metric, order: 'desc' }
    }
    update({ usageSort: next, openUsageSortMenu: null, pagination: { ...stateRef.current.pagination, page: 1 } })
    persistUsageSort(next)
    void loadUsers()
  }

  // 点击图标本身不触发排序，仅开关菜单；首次排序由用户在菜单内选择 metric 触发（默认 desc，详见 toggleUsageSort）。
  const toggleUsageSortMenu = (key: string) => {
    update({ openUsageSortMenu: stateRef.current.openUsageSortMenu === key ? null : key })
  }

  const getUserSelectionLabel = (user: AdminUser) =>
    t('admin.users.bulkLimits.selectUser', { email: user.email })

  const handleSelectedKeysUpdate = (keys: Array<string | number>) => {
    update({ selectedIds: keys.filter((key): key is number => typeof key === 'number') })
  }

  const clearSelection = () => update({ selectedIds: [] })
  const removeSelectedIds = (ids: number[]) => {
    if (!ids.length) return
    const current = stateRef.current.selectedIds
    const next = current.filter(id => !ids.includes(id))
    if (next.length !== current.length) update({ selectedIds: next })
  }

  // Saved filter values / visibility
  const saveFiltersToStorage = () => {
    try {
      const current = stateRef.current
      // Save visible filters
      localStorage.setItem(VISIBLE_FILTERS_KEY, JSON.stringify([...current.visibleFilters]))
      // Save filter values
      const values = {
        role: current.filters.role,
        status: current.filters.status,
        group: current.filters.group,
        apiKeyGroup: current.filters.apiKeyGroup,
        attributes: current.activeAttributeFilters
      }
      localStorage.setItem(FILTER_VALUES_KEY, JSON.stringify(values))
    } catch (e) {
      console.error('Failed to save filters:', e)
    }
  }

  const loadSavedFilters = () => {
    try {
      const current = stateRef.current
      const nextVisible = new Set(current.visibleFilters)
      // Load visible filters
      const savedVisible = localStorage.getItem(VISIBLE_FILTERS_KEY)
      if (savedVisible) {
        const parsed = JSON.parse(savedVisible) as string[]
        parsed.forEach(key => nextVisible.add(key))
      }
      // Load filter values
      const nextFilters = { ...current.filters }
      const nextAttributeFilters = { ...current.activeAttributeFilters }
      const savedValues = localStorage.getItem(FILTER_VALUES_KEY)
      if (savedValues) {
        const parsed = JSON.parse(savedValues)
        if (parsed.role) nextFilters.role = parsed.role
        if (parsed.status) nextFilters.status = parsed.status
        if (parsed.group) nextFilters.group = parsed.group
        if (typeof parsed.apiKeyGroup === 'number') nextFilters.apiKeyGroup = parsed.apiKeyGroup
        if (parsed.attributes) {
          Object.assign(nextAttributeFilters, parsed.attributes)
        }
      }
      update({ visibleFilters: nextVisible, filters: nextFilters, activeAttributeFilters: nextAttributeFilters })
    } catch (e) {
      console.error('Failed to load saved filters:', e)
    }
  }

  // Save column settings to localStorage
  const saveColumnsToStorage = (hidden: Set<string> = stateRef.current.hiddenColumns) => {
    try {
      localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...hidden]))
      localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
    } catch (e) {
      console.error('Failed to save columns:', e)
    }
  }

  // Load saved column settings
  const loadSavedColumns = () => {
    try {
      const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY)
      const next = new Set(stateRef.current.hiddenColumns)
      if (saved) {
        const parsed = JSON.parse(saved) as string[]
        parsed
          .filter(key => !REMOVED_COLUMNS.has(key) && !FORCED_VISIBLE_COLUMNS.has(key))
          .forEach(key => next.add(key))

        // 老用户升级：把每个未应用过的版本里新增的默认隐藏列自动追加到 hiddenColumns。
        const storedVersion = Number(localStorage.getItem(COLUMN_SETTINGS_VERSION_KEY) ?? '1')
        if (storedVersion < COLUMN_SETTINGS_VERSION) {
          let mutated = false
          for (let v = storedVersion + 1; v <= COLUMN_SETTINGS_VERSION; v++) {
            for (const key of VERSION_NEW_HIDDEN_COLUMNS[v] ?? []) {
              if (REMOVED_COLUMNS.has(key) || FORCED_VISIBLE_COLUMNS.has(key)) continue
              if (!next.has(key)) {
                next.add(key)
                mutated = true
              }
            }
          }
          if (mutated) saveColumnsToStorage(next)
          else localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
        }
        update({ hiddenColumns: next })
      } else {
        // Use default hidden columns on first load
        DEFAULT_HIDDEN_COLUMNS.forEach(key => next.add(key))
        localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
        update({ hiddenColumns: next })
      }
    } catch (e) {
      console.error('Failed to load saved columns:', e)
      const next = new Set(stateRef.current.hiddenColumns)
      DEFAULT_HIDDEN_COLUMNS.forEach(key => next.add(key))
      update({ hiddenColumns: next })
    }
  }

  // Toggle column visibility
  const toggleColumn = (key: string) => {
    // 强制可见列(如 last_active_at)在加载时会被恢复成可见，
    // 这里阻止用户在当前会话隐藏它，避免"取消勾选 → 刷新又恢复"的反直觉行为。
    if (FORCED_VISIBLE_COLUMNS.has(key)) return
    const current = stateRef.current
    const wasHidden = current.hiddenColumns.has(key)
    const next = new Set(current.hiddenColumns)
    if (wasHidden) {
      next.delete(key)
    } else {
      next.add(key)
    }
    update({ hiddenColumns: next })
    saveColumnsToStorage(next)
    if (wasHidden && (key === 'usage' || key.startsWith('usage_') || key.startsWith('attr_') || key === 'balance_platform_quota')) {
      refreshCurrentPageSecondaryData()
    }
    if (key === 'subscriptions') {
      void loadUsers()
    }
    if (wasHidden && key === 'groups') {
      void loadAllGroups()
    }
  }

  const abortController = useRef<AbortController | null>(null)
  const secondaryDataSeq = useRef(0)

  const loadAllGroups = async () => {
    if (stateRef.current.allGroups.length > 0) return
    try {
      update({ allGroups: await adminAPI.groups.getAll() })
    } catch (e) {
      console.error('Failed to load groups:', e)
    }
  }

  // Groups for the API Key group filter — includes disabled groups so admins can
  // filter users whose keys are still bound to a now-disabled group.
  const loadAllGroupsForApiKeyFilter = async () => {
    if (stateRef.current.allGroupsForApiKeyFilter.length > 0) return
    try {
      update({ allGroupsForApiKeyFilter: await adminAPI.groups.getAllIncludingInactive() })
    } catch (e) {
      console.error('Failed to load groups for API key filter:', e)
    }
  }

  const loadUsersSecondaryData = async (
    userIds: number[],
    signal?: AbortSignal,
    expectedSeq?: number
  ) => {
    if (userIds.length === 0) return
    const snapshot = stateRef.current
    const tasks: Promise<void>[] = []

    if (hasVisibleUsageColumnFor(snapshot)) {
      tasks.push(
        (async () => {
          try {
            const usageResponse = await adminAPI.dashboard.getBatchUsersUsage(userIds)
            if (signal?.aborted) return
            if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq.current) return
            update({ usageStats: usageResponse.stats })
          } catch (e) {
            if (signal?.aborted) return
            console.error('Failed to load usage stats:', e)
          }
        })()
      )
    }

    if (snapshot.attributeDefinitions.length > 0 && hasVisibleAttributeColumnsFor(snapshot)) {
      tasks.push(
        (async () => {
          try {
            const attrResponse = await adminAPI.userAttributes.getBatchUserAttributes(userIds)
            if (signal?.aborted) return
            if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq.current) return
            update({ userAttributeValues: attrResponse.attributes })
          } catch (e) {
            if (signal?.aborted) return
            console.error('Failed to load user attribute values:', e)
          }
        })()
      )
    }

    if (hasVisiblePlatformQuotaColumnFor(snapshot)) {
      tasks.push(
        (async () => {
          try {
            // 无批量端点：对当前页用户逐个拉取，分块并发（每批 6），批间检查中止条件，避免大 pageSize 时请求洪峰
            const CHUNK = 6
            for (let i = 0; i < userIds.length; i += CHUNK) {
              if (signal?.aborted) return
              if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq.current) return
              const chunk = userIds.slice(i, i + CHUNK)
              const results = await Promise.allSettled(
                chunk.map((id) => adminAPI.users.getPlatformQuotas(id))
              )
              if (signal?.aborted) return
              if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq.current) return
              const merged = { ...stateRef.current.platformQuotaStats }
              results.forEach((r, idx) => {
                if (r.status === 'fulfilled') {
                  merged[chunk[idx]] = r.value.platform_quotas || []
                }
              })
              update({ platformQuotaStats: merged })
            }
          } catch (e) {
            if (signal?.aborted) return
            console.error('Failed to load platform quotas:', e)
          }
        })()
      )
    }

    // 判断当前页用户是否有可用分组余额（决定余额列下方“分组余额”入口是否展示）
    tasks.push(
      (async () => {
        try {
          const items = await adminAPI.users.getUserGroupBalancesAvailable(userIds)
          if (signal?.aborted) return
          if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq.current) return
          const totals: Record<number, number> = {}
          for (const id of userIds) totals[id] = 0
          for (const item of items || []) {
            totals[item.user_id] = Number(item.available_balance) || 0
          }
          update({ groupBalanceAvailable: { ...stateRef.current.groupBalanceAvailable, ...totals } })
        } catch {
          if (signal?.aborted) return
          if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq.current) return
          const cleared: Record<number, number> = {}
          for (const id of userIds) cleared[id] = 0
          update({ groupBalanceAvailable: { ...stateRef.current.groupBalanceAvailable, ...cleared } })
        }
      })()
    )

    if (tasks.length > 0) {
      await Promise.allSettled(tasks)
    }
  }

  const refreshCurrentPageSecondaryData = () => {
    const userIds = stateRef.current.users.map((u) => u.id)
    if (userIds.length === 0) return
    const seq = ++secondaryDataSeq.current
    void loadUsersSecondaryData(userIds, undefined, seq)
  }

  const openActionMenu = (user: AdminUser, e: any) => {
    if (stateRef.current.activeMenuId === user.id) {
      closeActionMenu()
    } else {
      const target = e.currentTarget as HTMLElement
      if (!target) {
        closeActionMenu()
        return
      }

      const rect = target.getBoundingClientRect()
      const menuWidth = 200
      const menuHeight = 240
      const padding = 8
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight

      let left, top

      if (viewportWidth < 768) {
        // 居中显示,水平位置
        left = Math.max(padding, Math.min(
          rect.left + rect.width / 2 - menuWidth / 2,
          viewportWidth - menuWidth - padding
        ))

        // 优先显示在按钮下方
        top = rect.bottom + 4

        // 如果下方空间不够,显示在上方
        if (top + menuHeight > viewportHeight - padding) {
          top = rect.top - menuHeight - 4
          // 如果上方也不够,就贴在视口顶部
          if (top < padding) {
            top = padding
          }
        }
      } else {
        left = Math.max(padding, Math.min(
          e.clientX - menuWidth,
          viewportWidth - menuWidth - padding
        ))
        top = e.clientY
        if (top + menuHeight > viewportHeight - padding) {
          top = viewportHeight - menuHeight - padding
        }
      }

      update({ menuPosition: { top, left }, activeMenuId: user.id })
    }
  }

  const closeActionMenu = () => {
    if (stateRef.current.activeMenuId === null && stateRef.current.menuPosition === null) return
    update({ activeMenuId: null, menuPosition: null })
  }

  // Close menu when clicking outside
  const handleClickOutside = (event: MouseEvent) => {
    const target = event.target as HTMLElement
    if (!target.closest('.action-menu-trigger') && !target.closest('.action-menu-content')) {
      closeActionMenu()
    }
    // Close filter dropdown when clicking outside
    if (filterDropdownRef.current && !filterDropdownRef.current.contains(target)) {
      if (stateRef.current.showFilterDropdown) update({ showFilterDropdown: false })
    }
    // Close column dropdown when clicking outside
    if (columnDropdownRef.current && !columnDropdownRef.current.contains(target)) {
      if (stateRef.current.showColumnDropdown) update({ showColumnDropdown: false })
    }
    // Close usage sort dropdown when clicking outside any usage-sort-trigger
    if (stateRef.current.openUsageSortMenu !== null && !target.closest('.usage-sort-trigger')) {
      update({ openUsageSortMenu: null })
    }
    // Close expanded group dropdown when clicking outside
    if (stateRef.current.expandedGroupUserId !== null) {
      update({ expandedGroupUserId: null })
    }
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeActionMenu()
  }

  const filterDropdownRef = useRef<HTMLDivElement | null>(null)
  const columnDropdownRef = useRef<HTMLDivElement | null>(null)

  // Expanded group dropdown state (click to show exclusive groups list)
  const toggleExpandedGroup = (userId: number) => {
    update({ expandedGroupUserId: stateRef.current.expandedGroupUserId === userId ? null : userId })
  }

  // 计算剩余天数
  const getDaysRemaining = (expiresAt: string): number => {
    const now = new Date()
    const expires = new Date(expiresAt)
    const diffMs = expires.getTime() - now.getTime()
    return Math.ceil(diffMs / (1000 * 60 * 60 * 24))
  }

  const loadAttributeDefinitions = async () => {
    try {
      update({ attributeDefinitions: await adminAPI.userAttributes.listEnabledDefinitions() })
    } catch (e) {
      console.error('Failed to load attribute definitions:', e)
    }
  }

  // Handle attributes modal close - reload definitions and users
  const handleAttributesModalClose = async () => {
    update({ showAttributesModal: false })
    await loadAttributeDefinitions()
    void loadUsers()
  }

  const loadUsers = async () => {
    abortController.current?.abort()
    const currentAbortController = new AbortController()
    abortController.current = currentAbortController
    const { signal } = currentAbortController
    update({ loading: true })
    try {
      const current = stateRef.current
      // Build attribute filters from active filters
      const attrFilters: Record<number, string> = {}
      for (const [attrId, value] of Object.entries(current.activeAttributeFilters)) {
        if (value) {
          attrFilters[Number(attrId)] = value
        }
      }

      const response = await adminAPI.users.list(
        current.pagination.page,
        current.pagination.page_size,
        {
          role: current.filters.role as any,
          status: current.filters.status as any,
          search: current.searchQuery || undefined,
          group_name: current.filters.group || undefined,
          api_key_group_id: current.filters.apiKeyGroup ?? undefined,
          attributes: Object.keys(attrFilters).length > 0 ? attrFilters : undefined,
          // 始终请求 subscriptions：列隐藏时仍需用于 UserPlatformQuotaModal 的 active-subscription 警示 banner
          include_subscriptions: true,
          sort_by: current.usageSort ? `${current.usageSort.key}_${current.usageSort.metric}` : current.sortState.sort_by,
          sort_order: current.usageSort?.order ?? current.sortState.sort_order
        },
        { signal }
      )
      if (signal.aborted) {
        return
      }
      update({
        users: response.items,
        pagination: { ...stateRef.current.pagination, total: response.total, pages: response.pages },
        usageStats: {},
        userAttributeValues: {},
        platformQuotaStats: {}
      })

      // Defer heavy secondary data so table can render first.
      if (response.items.length > 0) {
        const userIds = response.items.map((u) => u.id)
        const seq = ++secondaryDataSeq.current
        window.setTimeout(() => {
          if (signal.aborted || seq !== secondaryDataSeq.current) return
          void loadUsersSecondaryData(userIds, signal, seq)
        }, 50)
      }
    } catch (error: any) {
      const errorInfo = error as { name?: string; code?: string }
      if (errorInfo?.name === 'AbortError' || errorInfo?.name === 'CanceledError' || errorInfo?.code === 'ERR_CANCELED') {
        return
      }
      const message = error.response?.data?.detail || error.message || t('admin.users.failedToLoad')
      useAppStore.getState().showError(message)
      console.error('Error loading users:', error)
    } finally {
      if (abortController.current === currentAbortController) {
        update({ loading: false })
      }
    }
  }

  const handleBulkLimitsSuccess = async () => {
    clearSelection()
    await loadUsers()
  }

  const searchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const handleSearch = () => {
    clearTimeout(searchTimeout.current)
    searchTimeout.current = setTimeout(() => {
      update({ pagination: { ...stateRef.current.pagination, page: 1 } })
      void loadUsers()
    }, 300)
  }

  const handlePageChange = (page: number) => {
    // 确保页码在有效范围内
    const current = stateRef.current.pagination
    const validPage = Math.max(1, Math.min(page, current.pages || 1))
    update({ pagination: { ...current, page: validPage } })
    void loadUsers()
  }

  const handlePageSizeChange = (pageSize: number) => {
    update({ pagination: { ...stateRef.current.pagination, page_size: pageSize, page: 1 } })
    void loadUsers()
  }

  const handleSort = (key: string, order: 'asc' | 'desc') => {
    clearUsageSort()
    update({
      sortState: { sort_by: key, sort_order: order },
      pagination: { ...stateRef.current.pagination, page: 1 }
    })
    void loadUsers()
  }

  // Toggle a built-in filter (role/status)
  const toggleBuiltInFilter = (key: string) => {
    const current = stateRef.current
    const nextVisible = new Set(current.visibleFilters)
    const nextFilters = { ...current.filters }
    if (nextVisible.has(key)) {
      nextVisible.delete(key)
      if (key === 'role') nextFilters.role = ''
      if (key === 'status') nextFilters.status = ''
      if (key === 'group') nextFilters.group = ''
      if (key === 'apiKeyGroup') nextFilters.apiKeyGroup = null
    } else {
      nextVisible.add(key)
      if (key === 'group') void loadAllGroups()
      if (key === 'apiKeyGroup') void loadAllGroupsForApiKeyFilter()
    }
    update({
      visibleFilters: nextVisible,
      filters: nextFilters,
      pagination: { ...current.pagination, page: 1 }
    })
    saveFiltersToStorage()
    void loadUsers()
  }

  // Toggle a custom attribute filter
  const toggleAttributeFilter = (attr: UserAttributeDefinition) => {
    const current = stateRef.current
    const key = `attr_${attr.id}`
    const nextVisible = new Set(current.visibleFilters)
    const nextAttributeFilters = { ...current.activeAttributeFilters }
    if (nextVisible.has(key)) {
      nextVisible.delete(key)
      delete nextAttributeFilters[attr.id]
    } else {
      nextVisible.add(key)
      nextAttributeFilters[attr.id] = ''
    }
    update({
      visibleFilters: nextVisible,
      activeAttributeFilters: nextAttributeFilters,
      pagination: { ...current.pagination, page: 1 }
    })
    saveFiltersToStorage()
    void loadUsers()
  }

  const updateAttributeFilter = (attrId: number, value: string) => {
    update({ activeAttributeFilters: { ...stateRef.current.activeAttributeFilters, [attrId]: value } })
  }

  // Apply filter and save to localStorage
  const applyFilter = () => {
    saveFiltersToStorage()
    void loadUsers()
  }

  const handleEdit = (user: AdminUser) => {
    update({ editingUser: user, showEditModal: true })
  }

  const closeEditModal = () => {
    update({ showEditModal: false, editingUser: null })
  }

  const handleToggleStatus = async (user: AdminUser) => {
    const newStatus = user.status === 'active' ? 'disabled' : 'active'
    try {
      await adminAPI.users.toggleStatus(user.id, newStatus)
      useAppStore.getState().showSuccess(
        newStatus === 'active' ? t('admin.users.userEnabled') : t('admin.users.userDisabled')
      )
      void loadUsers()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.users.failedToToggle'))
      console.error('Error toggling user status:', error)
    }
  }

  const handleViewApiKeys = (user: AdminUser) => {
    update({ viewingUser: user, showApiKeysModal: true })
  }

  const closeApiKeysModal = () => {
    update({ showApiKeysModal: false, viewingUser: null })
  }

  const handleAllowedGroups = (user: AdminUser) => {
    update({ allowedGroupsUser: user, showAllowedGroupsModal: true })
  }

  const closeAllowedGroupsModal = () => {
    update({ showAllowedGroupsModal: false, allowedGroupsUser: null })
  }

  const openGroupReplace = (user: AdminUser, group: { id: number; name: string }) => {
    update({
      expandedGroupUserId: null,
      groupReplaceUser: user,
      groupReplaceOldGroup: group,
      showGroupReplaceModal: true
    })
  }

  const closeGroupReplaceModal = () => {
    update({ showGroupReplaceModal: false, groupReplaceUser: null, groupReplaceOldGroup: null })
  }

  const handleDelete = (user: AdminUser) => {
    update({ deletingUser: user, showDeleteDialog: true })
  }

  const confirmDelete = async () => {
    const deleting = stateRef.current.deletingUser
    if (!deleting) return
    try {
      await adminAPI.users.delete(deleting.id)
      useAppStore.getState().showSuccess(t('common.success'))
      update({ showDeleteDialog: false, deletingUser: null })
      void loadUsers()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.users.failedToDelete'))
      console.error('Error deleting user:', error)
    }
  }

  const confirmBulkDelete = async () => {
    const ids = stateRef.current.bulkDeleteIds
    update({ bulkDeleteIds: [], bulkDeleting: true })
    const deletedIds: number[] = []
    for (const id of ids) {
      try {
        await adminAPI.users.delete(id)
        deletedIds.push(id)
      } catch (error) {
        console.error('Error deleting user:', error)
      }
    }
    removeSelectedIds(deletedIds)
    if (deletedIds.length > 0) {
      useAppStore.getState().showSuccess(t('admin.users.bulkDelete.success', { count: deletedIds.length }))
      update({ pagination: { ...stateRef.current.pagination, page: 1 } })
    }
    const failed = ids.length - deletedIds.length
    if (failed > 0) useAppStore.getState().showError(t('admin.users.bulkDelete.failed', { count: failed }))
    await loadUsers()
    update({ bulkDeleting: false })
  }

  const handleDeposit = (user: AdminUser) => {
    update({ balanceUser: user, balanceOperation: 'add', showBalanceModal: true })
  }

  const handleWithdraw = (user: AdminUser) => {
    update({ balanceUser: user, balanceOperation: 'subtract', showBalanceModal: true })
  }

  const closeBalanceModal = () => {
    update({ showBalanceModal: false, balanceUser: null })
  }

  const handleBalanceHistory = (user: AdminUser) => {
    update({ balanceHistoryUser: user, showBalanceHistoryModal: true })
  }

  const closeBalanceHistoryModal = () => {
    update({ showBalanceHistoryModal: false, balanceHistoryUser: null })
  }

  const hasUserGroupBalance = (userId: number): boolean =>
    (stateRef.current.groupBalanceAvailable[userId] ?? 0) > 0

  const handleGroupBalances = (user: AdminUser) => {
    update({ groupBalancesUser: user, showGroupBalancesModal: true })
  }

  const closeGroupBalancesModal = () => {
    update({ showGroupBalancesModal: false, groupBalancesUser: null })
  }

  // Handle deposit from balance history modal
  const handleDepositFromHistory = () => {
    const user = stateRef.current.balanceHistoryUser
    if (user) {
      handleDeposit(user)
    }
  }

  // Handle withdraw from balance history modal
  const handleWithdrawFromHistory = () => {
    const user = stateRef.current.balanceHistoryUser
    if (user) {
      handleWithdraw(user)
    }
  }

  const handlePlatformQuota = (user: AdminUser) => {
    update({ platformQuotaUser: user, showPlatformQuotaModal: true })
  }

  const closePlatformQuotaModal = () => {
    update({ showPlatformQuotaModal: false, platformQuotaUser: null })
  }

  // 滚动时关闭菜单
  const handleScroll = () => {
    closeActionMenu()
  }

  useEffect(() => {
    void (async () => {
      await loadAttributeDefinitions()
      loadSavedFilters()
      loadSavedColumns()
      void loadUsers()
      if (hasVisibleGroupsColumnFor(stateRef.current) || stateRef.current.visibleFilters.has('group')) {
        void loadAllGroups()
      }
      if (stateRef.current.visibleFilters.has('apiKeyGroup')) {
        void loadAllGroupsForApiKeyFilter()
      }
    })()
    document.addEventListener('click', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('click', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScroll, true)
      clearTimeout(searchTimeout.current)
      abortController.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selectedCount = state.selectedIds.length

  return (
    <>
      <TablePageLayout actions={<PageHead title={t('admin.users.title')} description={t('admin.users.description')} />} filters={<Fragment><div className="flex flex-wrap items-center gap-3">
                  <div className="filter-bar flex-1">
                    <div className="filter-field filter-field--search">
                      <span className="input-label">{t('common.search')}</span>
                      <div className="relative">
                        <Icon className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" name="search" size="md" />
                        <input className="input pl-10"
                          type="text"
                          placeholder={t('admin.users.searchUsersShort')}
                          title={t('admin.users.searchUsers')}
                          aria-label={t('admin.users.searchUsers')}
                          onInput={handleSearch}
                          value={state.searchQuery ?? ''}
                          onChange={($event: any) => { update({ searchQuery: $event.target.value }) }} />
                      </div>
                    </div>
                    {state.visibleFilters.has('role') ? <div className="filter-field">
                        <span className="input-label">{t('admin.users.columns.role')}</span>
                        <Select options={[
                        { value: '', label: t('admin.users.allRoles') },
                        { value: 'admin', label: t('admin.users.admin') },
                        { value: 'user', label: t('admin.users.user') }
                      ]}
                          value={state.filters.role}
                          ariaLabel={t('admin.users.columns.role')}
                          onChange={(v: any) => { update({ filters: { ...stateRef.current.filters, role: v } }); applyFilter() }} />
                      </div> : null}
                    {state.visibleFilters.has('status') ? <div className="filter-field">
                        <span className="input-label">{t('admin.users.columns.status')}</span>
                        <Select options={[
                        { value: '', label: t('admin.users.allStatus') },
                        { value: 'active', label: t('common.active') },
                        { value: 'disabled', label: t('admin.users.disabled') }
                      ]}
                          value={state.filters.status}
                          ariaLabel={t('admin.users.columns.status')}
                          onChange={(v: any) => { update({ filters: { ...stateRef.current.filters, status: v } }); applyFilter() }} />
                      </div> : null}
                    {state.visibleFilters.has('group') ? <div className="filter-field">
                        <span className="input-label">{t('admin.users.columns.groups')}</span>
                        <Select options={groupFilterOptions}
                          searchable
                          creatable
                          creatablePrefix={t('admin.users.fuzzySearch')}
                          searchPlaceholder={t('admin.users.searchAuthorizedGroups')}
                          value={state.filters.group}
                          onChange={(v: any) => { update({ filters: { ...stateRef.current.filters, group: v } }); applyFilter() }} />
                      </div> : null}
                    {state.visibleFilters.has('apiKeyGroup') ? <div className="filter-field">
                        <span className="input-label">{t('admin.users.apiKeyGroupFilter')}</span>
                        <Select options={apiKeyGroupFilterOptions}
                          searchable
                          searchPlaceholder={t('admin.users.searchApiKeyGroups')}
                          value={state.filters.apiKeyGroup}
                          onChange={(v: any) => { update({ filters: { ...stateRef.current.filters, apiKeyGroup: v } }); applyFilter() }} />
                      </div> : null}
                    {Object.entries(state.activeAttributeFilters).map(([attrId, value]) => (<Fragment key={attrId}>{state.visibleFilters.has(`attr_${attrId}`) ? <div className="filter-field relative">
                          <span className="input-label">{getAttributeDefinitionName(Number(attrId))}</span>
                          {['text', 'textarea', 'email', 'url', 'date'].includes(getAttributeDefinition(Number(attrId))?.type || 'text') ? <input className="input w-full"
                              value={value}
                              onInput={(e) => updateAttributeFilter(Number(attrId), (e.target as HTMLInputElement).value)}
                              onKeyUp={($event: any) => { if ($event.key !== "Enter") return; applyFilter() }}
                              placeholder={getAttributeDefinitionName(Number(attrId))} /> : getAttributeDefinition(Number(attrId))?.type === 'number' ? <input className="input w-full"
                              value={value}
                              type="number"
                              onInput={(e) => updateAttributeFilter(Number(attrId), (e.target as HTMLInputElement).value)}
                              onKeyUp={($event: any) => { if ($event.key !== "Enter") return; applyFilter() }}
                              placeholder={getAttributeDefinitionName(Number(attrId))} /> : ['select', 'multi_select'].includes(getAttributeDefinition(Number(attrId))?.type || '') ? <Select value={value}
                                options={[
                            { value: '', label: getAttributeDefinitionName(Number(attrId)) },
                            ...(getAttributeDefinition(Number(attrId))?.options || [])
                          ]}
                                onChange={(val) => { updateAttributeFilter(Number(attrId), String(val ?? '')); applyFilter() }} /> : <input className="input w-full"
                              value={value}
                              onInput={(e) => updateAttributeFilter(Number(attrId), (e.target as HTMLInputElement).value)}
                              onKeyUp={($event: any) => { if ($event.key !== "Enter") return; applyFilter() }}
                              placeholder={getAttributeDefinitionName(Number(attrId))} />}
                        </div> : null}</Fragment>))}
                  </div>
                  <div className="flex w-full flex-wrap items-center justify-end gap-2 md:w-auto">
                    <div className="flex items-center gap-2 md:contents">
                      <button className="btn btn-secondary px-2 md:px-3" onClick={loadUsers} disabled={state.loading} title={t('common.refresh')}><Icon className={cls(state.loading ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                      <div className="relative" ref={filterDropdownRef}>
                        <button className="btn btn-secondary px-2 md:px-3"
                          onClick={() => update({ showFilterDropdown: !stateRef.current.showFilterDropdown })}
                          title={t('admin.users.filterSettings')}>
                          <Icon className="md:mr-1.5" name="filter" size="sm" />
                          <span className="hidden md:inline">{t('admin.users.filterSettings')}</span>
                        </button>
                        {state.showFilterDropdown ? <div className="absolute right-0 top-full z-50 mt-1 w-48 rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                            {builtInFilters.map((filter) => (<button className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                                onClick={() => toggleBuiltInFilter(filter.key)}
                                key={filter.key}>
                                <span>{filter.name}</span>
                                {state.visibleFilters.has(filter.key) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                              </button>))}
                            {filterableAttributes.length > 0 ? <div className="my-1 border-t border-[var(--surface-edge)]"></div> : null}
                            {filterableAttributes.map((attr) => (<button className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                                onClick={() => toggleAttributeFilter(attr)}
                                key={attr.id}>
                                <span>{attr.name}</span>
                                {state.visibleFilters.has(`attr_${attr.id}`) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                              </button>))}
                          </div> : null}
                      </div>
                      <div className="relative" ref={columnDropdownRef}>
                        <button className="btn btn-secondary px-2 md:px-3"
                          onClick={() => update({ showColumnDropdown: !stateRef.current.showColumnDropdown })}
                          title={t('admin.users.columnSettings')}>
                          <svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                            <path strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z"></path>
                          </svg>
                          <span className="hidden md:inline">{t('admin.users.columnSettings')}</span>
                        </button>
                        {state.showColumnDropdown ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 overflow-y-auto rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                            {toggleableColumns.map((col) => (<button className={cls([
                            'flex w-full items-center justify-between px-4 py-2 text-left text-sm',
                            isForcedVisibleColumn(col.key)
                              ? 'cursor-not-allowed surface-muted'
                              : 'text-gray-700 hover:surface-hover dark:text-gray-300 dark:hover:surface-hover'
                          ])}
                                disabled={isForcedVisibleColumn(col.key)}
                                onClick={() => toggleColumn(col.key)}
                                title={isForcedVisibleColumn(col.key) ? t('admin.users.columnAlwaysVisible') : ''}
                                key={col.key}>
                                <span>{col.label}</span>
                                {isColumnVisible(col.key) ? <Icon className={cls(isForcedVisibleColumn(col.key) ? 'surface-muted' : 'text-primary-500')}
                                    name="check"
                                    size="sm"
                                    strokeWidth={2} /> : null}
                              </button>))}
                          </div> : null}
                      </div>
                      <button className="btn btn-secondary px-2 md:px-3"
                        onClick={() => update({ showAttributesModal: true })}
                        title={t('admin.users.attributes.configButton')}>
                        <Icon className="md:mr-1.5" name="cog" size="sm" />
                        <span className="hidden md:inline">{t('admin.users.attributes.configButton')}</span>
                      </button>
                    </div>
                    <button className="btn btn-primary min-w-max flex-1 whitespace-nowrap md:flex-initial"
                      onClick={() => update({ showCreateModal: true })}><Icon className="mr-2" name="plus" size="md" />{" "}{t('admin.users.createUser')}</button>
                  </div>
                </div></Fragment>}
              bulkActions={selectedCount > 0 ? <div className="bulk-bar-card justify-between" data-test="users-bulk-actions">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-primary-800 dark:text-primary-200">{t('adminConsole.selectedCount', { count: selectedCount })}</span>
                  <button type="button" className="bulk-bar-link" onClick={clearSelection}>{t('common.clearSelection')}</button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn btn-secondary btn-sm" data-test="bulk-edit-limits" onClick={() => update({ showBulkEditModal: true })}>
                    <Icon name="users" size="md" />
                    {t('admin.users.bulkLimits.action', { count: selectedCount })}
                  </button>
                  <button className="btn btn-danger btn-sm" data-test="bulk-delete-users" disabled={state.bulkDeleting} onClick={() => update({ bulkDeleteIds: [...stateRef.current.selectedIds] })}>
                    <Icon name="trash" size="md" />
                    {t('admin.users.bulkDelete.action', { count: selectedCount })}
                  </button>
                </div>
              </div> : undefined}
              table={<Fragment><DataTable columns={columns}
                  data={state.users}
                  loading={state.loading}
                  rowKey="id"
                  selectable
                  selectedKeys={state.selectedIds}
                  selectionLabel={getUserSelectionLabel}
                  serverSideSort={true}
                  defaultSortKey="created_at"
                  defaultSortOrder="desc"
                  sortStorageKey={USER_SORT_STORAGE_KEY}
                  onSortChange={handleSort}
                  onSelectionChange={handleSelectedKeysUpdate}
                  slots={{ "cell-email": ({ value }: any) => (<Fragment><div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-100/[0.15] dark:bg-primary-900/30">
                        <span className="text-sm font-medium text-primary-700 dark:text-primary-300">{value.charAt(0).toUpperCase()}</span>
                      </div>
                      <span className="min-w-0 [overflow-wrap:anywhere] font-medium text-gray-900 dark:text-white">{value}</span>
                    </div></Fragment>), "cell-username": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value || '-'}</span></Fragment>), "cell-notes": ({ value }: any) => (<Fragment><div className="max-w-xs">
                      {value ? <span className="block truncate text-sm surface-muted" title={value.length > 30 ? value : undefined}>{value.length > 30 ? value.substring(0, 25) + '...' : value}</span> : <span className="text-sm surface-muted">-</span>}
                    </div></Fragment>), ...Object.fromEntries(columns.filter((c) => c.key.startsWith('attr_')).map((col) => { const attrId = Number(col.key.slice(5)); return [`cell-${col.key}`, ({ row }: any) => (<Fragment><div className="max-w-xs"><span className="block truncate text-sm surface-muted" title={getAttributeValue(row.id, attrId)}>{getAttributeValue(row.id, attrId)}</span></div></Fragment>)] as const })), "cell-role": ({ value }: any) => (<Fragment><span className={cls(['badge', value === 'admin' ? 'badge-purple' : 'badge-gray'])}>{t('admin.users.roles.' + value)}</span></Fragment>), "cell-groups": ({ row }: any) => (<Fragment>{state.allGroups.length > 0 ? <div className="flex flex-col gap-1">
                        {getUserGroups(row).exclusive.length > 0 ? <span className="group/ex relative inline-flex cursor-pointer items-center gap-1 whitespace-nowrap text-xs"
                            onClick={($event: any) => { $event.stopPropagation(); toggleExpandedGroup(row.id) }}>
                            <Icon className="h-3.5 w-3.5 text-purple-500 dark:text-purple-400" name="shield" size="xs" />
                            <span className="font-medium text-purple-600 dark:text-purple-400">{getUserGroups(row).exclusive.length}</span>
                            <span className="surface-muted">{t('admin.users.exclusiveLabel')}</span>
                            {state.expandedGroupUserId !== row.id ? <div className="pointer-events-none absolute left-0 top-full z-50 mt-1.5 px-3 py-2 text-xs opacity-0 shadow-lg transition-opacity duration-75 group-hover/ex:opacity-100 surface-panel">
                                <div className="flex flex-col gap-0.5 whitespace-nowrap">{getUserGroups(row).exclusive.map((g) => (<span key={g.id}>{g.name}</span>))}</div>
                              </div> : null}
                            {state.expandedGroupUserId === row.id ? <div className="absolute left-0 top-full z-50 mt-1.5 min-w-[160px] overflow-hidden border border-[var(--surface-edge)] p-1 text-xs shadow-xl surface-panel">
                                <div className="border-b border-[var(--surface-edge)] px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider surface-muted">{t('admin.users.clickToReplace')}</div>
                                {getUserGroups(row).exclusive.map((g) => (<div className="flex cursor-pointer items-center gap-2 rounded-[var(--surface-radius-item)] px-3 py-2 transition-colors hover:bg-primary-50/25 hover:text-primary-600 dark:hover:bg-primary-900/30 dark:hover:text-primary-400 surface-muted"
                                    onClick={($event: any) => { $event.stopPropagation(); openGroupReplace(row, g) }}
                                    key={g.id}>
                                    <Icon className="h-3.5 w-3.5 shrink-0 opacity-50" name="swap" size="xs" />
                                    <span className="flex-1">{g.name}</span>
                                  </div>))}
                              </div> : null}
                          </span> : null}
                        {getUserGroups(row).publicGroups.length > 0 ? <span className="group/pub relative inline-flex cursor-default items-center gap-1 whitespace-nowrap text-xs">
                            <Icon className="h-3.5 w-3.5 surface-muted" name="globe" size="xs" />
                            <span className="font-medium surface-muted">{getUserGroups(row).publicGroups.length}</span>
                            <span className="surface-muted">{t('admin.users.publicLabel')}</span>
                            <div className="pointer-events-none absolute left-0 top-full z-50 mt-1.5 px-3 py-2 text-xs opacity-0 shadow-lg transition-opacity duration-75 group-hover/pub:opacity-100 surface-panel">
                              <div className="flex flex-col gap-0.5 whitespace-nowrap">{getUserGroups(row).publicGroups.map((g) => (<span key={g.id}>{g.name}</span>))}</div>
                            </div>
                          </span> : null}
                        {getUserGroups(row).exclusive.length === 0 && getUserGroups(row).publicGroups.length === 0 ? <span className="text-xs surface-muted">-</span> : null}
                      </div> : <span className="text-xs surface-muted">-</span>}</Fragment>), "cell-subscriptions": ({ row }: { row: AdminUser }) => (<Fragment>{row.subscriptions && row.subscriptions.length > 0 ? <div className="flex flex-wrap gap-1.5">
                        {row.subscriptions.map((sub) => (<GroupBadge name={sub.group?.name || ''}
                            platform={sub.group?.platform}
                            subscriptionType={sub.group?.subscription_type}
                            rateMultiplier={sub.group?.rate_multiplier}
                            daysRemaining={sub.expires_at ? getDaysRemaining(sub.expires_at) : null}
                            title={sub.expires_at ? formatDateTime(sub.expires_at) : ''}
                            key={sub.id} />))}
                      </div> : <span className="badge badge-gray gap-1.5">
                        <Icon className="h-3.5 w-3.5" name="ban" size="xs" />
                        <span>{t('admin.users.noSubscription')}</span>
                      </span>}</Fragment>), "cell-balance": ({ value, row }: any) => (<Fragment><div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <div className="group relative">
                          <button className="font-medium text-gray-900 underline decoration-dashed decoration-gray-300 underline-offset-4 transition-colors hover:text-primary-600 dark:text-white dark:decoration-dark-500 dark:hover:text-primary-400 surface-control"
                            onClick={() => handleBalanceHistory(row)}>{" $"}{value.toFixed(2)}</button>
                          <div className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 -translate-x-1/2 whitespace-nowrap px-3 py-2 text-xs opacity-0 shadow-lg transition-opacity duration-75 group-hover:opacity-100 surface-panel">{t('admin.users.balanceHistoryTip')}</div>
                        </div>
                        <button className="rounded px-2 py-0.5 text-xs font-medium text-emerald-600 transition-colors hover:bg-primary-50/25 dark:text-emerald-400 dark:hover:bg-primary-900/20 surface-control"
                          onClick={($event: any) => { $event.stopPropagation(); handleDeposit(row) }}
                          title={t('admin.users.deposit')}>{t('admin.users.deposit')}</button>
                      </div>
                      {hasUserGroupBalance(row.id) ? <button type="button" className="self-start rounded px-1 py-0.5 text-[11px] text-primary-600 transition-colors hover:underline dark:text-primary-400 surface-control"
                        data-test="open-group-balances"
                        onClick={($event: any) => { $event.stopPropagation(); handleGroupBalances(row) }}
                        title={t('admin.users.groupBalances.cellTip')}>{t('admin.users.groupBalances.entry')}</button> : null}
                    </div></Fragment>), "cell-balance_platform_quota": ({ row }: any) => (<Fragment><button className="block text-left underline decoration-dashed decoration-gray-300 underline-offset-4 transition-colors hover:decoration-primary-400 dark:decoration-dark-500 surface-control"
                      type="button"
                      title={t('admin.users.platformQuota.cellColumnTooltip')}
                      onClick={() => handlePlatformQuota(row)}><UserPlatformQuotaCell quotas={state.platformQuotaStats[row.id]} /></button></Fragment>), ...Object.fromEntries(USAGE_COLUMN_KEYS.map((usageKey) => [`header-${usageKey}`, ({ column }: any) => (<Fragment><div className="flex items-center gap-1.5">
                      <span>{column.label}</span>
                      <div className="usage-sort-trigger relative">
                        <button className={cls("flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:surface-hover surface-control", state.usageSort && state.usageSort.key === usageKey
                          ? 'text-primary-600 dark:text-primary-400'
                          : 'surface-muted')}
                          type="button"
                          title={t('admin.users.sortBy')}
                          data-test={`usage-sort-trigger-${usageKey}`}
                          onClick={($event: any) => { $event.stopPropagation(); toggleUsageSortMenu(usageKey) }}>
                          {state.usageSort && state.usageSort.key === usageKey ? <span className="text-[10px] normal-case font-medium tracking-normal">{state.usageSort.metric === 'today' ? t('admin.users.today') : t('admin.users.total')}</span> : null}
                          {state.usageSort && state.usageSort.key === usageKey ? <svg className={cls("h-3.5 w-3.5", { 'rotate-180': state.usageSort.order === 'desc' })}
                              fill="currentColor"
                              viewBox="0 0 20 20">
                              <path fillRule="evenodd"
                                d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z"
                                clipRule="evenodd"></path>
                            </svg> : <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 20 20"><path d="M10 3l-4 5h8l-4-5zM10 17l4-5H6l4 5z"></path></svg>}
                        </button>
                        {state.openUsageSortMenu === usageKey ? <div className="absolute right-0 top-full z-50 mt-1 min-w-[120px] rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                            {(['today', 'total'] as const).slice().map((metric) => (<button className={cls("flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs normal-case tracking-normal hover:surface-hover surface-control", isUsageSortActive(usageKey, metric)
                            ? 'font-medium text-primary-600 dark:text-primary-400'
                            : 'surface-muted')}
                                type="button"
                                data-test={`usage-sort-${usageKey}-${metric}`}
                                onClick={($event: any) => { $event.stopPropagation(); toggleUsageSort(usageKey, metric) }}
                                key={metric}>
                                <span>{metric === 'today' ? t('admin.users.today') : t('admin.users.total')}</span>
                                {getUsageSortOrder(usageKey, metric) ? <svg className={cls("h-3 w-3", { 'rotate-180': getUsageSortOrder(usageKey, metric) === 'desc' })}
                                    fill="currentColor"
                                    viewBox="0 0 20 20">
                                    <path fillRule="evenodd"
                                      d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z"
                                      clipRule="evenodd"></path>
                                  </svg> : null}
                              </button>))}
                            <div className="mt-1 border-t border-[var(--surface-edge)] px-3 py-1 text-[10px] normal-case tracking-normal surface-muted">{t('admin.users.sortAllMatchingUsers')}</div>
                          </div> : null}
                      </div>
                    </div></Fragment>)])), "cell-usage": ({ row }: any) => (<Fragment><PlatformUsageBreakdown today={state.usageStats[row.id]?.today_actual_cost ?? 0}
                      total={state.usageStats[row.id]?.total_actual_cost ?? 0}
                      byPlatform={state.usageStats[row.id]?.by_platform} /></Fragment>), "cell-usage_anthropic": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'anthropic')} /></Fragment>), "cell-usage_openai": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'openai')} /></Fragment>), "cell-usage_gemini": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'gemini')} /></Fragment>), "cell-usage_antigravity": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'antigravity')} /></Fragment>), "cell-concurrency": ({ row }: any) => (<Fragment><UserConcurrencyCell current={row.current_concurrency ?? 0} max={row.concurrency} /></Fragment>), "cell-status": ({ value }: any) => (<Fragment><span className={cls(['badge', value === 'active' ? 'badge-success' : 'badge-danger'])}>
                      <span className={cls(['console-data-mark h-1.5 w-1.5 rounded-full', value === 'active' ? 'bg-green-500' : 'bg-red-500'])}></span>
                      <span>{value === 'active' ? t('common.active') : t('admin.users.disabled')}</span>
                    </span></Fragment>), "cell-created_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{formatDateTime(value)}</span></Fragment>), "cell-last_used_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value ? formatDateTime(value) : '-'}</span></Fragment>), "cell-last_active_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value ? formatDateTime(value) : '-'}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
                      <button className="table-action" onClick={() => handleEdit(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
                      {row.role !== 'admin' ? <button className={cls([
                        'table-action',
                        row.status === 'active'
                          ? 'table-action-warning'
                          : ''
                      ])}
                          onClick={() => handleToggleStatus(row)}>
                          {row.status === 'active' ? <Icon name="ban" size="sm" /> : <Icon name="checkCircle" size="sm" />}
                          <span className="text-xs">{row.status === 'active' ? t('admin.users.disable') : t('admin.users.enable')}</span>
                        </button> : null}
                      <button className={cls("table-action table-action-neutral action-menu-trigger", { 'table-action-active': state.activeMenuId === row.id })}
                        onClick={($event: any) => openActionMenu(row, $event)}><Icon name="more" size="sm" /><span className="text-xs">{t('common.more')}</span></button>
                    </div></Fragment>), "empty": () => (<Fragment><EmptyStateAdapter title={t('admin.users.noUsersYet')}
                      description={t('admin.users.createFirstUser')}
                      actionText={t('admin.users.createUser')}
                      onAction={() => update({ showCreateModal: true })} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment>{state.pagination.total > 0 ? <Pagination page={state.pagination.page}
                    total={state.pagination.total}
                    pageSize={state.pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <Portal>{state.activeMenuId !== null && state.menuPosition ? <div className="action-menu-content fixed z-[9999] w-48 overflow-hidden shadow-lg ring-1 ring-black/5 dark:ring-white/10 surface-panel"
                  role="menu"
                  tabIndex={-1}
                  onKeyDown={($event: any) => { if ($event.key === 'Escape') { $event.preventDefault(); closeActionMenu() } }}
                  style={sty({ top: state.menuPosition.top + 'px', left: state.menuPosition.left + 'px' })}>
                  <div className="py-1">
                    {state.users.map((user) => (<Fragment key={user.id}>{user.id === state.activeMenuId ? <Fragment><button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
                            onClick={() => { handleViewApiKeys(user); closeActionMenu() }}>
                            <Icon className="text-gray-400" name="key" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.users.apiKeys')}
                          </button><button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
                            onClick={() => { handleAllowedGroups(user); closeActionMenu() }}>
                            <Icon className="text-gray-400" name="users" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.users.groups')}
                          </button><div className="my-1 border-t border-[var(--surface-edge)]"></div><button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
                            onClick={() => { handleDeposit(user); closeActionMenu() }}>
                            <Icon className="text-emerald-500" name="plus" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.users.deposit')}
                          </button><button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
                            onClick={() => { handleWithdraw(user); closeActionMenu() }}>
                            <svg className="h-4 w-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 12H4"></path></svg>
                            {" "}
                            {t('admin.users.withdraw')}
                          </button><button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
                            onClick={() => { handlePlatformQuota(user); closeActionMenu() }}>
                            <Icon className="text-gray-400" name="chartBar" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.users.platformQuota.menuItem')}
                          </button><button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
                            onClick={() => { handleBalanceHistory(user); closeActionMenu() }}>
                            <Icon className="text-gray-400" name="dollar" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.users.balanceHistory')}
                          </button>{hasUserGroupBalance(user.id) ? <button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
                            data-test="menu-group-balances"
                            onClick={() => { handleGroupBalances(user); closeActionMenu() }}>
                            <Icon className="text-gray-400" name="gift" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.users.groupBalances.menuItem')}
                          </button> : null}<div className="my-1 border-t border-[var(--surface-edge)]"></div>{user.role !== 'admin' ? <button className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50/25 dark:text-red-400 dark:hover:bg-red-900/20 surface-control"
                              onClick={() => { handleDelete(user); closeActionMenu() }}><Icon name="trash" size="sm" strokeWidth={2} />{" "}{t('common.delete')}</button> : null}</Fragment> : null}</Fragment>))}
                  </div>
                </div> : null}</Portal>
      <ConfirmDialog open={state.showDeleteDialog}
              title={t('admin.users.deleteUser')}
              message={t('admin.users.deleteConfirm', { email: state.deletingUser?.email })}
              danger={true}
              onConfirm={confirmDelete}
              onClose={() => update({ showDeleteDialog: false })} />
      <ConfirmDialog open={state.bulkDeleteIds.length > 0}
              title={t('admin.users.bulkDelete.title')}
              message={t('admin.users.bulkDelete.confirm', { count: state.bulkDeleteIds.length })}
              confirmText={t('common.delete')}
              danger
              onConfirm={confirmBulkDelete}
              onClose={() => update({ bulkDeleteIds: [] })} />
      <UserCreateModal show={state.showCreateModal} onClose={() => update({ showCreateModal: false })} onSuccess={loadUsers} />
      <UserEditModal show={state.showEditModal} user={state.editingUser} onClose={closeEditModal} onSuccess={loadUsers} />
      <BulkEditUserModal show={state.showBulkEditModal}
              selectedIds={state.selectedIds}
              onClose={() => update({ showBulkEditModal: false })}
              onSuccess={handleBulkLimitsSuccess} />
      <UserPlatformQuotaModal show={state.showPlatformQuotaModal}
              user={state.platformQuotaUser}
              onClose={closePlatformQuotaModal}
              onSuccess={loadUsers} />
      <UserApiKeysModal show={state.showApiKeysModal} user={state.viewingUser} onClose={closeApiKeysModal} />
      <UserAllowedGroupsModal show={state.showAllowedGroupsModal}
              user={state.allowedGroupsUser}
              onClose={closeAllowedGroupsModal}
              onSuccess={loadUsers} />
      <UserBalanceModal show={state.showBalanceModal}
              user={state.balanceUser}
              operation={state.balanceOperation}
              onClose={closeBalanceModal}
              onSuccess={loadUsers} />
      <UserBalanceHistoryModal show={state.showBalanceHistoryModal}
              user={state.balanceHistoryUser}
              onClose={closeBalanceHistoryModal}
              onDeposit={handleDepositFromHistory}
              onWithdraw={handleWithdrawFromHistory} />
      <UserGroupBalancesModal show={state.showGroupBalancesModal}
              user={state.groupBalancesUser}
              onClose={closeGroupBalancesModal} />
      <GroupReplaceModal show={state.showGroupReplaceModal}
              user={state.groupReplaceUser}
              oldGroup={state.groupReplaceOldGroup}
              allGroups={state.allGroups}
              onClose={closeGroupReplaceModal}
              onSuccess={loadUsers} />
      <UserAttributesConfigModal show={state.showAttributesModal} onClose={handleAttributesModalClose} />
    </>
  )
}
