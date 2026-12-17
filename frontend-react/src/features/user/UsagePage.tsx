/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/user/UsageView.vue
import { useSetup, ref, reactive, computed, onMounted, onUnmounted, useI18n, cls, sty, vFor } from '@/lib/vueCompat'
import './usagePage.css'
import { Fragment } from 'react'
import { Portal } from '@/components/common/overlay'
import { useLocaleRefresh } from '@/lib/vueLocaleRefresh'
import { firstByteMs, strictFirstTokenMs, averageTps, tpsNote } from '@/utils/usageTiming'
import { useRoute, useRouter } from '@/lib/vueCompatServices'
import { useAppStore } from '@/lib/vueCompatServices'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import { keysAPI, usageAPI, userGroupsAPI } from '@/api'
import { getPersistedPageSize } from '@/composables/usePersistedPageSize'
import { formatReasoningEffort } from '@/utils/format'
import { getBillingModeLabel, getDisplayBillingMode as resolveDisplayBillingMode } from '@/utils/billingMode'
import { resolveUsageRequestType, requestTypeToLegacyStream } from '@/utils/usageRequestType'
import type {
  ApiKey,
  Group,
  UsageLog,
  UsageQueryParams,
  UserErrorRequest,
} from '@/types'
import type { DataColumn } from '@/components/common/DataTable'
import { useColumnPreferenceKey } from '@/lib/vueCompatServices'
import { useAnchoredDropdown } from '@/lib/vueCompatServices'
import { useUsageSnapshot } from '@/lib/vueUsageSnapshot'
import { COMMON_ERROR_STATUS_CODES } from '@/utils/errorBadges'
import { IpGeoBatchToolbar } from '@/components/common/IpGeoBatchToolbar'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { Select, type SelectOption } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { UsageTable } from '@/components/admin/usage/UsageTable'
import { Pagination } from '@/components/common/Pagination'
import UserErrorRequestsTable from '@/components/user/UserErrorRequestsTable'

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) {
  let fn = __refCache.get(refObj)
  if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) }
  return fn
}

export default function UsageView({ className }: { className?: string } = {}) {
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()
    const route = useRoute()
    const router = useRouter()
    const appStore = useAppStore()

    const usageLogs = ref<UsageLog[]>([])
    const loading = ref(false)
    const exporting = ref(false)
    const showAdvancedFilters = ref(false)
    const errorRows = ref<UserErrorRequest[]>([])
    const errorLoading = ref(false)
    const errorPage = ref(1)
    const errorPageSize = ref(20)
    const errorSortBy = ref('created_at')
    const errorSortOrder = ref<'asc' | 'desc'>('desc')
    const errorTotal = ref(0)
    const errorFilter = ref<{ model: string | null; category: string; api_key_id: number | null; status_code: number | null }>({
      model: '',
      category: '',
      api_key_id: null,
      status_code: null,
    })

    const errorKeyOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('usage.errors.allKeys') },
      ...apiKeys.value.map((k) => ({ value: k.id, label: k.name })),
    ])

    // 模型候选取自当前已加载错误中出现过的模型；creatable 允许输入任意片段做后端模糊。
    const errorModelOptions = computed<SelectOption[]>(() => {
      const seen = new Set<string>()
      const opts: SelectOption[] = []
      for (const r of errorRows.value) {
        if (r.model && !seen.has(r.model)) {
          seen.add(r.model)
          opts.push({ value: r.model, label: r.model })
        }
      }
      return opts
    })

    const errorCategoryCodes = ['auth', 'rate_limit', 'quota', 'invalid_request', 'service_unavailable', 'upstream', 'internal', 'cyber', 'security_audit']

    const errorCategoryOptions = computed<SelectOption[]>(() => [
      { value: '', label: t('usage.errors.allCategories') },
      ...errorCategoryCodes.map((c) => ({ value: c, label: t('usage.errors.categories.' + c) })),
    ])

    // 状态码候选用固定常用列表(与管理端 UsageFilters 共用常量),不受当前页数据限制:
    // 后端 status_code 过滤对全量生效,若只列当前页出现过的码,用户就选不到仅在后续页的码。
    const errorStatusOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('usage.errors.allStatuses') },
      ...COMMON_ERROR_STATUS_CODES.map((c) => ({ value: c, label: String(c) })),
    ])

    const applyErrorFilters = () => {
      errorPage.value = 1
      void loadErrors()
    }

    let abortController: AbortController | null = null
    let errorReqSeq = 0
    const formatLocalDate = (date: Date): string =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

    const getLast24HoursRangeDates = () => {
      const end = new Date()
      const start = new Date(end.getTime() - 24 * 60 * 60 * 1000)
      return { start: formatLocalDate(start), end: formatLocalDate(end) }
    }

    const defaultRange = getLast24HoursRangeDates()
    const startDate = ref(defaultRange.start)
    const endDate = ref(defaultRange.end)
    const activeTab = ref<'usage' | 'errors'>('usage')
    function selectRecordTab(tab: 'usage') {
      activeTab.value = tab
    }
    const errorViewEnabled = computed(() => appStore.cachedPublicSettings?.allow_user_view_error_requests ?? false)

    const filters = ref<UsageQueryParams>({
      start_date: startDate.value,
      end_date: endDate.value,
      request_type: undefined,
      native_compaction_v2: null,
      billing_type: null,
      billing_mode: null,
    })

    const pagination = reactive({
      page: 1,
      page_size: getPersistedPageSize(),
      total: 0,
    })
    const sortState = reactive({
      sort_by: 'created_at',
      sort_order: 'desc' as 'asc' | 'desc',
    })

    const requestTypeOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('admin.usage.allTypes') },
      { value: 'ws_v2', label: t('usage.ws') },
      { value: 'live', label: t('usage.live') },
      { value: 'stream', label: t('usage.stream') },
      { value: 'sync', label: t('usage.sync') },
    ])
    const compactionOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('usage.allCompactionTypes') },
      { value: true, label: t('usage.compactionOnly') },
    ])
    // 订阅功能关闭后只剩余额计费，「计费类型」筛选（余额/订阅）失去意义，整块隐藏。
    const subscriptionFeatureEnabled = computed(() => resolveFeatureFlag(appStore.cachedPublicSettings, FeatureFlags.subscription))
    const billingTypeOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('admin.usage.allBillingTypes') },
      { value: 0, label: t('admin.usage.billingTypeBalance') },
      { value: 1, label: t('admin.usage.billingTypeSubscription') },
    ])
    const billingModeOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('admin.usage.allBillingModes') },
      { value: 'token', label: t('admin.usage.billingModeToken') },
      { value: 'per_request', label: t('admin.usage.billingModePerRequest') },
      { value: 'image', label: t('admin.usage.billingModeImage') },
      { value: 'video', label: t('admin.usage.billingModeVideo') },
    ])

    const apiKeys = ref<ApiKey[]>([])
    const groups = ref<Group[]>([])
    const modelOptionValues = ref<string[]>([])

    const apiKeyOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('usage.allApiKeys') },
      ...apiKeys.value.map((key) => ({ value: key.id, label: key.name })),
    ])
    const groupOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('admin.usage.allGroups') },
      ...groups.value.map((group) => ({ value: group.id, label: group.name })),
    ])
    const modelOptions = computed<SelectOption[]>(() => [
      { value: null, label: t('admin.usage.allModels') },
      ...modelOptionValues.value.map((model) => ({ value: model, label: model })),
    ])

    const normalizedFilters = computed<UsageQueryParams>(() => {
      const requestType = filters.value.request_type
      const legacyStream = requestType ? requestTypeToLegacyStream(requestType) : filters.value.stream
      return {
        ...filters.value,
        start_date: startDate.value,
        end_date: endDate.value,
        stream: legacyStream === null ? undefined : legacyStream,
      }
    })

    const historySnapshot = useUsageSnapshot()
    const buildUsageListParams = (page: number, pageSize: number): UsageQueryParams => ({
      page,
      page_size: pageSize,
      ...normalizedFilters.value,
      snapshot_max_id: historySnapshot.forFilters(normalizedFilters.value),
      sort_by: sortState.sort_by,
      sort_order: sortState.sort_order,
    })

    const loadLogs = async () => {
      abortController?.abort()
      const controller = new AbortController()
      abortController = controller
      loading.value = true
      try {
        const res = await usageAPI.query(buildUsageListParams(pagination.page, pagination.page_size), {
          signal: controller.signal,
        })
        if (!controller.signal.aborted) {
          usageLogs.value = res.items
          refreshModelOptions(res.items)
          historySnapshot.accept(res, pagination.page === 1 && sortState.sort_by === 'created_at' && sortState.sort_order === 'desc')
          pagination.total = res.total
        }
      } catch (error: any) {
        if (error?.name !== 'AbortError' && error?.code !== 'ERR_CANCELED') {
          appStore.showError(t('usage.failedToLoad'))
        }
      } finally {
        if (abortController === controller) loading.value = false
      }
    }

    // Use loaded records for suggestions; custom model names remain searchable.
    const refreshModelOptions = (models: Pick<UsageLog, 'model'>[]) => {
      const current = filters.value.model
      const set = new Set(modelOptionValues.value)
      models.forEach((item) => {
        if (item.model) set.add(item.model)
      })
      if (current) set.add(current)
      modelOptionValues.value = Array.from(set).sort()
    }

    const applyFilters = () => {
      pagination.page = 1
      void loadLogs()
      resetErrorRows()
    }

    const refreshData = async () => {
      historySnapshot.reset()
      await Promise.all([loadLogs(), ...(activeTab.value === 'errors' ? [loadErrors()] : [])])
    }

    const activeAdvancedCount = computed(() => {
      let count = 0
      if (filters.value.native_compaction_v2 != null) count++
      if (subscriptionFeatureEnabled.value && filters.value.billing_type != null) count++
      if (filters.value.billing_mode != null) count++
      return count
    })

    const resetFilters = () => {
      const range = getLast24HoursRangeDates()
      startDate.value = range.start
      endDate.value = range.end
      filters.value = {
        start_date: range.start,
        end_date: range.end,
        request_type: undefined,
        native_compaction_v2: null,
        billing_type: null,
        billing_mode: null,
      }
      applyFilters()
      if (activeTab.value === 'errors') {
        errorFilter.value = { model: '', category: '', api_key_id: null, status_code: null }
        applyErrorFilters()
      }
    }

    const onDateRangeChange = (range: { startDate: string; endDate: string; preset: string | null }) => {
      startDate.value = range.startDate
      endDate.value = range.endDate
      filters.value.start_date = range.startDate
      filters.value.end_date = range.endDate
      applyFilters()
    }

    const handlePageChange = (page: number) => {
      pagination.page = page
      void loadLogs()
    }

    const handlePageSizeChange = (pageSize: number) => {
      pagination.page_size = pageSize
      pagination.page = 1
      void loadLogs()
    }

    const handleSort = (key: string, order: 'asc' | 'desc') => {
      sortState.sort_by = key
      sortState.sort_order = order
      pagination.page = 1
      void loadLogs()
    }

    const handleIpGeoBatchFailed = () => {
      appStore.showError(t('usage.ipGeo.batchFailed'))
    }

    const getRequestTypeExportText = (log: UsageLog): string => {
      const requestType = resolveUsageRequestType(log)
      if (requestType === 'cyber') return 'Cyber'
      if (requestType === 'live') return 'Live'
      if (requestType === 'ws_v2') return 'WS'
      if (requestType === 'stream') return 'Stream'
      if (requestType === 'sync') return 'Sync'
      return 'Unknown'
    }

    const getDisplayBillingMode = (
      row: Pick<UsageLog, 'billing_mode' | 'image_count'> | null | undefined
    ): string | null | undefined => resolveDisplayBillingMode(row)

    const escapeCSVValue = (value: unknown): string => {
      if (value == null) return ''
      const str = String(value)
      const escaped = str.replace(/"/g, '""')
      if (/^[=+\-@\t\r]/.test(str)) return `"'${escaped}"`
      if (/[,"\n\r]/.test(str)) return `"${escaped}"`
      return str
    }

    const formatTpsNote = (log: UsageLog): string => {
      const reason = tpsNote(log)
      return reason ? t(reason) : ''
    }

    const EXPORT_PAGE_SIZE = 1000
    const EXPORT_RATE_LIMIT_MAX_RETRIES = 3
    const EXPORT_RATE_LIMIT_MAX_WAIT_SECONDS = 60

    // 导出逐页请求计入按用户的重查询限流；429 时按 Retry-After 等待后重试同一页。
    const queryExportPage = async (params: UsageQueryParams) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await usageAPI.query(params)
        } catch (error: any) {
          if (error?.status !== 429 || attempt >= EXPORT_RATE_LIMIT_MAX_RETRIES) throw error
          const waitSeconds = Math.min(
            Math.max(error.retry_after_seconds ?? EXPORT_RATE_LIMIT_MAX_WAIT_SECONDS, 1),
            EXPORT_RATE_LIMIT_MAX_WAIT_SECONDS
          )
          appStore.showInfo(t('usage.exportRateLimited', { seconds: waitSeconds }))
          await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000))
        }
      }
    }

    const exportToCSV = async () => {
      if (pagination.total === 0) {
        appStore.showWarning(t('usage.noDataToExport'))
        return
      }
      exporting.value = true
      appStore.showInfo(t('usage.preparingExport'))
      try {
        const allLogs: UsageLog[] = []
        const exportParams = buildUsageListParams(1, EXPORT_PAGE_SIZE)
        const totalPages = Math.ceil(pagination.total / EXPORT_PAGE_SIZE)
        for (let page = 1; page <= totalPages; page++) {
          const response = await queryExportPage({ ...exportParams, page })
          if (page === 1 && response.snapshot_max_id != null) exportParams.snapshot_max_id = response.snapshot_max_id
          allLogs.push(...response.items)
        }
        if (allLogs.length === 0) {
          appStore.showWarning(t('usage.noDataToExport'))
          return
        }
        const headers = [
          'Time',
          'API Key Name',
          'Model',
          'Reasoning Effort',
          'Inbound Endpoint',
          'IP Address',
          'Type',
          'Billing Mode',
          'Input Tokens',
          'Output Tokens',
          'Cache Read Tokens',
          'Cache Creation Tokens',
          'Rate Multiplier',
          'Billed Cost',
          'Original Cost',
        'First Byte (ms)',
          'First Token (ms)',
          'First Output (ms)',
          'First Output Kind',
          'Duration (ms)',
          'Average TPS',
          'Average TPS note',
        ]
        const rows = allLogs.map((log) => [
          log.created_at,
          log.api_key?.name || '',
          log.model,
          formatReasoningEffort(log.reasoning_effort),
          log.inbound_endpoint || '',
          log.ip_address || '',
          getRequestTypeExportText(log),
          getBillingModeLabel(getDisplayBillingMode(log), t),
          log.input_tokens,
          log.output_tokens,
          log.cache_read_tokens,
          log.cache_creation_tokens,
          log.rate_multiplier,
          log.actual_cost.toFixed(8),
          log.total_cost.toFixed(8),
          firstByteMs(log) ?? '', strictFirstTokenMs(log) ?? '',
          log.first_output_ms ?? '',
          log.first_output_kind ?? '',
          log.duration_ms ?? '',
          averageTps(log) ?? '',
          formatTpsNote(log),
        ].map(escapeCSVValue))
        const csvContent = [
          headers.map(escapeCSVValue).join(','),
          ...rows.map((row) => row.join(',')),
        ].join('\n')
        const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' })
        const url = window.URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `usage_${exportParams.start_date}_to_${exportParams.end_date}.csv`
        link.click()
        window.URL.revokeObjectURL(url)
        appStore.showSuccess(t('usage.exportSuccess'))
      } catch (error) {
        console.error('CSV Export failed:', error)
        appStore.showError(t('usage.exportFailed'))
      } finally {
        exporting.value = false
      }
    }

    const ALWAYS_VISIBLE = ['created_at']
    const DEFAULT_HIDDEN_COLUMNS = ['user_agent']
    const HIDDEN_COLUMNS_KEY = useColumnPreferenceKey('user-usage-restored-v2-hidden-columns')

    const allColumns = computed<Array<DataColumn<UsageLog> & { label: string }>>(() => [
      { key: 'api_key', label: t('usage.apiKeyFilter'), sortable: false },
      { key: 'model', label: t('usage.model'), sortable: true },
      { key: 'endpoint', label: t('usage.endpoint'), sortable: false },
      { key: 'ip_address', label: 'IP', sortable: false },
      { key: 'group', label: t('admin.usage.group'), sortable: false },
      { key: 'stream', label: t('usage.type'), sortable: false },
      { key: 'billing_mode', label: t('admin.usage.billingMode'), sortable: false },
      { key: 'tokens', label: t('usage.tokens'), sortable: false },
      { key: 'cost', label: t('usage.cost'), sortable: false },
      { key: 'latency', label: t('usage.latency'), sortable: false },
      { key: 'created_at', label: t('usage.time'), sortable: true },
      { key: 'user_agent', label: t('usage.userAgent'), sortable: false },
    ])

    const hiddenColumns = reactive<Set<string>>(new Set())
    const toggleableColumns = computed(() => allColumns.value.filter((col) => !ALWAYS_VISIBLE.includes(col.key)))
    const visibleColumns = computed(() =>
      allColumns.value.filter((col) => ALWAYS_VISIBLE.includes(col.key) || !hiddenColumns.has(col.key))
    )
    const isColumnVisible = (key: string) => !hiddenColumns.has(key)
    const toggleColumn = (key: string) => {
      if (hiddenColumns.has(key)) hiddenColumns.delete(key)
      else hiddenColumns.add(key)
      try { localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...hiddenColumns])) } catch { /* storage unavailable */ }
    }
    const loadSavedColumns = () => {
      try {
        const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY)
        const values = saved ? JSON.parse(saved) as string[] : DEFAULT_HIDDEN_COLUMNS
        if (!Array.isArray(values)) throw new Error('Invalid column preferences')
        values.filter(key => allColumns.value.some(col => col.key === key)).forEach((key) => hiddenColumns.add(key))
      } catch {
        DEFAULT_HIDDEN_COLUMNS.forEach((key) => hiddenColumns.add(key))
      }
    }

    // 错误请求 tab 独立列设置(机制同用量列设置,存储互不影响)
    const ERR_ALWAYS_VISIBLE = ['status', 'created_at']
    const ERR_DEFAULT_HIDDEN_COLUMNS = ['user_agent', 'endpoint', 'client_ip', 'group', 'type', 'platform']
    const ERR_HIDDEN_COLUMNS_KEY = useColumnPreferenceKey('user-usage-error-hidden-columns')

    // key 须与 UserErrorRequestsTable 的 allColumns 一致
    const errAllColumns = computed<DataColumn<UserErrorRequest>[]>(() => [
      { key: 'key_name', label: t('usage.errors.keyName') },
      { key: 'model', label: t('usage.errors.model') },
      { key: 'endpoint', label: t('usage.errors.endpoint') },
      { key: 'client_ip', label: 'IP' },
      { key: 'group', label: t('admin.usage.group') },
      { key: 'type', label: t('usage.type') },
      { key: 'platform', label: t('usage.errors.platform') },
      { key: 'category', label: t('usage.errors.category') },
      { key: 'status', label: t('usage.errors.status') },
      { key: 'message', label: t('usage.errors.message') },
      { key: 'created_at', label: t('usage.errors.time') },
      { key: 'user_agent', label: t('usage.userAgent') },
    ])

    const errHiddenColumns = reactive<Set<string>>(new Set())
    function restoreRecommendedColumns() {
      const errors = activeTab.value === 'errors'
      const hidden = errors ? errHiddenColumns : hiddenColumns
      hidden.clear()
      ;(errors ? ERR_DEFAULT_HIDDEN_COLUMNS : DEFAULT_HIDDEN_COLUMNS).forEach(key => hidden.add(key))
      try { localStorage.setItem(errors ? ERR_HIDDEN_COLUMNS_KEY : HIDDEN_COLUMNS_KEY, JSON.stringify([...hidden])) } catch { /* storage unavailable */ }
    }
    const errToggleableColumns = computed(() =>
      errAllColumns.value.filter((col) => !ERR_ALWAYS_VISIBLE.includes(col.key))
    )
    const errVisibleColumnKeys = computed(() =>
      errAllColumns.value
        .filter((col) => ERR_ALWAYS_VISIBLE.includes(col.key) || !errHiddenColumns.has(col.key))
        .map((col) => col.key)
    )
    const isErrColumnVisible = (key: string) => !errHiddenColumns.has(key)
    const toggleErrColumn = (key: string) => {
      if (errHiddenColumns.has(key)) errHiddenColumns.delete(key)
      else errHiddenColumns.add(key)
      localStorage.setItem(ERR_HIDDEN_COLUMNS_KEY, JSON.stringify([...errHiddenColumns]))
    }
    const loadSavedErrColumns = () => {
      try {
        const saved = localStorage.getItem(ERR_HIDDEN_COLUMNS_KEY)
        const values = saved ? (JSON.parse(saved) as string[]) : ERR_DEFAULT_HIDDEN_COLUMNS
        values.forEach((key) => errHiddenColumns.add(key))
      } catch {
        ERR_DEFAULT_HIDDEN_COLUMNS.forEach((key) => errHiddenColumns.add(key))
      }
    }

    // 列设置下拉按当前 tab 分发
    const currentToggleableColumns = computed(() =>
      (activeTab.value === 'errors' ? errToggleableColumns.value : toggleableColumns.value) as Array<{ key: string; label: string }>
    )
    const isCurrentColumnVisible = (key: string) =>
      activeTab.value === 'errors' ? isErrColumnVisible(key) : isColumnVisible(key)
    const toggleCurrentColumn = (key: string) => {
      if (activeTab.value === 'errors') toggleErrColumn(key)
      else toggleColumn(key)
    }

    const showColumnDropdown = ref(false)
    const columnDropdownRef = ref<HTMLElement | null>(null)
    const columnDropdownStyle = useAnchoredDropdown(columnDropdownRef, () => showColumnDropdown.value)
    const handleColumnClickOutside = (event: MouseEvent) => {
      if (columnDropdownRef.value && !columnDropdownRef.value.contains(event.target as HTMLElement)) {
        showColumnDropdown.value = false
      }
    }

    const loadApiKeys = async () => {
      const firstPage = await keysAPI.list(1, 100)
      const keys = [...firstPage.items]
      for (let page = 2; page <= firstPage.pages && keys.length > 0; page++) {
        const response = await keysAPI.list(page, 100)
        if (response.items.length === 0) break
        keys.push(...response.items)
      }
      return keys
    }

    let filterRequest = 0
    const loadFilterOptions = async () => {
      const request = ++filterRequest
      try {
        const [keys, availableGroups] = await Promise.all([
          loadApiKeys(),
          userGroupsAPI.getAvailable(),
        ])
        if (request !== filterRequest) return
        apiKeys.value = keys
        groups.value = availableGroups
      } catch (error) {
        console.error('Failed to load usage filter options:', error)
      }
    }

    const resetErrorRows = () => {
      errorPage.value = 1
      if (activeTab.value === 'errors') {
        void loadErrors()
      } else {
        ++errorReqSeq
        errorLoading.value = false
        errorRows.value = []
        errorTotal.value = 0
      }
    }

    const loadErrors = async () => {
      const seq = ++errorReqSeq
      errorLoading.value = true
      try {
        const resp = await usageAPI.listMyErrorRequests({
          page: errorPage.value,
          page_size: errorPageSize.value,
          start_date: startDate.value,
          end_date: endDate.value,
          model: (errorFilter.value.model ?? '').trim() || undefined,
          category: errorFilter.value.category || undefined,
          api_key_id: errorFilter.value.api_key_id ?? undefined,
          status_code: errorFilter.value.status_code ?? undefined,
          sort_by: errorSortBy.value,
          sort_order: errorSortOrder.value,
        })
        if (seq !== errorReqSeq) return
        errorRows.value = resp.items
        errorTotal.value = resp.total
      } catch (error) {
        if (seq !== errorReqSeq) return
        errorRows.value = []
        errorTotal.value = 0
        console.error('[UsageView] loadErrors failed:', error)
        appStore.showError(t('usage.errors.failedToLoad'))
      } finally {
        if (seq === errorReqSeq) errorLoading.value = false
      }
    }

    const onErrorSort = (sortBy: string, sortOrder: 'asc' | 'desc') => {
      errorSortBy.value = sortBy
      errorSortOrder.value = sortOrder
      errorPage.value = 1
      void loadErrors()
    }

    const onErrorPage = (page: number) => {
      errorPage.value = page
      void loadErrors()
    }

    const onErrorPageSize = (pageSize: number) => {
      errorPageSize.value = pageSize
      errorPage.value = 1
      void loadErrors()
    }

    const switchToErrors = () => {
      activeTab.value = 'errors'
      if (errorRows.value.length === 0) void loadErrors()
    }

    onMounted(() => {
      if (route.query.record != null) { const { record: _record, ...query } = route.query; void router.replace({ path: route.path, query, hash: route.hash }) }
      loadSavedColumns()
      loadSavedErrColumns()
      document.addEventListener('click', handleColumnClickOutside)
      void loadFilterOptions()
      refreshData()
    })

    onUnmounted(() => {
      ++errorReqSeq
      abortController?.abort()
      document.removeEventListener('click', handleColumnClickOutside)
    })

    useLocaleRefresh(() => Promise.all([loadLogs(), loadFilterOptions()]))


    return { t, selectRecordTab, switchToErrors, handleIpGeoBatchFailed, isColumnVisible, onDateRangeChange, applyErrorFilters, applyFilters, refreshData, resetFilters, toggleCurrentColumn, isCurrentColumnVisible, restoreRecommendedColumns, exportToCSV, handleSort, pagination, handlePageChange, handlePageSizeChange, onErrorSort, onErrorPage, onErrorPageSize, activeTab, errorViewEnabled, errorRows, usageLogs, startDate, endDate, errorKeyOptions, errorFilter, errorModelOptions, errorCategoryOptions, errorStatusOptions, apiKeyOptions, filters, modelOptions, groupOptions, requestTypeOptions, showAdvancedFilters, activeAdvancedCount, errorLoading, loading, columnDropdownRef, showColumnDropdown, columnDropdownStyle, currentToggleableColumns, exporting, compactionOptions, billingTypeOptions, subscriptionFeatureEnabled, billingModeOptions, visibleColumns, errorTotal, errorPage, errorPageSize, errVisibleColumnKeys }
  })
  const { t, selectRecordTab, switchToErrors, handleIpGeoBatchFailed, isColumnVisible, onDateRangeChange, applyErrorFilters, applyFilters, refreshData, resetFilters, toggleCurrentColumn, isCurrentColumnVisible, restoreRecommendedColumns, exportToCSV, handleSort, pagination, handlePageChange, handlePageSizeChange, onErrorSort, onErrorPage, onErrorPageSize, activeTab, errorViewEnabled, errorRows, usageLogs, startDate, endDate, errorKeyOptions, errorFilter, errorModelOptions, errorCategoryOptions, errorStatusOptions, apiKeyOptions, filters, modelOptions, groupOptions, requestTypeOptions, showAdvancedFilters, activeAdvancedCount, errorLoading, loading, columnDropdownRef, showColumnDropdown, columnDropdownStyle, currentToggleableColumns, exporting, compactionOptions, billingTypeOptions, subscriptionFeatureEnabled, billingModeOptions, visibleColumns, errorTotal, errorPage, errorPageSize, errVisibleColumnKeys } = $s
  return (
    <>
      <div className={cls("workspace-page usage-workspace", className)}>
              <section className="workspace-body usage-records-workspace" data-testid="usage-records-panel">
                <div className="card workspace-fixed overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--surface-edge)] pr-3 sm:pr-4">
                    <div className="usage-detail-tabs card-tabs workspace-fixed" role="tablist" aria-label={t('usage.tabs.usage')}>
                      <button className="card-tab"
                        type="button"
                        role="tab"
                        aria-selected={activeTab.value === 'usage'}
                        onClick={() => selectRecordTab('usage')}>{t('usage.tabs.usage')}</button>
                      {errorViewEnabled.value ? <button className="card-tab" type="button" role="tab" aria-selected={activeTab.value === 'errors'} onClick={switchToErrors}>{t('usage.tabs.errors')}</button> : null}
                    </div>
                    <div className="usage-date flex min-w-0 flex-wrap items-center justify-end gap-2 py-2 pl-3 sm:pl-0 max-lg:w-full"
                      data-testid="usage-date-range">
                      {activeTab.value === 'errors' || isColumnVisible('ip_address') ? <IpGeoBatchToolbar inline
                          showWhenEmpty={activeTab.value === 'usage'}
                          ips={activeTab.value === 'errors' ? errorRows.value.map(row => row.client_ip) : usageLogs.value.map(row => row.ip_address)}
                          onFailed={handleIpGeoBatchFailed}
                          key={activeTab.value} /> : null}
                      <div className="filter-pair">
                        <span className="text-sm font-medium surface-muted">{t('admin.dashboard.timeRange')}:</span>
                        <DateRangePicker startDate={startDate.value} endDate={endDate.value} onChange={onDateRangeChange} />
                      </div>
                    </div>
                  </div>
                  <div className="usage-workspace-filters workspace-fixed p-3 sm:px-4">
                    <div className="usage-filter-layout flex flex-wrap items-end justify-between gap-2.5">
                      {activeTab.value === 'errors' ? <div className="usage-filter-fields filter-bar flex-1">
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.keyName')}</label>
                            <Select options={errorKeyOptions.value}
                              value={errorFilter.value.api_key_id}
                              onChange={(v: any) => { errorFilter.value.api_key_id = v; applyErrorFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.model')}</label>
                            <Select options={errorModelOptions.value}
                              searchable
                              creatable
                              clearable
                              placeholder={t('usage.errors.modelPlaceholder')}
                              value={errorFilter.value.model}
                              onChange={(v: any) => { errorFilter.value.model = v; applyErrorFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.category')}</label>
                            <Select options={errorCategoryOptions.value}
                              value={errorFilter.value.category}
                              onChange={(v: any) => { errorFilter.value.category = v; applyErrorFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.status')}</label>
                            <Select options={errorStatusOptions.value}
                              value={errorFilter.value.status_code}
                              onChange={(v: any) => { errorFilter.value.status_code = v; applyErrorFilters() }} />
                          </div>
                        </div> : <div className="usage-filter-fields filter-bar flex-1 items-end" data-testid="usage-primary-filters">
                          <div className="filter-field">
                            <label className="input-label">{t('usage.apiKeyFilter')}</label>
                            <Select options={apiKeyOptions.value}
                              value={filters.value.api_key_id}
                              onChange={(v: any) => { filters.value.api_key_id = v; applyFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.model')}</label>
                            <Select options={modelOptions.value}
                              searchable
                              creatable
                              clearable
                              value={filters.value.model}
                              onChange={(v: any) => { filters.value.model = v; applyFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('admin.usage.group')}</label>
                            <Select options={groupOptions.value}
                              searchable
                              value={filters.value.group_id}
                              onChange={(v: any) => { filters.value.group_id = v; applyFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.type')}</label>
                            <Select options={requestTypeOptions.value}
                              value={filters.value.request_type}
                              onChange={(v: any) => { filters.value.request_type = v; applyFilters() }} />
                          </div>
                          <button className="btn btn-secondary h-[var(--control-height)] gap-1.5 whitespace-nowrap"
                            type="button"
                            data-testid="usage-advanced-toggle"
                            aria-expanded={showAdvancedFilters.value}
                            onClick={() => showAdvancedFilters.value = !showAdvancedFilters.value}>
                            <span>{showAdvancedFilters.value ? t('admin.usage.fewerFilters') : t('admin.usage.moreFilters')}</span>
                            {activeAdvancedCount.value > 0 && !showAdvancedFilters.value ? <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-md bg-primary-500/15 px-1 text-[11px] font-semibold tabular-nums text-primary-600 dark:text-primary-400"
                                data-testid="usage-advanced-count">{activeAdvancedCount.value}</span> : null}
                            <Icon className={cls(['transition-transform', showAdvancedFilters.value ? 'rotate-180' : ''])} name="chevronDown" size="sm" />
                          </button>
                        </div>}
                      <div className="usage-filter-actions flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto lg:ml-auto lg:flex-nowrap">
                        <button className="btn btn-secondary h-[var(--control-height)]"
                          type="button"
                          onClick={refreshData}
                          disabled={activeTab.value === 'errors' ? errorLoading.value : loading.value}>{t('common.refresh')}</button>
                        <button className="btn btn-secondary h-[var(--control-height)]" type="button" onClick={resetFilters}>{t('common.reset')}</button>
                        <div className="relative" ref={__refSetter(columnDropdownRef)}>
                          <button className="btn btn-secondary h-[var(--control-height)] px-2 md:px-3"
                            type="button"
                            data-testid="usage-column-settings"
                            onClick={() => showColumnDropdown.value = !showColumnDropdown.value}
                            onKeyDown={($event: any) => { if ($event.key !== "Escape") return; $event.stopPropagation(); $event.preventDefault(); showColumnDropdown.value = false }}
                            title={t('admin.users.columnSettings')}>
                            <Icon name="grid" size="sm" />
                            <span className="hidden md:inline">{t('admin.users.columnSettings')}</span>
                          </button>
                          <Portal><Fragment>{showColumnDropdown.value ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel"
                                  data-testid="usage-column-menu"
                                  onClick={($event: any) => { $event.stopPropagation() }}
                                  onKeyDown={($event: any) => { if ($event.key !== "Escape") return; $event.stopPropagation(); $event.preventDefault(); showColumnDropdown.value = false }}
                                  style={sty(columnDropdownStyle.value)}>
                                  {vFor(currentToggleableColumns.value, (col) => (<button className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                                      type="button"
                                      data-testid={`usage-column-toggle-${col.key}`}
                                      onClick={() => toggleCurrentColumn(col.key)}
                                      key={col.key}>
                                      <span>{col.label}</span>
                                      {isCurrentColumnVisible(col.key) ? <Icon className="text-primary-500" name="check" size="sm" /> : null}
                                    </button>))}
                                  <button className="w-full rounded-[var(--surface-radius-item)] border-t border-[var(--surface-edge)] px-3 py-2 text-left text-sm text-primary-600 hover:surface-hover surface-control"
                                    type="button"
                                    onClick={restoreRecommendedColumns}>{t('inspection.resetColumns')}</button>
                                </div> : null}</Fragment></Portal>
                        </div>
                        {activeTab.value !== 'errors' ? <button className="btn btn-primary h-[var(--control-height)]" type="button" onClick={exportToCSV} disabled={exporting.value}>{exporting.value ? t('usage.exporting') : t('usage.exportCsv')}</button> : null}
                      </div>
                    </div>
                    {activeTab.value !== 'errors' ? <div className="mt-2.5 border-t border-dashed border-[var(--surface-edge)] pt-2.5"
                        data-testid="usage-advanced-filters"
                        style={sty({ display: (showAdvancedFilters.value) ? undefined : 'none' })}>
                        <div className="usage-filter-fields filter-bar">
                          <div className="filter-field">
                            <label className="input-label">{t('usage.compactionFilter')}</label>
                            <Select options={compactionOptions.value}
                              value={filters.value.native_compaction_v2}
                              onChange={(v: any) => { filters.value.native_compaction_v2 = v; applyFilters() }} />
                          </div>
                          {subscriptionFeatureEnabled.value ? <div className="filter-field">
                              <label className="input-label">{t('admin.usage.billingType')}</label>
                              <Select options={billingTypeOptions.value}
                                value={filters.value.billing_type}
                              onChange={(v: any) => { filters.value.billing_type = v; applyFilters() }} />
                            </div> : null}
                          <div className="filter-field">
                            <label className="input-label">{t('admin.usage.billingMode')}</label>
                            <Select options={billingModeOptions.value}
                              value={filters.value.billing_mode}
                              onChange={(v: any) => { filters.value.billing_mode = v; applyFilters() }} />
                          </div>
                        </div>
                      </div> : null}
                  </div>
                </div>
                {activeTab.value === 'usage' ? <div className="workspace-body usage-history-workspace gap-4">
                    <UsageTable workspace
                      data={usageLogs.value}
                      loading={loading.value}
                      columns={visibleColumns.value}
                      serverSideSort={true}
                      showAccountBilling={false}
                      showUpstreamEndpoint={false}
                      modelMetadata
                      defaultSortKey="created_at"
                      defaultSortOrder="desc"
                      onSort={handleSort} />
                    <Pagination className="workspace-fixed"
                      page={pagination.page}
                      total={pagination.total}
                      pageSize={pagination.page_size}
                      onPageChange={handlePageChange}
                      onPageSizeChange={handlePageSizeChange} />
                  </div> : errorViewEnabled.value ? <UserErrorRequestsTable workspace
                    rows={errorRows.value}
                    total={errorTotal.value}
                    loading={errorLoading.value}
                    page={errorPage.value}
                    pageSize={errorPageSize.value}
                    visibleColumnKeys={errVisibleColumnKeys.value}
                    onSort={onErrorSort}
                    onPage={onErrorPage}
                    onPageSize={onErrorPageSize} /> : null}
              </section>
            </div>
    </>
  )
}
