/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { Portal } from '@/components/common/overlay'
import { useLocaleRefresh } from '@/utils/localeRefresh'
import { useAppStore } from '@/stores/app'
import { useOnboardingStore } from '@/stores/onboarding'
import { useClipboard } from '@/hooks/useClipboard'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { keysAPI, authAPI, usageAPI, userGroupsAPI } from '@/api'
import { useGroupRateQuotes } from '@/lib/quoteState'
import { useQuoteRefresh } from '@/hooks/useQuoteRefresh'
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
import EmptyState from '@/components/common/EmptyStateAdapter'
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

interface KeyFormData {
  group_binding_mode: 'single' | 'all' | 'custom'
  aggregate_group_ids: number[]
  name: string
  conversion_enabled: boolean
  default_client: string
  default_endpoint: string
  group_id: number | null
  status: 'active' | 'inactive'
  use_custom_key: boolean
  custom_key: string
  enable_ip_restriction: boolean
  ip_whitelist: string
  ip_blacklist: string
  enable_quota: boolean
  quota: number | null
  enable_rate_limit: boolean
  rate_limit_5h: number | null
  rate_limit_1d: number | null
  rate_limit_7d: number | null
  enable_expiration: boolean
  expiration_preset: '7' | '30' | '90' | 'custom'
  expiration_date: string
}

function emptyFormData(): KeyFormData {
  return {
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

const ALWAYS_VISIBLE_COLUMNS = new Set(['name', 'actions'])
const DEFAULT_HIDDEN_COLUMNS = ['id', 'rate_limit', 'last_used_at', 'last_used_ip']
const HIDDEN_COLUMNS_KEY = 'api-key-hidden-columns'
const COLUMN_SETTINGS_VERSION_KEY = 'api-key-column-settings-version'
const COLUMN_SETTINGS_VERSION = 3
const VERSION_NEW_HIDDEN_COLUMNS: Record<number, string[]> = {
  2: ['last_used_ip'],
  3: ['id']
}

function formatDateTimeLocal(isoDate: string): string {
  const date = new Date(isoDate)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function shouldSubmitEditStatus(key: ApiKey, status: 'active' | 'inactive') {
  if (key.status === 'disabled' || key.status === 'quota_exhausted' || key.status === 'expired') {
    return status === 'active'
  }
  return true
}

interface KeysState {
  hiddenColumns: Set<string>
  apiKeys: ApiKey[]
  selectedIds: number[]
  showBulkEditModal: boolean
  groups: Group[]
  loading: boolean
  submitting: boolean
  now: Date
  usageStats: Record<string, BatchApiKeyUsageStats>
  usageLoading: boolean
  userGroupRates: Record<number, number>
  pagination: { page: number; page_size: number; total: number; pages: number }
  sortState: { sort_by: string; sort_order: 'asc' | 'desc' }
  filterSearch: string
  filterStatus: string
  filterGroupId: string | number
  showCreateModal: boolean
  showEditModal: boolean
  showDeleteDialog: boolean
  showResetQuotaDialog: boolean
  showResetRateLimitDialog: boolean
  showUseKeyModal: boolean
  createdKey: ApiKey | null
  showTestModal: boolean
  showColumnDropdown: boolean
  pendingCcsRow: ApiKey | null
  selectedKey: ApiKey | null
  selectedTestKey: ApiKey | null
  editingAggregateGroupIDs: number[]
  copiedKeyId: number | null
  changingGroupIds: Set<number>
  groupSelectorKeyId: number | null
  publicSettings: PublicSettings | null
  dropdownPosition: { top?: number; bottom?: number; left: number } | null
  createProvider: KeyGroupProvider
  groupSearchQuery: string
  formData: KeyFormData
}

function createInitialState(): KeysState {
  return {
    hiddenColumns: new Set(),
    apiKeys: [],
    selectedIds: [],
    showBulkEditModal: false,
    groups: [],
    loading: false,
    submitting: false,
    now: new Date(),
    usageStats: {},
    usageLoading: false,
    userGroupRates: {},
    pagination: { page: 1, page_size: getPersistedPageSize(), total: 0, pages: 0 },
    sortState: { sort_by: 'name', sort_order: 'asc' },
    filterSearch: '',
    filterStatus: '',
    filterGroupId: '',
    showCreateModal: false,
    showEditModal: false,
    showDeleteDialog: false,
    showResetQuotaDialog: false,
    showResetRateLimitDialog: false,
    showUseKeyModal: false,
    createdKey: null,
    showTestModal: false,
    showColumnDropdown: false,
    pendingCcsRow: null,
    selectedKey: null,
    selectedTestKey: null,
    editingAggregateGroupIDs: [],
    copiedKeyId: null,
    changingGroupIds: new Set(),
    groupSelectorKeyId: null,
    publicSettings: null,
    dropdownPosition: null,
    createProvider: 'anthropic',
    groupSearchQuery: '',
    formData: emptyFormData(),
  }
}

export default function KeysView() {
  const { t } = useTranslation()
  const [state, setState] = useState<KeysState>(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<KeysState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const updateFormData = (patch: Partial<KeyFormData>) => {
    update({ formData: { ...stateRef.current.formData, ...patch } })
  }
  const {
    hiddenColumns,
    apiKeys,
    selectedIds,
    showBulkEditModal,
    groups,
    loading,
    submitting,
    now,
    usageStats,
    usageLoading,
    userGroupRates,
    pagination,
    filterSearch,
    filterStatus,
    filterGroupId,
    showCreateModal,
    showEditModal,
    showDeleteDialog,
    showResetQuotaDialog,
    showResetRateLimitDialog,
    showUseKeyModal,
    showTestModal,
    showColumnDropdown,
    pendingCcsRow,
    selectedKey,
    selectedTestKey,
    copiedKeyId,
    changingGroupIds,
    groupSelectorKeyId,
    publicSettings,
    dropdownPosition,
    createProvider,
    groupSearchQuery,
    formData,
  } = state

  const { copyToClipboard: clipboardCopy } = useClipboard()
  const { groups: quotedGroups, loading: quotesLoading, failed: quotesFailed, refresh: refreshQuotes } = useGroupRateQuotes()
  const quoteFor = (id: number | null) => quotedGroups.find(group => group.id === id)
  useQuoteRefresh(refreshQuotes)

  const groupButtonRefs = useRef(new Map<number, HTMLElement>())
  const nativeAccessFields = useRef<{ validate: () => boolean } | null>(null)
  const dropdownRef = useRef<HTMLDivElement | null>(null)
  const columnDropdownRef = useRef<HTMLDivElement | null>(null)
  const abortController = useRef<AbortController | null>(null)
  const keyEditRequestID = useRef(0)
  const groupsRequest = useRef(0)
  const resetTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  const allColumns: DataColumn<ApiKey>[] = [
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
  ]
  const toggleableColumns = allColumns.filter((col) => !ALWAYS_VISIBLE_COLUMNS.has(col.key))
  const columns = allColumns.filter((col) => ALWAYS_VISIBLE_COLUMNS.has(col.key) || !hiddenColumns.has(col.key))
  const selectedApiKeys = apiKeys.filter((key) => selectedIds.includes(key.id))
  const selectingCodexTransport = pendingCcsRow?.group?.platform === 'openai'
  const ccsClientOptions: CcsClientOption[] = selectingCodexTransport
    ? [
        { clientType: 'codex-http', icon: 'terminal', label: 'codexHttp' },
        { clientType: 'codex-websocket', icon: 'terminal', label: 'codexWebSocket' }
      ]
    : pendingCcsRow?.group?.platform === 'composite'
      ? [
          { clientType: 'claude', icon: 'terminal', label: 'claudeCode' },
          { clientType: 'codex-http', icon: 'terminal', label: 'codexHttp' },
          { clientType: 'gemini', icon: 'sparkles', label: 'geminiCli' }
        ]
      : [
          { clientType: 'claude', icon: 'terminal', label: 'claudeCode' },
          { clientType: 'gemini', icon: 'sparkles', label: 'geminiCli' }
        ]
  const selectedKeyForGroup = groupSelectorKeyId === null
    ? null
    : apiKeys.find((k) => k.id === groupSelectorKeyId) || null

  // 自定义Key验证
  const customKeyError = (() => {
    if (!formData.use_custom_key || !formData.custom_key) {
      return ''
    }
    const key = formData.custom_key
    if (key.length < 16) {
      return t('keys.customKeyTooShort')
    }
    // 检查字符：只允许字母、数字、下划线、连字符
    if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
      return t('keys.customKeyInvalidChars')
    }
    return ''
  })()

  const statusOptions = [
    { value: 'active', label: t('common.active') },
    { value: 'inactive', label: t('common.inactive') }
  ]

  // Filter dropdown options
  const groupFilterOptions = [
    { value: '', label: t('keys.allGroups') },
    { value: 0, label: t('keys.noGroup') },
    ...groups.map((g) => ({ value: g.id, label: g.name }))
  ]

  const statusFilterOptions = [
    { value: '', label: t('keys.allStatus') },
    { value: 'active', label: t('keys.status.active') },
    { value: 'inactive', label: t('keys.status.inactive') },
    { value: 'disabled', label: t('keys.status.disabled') },
    { value: 'quota_exhausted', label: t('keys.status.quota_exhausted') },
    { value: 'expired', label: t('keys.status.expired') }
  ]

  // Convert groups to Select options format with rate multiplier and subscription type
  const groupOptionsFor = (groupList: Group[], rates: Record<number, number>): GroupOption[] =>
    groupList.map((group) => ({
      value: group.id,
      label: group.name,
      description: group.description,
      rate: group.rate_multiplier,
      userRate: rates[group.id] ?? null,
      peakRateEnabled: group.peak_rate_enabled,
      peakStart: group.peak_start,
      peakEnd: group.peak_end,
      peakRateMultiplier: group.peak_rate_multiplier,
      subscriptionType: group.subscription_type,
      platform: group.platform
    }))
  const groupOptions = groupOptionsFor(groups, userGroupRates)

  const aggregateModeOptions = [
    { value: 'all', label: t('keys.aggregateAll') },
    { value: 'custom', label: t('keys.aggregateCustom') }
  ]
  const aggregateGroupOptions = (() => {
    const options: AggregateGroupOption[] = groups
      .filter(group => group.platform !== 'composite' && group.subscription_type === 'standard')
      .map(group => ({ value: group.id, label: `${group.name} · ×${userGroupRates[group.id] ?? group.rate_multiplier}`, group }))
    for (const id of formData.aggregate_group_ids) {
      if (!options.some(option => option.value === id)) options.push({ value: id, label: t('keys.aggregateUnavailable', { id }) })
    }
    return options
  })()

  const createProviderOptions = KEY_GROUP_PROVIDERS.map((value) => ({
    value,
    label: t(`keys.providers.${value}`),
    count: groups.filter((group) => getKeyGroupProvider(group.platform) === value).length
  }))
  const createProviderOptionsKey = createProviderOptions.map((provider) => `${provider.value}:${provider.count}`).join(',')

  const formGroupOptionsFor = (snapshot: KeysState): GroupOption[] => {
    const options = groupOptionsFor(snapshot.groups, snapshot.userGroupRates)
    return snapshot.showEditModal
      ? options
      : options.filter((group) => getKeyGroupProvider(group.platform) === snapshot.createProvider)
  }
  const formGroupOptions = formGroupOptionsFor(state)

  const filteredGroupOptions = (() => {
    const query = groupSearchQuery.trim().toLowerCase()
    if (!query) return groupOptions
    return groupOptions.filter((opt) => {
      return opt.label.toLowerCase().includes(query) ||
        (opt.description && opt.description.toLowerCase().includes(query))
    })
  })()

  function selectCreateProvider(provider: KeyGroupProvider) {
    if (stateRef.current.createProvider === provider) return
    update({ createProvider: provider, formData: { ...stateRef.current.formData, group_id: null } })
  }

  const previousCreateWatch = useRef({ open: showCreateModal, providersKey: createProviderOptionsKey })
  useEffect(() => {
    const prev = previousCreateWatch.current
    previousCreateWatch.current = { open: showCreateModal, providersKey: createProviderOptionsKey }
    if (!showCreateModal) return
    const openChanged = prev.open !== showCreateModal
    const providersChanged = prev.providersKey !== createProviderOptionsKey
    if (!openChanged && !providersChanged) return
    if (!prev.open || !createProviderOptions.some((provider) => provider.value === stateRef.current.createProvider && provider.count > 0)) {
      selectCreateProvider(createProviderOptions.find((provider) => provider.count > 0)?.value ?? 'anthropic')
    }
    const nextState = stateRef.current
    if (nextState.formData.group_id !== null && !formGroupOptionsFor(nextState).some((group) => group.value === nextState.formData.group_id)) {
      updateFormData({ group_id: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCreateModal, createProviderOptionsKey])

  function closeModals() {
    keyEditRequestID.current++
    update({
      showCreateModal: false,
      showEditModal: false,
      selectedKey: null,
      formData: emptyFormData(),
    })
  }

  function startAggregateCreate() {
    closeModals()
    update({
      formData: { ...stateRef.current.formData, group_binding_mode: 'all' },
      showCreateModal: true,
    })
  }

  const saveColumnsToStorage = (hidden: Set<string> = stateRef.current.hiddenColumns) => {
    try {
      localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...hidden]))
      localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
    } catch (error) {
      console.error('Failed to save API key table columns:', error)
    }
  }

  const loadSavedColumns = () => {
    const validColumnKeys = new Set(allColumns.map((col) => col.key))
    const next = new Set<string>()
    try {
      const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as string[]
        parsed
          .filter((key) =>
            typeof key === 'string' &&
            validColumnKeys.has(key) &&
            !ALWAYS_VISIBLE_COLUMNS.has(key)
          )
          .forEach((key) => next.add(key))
        const storedVersion = Number(localStorage.getItem(COLUMN_SETTINGS_VERSION_KEY) ?? '1')
        if (storedVersion < COLUMN_SETTINGS_VERSION) {
          for (let v = storedVersion + 1; v <= COLUMN_SETTINGS_VERSION; v++) {
            for (const key of VERSION_NEW_HIDDEN_COLUMNS[v] ?? []) {
              if (validColumnKeys.has(key) && !ALWAYS_VISIBLE_COLUMNS.has(key)) {
                next.add(key)
              }
            }
          }
          saveColumnsToStorage(next)
        } else {
          localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
        }
      } else {
        DEFAULT_HIDDEN_COLUMNS.forEach((key) => next.add(key))
        localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION))
      }
    } catch (error) {
      console.error('Failed to load API key table columns:', error)
      DEFAULT_HIDDEN_COLUMNS.forEach((key) => next.add(key))
    }
    update({ hiddenColumns: next })
  }

  const toggleColumn = (key: string) => {
    if (ALWAYS_VISIBLE_COLUMNS.has(key)) return
    const next = new Set(stateRef.current.hiddenColumns)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    update({ hiddenColumns: next })
    saveColumnsToStorage(next)
  }

  const isColumnVisible = (key: string) => !stateRef.current.hiddenColumns.has(key)

  const handleSelectionChange = (ids: Array<string | number>) => {
    const visibleIds = new Set(stateRef.current.apiKeys.map((key) => key.id))
    update({ selectedIds: [...new Set(ids.map(Number))].filter((id) => visibleIds.has(id)) })
  }

  const handleBulkUpdated = (succeededIds: number[]) => {
    const succeeded = new Set(succeededIds)
    update({ selectedIds: stateRef.current.selectedIds.filter((id) => !succeeded.has(id)) })
    void loadApiKeys()
  }

  const onFilterChange = () => {
    update({ selectedIds: [], pagination: { ...stateRef.current.pagination, page: 1 } })
    void loadApiKeys()
  }

  const onGroupFilterChange = (value: string | number | boolean | null) => {
    update({ filterGroupId: value as string | number })
    onFilterChange()
  }

  const onStatusFilterChange = (value: string | number | boolean | null) => {
    update({ filterStatus: value as string })
    onFilterChange()
  }

  const copyToClipboard = async (text: string, keyId: number) => {
    const success = await clipboardCopy(text, t('keys.copied'))
    if (success) {
      update({ copiedKeyId: keyId })
      setTimeout(() => {
        update({ copiedKeyId: null })
      }, 800)
    }
  }

  const isAbortError = (error: unknown) => {
    if (!error || typeof error !== 'object') return false
    const { name, code } = error as { name?: string; code?: string }
    return name === 'AbortError' || code === 'ERR_CANCELED'
  }

  const loadApiKeys = async () => {
    abortController.current?.abort()
    const controller = new AbortController()
    abortController.current = controller
    const { signal } = controller
    update({ loading: true, usageLoading: false })
    try {
      const current = stateRef.current
      // Build filters
      const filters: {
        search?: string
        status?: string
        group_id?: number | string
        sort_by?: string
        sort_order?: 'asc' | 'desc'
      } = {}
      if (current.filterSearch) filters.search = current.filterSearch
      if (current.filterStatus) filters.status = current.filterStatus
      if (current.filterGroupId !== '') filters.group_id = current.filterGroupId
      filters.sort_by = current.sortState.sort_by
      filters.sort_order = current.sortState.sort_order

      const response = await keysAPI.list(current.pagination.page, current.pagination.page_size, filters, {
        signal
      })
      if (signal.aborted) return
      update({
        apiKeys: response.items,
        pagination: { ...stateRef.current.pagination, total: response.total, pages: response.pages },
        usageLoading: response.items.length > 0
      })
      handleSelectionChange(stateRef.current.selectedIds)

      // 用量统计要聚合 30 天的 usage_logs，可能比列表慢很多：不阻塞表格渲染，单独加载
      if (response.items.length > 0) {
        void loadUsageStats(response.items.map((k) => k.id), signal)
      }
    } catch (error) {
      if (isAbortError(error)) {
        return
      }
      useAppStore.getState().showError(t('keys.failedToLoad'))
    } finally {
      if (abortController.current === controller) {
        update({ loading: false })
      }
    }
  }

  const loadUsageStats = async (keyIds: number[], signal: AbortSignal) => {
    try {
      const usageResponse = await usageAPI.getDashboardApiKeysUsage(keyIds, { signal })
      if (signal.aborted) return
      update({ usageStats: usageResponse.stats })
    } catch (e) {
      if (!isAbortError(e)) {
        console.error('Failed to load usage stats:', e)
      }
    } finally {
      if (!signal.aborted) {
        update({ usageLoading: false })
      }
    }
  }

  const loadGroups = async () => {
    const request = ++groupsRequest.current
    try {
      const result = await userGroupsAPI.getAvailable()
      if (request === groupsRequest.current) update({ groups: result })
    } catch (error) {
      console.error('Failed to load groups:', error)
    }
  }

  const loadUserGroupRates = async () => {
    try {
      update({ userGroupRates: await userGroupsAPI.getUserGroupRates() })
    } catch (error) {
      console.error('Failed to load user group rates:', error)
    }
  }

  const loadPublicSettings = async () => {
    try {
      update({ publicSettings: await authAPI.getPublicSettings() })
    } catch (error) {
      console.error('Failed to load public settings:', error)
    }
  }

  const openUseKeyModal = (key: ApiKey) => {
    update({ selectedKey: key, showUseKeyModal: true })
  }

  const closeUseKeyModal = () => {
    update({ showUseKeyModal: false, createdKey: null, selectedKey: null })
  }

  const openTestModal = (key: ApiKey) => {
    update({ selectedTestKey: key, showTestModal: true })
  }

  const closeTestModal = () => {
    update({ showTestModal: false, selectedTestKey: null })
  }

  const handlePageChange = (page: number) => {
    update({ selectedIds: [], pagination: { ...stateRef.current.pagination, page } })
    void loadApiKeys()
  }

  const handlePageSizeChange = (pageSize: number) => {
    update({ selectedIds: [], pagination: { ...stateRef.current.pagination, page_size: pageSize, page: 1 } })
    void loadApiKeys()
  }

  const handleSort = (key: string, order: 'asc' | 'desc') => {
    update({
      selectedIds: [],
      sortState: { sort_by: key, sort_order: order },
      pagination: { ...stateRef.current.pagination, page: 1 }
    })
    void loadApiKeys()
  }

  const editKey = async (key: ApiKey) => {
    const requestID = ++keyEditRequestID.current
    update({ selectedKey: key })
    // The list hides groups the user can no longer use, but the stored aggregate
    // scope must survive an unrelated edit; read it from the key detail.
    let storedAggregateGroupIDs = [...(key.aggregate_group_ids || [])]
    if (key.group_binding_mode === 'custom') {
      try {
        const detail = await keysAPI.getById(key.id)
        storedAggregateGroupIDs = [...(detail.aggregate_group_ids || storedAggregateGroupIDs)]
      } catch (error) {
        if (requestID !== keyEditRequestID.current) return
        console.error('Error loading API key detail:', error)
        useAppStore.getState().showError(t('keys.failedToLoad'))
        update({ selectedKey: null })
        return
      }
    }
    if (requestID !== keyEditRequestID.current) return
    const hasIPRestriction = (key.ip_whitelist?.length ?? 0) > 0 || (key.ip_blacklist?.length ?? 0) > 0
    const hasExpiration = !!key.expires_at
    update({
      editingAggregateGroupIDs: [...storedAggregateGroupIDs],
      formData: {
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
      },
      showEditModal: true,
    })
  }

  const toggleKeyStatus = async (key: ApiKey) => {
    const newStatus = key.status === 'active' ? 'inactive' : 'active'
    try {
      await keysAPI.toggleStatus(key.id, newStatus)
      useAppStore.getState().showSuccess(
        newStatus === 'active' ? t('keys.keyEnabledSuccess') : t('keys.keyDisabledSuccess')
      )
      void loadApiKeys()
    } catch (error) {
      useAppStore.getState().showError(t('keys.failedToUpdateStatus'))
    }
  }

  const openGroupSelector = (key: ApiKey) => {
    if (key.group_binding_mode === 'all' || key.group_binding_mode === 'custom') { void editKey(key); return }
    if (stateRef.current.groupSelectorKeyId === key.id) {
      update({ groupSelectorKeyId: null, dropdownPosition: null })
    } else {
      const buttonEl = groupButtonRefs.current.get(key.id)
      let position = stateRef.current.dropdownPosition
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
          position = {
            bottom: window.innerHeight - rect.top + 4,
            left
          }
        } else {
          // Default: pop downward
          position = {
            top: rect.bottom + 4,
            left
          }
        }
      }
      update({ dropdownPosition: position, groupSelectorKeyId: key.id, groupSearchQuery: '' })
    }
  }

  const changeGroup = async (key: ApiKey, newGroupId: number | null) => {
    update({ groupSelectorKeyId: null, dropdownPosition: null })
    if (key.group_id === newGroupId || stateRef.current.changingGroupIds.has(key.id)) return

    update({ changingGroupIds: new Set([...stateRef.current.changingGroupIds, key.id]) })
    try {
      await keysAPI.update(key.id, { group_id: newGroupId })
      useAppStore.getState().showSuccess(t('keys.groupChangedSuccess'))
      void loadApiKeys()
    } catch (error) {
      useAppStore.getState().showError(t('keys.failedToChangeGroup'))
    } finally {
      const next = new Set(stateRef.current.changingGroupIds)
      next.delete(key.id)
      update({ changingGroupIds: next })
    }
  }

  const closeGroupSelector = (event: MouseEvent) => {
    const target = event.target as HTMLElement
    // Check if click is inside the dropdown or the trigger button
    if (!target.closest('.group\\/dropdown') && !dropdownRef.current?.contains(target)) {
      if (stateRef.current.groupSelectorKeyId !== null || stateRef.current.dropdownPosition !== null) {
        update({ groupSelectorKeyId: null, dropdownPosition: null })
      }
    }
    if (columnDropdownRef.current && !columnDropdownRef.current.contains(target)) {
      if (stateRef.current.showColumnDropdown) update({ showColumnDropdown: false })
    }
  }

  const setGroupButtonRef = (keyId: number, el: Element | null) => {
    if (el instanceof HTMLElement) {
      groupButtonRefs.current.set(keyId, el)
    } else {
      groupButtonRefs.current.delete(keyId)
    }
  }

  // Each row shows its two everyday actions; the rest live in one "more" menu.
  const keyRowActions = (key: ApiKey): ActionMenuItem[] => [
    { key: 'edit', label: t('common.edit'), icon: 'edit' },
    { key: 'ccswitch', label: t('keys.importToCcSwitch'), icon: 'upload', hidden: !!publicSettings?.hide_ccs_import_button },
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
    update({ selectedKey: key, showDeleteDialog: true })
  }

  const handleSubmit = async () => {
    const current = stateRef.current
    const formDataNow = current.formData
    if (nativeAccessFields.current && !nativeAccessFields.current.validate()) return
    // Validate group_id is required
    if (formDataNow.group_binding_mode === 'single' && formDataNow.group_id === null) {
      useAppStore.getState().showError(t('keys.groupRequired'))
      return
    }

    if (formDataNow.group_binding_mode === 'custom' && formDataNow.aggregate_group_ids.length === 0) {
      useAppStore.getState().showError(t('keys.aggregateGroupsRequired'))
      return
    }

    // Validate custom key if enabled
    if (!current.showEditModal && formDataNow.use_custom_key) {
      if (!formDataNow.custom_key) {
        useAppStore.getState().showError(t('keys.customKeyRequired'))
        return
      }
      if (customKeyError) {
        useAppStore.getState().showError(customKeyError)
        return
      }
    }

    // Parse IP lists only if IP restriction is enabled
    const parseIPList = (text: string): string[] =>
      text.split('\n').map(ip => ip.trim()).filter(ip => ip.length > 0)
    const ipWhitelist = formDataNow.enable_ip_restriction ? parseIPList(formDataNow.ip_whitelist) : []
    const ipBlacklist = formDataNow.enable_ip_restriction ? parseIPList(formDataNow.ip_blacklist) : []

    // Calculate quota value (null/empty/0 = unlimited, stored as 0)
    const quota = formDataNow.quota && formDataNow.quota > 0 ? formDataNow.quota : 0

    // Calculate expiration
    let expiresInDays: number | undefined
    let expiresAt: string | null | undefined
    if (formDataNow.enable_expiration && formDataNow.expiration_date) {
      if (!current.showEditModal) {
        // Create mode: calculate days from date
        const expDate = new Date(formDataNow.expiration_date)
        const nowDate = new Date()
        const diffDays = Math.ceil((expDate.getTime() - nowDate.getTime()) / (1000 * 60 * 60 * 24))
        expiresInDays = diffDays > 0 ? diffDays : 1
      } else {
        // Edit mode: use custom date directly
        expiresAt = new Date(formDataNow.expiration_date).toISOString()
      }
    } else if (current.showEditModal) {
      // Edit mode: if expiration disabled or date cleared, send empty string to clear
      expiresAt = ''
    }

    // Calculate rate limit values (send 0 when toggle is off)
    const rateLimitData = formDataNow.enable_rate_limit ? {
      rate_limit_5h: formDataNow.rate_limit_5h && formDataNow.rate_limit_5h > 0 ? formDataNow.rate_limit_5h : 0,
      rate_limit_1d: formDataNow.rate_limit_1d && formDataNow.rate_limit_1d > 0 ? formDataNow.rate_limit_1d : 0,
      rate_limit_7d: formDataNow.rate_limit_7d && formDataNow.rate_limit_7d > 0 ? formDataNow.rate_limit_7d : 0,
    } : { rate_limit_5h: 0, rate_limit_1d: 0, rate_limit_7d: 0 }

    update({ submitting: true })
    try {
      if (current.showEditModal && current.selectedKey) {
        const mode = formDataNow.group_binding_mode
        const originalIDs = current.editingAggregateGroupIDs
        const currentIDs = mode === 'custom' ? formDataNow.aggregate_group_ids : []
        const bindingChanged = mode !== (current.selectedKey.group_binding_mode || 'single') ||
          (mode === 'custom' && (currentIDs.length !== originalIDs.length || currentIDs.some(id => !originalIDs.includes(id))))
        const updates: UpdateApiKeyRequest = {
          ...(mode !== 'single' && bindingChanged ? { group_binding_mode: mode, aggregate_group_ids: currentIDs } : {}),
          name: formDataNow.name,
          conversion_enabled: current.groups.find(group => group.id === formDataNow.group_id)?.platform === 'composite' && formDataNow.conversion_enabled,
          default_client: formDataNow.default_client,
          default_endpoint: formDataNow.default_endpoint,
          group_id: formDataNow.group_binding_mode === 'single' ? formDataNow.group_id : undefined,
          ip_whitelist: ipWhitelist,
          ip_blacklist: ipBlacklist,
          quota: quota,
          expires_at: expiresAt,
          rate_limit_5h: rateLimitData.rate_limit_5h,
          rate_limit_1d: rateLimitData.rate_limit_1d,
          rate_limit_7d: rateLimitData.rate_limit_7d,
        }
        if (shouldSubmitEditStatus(current.selectedKey, formDataNow.status)) {
          updates.status = formDataNow.status
        }
        await keysAPI.update(current.selectedKey.id, updates)
        useAppStore.getState().showSuccess(t('keys.keyUpdatedSuccess'))
      } else {
        const customKey = formDataNow.use_custom_key ? formDataNow.custom_key : undefined
        const created = await keysAPI.create(
          formDataNow.name,
          formDataNow.group_binding_mode === 'single' ? formDataNow.group_id : null,
          customKey,
          ipWhitelist,
          ipBlacklist,
          quota,
          expiresInDays,
          rateLimitData,
          { conversion_enabled: current.groups.find(group => group.id === formDataNow.group_id)?.platform === 'composite' && formDataNow.conversion_enabled, default_client: formDataNow.default_client, default_endpoint: formDataNow.default_endpoint },
          formDataNow.group_binding_mode !== 'single' ? { group_binding_mode: formDataNow.group_binding_mode, aggregate_group_ids: formDataNow.group_binding_mode === 'custom' ? formDataNow.aggregate_group_ids : [] } : undefined
        )
        update({ createdKey: created })
        useAppStore.getState().showSuccess(t('keys.keyCreatedSuccess'))
        // Only advance tour if active, on submit step, and creation succeeded
        const onboarding = useOnboardingStore.getState()
        if (onboarding.isCurrentStep('[data-tour="key-form-submit"]')) {
          onboarding.nextStep(500)
        }
      }
      closeModals()
      if (stateRef.current.createdKey) {
        update({ selectedKey: stateRef.current.createdKey, showUseKeyModal: true })
      }
      void loadApiKeys()
    } catch (error: unknown) {
      useAppStore.getState().showError(extractI18nErrorMessage(error, t, 'keys.errors', t('keys.failedToSave')))
      // Don't advance tour on error
    } finally {
      update({ submitting: false })
    }
  }

  /**
   * 处理删除 API Key 的操作
   * 优化：错误处理改进，优先显示后端返回的具体错误消息（如权限不足等），
   * 若后端未返回消息则显示默认的国际化文本
   */
  const handleDelete = async () => {
    const selected = stateRef.current.selectedKey
    if (!selected) return

    try {
      await keysAPI.delete(selected.id)
      useAppStore.getState().showSuccess(t('keys.keyDeletedSuccess'))
      update({ showDeleteDialog: false })
      void loadApiKeys()
    } catch (error: any) {
      // 优先使用后端返回的错误消息，提供更具体的错误信息给用户
      const errorMsg = error?.message || t('keys.failedToDelete')
      useAppStore.getState().showError(errorMsg)
    }
  }

  // Show reset quota confirmation dialog
  const confirmResetQuota = () => {
    update({ showResetQuotaDialog: true })
  }

  // Set expiration date based on quick select days
  const setExpirationDays = (days: number) => {
    const expDate = new Date()
    expDate.setDate(expDate.getDate() + days)
    updateFormData({
      expiration_preset: days.toString() as '7' | '30' | '90',
      expiration_date: formatDateTimeLocal(expDate.toISOString())
    })
  }

  // Reset quota used for an API key
  const resetQuotaUsed = async () => {
    const key = stateRef.current.selectedKey
    if (!key) return
    update({ showResetQuotaDialog: false })
    try {
      const updatedKey = await keysAPI.update(key.id, { reset_quota: true })
      useAppStore.getState().showSuccess(t('keys.quotaResetSuccess'))
      const current = stateRef.current
      const selected = current.selectedKey
      const statusChanged = key.status !== updatedKey.status
      update({
        apiKeys: current.apiKeys.map(k => k.id === key.id ? { ...k, quota_used: updatedKey.quota_used, status: updatedKey.status } : k),
        selectedKey: selected?.id === key.id
          ? { ...selected, quota_used: updatedKey.quota_used, status: updatedKey.status }
          : selected,
        ...(statusChanged && selected?.id === key.id
          ? { formData: { ...current.formData, status: updatedKey.status === 'active' ? 'active' as const : 'inactive' as const } }
          : {})
      })
    } catch (error: any) {
      const errorMsg = error.response?.data?.detail || t('keys.failedToResetQuota')
      useAppStore.getState().showError(errorMsg)
    }
  }

  // Show reset rate limit confirmation dialog (from edit modal)
  const confirmResetRateLimit = () => {
    update({ showResetRateLimitDialog: true })
  }

  // Show reset rate limit confirmation dialog (from table row)
  const confirmResetRateLimitFromTable = (row: ApiKey) => {
    update({ selectedKey: row, showResetRateLimitDialog: true })
  }

  // Reset rate limit usage for an API key
  const resetRateLimitUsage = async () => {
    const selected = stateRef.current.selectedKey
    if (!selected) return
    update({ showResetRateLimitDialog: false })
    try {
      await keysAPI.update(selected.id, { reset_rate_limit_usage: true })
      useAppStore.getState().showSuccess(t('keys.rateLimitResetSuccess'))
      // Refresh key data
      await loadApiKeys()
      // Update the editing key with fresh data
      const refreshedKey = stateRef.current.apiKeys.find(k => k.id === selected.id)
      if (refreshedKey) {
        update({ selectedKey: refreshedKey })
      }
    } catch (error: any) {
      const errorMsg = error.response?.data?.detail || t('keys.failedToResetRateLimit')
      useAppStore.getState().showError(errorMsg)
    }
  }

  const importToCcswitch = (row: ApiKey) => {
    if (row.group_binding_mode === 'all' || row.group_binding_mode === 'custom') { openUseKeyModal(row); return }
    const platform = row.group?.platform || 'anthropic'

    if (platform === 'antigravity' || platform === 'openai' || platform === 'composite') {
      update({ pendingCcsRow: row })
      return
    }

    executeCcsImport(row, platform === 'gemini' ? 'gemini' : 'claude')
  }

  const executeCcsImport = (row: ApiKey, clientType: CcSwitchClientType) => {
    const settings = stateRef.current.publicSettings
    const baseUrl = settings?.api_base_url || window.location.origin
    const platform = row.group?.platform || 'anthropic'

    const usageScript = CC_SWITCH_USAGE_SCRIPT
    const providerName = (settings?.site_name || 'sub2api').trim() || 'sub2api'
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
          useAppStore.getState().showError(t('keys.ccSwitchNotInstalled'))
        }
      }, 100)
    } catch (error) {
      useAppStore.getState().showError(t('keys.ccSwitchNotInstalled'))
    }
  }

  const handleCcsClientSelect = (clientType: CcSwitchClientType) => {
    const row = stateRef.current.pendingCcsRow
    closeCcsClientSelect()
    if (row) executeCcsImport(row, clientType)
  }

  const closeCcsClientSelect = () => {
    update({ pendingCcsRow: null })
  }

  function formatResetTime(resetAt: string | null): string {
    if (!resetAt) return ''
    const diff = new Date(resetAt).getTime() - now.getTime()
    if (diff <= 0) return t('keys.resetNow')
    const days = Math.floor(diff / 86400000)
    const hours = Math.floor((diff % 86400000) / 3600000)
    const mins = Math.floor((diff % 3600000) / 60000)
    if (days > 0) return `${days}d ${hours}h`
    if (hours > 0) return `${hours}h ${mins}m`
    return `${mins}m`
  }

  useEffect(() => {
    loadSavedColumns()
    void loadApiKeys()
    void loadGroups()
    void loadUserGroupRates()
    void refreshQuotes()
    void loadPublicSettings()
    document.addEventListener('click', closeGroupSelector)
    resetTimer.current = setInterval(() => { update({ now: new Date() }) }, 60000)
    return () => {
      document.removeEventListener('click', closeGroupSelector)
      if (resetTimer.current) clearInterval(resetTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useLocaleRefresh(() => Promise.all([loadApiKeys(), loadGroups(), refreshQuotes()]))

  return (
    <>
      <TablePageLayout filters={<Fragment><div className="flex flex-col gap-3">
                  <div className="filter-bar">
                    <div className="filter-field filter-field--search keys-search-field">
                      <span className="input-label">{t('common.search')}</span>
                      <SearchInput placeholder={t('keys.searchPlaceholder')}
                        onSearch={onFilterChange}
                        modelValue={filterSearch}
                        onChange={(v: any) => update({ filterSearch: v })} />
                    </div>
                    <div className="filter-field">
                      <span className="input-label">{t('keys.group')}</span>
                      <Select value={filterGroupId} options={groupFilterOptions} onChange={onGroupFilterChange} />
                    </div>
                    <div className="filter-field">
                      <span className="input-label">{t('common.status')}</span>
                      <Select value={filterStatus} options={statusFilterOptions} onChange={onStatusFilterChange} />
                    </div>
                    <div className="filter-actions">
                      <button className="btn btn-secondary" onClick={loadApiKeys} disabled={loading} title={t('common.refresh')}><Icon className={cls(loading ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                      <div className="relative" ref={columnDropdownRef}>
                        <button className="btn btn-secondary px-2 md:px-3"
                          onClick={() => update({ showColumnDropdown: !stateRef.current.showColumnDropdown })}
                          title={t('keys.columnSettings')}>
                          <svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                            <path strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z"></path>
                          </svg>
                          <span className="hidden md:inline">{t('keys.columnSettings')}</span>
                        </button>
                        {showColumnDropdown ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto rounded-xl border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
                            {toggleableColumns.map((col) => (<button className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm transition-colors hover:surface-hover surface-muted"
                                onClick={() => toggleColumn(col.key)}
                                key={col.key}>
                                <span>{col.label}</span>
                                {isColumnVisible(col.key) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                              </button>))}
                          </div> : null}
                      </div>
                      <button className="btn btn-primary" data-testid="create-aggregate-key" onClick={startAggregateCreate}>{t('keys.createAggregate')}</button>
                      <button className="btn btn-primary" onClick={() => update({ showCreateModal: true })} data-tour="keys-create-btn"><Icon className="mr-2" name="plus" size="md" />{" "}{t('keys.createKey')}</button>
                    </div>
                  </div>
                  {publicSettings?.api_base_url || (publicSettings?.custom_endpoints?.length ?? 0) > 0 ? <div className="border-t border-[var(--surface-edge)] pt-2.5" data-testid="keys-endpoint-bar">
                      <EndpointPopover apiBaseUrl={publicSettings?.api_base_url || ''} customEndpoints={publicSettings?.custom_endpoints || []} />
                    </div> : null}
                </div></Fragment>}
              bulkActions={selectedIds.length ? <div className="bulk-bar-card justify-between text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-gray-900 dark:text-white">{t('keys.bulkEdit.selectedCount', { count: selectedIds.length })}</span>
                    <button type="button" className="bulk-bar-link" onClick={() => update({ selectedIds: [] })}>{t('keys.bulkEdit.clearSelection')}</button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button className="btn btn-primary btn-sm"
                      disabled={loading}
                      data-test="bulk-edit-keys"
                      onClick={() => update({ showBulkEditModal: true })}>{t('keys.bulkEdit.title')}</button>
                  </div>
                </div> : undefined}
              table={<Fragment><DataTable className="workspace-table-viewport"
                  columns={columns}
                  data={apiKeys}
                  loading={loading}
                  selectable
                  rowKey="id"
                  selectedKeys={selectedIds}
                  selectionLabel={(key: ApiKey) => t('keys.bulkEdit.selectKey', { name: key.name })}
                  onSelectionChange={handleSelectionChange}
                  serverSideSort={true}
                  defaultSortKey="name"
                  defaultSortOrder="asc"
                  onSortChange={handleSort}
                  slots={{ "cell-id": ({ value }: any) => (<Fragment><span className="font-mono text-xs surface-muted">#{value}</span></Fragment>), "cell-key": ({ value, row }: any) => (<Fragment><div className="flex items-center gap-2">
                      <code className="code text-xs">{maskApiKey(value)}</code>
                      <button className={cls("rounded-lg p-1 transition-colors hover:surface-hover", copiedKeyId === row.id
                          ? 'text-green-500'
                          : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300')}
                        onClick={() => copyToClipboard(value, row.id)}
                        title={copiedKeyId === row.id ? t('keys.copied') : t('keys.copyToClipboard')}>
                        {copiedKeyId === row.id ? <Icon name="check" size="sm" strokeWidth={2} /> : <Icon name="clipboard" size="sm" />}
                      </button>
                    </div></Fragment>), "cell-name": ({ value, row }: any) => (<Fragment><div className="flex items-center gap-1.5">
                      <span className="font-medium text-gray-900 dark:text-white">{value}</span>
                      {row.ip_whitelist?.length || row.ip_blacklist?.length ? <span title={t('keys.ipRestrictionEnabled')}><Icon className="text-blue-500" name="shield" size="sm" /></span> : null}
                    </div></Fragment>), "cell-group": ({ row }: any) => (<Fragment><div className="group/dropdown relative">
                      <button className="-mx-2 -my-1 flex cursor-pointer flex-wrap items-center gap-2 rounded-lg px-2 py-1 transition-all duration-200 hover:surface-hover surface-control sm:flex-nowrap"
                        onClick={() => openGroupSelector(row)}
                        title={t('keys.clickToChangeGroup')}
                        disabled={changingGroupIds.has(row.id)}
                        ref={(el) => setGroupButtonRef(row.id, el)}>
                        {row.group ? <GroupBadge name={row.group.name}
                            showRate={row.group.platform !== 'composite'}
                            platform={row.group.platform}
                            subscriptionType={row.group.subscription_type}
                            rateMultiplier={row.group.rate_multiplier}
                            userRateMultiplier={userGroupRates[row.group.id]}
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
                        {usageLoading && !usageStats[row.id] ? <span className="inline-block h-3 w-14 animate-pulse rounded bg-gray-200 dark:bg-dark-600" data-test="usage-pending"></span> : <span className="font-medium text-gray-900 dark:text-white">{" $"}{(usageStats[row.id]?.today_actual_cost ?? 0).toFixed(4)}</span>}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="surface-muted">{t('keys.total')}:</span>
                        {usageLoading && !usageStats[row.id] ? <span className="inline-block h-3 w-14 animate-pulse rounded bg-gray-200 dark:bg-dark-600"></span> : <span className="font-medium text-gray-900 dark:text-white">{" $"}{(usageStats[row.id]?.total_actual_cost ?? 0).toFixed(4)}</span>}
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
                      onAction={() => update({ showCreateModal: true })} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment><Pagination page={pagination.page}
                  total={pagination.total}
                  pageSize={pagination.page_size}
                  onPageChange={handlePageChange}
                  onPageSizeChange={handlePageSizeChange} /></Fragment>} />
      <BaseDialog open={showCreateModal || showEditModal}
              title={showEditModal ? t('keys.editKey') : t('keys.createKey')}
              width="normal"
              onClose={closeModals}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeModals} type="button">{t('common.cancel')}</button>
                  <button className="btn btn-primary" form="key-form" type="submit" disabled={submitting} data-tour="key-form-submit">
                    {submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting
                      ? t('keys.saving')
                      : showEditModal
                        ? t('common.update')
                        : t('common.create')}
                  </button>
                </div></Fragment>}>
              <form className="space-y-5" id="key-form" onSubmit={event => { event.preventDefault(); handleSubmit() }}>
                <div className="modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent">
                  <label className="input-label">{t('keys.nameLabel')}</label>
                  <input className="input"
                    type="text"
                    required
                    placeholder={t('keys.namePlaceholder')}
                    data-tour="key-form-name"
                    value={formData.name ?? ''}
                    onChange={($event: any) => updateFormData({ name: $event.target.value })} />
                </div>
                {!showEditModal && formData.group_binding_mode === 'single' ? <fieldset className="modal-section min-w-0" data-tour="key-form-provider">
                    <legend className="input-label">{t('keys.providerLabel')}</legend>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {createProviderOptions.map((provider) => (<label className={cls("relative min-w-0", provider.count === 0 ? 'cursor-not-allowed' : 'cursor-pointer')} key={provider.value}>
                          <input className="peer sr-only"
                            type="radio"
                            name="key-provider"
                            value={provider.value}
                            checked={createProvider === provider.value}
                            disabled={provider.count === 0}
                            onChange={() => selectCreateProvider(provider.value)} />
                          <span className={cls("flex h-full flex-col items-center gap-2 rounded-lg border border-[var(--surface-edge)] surface-inset px-2 py-3 text-center transition-colors peer-checked:border-primary-500 peer-checked:bg-primary-50/60 peer-checked:ring-1 peer-checked:ring-primary-500 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-500 peer-disabled:opacity-40 dark:peer-checked:bg-primary-500/10", provider.count > 0 && 'hover:border-primary-300 dark:hover:border-primary-700')}>
                            <span className="flex h-8 items-center justify-center gap-1.5" aria-hidden="true">
                              {KEY_GROUP_PROVIDER_ICONS[provider.value].map((platform) => (<span className={cls("flex h-8 w-8 items-center justify-center rounded-lg", platformBadgeLightClass(platform))} key={platform}><PlatformIcon platform={platform} size="lg" /></span>))}
                            </span>
                            <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{provider.label}</span>
                          </span>
                          {createProvider === provider.value ? <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary-500 text-white"
                              aria-hidden="true"><Icon name="check" size="xs" strokeWidth={3} /></span> : null}
                        </label>))}
                    </div>
                    <p className="mt-2 text-xs leading-5 surface-muted" aria-live="polite">
                      {groups.length === 0 ? t('common.noGroupsAvailable') : t(`keys.providerHints.${createProvider}`)}
                    </p>
                  </fieldset> : null}
                {formData.group_binding_mode !== 'single' ? <div className="modal-section" data-testid="aggregate-key-fields">
                    <div>
                      <label className="input-label" htmlFor="key-aggregate-mode">{t('keys.aggregateScope')}</label>
                      <Select id="key-aggregate-mode"
                        options={aggregateModeOptions}
                        searchable={false}
                        value={formData.group_binding_mode}
                        onChange={v => updateFormData({ group_binding_mode: v as typeof formData.group_binding_mode })} />
                    </div>
                    <p className="text-sm surface-muted">{t('keys.aggregateHint')}</p>
                    {formData.group_binding_mode === 'custom' ? <CheckboxDropdown options={aggregateGroupOptions}
                        label={t('keys.selectAggregateGroups')}
                        searchable
                        searchPlaceholder={t('keys.searchGroup')}
                        value={formData.aggregate_group_ids}
                        onChange={v => updateFormData({ aggregate_group_ids: v })}
                        renderSelected={options => (<span className="flex min-w-0 flex-wrap gap-1.5">
                            {options.map(rawOption => { const option = rawOption as AggregateGroupOption; return option.group ? <GroupBadge className="min-w-0 max-w-full"
                                  data-testid="aggregate-selected-group"
                                  name={option.group.name}
                                  platform={option.group.platform}
                                  subscriptionType={option.group.subscription_type}
                                  rateMultiplier={option.group.rate_multiplier}
                                  userRateMultiplier={userGroupRates[option.value]}
                                  truncate={false} /> : <span className="surface-muted">{option.label}</span> })}
                          </span>)}
                        renderOption={(rawOption, _selected) => { const option = rawOption as AggregateGroupOption; return option.group ? <GroupBadge className="min-w-0 max-w-full"
                              data-testid="aggregate-group-option"
                              name={option.group.name}
                              platform={option.group.platform}
                              subscriptionType={option.group.subscription_type}
                              rateMultiplier={option.group.rate_multiplier}
                              userRateMultiplier={userGroupRates[option.value]}
                              truncate={false} /> : <span className="surface-muted">{option.label}</span> }} /> : null}
                    {formData.group_binding_mode === 'custom' && aggregateGroupOptions.length === 0 ? <p className="text-sm surface-muted">{t('common.noGroupsAvailable')}</p> : null}
                  </div> : <div className="modal-section">
                    <label className="input-label" htmlFor="key-form-group">{t('keys.groupLabel')}</label>
                    <Select id="key-form-group"
                      aria-label={t('keys.groupLabel')}
                      options={formGroupOptions}
                      placeholder={t('keys.selectGroup')}
                      emptyText={t('common.noGroupsAvailable')}
                      searchable={true}
                      searchPlaceholder={t('keys.searchGroup')}
                      data-tour="key-form-group"
                      value={formData.group_id}
                      onChange={v => updateFormData({ group_id: v as number | null })}
                      key={showEditModal ? 'edit' : createProvider}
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
                          rates={<GroupRateSummary group={quoteFor((option as GroupOption).value)} loading={quotesLoading} failed={quotesFailed} compact />} />} />
                    {formData.group_id ? <GroupRateSummary className="mt-3 surface-subcard p-3"
                        group={quoteFor(formData.group_id)}
                        loading={quotesLoading}
                        failed={quotesFailed}
                        onRetry={refreshQuotes} /> : null}
                  </div>}
                {formData.group_binding_mode === 'single' && groups.find(group => group.id === formData.group_id)?.platform === 'composite' ? <NativeAccessFields groupId={formData.group_id}
                    baseUrl={publicSettings?.api_base_url}
                    conversionEnabled={formData.conversion_enabled}
                    onUpdateConversionEnabled={v => updateFormData({ conversion_enabled: !!v })}
                    client={formData.default_client}
                    onUpdateClient={v => updateFormData({ default_client: String(v) })}
                    endpoint={formData.default_endpoint}
                    onUpdateEndpoint={v => updateFormData({ default_endpoint: String(v) })}
                    ref={nativeAccessFields} /> : null}
                {!showEditModal ? <div className="modal-section">
                    <div className="flex items-center justify-between">
                      <label className="input-label mb-0">{t('keys.customKeyLabel')}</label>
                      <Toggle modelValue={formData.use_custom_key} onChange={(v: any) => updateFormData({ use_custom_key: v })} />
                    </div>
                    {formData.use_custom_key ? <div>
                        <input className={cls("input font-mono", { 'border-red-500 dark:border-red-500': customKeyError })}
                          type="text"
                          placeholder={t('keys.customKeyPlaceholder')}
                          value={formData.custom_key ?? ''}
                          onChange={($event: any) => updateFormData({ custom_key: $event.target.value })} />
                        {customKeyError ? <p className="mt-1 text-sm text-red-500">{customKeyError}</p> : <p className="input-hint">{t('keys.customKeyHint')}</p>}
                      </div> : null}
                  </div> : null}
                {showEditModal ? <div className="modal-section">
                    <label className="input-label">{t('keys.statusLabel')}</label>
                    <Select options={statusOptions}
                      placeholder={t('keys.selectStatus')}
                      value={formData.status}
                      onChange={v => updateFormData({ status: v as typeof formData.status })} />
                  </div> : null}
                <div className="modal-section">
                  <div className="flex items-center justify-between">
                    <label className="input-label mb-0">{t('keys.ipRestriction')}</label>
                    <Toggle modelValue={formData.enable_ip_restriction} onChange={(v: any) => updateFormData({ enable_ip_restriction: v })} />
                  </div>
                  {formData.enable_ip_restriction ? <div className="space-y-4 pt-2">
                      <div>
                        <label className="input-label">{t('keys.ipWhitelist')}</label>
                        <textarea className="input font-mono text-sm"
                          rows={3}
                          placeholder={t('keys.ipWhitelistPlaceholder')}
                          value={formData.ip_whitelist ?? ''}
                          onChange={($event: any) => updateFormData({ ip_whitelist: $event.target.value })}></textarea>
                        <p className="input-hint">{t('keys.ipWhitelistHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('keys.ipBlacklist')}</label>
                        <textarea className="input font-mono text-sm"
                          rows={3}
                          placeholder={t('keys.ipBlacklistPlaceholder')}
                          value={formData.ip_blacklist ?? ''}
                          onChange={($event: any) => updateFormData({ ip_blacklist: $event.target.value })}></textarea>
                        <p className="input-hint">{t('keys.ipBlacklistHint')}</p>
                      </div>
                    </div> : null}
                </div>
                <div className="modal-section">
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
                          value={formData.quota ?? ''}
                          onChange={($event: any) => updateFormData({ quota: Number($event.target.value) })} />
                      </div>
                      <p className="input-hint">{t('keys.quotaAmountHint')}</p>
                    </div>
                    {showEditModal && selectedKey && selectedKey.quota > 0 ? <div>
                        <label className="input-label">{t('keys.quotaUsed')}</label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 rounded-lg surface-inset px-3 py-2">
                            <span className="font-medium text-gray-900 dark:text-white">{" $"}{selectedKey.quota_used?.toFixed(4) || '0.0000'}</span>
                            <span className="mx-2 surface-muted">/</span>
                            <span className="surface-muted">{" $"}{selectedKey.quota?.toFixed(2) || '0.00'}</span>
                          </div>
                          <button className="btn btn-secondary text-sm" type="button" onClick={confirmResetQuota} title={t('keys.resetQuotaUsed')}>{t('keys.reset')}</button>
                        </div>
                      </div> : null}
                  </div>
                </div>
                <div className="modal-section">
                  <div className="flex items-center justify-between">
                    <label className="input-label mb-0">{t('keys.rateLimitSection')}</label>
                    <Toggle modelValue={formData.enable_rate_limit} onChange={(v: any) => updateFormData({ enable_rate_limit: v })} />
                  </div>
                  {formData.enable_rate_limit ? <div className="space-y-4 pt-2">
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
                            value={formData.rate_limit_5h ?? ''}
                            onChange={($event: any) => updateFormData({ rate_limit_5h: Number($event.target.value) })} />
                        </div>
                        {showEditModal && selectedKey && selectedKey.rate_limit_5h > 0 ? <div className="mt-2">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 rounded-lg surface-inset px-3 py-2 text-sm">
                                <span className={cls([
                            'font-medium',
                            selectedKey.usage_5h >= selectedKey.rate_limit_5h ? 'text-red-500' :
                            selectedKey.usage_5h >= selectedKey.rate_limit_5h * 0.8 ? 'text-yellow-500' :
                            'text-gray-900 dark:text-white'
                          ])}>{" $"}{selectedKey.usage_5h?.toFixed(4) || '0.0000'}</span>
                                <span className="mx-2 surface-muted">/</span>
                                <span className="surface-muted">{" $"}{selectedKey.rate_limit_5h?.toFixed(2) || '0.00'}</span>
                              </div>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            selectedKey.usage_5h >= selectedKey.rate_limit_5h ? 'bg-red-500' :
                            selectedKey.usage_5h >= selectedKey.rate_limit_5h * 0.8 ? 'bg-yellow-500' :
                            'bg-green-500'
                          ])}
                                style={sty({ width: Math.min((selectedKey.usage_5h / selectedKey.rate_limit_5h) * 100, 100) + '%' })}></div>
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
                            value={formData.rate_limit_1d ?? ''}
                            onChange={($event: any) => updateFormData({ rate_limit_1d: Number($event.target.value) })} />
                        </div>
                        {showEditModal && selectedKey && selectedKey.rate_limit_1d > 0 ? <div className="mt-2">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 rounded-lg surface-inset px-3 py-2 text-sm">
                                <span className={cls([
                            'font-medium',
                            selectedKey.usage_1d >= selectedKey.rate_limit_1d ? 'text-red-500' :
                            selectedKey.usage_1d >= selectedKey.rate_limit_1d * 0.8 ? 'text-yellow-500' :
                            'text-gray-900 dark:text-white'
                          ])}>{" $"}{selectedKey.usage_1d?.toFixed(4) || '0.0000'}</span>
                                <span className="mx-2 surface-muted">/</span>
                                <span className="surface-muted">{" $"}{selectedKey.rate_limit_1d?.toFixed(2) || '0.00'}</span>
                              </div>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            selectedKey.usage_1d >= selectedKey.rate_limit_1d ? 'bg-red-500' :
                            selectedKey.usage_1d >= selectedKey.rate_limit_1d * 0.8 ? 'bg-yellow-500' :
                            'bg-green-500'
                          ])}
                                style={sty({ width: Math.min((selectedKey.usage_1d / selectedKey.rate_limit_1d) * 100, 100) + '%' })}></div>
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
                            value={formData.rate_limit_7d ?? ''}
                            onChange={($event: any) => updateFormData({ rate_limit_7d: Number($event.target.value) })} />
                        </div>
                        {showEditModal && selectedKey && selectedKey.rate_limit_7d > 0 ? <div className="mt-2">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 rounded-lg surface-inset px-3 py-2 text-sm">
                                <span className={cls([
                            'font-medium',
                            selectedKey.usage_7d >= selectedKey.rate_limit_7d ? 'text-red-500' :
                            selectedKey.usage_7d >= selectedKey.rate_limit_7d * 0.8 ? 'text-yellow-500' :
                            'text-gray-900 dark:text-white'
                          ])}>{" $"}{selectedKey.usage_7d?.toFixed(4) || '0.0000'}</span>
                                <span className="mx-2 surface-muted">/</span>
                                <span className="surface-muted">{" $"}{selectedKey.rate_limit_7d?.toFixed(2) || '0.00'}</span>
                              </div>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                              <div className={cls([
                            'console-data-mark h-full rounded-full transition-all',
                            selectedKey.usage_7d >= selectedKey.rate_limit_7d ? 'bg-red-500' :
                            selectedKey.usage_7d >= selectedKey.rate_limit_7d * 0.8 ? 'bg-yellow-500' :
                            'bg-green-500'
                          ])}
                                style={sty({ width: Math.min((selectedKey.usage_7d / selectedKey.rate_limit_7d) * 100, 100) + '%' })}></div>
                            </div>
                          </div> : null}
                      </div>
                      {showEditModal && selectedKey && (selectedKey.rate_limit_5h > 0 || selectedKey.rate_limit_1d > 0 || selectedKey.rate_limit_7d > 0) ? <div>
                          <button className="btn btn-secondary text-sm" type="button" onClick={confirmResetRateLimit}>{t('keys.resetRateLimitUsage')}</button>
                        </div> : null}
                    </div> : null}
                </div>
                <div className="modal-section">
                  <div className="flex items-center justify-between">
                    <label className="input-label mb-0">{t('keys.expiration')}</label>
                    <Toggle modelValue={formData.enable_expiration} onChange={(v: any) => updateFormData({ enable_expiration: v })} />
                  </div>
                  {formData.enable_expiration ? <div className="space-y-4 pt-2">
                      <div className="flex flex-wrap gap-2">
                        {['7', '30', '90'].map((days) => (<button className={cls([
                        'rounded-lg px-3 py-1.5 text-sm transition-colors',
                        formData.expiration_preset === days
                          ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:surface-hover'
                      ])}
                            type="button"
                            onClick={() => setExpirationDays(parseInt(days))}
                            key={days}>{showEditModal ? t('keys.extendDays', { days }) : t('keys.expiresInDays', { days })}</button>))}
                        <button className={cls([
                        'rounded-lg px-3 py-1.5 text-sm transition-colors',
                        formData.expiration_preset === 'custom'
                          ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:surface-hover'
                      ])}
                          type="button"
                          onClick={() => updateFormData({ expiration_preset: 'custom' })}>{t('keys.customDate')}</button>
                      </div>
                      <div>
                        <label className="input-label">{t('keys.expirationDate')}</label>
                        <DateTimePicker className="input"
                          aria-label={t('keys.expirationDate')}
                          type="datetime-local"
                          value={formData.expiration_date}
                          onChange={(v: any) => updateFormData({ expiration_date: v })} />
                        <p className="input-hint">{t('keys.expirationDateHint')}</p>
                      </div>
                      {showEditModal && selectedKey?.expires_at ? <div className="text-sm">
                          <span className="surface-muted">{t('keys.currentExpiration')}{": "}</span>
                          <span className="font-medium text-gray-900 dark:text-white">{formatDateTime(selectedKey.expires_at)}</span>
                        </div> : null}
                    </div> : null}
                </div>
              </form>
            </BaseDialog>
      <BulkEditKeysModal show={showBulkEditModal}
              selectedKeys={selectedApiKeys}
              groups={groups}
              quotedGroups={quotedGroups}
              quotesLoading={quotesLoading}
              quotesFailed={quotesFailed}
              onRetryQuotes={refreshQuotes}
              onClose={() => update({ showBulkEditModal: false })}
              onUpdated={handleBulkUpdated} />
      <ConfirmDialog open={showDeleteDialog}
              title={t('keys.deleteKey')}
              message={t('keys.deleteConfirmMessage', { name: selectedKey?.name })}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={handleDelete}
              onClose={() => update({ showDeleteDialog: false })} />
      <ConfirmDialog open={showResetQuotaDialog}
              title={t('keys.resetQuotaTitle')}
              message={t('keys.resetQuotaConfirmMessage', { name: selectedKey?.name, used: selectedKey?.quota_used?.toFixed(4) })}
              confirmText={t('keys.reset')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={resetQuotaUsed}
              onClose={() => update({ showResetQuotaDialog: false })} />
      <ConfirmDialog open={showResetRateLimitDialog}
              title={t('keys.resetRateLimitTitle')}
              message={t('keys.resetRateLimitConfirmMessage', { name: selectedKey?.name })}
              confirmText={t('keys.reset')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={resetRateLimitUsage}
              onClose={() => update({ showResetRateLimitDialog: false })} />
      <UseKeyModal show={showUseKeyModal}
              aggregateKeyId={selectedKey?.group_binding_mode === 'all' || selectedKey?.group_binding_mode === 'custom' ? selectedKey.id : undefined}
              apiKey={selectedKey?.key || ''}
              baseUrl={publicSettings?.api_base_url || ''}
              platform={selectedKey?.group?.platform || null}
              groupId={selectedKey?.group_id || null}
              conversionEnabled={selectedKey?.conversion_enabled || false}
              defaultClient={selectedKey?.default_client || ''}
              defaultEndpoint={selectedKey?.default_endpoint || ''}
              claudeCodeOnly={selectedKey?.group?.claude_code_only || false}
              allowMessagesDispatch={selectedKey?.group?.allow_messages_dispatch || false}
              onClose={closeUseKeyModal} />
      <KeyTestModal show={showTestModal}
              apiKey={selectedTestKey}
              baseUrl={publicSettings?.api_base_url || ''}
              onClose={closeTestModal} />
      <BaseDialog open={pendingCcsRow !== null}
              title={t(selectingCodexTransport ? 'keys.ccsClientSelect.transportTitle' : 'keys.ccsClientSelect.title')}
              width="narrow"
              onClose={closeCcsClientSelect}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={closeCcsClientSelect}>{t('common.cancel')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                {!selectingCodexTransport ? <p className="text-sm surface-muted">{t('keys.ccsClientSelect.description')}</p> : null}
                <div className="grid grid-cols-2 gap-3">
                  {ccsClientOptions.map((option) => (<button className="surface-subcard flex flex-col items-center gap-2 p-4 transition-all hover:border-primary-500 hover:bg-primary-50/25 dark:hover:bg-primary-900/20"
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
      <Portal>{groupSelectorKeyId !== null && dropdownPosition ? <div className="animate-in fade-in slide-in-from-top-2 fixed z-[100000020] w-max max-w-[calc(100vw-16px)] overflow-hidden rounded-xl border border-[var(--surface-edge)] shadow-lg duration-200 sm:min-w-[380px] surface-panel"
                  data-test="key-inline-group-selector"
                  style={sty("pointer-events: auto !important;", {
                top: dropdownPosition.top !== undefined ? dropdownPosition.top + 'px' : undefined,
                bottom: dropdownPosition.bottom !== undefined ? dropdownPosition.bottom + 'px' : undefined,
                left: dropdownPosition.left + 'px'
              })}
                  ref={dropdownRef}>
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
                        value={groupSearchQuery ?? ''}
                        onChange={($event: any) => update({ groupSearchQuery: $event.target.value })} />
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto p-1.5">
                    {filteredGroupOptions.map((option) => (<button className={cls([
                    'flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm transition-colors',
                    'border-b border-[var(--surface-edge)] last:border-0',
                    selectedKeyForGroup?.group_id === option.value ||
                    (!selectedKeyForGroup?.group_id && option.value === null)
                      ? 'bg-primary-50/[0.15] dark:bg-primary-900/20'
                      : 'hover:surface-hover dark:hover:surface-hover'
                  ])}
                        onClick={() => changeGroup(selectedKeyForGroup!, option.value)}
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
                          selected={selectedKeyForGroup?.group_id === option.value ||
                      (!selectedKeyForGroup?.group_id && option.value === null)}
                          rates={<Fragment><GroupRateSummary group={quoteFor(option.value)} loading={quotesLoading} failed={quotesFailed} compact /></Fragment>} />
                      </button>))}
                    {filteredGroupOptions.length === 0 ? <div className="py-4 text-center text-sm surface-muted">{t('keys.noGroupFound')}</div> : null}
                    {quotesFailed ? <button className="btn btn-secondary btn-sm m-2"
                        type="button"
                        onClick={event => { event.stopPropagation(); refreshQuotes() }}>{t('billingRates.retry')}</button> : null}
                  </div>
                </div> : null}</Portal>
    </>
  )
}
