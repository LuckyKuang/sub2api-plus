/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// Ported 1:1 from frontend/src/views/admin/UsersView.vue
import { useSetup, ref, reactive, computed, onMounted, onUnmounted, useI18n, cls, sty, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { Portal } from '@/components/common/overlay'
import { useAppStore } from '@/lib/vueCompatServices'
import { getPersistedPageSize } from '@/composables/usePersistedPageSize'
import { useTableSelection } from '@/lib/vueCompatServices'
import { formatDateTime } from '@/utils/format'
import { adminAPI } from '@/api/admin'
import type { AdminUser, AdminGroup, UserAttributeDefinition } from '@/types'
import type { BatchUserUsageStats } from '@/api/admin/dashboard'
import type { PlatformQuotaItem } from '@/api/admin/users'
import type { SelectOption } from '@/components/common/Select'
import { buildApiKeyGroupFilterOptions } from './apiKeyGroupFilterOptions'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn as Column } from '@/components/common/DataTable'
import { GroupBadge } from '@/components/common/GroupBadge'
import UserPlatformQuotaCell from '@/components/user/UserPlatformQuotaCell'
import PlatformUsageBreakdown from '@/components/user/PlatformUsageBreakdown'
import PlatformCostCell from '@/components/user/PlatformCostCell'
import UserConcurrencyCell from '@/components/user/UserConcurrencyCell'
import VueEmptyState from '@/components/common/VueEmptyState'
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

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { if (refObj && typeof refObj === 'object' && '_v' in refObj) refObj._v = el; else refObj.value = el }; __refCache.set(refObj, fn) } return fn }

export default function UsersView() {
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()

    const appStore = useAppStore()

    // Generate dynamic attribute columns from enabled definitions
    const attributeColumns = computed<Column<AdminUser>[]>(() =>
      attributeDefinitions.value
        .filter(def => def.enabled)
        .map(def => ({
          key: `attr_${def.id}`,
          label: def.name,
          sortable: false
        }))
    )

    // Get formatted attribute value for display in table
    const getAttributeValue = (userId: number, attrId: number): string => {
      const userAttrs = userAttributeValues.value[userId]
      if (!userAttrs) return '-'
      const value = userAttrs[attrId]
      if (!value) return '-'

      // Find definition for this attribute
      const def = attributeDefinitions.value.find(d => d.id === attrId)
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

    // All possible columns (for column settings)
    const allColumns = computed<Column<AdminUser>[]>(() => [
      { key: 'email', label: t('admin.users.columns.user'), sortable: true },
      { key: 'id', label: t('admin.users.columns.id'), sortable: true },
      { key: 'username', label: t('admin.users.columns.username'), sortable: true },
      { key: 'notes', label: t('admin.users.columns.notes'), sortable: false },
      // Dynamic attribute columns
      ...attributeColumns.value,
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
    ])

    // Columns that can be toggled (exclude email and actions which are always visible)
    const toggleableColumns = computed(() =>
      allColumns.value.filter(col => col.key !== 'email' && col.key !== 'actions')
    )

    // Hidden columns (stored in Set - columns NOT in this set are visible)
    // This way, new columns are visible by default
    const hiddenColumns = reactive<Set<string>>(new Set())

    // Default hidden columns (columns hidden by default on first load)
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

    // Load saved column settings
    const loadSavedColumns = () => {
      try {
        const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY)
        if (saved) {
          const parsed = JSON.parse(saved) as string[]
          parsed
            .filter(key => !REMOVED_COLUMNS.has(key) && !FORCED_VISIBLE_COLUMNS.has(key))
            .forEach(key => hiddenColumns.add(key))

          // 老用户升级：把每个未应用过的版本里新增的默认隐藏列自动追加到 hiddenColumns。
          const storedVersion = Number(localStorage.getItem(COLUMN_SETTINGS_VERSION_KEY) ?? '1')
          if (storedVersion < COLUMN_SETTINGS_VERSION) {
            let mutated = false
            for (let v = storedVersion + 1; v <= COLUMN_SETTINGS_VERSION; v++) {
              for (const key of VERSION_NEW_HIDDEN_COLUMNS[v] ?? []) {
                if (REMOVED_COLUMNS.has(key) || FORCED_VISIBLE_COLUMNS.has(key)) continue
                if (!hiddenColumns.has(key)) {
                  hiddenColumns.add(key)
                  mutated = true
                }
              }
            }
            if (mutated) saveColumnsToStorage()
            else localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
          }
        } else {
          // Use default hidden columns on first load
          DEFAULT_HIDDEN_COLUMNS.forEach(key => hiddenColumns.add(key))
          localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
        }
      } catch (e) {
        console.error('Failed to load saved columns:', e)
        DEFAULT_HIDDEN_COLUMNS.forEach(key => hiddenColumns.add(key))
      }
    }

    // Save column settings to localStorage
    const saveColumnsToStorage = () => {
      try {
        localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...hiddenColumns]))
        localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
      } catch (e) {
        console.error('Failed to save columns:', e)
      }
    }

    // Toggle column visibility
    const isForcedVisibleColumn = (key: string) => FORCED_VISIBLE_COLUMNS.has(key)
    const toggleColumn = (key: string) => {
      // 强制可见列(如 last_active_at)在加载时会被恢复成可见，
      // 这里阻止用户在当前会话隐藏它，避免"取消勾选 → 刷新又恢复"的反直觉行为。
      if (FORCED_VISIBLE_COLUMNS.has(key)) return
      const wasHidden = hiddenColumns.has(key)
      if (hiddenColumns.has(key)) {
        hiddenColumns.delete(key)
      } else {
        hiddenColumns.add(key)
      }
      saveColumnsToStorage()
      if (wasHidden && (key === 'usage' || key.startsWith('usage_') || key.startsWith('attr_') || key === 'balance_platform_quota')) {
        refreshCurrentPageSecondaryData()
      }
      if (key === 'subscriptions') {
        loadUsers()
      }
      if (wasHidden && key === 'groups') {
        loadAllGroups()
      }
    }

    // Check if column is visible (not in hidden set)
    const isColumnVisible = (key: string) => !hiddenColumns.has(key)
    // usage 主列或任意 usage_<platform> 子列可见时都需要批量拉取用量数据
    // 列 key → 平台名（'usage' 主列汇总所有平台时为 null）
    // 显式数组取代 Object.keys()：保证迭代顺序（决定列头排序按钮渲染顺序）
    // 不会因 JS 引擎差异或对象属性顺序调整而静默变化。
    const USAGE_COLUMN_KEYS: readonly string[] = ['usage', 'usage_anthropic', 'usage_openai', 'usage_gemini', 'usage_antigravity']
    const PLATFORM_USAGE_COLUMNS = USAGE_COLUMN_KEYS.filter((k) => k !== 'usage')
    const hasVisibleUsageColumn = computed(
      () => !hiddenColumns.has('usage') || PLATFORM_USAGE_COLUMNS.some((k) => !hiddenColumns.has(k))
    )
    const hasVisibleGroupsColumn = computed(() => !hiddenColumns.has('groups'))
    const hasVisiblePlatformQuotaColumn = computed(() => !hiddenColumns.has('balance_platform_quota'))
    const hasVisibleAttributeColumns = computed(() =>
      attributeDefinitions.value.some((def) => def.enabled && !hiddenColumns.has(`attr_${def.id}`))
    )

    // Filtered columns based on visibility
    const columns = computed<Column<AdminUser>[]>(() =>
      allColumns.value.filter(col =>
        col.key === 'email' || col.key === 'actions' || !hiddenColumns.has(col.key)
      )
    )

    const users = ref<AdminUser[]>([])
    const loading = ref(false)
    const searchQuery = ref('')
    const USER_SORT_STORAGE_KEY = 'admin-users-table-sort'
    const loadInitialSortState = (): { sort_by: string; sort_order: 'asc' | 'desc' } => {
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
    const sortState = reactive(loadInitialSortState())

    // Groups data for the groups column and the existing "authorised group" filter (active only)
    const allGroups = ref<AdminGroup[]>([])
    const loadAllGroups = async () => {
      if (allGroups.value.length > 0) return
      try {
        allGroups.value = await adminAPI.groups.getAll()
      } catch (e) {
        console.error('Failed to load groups:', e)
      }
    }

    // Groups for the API Key group filter — includes disabled groups so admins can
    // filter users whose keys are still bound to a now-disabled group.
    const allGroupsForApiKeyFilter = ref<AdminGroup[]>([])
    const loadAllGroupsForApiKeyFilter = async () => {
      if (allGroupsForApiKeyFilter.value.length > 0) return
      try {
        allGroupsForApiKeyFilter.value = await adminAPI.groups.getAllIncludingInactive()
      } catch (e) {
        console.error('Failed to load groups for API key filter:', e)
      }
    }
    // Resolve user's accessible groups: exclusive groups first, then public groups
    const getUserGroups = (user: AdminUser) => {
      const exclusive: AdminGroup[] = []
      const publicGroups: AdminGroup[] = []
      for (const g of allGroups.value) {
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

    // Group filter options: "All Groups" + active exclusive groups (value = group name for fuzzy match)
    const groupFilterOptions = computed(() => {
      const options: { value: string; label: string }[] = [
        { value: '', label: t('admin.users.allAuthorizedGroups') }
      ]
      for (const g of allGroups.value) {
        if (g.status !== 'active' || !g.is_exclusive || g.subscription_type !== 'standard') continue
        options.push({ value: g.name, label: g.name })
      }
      return options
    })

    // API Key group filter options: "All" + groups partitioned by type (value = group id).
    // Uses allGroupsForApiKeyFilter which includes disabled groups.
    const apiKeyGroupFilterOptions = computed(() =>
      buildApiKeyGroupFilterOptions(allGroupsForApiKeyFilter.value, {
        all: t('admin.users.allApiKeyGroups'),
        exclusive: t('admin.users.apiKeyGroupExclusive'),
        public: t('admin.users.apiKeyGroupPublic'),
        subscription: t('admin.users.apiKeyGroupSubscription'),
        disabled: t('admin.users.apiKeyGroupDisabled'),
      }) as SelectOption[]
    )

    // Filter values (role, status, and custom attributes)
    const filters = reactive({
      role: '',
      status: '',
      group: '',  // group name for fuzzy match, '' = all
      apiKeyGroup: null as number | null  // group id bound to the user's API keys, null = all
    })
    const activeAttributeFilters = reactive<Record<number, string>>({})

    // Visible filters tracking (which filters are shown in the UI)
    // Keys: 'role', 'status', 'attr_${id}'
    const visibleFilters = reactive<Set<string>>(new Set())

    // Dropdown states
    const showFilterDropdown = ref(false)
    const showColumnDropdown = ref(false)

    // Dropdown refs for click outside detection
    const filterDropdownRef = ref<HTMLElement | null>(null)
    const columnDropdownRef = ref<HTMLElement | null>(null)

    // localStorage keys
    const FILTER_VALUES_KEY = 'user-filter-values'
    const VISIBLE_FILTERS_KEY = 'user-visible-filters'

    // All filterable attribute definitions (enabled attributes)
    const filterableAttributes = computed(() =>
      attributeDefinitions.value.filter(def => def.enabled)
    )

    // Built-in filter definitions
    const builtInFilters = computed(() => [
      { key: 'role', name: t('admin.users.columns.role'), type: 'select' as const },
      { key: 'status', name: t('admin.users.columns.status'), type: 'select' as const },
      { key: 'group', name: t('admin.users.authorizedGroupFilter'), type: 'select' as const },
      { key: 'apiKeyGroup', name: t('admin.users.apiKeyGroupFilter'), type: 'select' as const }
    ])

    // Load saved filters from localStorage
    const loadSavedFilters = () => {
      try {
        // Load visible filters
        const savedVisible = localStorage.getItem(VISIBLE_FILTERS_KEY)
        if (savedVisible) {
          const parsed = JSON.parse(savedVisible) as string[]
          parsed.forEach(key => visibleFilters.add(key))
        }
        // Load filter values
        const savedValues = localStorage.getItem(FILTER_VALUES_KEY)
        if (savedValues) {
          const parsed = JSON.parse(savedValues)
          if (parsed.role) filters.role = parsed.role
          if (parsed.status) filters.status = parsed.status
          if (parsed.group) filters.group = parsed.group
          if (typeof parsed.apiKeyGroup === 'number') filters.apiKeyGroup = parsed.apiKeyGroup
          if (parsed.attributes) {
            Object.assign(activeAttributeFilters, parsed.attributes)
          }
        }
      } catch (e) {
        console.error('Failed to load saved filters:', e)
      }
    }

    // Save filters to localStorage
    const saveFiltersToStorage = () => {
      try {
        // Save visible filters
        localStorage.setItem(VISIBLE_FILTERS_KEY, JSON.stringify([...visibleFilters]))
        // Save filter values
        const values = {
          role: filters.role,
          status: filters.status,
          group: filters.group,
          apiKeyGroup: filters.apiKeyGroup,
          attributes: activeAttributeFilters
        }
        localStorage.setItem(FILTER_VALUES_KEY, JSON.stringify(values))
      } catch (e) {
        console.error('Failed to save filters:', e)
      }
    }

    // Get attribute definition by ID
    const getAttributeDefinition = (attrId: number): UserAttributeDefinition | undefined => {
      return attributeDefinitions.value.find(d => d.id === attrId)
    }
    const usageStats = ref<Record<string, BatchUserUsageStats>>({})
    const platformQuotaStats = ref<Record<number, PlatformQuotaItem[]>>({})

    const getPlatformUsage = (userId: number, platform: string) =>
      usageStats.value[userId]?.by_platform?.find((p) => p.platform === platform)

    // Usage ordering is applied by the server before pagination.

    const USAGE_SORT_STORAGE_KEY = 'admin-users-usage-sort'
    // 列头排序按钮点击后弹出的"今日/近30天"选择菜单，同时只允许一个列展开。
    const openUsageSortMenu = ref<string | null>(null)

    const loadInitialUsageSort = (): UsageSortState => {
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
    const usageSort = ref<UsageSortState>(loadInitialUsageSort())
    const persistUsageSort = () => {
      try {
        if (usageSort.value) {
          localStorage.setItem(USAGE_SORT_STORAGE_KEY, JSON.stringify(usageSort.value))
        } else {
          localStorage.removeItem(USAGE_SORT_STORAGE_KEY)
        }
      } catch (e) {
        console.error('Failed to persist usage sort:', e)
      }
    }
    const clearUsageSort = () => {
      if (!usageSort.value) return
      usageSort.value = null
      openUsageSortMenu.value = null
      persistUsageSort()
    }

    const isUsageSortActive = (key: string, metric: UsageMetric) =>
      !!usageSort.value && usageSort.value.key === key && usageSort.value.metric === metric
    const getUsageSortOrder = (key: string, metric: UsageMetric): 'asc' | 'desc' | null =>
      isUsageSortActive(key, metric) ? usageSort.value!.order : null

    // 三态循环：desc → asc → off。选完即关闭菜单（用户大多希望"选中即应用"，
    // 想再切换 order 时重新打开菜单点同一项即可）。
    const toggleUsageSort = (key: string, metric: UsageMetric) => {
      const cur = usageSort.value
      if (cur && cur.key === key && cur.metric === metric) {
        usageSort.value = cur.order === 'desc' ? { key, metric, order: 'asc' } : null
      } else {
        usageSort.value = { key, metric, order: 'desc' }
      }
      persistUsageSort()
      openUsageSortMenu.value = null
      pagination.page = 1
      void loadUsers()
    }

    // 点击图标本身不触发排序，仅开关菜单；首次排序由用户在菜单内选择 metric 触发（默认 desc，详见 toggleUsageSort）。
    const toggleUsageSortMenu = (key: string) => {
      openUsageSortMenu.value = openUsageSortMenu.value === key ? null : key
    }

    const {
      selectedIds,
      selectedCount,
      setSelectedIds,
      clear: clearSelection,
      removeMany: removeSelectedIds
    } = useTableSelection<AdminUser>({
      rows: users,
      getId: (user) => user.id
    })

    const handleSelectedKeysUpdate = (keys: Array<string | number>) => {
      setSelectedIds(keys.filter((key): key is number => typeof key === 'number'))
    }

    const getUserSelectionLabel = (user: AdminUser) =>
      t('admin.users.bulkLimits.selectUser', { email: user.email })

    // User attribute definitions and values
    const attributeDefinitions = ref<UserAttributeDefinition[]>([])
    const userAttributeValues = ref<Record<number, Record<number, string>>>({})
    const pagination = reactive({
      page: 1,
      page_size: getPersistedPageSize(),
      total: 0,
      pages: 0
    })

    const showCreateModal = ref(false)
    const showEditModal = ref(false)
    const showBulkEditModal = ref(false)
    const showDeleteDialog = ref(false)
    const bulkDeleteIds = ref<number[]>([])
    const bulkDeleting = ref(false)
    const showApiKeysModal = ref(false)
    const showAttributesModal = ref(false)
    const showPlatformQuotaModal = ref(false)
    const editingUser = ref<AdminUser | null>(null)
    const deletingUser = ref<AdminUser | null>(null)
    const viewingUser = ref<AdminUser | null>(null)
    const platformQuotaUser = ref<AdminUser | null>(null)

    const handlePlatformQuota = (user: AdminUser) => {
      platformQuotaUser.value = user
      showPlatformQuotaModal.value = true
    }

    const closePlatformQuotaModal = () => {
      showPlatformQuotaModal.value = false
      platformQuotaUser.value = null
    }
    let abortController: AbortController | null = null
    let secondaryDataSeq = 0

    const loadUsersSecondaryData = async (
      userIds: number[],
      signal?: AbortSignal,
      expectedSeq?: number
    ) => {
      if (userIds.length === 0) return

      const tasks: Promise<void>[] = []

      if (hasVisibleUsageColumn.value) {
        tasks.push(
          (async () => {
            try {
              const usageResponse = await adminAPI.dashboard.getBatchUsersUsage(userIds)
              if (signal?.aborted) return
              if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq) return
              usageStats.value = usageResponse.stats
            } catch (e) {
              if (signal?.aborted) return
              console.error('Failed to load usage stats:', e)
            }
          })()
        )
      }

      if (attributeDefinitions.value.length > 0 && hasVisibleAttributeColumns.value) {
        tasks.push(
          (async () => {
            try {
              const attrResponse = await adminAPI.userAttributes.getBatchUserAttributes(userIds)
              if (signal?.aborted) return
              if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq) return
              userAttributeValues.value = attrResponse.attributes
            } catch (e) {
              if (signal?.aborted) return
              console.error('Failed to load user attribute values:', e)
            }
          })()
        )
      }

      if (hasVisiblePlatformQuotaColumn.value) {
        tasks.push(
          (async () => {
            try {
              // 无批量端点：对当前页用户逐个拉取，分块并发（每批 6），批间检查中止条件，避免大 pageSize 时请求洪峰
              const CHUNK = 6
              for (let i = 0; i < userIds.length; i += CHUNK) {
                if (signal?.aborted) return
                if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq) return
                const chunk = userIds.slice(i, i + CHUNK)
                const results = await Promise.allSettled(
                  chunk.map((id) => adminAPI.users.getPlatformQuotas(id))
                )
                if (signal?.aborted) return
                if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq) return
                const merged = { ...platformQuotaStats.value }
                results.forEach((r, idx) => {
                  if (r.status === 'fulfilled') {
                    merged[chunk[idx]] = r.value.platform_quotas || []
                  }
                })
                platformQuotaStats.value = merged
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
            const items = await Promise.resolve().then(() => adminAPI.users.getUserGroupBalancesAvailable(userIds))
            if (signal?.aborted) return
            if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq) return
            const totals: Record<number, number> = {}
            for (const id of userIds) totals[id] = 0
            for (const item of items || []) {
              totals[item.user_id] = Number(item.available_balance) || 0
            }
            groupBalanceAvailableMap.value = { ...groupBalanceAvailableMap.value, ...totals }
          } catch {
            if (signal?.aborted) return
            if (typeof expectedSeq === 'number' && expectedSeq !== secondaryDataSeq) return
            const cleared: Record<number, number> = {}
            for (const id of userIds) cleared[id] = 0
            groupBalanceAvailableMap.value = { ...groupBalanceAvailableMap.value, ...cleared }
          }
        })()
      )

      if (tasks.length > 0) {
        await Promise.allSettled(tasks)
      }
    }

    const refreshCurrentPageSecondaryData = () => {
      const userIds = users.value.map((u) => u.id)
      if (userIds.length === 0) return
      const seq = ++secondaryDataSeq
      void loadUsersSecondaryData(userIds, undefined, seq)
    }

    // Action Menu State
    const activeMenuId = ref<number | null>(null)
    const menuPosition = ref<{ top: number; left: number } | null>(null)

    const openActionMenu = (user: AdminUser, e: MouseEvent) => {
      if (activeMenuId.value === user.id) {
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

        menuPosition.value = { top, left }
        activeMenuId.value = user.id
      }
    }

    const closeActionMenu = () => {
      activeMenuId.value = null
      menuPosition.value = null
    }

    // Close menu when clicking outside
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (!target.closest('.action-menu-trigger') && !target.closest('.action-menu-content')) {
        closeActionMenu()
      }
      // Close filter dropdown when clicking outside
      if (filterDropdownRef.value && !filterDropdownRef.value.contains(target)) {
        showFilterDropdown.value = false
      }
      // Close column dropdown when clicking outside
      if (columnDropdownRef.value && !columnDropdownRef.value.contains(target)) {
        showColumnDropdown.value = false
      }
      // Close usage sort dropdown when clicking outside any usage-sort-trigger
      if (openUsageSortMenu.value !== null && !target.closest('.usage-sort-trigger')) {
        openUsageSortMenu.value = null
      }
      // Close expanded group dropdown when clicking outside
      if (expandedGroupUserId.value !== null) {
        expandedGroupUserId.value = null
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeActionMenu()
    }

    // Allowed groups modal state
    const showAllowedGroupsModal = ref(false)
    const allowedGroupsUser = ref<AdminUser | null>(null)

    // Expanded group dropdown state (click to show exclusive groups list)
    const expandedGroupUserId = ref<number | null>(null)
    const toggleExpandedGroup = (userId: number) => {
      expandedGroupUserId.value = expandedGroupUserId.value === userId ? null : userId
    }

    // Group replace modal state
    const showGroupReplaceModal = ref(false)
    const groupReplaceUser = ref<AdminUser | null>(null)
    const groupReplaceOldGroup = ref<{ id: number; name: string } | null>(null)

    // Balance (Deposit/Withdraw) modal state
    const showBalanceModal = ref(false)
    const balanceUser = ref<AdminUser | null>(null)
    const balanceOperation = ref<'add' | 'subtract'>('add')

    // Balance History modal state
    const showBalanceHistoryModal = ref(false)
    const balanceHistoryUser = ref<AdminUser | null>(null)

    // Group Balances modal state
    const showGroupBalancesModal = ref(false)
    const groupBalancesUser = ref<AdminUser | null>(null)
    const groupBalanceAvailableMap = ref<Record<number, number>>({})
    const hasUserGroupBalance = (userId: number): boolean => (groupBalanceAvailableMap.value[userId] ?? 0) > 0

    // 计算剩余天数
    const getDaysRemaining = (expiresAt: string): number => {
      const now = new Date()
      const expires = new Date(expiresAt)
      const diffMs = expires.getTime() - now.getTime()
      return Math.ceil(diffMs / (1000 * 60 * 60 * 24))
    }

    const loadAttributeDefinitions = async () => {
      try {
        attributeDefinitions.value = await adminAPI.userAttributes.listEnabledDefinitions()
      } catch (e) {
        console.error('Failed to load attribute definitions:', e)
      }
    }

    // Handle attributes modal close - reload definitions and users
    const handleAttributesModalClose = async () => {
      showAttributesModal.value = false
      await loadAttributeDefinitions()
      loadUsers()
    }

    const loadUsers = async () => {
      abortController?.abort()
      const currentAbortController = new AbortController()
      abortController = currentAbortController
      const { signal } = currentAbortController
      loading.value = true
      try {
        // Build attribute filters from active filters
        const attrFilters: Record<number, string> = {}
        for (const [attrId, value] of Object.entries(activeAttributeFilters)) {
          if (value) {
            attrFilters[Number(attrId)] = value
          }
        }

        const response = await adminAPI.users.list(
          pagination.page,
          pagination.page_size,
          {
            role: filters.role as any,
            status: filters.status as any,
            search: searchQuery.value || undefined,
            group_name: filters.group || undefined,
            api_key_group_id: filters.apiKeyGroup ?? undefined,
            attributes: Object.keys(attrFilters).length > 0 ? attrFilters : undefined,
            // 始终请求 subscriptions：列隐藏时仍需用于 UserPlatformQuotaModal 的 active-subscription 警示 banner
            include_subscriptions: true,
            sort_by: usageSort.value ? `${usageSort.value.key}_${usageSort.value.metric}` : sortState.sort_by,
            sort_order: usageSort.value?.order ?? sortState.sort_order
          },
          { signal }
        )
        if (signal.aborted) {
          return
        }
        users.value = response.items
        pagination.total = response.total
        pagination.pages = response.pages
        usageStats.value = {}
        userAttributeValues.value = {}
        platformQuotaStats.value = {}

        // Defer heavy secondary data so table can render first.
        if (response.items.length > 0) {
          const userIds = response.items.map((u) => u.id)
          const seq = ++secondaryDataSeq
          window.setTimeout(() => {
            if (signal.aborted || seq !== secondaryDataSeq) return
            void loadUsersSecondaryData(userIds, signal, seq)
          }, 50)
        }
      } catch (error: any) {
        const errorInfo = error as { name?: string; code?: string }
        if (errorInfo?.name === 'AbortError' || errorInfo?.name === 'CanceledError' || errorInfo?.code === 'ERR_CANCELED') {
          return
        }
        const message = error.response?.data?.detail || error.message || t('admin.users.failedToLoad')
        appStore.showError(message)
        console.error('Error loading users:', error)
      } finally {
        if (abortController === currentAbortController) {
          loading.value = false
        }
      }
    }

    const handleBulkLimitsSuccess = async () => {
      clearSelection()
      await loadUsers()
    }

    let searchTimeout: ReturnType<typeof setTimeout>
    const handleSearch = () => {
      clearTimeout(searchTimeout)
      searchTimeout = setTimeout(() => {
        pagination.page = 1
        loadUsers()
      }, 300)
    }

    const handlePageChange = (page: number) => {
      // 确保页码在有效范围内
      const validPage = Math.max(1, Math.min(page, pagination.pages || 1))
      pagination.page = validPage
      loadUsers()
    }

    const handlePageSizeChange = (pageSize: number) => {
      pagination.page_size = pageSize
      pagination.page = 1
      loadUsers()
    }

    const handleSort = (key: string, order: 'asc' | 'desc') => {
      clearUsageSort()
      sortState.sort_by = key
      sortState.sort_order = order
      pagination.page = 1
      loadUsers()
    }

    // Filter helpers
    const getAttributeDefinitionName = (attrId: number): string => {
      const def = attributeDefinitions.value.find(d => d.id === attrId)
      return def?.name || String(attrId)
    }

    // Toggle a built-in filter (role/status)
    const toggleBuiltInFilter = (key: string) => {
      if (visibleFilters.has(key)) {
        visibleFilters.delete(key)
        if (key === 'role') filters.role = ''
        if (key === 'status') filters.status = ''
        if (key === 'group') filters.group = ''
        if (key === 'apiKeyGroup') filters.apiKeyGroup = null
      } else {
        visibleFilters.add(key)
        if (key === 'group') loadAllGroups()
        if (key === 'apiKeyGroup') loadAllGroupsForApiKeyFilter()
      }
      saveFiltersToStorage()
      pagination.page = 1
      loadUsers()
    }

    // Toggle a custom attribute filter
    const toggleAttributeFilter = (attr: UserAttributeDefinition) => {
      const key = `attr_${attr.id}`
      if (visibleFilters.has(key)) {
        visibleFilters.delete(key)
        delete activeAttributeFilters[attr.id]
      } else {
        visibleFilters.add(key)
        activeAttributeFilters[attr.id] = ''
      }
      saveFiltersToStorage()
      pagination.page = 1
      loadUsers()
    }

    const updateAttributeFilter = (attrId: number, value: string) => {
      activeAttributeFilters[attrId] = value
    }

    // Apply filter and save to localStorage
    const applyFilter = () => {
      saveFiltersToStorage()
      loadUsers()
    }

    const handleEdit = (user: AdminUser) => {
      editingUser.value = user
      showEditModal.value = true
    }

    const closeEditModal = () => {
      showEditModal.value = false
      editingUser.value = null
    }

    const handleToggleStatus = async (user: AdminUser) => {
      const newStatus = user.status === 'active' ? 'disabled' : 'active'
      try {
        await adminAPI.users.toggleStatus(user.id, newStatus)
        appStore.showSuccess(
          newStatus === 'active' ? t('admin.users.userEnabled') : t('admin.users.userDisabled')
        )
        loadUsers()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.users.failedToToggle'))
        console.error('Error toggling user status:', error)
      }
    }

    const handleViewApiKeys = (user: AdminUser) => {
      viewingUser.value = user
      showApiKeysModal.value = true
    }

    const closeApiKeysModal = () => {
      showApiKeysModal.value = false
      viewingUser.value = null
    }

    const handleAllowedGroups = (user: AdminUser) => {
      allowedGroupsUser.value = user
      showAllowedGroupsModal.value = true
    }

    const closeAllowedGroupsModal = () => {
      showAllowedGroupsModal.value = false
      allowedGroupsUser.value = null
    }

    const openGroupReplace = (user: AdminUser, group: { id: number; name: string }) => {
      expandedGroupUserId.value = null
      groupReplaceUser.value = user
      groupReplaceOldGroup.value = group
      showGroupReplaceModal.value = true
    }

    const closeGroupReplaceModal = () => {
      showGroupReplaceModal.value = false
      groupReplaceUser.value = null
      groupReplaceOldGroup.value = null
    }

    const handleDelete = (user: AdminUser) => {
      deletingUser.value = user
      showDeleteDialog.value = true
    }

    const confirmDelete = async () => {
      if (!deletingUser.value) return
      try {
        await adminAPI.users.delete(deletingUser.value.id)
        appStore.showSuccess(t('common.success'))
        showDeleteDialog.value = false
        deletingUser.value = null
        loadUsers()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.users.failedToDelete'))
        console.error('Error deleting user:', error)
      }
    }

    const confirmBulkDelete = async () => {
      const ids = bulkDeleteIds.value
      bulkDeleteIds.value = []
      bulkDeleting.value = true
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
        appStore.showSuccess(t('admin.users.bulkDelete.success', { count: deletedIds.length }))
        pagination.page = 1
      }
      const failed = ids.length - deletedIds.length
      if (failed > 0) appStore.showError(t('admin.users.bulkDelete.failed', { count: failed }))
      await loadUsers()
      bulkDeleting.value = false
    }

    const handleDeposit = (user: AdminUser) => {
      balanceUser.value = user
      balanceOperation.value = 'add'
      showBalanceModal.value = true
    }

    const handleWithdraw = (user: AdminUser) => {
      balanceUser.value = user
      balanceOperation.value = 'subtract'
      showBalanceModal.value = true
    }

    const closeBalanceModal = () => {
      showBalanceModal.value = false
      balanceUser.value = null
    }

    const handleBalanceHistory = (user: AdminUser) => {
      balanceHistoryUser.value = user
      showBalanceHistoryModal.value = true
    }

    const closeBalanceHistoryModal = () => {
      showBalanceHistoryModal.value = false
      balanceHistoryUser.value = null
    }

    const handleGroupBalances = (user: AdminUser) => {
      groupBalancesUser.value = user
      showGroupBalancesModal.value = true
    }

    const closeGroupBalancesModal = () => {
      showGroupBalancesModal.value = false
      groupBalancesUser.value = null
    }

    // Handle deposit from balance history modal
    const handleDepositFromHistory = () => {
      if (balanceHistoryUser.value) {
        handleDeposit(balanceHistoryUser.value)
      }
    }

    // Handle withdraw from balance history modal
    const handleWithdrawFromHistory = () => {
      if (balanceHistoryUser.value) {
        handleWithdraw(balanceHistoryUser.value)
      }
    }

    // 滚动时关闭菜单
    const handleScroll = () => {
      closeActionMenu()
    }

    onMounted(async () => {
      await loadAttributeDefinitions()
      loadSavedFilters()
      loadSavedColumns()
      loadUsers()
      if (hasVisibleGroupsColumn.value || visibleFilters.has('group')) {
        loadAllGroups()
      }
      if (visibleFilters.has('apiKeyGroup')) {
        loadAllGroupsForApiKeyFilter()
      }
      document.addEventListener('click', handleClickOutside)
      document.addEventListener('keydown', handleKeyDown)
      window.addEventListener('scroll', handleScroll, true)
    })

    onUnmounted(() => {
      document.removeEventListener('click', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScroll, true)
      clearTimeout(searchTimeout)
      abortController?.abort()
    })

    return { t, handleSearch, applyFilter, filters, visibleFilters, activeAttributeFilters, updateAttributeFilter, getAttributeDefinitionName, getAttributeDefinition, loadUsers, toggleBuiltInFilter, toggleAttributeFilter, isForcedVisibleColumn, toggleColumn, isColumnVisible, selectedCount, selectedIds, getUserSelectionLabel, USER_SORT_STORAGE_KEY, handleSort, handleSelectedKeysUpdate, getAttributeValue, toggleExpandedGroup, getUserGroups, openGroupReplace, getDaysRemaining, handleBalanceHistory, handleGroupBalances, handleDeposit, handlePlatformQuota, toggleUsageSortMenu, isUsageSortActive, toggleUsageSort, getUsageSortOrder, getPlatformUsage, handleEdit, handleToggleStatus, openActionMenu, pagination, handlePageChange, handlePageSizeChange, handleViewApiKeys, closeActionMenu, handleAllowedGroups, handleWithdraw, handleDelete, confirmDelete, confirmBulkDelete, closeEditModal, handleBulkLimitsSuccess, closePlatformQuotaModal, closeApiKeysModal, closeAllowedGroupsModal, closeBalanceModal, closeBalanceHistoryModal, closeGroupBalancesModal, handleDepositFromHistory, handleWithdrawFromHistory, closeGroupReplaceModal, handleAttributesModalClose, searchQuery, groupFilterOptions, apiKeyGroupFilterOptions, loading, filterDropdownRef, showFilterDropdown, builtInFilters, filterableAttributes, columnDropdownRef, showColumnDropdown, toggleableColumns, showAttributesModal, showBulkEditModal, bulkDeleting, bulkDeleteIds, showCreateModal, columns, users, expandedGroupUserId, allGroups, platformQuotaStats, hasUserGroupBalance, USAGE_COLUMN_KEYS, usageSort, openUsageSortMenu, usageStats, activeMenuId, menuPosition, showDeleteDialog, deletingUser, showEditModal, editingUser, showPlatformQuotaModal, platformQuotaUser, showApiKeysModal, viewingUser, showAllowedGroupsModal, allowedGroupsUser, showBalanceModal, balanceUser, balanceOperation, showBalanceHistoryModal, balanceHistoryUser, showGroupBalancesModal, groupBalancesUser, showGroupReplaceModal, groupReplaceUser, groupReplaceOldGroup }
  })
  const { t, handleSearch, applyFilter, filters, visibleFilters, activeAttributeFilters, updateAttributeFilter, getAttributeDefinitionName, getAttributeDefinition, loadUsers, toggleBuiltInFilter, toggleAttributeFilter, isForcedVisibleColumn, toggleColumn, isColumnVisible, selectedCount, selectedIds, getUserSelectionLabel, USER_SORT_STORAGE_KEY, handleSort, handleSelectedKeysUpdate, getAttributeValue, toggleExpandedGroup, getUserGroups, openGroupReplace, getDaysRemaining, handleBalanceHistory, handleGroupBalances, handleDeposit, handlePlatformQuota, toggleUsageSortMenu, isUsageSortActive, toggleUsageSort, getUsageSortOrder, getPlatformUsage, handleEdit, handleToggleStatus, openActionMenu, pagination, handlePageChange, handlePageSizeChange, handleViewApiKeys, closeActionMenu, handleAllowedGroups, handleWithdraw, handleDelete, confirmDelete, confirmBulkDelete, closeEditModal, handleBulkLimitsSuccess, closePlatformQuotaModal, closeApiKeysModal, closeAllowedGroupsModal, closeBalanceModal, closeBalanceHistoryModal, closeGroupBalancesModal, handleDepositFromHistory, handleWithdrawFromHistory, closeGroupReplaceModal, handleAttributesModalClose, searchQuery, groupFilterOptions, apiKeyGroupFilterOptions, loading, filterDropdownRef, showFilterDropdown, builtInFilters, filterableAttributes, columnDropdownRef, showColumnDropdown, toggleableColumns, showAttributesModal, showBulkEditModal, bulkDeleting, bulkDeleteIds, showCreateModal, columns, users, expandedGroupUserId, allGroups, platformQuotaStats, hasUserGroupBalance, USAGE_COLUMN_KEYS, usageSort, openUsageSortMenu, usageStats, activeMenuId, menuPosition, showDeleteDialog, deletingUser, showEditModal, editingUser, showPlatformQuotaModal, platformQuotaUser, showApiKeysModal, viewingUser, showAllowedGroupsModal, allowedGroupsUser, showBalanceModal, balanceUser, balanceOperation, showBalanceHistoryModal, balanceHistoryUser, showGroupBalancesModal, groupBalancesUser, showGroupReplaceModal, groupReplaceUser, groupReplaceOldGroup } = $s
  return (
    <>
      <TablePageLayout filters={<Fragment><div className="flex flex-wrap items-center gap-3">
                  <div className="filter-bar flex-1">
                    <div className="filter-field filter-field--search relative">
                      <Icon className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" name="search" size="md" />
                      <input className="input pl-10"
                        type="text"
                        placeholder={t('admin.users.searchUsersShort')}
                        title={t('admin.users.searchUsers')}
                        aria-label={t('admin.users.searchUsers')}
                        onInput={handleSearch}
                        value={searchQuery.value ?? ''}
                        onChange={($event: any) => { searchQuery.value = $event.target.value }} />
                    </div>
                    {visibleFilters.has('role') ? <div className="filter-field">
                        <Select options={[
                        { value: '', label: t('admin.users.allRoles') },
                        { value: 'admin', label: t('admin.users.admin') },
                        { value: 'user', label: t('admin.users.user') }
                      ]}
                          value={filters.role}
                          ariaLabel={t('admin.users.columns.role')}
                          onChange={(v: any) => { filters.role = v; applyFilter() }} />
                      </div> : null}
                    {visibleFilters.has('status') ? <div className="filter-field">
                        <Select options={[
                        { value: '', label: t('admin.users.allStatus') },
                        { value: 'active', label: t('common.active') },
                        { value: 'disabled', label: t('admin.users.disabled') }
                      ]}
                          value={filters.status}
                          ariaLabel={t('admin.users.columns.status')}
                          onChange={(v: any) => { filters.status = v; applyFilter() }} />
                      </div> : null}
                    {visibleFilters.has('group') ? <div className="filter-field">
                        <Select options={groupFilterOptions.value}
                          searchable
                          creatable
                          creatablePrefix={t('admin.users.fuzzySearch')}
                          searchPlaceholder={t('admin.users.searchAuthorizedGroups')}
                          value={filters.group}
                          onChange={(v: any) => { filters.group = v; applyFilter() }} />
                      </div> : null}
                    {visibleFilters.has('apiKeyGroup') ? <div className="filter-field">
                        <Select options={apiKeyGroupFilterOptions.value}
                          searchable
                          searchPlaceholder={t('admin.users.searchApiKeyGroups')}
                          value={filters.apiKeyGroup}
                          onChange={(v: any) => { filters.apiKeyGroup = v; applyFilter() }} />
                      </div> : null}
                    {vFor(activeAttributeFilters, (value, attrId) => (<Fragment key={attrId}>{visibleFilters.has(`attr_${attrId}`) ? <div className="filter-field relative">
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
                      <button className="btn btn-secondary px-2 md:px-3" onClick={loadUsers} disabled={loading.value} title={t('common.refresh')}><Icon className={cls(loading.value ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                      <div className="relative" ref={__refSetter(filterDropdownRef)}>
                        <button className="btn btn-secondary px-2 md:px-3"
                          onClick={() => showFilterDropdown.value = !showFilterDropdown.value}
                          title={t('admin.users.filterSettings')}>
                          <Icon className="md:mr-1.5" name="filter" size="sm" />
                          <span className="hidden md:inline">{t('admin.users.filterSettings')}</span>
                        </button>
                        {showFilterDropdown.value ? <div className="absolute right-0 top-full z-50 mt-1 w-48 rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                            {vFor(builtInFilters.value, (filter) => (<button className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                                onClick={() => toggleBuiltInFilter(filter.key)}
                                key={filter.key}>
                                <span>{filter.name}</span>
                                {visibleFilters.has(filter.key) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                              </button>))}
                            {filterableAttributes.value.length > 0 ? <div className="my-1 border-t border-[var(--surface-edge)]"></div> : null}
                            {vFor(filterableAttributes.value, (attr) => (<button className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                                onClick={() => toggleAttributeFilter(attr)}
                                key={attr.id}>
                                <span>{attr.name}</span>
                                {visibleFilters.has(`attr_${attr.id}`) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                              </button>))}
                          </div> : null}
                      </div>
                      <div className="relative" ref={__refSetter(columnDropdownRef)}>
                        <button className="btn btn-secondary px-2 md:px-3"
                          onClick={() => showColumnDropdown.value = !showColumnDropdown.value}
                          title={t('admin.users.columnSettings')}>
                          <svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                            <path strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z"></path>
                          </svg>
                          <span className="hidden md:inline">{t('admin.users.columnSettings')}</span>
                        </button>
                        {showColumnDropdown.value ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 overflow-y-auto rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                            {vFor(toggleableColumns.value, (col) => (<button className={cls([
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
                        onClick={() => showAttributesModal.value = true}
                        title={t('admin.users.attributes.configButton')}>
                        <Icon className="md:mr-1.5" name="cog" size="sm" />
                        <span className="hidden md:inline">{t('admin.users.attributes.configButton')}</span>
                      </button>
                    </div>
                    {selectedCount.value > 0 ? <button className="btn btn-secondary min-w-max flex-1 whitespace-nowrap md:flex-initial"
                        data-test="bulk-edit-limits"
                        onClick={() => showBulkEditModal.value = true}>
                        <Icon className="mr-2" name="users" size="md" />
                        {" "}
                        {t('admin.users.bulkLimits.action', { count: selectedCount.value })}
                      </button> : null}
                    {selectedCount.value > 0 ? <button className="btn btn-danger min-w-max flex-1 whitespace-nowrap md:flex-initial"
                        data-test="bulk-delete-users"
                        disabled={bulkDeleting.value}
                        onClick={() => bulkDeleteIds.value = [...selectedIds.value]}>
                        <Icon className="mr-2" name="trash" size="md" />
                        {" "}
                        {t('admin.users.bulkDelete.action', { count: selectedCount.value })}
                      </button> : null}
                    <button className="btn btn-primary min-w-max flex-1 whitespace-nowrap md:flex-initial"
                      onClick={() => showCreateModal.value = true}><Icon className="mr-2" name="plus" size="md" />{" "}{t('admin.users.createUser')}</button>
                  </div>
                </div></Fragment>}
              table={<Fragment><DataTable columns={columns.value}
                  data={users.value}
                  loading={loading.value}
                  rowKey="id"
                  selectable
                  selectedKeys={selectedIds.value}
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
                    </div></Fragment>), ...Object.fromEntries(columns.value.filter((c) => c.key.startsWith('attr_')).map((col) => { const attrId = Number(col.key.slice(5)); return [`cell-${col.key}`, ({ row }: any) => (<Fragment><div className="max-w-xs"><span className="block truncate text-sm surface-muted" title={getAttributeValue(row.id, attrId)}>{getAttributeValue(row.id, attrId)}</span></div></Fragment>)] as const })), "cell-role": ({ value }: any) => (<Fragment><span className={cls(['badge', value === 'admin' ? 'badge-purple' : 'badge-gray'])}>{t('admin.users.roles.' + value)}</span></Fragment>), "cell-groups": ({ row }: any) => (<Fragment>{allGroups.value.length > 0 ? <div className="flex flex-col gap-1">
                        {getUserGroups(row).exclusive.length > 0 ? <span className="group/ex relative inline-flex cursor-pointer items-center gap-1 whitespace-nowrap text-xs"
                            onClick={($event: any) => { $event.stopPropagation(); toggleExpandedGroup(row.id) }}>
                            <Icon className="h-3.5 w-3.5 text-purple-500 dark:text-purple-400" name="shield" size="xs" />
                            <span className="font-medium text-purple-600 dark:text-purple-400">{getUserGroups(row).exclusive.length}</span>
                            <span className="surface-muted">{t('admin.users.exclusiveLabel')}</span>
                            {expandedGroupUserId.value !== row.id ? <div className="pointer-events-none absolute left-0 top-full z-50 mt-1.5 px-3 py-2 text-xs opacity-0 shadow-lg transition-opacity duration-75 group-hover/ex:opacity-100 surface-panel">
                                <div className="flex flex-col gap-0.5 whitespace-nowrap">{vFor(getUserGroups(row).exclusive, (g) => (<span key={g.id}>{g.name}</span>))}</div>
                              </div> : null}
                            {expandedGroupUserId.value === row.id ? <div className="absolute left-0 top-full z-50 mt-1.5 min-w-[160px] overflow-hidden border border-[var(--surface-edge)] p-1 text-xs shadow-xl surface-panel">
                                <div className="border-b border-[var(--surface-edge)] px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider surface-muted">{t('admin.users.clickToReplace')}</div>
                                {vFor(getUserGroups(row).exclusive, (g) => (<div className="flex cursor-pointer items-center gap-2 rounded-[var(--surface-radius-item)] px-3 py-2 transition-colors hover:bg-primary-50/25 hover:text-primary-600 dark:hover:bg-primary-900/30 dark:hover:text-primary-400 surface-muted"
                                    onClick={($event: any) => { $event.stopPropagation(); openGroupReplace(row, g) }}
                                    key={g.id}>
                                    <Icon className="h-3.5 w-3.5 flex-shrink-0 opacity-50" name="swap" size="xs" />
                                    <span className="flex-1">{g.name}</span>
                                  </div>))}
                              </div> : null}
                          </span> : null}
                        {getUserGroups(row).publicGroups.length > 0 ? <span className="group/pub relative inline-flex cursor-default items-center gap-1 whitespace-nowrap text-xs">
                            <Icon className="h-3.5 w-3.5 surface-muted" name="globe" size="xs" />
                            <span className="font-medium surface-muted">{getUserGroups(row).publicGroups.length}</span>
                            <span className="surface-muted">{t('admin.users.publicLabel')}</span>
                            <div className="pointer-events-none absolute left-0 top-full z-50 mt-1.5 px-3 py-2 text-xs opacity-0 shadow-lg transition-opacity duration-75 group-hover/pub:opacity-100 surface-panel">
                              <div className="flex flex-col gap-0.5 whitespace-nowrap">{vFor(getUserGroups(row).publicGroups, (g) => (<span key={g.id}>{g.name}</span>))}</div>
                            </div>
                          </span> : null}
                        {getUserGroups(row).exclusive.length === 0 && getUserGroups(row).publicGroups.length === 0 ? <span className="text-xs surface-muted">-</span> : null}
                      </div> : <span className="text-xs surface-muted">-</span>}</Fragment>), "cell-subscriptions": ({ row }: { row: AdminUser }) => (<Fragment>{row.subscriptions && row.subscriptions.length > 0 ? <div className="flex flex-wrap gap-1.5">
                        {vFor(row.subscriptions, (sub) => (<GroupBadge name={sub.group?.name || ''}
                            platform={sub.group?.platform}
                            subscriptionType={sub.group?.subscription_type}
                            rateMultiplier={sub.group?.rate_multiplier}
                            daysRemaining={sub.expires_at ? getDaysRemaining(sub.expires_at) : null}
                            title={sub.expires_at ? formatDateTime(sub.expires_at) : ''}
                            key={sub.id} />))}
                      </div> : <span className="inline-flex items-center gap-1.5 rounded-md surface-inset px-2 py-1 text-xs surface-muted">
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
                      onClick={() => handlePlatformQuota(row)}><UserPlatformQuotaCell quotas={platformQuotaStats.value[row.id]} /></button></Fragment>), ...Object.fromEntries(USAGE_COLUMN_KEYS.map((usageKey) => [`header-${usageKey}`, ({ column }: any) => (<Fragment><div className="flex items-center gap-1.5">
                      <span>{column.label}</span>
                      <div className="usage-sort-trigger relative">
                        <button className={cls("flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:surface-hover surface-control", usageSort.value && usageSort.value.key === usageKey
                          ? 'text-primary-600 dark:text-primary-400'
                          : 'surface-muted')}
                          type="button"
                          title={t('admin.users.sortBy')}
                          data-test={`usage-sort-trigger-${usageKey}`}
                          onClick={($event: any) => { $event.stopPropagation(); toggleUsageSortMenu(usageKey) }}>
                          {usageSort.value && usageSort.value.key === usageKey ? <span className="text-[10px] normal-case font-medium tracking-normal">{usageSort.value.metric === 'today' ? t('admin.users.today') : t('admin.users.total')}</span> : null}
                          {usageSort.value && usageSort.value.key === usageKey ? <svg className={cls("h-3.5 w-3.5", { 'rotate-180': usageSort.value.order === 'desc' })}
                              fill="currentColor"
                              viewBox="0 0 20 20">
                              <path fillRule="evenodd"
                                d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z"
                                clipRule="evenodd"></path>
                            </svg> : <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 20 20"><path d="M10 3l-4 5h8l-4-5zM10 17l4-5H6l4 5z"></path></svg>}
                        </button>
                        {openUsageSortMenu.value === usageKey ? <div className="absolute right-0 top-full z-50 mt-1 min-w-[120px] rounded-lg border border-[var(--surface-edge)] py-1 shadow-lg surface-panel">
                            {vFor((['today', 'total'] as const).slice(), (metric) => (<button className={cls("flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs normal-case tracking-normal hover:surface-hover surface-control", isUsageSortActive(usageKey, metric)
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
                    </div></Fragment>)])), "cell-usage": ({ row }: any) => (<Fragment><PlatformUsageBreakdown today={usageStats.value[row.id]?.today_actual_cost ?? 0}
                      total={usageStats.value[row.id]?.total_actual_cost ?? 0}
                      byPlatform={usageStats.value[row.id]?.by_platform} /></Fragment>), "cell-usage_anthropic": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'anthropic')} /></Fragment>), "cell-usage_openai": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'openai')} /></Fragment>), "cell-usage_gemini": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'gemini')} /></Fragment>), "cell-usage_antigravity": ({ row }: any) => (<Fragment><PlatformCostCell usage={getPlatformUsage(row.id, 'antigravity')} /></Fragment>), "cell-concurrency": ({ row }: any) => (<Fragment><UserConcurrencyCell current={row.current_concurrency ?? 0} max={row.concurrency} /></Fragment>), "cell-status": ({ value }: any) => (<Fragment><div className="flex items-center gap-1.5">
                      <span className={cls([
                        'console-data-mark inline-block h-2 w-2 rounded-full',
                        value === 'active' ? 'bg-green-500' : 'bg-red-500'
                      ])}></span>
                      <span className="text-sm surface-muted">{value === 'active' ? t('common.active') : t('admin.users.disabled')}</span>
                    </div></Fragment>), "cell-created_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{formatDateTime(value)}</span></Fragment>), "cell-last_used_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value ? formatDateTime(value) : '-'}</span></Fragment>), "cell-last_active_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value ? formatDateTime(value) : '-'}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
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
                      <button className={cls("table-action table-action-neutral action-menu-trigger", { 'table-action-active': activeMenuId.value === row.id })}
                        onClick={($event: any) => openActionMenu(row, $event)}><Icon name="more" size="sm" /><span className="text-xs">{t('common.more')}</span></button>
                    </div></Fragment>), "empty": () => (<Fragment><VueEmptyState title={t('admin.users.noUsersYet')}
                      description={t('admin.users.createFirstUser')}
                      actionText={t('admin.users.createUser')}
                      onAction={() => showCreateModal.value = true} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment>{pagination.total > 0 ? <Pagination page={pagination.page}
                    total={pagination.total}
                    pageSize={pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <Portal>{activeMenuId.value !== null && menuPosition.value ? <div className="action-menu-content fixed z-[9999] w-48 overflow-hidden shadow-lg ring-1 ring-black/5 dark:ring-white/10 surface-panel"
                  role="menu"
                  tabIndex={-1}
                  onKeyDown={($event: any) => { if ($event.key === 'Escape') { $event.preventDefault(); closeActionMenu() } }}
                  style={sty({ top: menuPosition.value.top + 'px', left: menuPosition.value.left + 'px' })}>
                  <div className="py-1">
                    {vFor(users.value, (user) => (<Fragment key={user.id}>{user.id === activeMenuId.value ? <Fragment><button className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control surface-muted"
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
      <ConfirmDialog open={showDeleteDialog.value}
              title={t('admin.users.deleteUser')}
              message={t('admin.users.deleteConfirm', { email: deletingUser.value?.email })}
              danger={true}
              onConfirm={confirmDelete}
              onClose={() => showDeleteDialog.value = false} />
      <ConfirmDialog open={bulkDeleteIds.value.length > 0}
              title={t('admin.users.bulkDelete.title')}
              message={t('admin.users.bulkDelete.confirm', { count: bulkDeleteIds.value.length })}
              confirmText={t('common.delete')}
              danger
              onConfirm={confirmBulkDelete}
              onClose={() => bulkDeleteIds.value = []} />
      <UserCreateModal show={showCreateModal.value} onClose={() => showCreateModal.value = false} onSuccess={loadUsers} />
      <UserEditModal show={showEditModal.value} user={editingUser.value} onClose={closeEditModal} onSuccess={loadUsers} />
      <BulkEditUserModal show={showBulkEditModal.value}
              selectedIds={selectedIds.value}
              onClose={() => showBulkEditModal.value = false}
              onSuccess={handleBulkLimitsSuccess} />
      <UserPlatformQuotaModal show={showPlatformQuotaModal.value}
              user={platformQuotaUser.value}
              onClose={closePlatformQuotaModal}
              onSuccess={loadUsers} />
      <UserApiKeysModal show={showApiKeysModal.value} user={viewingUser.value} onClose={closeApiKeysModal} />
      <UserAllowedGroupsModal show={showAllowedGroupsModal.value}
              user={allowedGroupsUser.value}
              onClose={closeAllowedGroupsModal}
              onSuccess={loadUsers} />
      <UserBalanceModal show={showBalanceModal.value}
              user={balanceUser.value}
              operation={balanceOperation.value}
              onClose={closeBalanceModal}
              onSuccess={loadUsers} />
      <UserBalanceHistoryModal show={showBalanceHistoryModal.value}
              user={balanceHistoryUser.value}
              onClose={closeBalanceHistoryModal}
              onDeposit={handleDepositFromHistory}
              onWithdraw={handleWithdrawFromHistory} />
      <UserGroupBalancesModal show={showGroupBalancesModal.value}
              user={groupBalancesUser.value}
              onClose={closeGroupBalancesModal} />
      <GroupReplaceModal show={showGroupReplaceModal.value}
              user={groupReplaceUser.value}
              oldGroup={groupReplaceOldGroup.value}
              allGroups={allGroups.value}
              onClose={closeGroupReplaceModal}
              onSuccess={loadUsers} />
      <UserAttributesConfigModal show={showAttributesModal.value} onClose={handleAttributesModalClose} />
    </>
  )
}
