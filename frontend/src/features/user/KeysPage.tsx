/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/user/KeysView.vue
import { useSetup, ref, reactive, computed, watch, onMounted, onUnmounted, useI18n, cls, sty, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { Portal } from '@/components/common/overlay'
import { useLocaleRefresh } from '@/lib/vueLocaleRefresh'
import { useAppStore } from '@/lib/vueCompatServices'
import { useOnboardingStore } from '@/lib/vueCompatServices'
import { useClipboard } from '@/lib/vueCompatServices'
import { getPersistedPageSize } from '@/composables/usePersistedPageSize'
import { keysAPI, authAPI, usageAPI, userGroupsAPI } from '@/api'
import { useGroupRateQuotes } from '@/lib/vueQuoteComposables'
import { useQuoteRefresh } from '@/lib/vueQuoteComposables'
import type { ApiKey, Group, PublicSettings, SubscriptionType, GroupPlatform, UpdateApiKeyRequest } from '@/types'
import type { DataColumn } from '@/components/common/DataTable'
import type { BatchApiKeyUsageStats } from '@/api/usage'
import { formatDateTime } from '@/utils/format'
import { maskApiKey } from '@/utils/maskApiKey'
import { extractI18nErrorMessage } from '@/utils/apiError'
import { platformBadgeLightClass } from '@/utils/platformColors'
import { KEY_GROUP_PROVIDERS, KEY_GROUP_PROVIDER_ICONS, getKeyGroupProvider, type KeyGroupProvider } from '@/utils/keyGroupProviders'
import {
  CC_SWITCH_USAGE_SCRIPT,
  buildCcSwitchImportDeeplink,
  type CcSwitchClientType
} from '@/utils/ccswitchImport'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { SearchInput } from '@/components/common/SearchInput'
import { Select, CheckboxDropdown, type SelectOption, type CheckboxOption } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import EndpointPopover from '@/components/keys/EndpointPopover'
import { DataTable } from '@/components/common/DataTable'
import { GroupBadge } from '@/components/common/GroupBadge'
import { ActionMenu, type ActionMenuItem } from '@/components/common/ActionMenu'
import EmptyState from '@/components/common/VueEmptyState'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import GroupOptionItem from '@/components/common/GroupOptionItem'
import GroupRateSummary from '@/components/keys/GroupRateSummary'
import NativeAccessFields from '@/components/keys/NativeAccessFields'
import { Toggle } from '@/components/common/Toggle'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import BulkEditKeysModal from '@/components/keys/BulkEditKeysModal'
import { ConfirmDialog } from '@/components/common/overlay'
import UseKeyModal from '@/components/keys/UseKeyModal'
import KeyTestModal from '@/components/keys/KeyTestModal'
import './keysPage.css'

interface GroupOption extends SelectOption {
  value: number
  label: string
  description: string | null
  rate: number
  userRate: number | null
  peakRateEnabled: boolean
  peakStart: string
  peakEnd: string
  peakRateMultiplier: number
  subscriptionType: SubscriptionType
  platform: GroupPlatform
}

type AggregateGroupOption = CheckboxOption<number> & { group?: Group }

type CcsClientOption = { clientType: CcSwitchClientType; icon: 'terminal' | 'sparkles'; label: string }

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) {
  let fn = __refCache.get(refObj)
  if (!fn) {
    fn = (el: any) => { refObj.value = el }
    __refCache.set(refObj, fn)
  }
  return fn
}

export default function KeysView() {
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()

    // Helper to format date for datetime-local input
    const formatDateTimeLocal = (isoDate: string): string => {
      const date = new Date(isoDate)
      const pad = (n: number) => n.toString().padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    const appStore = useAppStore()
    const onboardingStore = useOnboardingStore()
    const { copyToClipboard: clipboardCopy } = useClipboard()
    const { groups: quotedGroups, loading: quotesLoading, failed: quotesFailed, refresh: refreshQuotes } = useGroupRateQuotes()
    const quoteFor = (id: number | null) => quotedGroups.value.find(group => group.id === id)
    useQuoteRefresh(refreshQuotes)

    const allColumns = computed<DataColumn<ApiKey>[]>(() => [
      { key: 'name', label: t('common.name'), sortable: true },
      { key: 'id', label: t('keys.id'), sortable: true },
      { key: 'key', label: t('keys.apiKey'), sortable: false },
      { key: 'group', label: t('keys.group'), sortable: true },
      { key: 'current_concurrency', label: t('keys.currentConcurrency'), sortable: true },
      { key: 'usage', label: t('keys.usage'), sortable: false },
      { key: 'rate_limit', label: t('keys.rateLimitColumn'), sortable: false },
      { key: 'expires_at', label: t('keys.expiresAt'), sortable: true },
      { key: 'status', label: t('common.status'), sortable: true },
      { key: 'last_used_at', label: t('keys.lastUsedAt'), sortable: true },
      { key: 'last_used_ip', label: t('keys.lastUsedIP'), sortable: false },
      { key: 'created_at', label: t('keys.created'), sortable: true },
      { key: 'actions', label: t('common.actions'), sortable: false }
    ])

    const ALWAYS_VISIBLE_COLUMNS = new Set(['name', 'actions'])
    const DEFAULT_HIDDEN_COLUMNS = ['id', 'rate_limit', 'last_used_at', 'last_used_ip']
    const HIDDEN_COLUMNS_KEY = 'api-key-hidden-columns'
    const COLUMN_SETTINGS_VERSION_KEY = 'api-key-column-settings-version'
    const COLUMN_SETTINGS_VERSION = 3
    const VERSION_NEW_HIDDEN_COLUMNS: Record<number, string[]> = {
      2: ['last_used_ip'],
      3: ['id']
    }

    const toggleableColumns = computed(() =>
      allColumns.value.filter((col) => !ALWAYS_VISIBLE_COLUMNS.has(col.key))
    )

    const hiddenColumns = reactive<Set<string>>(new Set())

    const saveColumnsToStorage = () => {
      try {
        localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...hiddenColumns]))
        localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
      } catch (error) {
        console.error('Failed to save API key table columns:', error)
      }
    }

    const loadSavedColumns = () => {
      hiddenColumns.clear()
      try {
        const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY)
        if (saved) {
          const parsed = JSON.parse(saved) as string[]
          const validColumnKeys = new Set(allColumns.value.map((col) => col.key))
          parsed
            .filter((key) =>
              typeof key === 'string' &&
              validColumnKeys.has(key) &&
              !ALWAYS_VISIBLE_COLUMNS.has(key)
            )
            .forEach((key) => hiddenColumns.add(key))
          const storedVersion = Number(localStorage.getItem(COLUMN_SETTINGS_VERSION_KEY) ?? '1')
          if (storedVersion < COLUMN_SETTINGS_VERSION) {
            for (let v = storedVersion + 1; v <= COLUMN_SETTINGS_VERSION; v++) {
              for (const key of VERSION_NEW_HIDDEN_COLUMNS[v] ?? []) {
                if (validColumnKeys.has(key) && !ALWAYS_VISIBLE_COLUMNS.has(key)) {
                  hiddenColumns.add(key)
                }
              }
            }
            saveColumnsToStorage()
          } else {
            localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
          }
        } else {
          DEFAULT_HIDDEN_COLUMNS.forEach((key) => hiddenColumns.add(key))
          localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
        }
      } catch (error) {
        console.error('Failed to load API key table columns:', error)
        DEFAULT_HIDDEN_COLUMNS.forEach((key) => hiddenColumns.add(key))
      }
    }

    const toggleColumn = (key: string) => {
      if (ALWAYS_VISIBLE_COLUMNS.has(key)) return
      if (hiddenColumns.has(key)) {
        hiddenColumns.delete(key)
      } else {
        hiddenColumns.add(key)
      }
      saveColumnsToStorage()
    }

    const isColumnVisible = (key: string) => !hiddenColumns.has(key)

    const columns = computed<DataColumn<ApiKey>[]>(() =>
      allColumns.value.filter((col) => ALWAYS_VISIBLE_COLUMNS.has(col.key) || !hiddenColumns.has(col.key))
    )

    const apiKeys = ref<ApiKey[]>([])
    const selectedIds = ref<number[]>([])
    const showBulkEditModal = ref(false)
    const selectedApiKeys = computed(() => apiKeys.value.filter((key) => selectedIds.value.includes(key.id)))

    const handleSelectionChange = (ids: Array<string | number>) => {
      const visibleIds = new Set(apiKeys.value.map((key) => key.id))
      selectedIds.value = [...new Set(ids.map(Number))].filter((id) => visibleIds.has(id))
    }

    const handleBulkUpdated = (succeededIds: number[]) => {
      const succeeded = new Set(succeededIds)
      selectedIds.value = selectedIds.value.filter((id) => !succeeded.has(id))
      loadApiKeys()
    }

    const groups = ref<Group[]>([])
    const loading = ref(false)
    const submitting = ref(false)
    const now = ref(new Date())
    let resetTimer: ReturnType<typeof setInterval> | null = null
    const usageStats = ref<Record<string, BatchApiKeyUsageStats>>({})
    const usageLoading = ref(false)
    const userGroupRates = ref<Record<number, number>>({})

    const pagination = ref({
      page: 1,
      page_size: getPersistedPageSize(),
      total: 0,
      pages: 0
    })
    const sortState = ref({
      sort_by: 'name',
      sort_order: 'asc' as 'asc' | 'desc'
    })

    // Filter state
    const filterSearch = ref('')
    const filterStatus = ref('')
    const filterGroupId = ref<string | number>('')

    const showCreateModal = ref(false)
    const showEditModal = ref(false)
    const showDeleteDialog = ref(false)
    const showResetQuotaDialog = ref(false)
    const showResetRateLimitDialog = ref(false)
    const showUseKeyModal = ref(false)
    const createdKey = ref<ApiKey | null>(null)
    const showTestModal = ref(false)
    const showColumnDropdown = ref(false)
    const pendingCcsRow = ref<ApiKey | null>(null)
    const selectingCodexTransport = computed(() => pendingCcsRow.value?.group?.platform === 'openai')
    const ccsClientOptions = computed<CcsClientOption[]>(() => selectingCodexTransport.value
      ? [
          { clientType: 'codex-http', icon: 'terminal', label: 'codexHttp' },
          { clientType: 'codex-websocket', icon: 'terminal', label: 'codexWebSocket' }
        ]
      : pendingCcsRow.value?.group?.platform === 'composite'
        ? [
            { clientType: 'claude', icon: 'terminal', label: 'claudeCode' },
            { clientType: 'codex-http', icon: 'terminal', label: 'codexHttp' },
            { clientType: 'gemini', icon: 'sparkles', label: 'geminiCli' }
          ]
        : [
            { clientType: 'claude', icon: 'terminal', label: 'claudeCode' },
            { clientType: 'gemini', icon: 'sparkles', label: 'geminiCli' }
          ])
    const selectedKey = ref<ApiKey | null>(null)
    const selectedTestKey = ref<ApiKey | null>(null)
    const editingAggregateGroupIDs = ref<number[]>([])
    let keyEditRequestID = 0
    const copiedKeyId = ref<number | null>(null)
    const changingGroupIds = ref(new Set<number>())
    const groupSelectorKeyId = ref<number | null>(null)
    const publicSettings = ref<PublicSettings | null>(null)
    const dropdownRef = ref<HTMLElement | null>(null)
    const columnDropdownRef = ref<HTMLElement | null>(null)
    const dropdownPosition = ref<{ top?: number; bottom?: number; left: number } | null>(null)
    const groupButtonRefs = { value: new Map<number, HTMLElement>() }
    let abortController: AbortController | null = null

    // Get the currently selected key for group change
    const selectedKeyForGroup = computed(() => {
      if (groupSelectorKeyId.value === null) return null
      return apiKeys.value.find((k) => k.id === groupSelectorKeyId.value) || null
    })

    const setGroupButtonRef = (keyId: number, el: Element | null) => {
      if (el instanceof HTMLElement) {
        groupButtonRefs.value.set(keyId, el)
      } else {
        groupButtonRefs.value.delete(keyId)
      }
    }

    const nativeAccessFields = ref<{ validate: () => boolean } | null>(null)
    const formData = ref({
      group_binding_mode: 'single' as 'single' | 'all' | 'custom',
      aggregate_group_ids: [] as number[],
      name: '',
      conversion_enabled: false,
      default_client: '',
      default_endpoint: '',
      group_id: null as number | null,
      status: 'active' as 'active' | 'inactive',
      use_custom_key: false,
      custom_key: '',
      enable_ip_restriction: false,
      ip_whitelist: '',
      ip_blacklist: '',
      // Quota settings (empty = unlimited)
      enable_quota: false,
      quota: null as number | null,
      // Rate limit settings
      enable_rate_limit: false,
      rate_limit_5h: null as number | null,
      rate_limit_1d: null as number | null,
      rate_limit_7d: null as number | null,
      enable_expiration: false,
      expiration_preset: '30' as '7' | '30' | '90' | 'custom',
      expiration_date: ''
    })

    // 自定义Key验证
    const customKeyError = computed(() => {
      if (!formData.value.use_custom_key || !formData.value.custom_key) {
        return ''
      }
      const key = formData.value.custom_key
      if (key.length < 16) {
        return t('keys.customKeyTooShort')
      }
      // 检查字符：只允许字母、数字、下划线、连字符
      if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
        return t('keys.customKeyInvalidChars')
      }
      return ''
    })

    const statusOptions = computed(() => [
      { value: 'active', label: t('common.active') },
      { value: 'inactive', label: t('common.inactive') }
    ])

    const shouldSubmitEditStatus = (key: ApiKey, status: 'active' | 'inactive') => {
      if (key.status === 'disabled' || key.status === 'quota_exhausted' || key.status === 'expired') {
        return status === 'active'
      }
      return true
    }

    // Filter dropdown options
    const groupFilterOptions = computed(() => [
      { value: '', label: t('keys.allGroups') },
      { value: 0, label: t('keys.noGroup') },
      ...groups.value.map((g) => ({ value: g.id, label: g.name }))
    ])

    const statusFilterOptions = computed(() => [
      { value: '', label: t('keys.allStatus') },
      { value: 'active', label: t('keys.status.active') },
      { value: 'inactive', label: t('keys.status.inactive') },
      { value: 'disabled', label: t('keys.status.disabled') },
      { value: 'quota_exhausted', label: t('keys.status.quota_exhausted') },
      { value: 'expired', label: t('keys.status.expired') }
    ])

    const onFilterChange = () => {
      selectedIds.value = []
      pagination.value.page = 1
      loadApiKeys()
    }

    const onGroupFilterChange = (value: string | number | boolean | null) => {
      filterGroupId.value = value as string | number
      onFilterChange()
    }

    const onStatusFilterChange = (value: string | number | boolean | null) => {
      filterStatus.value = value as string
      onFilterChange()
    }

    // Convert groups to Select options format with rate multiplier and subscription type
    const groupOptions = computed<GroupOption[]>(() =>
      groups.value.map((group) => ({
        value: group.id,
        label: group.name,
        description: group.description,
        rate: group.rate_multiplier,
        userRate: userGroupRates.value[group.id] ?? null,
        peakRateEnabled: group.peak_rate_enabled,
        peakStart: group.peak_start,
        peakEnd: group.peak_end,
        peakRateMultiplier: group.peak_rate_multiplier,
        subscriptionType: group.subscription_type,
        platform: group.platform
      }))
    )

    const aggregateModeOptions = computed(() => [
      { value: 'all', label: t('keys.aggregateAll') },
      { value: 'custom', label: t('keys.aggregateCustom') }
    ])
    const aggregateGroupOptions = computed(() => {
      const options: AggregateGroupOption[] = groups.value
        .filter(group => group.platform !== 'composite' && group.subscription_type === 'standard')
        .map(group => ({ value: group.id, label: `${group.name} · ×${userGroupRates.value[group.id] ?? group.rate_multiplier}`, group }))
      for (const id of formData.value.aggregate_group_ids) {
        if (!options.some(option => option.value === id)) options.push({ value: id, label: t('keys.aggregateUnavailable', { id }) })
      }
      return options
    })
    const startAggregateCreate = () => {
      closeModals()
      formData.value.group_binding_mode = 'all'
      showCreateModal.value = true
    }

    const createProvider = ref<KeyGroupProvider>('anthropic')
    const createProviderOptions = computed(() => KEY_GROUP_PROVIDERS.map((value) => ({
      value,
      label: t(`keys.providers.${value}`),
      count: groups.value.filter((group) => getKeyGroupProvider(group.platform) === value).length
    })))

    const formGroupOptions = computed(() => showEditModal.value
      ? groupOptions.value
      : groupOptions.value.filter((group) => getKeyGroupProvider(group.platform) === createProvider.value)
    )

    const selectCreateProvider = (provider: KeyGroupProvider) => {
      if (createProvider.value === provider) return
      createProvider.value = provider
      formData.value.group_id = null
    }

    // Also handles groups arriving after the create dialog has already opened.
    watch([showCreateModal, createProviderOptions], ([isOpen, providers]: [boolean, Array<{ value: KeyGroupProvider; count: number }>], [wasOpen]) => {
      if (!isOpen) return
      if (!wasOpen || !providers.some((provider) => provider.value === createProvider.value && provider.count > 0)) {
        selectCreateProvider(providers.find((provider) => provider.count > 0)?.value ?? 'anthropic')
      }
      if (!formGroupOptions.value.some((group) => group.value === formData.value.group_id)) {
        formData.value.group_id = null
      }
    })

    // Group dropdown search
    const groupSearchQuery = ref('')
    const filteredGroupOptions = computed(() => {
      const query = groupSearchQuery.value.trim().toLowerCase()
      if (!query) return groupOptions.value
      return groupOptions.value.filter((opt) => {
        return opt.label.toLowerCase().includes(query) ||
          (opt.description && opt.description.toLowerCase().includes(query))
      })
    })

    const copyToClipboard = async (text: string, keyId: number) => {
      const success = await clipboardCopy(text, t('keys.copied'))
      if (success) {
        copiedKeyId.value = keyId
        setTimeout(() => {
          copiedKeyId.value = null
        }, 800)
      }
    }

    const isAbortError = (error: unknown) => {
      if (!error || typeof error !== 'object') return false
      const { name, code } = error as { name?: string; code?: string }
      return name === 'AbortError' || code === 'ERR_CANCELED'
    }

    const loadApiKeys = async () => {
      abortController?.abort()
      const controller = new AbortController()
      abortController = controller
      const { signal } = controller
      loading.value = true
      usageLoading.value = false
      try {
        // Build filters
        const filters: {
          search?: string
          status?: string
          group_id?: number | string
          sort_by?: string
          sort_order?: 'asc' | 'desc'
        } = {}
        if (filterSearch.value) filters.search = filterSearch.value
        if (filterStatus.value) filters.status = filterStatus.value
        if (filterGroupId.value !== '') filters.group_id = filterGroupId.value
        filters.sort_by = sortState.value.sort_by
        filters.sort_order = sortState.value.sort_order

        const response = await keysAPI.list(pagination.value.page, pagination.value.page_size, filters, {
          signal
        })
        if (signal.aborted) return
        apiKeys.value = response.items
        handleSelectionChange(selectedIds.value)
        pagination.value.total = response.total
        pagination.value.pages = response.pages

        // 用量统计要聚合 30 天的 usage_logs，可能比列表慢很多：不阻塞表格渲染，单独加载
        usageLoading.value = response.items.length > 0
        if (response.items.length > 0) {
          void loadUsageStats(response.items.map((k) => k.id), signal)
        }
      } catch (error) {
        if (isAbortError(error)) {
          return
        }
        appStore.showError(t('keys.failedToLoad'))
      } finally {
        if (abortController === controller) {
          loading.value = false
        }
      }
    }

    let groupsRequest = 0
    const loadUsageStats = async (keyIds: number[], signal: AbortSignal) => {
      try {
        const usageResponse = await usageAPI.getDashboardApiKeysUsage(keyIds, { signal })
        if (signal.aborted) return
        usageStats.value = usageResponse.stats
      } catch (e) {
        if (!isAbortError(e)) {
          console.error('Failed to load usage stats:', e)
        }
      } finally {
        if (!signal.aborted) {
          usageLoading.value = false
        }
      }
    }

    const loadGroups = async () => {
      const request = ++groupsRequest
      try {
        const result = await userGroupsAPI.getAvailable()
        if (request === groupsRequest) groups.value = result
      } catch (error) {
        console.error('Failed to load groups:', error)
      }
    }

    const loadUserGroupRates = async () => {
      try {
        userGroupRates.value = await userGroupsAPI.getUserGroupRates()
      } catch (error) {
        console.error('Failed to load user group rates:', error)
      }
    }

    const loadPublicSettings = async () => {
      try {
        publicSettings.value = await authAPI.getPublicSettings()
      } catch (error) {
        console.error('Failed to load public settings:', error)
      }
    }

    const openUseKeyModal = (key: ApiKey) => {
      selectedKey.value = key
      showUseKeyModal.value = true
    }

    const closeUseKeyModal = () => {
      showUseKeyModal.value = false
      createdKey.value = null
      selectedKey.value = null
    }

    const openTestModal = (key: ApiKey) => {
      selectedTestKey.value = key
      showTestModal.value = true
    }

    const closeTestModal = () => {
      showTestModal.value = false
      selectedTestKey.value = null
    }

    const handlePageChange = (page: number) => {
      selectedIds.value = []
      pagination.value.page = page
      loadApiKeys()
    }

    const handlePageSizeChange = (pageSize: number) => {
      selectedIds.value = []
      pagination.value.page_size = pageSize
      pagination.value.page = 1
      loadApiKeys()
    }

    const handleSort = (key: string, order: 'asc' | 'desc') => {
      selectedIds.value = []
      sortState.value.sort_by = key
      sortState.value.sort_order = order
      pagination.value.page = 1
      loadApiKeys()
    }

    const editKey = async (key: ApiKey) => {
      const requestID = ++keyEditRequestID
      selectedKey.value = key
      // The list hides groups the user can no longer use, but the stored aggregate
      // scope must survive an unrelated edit; read it from the key detail.
      let storedAggregateGroupIDs = [...(key.aggregate_group_ids || [])]
      if (key.group_binding_mode === 'custom') {
        try {
          const detail = await keysAPI.getById(key.id)
          storedAggregateGroupIDs = [...(detail.aggregate_group_ids || storedAggregateGroupIDs)]
        } catch (error) {
          if (requestID !== keyEditRequestID) return
          console.error('Error loading API key detail:', error)
          appStore.showError(t('keys.failedToLoad'))
          selectedKey.value = null
          return
        }
      }
      if (requestID !== keyEditRequestID) return
      editingAggregateGroupIDs.value = [...storedAggregateGroupIDs]
      const hasIPRestriction = (key.ip_whitelist?.length ?? 0) > 0 || (key.ip_blacklist?.length ?? 0) > 0
      const hasExpiration = !!key.expires_at
      formData.value = {
        group_binding_mode: key.group_binding_mode || 'single',
        aggregate_group_ids: storedAggregateGroupIDs,
        name: key.name,
        conversion_enabled: key.conversion_enabled || false,
        default_client: key.default_client || '',
        default_endpoint: key.default_endpoint || '',
        group_id: key.group_id,
        status: key.status === 'active' ? 'active' : 'inactive',
        use_custom_key: false,
        custom_key: '',
        enable_ip_restriction: hasIPRestriction,
        ip_whitelist: (key.ip_whitelist || []).join('\n'),
        ip_blacklist: (key.ip_blacklist || []).join('\n'),
        enable_quota: key.quota > 0,
        quota: key.quota > 0 ? key.quota : null,
        enable_rate_limit: (key.rate_limit_5h > 0) || (key.rate_limit_1d > 0) || (key.rate_limit_7d > 0),
        rate_limit_5h: key.rate_limit_5h || null,
        rate_limit_1d: key.rate_limit_1d || null,
        rate_limit_7d: key.rate_limit_7d || null,
        enable_expiration: hasExpiration,
        expiration_preset: 'custom',
        expiration_date: key.expires_at ? formatDateTimeLocal(key.expires_at) : ''
      }
      showEditModal.value = true
    }

    const toggleKeyStatus = async (key: ApiKey) => {
      const newStatus = key.status === 'active' ? 'inactive' : 'active'
      try {
        await keysAPI.toggleStatus(key.id, newStatus)
        appStore.showSuccess(
          newStatus === 'active' ? t('keys.keyEnabledSuccess') : t('keys.keyDisabledSuccess')
        )
        loadApiKeys()
      } catch (error) {
        appStore.showError(t('keys.failedToUpdateStatus'))
      }
    }

    const openGroupSelector = (key: ApiKey) => {
      if (key.group_binding_mode === 'all' || key.group_binding_mode === 'custom') { editKey(key); return }
      if (groupSelectorKeyId.value === key.id) {
        groupSelectorKeyId.value = null
        dropdownPosition.value = null
      } else {
        const buttonEl = groupButtonRefs.value.get(key.id)
        if (buttonEl) {
          const rect = buttonEl.getBoundingClientRect()
          const dropdownEstHeight = 400 // estimated max dropdown height
          const dropdownEstWidth = Math.min(380, window.innerWidth - 16)
          const spaceBelow = window.innerHeight - rect.bottom
          const spaceAbove = rect.top
          // 夹取 left，避免窄屏下浮层超出视口右缘
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - dropdownEstWidth - 8))

          if (spaceBelow < dropdownEstHeight && spaceAbove > spaceBelow) {
            // Not enough space below, pop upward
            dropdownPosition.value = {
              bottom: window.innerHeight - rect.top + 4,
              left
            }
          } else {
            // Default: pop downward
            dropdownPosition.value = {
              top: rect.bottom + 4,
              left
            }
          }
        }
        groupSelectorKeyId.value = key.id
        groupSearchQuery.value = ''
      }
    }

    const changeGroup = async (key: ApiKey, newGroupId: number | null) => {
      groupSelectorKeyId.value = null
      dropdownPosition.value = null
      if (key.group_id === newGroupId || changingGroupIds.value.has(key.id)) return

      changingGroupIds.value.add(key.id)
      try {
        await keysAPI.update(key.id, { group_id: newGroupId })
        appStore.showSuccess(t('keys.groupChangedSuccess'))
        loadApiKeys()
      } catch (error) {
        appStore.showError(t('keys.failedToChangeGroup'))
      } finally {
        changingGroupIds.value.delete(key.id)
      }
    }

    const closeGroupSelector = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      // Check if click is inside the dropdown or the trigger button
      if (!target.closest('.group\\/dropdown') && !dropdownRef.value?.contains(target)) {
        groupSelectorKeyId.value = null
        dropdownPosition.value = null
      }
      if (columnDropdownRef.value && !columnDropdownRef.value.contains(target)) {
        showColumnDropdown.value = false
      }
    }

    // Each row shows its two everyday actions; the rest live in one "more" menu.
    const keyRowActions = (key: ApiKey): ActionMenuItem[] => [
      { key: 'edit', label: t('common.edit'), icon: 'edit' },
      { key: 'ccswitch', label: t('keys.importToCcSwitch'), icon: 'upload', hidden: !!publicSettings.value?.hide_ccs_import_button },
      key.status === 'active'
        ? { key: 'toggle', label: t('keys.disable'), icon: 'ban', tone: 'warning', mutates: true }
        : { key: 'toggle', label: t('keys.enable'), icon: 'checkCircle', mutates: true },
      { key: 'delete', label: t('common.delete'), icon: 'trash', tone: 'danger', mutates: true },
    ]

    const handleKeyRowAction = (key: ApiKey, action: string) => {
      if (action === 'edit') void editKey(key)
      else if (action === 'ccswitch') importToCcswitch(key)
      else if (action === 'toggle') void toggleKeyStatus(key)
      else if (action === 'delete') confirmDelete(key)
    }

    const confirmDelete = (key: ApiKey) => {
      selectedKey.value = key
      showDeleteDialog.value = true
    }

    const handleSubmit = async () => {
      if (nativeAccessFields.value && !nativeAccessFields.value.validate()) return
      // Validate group_id is required
      if (formData.value.group_binding_mode === 'single' && formData.value.group_id === null) {
        appStore.showError(t('keys.groupRequired'))
        return
      }

      if (formData.value.group_binding_mode === 'custom' && formData.value.aggregate_group_ids.length === 0) {
        appStore.showError(t('keys.aggregateGroupsRequired'))
        return
      }

      // Validate custom key if enabled
      if (!showEditModal.value && formData.value.use_custom_key) {
        if (!formData.value.custom_key) {
          appStore.showError(t('keys.customKeyRequired'))
          return
        }
        if (customKeyError.value) {
          appStore.showError(customKeyError.value)
          return
        }
      }

      // Parse IP lists only if IP restriction is enabled
      const parseIPList = (text: string): string[] =>
        text.split('\n').map(ip => ip.trim()).filter(ip => ip.length > 0)
      const ipWhitelist = formData.value.enable_ip_restriction ? parseIPList(formData.value.ip_whitelist) : []
      const ipBlacklist = formData.value.enable_ip_restriction ? parseIPList(formData.value.ip_blacklist) : []

      // Calculate quota value (null/empty/0 = unlimited, stored as 0)
      const quota = formData.value.quota && formData.value.quota > 0 ? formData.value.quota : 0

      // Calculate expiration
      let expiresInDays: number | undefined
      let expiresAt: string | null | undefined
      if (formData.value.enable_expiration && formData.value.expiration_date) {
        if (!showEditModal.value) {
          // Create mode: calculate days from date
          const expDate = new Date(formData.value.expiration_date)
          const now = new Date()
          const diffDays = Math.ceil((expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
          expiresInDays = diffDays > 0 ? diffDays : 1
        } else {
          // Edit mode: use custom date directly
          expiresAt = new Date(formData.value.expiration_date).toISOString()
        }
      } else if (showEditModal.value) {
        // Edit mode: if expiration disabled or date cleared, send empty string to clear
        expiresAt = ''
      }

      // Calculate rate limit values (send 0 when toggle is off)
      const rateLimitData = formData.value.enable_rate_limit ? {
        rate_limit_5h: formData.value.rate_limit_5h && formData.value.rate_limit_5h > 0 ? formData.value.rate_limit_5h : 0,
        rate_limit_1d: formData.value.rate_limit_1d && formData.value.rate_limit_1d > 0 ? formData.value.rate_limit_1d : 0,
        rate_limit_7d: formData.value.rate_limit_7d && formData.value.rate_limit_7d > 0 ? formData.value.rate_limit_7d : 0,
      } : { rate_limit_5h: 0, rate_limit_1d: 0, rate_limit_7d: 0 }

      submitting.value = true
      try {
        if (showEditModal.value && selectedKey.value) {
          const mode = formData.value.group_binding_mode
          const originalIDs = editingAggregateGroupIDs.value
          const currentIDs = mode === 'custom' ? formData.value.aggregate_group_ids : []
          const bindingChanged = mode !== (selectedKey.value.group_binding_mode || 'single') ||
            (mode === 'custom' && (currentIDs.length !== originalIDs.length || currentIDs.some(id => !originalIDs.includes(id))))
          const updates: UpdateApiKeyRequest = {
            ...(mode !== 'single' && bindingChanged ? { group_binding_mode: mode, aggregate_group_ids: currentIDs } : {}),
            name: formData.value.name,
            conversion_enabled: groups.value.find(group => group.id === formData.value.group_id)?.platform === 'composite' && formData.value.conversion_enabled,
            default_client: formData.value.default_client,
            default_endpoint: formData.value.default_endpoint,
            group_id: formData.value.group_binding_mode === 'single' ? formData.value.group_id : undefined,
            ip_whitelist: ipWhitelist,
            ip_blacklist: ipBlacklist,
            quota: quota,
            expires_at: expiresAt,
            rate_limit_5h: rateLimitData.rate_limit_5h,
            rate_limit_1d: rateLimitData.rate_limit_1d,
            rate_limit_7d: rateLimitData.rate_limit_7d,
          }
          if (shouldSubmitEditStatus(selectedKey.value, formData.value.status)) {
            updates.status = formData.value.status
          }
          await keysAPI.update(selectedKey.value.id, updates)
          appStore.showSuccess(t('keys.keyUpdatedSuccess'))
        } else {
          const customKey = formData.value.use_custom_key ? formData.value.custom_key : undefined
          const created = await keysAPI.create(
            formData.value.name,
            formData.value.group_binding_mode === 'single' ? formData.value.group_id : null,
            customKey,
            ipWhitelist,
            ipBlacklist,
            quota,
            expiresInDays,
            rateLimitData,
            { conversion_enabled: groups.value.find(group => group.id === formData.value.group_id)?.platform === 'composite' && formData.value.conversion_enabled, default_client: formData.value.default_client, default_endpoint: formData.value.default_endpoint },
            formData.value.group_binding_mode !== 'single' ? { group_binding_mode: formData.value.group_binding_mode, aggregate_group_ids: formData.value.group_binding_mode === 'custom' ? formData.value.aggregate_group_ids : [] } : undefined
          )
          createdKey.value = created
          appStore.showSuccess(t('keys.keyCreatedSuccess'))
          // Only advance tour if active, on submit step, and creation succeeded
          if (onboardingStore.isCurrentStep('[data-tour="key-form-submit"]')) {
            onboardingStore.nextStep(500)
          }
        }
        closeModals()
        if (createdKey.value) { selectedKey.value = createdKey.value; showUseKeyModal.value = true }
        loadApiKeys()
      } catch (error: unknown) {
        appStore.showError(extractI18nErrorMessage(error, t, 'keys.errors', t('keys.failedToSave')))
        // Don't advance tour on error
      } finally {
        submitting.value = false
      }
    }

    /**
     * 处理删除 API Key 的操作
     * 优化：错误处理改进，优先显示后端返回的具体错误消息（如权限不足等），
     * 若后端未返回消息则显示默认的国际化文本
     */
    const handleDelete = async () => {
      if (!selectedKey.value) return

      try {
        await keysAPI.delete(selectedKey.value.id)
        appStore.showSuccess(t('keys.keyDeletedSuccess'))
        showDeleteDialog.value = false
        loadApiKeys()
      } catch (error: any) {
        // 优先使用后端返回的错误消息，提供更具体的错误信息给用户
        const errorMsg = error?.message || t('keys.failedToDelete')
        appStore.showError(errorMsg)
      }
    }

    const closeModals = () => {
      keyEditRequestID++
      showCreateModal.value = false
      showEditModal.value = false
      selectedKey.value = null
      formData.value = {
        group_binding_mode: 'single',
        aggregate_group_ids: [],
        name: '',
        conversion_enabled: false,
      default_client: '',
        default_endpoint: '',
        group_id: null,
        status: 'active',
        use_custom_key: false,
        custom_key: '',
        enable_ip_restriction: false,
        ip_whitelist: '',
        ip_blacklist: '',
        enable_quota: false,
        quota: null,
        enable_rate_limit: false,
        rate_limit_5h: null,
        rate_limit_1d: null,
        rate_limit_7d: null,
        enable_expiration: false,
        expiration_preset: '30',
        expiration_date: ''
      }
    }

    // Show reset quota confirmation dialog
    const confirmResetQuota = () => {
      showResetQuotaDialog.value = true
    }

    // Set expiration date based on quick select days
    const setExpirationDays = (days: number) => {
      formData.value.expiration_preset = days.toString() as '7' | '30' | '90'
      const expDate = new Date()
      expDate.setDate(expDate.getDate() + days)
      formData.value.expiration_date = formatDateTimeLocal(expDate.toISOString())
    }

    // Reset quota used for an API key
    const resetQuotaUsed = async () => {
      const key = selectedKey.value
      if (!key) return
      showResetQuotaDialog.value = false
      try {
        const updatedKey = await keysAPI.update(key.id, { reset_quota: true })
        appStore.showSuccess(t('keys.quotaResetSuccess'))
        key.quota_used = updatedKey.quota_used
        if (key.status !== updatedKey.status) {
          key.status = updatedKey.status
          if (selectedKey.value?.id === key.id) {
            formData.value.status = updatedKey.status === 'active' ? 'active' : 'inactive'
          }
        }
      } catch (error: any) {
        const errorMsg = error.response?.data?.detail || t('keys.failedToResetQuota')
        appStore.showError(errorMsg)
      }
    }

    // Show reset rate limit confirmation dialog (from edit modal)
    const confirmResetRateLimit = () => {
      showResetRateLimitDialog.value = true
    }

    // Show reset rate limit confirmation dialog (from table row)
    const confirmResetRateLimitFromTable = (row: ApiKey) => {
      selectedKey.value = row
      showResetRateLimitDialog.value = true
    }

    // Reset rate limit usage for an API key
    const resetRateLimitUsage = async () => {
      if (!selectedKey.value) return
      showResetRateLimitDialog.value = false
      try {
        await keysAPI.update(selectedKey.value.id, { reset_rate_limit_usage: true })
        appStore.showSuccess(t('keys.rateLimitResetSuccess'))
        // Refresh key data
        await loadApiKeys()
        // Update the editing key with fresh data
        const refreshedKey = apiKeys.value.find(k => k.id === selectedKey.value!.id)
        if (refreshedKey) {
          selectedKey.value = refreshedKey
        }
      } catch (error: any) {
        const errorMsg = error.response?.data?.detail || t('keys.failedToResetRateLimit')
        appStore.showError(errorMsg)
      }
    }

    const importToCcswitch = (row: ApiKey) => {
      if (row.group_binding_mode === 'all' || row.group_binding_mode === 'custom') { openUseKeyModal(row); return }
      const platform = row.group?.platform || 'anthropic'

      if (platform === 'antigravity' || platform === 'openai' || platform === 'composite') {
        pendingCcsRow.value = row
        return
      }

      executeCcsImport(row, platform === 'gemini' ? 'gemini' : 'claude')
    }

    const executeCcsImport = (row: ApiKey, clientType: CcSwitchClientType) => {
      const baseUrl = publicSettings.value?.api_base_url || window.location.origin
      const platform = row.group?.platform || 'anthropic'

      const usageScript = CC_SWITCH_USAGE_SCRIPT
      const providerName = (publicSettings.value?.site_name || 'sub2api').trim() || 'sub2api'
      const deeplink = buildCcSwitchImportDeeplink({
        baseUrl,
        platform,
        clientType,
        providerName,
        apiKey: row.key,
        usageScript
      })

      try {
        window.open(deeplink, '_self')

        // Check if the protocol handler worked by detecting if we're still focused
        setTimeout(() => {
          if (document.hasFocus()) {
            // Still focused means the protocol handler likely failed
            appStore.showError(t('keys.ccSwitchNotInstalled'))
          }
        }, 100)
      } catch (error) {
        appStore.showError(t('keys.ccSwitchNotInstalled'))
      }
    }

    const handleCcsClientSelect = (clientType: CcSwitchClientType) => {
      const row = pendingCcsRow.value
      closeCcsClientSelect()
      if (row) executeCcsImport(row, clientType)
    }

    const closeCcsClientSelect = () => {
      pendingCcsRow.value = null
    }

    function formatResetTime(resetAt: string | null): string {
      if (!resetAt) return ''
      const diff = new Date(resetAt).getTime() - now.value.getTime()
      if (diff <= 0) return t('keys.resetNow')
      const days = Math.floor(diff / 86400000)
      const hours = Math.floor((diff % 86400000) / 3600000)
      const mins = Math.floor((diff % 3600000) / 60000)
      if (days > 0) return `${days}d ${hours}h`
      if (hours > 0) return `${hours}h ${mins}m`
      return `${mins}m`
    }

    onMounted(() => {
      loadSavedColumns()
      loadApiKeys()
      loadGroups()
      loadUserGroupRates()
      void refreshQuotes()
      loadPublicSettings()
      document.addEventListener('click', closeGroupSelector)
      resetTimer = setInterval(() => { now.value = new Date() }, 60000)
    })

    onUnmounted(() => {
      document.removeEventListener('click', closeGroupSelector)
      if (resetTimer) clearInterval(resetTimer)
    })
    useLocaleRefresh(() => Promise.all([loadApiKeys(), loadGroups(), refreshQuotes()]))

    return { t, onFilterChange, onGroupFilterChange, onStatusFilterChange, loadApiKeys, toggleColumn, isColumnVisible, startAggregateCreate, handleSelectionChange, handleSort, copyToClipboard, setGroupButtonRef, openGroupSelector, formatResetTime, confirmResetRateLimitFromTable, openTestModal, openUseKeyModal, keyRowActions, handleKeyRowAction, handlePageChange, handlePageSizeChange, closeModals, handleSubmit, selectCreateProvider, quoteFor, quotesLoading, quotesFailed, refreshQuotes, confirmResetQuota, confirmResetRateLimit, setExpirationDays, quotedGroups, handleBulkUpdated, handleDelete, resetQuotaUsed, resetRateLimitUsage, closeUseKeyModal, closeTestModal, closeCcsClientSelect, handleCcsClientSelect, changeGroup, filterSearch, filterGroupId, groupFilterOptions, filterStatus, statusFilterOptions, loading, columnDropdownRef, showColumnDropdown, toggleableColumns, showCreateModal, publicSettings, selectedIds, showBulkEditModal, columns, apiKeys, copiedKeyId, changingGroupIds, userGroupRates, usageLoading, usageStats, pagination, showEditModal, submitting, formData, createProviderOptions, createProvider, groups, aggregateModeOptions, aggregateGroupOptions, formGroupOptions, nativeAccessFields, customKeyError, statusOptions, selectedKey, selectedApiKeys, showDeleteDialog, showResetQuotaDialog, showResetRateLimitDialog, showUseKeyModal, showTestModal, selectedTestKey, pendingCcsRow, selectingCodexTransport, ccsClientOptions, dropdownRef, dropdownPosition, groupSearchQuery, filteredGroupOptions, selectedKeyForGroup, groupSelectorKeyId }
  })
  const { t, onFilterChange, onGroupFilterChange, onStatusFilterChange, loadApiKeys, toggleColumn, isColumnVisible, startAggregateCreate, handleSelectionChange, handleSort, copyToClipboard, setGroupButtonRef, openGroupSelector, formatResetTime, confirmResetRateLimitFromTable, openTestModal, openUseKeyModal, keyRowActions, handleKeyRowAction, handlePageChange, handlePageSizeChange, closeModals, handleSubmit, selectCreateProvider, quoteFor, quotesLoading, quotesFailed, refreshQuotes, confirmResetQuota, confirmResetRateLimit, setExpirationDays, quotedGroups, handleBulkUpdated, handleDelete, resetQuotaUsed, resetRateLimitUsage, closeUseKeyModal, closeTestModal, closeCcsClientSelect, handleCcsClientSelect, changeGroup, filterSearch, filterGroupId, groupFilterOptions, filterStatus, statusFilterOptions, loading, columnDropdownRef, showColumnDropdown, toggleableColumns, showCreateModal, publicSettings, selectedIds, showBulkEditModal, columns, apiKeys, copiedKeyId, changingGroupIds, userGroupRates, usageLoading, usageStats, pagination, showEditModal, submitting, formData, createProviderOptions, createProvider, groups, aggregateModeOptions, aggregateGroupOptions, formGroupOptions, nativeAccessFields, customKeyError, statusOptions, selectedKey, selectedApiKeys, showDeleteDialog, showResetQuotaDialog, showResetRateLimitDialog, showUseKeyModal, showTestModal, selectedTestKey, pendingCcsRow, selectingCodexTransport, ccsClientOptions, dropdownRef, dropdownPosition, groupSearchQuery, filteredGroupOptions, selectedKeyForGroup, groupSelectorKeyId } = $s
  return (
    <>
      <TablePageLayout filters={<Fragment><div className="flex flex-col gap-3">
                  <div className="filter-bar">
                    <div className="filter-field filter-field--search keys-search-field">
                      <SearchInput placeholder={t('keys.searchPlaceholder')}
                        onSearch={onFilterChange}
                        modelValue={filterSearch.value}
                        onChange={(v: any) => { filterSearch.value = v }} />
                    </div>
                    <div className="filter-field">
                      <Select value={filterGroupId.value} options={groupFilterOptions.value} onChange={onGroupFilterChange} />
                    </div>
                    <div className="filter-field">
                      <Select value={filterStatus.value} options={statusFilterOptions.value} onChange={onStatusFilterChange} />
                    </div>
                    <div className="filter-actions">
                      <button className="btn btn-secondary" onClick={loadApiKeys} disabled={loading.value} title={t('common.refresh')}><Icon className={cls(loading.value ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                      <div className="relative" ref={__refSetter(columnDropdownRef)}>
                        <button className="btn btn-secondary px-2 md:px-3"
                          onClick={() => showColumnDropdown.value = !showColumnDropdown.value}
                          title={t('keys.columnSettings')}>
                          <svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                            <path strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z"></path>
                          </svg>
                          <span className="hidden md:inline">{t('keys.columnSettings')}</span>
                        </button>
                        {showColumnDropdown.value ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto rounded-xl border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
                            {vFor(toggleableColumns.value, (col) => (<button className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm transition-colors hover:surface-hover surface-muted"
                                onClick={() => toggleColumn(col.key)}
                                key={col.key}>
                                <span>{col.label}</span>
                                {isColumnVisible(col.key) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                              </button>))}
                          </div> : null}
                      </div>
                      <button className="btn btn-primary" data-testid="create-aggregate-key" onClick={startAggregateCreate}>{t('keys.createAggregate')}</button>
                      <button className="btn btn-primary" onClick={() => showCreateModal.value = true} data-tour="keys-create-btn"><Icon className="mr-2" name="plus" size="md" />{" "}{t('keys.createKey')}</button>
                    </div>
                  </div>
                  {publicSettings.value?.api_base_url || (publicSettings.value?.custom_endpoints?.length ?? 0) > 0 ? <div className="border-t border-[var(--surface-edge)] pt-2.5" data-testid="keys-endpoint-bar">
                      <EndpointPopover apiBaseUrl={publicSettings.value?.api_base_url || ''} customEndpoints={publicSettings.value?.custom_endpoints || []} />
                    </div> : null}
                  {selectedIds.value.length ? <div className="surface-subcard flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 text-sm">
                      <span className="font-medium text-gray-900 dark:text-white">{t('keys.bulkEdit.selectedCount', { count: selectedIds.value.length })}</span>
                      <div className="flex items-center gap-2">
                        <button className="btn btn-primary btn-sm"
                          disabled={loading.value}
                          data-test="bulk-edit-keys"
                          onClick={() => showBulkEditModal.value = true}>{t('keys.bulkEdit.title')}</button>
                        <button className="btn btn-secondary btn-sm" onClick={() => selectedIds.value = []}>{t('keys.bulkEdit.clearSelection')}</button>
                      </div>
                    </div> : null}
                </div></Fragment>}
              table={<Fragment><DataTable className="workspace-table-viewport"
                  columns={columns.value}
                  data={apiKeys.value}
                  loading={loading.value}
                  selectable
                  rowKey="id"
                  selectedKeys={selectedIds.value}
                  selectionLabel={(key: ApiKey) => t('keys.bulkEdit.selectKey', { name: key.name })}
                  onSelectionChange={handleSelectionChange}
                  serverSideSort={true}
                  defaultSortKey="name"
                  defaultSortOrder="asc"
                  onSortChange={handleSort}
                  slots={{ "cell-id": ({ value }: any) => (<Fragment><span className="font-mono text-xs surface-muted">#{value}</span></Fragment>), "cell-key": ({ value, row }: any) => (<Fragment><div className="flex items-center gap-2">
                      <code className="code text-xs">{maskApiKey(value)}</code>
                      <button className={cls("rounded-lg p-1 transition-colors hover:surface-hover", copiedKeyId.value === row.id
                          ? 'text-green-500'
                          : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300')}
                        onClick={() => copyToClipboard(value, row.id)}
                        title={copiedKeyId.value === row.id ? t('keys.copied') : t('keys.copyToClipboard')}>
                        {copiedKeyId.value === row.id ? <Icon name="check" size="sm" strokeWidth={2} /> : <Icon name="clipboard" size="sm" />}
                      </button>
                    </div></Fragment>), "cell-name": ({ value, row }: any) => (<Fragment><div className="flex items-center gap-1.5">
                      <span className="font-medium text-gray-900 dark:text-white">{value}</span>
                      {row.ip_whitelist?.length || row.ip_blacklist?.length ? <span title={t('keys.ipRestrictionEnabled')}><Icon className="text-blue-500" name="shield" size="sm" /></span> : null}
                    </div></Fragment>), "cell-group": ({ row }: any) => (<Fragment><div className="group/dropdown relative">
                      <button className="-mx-2 -my-1 flex cursor-pointer flex-wrap items-center gap-2 rounded-lg px-2 py-1 transition-all duration-200 hover:surface-hover surface-control sm:flex-nowrap"
                        onClick={() => openGroupSelector(row)}
                        title={t('keys.clickToChangeGroup')}
                        disabled={changingGroupIds.value.has(row.id)}
                        ref={(el) => setGroupButtonRef(row.id, el)}>
                        {row.group ? <GroupBadge name={row.group.name}
                            showRate={row.group.platform !== 'composite'}
                            platform={row.group.platform}
                            subscriptionType={row.group.subscription_type}
                            rateMultiplier={row.group.rate_multiplier}
                            userRateMultiplier={userGroupRates.value[row.group.id]}
                            peakRateEnabled={row.group.peak_rate_enabled}
                            peakStart={row.group.peak_start}
                            peakEnd={row.group.peak_end}
                            peakRateMultiplier={row.group.peak_rate_multiplier} /> : <span className="text-sm surface-muted">
                            {row.group_binding_mode === 'all' ? t('keys.aggregateAll') : row.group_binding_mode === 'custom' ? t('keys.aggregateCustomCount', { count: row.aggregate_group_ids?.length || 0 }) : t('keys.noGroup')}
                          </span>}
                        <span className="shrink-0 text-xs surface-muted">{t('keys.selectGroup')}</span>
                        <svg className="h-3.5 w-3.5 shrink-0 text-gray-400 opacity-60 transition-opacity group-hover/dropdown:opacity-100"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 15L12 18.75 15.75 15m-7.5-6L12 5.25 15.75 9"></path>
                        </svg>
                      </button>
                    </div></Fragment>), "cell-current_concurrency": ({ value }: any) => (<Fragment><span className={cls([
                      'inline-flex min-w-8 items-center justify-center rounded px-2 py-1 text-sm font-semibold tabular-nums',
                      (value ?? 0) > 0
                        ? 'bg-emerald-50/[0.15] text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/25 dark:text-emerald-300 dark:ring-emerald-800'
                        : 'surface-inset text-gray-500 dark:text-dark-400'
                    ])}>{value ?? 0}</span></Fragment>), "cell-usage": ({ row }: any) => (<Fragment><div className="text-sm">
                      <div className="flex items-center gap-1.5">
                        <span className="surface-muted">{t('keys.today')}:</span>
                        {usageLoading.value && !usageStats.value[row.id] ? <span className="inline-block h-3 w-14 animate-pulse rounded bg-gray-200 dark:bg-dark-600" data-test="usage-pending"></span> : <span className="font-medium text-gray-900 dark:text-white">{" $"}{(usageStats.value[row.id]?.today_actual_cost ?? 0).toFixed(4)}</span>}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="surface-muted">{t('keys.total')}:</span>
                        {usageLoading.value && !usageStats.value[row.id] ? <span className="inline-block h-3 w-14 animate-pulse rounded bg-gray-200 dark:bg-dark-600"></span> : <span className="font-medium text-gray-900 dark:text-white">{" $"}{(usageStats.value[row.id]?.total_actual_cost ?? 0).toFixed(4)}</span>}
                      </div>
                      {row.quota > 0 ? <div className="mt-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="surface-muted">{t('keys.quota')}:</span>
                            <span className={cls([
                          'font-medium',
                          row.quota_used >= row.quota ? 'text-red-500' :
                          row.quota_used >= row.quota * 0.8 ? 'text-yellow-500' :
                          'text-gray-900 dark:text-white'
                        ])}>{" $"}{row.quota_used?.toFixed(2) || '0.00'}{" / $"}{row.quota?.toFixed(2)}</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                            <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            row.quota_used >= row.quota ? 'bg-red-500' :
                            row.quota_used >= row.quota * 0.8 ? 'bg-yellow-500' :
                            'bg-primary-500'
                          ])}
                              style={sty({ width: Math.min((row.quota_used / row.quota) * 100, 100) + '%' })}></div>
                          </div>
                        </div> : null}
                    </div></Fragment>), "cell-rate_limit": ({ row }: any) => (<Fragment>{row.rate_limit_5h > 0 || row.rate_limit_1d > 0 || row.rate_limit_7d > 0 ? <div className="space-y-1.5 min-w-[140px]">
                        {row.rate_limit_5h > 0 ? <div>
                            <div className="flex items-center justify-between text-xs">
                              <span className="surface-muted">5h</span>
                              <span className={cls([
                          'font-medium tabular-nums',
                          row.usage_5h >= row.rate_limit_5h ? 'text-red-500' :
                          row.usage_5h >= row.rate_limit_5h * 0.8 ? 'text-yellow-500' :
                          'surface-muted'
                        ])}>{" $"}{row.usage_5h?.toFixed(2) || '0.00'}/${row.rate_limit_5h?.toFixed(2)}</span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            row.usage_5h >= row.rate_limit_5h ? 'bg-red-500' :
                            row.usage_5h >= row.rate_limit_5h * 0.8 ? 'bg-yellow-500' :
                            'bg-emerald-500'
                          ])}
                                style={sty({ width: Math.min((row.usage_5h / row.rate_limit_5h) * 100, 100) + '%' })}></div>
                            </div>
                            {row.reset_5h_at && formatResetTime(row.reset_5h_at) ? <div className="text-[10px] tabular-nums surface-muted">{" ⟳ "}{formatResetTime(row.reset_5h_at)}</div> : null}
                          </div> : null}
                        {row.rate_limit_1d > 0 ? <div>
                            <div className="flex items-center justify-between text-xs">
                              <span className="surface-muted">1d</span>
                              <span className={cls([
                          'font-medium tabular-nums',
                          row.usage_1d >= row.rate_limit_1d ? 'text-red-500' :
                          row.usage_1d >= row.rate_limit_1d * 0.8 ? 'text-yellow-500' :
                          'surface-muted'
                        ])}>{" $"}{row.usage_1d?.toFixed(2) || '0.00'}/${row.rate_limit_1d?.toFixed(2)}</span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            row.usage_1d >= row.rate_limit_1d ? 'bg-red-500' :
                            row.usage_1d >= row.rate_limit_1d * 0.8 ? 'bg-yellow-500' :
                            'bg-emerald-500'
                          ])}
                                style={sty({ width: Math.min((row.usage_1d / row.rate_limit_1d) * 100, 100) + '%' })}></div>
                            </div>
                            {row.reset_1d_at && formatResetTime(row.reset_1d_at) ? <div className="text-[10px] tabular-nums surface-muted">{" ⟳ "}{formatResetTime(row.reset_1d_at)}</div> : null}
                          </div> : null}
                        {row.rate_limit_7d > 0 ? <div>
                            <div className="flex items-center justify-between text-xs">
                              <span className="surface-muted">7d</span>
                              <span className={cls([
                          'font-medium tabular-nums',
                          row.usage_7d >= row.rate_limit_7d ? 'text-red-500' :
                          row.usage_7d >= row.rate_limit_7d * 0.8 ? 'text-yellow-500' :
                          'surface-muted'
                        ])}>{" $"}{row.usage_7d?.toFixed(2) || '0.00'}/${row.rate_limit_7d?.toFixed(2)}</span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            row.usage_7d >= row.rate_limit_7d ? 'bg-red-500' :
                            row.usage_7d >= row.rate_limit_7d * 0.8 ? 'bg-yellow-500' :
                            'bg-emerald-500'
                          ])}
                                style={sty({ width: Math.min((row.usage_7d / row.rate_limit_7d) * 100, 100) + '%' })}></div>
                            </div>
                            {row.reset_7d_at && formatResetTime(row.reset_7d_at) ? <div className="text-[10px] tabular-nums surface-muted">{" ⟳ "}{formatResetTime(row.reset_7d_at)}</div> : null}
                          </div> : null}
                        {row.usage_5h > 0 || row.usage_1d > 0 || row.usage_7d > 0 ? <button className="mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs transition-colors hover:surface-hover hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                            onClick={($event: any) => { $event.stopPropagation(); confirmResetRateLimitFromTable(row) }}
                            title={t('keys.resetRateLimitUsage')}><Icon name="refresh" size="xs" />{" "}{t('keys.resetUsage')}</button> : null}
                      </div> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-expires_at": ({ value }: any) => (<Fragment>{value ? <span className={cls([
                    'text-sm',
                    new Date(value) < new Date() ? 'text-red-500 dark:text-red-400' : 'surface-muted'
                  ])}>{formatDateTime(value)}</span> : <span className="text-sm surface-muted">{t('keys.noExpiration')}</span>}</Fragment>), "cell-status": ({ value }: any) => (<Fragment><span className={cls([
                    'badge',
                    value === 'active' ? 'badge-success' :
                    value === 'quota_exhausted' ? 'badge-warning' :
                    value === 'expired' ? 'badge-danger' :
                    'badge-gray'
                  ])}>{t('keys.status.' + value)}</span></Fragment>), "cell-last_used_at": ({ value }: any) => (<Fragment>{value ? <span className="text-sm surface-muted">{formatDateTime(value)}</span> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-last_used_ip": ({ value }: any) => (<Fragment>{value ? <span className="text-sm surface-muted">{value}</span> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-created_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{formatDateTime(value)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
                      <button className="table-action" onClick={() => openTestModal(row)} data-testid="test-key-action"><Icon name="beaker" size="sm" /><span className="text-xs">{t('keys.testKey')}</span></button>
                      <button className="table-action" onClick={() => openUseKeyModal(row)}><Icon name="terminal" size="sm" /><span className="text-xs">{t('keys.useKey')}</span></button>
                      <ActionMenu items={keyRowActions(row)} onSelect={action => handleKeyRowAction(row, action)} />
                    </div></Fragment>), "empty": () => (<Fragment><EmptyState title={t('keys.noKeysYet')}
                      description={t('keys.createFirstKey')}
                      actionText={t('keys.createKey')}
                      onAction={() => showCreateModal.value = true} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment><Pagination page={pagination.value.page}
                  total={pagination.value.total}
                  pageSize={pagination.value.page_size}
                  onPageChange={handlePageChange}
                  onPageSizeChange={handlePageSizeChange} /></Fragment>} />
      <BaseDialog open={showCreateModal.value || showEditModal.value}
              title={showEditModal.value ? t('keys.editKey') : t('keys.createKey')}
              width="normal"
              onClose={closeModals}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeModals} type="button">{t('common.cancel')}</button>
                  <button className="btn btn-primary" form="key-form" type="submit" disabled={submitting.value} data-tour="key-form-submit">
                    {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting.value
                      ? t('keys.saving')
                      : showEditModal.value
                        ? t('common.update')
                        : t('common.create')}
                  </button>
                </div></Fragment>}>
              <form className="space-y-5" id="key-form" onSubmit={event => { event.preventDefault(); handleSubmit() }}>
                <div>
                  <label className="input-label">{t('keys.nameLabel')}</label>
                  <input className="input"
                    type="text"
                    required
                    placeholder={t('keys.namePlaceholder')}
                    data-tour="key-form-name"
                    value={formData.value.name ?? ''}
                    onChange={($event: any) => { formData.value.name = $event.target.value }} />
                </div>
                {!showEditModal.value && formData.value.group_binding_mode === 'single' ? <fieldset data-tour="key-form-provider">
                    <legend className="input-label">{t('keys.providerLabel')}</legend>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {vFor(createProviderOptions.value, (provider) => (<label className={cls("relative min-w-0", provider.count === 0 ? 'cursor-not-allowed' : 'cursor-pointer')} key={provider.value}>
                          <input className="peer sr-only"
                            type="radio"
                            name="key-provider"
                            value={provider.value}
                            checked={createProvider.value === provider.value}
                            disabled={provider.count === 0}
                            onChange={() => selectCreateProvider(provider.value)} />
                          <span className={cls("flex h-full flex-col items-center gap-2 rounded-lg border border-[var(--surface-edge)] surface-inset px-2 py-3 text-center transition-colors peer-checked:border-primary-500 peer-checked:bg-primary-50/60 peer-checked:ring-1 peer-checked:ring-primary-500 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-500 peer-disabled:opacity-40 dark:peer-checked:bg-primary-500/10", provider.count > 0 && 'hover:border-primary-300 dark:hover:border-primary-700')}>
                            <span className="flex h-8 items-center justify-center gap-1.5" aria-hidden="true">
                              {vFor(KEY_GROUP_PROVIDER_ICONS[provider.value], (platform) => (<span className={cls("flex h-8 w-8 items-center justify-center rounded-lg", platformBadgeLightClass(platform))} key={platform}><PlatformIcon platform={platform} size="lg" /></span>))}
                            </span>
                            <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{provider.label}</span>
                          </span>
                          {createProvider.value === provider.value ? <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary-500 text-white"
                              aria-hidden="true"><Icon name="check" size="xs" strokeWidth={3} /></span> : null}
                        </label>))}
                    </div>
                    <p className="mt-2 text-xs leading-5 surface-muted" aria-live="polite">
                      {groups.value.length === 0 ? t('common.noGroupsAvailable') : t(`keys.providerHints.${createProvider.value}`)}
                    </p>
                  </fieldset> : null}
                {formData.value.group_binding_mode !== 'single' ? <div className="space-y-3" data-testid="aggregate-key-fields">
                    <div>
                      <label className="input-label" htmlFor="key-aggregate-mode">{t('keys.aggregateScope')}</label>
                      <Select id="key-aggregate-mode"
                        options={aggregateModeOptions.value}
                        searchable={false}
                        value={formData.value.group_binding_mode}
                        onChange={v => { formData.value.group_binding_mode = v as typeof formData.value.group_binding_mode }} />
                    </div>
                    <p className="text-sm surface-muted">{t('keys.aggregateHint')}</p>
                    {formData.value.group_binding_mode === 'custom' ? <CheckboxDropdown options={aggregateGroupOptions.value}
                        label={t('keys.selectAggregateGroups')}
                        searchable
                        searchPlaceholder={t('keys.searchGroup')}
                        value={formData.value.aggregate_group_ids}
                        onChange={v => { formData.value.aggregate_group_ids = v }}
                        renderSelected={options => (<span className="flex min-w-0 flex-wrap gap-1.5">
                            {options.map(rawOption => { const option = rawOption as AggregateGroupOption; return option.group ? <GroupBadge className="min-w-0 max-w-full"
                                  data-testid="aggregate-selected-group"
                                  name={option.group.name}
                                  platform={option.group.platform}
                                  subscriptionType={option.group.subscription_type}
                                  rateMultiplier={option.group.rate_multiplier}
                                  userRateMultiplier={userGroupRates.value[option.value]}
                                  truncate={false} /> : <span className="surface-muted">{option.label}</span> })}
                          </span>)}
                        renderOption={(rawOption, _selected) => { const option = rawOption as AggregateGroupOption; return option.group ? <GroupBadge className="min-w-0 max-w-full"
                              data-testid="aggregate-group-option"
                              name={option.group.name}
                              platform={option.group.platform}
                              subscriptionType={option.group.subscription_type}
                              rateMultiplier={option.group.rate_multiplier}
                              userRateMultiplier={userGroupRates.value[option.value]}
                              truncate={false} /> : <span className="surface-muted">{option.label}</span> }} /> : null}
                    {formData.value.group_binding_mode === 'custom' && aggregateGroupOptions.value.length === 0 ? <p className="text-sm surface-muted">{t('common.noGroupsAvailable')}</p> : null}
                  </div> : <div>
                    <label className="input-label" htmlFor="key-form-group">{t('keys.groupLabel')}</label>
                    <Select id="key-form-group"
                      aria-label={t('keys.groupLabel')}
                      options={formGroupOptions.value}
                      placeholder={t('keys.selectGroup')}
                      emptyText={t('common.noGroupsAvailable')}
                      searchable={true}
                      searchPlaceholder={t('keys.searchGroup')}
                      data-tour="key-form-group"
                      value={formData.value.group_id}
                      onChange={v => { formData.value.group_id = v as number | null }}
                      key={showEditModal.value ? 'edit' : createProvider.value}
                      renderSelected={option => option ? <GroupBadge name={(option as GroupOption).label}
                            showRate={false}
                            platform={(option as GroupOption).platform}
                            subscriptionType={(option as GroupOption).subscriptionType}
                            rateMultiplier={(option as GroupOption).rate}
                            userRateMultiplier={(option as GroupOption).userRate}
                            peakRateEnabled={(option as GroupOption).peakRateEnabled}
                            peakStart={(option as GroupOption).peakStart}
                            peakEnd={(option as GroupOption).peakEnd}
                            peakRateMultiplier={(option as GroupOption).peakRateMultiplier} /> : <span className="surface-muted">{t('keys.selectGroup')}</span>}
                      renderOption={(option, selected) => <GroupOptionItem name={(option as GroupOption).label}
                          platform={(option as GroupOption).platform}
                          subscriptionType={(option as GroupOption).subscriptionType}
                          rateMultiplier={(option as GroupOption).rate}
                          userRateMultiplier={(option as GroupOption).userRate}
                          peakRateEnabled={(option as GroupOption).peakRateEnabled}
                          peakStart={(option as GroupOption).peakStart}
                          peakEnd={(option as GroupOption).peakEnd}
                          peakRateMultiplier={(option as GroupOption).peakRateMultiplier}
                          description={(option as GroupOption).description}
                          selected={selected}
                          rates={<GroupRateSummary group={quoteFor((option as GroupOption).value)} loading={quotesLoading.value} failed={quotesFailed.value} compact />} />} />
                    {formData.value.group_id ? <GroupRateSummary className="mt-3 surface-subcard p-3"
                        group={quoteFor(formData.value.group_id)}
                        loading={quotesLoading.value}
                        failed={quotesFailed.value}
                        onRetry={refreshQuotes} /> : null}
                  </div>}
                {formData.value.group_binding_mode === 'single' && groups.value.find(group => group.id === formData.value.group_id)?.platform === 'composite' ? <NativeAccessFields groupId={formData.value.group_id}
                    baseUrl={publicSettings.value?.api_base_url}
                    conversionEnabled={formData.value.conversion_enabled}
                    onUpdateConversionEnabled={v => { formData.value.conversion_enabled = !!v }}
                    client={formData.value.default_client}
                    onUpdateClient={v => { formData.value.default_client = String(v) }}
                    endpoint={formData.value.default_endpoint}
                    onUpdateEndpoint={v => { formData.value.default_endpoint = String(v) }}
                    ref={__refSetter(nativeAccessFields)} /> : null}
                {!showEditModal.value ? <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="input-label mb-0">{t('keys.customKeyLabel')}</label>
                      <Toggle modelValue={formData.value.use_custom_key} onChange={(v: any) => { formData.value.use_custom_key = v }} />
                    </div>
                    {formData.value.use_custom_key ? <div>
                        <input className={cls("input font-mono", { 'border-red-500 dark:border-red-500': customKeyError.value })}
                          type="text"
                          placeholder={t('keys.customKeyPlaceholder')}
                          value={formData.value.custom_key ?? ''}
                          onChange={($event: any) => { formData.value.custom_key = $event.target.value }} />
                        {customKeyError.value ? <p className="mt-1 text-sm text-red-500">{customKeyError.value}</p> : <p className="input-hint">{t('keys.customKeyHint')}</p>}
                      </div> : null}
                  </div> : null}
                {showEditModal.value ? <div>
                    <label className="input-label">{t('keys.statusLabel')}</label>
                    <Select options={statusOptions.value}
                      placeholder={t('keys.selectStatus')}
                      value={formData.value.status}
                      onChange={v => { formData.value.status = v as typeof formData.value.status }} />
                  </div> : null}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="input-label mb-0">{t('keys.ipRestriction')}</label>
                    <Toggle modelValue={formData.value.enable_ip_restriction} onChange={(v: any) => { formData.value.enable_ip_restriction = v }} />
                  </div>
                  {formData.value.enable_ip_restriction ? <div className="space-y-4 pt-2">
                      <div>
                        <label className="input-label">{t('keys.ipWhitelist')}</label>
                        <textarea className="input font-mono text-sm"
                          rows={3}
                          placeholder={t('keys.ipWhitelistPlaceholder')}
                          value={formData.value.ip_whitelist ?? ''}
                          onChange={($event: any) => { formData.value.ip_whitelist = $event.target.value }}></textarea>
                        <p className="input-hint">{t('keys.ipWhitelistHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('keys.ipBlacklist')}</label>
                        <textarea className="input font-mono text-sm"
                          rows={3}
                          placeholder={t('keys.ipBlacklistPlaceholder')}
                          value={formData.value.ip_blacklist ?? ''}
                          onChange={($event: any) => { formData.value.ip_blacklist = $event.target.value }}></textarea>
                        <p className="input-hint">{t('keys.ipBlacklistHint')}</p>
                      </div>
                    </div> : null}
                </div>
                <div className="space-y-3">
                  <label className="input-label">{t('keys.quotaLimit')}</label>
                  <div className="space-y-4">
                    <div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                        <input className="input pl-7"
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder={t('keys.quotaAmountPlaceholder')}
                          value={formData.value.quota ?? ''}
                          onChange={($event: any) => { formData.value.quota = toNumber($event.target.value) }} />
                      </div>
                      <p className="input-hint">{t('keys.quotaAmountHint')}</p>
                    </div>
                    {showEditModal.value && selectedKey.value && selectedKey.value.quota > 0 ? <div>
                        <label className="input-label">{t('keys.quotaUsed')}</label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 rounded-lg surface-inset px-3 py-2">
                            <span className="font-medium text-gray-900 dark:text-white">{" $"}{selectedKey.value.quota_used?.toFixed(4) || '0.0000'}</span>
                            <span className="mx-2 surface-muted">/</span>
                            <span className="surface-muted">{" $"}{selectedKey.value.quota?.toFixed(2) || '0.00'}</span>
                          </div>
                          <button className="btn btn-secondary text-sm" type="button" onClick={confirmResetQuota} title={t('keys.resetQuotaUsed')}>{t('keys.reset')}</button>
                        </div>
                      </div> : null}
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="input-label mb-0">{t('keys.rateLimitSection')}</label>
                    <Toggle modelValue={formData.value.enable_rate_limit} onChange={(v: any) => { formData.value.enable_rate_limit = v }} />
                  </div>
                  {formData.value.enable_rate_limit ? <div className="space-y-4 pt-2">
                      <p className="input-hint -mt-2">{t('keys.rateLimitHint')}</p>
                      <div>
                        <label className="input-label">{t('keys.rateLimit5h')}</label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                          <input className="input pl-7"
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder={'0'}
                            value={formData.value.rate_limit_5h ?? ''}
                            onChange={($event: any) => { formData.value.rate_limit_5h = toNumber($event.target.value) }} />
                        </div>
                        {showEditModal.value && selectedKey.value && selectedKey.value.rate_limit_5h > 0 ? <div className="mt-2">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 rounded-lg surface-inset px-3 py-2 text-sm">
                                <span className={cls([
                            'font-medium',
                            selectedKey.value.usage_5h >= selectedKey.value.rate_limit_5h ? 'text-red-500' :
                            selectedKey.value.usage_5h >= selectedKey.value.rate_limit_5h * 0.8 ? 'text-yellow-500' :
                            'text-gray-900 dark:text-white'
                          ])}>{" $"}{selectedKey.value.usage_5h?.toFixed(4) || '0.0000'}</span>
                                <span className="mx-2 surface-muted">/</span>
                                <span className="surface-muted">{" $"}{selectedKey.value.rate_limit_5h?.toFixed(2) || '0.00'}</span>
                              </div>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            selectedKey.value.usage_5h >= selectedKey.value.rate_limit_5h ? 'bg-red-500' :
                            selectedKey.value.usage_5h >= selectedKey.value.rate_limit_5h * 0.8 ? 'bg-yellow-500' :
                            'bg-green-500'
                          ])}
                                style={sty({ width: Math.min((selectedKey.value.usage_5h / selectedKey.value.rate_limit_5h) * 100, 100) + '%' })}></div>
                            </div>
                          </div> : null}
                      </div>
                      <div>
                        <label className="input-label">{t('keys.rateLimit1d')}</label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                          <input className="input pl-7"
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder={'0'}
                            value={formData.value.rate_limit_1d ?? ''}
                            onChange={($event: any) => { formData.value.rate_limit_1d = toNumber($event.target.value) }} />
                        </div>
                        {showEditModal.value && selectedKey.value && selectedKey.value.rate_limit_1d > 0 ? <div className="mt-2">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 rounded-lg surface-inset px-3 py-2 text-sm">
                                <span className={cls([
                            'font-medium',
                            selectedKey.value.usage_1d >= selectedKey.value.rate_limit_1d ? 'text-red-500' :
                            selectedKey.value.usage_1d >= selectedKey.value.rate_limit_1d * 0.8 ? 'text-yellow-500' :
                            'text-gray-900 dark:text-white'
                          ])}>{" $"}{selectedKey.value.usage_1d?.toFixed(4) || '0.0000'}</span>
                                <span className="mx-2 surface-muted">/</span>
                                <span className="surface-muted">{" $"}{selectedKey.value.rate_limit_1d?.toFixed(2) || '0.00'}</span>
                              </div>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            selectedKey.value.usage_1d >= selectedKey.value.rate_limit_1d ? 'bg-red-500' :
                            selectedKey.value.usage_1d >= selectedKey.value.rate_limit_1d * 0.8 ? 'bg-yellow-500' :
                            'bg-green-500'
                          ])}
                                style={sty({ width: Math.min((selectedKey.value.usage_1d / selectedKey.value.rate_limit_1d) * 100, 100) + '%' })}></div>
                            </div>
                          </div> : null}
                      </div>
                      <div>
                        <label className="input-label">{t('keys.rateLimit7d')}</label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                          <input className="input pl-7"
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder={'0'}
                            value={formData.value.rate_limit_7d ?? ''}
                            onChange={($event: any) => { formData.value.rate_limit_7d = toNumber($event.target.value) }} />
                        </div>
                        {showEditModal.value && selectedKey.value && selectedKey.value.rate_limit_7d > 0 ? <div className="mt-2">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 rounded-lg surface-inset px-3 py-2 text-sm">
                                <span className={cls([
                            'font-medium',
                            selectedKey.value.usage_7d >= selectedKey.value.rate_limit_7d ? 'text-red-500' :
                            selectedKey.value.usage_7d >= selectedKey.value.rate_limit_7d * 0.8 ? 'text-yellow-500' :
                            'text-gray-900 dark:text-white'
                          ])}>{" $"}{selectedKey.value.usage_7d?.toFixed(4) || '0.0000'}</span>
                                <span className="mx-2 surface-muted">/</span>
                                <span className="surface-muted">{" $"}{selectedKey.value.rate_limit_7d?.toFixed(2) || '0.00'}</span>
                              </div>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            selectedKey.value.usage_7d >= selectedKey.value.rate_limit_7d ? 'bg-red-500' :
                            selectedKey.value.usage_7d >= selectedKey.value.rate_limit_7d * 0.8 ? 'bg-yellow-500' :
                            'bg-green-500'
                          ])}
                                style={sty({ width: Math.min((selectedKey.value.usage_7d / selectedKey.value.rate_limit_7d) * 100, 100) + '%' })}></div>
                            </div>
                          </div> : null}
                      </div>
                      {showEditModal.value && selectedKey.value && (selectedKey.value.rate_limit_5h > 0 || selectedKey.value.rate_limit_1d > 0 || selectedKey.value.rate_limit_7d > 0) ? <div>
                          <button className="btn btn-secondary text-sm" type="button" onClick={confirmResetRateLimit}>{t('keys.resetRateLimitUsage')}</button>
                        </div> : null}
                    </div> : null}
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="input-label mb-0">{t('keys.expiration')}</label>
                    <Toggle modelValue={formData.value.enable_expiration} onChange={(v: any) => { formData.value.enable_expiration = v }} />
                  </div>
                  {formData.value.enable_expiration ? <div className="space-y-4 pt-2">
                      <div className="flex flex-wrap gap-2">
                        {vFor(['7', '30', '90'], (days) => (<button className={cls([
                        'rounded-lg px-3 py-1.5 text-sm transition-colors',
                        formData.value.expiration_preset === days
                          ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:surface-hover'
                      ])}
                            type="button"
                            onClick={() => setExpirationDays(parseInt(days))}
                            key={days}>{showEditModal.value ? t('keys.extendDays', { days }) : t('keys.expiresInDays', { days })}</button>))}
                        <button className={cls([
                        'rounded-lg px-3 py-1.5 text-sm transition-colors',
                        formData.value.expiration_preset === 'custom'
                          ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:surface-hover'
                      ])}
                          type="button"
                          onClick={() => formData.value.expiration_preset = 'custom'}>{t('keys.customDate')}</button>
                      </div>
                      <div>
                        <label className="input-label">{t('keys.expirationDate')}</label>
                        <DateTimePicker className="input"
                          aria-label={t('keys.expirationDate')}
                          type="datetime-local"
                          value={formData.value.expiration_date}
                          onChange={(v: any) => { formData.value.expiration_date = v }} />
                        <p className="input-hint">{t('keys.expirationDateHint')}</p>
                      </div>
                      {showEditModal.value && selectedKey.value?.expires_at ? <div className="text-sm">
                          <span className="surface-muted">{t('keys.currentExpiration')}{": "}</span>
                          <span className="font-medium text-gray-900 dark:text-white">{formatDateTime(selectedKey.value.expires_at)}</span>
                        </div> : null}
                    </div> : null}
                </div>
              </form>
            </BaseDialog>
      <BulkEditKeysModal show={showBulkEditModal.value}
              selectedKeys={selectedApiKeys.value}
              groups={groups.value}
              quotedGroups={quotedGroups.value}
              quotesLoading={quotesLoading.value}
              quotesFailed={quotesFailed.value}
              onRetryQuotes={refreshQuotes}
              onClose={() => showBulkEditModal.value = false}
              onUpdated={handleBulkUpdated} />
      <ConfirmDialog open={showDeleteDialog.value}
              title={t('keys.deleteKey')}
              message={t('keys.deleteConfirmMessage', { name: selectedKey.value?.name })}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={handleDelete}
              onClose={() => showDeleteDialog.value = false} />
      <ConfirmDialog open={showResetQuotaDialog.value}
              title={t('keys.resetQuotaTitle')}
              message={t('keys.resetQuotaConfirmMessage', { name: selectedKey.value?.name, used: selectedKey.value?.quota_used?.toFixed(4) })}
              confirmText={t('keys.reset')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={resetQuotaUsed}
              onClose={() => showResetQuotaDialog.value = false} />
      <ConfirmDialog open={showResetRateLimitDialog.value}
              title={t('keys.resetRateLimitTitle')}
              message={t('keys.resetRateLimitConfirmMessage', { name: selectedKey.value?.name })}
              confirmText={t('keys.reset')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={resetRateLimitUsage}
              onClose={() => showResetRateLimitDialog.value = false} />
      <UseKeyModal show={showUseKeyModal.value}
              aggregateKeyId={selectedKey.value?.group_binding_mode === 'all' || selectedKey.value?.group_binding_mode === 'custom' ? selectedKey.value.id : undefined}
              apiKey={selectedKey.value?.key || ''}
              baseUrl={publicSettings.value?.api_base_url || ''}
              platform={selectedKey.value?.group?.platform || null}
              groupId={selectedKey.value?.group_id || null}
              conversionEnabled={selectedKey.value?.conversion_enabled || false}
              defaultClient={selectedKey.value?.default_client || ''}
              defaultEndpoint={selectedKey.value?.default_endpoint || ''}
              claudeCodeOnly={selectedKey.value?.group?.claude_code_only || false}
              allowMessagesDispatch={selectedKey.value?.group?.allow_messages_dispatch || false}
              onClose={closeUseKeyModal} />
      <KeyTestModal show={showTestModal.value}
              apiKey={selectedTestKey.value}
              baseUrl={publicSettings.value?.api_base_url || ''}
              onClose={closeTestModal} />
      <BaseDialog open={pendingCcsRow.value !== null}
              title={t(selectingCodexTransport.value ? 'keys.ccsClientSelect.transportTitle' : 'keys.ccsClientSelect.title')}
              width="narrow"
              onClose={closeCcsClientSelect}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={closeCcsClientSelect}>{t('common.cancel')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                {!selectingCodexTransport.value ? <p className="text-sm surface-muted">{t('keys.ccsClientSelect.description')}</p> : null}
                <div className="grid grid-cols-2 gap-3">
                  {vFor(ccsClientOptions.value, (option) => (<button className="surface-subcard flex flex-col items-center gap-2 p-4 transition-all hover:border-primary-500 hover:bg-primary-50/25 dark:hover:bg-primary-900/20"
                      type="button"
                      onClick={() => handleCcsClientSelect(option.clientType)}
                      key={option.clientType}>
                      <Icon className="surface-muted" name={option.icon} size="xl" />
                      <span className="font-medium text-gray-900 dark:text-white">{t(`keys.ccsClientSelect.${option.label}`)}</span>
                      <span className="text-xs text-gray-500 dark:text-gray-400">{t(`keys.ccsClientSelect.${option.label}Desc`)}</span>
                    </button>))}
                </div>
              </div>
            </BaseDialog>
      <Portal>{groupSelectorKeyId.value !== null && dropdownPosition.value ? <div className="animate-in fade-in slide-in-from-top-2 fixed z-[100000020] w-max max-w-[calc(100vw-16px)] overflow-hidden rounded-xl border border-[var(--surface-edge)] shadow-lg duration-200 sm:min-w-[380px] surface-panel"
                  data-test="key-inline-group-selector"
                  style={sty("pointer-events: auto !important;", {
                top: dropdownPosition.value.top !== undefined ? dropdownPosition.value.top + 'px' : undefined,
                bottom: dropdownPosition.value.bottom !== undefined ? dropdownPosition.value.bottom + 'px' : undefined,
                left: dropdownPosition.value.left + 'px'
              })}
                  ref={__refSetter(dropdownRef)}>
                  <div className="border-b border-[var(--surface-edge)] p-2">
                    <div className="relative">
                      <svg className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                      </svg>
                      <input className="w-full rounded-lg border border-[var(--surface-edge)] surface-inset py-1.5 pl-8 pr-3 text-sm text-gray-900 placeholder:text-gray-400 outline-hidden focus:border-primary-300 focus:ring-1 focus:ring-primary-300 dark:text-white dark:placeholder:text-gray-500 dark:focus:border-primary-600 dark:focus:ring-primary-600"
                        type="text"
                        placeholder={t('keys.searchGroup')}
                        onClick={($event: any) => { $event.stopPropagation() }}
                        value={groupSearchQuery.value ?? ''}
                        onChange={($event: any) => { groupSearchQuery.value = $event.target.value }} />
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto p-1.5">
                    {vFor(filteredGroupOptions.value, (option) => (<button className={cls([
                    'flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm transition-colors',
                    'border-b border-[var(--surface-edge)] last:border-0',
                    selectedKeyForGroup.value?.group_id === option.value ||
                    (!selectedKeyForGroup.value?.group_id && option.value === null)
                      ? 'bg-primary-50/[0.15] dark:bg-primary-900/20'
                      : 'hover:surface-hover dark:hover:surface-hover'
                  ])}
                        onClick={() => changeGroup(selectedKeyForGroup.value!, option.value)}
                        title={option.description || undefined}
                        key={option.value ?? 'null'}>
                        <GroupOptionItem name={option.label}
                          platform={option.platform}
                          subscriptionType={option.subscriptionType}
                          rateMultiplier={option.rate}
                          userRateMultiplier={option.userRate}
                          peakRateEnabled={option.peakRateEnabled}
                          peakStart={option.peakStart}
                          peakEnd={option.peakEnd}
                          peakRateMultiplier={option.peakRateMultiplier}
                          description={option.description}
                          selected={selectedKeyForGroup.value?.group_id === option.value ||
                      (!selectedKeyForGroup.value?.group_id && option.value === null)}
                          rates={<Fragment><GroupRateSummary group={quoteFor(option.value)} loading={quotesLoading.value} failed={quotesFailed.value} compact /></Fragment>} />
                      </button>))}
                    {filteredGroupOptions.value.length === 0 ? <div className="py-4 text-center text-sm surface-muted">{t('keys.noGroupFound')}</div> : null}
                    {quotesFailed.value ? <button className="btn btn-secondary btn-sm m-2"
                        type="button"
                        onClick={event => { event.stopPropagation(); refreshQuotes() }}>{t('billingRates.retry')}</button> : null}
                  </div>
                </div> : null}</Portal>
    </>
  )
}
