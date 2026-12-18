/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/ProxiesView.vue
import { useSetup, ref, reactive, computed, onMounted, onUnmounted, useI18n, cls, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import type { Proxy, ProxyAccountSummary, ProxyProtocol, ProxyQualityCheckResult } from '@/types'
import { getTimezoneOptions } from '@/utils/timezones'
import { getCountryOptions } from '@/utils/countries'
import { useClipboard } from '@/lib/vueCompatServices'
import { useSwipeSelect } from '@/lib/vueCompatServices'
import { useTableSelection } from '@/lib/vueCompatServices'
import { getPersistedPageSize } from '@/composables/usePersistedPageSize'
import { formatDateTime } from '@/utils/format'
import { proxyExpiryBadgeClass, proxyExpiryLabelKey } from '@/utils/proxyExpiry'
import { proxyTestSnapshot } from '@/utils/proxyTestSnapshot'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn as Column } from '@/components/common/DataTable'
import { ActionMenu, type ActionMenuItem } from '@/components/common/ActionMenu'
import VueEmptyState from '@/components/common/VueEmptyState'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { ConfirmDialog } from '@/components/common/overlay'
import ImportDataModal from '@/components/admin/proxy/ImportDataModal'
import PlatformTypeBadge from '@/components/common/PlatformTypeBadge'

type ProbeRun<T> = { snapshot?: string; promise: Promise<T | null> }

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) {
  let fn = __refCache.get(refObj)
  if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) }
  return fn
}

export default function ProxiesView() {
  const $s = useSetup(function useSetupState() {


    const { t, locale } = useI18n()

    // 出口时区/国家下拉选项：首项为空值（跟随上级），其余来自 IANA/ISO 全量数据。
    const egressTimezoneOptions = computed(() => [
      { label: t('admin.proxies.egressTimezoneNone'), value: '' },
      ...getTimezoneOptions(),
    ])
    const egressCountryOptions = computed(() => [
      { label: t('admin.proxies.egressCountryNone'), value: '' },
      ...getCountryOptions(locale?.value || 'en'),
    ])
    const appStore = useAppStore()
    const { copyToClipboard } = useClipboard()

    const columns = computed<Column<Proxy>[]>(() => [
      { key: 'select', label: '', sortable: false },
      { key: 'name', label: t('admin.proxies.columns.name'), sortable: true },
      { key: 'protocol', label: t('admin.proxies.columns.protocol'), sortable: true },
      { key: 'address', label: t('admin.proxies.columns.address'), sortable: false },
      { key: 'auth', label: t('admin.proxies.columns.auth'), sortable: false },
      { key: 'location', label: t('admin.proxies.columns.location'), sortable: false },
      { key: 'account_count', label: t('admin.proxies.columns.accounts'), sortable: true },
      { key: 'latency', label: t('admin.proxies.columns.latency'), sortable: false },
      { key: 'expiry', label: t('admin.proxies.columns.expiry'), sortable: true },
      { key: 'created_at', label: t('admin.proxies.columns.createdAt'), sortable: true },
      { key: 'status', label: t('admin.proxies.columns.status'), sortable: true },
      { key: 'actions', label: t('admin.proxies.columns.actions'), sortable: false }
    ])

    // Filter options
    const protocolOptions = computed(() => [
      { value: '', label: t('admin.proxies.allProtocols') },
      { value: 'http', label: 'HTTP' },
      { value: 'https', label: 'HTTPS' },
      { value: 'socks5', label: 'SOCKS5' },
      { value: 'socks5h', label: 'SOCKS5H' }
    ])

    const statusOptions = computed(() => [
      { value: '', label: t('admin.proxies.allStatus') },
      { value: 'active', label: t('admin.accounts.status.active') },
      { value: 'inactive', label: t('admin.accounts.status.inactive') },
      { value: 'expired', label: t('admin.proxies.expired') }
    ])

    // Form options
    const protocolSelectOptions = computed(() => [
      { value: 'http', label: t('admin.proxies.protocols.http') },
      { value: 'https', label: t('admin.proxies.protocols.https') },
      { value: 'socks5', label: t('admin.proxies.protocols.socks5') },
      { value: 'socks5h', label: t('admin.proxies.protocols.socks5h') }
    ])

    const editStatusOptions = computed(() => [
      { value: 'active', label: t('admin.accounts.status.active') },
      { value: 'inactive', label: t('admin.accounts.status.inactive') }
    ])

    const proxies = ref<Proxy[]>([])
    const visiblePasswordIds = reactive(new Set<number>())
    const copyMenuProxyId = ref<number | null>(null)
    const loading = ref(false)
    const searchQuery = ref('')
    const filters = reactive({
      protocol: '',
      status: ''
    })
    const pagination = reactive({
      page: 1,
      page_size: getPersistedPageSize(),
      total: 0,
      pages: 0
    })
    const sortState = reactive({
      sort_by: 'id',
      sort_order: 'desc' as 'asc' | 'desc'
    })

    const showCreateModal = ref(false)
    const createPasswordVisible = ref(false)
    const showEditModal = ref(false)
    const editPasswordVisible = ref(false)
    const editPasswordDirty = ref(false)
    const showImportData = ref(false)
    const showDeleteDialog = ref(false)
    const showBatchDeleteDialog = ref(false)
    const batchDeleting = ref(false)
    const showExportDataDialog = ref(false)
    const showAccountsModal = ref(false)
    const submitting = ref(false)
    const exportingData = ref(false)
    const testingProxyIds = ref<Set<number>>(new Set())
    const qualityCheckingProxyIds = ref<Set<number>>(new Set())

    const connectionRuns = new Map<number, ProbeRun<Awaited<ReturnType<typeof adminAPI.proxies.testProxy>>>>()
    const qualityRuns = new Map<number, ProbeRun<ProxyQualityCheckResult>>()
    let disposed = false
    const batchTesting = ref(false)
    const batchQualityChecking = ref(false)
    const proxyTableRef = ref<HTMLElement | null>(null)
    const {
      selectedSet: selectedProxyIds,
      selectedCount,
      allVisibleSelected,
      isSelected,
      select,
      deselect,
      clear: clearSelectedProxies,
      removeMany: removeSelectedProxies,
      toggleVisible,
      batchUpdate
    } = useTableSelection<Proxy>({
      rows: proxies,
      getId: (proxy) => proxy.id
    })
    useSwipeSelect(proxyTableRef, {
      isSelected,
      select,
      deselect,
      batchUpdate
    })
    const accountsProxy = ref<Proxy | null>(null)
    const proxyAccounts = ref<ProxyAccountSummary[]>([])
    const accountsLoading = ref(false)
    const editingProxy = ref<Proxy | null>(null)
    const deletingProxy = ref<Proxy | null>(null)
    const showQualityReportDialog = ref(false)
    const qualityReportProxy = ref<Proxy | null>(null)
    const qualityReport = ref<ProxyQualityCheckResult | null>(null)

    // Batch import state
    const createMode = ref<'standard' | 'batch'>('standard')
    const batchInput = ref('')
    const batchParseResult = reactive({
      total: 0,
      valid: 0,
      invalid: 0,
      duplicate: 0,
      proxies: [] as Array<{
        protocol: ProxyProtocol
        host: string
        port: number
        username: string
        password: string
      }>
    })

    const createForm = reactive({
      name: '',
      protocol: 'http' as ProxyProtocol,
      host: '',
      port: 8080,
      username: '',
      password: '',
      expires_at: '' as string,
      fallback_mode: 'none' as 'none' | 'proxy' | 'direct',
      backup_proxy_id: null as number | null,
      expiry_warn_days: 7 as number,
      egress_timezone: '',
      egress_country: '',
    })

    const editForm = reactive({
      name: '',
      protocol: 'http' as ProxyProtocol,
      host: '',
      port: 8080,
      username: '',
      password: '',
      status: 'active' as 'active' | 'inactive' | 'expired',
      expires_at: '' as string,
      fallback_mode: 'none' as 'none' | 'proxy' | 'direct',
      backup_proxy_id: null as number | null,
      expiry_warn_days: 7 as number,
      egress_timezone: '',
      egress_country: '',
    })

    const allProxiesForBackup = ref<Proxy[]>([])
    const loadBackupProxyOptions = async () => {
      try {
        allProxiesForBackup.value = await adminAPI.proxies.getAllWithCount()
      } catch (error) {
        allProxiesForBackup.value = []
        appStore.showError(t('admin.proxies.failedToLoad'))
      }
    }
    const backupProxyOptions = (excludeId?: number) =>
      allProxiesForBackup.value
        .filter(p => p.id !== excludeId)
        .map(p => ({ label: `${p.name} (${p.host}:${p.port})`, value: p.id }))

    let abortController: AbortController | null = null

    const isAbortError = (error: unknown) => {
      if (!error || typeof error !== 'object') return false
      const maybeError = error as { name?: string; code?: string }
      return maybeError.name === 'AbortError' || maybeError.code === 'ERR_CANCELED'
    }

    const toggleSelectRow = (id: number, event: Event) => {
      const target = event.target as HTMLInputElement
      if (target.checked) {
        select(id)
        return
      }
      deselect(id)
    }

    const toggleSelectAllVisible = (event: Event) => {
      const target = event.target as HTMLInputElement
      toggleVisible(target.checked)
    }

    const buildProxyQueryFilters = () => ({
      protocol: filters.protocol || undefined,
      status: (filters.status || undefined) as 'active' | 'inactive' | 'expired' | undefined,
      search: searchQuery.value.trim() || undefined,
      sort_by: sortState.sort_by,
      sort_order: sortState.sort_order
    })

    const loadProxies = async () => {
      if (disposed) return
      if (abortController) {
        abortController.abort()
      }
      const currentAbortController = new AbortController()
      abortController = currentAbortController
      loading.value = true
      try {
        const response = await adminAPI.proxies.list(
          pagination.page,
          pagination.page_size,
          buildProxyQueryFilters(),
          { signal: currentAbortController.signal }
        )
        if (currentAbortController.signal.aborted || abortController !== currentAbortController) {
          return
        }
        proxies.value = response.items
        pagination.total = response.total
        pagination.pages = response.pages
      } catch (error) {
        if (isAbortError(error)) {
          return
        }
        appStore.showError(t('admin.proxies.failedToLoad'))
        console.error('Error loading proxies:', error)
      } finally {
        if (abortController === currentAbortController) {
          loading.value = false
          abortController = null
        }
      }
    }

    const handleFilterChange = () => {
      pagination.page = 1
      loadProxies()
    }

    let searchTimeout: ReturnType<typeof setTimeout>
    const handleSearch = () => {
      clearTimeout(searchTimeout)
      searchTimeout = setTimeout(() => {
        pagination.page = 1
        loadProxies()
      }, 300)
    }

    const handlePageChange = (page: number) => {
      pagination.page = page
      loadProxies()
    }

    const handlePageSizeChange = (pageSize: number) => {
      pagination.page_size = pageSize
      pagination.page = 1
      loadProxies()
    }

    const handleSort = (key: string, order: 'asc' | 'desc') => {
      sortState.sort_by = key
      sortState.sort_order = order
      pagination.page = 1
      loadProxies()
    }

    const closeCreateModal = () => {
      showCreateModal.value = false
      createMode.value = 'standard'
      createForm.name = ''
      createForm.protocol = 'http'
      createForm.host = ''
      createForm.port = 8080
      createForm.username = ''
      createForm.password = ''
      createForm.expires_at = ''
      createForm.fallback_mode = 'none'
      createForm.egress_timezone = ''
      createForm.egress_country = ''
      createForm.backup_proxy_id = null
      createForm.expiry_warn_days = 7
      createPasswordVisible.value = false
      batchInput.value = ''
      batchParseResult.total = 0
      batchParseResult.valid = 0
      batchParseResult.invalid = 0
      batchParseResult.duplicate = 0
      batchParseResult.proxies = []
    }

    const handleDataImported = () => {
      showImportData.value = false
      loadProxies()
    }

    // Parse proxy URL: protocol://user:pass@host:port or protocol://host:port
    // Host may be a domain, IPv4, or bracketed IPv6 ([2001:db8::1]).
    const parseProxyUrl = (
      line: string
    ): {
      protocol: ProxyProtocol
      host: string
      port: number
      username: string
      password: string
    } | null => {
      const trimmed = line.trim()
      if (!trimmed) return null

      // Regex to parse proxy URL (supports http, https, socks5, socks5h).
      // Host alternatives: [bracketed-IPv6] | hostname/IPv4 (colon-free, so the
      // match stops before the final :port).
      const regex =
        /^(https?|socks5h?):\/\/(?:([^:@[\]]+):([^@[\]]+)@)?(\[[0-9a-f:.]+\]|[^:[\]]+):(\d+)$/i
      const match = trimmed.match(regex)

      if (!match) return null

      const [, protocol, username, password, rawHost, port] = match
      const portNum = parseInt(port, 10)

      if (portNum < 1 || portNum > 65535) return null

      // Strip brackets from IPv6 literals; the backend re-brackets via net.JoinHostPort.
      const host = rawHost.replace(/^\[|\]$/g, '').trim()

      return {
        protocol: protocol.toLowerCase() as ProxyProtocol,
        host,
        port: portNum,
        username: username?.trim() || '',
        password: password?.trim() || ''
      }
    }

    const parseBatchInput = () => {
      const lines = batchInput.value.split('\n').filter((l) => l.trim())
      const seen = new Set<string>()
      const proxies: typeof batchParseResult.proxies = []
      let invalid = 0
      let duplicate = 0

      for (const line of lines) {
        const parsed = parseProxyUrl(line)
        if (!parsed) {
          invalid++
          continue
        }

        // Check for duplicates (same host:port:username:password)
        const key = `${parsed.host}:${parsed.port}:${parsed.username}:${parsed.password}`
        if (seen.has(key)) {
          duplicate++
          continue
        }
        seen.add(key)
        proxies.push(parsed)
      }

      batchParseResult.total = lines.length
      batchParseResult.valid = proxies.length
      batchParseResult.invalid = invalid
      batchParseResult.duplicate = duplicate
      batchParseResult.proxies = proxies
    }

    const handleBatchCreate = async () => {
      if (batchParseResult.valid === 0) return

      submitting.value = true
      try {
        const result = await adminAPI.proxies.batchCreate(batchParseResult.proxies)
        const created = result.created || 0
        const skipped = result.skipped || 0

        if (created > 0) {
          appStore.showSuccess(t('admin.proxies.batchImportSuccess', { created, skipped }))
        } else {
          appStore.showInfo(t('admin.proxies.batchImportAllSkipped', { skipped }))
        }

        closeCreateModal()
        loadProxies()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.proxies.failedToImport'))
        console.error('Error batch creating proxies:', error)
      } finally {
        submitting.value = false
      }
    }

    const handleCreateProxy = async () => {
      if (!createForm.name.trim()) {
        appStore.showError(t('admin.proxies.nameRequired'))
        return
      }
      if (!createForm.host.trim()) {
        appStore.showError(t('admin.proxies.hostRequired'))
        return
      }
      if (createForm.port < 1 || createForm.port > 65535) {
        appStore.showError(t('admin.proxies.portInvalid'))
        return
      }
      submitting.value = true
      try {
        await adminAPI.proxies.create({
          name: createForm.name.trim(),
          protocol: createForm.protocol,
          host: createForm.host.trim(),
          port: createForm.port,
          username: createForm.username.trim() || null,
          password: createForm.password.trim() || null,
          expires_at: createForm.expires_at ? Math.floor(new Date(createForm.expires_at).getTime() / 1000) : null,
          fallback_mode: createForm.fallback_mode,
          backup_proxy_id: createForm.fallback_mode === 'proxy' ? createForm.backup_proxy_id : null,
          expiry_warn_days: createForm.expiry_warn_days,
          egress_timezone: createForm.egress_timezone.trim(),
          egress_country: createForm.egress_country.trim().toUpperCase(),
        })
        appStore.showSuccess(t('admin.proxies.proxyCreated'))
        closeCreateModal()
        loadProxies()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.proxies.failedToCreate'))
        console.error('Error creating proxy:', error)
      } finally {
        submitting.value = false
      }
    }

    const handleEdit = (proxy: Proxy) => {
      editingProxy.value = proxy
      editForm.name = proxy.name
      editForm.protocol = proxy.protocol
      editForm.host = proxy.host
      editForm.port = proxy.port
      editForm.username = proxy.username || ''
      editForm.password = proxy.password || ''
      editForm.status = proxy.status === 'expired' ? 'inactive' : proxy.status
      editForm.expires_at = proxy.expires_at ? proxy.expires_at.slice(0, 10) : ''
      editForm.fallback_mode = proxy.fallback_mode || 'none'
      editForm.backup_proxy_id = proxy.backup_proxy_id ?? null
      editForm.expiry_warn_days = proxy.expiry_warn_days ?? 7
      editForm.egress_timezone = proxy.egress_timezone || ''
      editForm.egress_country = proxy.egress_country || ''
      editPasswordVisible.value = false
      editPasswordDirty.value = false
      showEditModal.value = true
    }

    const closeEditModal = () => {
      showEditModal.value = false
      editingProxy.value = null
      editPasswordVisible.value = false
      editPasswordDirty.value = false
    }

    const handleUpdateProxy = async () => {
      if (!editingProxy.value || submitting.value) return
      if (!editForm.name.trim()) {
        appStore.showError(t('admin.proxies.nameRequired'))
        return
      }
      if (!editForm.host.trim()) {
        appStore.showError(t('admin.proxies.hostRequired'))
        return
      }
      if (editForm.port < 1 || editForm.port > 65535) {
        appStore.showError(t('admin.proxies.portInvalid'))
        return
      }

      submitting.value = true
      try {
        const updateData: any = {
          name: editForm.name.trim(),
          protocol: editForm.protocol,
          host: editForm.host.trim(),
          port: editForm.port,
          username: editForm.username.trim(),
          status: editForm.status,
          expires_at: editForm.expires_at ? Math.floor(new Date(editForm.expires_at).getTime() / 1000) : null,
          fallback_mode: editForm.fallback_mode,
          backup_proxy_id: editForm.fallback_mode === 'proxy' ? editForm.backup_proxy_id : null,
          expiry_warn_days: editForm.expiry_warn_days,
          egress_timezone: editForm.egress_timezone.trim(),
          egress_country: editForm.egress_country.trim().toUpperCase(),
        }

        // Only include password if user actually modified the field
        if (editPasswordDirty.value) {
          updateData.password = editForm.password.trim()
        }

        await adminAPI.proxies.update(editingProxy.value.id, updateData)
        appStore.showSuccess(t('admin.proxies.proxyUpdated'))
        closeEditModal()
        loadProxies()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.proxies.failedToUpdate'))
        console.error('Error updating proxy:', error)
      } finally {
        submitting.value = false
      }
    }

    const applyLatencyResult = (
      proxyId: number,
      result: {
        success: boolean
        latency_ms?: number
        message?: string
        ip_address?: string
        country?: string
        country_code?: string
        region?: string
        city?: string
      }
    ) => {
      const target = proxies.value.find((proxy) => proxy.id === proxyId)
      if (!target) return
      if (result.success) {
        target.latency_status = 'success'
        target.latency_ms = result.latency_ms
        target.ip_address = result.ip_address
        target.country = result.country
        target.country_code = result.country_code
        target.region = result.region
        target.city = result.city
      } else {
        target.latency_status = 'failed'
        target.latency_ms = undefined
        target.ip_address = undefined
        target.country = undefined
        target.country_code = undefined
        target.region = undefined
        target.city = undefined
      }
      target.latency_message = result.message
    }

    const summarizeQualityStatus = (result: ProxyQualityCheckResult): Proxy['quality_status'] => {
      if (result.challenge_count > 0) return 'challenge'
      if (result.failed_count > 0) return 'failed'
      if (result.warn_count > 0) return 'warn'
      return 'healthy'
    }

    const applyQualityResult = (proxyId: number, result: ProxyQualityCheckResult) => {
      const target = proxies.value.find((proxy) => proxy.id === proxyId)
      if (!target) return
      target.quality_status = summarizeQualityStatus(result)
      target.quality_score = result.score
      target.quality_grade = result.grade
      target.quality_summary = result.summary
      target.quality_checked = result.checked_at
    }

    const formatLocation = (proxy: Proxy) => {
      const parts = [proxy.country, proxy.city].filter(Boolean) as string[]
      return parts.join(' · ')
    }

    const flagUrl = (code: string) =>
      `https://unpkg.com/flag-icons/flags/4x3/${code.toLowerCase()}.svg`

    const startTestingProxy = (proxyId: number) => {
      testingProxyIds.value = new Set([...testingProxyIds.value, proxyId])
    }

    const stopTestingProxy = (proxyId: number) => {
      const next = new Set(testingProxyIds.value)
      next.delete(proxyId)
      testingProxyIds.value = next
    }

    const startQualityCheckingProxy = (proxyId: number) => {
      qualityCheckingProxyIds.value = new Set([...qualityCheckingProxyIds.value, proxyId])
    }

    const stopQualityCheckingProxy = (proxyId: number) => {
      const next = new Set(qualityCheckingProxyIds.value)
      next.delete(proxyId)
      qualityCheckingProxyIds.value = next
    }

    const runProxyTest = async (proxyId: number, notify: boolean, captured?: Proxy) => {
      if (disposed) return null
      const owner = proxies.value.find(proxy => proxy.id === proxyId) || captured
      const snapshot = owner ? proxyTestSnapshot(owner) : undefined
      const pending = connectionRuns.get(proxyId)
      if (pending && pending.snapshot === snapshot) return pending.promise
      const run: ProbeRun<Awaited<ReturnType<typeof adminAPI.proxies.testProxy>>> = { snapshot, promise: Promise.resolve(null) }
      connectionRuns.set(proxyId, run)
      const isCurrent = () => connectionRuns.get(proxyId) === run && snapshot !== undefined && proxies.value.some(proxy => proxy.id === proxyId && proxyTestSnapshot(proxy) === snapshot)
      startTestingProxy(proxyId)
      run.promise = (async () => {
        try {
          const result = await adminAPI.proxies.testProxy(proxyId)
          if (!isCurrent()) return null
          applyLatencyResult(proxyId, result)
          if (notify) {
            if (result.success) {
              const message = result.latency_ms
                ? t('admin.proxies.proxyWorkingWithLatency', { latency: result.latency_ms })
                : t('admin.proxies.proxyWorking')
              appStore.showSuccess(message)
            } else {
              appStore.showError(result.message || t('admin.proxies.proxyTestFailed'))
            }
          }
          return result
        } catch (error: any) {
          if (!isCurrent()) return null
          const message = error.response?.data?.detail || t('admin.proxies.failedToTest')
          applyLatencyResult(proxyId, { success: false, message })
          if (notify) {
            appStore.showError(message)
          }
          console.error('Error testing proxy:', error)
          return null
        } finally {
          if (connectionRuns.get(proxyId) === run) {
            connectionRuns.delete(proxyId)
            stopTestingProxy(proxyId)
          }
        }
      })()
      return run.promise
    }

    const handleTestConnection = async (proxy: Proxy) => {
      await runProxyTest(proxy.id, true)
    }

    const runProxyQualityCheck = async (proxyId: number, notify: boolean, captured?: Proxy) => {
      if (disposed) return null
      const owner = proxies.value.find(proxy => proxy.id === proxyId) || captured
      const snapshot = owner ? proxyTestSnapshot(owner) : undefined
      const pending = qualityRuns.get(proxyId)
      if (pending && pending.snapshot === snapshot) return pending.promise
      const visibleAtStart = proxies.value.some(proxy => proxy.id === proxyId)
      const run: ProbeRun<ProxyQualityCheckResult> = { snapshot, promise: Promise.resolve(null) }
      qualityRuns.set(proxyId, run)
      const isCurrent = () => {
        if (qualityRuns.get(proxyId) !== run) return false
        const target = proxies.value.find(proxy => proxy.id === proxyId)
        return target ? snapshot !== undefined && proxyTestSnapshot(target) === snapshot : !visibleAtStart
      }
      startQualityCheckingProxy(proxyId)
      run.promise = (async () => {
        try {
          const result = await adminAPI.proxies.checkProxyQuality(proxyId)
          if (!isCurrent()) return null
          if (notify && owner) {
            qualityReportProxy.value = owner
            qualityReport.value = result
            showQualityReportDialog.value = true
          }
          const baseStep = result.items.find((item) => item.target === 'base_connectivity')
          if (baseStep && baseStep.status === 'pass') {
            applyLatencyResult(proxyId, {
              success: true,
              latency_ms: result.base_latency_ms,
              message: result.summary,
              ip_address: result.exit_ip,
              country: result.country,
              country_code: result.country_code
            })
          }
          applyQualityResult(proxyId, result)
          if (notify) appStore.showSuccess(t('admin.proxies.qualityCheckDone', { score: result.score, grade: result.grade }))
          return result
        } catch (error: any) {
          if (!isCurrent()) return null
          if (notify) {
            appStore.showError(error.response?.data?.detail || t('admin.proxies.qualityCheckFailed'))
            console.error('Error checking proxy quality:', error)
          }
          throw error
        } finally {
          if (qualityRuns.get(proxyId) === run) {
            qualityRuns.delete(proxyId)
            stopQualityCheckingProxy(proxyId)
          }
        }
      })()
      return run.promise
    }

    // Each row shows its two everyday actions; the rest live in one "more" menu.
    const proxyRowActions = (proxy: Proxy): ActionMenuItem[] => [
      { key: 'quality', label: t('admin.proxies.qualityCheck'), icon: 'shield', disabled: qualityCheckingProxyIds.value.has(proxy.id) },
      { key: 'delete', label: t('common.delete'), icon: 'trash', tone: 'danger' },
    ]

    const handleProxyRowAction = (proxy: Proxy, action: string) => {
      if (action === 'quality') handleQualityCheck(proxy)
      else if (action === 'delete') handleDelete(proxy)
    }

    const handleQualityCheck = async (proxy: Proxy) => {
      try {
        await runProxyQualityCheck(proxy.id, true)
      } catch {
        // The current single probe already presents its error; batch callers count
        // the same shared failure independently in their completion summary.
      }
    }

    const runBatchProxyQualityChecks = async (ids: number[], snapshots: Proxy[]) => {
      if (ids.length === 0) return { total: 0, healthy: 0, warn: 0, challenge: 0, failed: 0 }

      const concurrency = 3
      let index = 0
      let healthy = 0
      let warn = 0
      let challenge = 0
      let failed = 0

      const worker = async () => {
        while (!disposed && index < ids.length) {
          const current = ids[index]
          index++
          try {
            const result = await runProxyQualityCheck(current, false, snapshots.find(proxy => proxy.id === current))
            if (!result) continue
            if (result.challenge_count > 0) {
              challenge++
            } else if (result.failed_count > 0) {
              failed++
            } else if (result.warn_count > 0) {
              warn++
            } else {
              healthy++
            }
          } catch {
            failed++
          }
        }
      }

      const workers = Array.from({ length: Math.min(concurrency, ids.length) }, () => worker())
      await Promise.all(workers)
      return {
        total: ids.length,
        healthy,
        warn,
        challenge,
        failed
      }
    }

    const closeQualityReportDialog = () => {
      showQualityReportDialog.value = false
      qualityReportProxy.value = null
      qualityReport.value = null
    }

    const qualityStatusClass = (status: string) => {
      if (status === 'pass') return 'badge-success'
      if (status === 'warn') return 'badge-warning'
      if (status === 'challenge') return 'badge-danger'
      return 'badge-danger'
    }

    const qualityStatusLabel = (status: string) => {
      if (status === 'pass') return t('admin.proxies.qualityStatusPass')
      if (status === 'warn') return t('admin.proxies.qualityStatusWarn')
      if (status === 'challenge') return t('admin.proxies.qualityStatusChallenge')
      return t('admin.proxies.qualityStatusFail')
    }

    // 有效期「选天数」⇄ 日历联动:天数自 base 起算(创建=今天;编辑=代理创建日),本地日历日 round-trip 稳定;canonical 仍是 expires_at 日期串
    const EXPIRY_PRESETS = [7, 30, 90, 180]
    const toLocalDateStr = (dt: Date): string => {
      const y = dt.getFullYear()
      const m = String(dt.getMonth() + 1).padStart(2, '0')
      const d = String(dt.getDate()).padStart(2, '0')
      return `${y}-${m}-${d}`
    }
    // base 为空 → 今天本地 00:00;否则该日期本地 00:00
    const baseDateOrToday = (baseDateStr: string): Date => {
      const base = baseDateStr ? new Date(`${baseDateStr}T00:00:00`) : new Date()
      base.setHours(0, 0, 0, 0)
      return base
    }
    // base + N 天 → 本地 YYYY-MM-DD;N≤0/空 → '' 表示永不过期
    const addDaysToBase = (baseDateStr: string, n: number | null): string => {
      const days = Number(n)
      if (!days || days <= 0) return ''
      const dt = baseDateOrToday(baseDateStr)
      dt.setDate(dt.getDate() + days)
      return toLocalDateStr(dt)
    }
    // target 相对 base 的整天数(本地日历差,避免时区/时刻抖动)
    const daysFromBase = (baseDateStr: string, targetDateStr: string): number | null => {
      if (!targetDateStr) return null
      const target = new Date(`${targetDateStr}T00:00:00`)
      return Math.round((target.getTime() - baseDateOrToday(baseDateStr).getTime()) / 86400000)
    }
    // 编辑时有效期自「代理创建日」起算;创建时无 created_at → base='' 用今天
    const editBaseDate = computed(() =>
      editingProxy.value?.created_at ? editingProxy.value.created_at.slice(0, 10) : '',
    )
    const createExpiresDays = computed<number | null>({
      get: () => daysFromBase('', createForm.expires_at),
      set: (v) => {
        createForm.expires_at = addDaysToBase('', v)
      },
    })
    const editExpiresDays = computed<number | null>({
      get: () => daysFromBase(editBaseDate.value, editForm.expires_at),
      set: (v) => {
        editForm.expires_at = addDaysToBase(editBaseDate.value, v)
      },
    })

    const expiryLabel = (row: Proxy): string => {
      const { key, params } = proxyExpiryLabelKey(row.expires_at, row.status)
      return params ? t(key, params) : t(key)
    }

    const expiryBadgeClass = (row: Proxy): string =>
      proxyExpiryBadgeClass(row.expires_at, row.status)

    const qualityOverallClass = (status?: string) => {
      if (status === 'healthy') return 'badge-success'
      if (status === 'warn') return 'badge-warning'
      if (status === 'challenge') return 'badge-danger'
      return 'badge-danger'
    }

    const qualityOverallLabel = (status?: string) => {
      if (status === 'healthy') return t('admin.proxies.qualityStatusHealthy')
      if (status === 'warn') return t('admin.proxies.qualityStatusWarn')
      if (status === 'challenge') return t('admin.proxies.qualityStatusChallenge')
      return t('admin.proxies.qualityStatusFail')
    }

    const qualityTargetLabel = (target: string) => {
      switch (target) {
        case 'base_connectivity':
          return t('admin.proxies.qualityTargetBase')
        case 'openai':
          return 'OpenAI'
        case 'anthropic':
          return 'Anthropic'
        case 'gemini':
          return 'Gemini'
        case 'grok':
          return 'Grok'
        case 'kimi':
          return 'Kimi'
        case 'zhipu':
          return 'Zhipu GLM'
        case 'deepseek':
          return 'DeepSeek'
        case 'minimax':
          return 'MiniMax'
        default:
          return target
      }
    }

    const fetchAllProxiesForBatch = async (): Promise<Proxy[]> => {
      const pageSize = 200
      const result: Proxy[] = []
      let page = 1
      let totalPages = 1

      while (!disposed && page <= totalPages) {
        const response = await adminAPI.proxies.list(
          page,
          pageSize,
          {
            protocol: filters.protocol || undefined,
            status: filters.status as any,
            search: searchQuery.value.trim() || undefined,
            sort_by: sortState.sort_by,
            sort_order: sortState.sort_order
          }
        )
        if (disposed) return []
        result.push(...response.items)
        totalPages = response.pages || 1
        page++
      }

      return result
    }

    const runBatchProxyTests = async (ids: number[], snapshots: Proxy[]) => {
      if (ids.length === 0) return
      const concurrency = 5
      let index = 0

      const worker = async () => {
        while (!disposed && index < ids.length) {
          const current = ids[index]
          index++
          await runProxyTest(current, false, snapshots.find(proxy => proxy.id === current))
        }
      }

      const workers = Array.from({ length: Math.min(concurrency, ids.length) }, () => worker())
      await Promise.all(workers)
    }

    const handleBatchTest = async () => {
      if (disposed || batchTesting.value) return

      batchTesting.value = true
      try {
        let ids: number[] = []
        let snapshots: Proxy[] = []
        if (selectedCount.value > 0) {
          ids = Array.from(selectedProxyIds.value)
        } else {
          const allProxies = await fetchAllProxiesForBatch()
          snapshots = allProxies
          ids = allProxies.map((proxy) => proxy.id)
        }
        if (disposed) return

        if (ids.length === 0) {
          appStore.showInfo(t('admin.proxies.batchTestEmpty'))
          return
        }

        await runBatchProxyTests(ids, snapshots)
        if (disposed) return
        appStore.showSuccess(t('admin.proxies.batchTestDone', { count: ids.length }))
        loadProxies()
      } catch (error: any) {
        if (disposed) return
        appStore.showError(error.response?.data?.detail || t('admin.proxies.batchTestFailed'))
        console.error('Error batch testing proxies:', error)
      } finally {
        batchTesting.value = false
      }
    }

    const handleBatchQualityCheck = async () => {
      if (disposed || batchQualityChecking.value) return

      batchQualityChecking.value = true
      try {
        let ids: number[] = []
        let snapshots: Proxy[] = []
        if (selectedCount.value > 0) {
          ids = Array.from(selectedProxyIds.value)
        } else {
          const allProxies = await fetchAllProxiesForBatch()
          snapshots = allProxies
          ids = allProxies.map((proxy) => proxy.id)
        }
        if (disposed) return

        if (ids.length === 0) {
          appStore.showInfo(t('admin.proxies.batchQualityEmpty'))
          return
        }

        const summary = await runBatchProxyQualityChecks(ids, snapshots)
        if (disposed) return
        appStore.showSuccess(
          t('admin.proxies.batchQualityDone', {
            count: summary.total,
            healthy: summary.healthy,
            warn: summary.warn,
            challenge: summary.challenge,
            failed: summary.failed
          })
        )
        loadProxies()
      } catch (error: any) {
        if (disposed) return
        appStore.showError(error.response?.data?.detail || t('admin.proxies.batchQualityFailed'))
        console.error('Error batch checking quality:', error)
      } finally {
        batchQualityChecking.value = false
      }
    }

    const formatExportTimestamp = () => {
      const now = new Date()
      const pad2 = (value: number) => String(value).padStart(2, '0')
      return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
    }

    const handleExportData = async () => {
      if (exportingData.value) return
      exportingData.value = true
      try {
        const dataPayload = await adminAPI.proxies.exportData(
          selectedCount.value > 0
            ? { ids: Array.from(selectedProxyIds.value) }
            : {
                filters: buildProxyQueryFilters()
              }
        )
        const timestamp = formatExportTimestamp()
        const filename = `sub2api-proxy-${timestamp}.json`
        const blob = new Blob([JSON.stringify(dataPayload, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        link.click()
        URL.revokeObjectURL(url)
        appStore.showSuccess(t('admin.proxies.dataExported'))
      } catch (error: any) {
        appStore.showError(error?.message || t('admin.proxies.dataExportFailed'))
      } finally {
        exportingData.value = false
        showExportDataDialog.value = false
      }
    }

    const handleDelete = (proxy: Proxy) => {
      if ((proxy.account_count || 0) > 0) {
        appStore.showError(t('admin.proxies.deleteBlockedInUse'))
        return
      }
      deletingProxy.value = proxy
      showDeleteDialog.value = true
    }

    const openBatchDelete = () => {
      if (selectedCount.value === 0) {
        return
      }
      showBatchDeleteDialog.value = true
    }

    const confirmDelete = async () => {
      if (!deletingProxy.value) return

      try {
        await adminAPI.proxies.delete(deletingProxy.value.id)
        appStore.showSuccess(t('admin.proxies.proxyDeleted'))
        showDeleteDialog.value = false
        removeSelectedProxies([deletingProxy.value.id])
        deletingProxy.value = null
        loadProxies()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.proxies.failedToDelete'))
        console.error('Error deleting proxy:', error)
      }
    }

    const confirmBatchDelete = async () => {
      if (batchDeleting.value) return
      const ids = Array.from(selectedProxyIds.value)
      if (ids.length === 0) {
        showBatchDeleteDialog.value = false
        return
      }

      batchDeleting.value = true
      try {
        const result = await adminAPI.proxies.batchDelete(ids)
        const deletedIds = new Set(result.deleted_ids ?? [])
        const deleted = deletedIds.size
        const skipped = result.skipped?.length || 0

        if (deleted > 0) {
          appStore.showSuccess(t('admin.proxies.batchDeleteDone', { deleted, skipped }))
        } else if (skipped > 0) {
          appStore.showInfo(t('admin.proxies.batchDeleteSkipped', { skipped }))
        }

        selectedProxyIds.value = new Set([...selectedProxyIds.value].filter(id => !deletedIds.has(id)))
        proxies.value = proxies.value.filter(proxy => !deletedIds.has(proxy.id))
        showBatchDeleteDialog.value = false
        loadProxies()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.proxies.batchDeleteFailed'))
        console.error('Error batch deleting proxies:', error)
      } finally {
        batchDeleting.value = false
      }
    }

    const openAccountsModal = async (proxy: Proxy) => {
      accountsProxy.value = proxy
      proxyAccounts.value = []
      accountsLoading.value = true
      showAccountsModal.value = true

      try {
        proxyAccounts.value = await adminAPI.proxies.getProxyAccounts(proxy.id)
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.proxies.accountsFailed'))
        console.error('Error loading proxy accounts:', error)
      } finally {
        accountsLoading.value = false
      }
    }

    const closeAccountsModal = () => {
      showAccountsModal.value = false
      accountsProxy.value = null
      proxyAccounts.value = []
    }

    // ── Proxy URL copy ──
    function buildAuthPart(row: any): string {
      const user = row.username ? encodeURIComponent(row.username) : ''
      const pass = row.password ? encodeURIComponent(row.password) : ''
      if (user && pass) return `${user}:${pass}@`
      if (user) return `${user}@`
      if (pass) return `:${pass}@`
      return ''
    }

    function buildProxyUrl(row: any): string {
      return `${row.protocol}://${buildAuthPart(row)}${row.host}:${row.port}`
    }

    function getCopyFormats(row: any) {
      const hasAuth = row.username || row.password
      const fullUrl = buildProxyUrl(row)
      const formats = [
        { label: fullUrl, value: fullUrl },
      ]
      if (hasAuth) {
        const withoutProtocol = fullUrl.replace(/^[^:]+:\/\//, '')
        formats.push({ label: withoutProtocol, value: withoutProtocol })
      }
      formats.push({ label: `${row.host}:${row.port}`, value: `${row.host}:${row.port}` })
      return formats
    }

    function copyProxyUrl(row: any) {
      copyToClipboard(buildProxyUrl(row), t('admin.proxies.urlCopied'))
      copyMenuProxyId.value = null
    }

    function toggleCopyMenu(id: number) {
      copyMenuProxyId.value = copyMenuProxyId.value === id ? null : id
    }

    function copyFormat(value: string) {
      copyToClipboard(value, t('admin.proxies.urlCopied'))
      copyMenuProxyId.value = null
    }

    function closeCopyMenu() {
      copyMenuProxyId.value = null
    }

    onMounted(() => {
      loadProxies()
      loadBackupProxyOptions()
      document.addEventListener('click', closeCopyMenu)
    })

    onUnmounted(() => {
      disposed = true
      connectionRuns.clear()
      qualityRuns.clear()
      clearTimeout(searchTimeout)
      abortController?.abort()
      document.removeEventListener('click', closeCopyMenu)
    })

    return { t, handleSearch, handleFilterChange, filters, loadProxies, handleBatchTest, handleBatchQualityCheck, openBatchDelete, selectedCount, handleSort, allVisibleSelected, toggleSelectAllVisible, selectedProxyIds, toggleSelectRow, copyProxyUrl, toggleCopyMenu, getCopyFormats, copyFormat, visiblePasswordIds, flagUrl, formatLocation, openAccountsModal, qualityOverallClass, qualityOverallLabel, expiryBadgeClass, expiryLabel, handleTestConnection, handleEdit, proxyRowActions, handleProxyRowAction, pagination, handlePageChange, handlePageSizeChange, closeCreateModal, handleBatchCreate, batchParseResult, handleCreateProxy, createForm, EXPIRY_PRESETS, addDaysToBase, backupProxyOptions, parseBatchInput, closeEditModal, handleUpdateProxy, editForm, confirmDelete, confirmBatchDelete, handleExportData, handleDataImported, closeQualityReportDialog, qualityTargetLabel, qualityStatusClass, qualityStatusLabel, closeAccountsModal, searchQuery, protocolOptions, statusOptions, loading, batchTesting, batchQualityChecking, showImportData, showExportDataDialog, showCreateModal, proxyTableRef, columns, proxies, copyMenuProxyId, testingProxyIds, submitting, createMode, protocolSelectOptions, createPasswordVisible, createExpiresDays, egressTimezoneOptions, egressCountryOptions, batchInput, showEditModal, editingProxy, editPasswordVisible, editPasswordDirty, editStatusOptions, editBaseDate, editExpiresDays, showDeleteDialog, deletingProxy, showBatchDeleteDialog, showQualityReportDialog, qualityReportProxy, qualityReport, showAccountsModal, accountsProxy, accountsLoading, proxyAccounts }
  })
  const { t, handleSearch, handleFilterChange, filters, loadProxies, handleBatchTest, handleBatchQualityCheck, openBatchDelete, selectedCount, handleSort, allVisibleSelected, toggleSelectAllVisible, selectedProxyIds, toggleSelectRow, copyProxyUrl, toggleCopyMenu, getCopyFormats, copyFormat, visiblePasswordIds, flagUrl, formatLocation, openAccountsModal, qualityOverallClass, qualityOverallLabel, expiryBadgeClass, expiryLabel, handleTestConnection, handleEdit, proxyRowActions, handleProxyRowAction, pagination, handlePageChange, handlePageSizeChange, closeCreateModal, handleBatchCreate, batchParseResult, handleCreateProxy, createForm, EXPIRY_PRESETS, addDaysToBase, backupProxyOptions, parseBatchInput, closeEditModal, handleUpdateProxy, editForm, confirmDelete, confirmBatchDelete, handleExportData, handleDataImported, closeQualityReportDialog, qualityTargetLabel, qualityStatusClass, qualityStatusLabel, closeAccountsModal, searchQuery, protocolOptions, statusOptions, loading, batchTesting, batchQualityChecking, showImportData, showExportDataDialog, showCreateModal, proxyTableRef, columns, proxies, copyMenuProxyId, testingProxyIds, submitting, createMode, protocolSelectOptions, createPasswordVisible, createExpiresDays, egressTimezoneOptions, egressCountryOptions, batchInput, showEditModal, editingProxy, editPasswordVisible, editPasswordDirty, editStatusOptions, editBaseDate, editExpiresDays, showDeleteDialog, deletingProxy, showBatchDeleteDialog, showQualityReportDialog, qualityReportProxy, qualityReport, showAccountsModal, accountsProxy, accountsLoading, proxyAccounts } = $s
  return (
    <>
      <TablePageLayout filters={<Fragment><div className="filter-bar">
                  <div className="filter-field filter-field--search relative">
                    <Icon className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" name="search" size="md" />
                    <input className="input pl-10"
                      type="text"
                      placeholder={t('admin.proxies.searchProxies')}
                      onInput={handleSearch}
                      value={searchQuery.value ?? ''}
                      onChange={($event: any) => { searchQuery.value = $event.target.value }} />
                  </div>
                  <div className="filter-field">
                    <Select options={protocolOptions.value}
                      placeholder={t('admin.proxies.allProtocols')}
                      value={filters.protocol}
                      onChange={(v: any) => { filters.protocol = v; handleFilterChange() }} />
                  </div>
                  <div className="filter-field">
                    <Select options={statusOptions.value}
                      placeholder={t('admin.proxies.allStatus')}
                      value={filters.status}
                      onChange={(v: any) => { filters.status = v; handleFilterChange() }} />
                  </div>
                  <div className="filter-actions">
                    <button className="btn btn-secondary" onClick={loadProxies} disabled={loading.value} title={t('common.refresh')}><Icon className={cls(loading.value ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                    <button className="btn btn-secondary"
                      onClick={handleBatchTest}
                      disabled={batchTesting.value || loading.value}
                      title={t('admin.proxies.testConnection')}><Icon className="mr-2" name="play" size="md" />{" "}{t('admin.proxies.testConnection')}</button>
                    <button className="btn btn-secondary"
                      onClick={handleBatchQualityCheck}
                      disabled={batchQualityChecking.value || loading.value}
                      title={t('admin.proxies.batchQualityCheck')}>
                      <Icon className={cls("mr-2", batchQualityChecking.value ? 'animate-pulse' : '')} name="shield" size="md" />
                      {" "}
                      {t('admin.proxies.batchQualityCheck')}
                    </button>
                    <button className="btn btn-danger"
                      onClick={openBatchDelete}
                      disabled={selectedCount.value === 0}
                      title={t('admin.proxies.batchDeleteAction')}>
                      <Icon className="mr-2" name="trash" size="md" />
                      {" "}
                      {t('admin.proxies.batchDeleteAction')}
                    </button>
                    <button className="btn btn-secondary" onClick={() => showImportData.value = true}>{t('admin.proxies.dataImport')}</button>
                    <button className="btn btn-secondary" onClick={() => showExportDataDialog.value = true}>
                      {selectedCount.value > 0 ? t('admin.proxies.dataExportSelected') : t('admin.proxies.dataExport')}
                    </button>
                    <button className="btn btn-primary" onClick={() => showCreateModal.value = true}><Icon className="mr-2" name="plus" size="md" />{" "}{t('admin.proxies.createProxy')}</button>
                  </div>
                </div></Fragment>}
              table={<Fragment><div className="flex min-h-0 flex-1 flex-col overflow-hidden" ref={__refSetter(proxyTableRef)}>
                  <DataTable columns={columns.value}
                    data={proxies.value}
                    loading={loading.value}
                    serverSideSort={true}
                    defaultSortKey="id"
                    defaultSortOrder="desc"
                    onSortChange={handleSort}
                    slots={{ "header-select": () => (<Fragment><input className="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={allVisibleSelected.value}
                        onClick={($event: any) => { $event.stopPropagation() }}
                        onChange={($event: any) => toggleSelectAllVisible($event)} /></Fragment>), "cell-select": ({ row }: any) => (<Fragment><input className="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={selectedProxyIds.value.has(row.id)}
                        onClick={($event: any) => { $event.stopPropagation() }}
                        onChange={($event: any) => toggleSelectRow(row.id, $event)} /></Fragment>), "cell-name": ({ value }: any) => (<Fragment><span className="font-medium text-gray-900 dark:text-white">{value}</span></Fragment>), "cell-protocol": ({ value }: any) => (<Fragment>{value ? <span className={cls(['badge', value.startsWith('socks5') ? 'badge-primary' : 'badge-gray'])}>{value.toUpperCase()}</span> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-address": ({ row }: any) => (<Fragment><div className="flex items-center gap-1.5">
                        <code className="code text-xs">{row.host}:{row.port}</code>
                        <div className="relative">
                          <button className="rounded p-0.5 hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                            type="button"
                            title={t('admin.proxies.copyProxyUrl')}
                            onClick={($event: any) => { $event.stopPropagation(); copyProxyUrl(row) }}
                            onContextMenu={($event: any) => { $event.preventDefault(); toggleCopyMenu(row.id) }}><Icon name="copy" size="sm" /></button>
                          {copyMenuProxyId.value === row.id ? <div className="absolute left-0 top-full z-50 mt-1 w-auto min-w-[180px] space-y-0.5 border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
                              {vFor(getCopyFormats(row), (fmt) => (<button className="flex w-full items-center gap-2 rounded-[var(--surface-radius-item)] px-3 py-1.5 text-left text-xs hover:surface-hover surface-control"
                                  onClick={($event: any) => { $event.stopPropagation(); copyFormat(fmt.value) }}
                                  key={fmt.label}><span className="truncate font-mono surface-muted">{fmt.label}</span></button>))}
                            </div> : null}
                        </div>
                      </div></Fragment>), "cell-auth": ({ row }: any) => (<Fragment>{row.username || row.password ? <div className="flex items-center gap-1.5">
                          <div className="flex flex-col text-xs">
                            {row.username ? <span className="surface-muted">{row.username}</span> : null}
                            {row.password ? <span className="font-mono surface-muted">{visiblePasswordIds.has(row.id) ? row.password : '••••••'}</span> : null}
                          </div>
                          {row.password ? <button className="ml-1 rounded p-0.5 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                              type="button"
                              onClick={($event: any) => { $event.stopPropagation(); visiblePasswordIds.has(row.id) ? visiblePasswordIds.delete(row.id) : visiblePasswordIds.add(row.id) }}><Icon name={visiblePasswordIds.has(row.id) ? 'eyeOff' : 'eye'} size="sm" /></button> : null}
                        </div> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-location": ({ row }: any) => (<Fragment><div className="flex items-center gap-2">
                        {row.country_code ? <img className="h-4 w-6 rounded-sm" src={flagUrl(row.country_code)} alt={row.country || row.country_code} /> : null}
                        {formatLocation(row) ? <span className="text-sm surface-muted">{formatLocation(row)}</span> : <span className="text-sm surface-muted">-</span>}
                      </div></Fragment>), "cell-account_count": ({ row, value }: any) => (<Fragment>{(value || 0) > 0 ? <button className="inline-flex items-center rounded px-2 py-0.5 text-xs font-medium text-primary-700 hover:surface-hover dark:text-primary-300 dark:hover:bg-dark-500 surface-control"
                          type="button"
                          onClick={() => openAccountsModal(row)}>{t('admin.groups.accountsCount', { count: value || 0 })}</button> : <span className="inline-flex items-center rounded surface-inset px-2 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-300">{t('admin.groups.accountsCount', { count: 0 })}</span>}</Fragment>), "cell-latency": ({ row }: any) => (<Fragment><div className="flex flex-col gap-1">
                        {row.latency_status === 'failed' ? <span className="badge badge-danger" title={row.latency_message || undefined}>{t('admin.proxies.latencyFailed')}</span> : typeof row.latency_ms === 'number' ? <span className={cls(['badge', row.latency_ms < 200 ? 'badge-success' : 'badge-warning'])}>{row.latency_ms}{"ms "}</span> : <span className="text-sm surface-muted">-</span>}
                        {typeof row.quality_checked === 'number' ? <div className="flex items-center gap-1 text-xs surface-muted" title={row.quality_summary || undefined}>
                            <span>
                              {t('admin.proxies.qualityInline', { grade: row.quality_grade || '-', score: row.quality_score ?? '-' })}
                            </span>
                            <span className={cls("badge", qualityOverallClass(row.quality_status))}>{qualityOverallLabel(row.quality_status)}</span>
                          </div> : null}
                      </div></Fragment>), "cell-expiry": ({ row }: any) => (<Fragment>{!row.expires_at ? <span className="text-sm surface-muted">{t('admin.proxies.neverExpires')}</span> : <div className="flex flex-col text-xs">
                          <span className="surface-muted">{formatDateTime(row.expires_at)}</span>
                          <span className={cls(expiryBadgeClass(row))}>{expiryLabel(row)}</span>
                        </div>}</Fragment>), "cell-created_at": ({ row }: any) => (<Fragment><span className="text-xs surface-muted">{formatDateTime(row.created_at)}</span></Fragment>), "cell-status": ({ value }: any) => (<Fragment><span className={cls([
                      'badge',
                      value === 'active' ? 'badge-success' : value === 'expired' ? 'badge-danger' : 'badge-danger'
                    ])}>{t('admin.accounts.status.' + value)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
                        <button className="table-action"
                          onClick={() => handleTestConnection(row)}
                          disabled={testingProxyIds.value.has(row.id)}>
                          {testingProxyIds.value.has(row.id) ? <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon name="checkCircle" size="sm" />}
                          <span className="text-xs">{t('admin.proxies.testConnection')}</span>
                        </button>
                        <button className="table-action" onClick={() => handleEdit(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
                        <ActionMenu items={proxyRowActions(row)} onSelect={($event: any) => handleProxyRowAction(row, $event)} />
                      </div></Fragment>), "empty": () => (<Fragment><VueEmptyState title={t('admin.proxies.noProxiesYet')}
                        description={t('admin.proxies.createFirstProxy')}
                        actionText={t('admin.proxies.createProxy')}
                        onAction={() => showCreateModal.value = true} /></Fragment>) }} />
                </div></Fragment>}
              pagination={<Fragment>{pagination.total > 0 ? <Pagination page={pagination.page}
                    total={pagination.total}
                    pageSize={pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <BaseDialog open={showCreateModal.value}
              title={t('admin.proxies.createProxy')}
              width="normal"
              onClose={closeCreateModal}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeCreateModal} type="button">{t('common.cancel')}</button>
                  {createMode.value === 'standard' ? <button className="btn btn-primary" type="submit" form="create-proxy-form" disabled={submitting.value}>
                      {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {submitting.value ? t('admin.proxies.creating') : t('common.create')}
                    </button> : <button className="btn btn-primary"
                      onClick={handleBatchCreate}
                      type="button"
                      disabled={submitting.value || batchParseResult.valid === 0}>
                      {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {submitting.value
                      ? t('admin.proxies.importing')
                      : t('admin.proxies.importProxies', { count: batchParseResult.valid })}
                    </button>}
                </div></Fragment>}>
              <div className="mb-6 flex items-center justify-between gap-3">
                <div className="card-tabs" role="tablist" aria-label={t('admin.proxies.createProxy')}>
                  <button className="card-tab"
                    type="button"
                    role="tab"
                    aria-selected={createMode.value === 'standard'}
                    onClick={() => createMode.value = 'standard'}>
                    <Icon className="mr-1.5 inline" name="plus" size="sm" />
                    {" "}
                    {t('admin.proxies.standardAdd')}
                  </button>
                  <button className="card-tab"
                    type="button"
                    role="tab"
                    aria-selected={createMode.value === 'batch'}
                    onClick={() => createMode.value = 'batch'}>
                    <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                      <path strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z"></path>
                    </svg>
                    {" "}
                    {t('admin.proxies.batchAdd')}
                  </button>
                </div>
              </div>
              {createMode.value === 'standard' ? <form className="space-y-5"
                  id="create-proxy-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleCreateProxy() }}>
                  <div>
                    <label className="input-label">{t('admin.proxies.name')}</label>
                    <input className="input"
                      type="text"
                      required
                      placeholder={t('admin.proxies.enterProxyName')}
                      value={createForm.name ?? ''}
                      onChange={($event: any) => { createForm.name = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.protocol')}</label>
                    <Select options={protocolSelectOptions.value} value={createForm.protocol} onChange={(v: any) => { createForm.protocol = v }} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.proxies.host')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.proxies.form.hostPlaceholder')}
                        value={createForm.host ?? ''}
                        onChange={($event: any) => { createForm.host = $event.target.value }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.port')}</label>
                      <input className="input"
                        type="number"
                        required
                        min="1"
                        max="65535"
                        placeholder={t('admin.proxies.form.portPlaceholder')}
                        value={createForm.port ?? ''}
                        onChange={($event: any) => { createForm.port = toNumber($event.target.value) }} />
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.username')}</label>
                    <input className="input"
                      type="text"
                      placeholder={t('admin.proxies.optionalAuth')}
                      value={createForm.username ?? ''}
                      onChange={($event: any) => { createForm.username = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.password')}</label>
                    <div className="relative">
                      <input className="input pr-10"
                        type={createPasswordVisible.value ? 'text' : 'password'}
                        placeholder={t('admin.proxies.optionalAuth')}
                        value={createForm.password ?? ''}
                        onChange={($event: any) => { createForm.password = $event.target.value }} />
                      <button className="absolute right-3 top-1/2 -translate-y-1/2 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                        type="button"
                        onClick={() => createPasswordVisible.value = !createPasswordVisible.value}><Icon name={createPasswordVisible.value ? 'eyeOff' : 'eye'} size="md" /></button>
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.expiresAt')}</label>
                    <div className="mb-2 flex flex-wrap gap-2">
                      {vFor(EXPIRY_PRESETS, (d) => (<button className={cls("btn btn-sm", createForm.expires_at === addDaysToBase('', d) ? 'btn-primary' : 'btn-secondary')}
                          type="button"
                          onClick={() => createExpiresDays.value = d}
                          key={d}>{t('admin.proxies.nDays', { days: d })}</button>))}
                    </div>
                    <input className="input mb-2"
                      type="number"
                      min="0"
                      placeholder={t('admin.proxies.expiryDaysPlaceholder')}
                      value={createExpiresDays.value ?? ''}
                      onChange={($event: any) => { createExpiresDays.value = toNumber($event.target.value) }} />
                    <DateTimePicker className="input"
                      aria-label={t('admin.proxies.expiresAt')}
                      type="date"
                      max="9999-12-31"
                      value={createForm.expires_at}
                      onChange={(v: any) => { createForm.expires_at = v }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.fallbackMode')}</label>
                    <Select options={[
                  { label: t('admin.proxies.fallbackNone'), value: 'none' },
                  { label: t('admin.proxies.fallbackProxy'), value: 'proxy' },
                  { label: t('admin.proxies.fallbackDirect'), value: 'direct' },
                ]}
                      value={createForm.fallback_mode}
                      onChange={(v: any) => { createForm.fallback_mode = v }} />
                  </div>
                  {createForm.fallback_mode === 'proxy' ? <div>
                      <label className="input-label">{t('admin.proxies.backupProxy')}</label>
                      <Select options={backupProxyOptions()}
                        value={createForm.backup_proxy_id}
                        onChange={(v: any) => { createForm.backup_proxy_id = v }} />
                    </div> : null}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="input-label">{t('admin.proxies.egressTimezone')}</label>
                      <Select options={egressTimezoneOptions.value}
                        searchable
                        value={createForm.egress_timezone}
                        onChange={(v: any) => { createForm.egress_timezone = v }} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressTimezoneHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.egressCountry')}</label>
                      <Select options={egressCountryOptions.value}
                        searchable
                        value={createForm.egress_country}
                        onChange={(v: any) => { createForm.egress_country = v }} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressCountryHint')}</p>
                    </div>
                  </div>
                </form> : <div className="space-y-5">
                  <div>
                    <label className="input-label">{t('admin.proxies.batchInput')}</label>
                    <textarea className="input font-mono text-sm"
                      rows={10}
                      placeholder={t('admin.proxies.batchInputPlaceholder')}
                      onInput={parseBatchInput}
                      value={batchInput.value ?? ''}
                      onChange={($event: any) => { batchInput.value = $event.target.value }}></textarea>
                    <p className="input-hint mt-2">{t('admin.proxies.batchInputHint')}</p>
                  </div>
                  {batchParseResult.total > 0 ? <div className="rounded-lg surface-inset p-4">
                      <div className="flex items-center gap-4 text-sm">
                        <div className="flex items-center gap-1.5">
                          <Icon className="text-primary-500" name="checkCircle" size="sm" strokeWidth={2} />
                          <span className="surface-muted">{t('admin.proxies.parsedCount', { count: batchParseResult.valid })}</span>
                        </div>
                        {batchParseResult.invalid > 0 ? <div className="flex items-center gap-1.5">
                            <Icon className="text-amber-500" name="exclamationCircle" size="sm" strokeWidth={2} />
                            <span className="text-amber-600 dark:text-amber-400">{t('admin.proxies.invalidCount', { count: batchParseResult.invalid })}</span>
                          </div> : null}
                        {batchParseResult.duplicate > 0 ? <div className="flex items-center gap-1.5">
                            <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75"></path>
                            </svg>
                            <span className="surface-muted">{t('admin.proxies.duplicateCount', { count: batchParseResult.duplicate })}</span>
                          </div> : null}
                      </div>
                    </div> : null}
                </div>}
            </BaseDialog>
      <BaseDialog open={showEditModal.value}
              title={t('admin.proxies.editProxy')}
              width="normal"
              onClose={closeEditModal}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeEditModal} type="button">{t('common.cancel')}</button>
                  {editingProxy.value ? <button className="btn btn-primary" type="submit" form="edit-proxy-form" disabled={submitting.value}>
                      {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {submitting.value ? t('admin.proxies.updating') : t('common.update')}
                    </button> : null}
                </div></Fragment>}>
              {editingProxy.value ? <form className="space-y-5"
                  id="edit-proxy-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleUpdateProxy() }}>
                  <div>
                    <label className="input-label">{t('admin.proxies.name')}</label>
                    <input className="input"
                      type="text"
                      required
                      value={editForm.name ?? ''}
                      onChange={($event: any) => { editForm.name = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.protocol')}</label>
                    <Select options={protocolSelectOptions.value} value={editForm.protocol} onChange={(v: any) => { editForm.protocol = v }} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.proxies.host')}</label>
                      <input className="input"
                        type="text"
                        required
                        value={editForm.host ?? ''}
                        onChange={($event: any) => { editForm.host = $event.target.value }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.port')}</label>
                      <input className="input"
                        type="number"
                        required
                        min="1"
                        max="65535"
                        value={editForm.port ?? ''}
                        onChange={($event: any) => { editForm.port = toNumber($event.target.value) }} />
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.username')}</label>
                    <input className="input"
                      type="text"
                      value={editForm.username ?? ''}
                      onChange={($event: any) => { editForm.username = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.password')}</label>
                    <div className="relative">
                      <input className="input pr-10"
                        type={editPasswordVisible.value ? 'text' : 'password'}
                        placeholder={t('admin.proxies.leaveEmptyToKeep')}
                        onInput={() => editPasswordDirty.value = true}
                        value={editForm.password ?? ''}
                        onChange={($event: any) => { editForm.password = $event.target.value }} />
                      <button className="absolute right-3 top-1/2 -translate-y-1/2 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                        type="button"
                        onClick={() => editPasswordVisible.value = !editPasswordVisible.value}><Icon name={editPasswordVisible.value ? 'eyeOff' : 'eye'} size="md" /></button>
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.status')}</label>
                    <Select options={editStatusOptions.value} value={editForm.status} onChange={(v: any) => { editForm.status = v }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.expiresAt')}</label>
                    <div className="mb-2 flex flex-wrap gap-2">
                      {vFor(EXPIRY_PRESETS, (d) => (<button className={cls("btn btn-sm", editForm.expires_at === addDaysToBase(editBaseDate.value, d) ? 'btn-primary' : 'btn-secondary')}
                          type="button"
                          onClick={() => editExpiresDays.value = d}
                          key={d}>{t('admin.proxies.nDays', { days: d })}</button>))}
                    </div>
                    <input className="input mb-2"
                      type="number"
                      min="0"
                      placeholder={t('admin.proxies.expiryDaysPlaceholder')}
                      value={editExpiresDays.value ?? ''}
                      onChange={($event: any) => { editExpiresDays.value = toNumber($event.target.value) }} />
                    <DateTimePicker className="input"
                      aria-label={t('admin.proxies.expiresAt')}
                      type="date"
                      max="9999-12-31"
                      value={editForm.expires_at}
                      onChange={(v: any) => { editForm.expires_at = v }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.fallbackMode')}</label>
                    <Select options={[
                  { label: t('admin.proxies.fallbackNone'), value: 'none' },
                  { label: t('admin.proxies.fallbackProxy'), value: 'proxy' },
                  { label: t('admin.proxies.fallbackDirect'), value: 'direct' },
                ]}
                      value={editForm.fallback_mode}
                      onChange={(v: any) => { editForm.fallback_mode = v }} />
                  </div>
                  {editForm.fallback_mode === 'proxy' ? <div>
                      <label className="input-label">{t('admin.proxies.backupProxy')}</label>
                      <Select options={backupProxyOptions(editingProxy.value?.id)}
                        value={editForm.backup_proxy_id}
                        onChange={(v: any) => { editForm.backup_proxy_id = v }} />
                    </div> : null}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="input-label">{t('admin.proxies.egressTimezone')}</label>
                      <Select options={egressTimezoneOptions.value}
                        searchable
                        value={editForm.egress_timezone}
                        onChange={(v: any) => { editForm.egress_timezone = v }} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressTimezoneHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.egressCountry')}</label>
                      <Select options={egressCountryOptions.value}
                        searchable
                        value={editForm.egress_country}
                        onChange={(v: any) => { editForm.egress_country = v }} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressCountryHint')}</p>
                    </div>
                  </div>
                </form> : null}
            </BaseDialog>
      <ConfirmDialog open={showDeleteDialog.value}
              title={t('admin.proxies.deleteProxy')}
              message={t('admin.proxies.deleteConfirm', { name: deletingProxy.value?.name })}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmDelete}
              onClose={() => showDeleteDialog.value = false} />
      <ConfirmDialog open={showBatchDeleteDialog.value}
              title={t('admin.proxies.batchDelete')}
              message={t('admin.proxies.batchDeleteConfirm', { count: selectedCount.value })}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmBatchDelete}
              onClose={() => showBatchDeleteDialog.value = false} />
      <ConfirmDialog open={showExportDataDialog.value}
              title={t('admin.proxies.dataExport')}
              message={t('admin.proxies.dataExportConfirmMessage')}
              confirmText={t('admin.proxies.dataExportConfirm')}
              cancelText={t('common.cancel')}
              onConfirm={handleExportData}
              onClose={() => showExportDataDialog.value = false} />
      <ImportDataModal show={showImportData.value} onClose={() => showImportData.value = false} onImported={handleDataImported} />
      <BaseDialog open={showQualityReportDialog.value}
              title={t('admin.proxies.qualityReportTitle')}
              width="normal"
              onClose={closeQualityReportDialog}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={closeQualityReportDialog}>{t('common.close')}</button>
                </div></Fragment>}>
              {qualityReport.value ? <div className="space-y-4">
                  <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm surface-muted">{qualityReportProxy.value?.name || '-'}</div>
                        <div className="mt-1 text-sm surface-muted">{qualityReport.value.summary}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-2xl font-semibold text-gray-900 dark:text-white">{qualityReport.value.score}</div>
                        <div className="text-xs surface-muted">{t('admin.proxies.qualityGrade', { grade: qualityReport.value.grade })}</div>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs surface-muted">
                      <div>{t('admin.proxies.qualityExitIP')}{": "}{qualityReport.value.exit_ip || '-'}</div>
                      <div>{t('admin.proxies.qualityCountry')}{": "}{qualityReport.value.country || '-'}</div>
                      <div>
                        {t('admin.proxies.qualityBaseLatency')}
                        {": "}
                        {typeof qualityReport.value.base_latency_ms === 'number' ? `${qualityReport.value.base_latency_ms}ms` : '-'}
                      </div>
                      <div>
                        {t('admin.proxies.qualityCheckedAt')}
                        {": "}
                        {new Date(qualityReport.value.checked_at * 1000).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div className="record-table-scroll max-h-80 overflow-auto rounded-lg border border-[var(--surface-edge)]">
                    <table className="record-table min-w-full divide-y divide-[var(--surface-edge)] text-sm">
                      <thead className="text-xs uppercase surface-muted">
                        <tr>
                          <th className="whitespace-nowrap px-3 py-2 text-left">{t('admin.proxies.qualityTableTarget')}</th>
                          <th className="whitespace-nowrap px-3 py-2 text-left">{t('admin.proxies.qualityTableStatus')}</th>
                          <th className="whitespace-nowrap px-3 py-2 text-left">HTTP</th>
                          <th className="whitespace-nowrap px-3 py-2 text-left">{t('admin.proxies.qualityTableLatency')}</th>
                          <th className="px-3 py-2 text-left">{t('admin.proxies.qualityTableMessage')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {vFor(qualityReport.value.items, (item) => (<tr key={item.target}>
                            <td className="whitespace-nowrap px-3 py-2 text-gray-900 dark:text-white">{qualityTargetLabel(item.target)}</td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span className={cls("badge whitespace-nowrap", qualityStatusClass(item.status))}>{qualityStatusLabel(item.status)}</span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 surface-muted">{item.http_status ?? '-'}</td>
                            <td className="whitespace-nowrap px-3 py-2 surface-muted">{typeof item.latency_ms === 'number' ? `${item.latency_ms}ms` : '-'}</td>
                            <td className="px-3 py-2 surface-muted">
                              <span>{item.message || '-'}</span>
                              {item.cf_ray ? <span className="ml-1 text-xs surface-muted">{"(cf-ray: "}{item.cf_ray})</span> : null}
                            </td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>
                </div> : null}
            </BaseDialog>
      <BaseDialog open={showAccountsModal.value}
              title={t('admin.proxies.accountsTitle', { name: accountsProxy.value?.name || '' })}
              width="normal"
              onClose={closeAccountsModal}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={closeAccountsModal}>{t('common.close')}</button>
                </div></Fragment>}>
              {accountsLoading.value ? <div className="flex items-center justify-center py-8 text-sm surface-muted"><Icon className="mr-2 animate-spin" name="refresh" size="md" />{" "}{t('common.loading')}</div> : proxyAccounts.value.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.proxies.accountsEmpty')}</div> : <div className="record-table-scroll table-container max-h-80 overflow-auto">
                  <table className="record-table record-table-compact min-w-full divide-y divide-[var(--surface-edge)] text-sm">
                    <thead className="text-xs uppercase surface-muted">
                      <tr>
                        <th className="px-4 py-2 text-left">{t('admin.proxies.accountName')}</th>
                        <th className="px-4 py-2 text-left">{t('admin.accounts.columns.platformType')}</th>
                        <th className="px-4 py-2 text-left">{t('admin.proxies.accountNotes')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--surface-edge)]">
                      {vFor(proxyAccounts.value, (account) => (<tr key={account.id}>
                          <td className="px-4 py-2 font-medium text-gray-900 dark:text-white">{account.name}</td>
                          <td className="px-4 py-2"><PlatformTypeBadge platform={account.platform} type={account.type} /></td>
                          <td className="px-4 py-2 surface-muted">{account.notes || '-'}</td>
                        </tr>))}
                    </tbody>
                  </table>
                </div>}
            </BaseDialog>
    </>
  )
}
