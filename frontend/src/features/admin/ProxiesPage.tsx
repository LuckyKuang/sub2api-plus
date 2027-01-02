/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { Proxy, ProxyAccountSummary, ProxyProtocol, ProxyQualityCheckResult } from '@/types'
import { getTimezoneOptions } from '@/utils/timezones'
import { getCountryOptions } from '@/utils/countries'
import { useClipboard } from '@/hooks/useClipboard'
import { useSwipeSelect } from '@/hooks/useSwipeSelect'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { formatDateTime } from '@/utils/format'
import { proxyExpiryBadgeClass, proxyExpiryLabelKey } from '@/utils/proxyExpiry'
import { proxyTestSnapshot } from '@/utils/proxyTestSnapshot'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn as Column } from '@/components/common/DataTable'
import { ActionMenu, type ActionMenuItem } from '@/components/common/ActionMenu'
import EmptyStateAdapter from '@/components/common/EmptyStateAdapter'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { ConfirmDialog } from '@/components/common/overlay'
import ImportDataModal from '@/components/admin/proxy/ImportDataModal'
import PlatformTypeBadge from '@/components/common/PlatformTypeBadge'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'

type ProbeRun<T> = { snapshot?: string; promise: Promise<T | null> }

const EXPIRY_PRESETS = [7, 30, 90, 180]

interface BatchParseProxy {
  protocol: ProxyProtocol
  host: string
  port: number
  username: string
  password: string
}

interface BatchParseResult {
  total: number
  valid: number
  invalid: number
  duplicate: number
  proxies: BatchParseProxy[]
}

interface CreateFormState {
  name: string
  protocol: ProxyProtocol
  host: string
  port: number
  username: string
  password: string
  expires_at: string
  fallback_mode: 'none' | 'proxy' | 'direct'
  backup_proxy_id: number | null
  expiry_warn_days: number
  egress_timezone: string
  egress_country: string
}

interface EditFormState {
  name: string
  protocol: ProxyProtocol
  host: string
  port: number
  username: string
  password: string
  status: 'active' | 'inactive' | 'expired'
  expires_at: string
  fallback_mode: 'none' | 'proxy' | 'direct'
  backup_proxy_id: number | null
  expiry_warn_days: number
  egress_timezone: string
  egress_country: string
}

interface ProxiesState {
  proxies: Proxy[]
  visiblePasswordIds: Set<number>
  copyMenuProxyId: number | null
  loading: boolean
  searchQuery: string
  filters: { protocol: string; status: string }
  pagination: { page: number; page_size: number; total: number; pages: number }
  sortState: { sort_by: string; sort_order: 'asc' | 'desc' }
  showCreateModal: boolean
  createPasswordVisible: boolean
  showEditModal: boolean
  editPasswordVisible: boolean
  editPasswordDirty: boolean
  showImportData: boolean
  showDeleteDialog: boolean
  showBatchDeleteDialog: boolean
  batchDeleting: boolean
  showExportDataDialog: boolean
  exportSelectedOnly: boolean
  showAccountsModal: boolean
  submitting: boolean
  exportingData: boolean
  testingProxyIds: Set<number>
  qualityCheckingProxyIds: Set<number>
  batchTesting: boolean
  batchQualityChecking: boolean
  selectedIds: Set<number>
  accountsProxy: Proxy | null
  proxyAccounts: ProxyAccountSummary[]
  accountsLoading: boolean
  editingProxy: Proxy | null
  deletingProxy: Proxy | null
  showQualityReportDialog: boolean
  qualityReportProxy: Proxy | null
  qualityReport: ProxyQualityCheckResult | null
  createMode: 'standard' | 'batch'
  batchInput: string
  batchParseResult: BatchParseResult
  createForm: CreateFormState
  editForm: EditFormState
  allProxiesForBackup: Proxy[]
}

function emptyCreateForm(): CreateFormState {
  return {
    name: '',
    protocol: 'http',
    host: '',
    port: 8080,
    username: '',
    password: '',
    expires_at: '',
    fallback_mode: 'none',
    backup_proxy_id: null,
    expiry_warn_days: 7,
    egress_timezone: '',
    egress_country: '',
  }
}

function emptyEditForm(): EditFormState {
  return {
    name: '',
    protocol: 'http',
    host: '',
    port: 8080,
    username: '',
    password: '',
    status: 'active',
    expires_at: '',
    fallback_mode: 'none',
    backup_proxy_id: null,
    expiry_warn_days: 7,
    egress_timezone: '',
    egress_country: '',
  }
}

function createInitialState(): ProxiesState {
  return {
    proxies: [],
    visiblePasswordIds: new Set(),
    copyMenuProxyId: null,
    loading: false,
    searchQuery: '',
    filters: { protocol: '', status: '' },
    pagination: { page: 1, page_size: getPersistedPageSize(), total: 0, pages: 0 },
    sortState: { sort_by: 'id', sort_order: 'desc' },
    showCreateModal: false,
    createPasswordVisible: false,
    showEditModal: false,
    editPasswordVisible: false,
    editPasswordDirty: false,
    showImportData: false,
    showDeleteDialog: false,
    showBatchDeleteDialog: false,
    batchDeleting: false,
    showExportDataDialog: false,
    exportSelectedOnly: false,
    showAccountsModal: false,
    submitting: false,
    exportingData: false,
    testingProxyIds: new Set(),
    qualityCheckingProxyIds: new Set(),
    batchTesting: false,
    batchQualityChecking: false,
    selectedIds: new Set(),
    accountsProxy: null,
    proxyAccounts: [],
    accountsLoading: false,
    editingProxy: null,
    deletingProxy: null,
    showQualityReportDialog: false,
    qualityReportProxy: null,
    qualityReport: null,
    createMode: 'standard',
    batchInput: '',
    batchParseResult: { total: 0, valid: 0, invalid: 0, duplicate: 0, proxies: [] },
    createForm: emptyCreateForm(),
    editForm: emptyEditForm(),
    allProxiesForBackup: [],
  }
}

// Parse proxy URL: protocol://user:pass@host:port or protocol://host:port
// Host may be a domain, IPv4, or bracketed IPv6 ([2001:db8::1]).
function parseProxyUrl(line: string): BatchParseProxy | null {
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

function summarizeQualityStatus(result: ProxyQualityCheckResult): Proxy['quality_status'] {
  if (result.challenge_count > 0) return 'challenge'
  if (result.failed_count > 0) return 'failed'
  if (result.warn_count > 0) return 'warn'
  return 'healthy'
}

function formatExportTimestamp() {
  const now = new Date()
  const pad2 = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
}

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

export default function ProxiesView() {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en'
  const [state, setState] = useState<ProxiesState>(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<ProxiesState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const updateFilters = (patch: Partial<ProxiesState['filters']>) => {
    update({ filters: { ...stateRef.current.filters, ...patch } })
  }
  const updatePagination = (patch: Partial<ProxiesState['pagination']>) => {
    update({ pagination: { ...stateRef.current.pagination, ...patch } })
  }
  const updateCreateForm = (patch: Partial<CreateFormState>) => {
    update({ createForm: { ...stateRef.current.createForm, ...patch } })
  }
  const updateEditForm = (patch: Partial<EditFormState>) => {
    update({ editForm: { ...stateRef.current.editForm, ...patch } })
  }

  // 出口时区/国家下拉选项：首项为空值（跟随上级），其余来自 IANA/ISO 全量数据。
  const egressTimezoneOptions = [
    { label: t('admin.proxies.egressTimezoneNone'), value: '' },
    ...getTimezoneOptions(),
  ]
  const egressCountryOptions = [
    { label: t('admin.proxies.egressCountryNone'), value: '' },
    ...getCountryOptions(locale || 'en'),
  ]
  const { copyToClipboard } = useClipboard()

  const columns: Column<Proxy>[] = [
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
  ]

  // Filter options
  const protocolOptions = [
    { value: '', label: t('admin.proxies.allProtocols') },
    { value: 'http', label: 'HTTP' },
    { value: 'https', label: 'HTTPS' },
    { value: 'socks5', label: 'SOCKS5' },
    { value: 'socks5h', label: 'SOCKS5H' }
  ]

  const statusOptions = [
    { value: '', label: t('admin.proxies.allStatus') },
    { value: 'active', label: t('admin.accounts.status.active') },
    { value: 'inactive', label: t('admin.accounts.status.inactive') },
    { value: 'expired', label: t('admin.proxies.expired') }
  ]

  // Form options
  const protocolSelectOptions = [
    { value: 'http', label: t('admin.proxies.protocols.http') },
    { value: 'https', label: t('admin.proxies.protocols.https') },
    { value: 'socks5', label: t('admin.proxies.protocols.socks5') },
    { value: 'socks5h', label: t('admin.proxies.protocols.socks5h') }
  ]

  const editStatusOptions = [
    { value: 'active', label: t('admin.accounts.status.active') },
    { value: 'inactive', label: t('admin.accounts.status.inactive') }
  ]

  // Selection helpers (mirroring useTableSelection semantics)
  const isSelected = (id: number) => stateRef.current.selectedIds.has(id)
  const select = (id: number) => {
    const current = stateRef.current.selectedIds
    if (current.has(id)) return
    const next = new Set(current)
    next.add(id)
    update({ selectedIds: next })
  }
  const deselect = (id: number) => {
    const current = stateRef.current.selectedIds
    if (!current.has(id)) return
    const next = new Set(current)
    next.delete(id)
    update({ selectedIds: next })
  }
  const removeSelectedProxies = (ids: number[]) => {
    if (!ids.length) return
    const current = stateRef.current.selectedIds
    if (!current.size) return
    const next = new Set(current)
    let changed = false
    ids.forEach(id => { if (next.delete(id)) changed = true })
    if (changed) update({ selectedIds: next })
  }
  const toggleVisible = (checked: boolean) => {
    const next = new Set(stateRef.current.selectedIds)
    stateRef.current.proxies.forEach(proxy => {
      if (checked) next.add(proxy.id)
      else next.delete(proxy.id)
    })
    update({ selectedIds: next })
  }
  const batchUpdate = (updater: (draft: Set<number>) => void) => {
    const draft = new Set(stateRef.current.selectedIds)
    updater(draft)
    update({ selectedIds: draft })
  }

  const proxyTableRef = useRef<HTMLDivElement | null>(null)
  useSwipeSelect(proxyTableRef, {
    isSelected,
    select,
    deselect,
    batchUpdate
  })

  const selectedCount = state.selectedIds.size
  const allVisibleSelected = state.proxies.length > 0 && state.proxies.every(proxy => state.selectedIds.has(proxy.id))

  const connectionRuns = useRef(new Map<number, ProbeRun<Awaited<ReturnType<typeof adminAPI.proxies.testProxy>>>>())
  const qualityRuns = useRef(new Map<number, ProbeRun<ProxyQualityCheckResult>>())
  const disposed = useRef(false)
  const abortController = useRef<AbortController | null>(null)
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const loadBackupProxyOptions = async () => {
    try {
      update({ allProxiesForBackup: await adminAPI.proxies.getAllWithCount() })
    } catch (error) {
      update({ allProxiesForBackup: [] })
      useAppStore.getState().showError(t('admin.proxies.failedToLoad'))
    }
  }
  const backupProxyOptions = (excludeId?: number) =>
    stateRef.current.allProxiesForBackup
      .filter(p => p.id !== excludeId)
      .map(p => ({ label: `${p.name} (${p.host}:${p.port})`, value: p.id }))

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

  const buildProxyQueryFilters = () => {
    const current = stateRef.current
    return {
      protocol: current.filters.protocol || undefined,
      status: (current.filters.status || undefined) as 'active' | 'inactive' | 'expired' | undefined,
      search: current.searchQuery.trim() || undefined,
      sort_by: current.sortState.sort_by,
      sort_order: current.sortState.sort_order
    }
  }

  const loadProxies = async () => {
    if (disposed.current) return
    if (abortController.current) {
      abortController.current.abort()
    }
    const currentAbortController = new AbortController()
    abortController.current = currentAbortController
    update({ loading: true })
    try {
      const current = stateRef.current
      const response = await adminAPI.proxies.list(
        current.pagination.page,
        current.pagination.page_size,
        buildProxyQueryFilters(),
        { signal: currentAbortController.signal }
      )
      if (currentAbortController.signal.aborted || abortController.current !== currentAbortController) {
        return
      }
      update({
        proxies: response.items,
        pagination: { ...stateRef.current.pagination, total: response.total, pages: response.pages }
      })
    } catch (error) {
      if (isAbortError(error)) {
        return
      }
      useAppStore.getState().showError(t('admin.proxies.failedToLoad'))
      console.error('Error loading proxies:', error)
    } finally {
      if (abortController.current === currentAbortController) {
        update({ loading: false })
        abortController.current = null
      }
    }
  }

  const handleFilterChange = () => {
    updatePagination({ page: 1 })
    void loadProxies()
  }

  const handleSearch = () => {
    clearTimeout(searchTimeout.current)
    searchTimeout.current = setTimeout(() => {
      updatePagination({ page: 1 })
      void loadProxies()
    }, 300)
  }

  const handlePageChange = (page: number) => {
    updatePagination({ page })
    void loadProxies()
  }

  const handlePageSizeChange = (pageSize: number) => {
    updatePagination({ page_size: pageSize, page: 1 })
    void loadProxies()
  }

  const handleSort = (key: string, order: 'asc' | 'desc') => {
    update({
      sortState: { sort_by: key, sort_order: order },
      pagination: { ...stateRef.current.pagination, page: 1 }
    })
    void loadProxies()
  }

  const closeCreateModal = () => {
    update({
      showCreateModal: false,
      createMode: 'standard',
      createForm: emptyCreateForm(),
      createPasswordVisible: false,
      batchInput: '',
      batchParseResult: { total: 0, valid: 0, invalid: 0, duplicate: 0, proxies: [] },
    })
  }

  const handleDataImported = () => {
    update({ showImportData: false })
    void loadProxies()
  }

  const parseBatchInput = (rawValue?: string) => {
    const value = rawValue ?? stateRef.current.batchInput
    const lines = value.split('\n').filter((l) => l.trim())
    const seen = new Set<string>()
    const proxies: BatchParseProxy[] = []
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

    update({
      batchParseResult: { total: lines.length, valid: proxies.length, invalid, duplicate, proxies }
    })
  }

  const handleBatchCreate = async () => {
    const current = stateRef.current
    if (current.batchParseResult.valid === 0) return

    update({ submitting: true })
    try {
      const result = await adminAPI.proxies.batchCreate(current.batchParseResult.proxies)
      const created = result.created || 0
      const skipped = result.skipped || 0

      if (created > 0) {
        useAppStore.getState().showSuccess(t('admin.proxies.batchImportSuccess', { created, skipped }))
      } else {
        useAppStore.getState().showInfo(t('admin.proxies.batchImportAllSkipped', { skipped }))
      }

      closeCreateModal()
      void loadProxies()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.failedToImport'))
      console.error('Error batch creating proxies:', error)
    } finally {
      update({ submitting: false })
    }
  }

  const handleCreateProxy = async () => {
    const createForm = stateRef.current.createForm
    if (!createForm.name.trim()) {
      useAppStore.getState().showError(t('admin.proxies.nameRequired'))
      return
    }
    if (!createForm.host.trim()) {
      useAppStore.getState().showError(t('admin.proxies.hostRequired'))
      return
    }
    if (createForm.port < 1 || createForm.port > 65535) {
      useAppStore.getState().showError(t('admin.proxies.portInvalid'))
      return
    }
    update({ submitting: true })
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
      useAppStore.getState().showSuccess(t('admin.proxies.proxyCreated'))
      closeCreateModal()
      void loadProxies()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.failedToCreate'))
      console.error('Error creating proxy:', error)
    } finally {
      update({ submitting: false })
    }
  }

  const handleEdit = (proxy: Proxy) => {
    update({
      editingProxy: proxy,
      editForm: {
        name: proxy.name,
        protocol: proxy.protocol,
        host: proxy.host,
        port: proxy.port,
        username: proxy.username || '',
        password: proxy.password || '',
        status: proxy.status === 'expired' ? 'inactive' : proxy.status,
        expires_at: proxy.expires_at ? proxy.expires_at.slice(0, 10) : '',
        fallback_mode: proxy.fallback_mode || 'none',
        backup_proxy_id: proxy.backup_proxy_id ?? null,
        expiry_warn_days: proxy.expiry_warn_days ?? 7,
        egress_timezone: proxy.egress_timezone || '',
        egress_country: proxy.egress_country || '',
      },
      editPasswordVisible: false,
      editPasswordDirty: false,
      showEditModal: true,
    })
  }

  const closeEditModal = () => {
    update({
      showEditModal: false,
      editingProxy: null,
      editPasswordVisible: false,
      editPasswordDirty: false,
    })
  }

  const handleUpdateProxy = async () => {
    const current = stateRef.current
    const editingProxy = current.editingProxy
    const editForm = current.editForm
    if (!editingProxy || current.submitting) return
    if (!editForm.name.trim()) {
      useAppStore.getState().showError(t('admin.proxies.nameRequired'))
      return
    }
    if (!editForm.host.trim()) {
      useAppStore.getState().showError(t('admin.proxies.hostRequired'))
      return
    }
    if (editForm.port < 1 || editForm.port > 65535) {
      useAppStore.getState().showError(t('admin.proxies.portInvalid'))
      return
    }

    update({ submitting: true })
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
      if (current.editPasswordDirty) {
        updateData.password = editForm.password.trim()
      }

      await adminAPI.proxies.update(editingProxy.id, updateData)
      useAppStore.getState().showSuccess(t('admin.proxies.proxyUpdated'))
      closeEditModal()
      void loadProxies()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.failedToUpdate'))
      console.error('Error updating proxy:', error)
    } finally {
      update({ submitting: false })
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
    update({
      proxies: stateRef.current.proxies.map((proxy) => {
        if (proxy.id !== proxyId) return proxy
        if (result.success) {
          return {
            ...proxy,
            latency_status: 'success',
            latency_ms: result.latency_ms,
            ip_address: result.ip_address,
            country: result.country,
            country_code: result.country_code,
            region: result.region,
            city: result.city,
            latency_message: result.message,
          }
        }
        return {
          ...proxy,
          latency_status: 'failed',
          latency_ms: undefined,
          ip_address: undefined,
          country: undefined,
          country_code: undefined,
          region: undefined,
          city: undefined,
          latency_message: result.message,
        }
      })
    })
  }

  const applyQualityResult = (proxyId: number, result: ProxyQualityCheckResult) => {
    update({
      proxies: stateRef.current.proxies.map((proxy) => {
        if (proxy.id !== proxyId) return proxy
        return {
          ...proxy,
          quality_status: summarizeQualityStatus(result),
          quality_score: result.score,
          quality_grade: result.grade,
          quality_summary: result.summary,
          quality_checked: result.checked_at,
        }
      })
    })
  }

  const formatLocation = (proxy: Proxy) => {
    const parts = [proxy.country, proxy.city].filter(Boolean) as string[]
    return parts.join(' · ')
  }

  const flagUrl = (code: string) =>
    `https://unpkg.com/flag-icons/flags/4x3/${code.toLowerCase()}.svg`

  const startTestingProxy = (proxyId: number) => {
    update({ testingProxyIds: new Set([...stateRef.current.testingProxyIds, proxyId]) })
  }

  const stopTestingProxy = (proxyId: number) => {
    const next = new Set(stateRef.current.testingProxyIds)
    next.delete(proxyId)
    update({ testingProxyIds: next })
  }

  const startQualityCheckingProxy = (proxyId: number) => {
    update({ qualityCheckingProxyIds: new Set([...stateRef.current.qualityCheckingProxyIds, proxyId]) })
  }

  const stopQualityCheckingProxy = (proxyId: number) => {
    const next = new Set(stateRef.current.qualityCheckingProxyIds)
    next.delete(proxyId)
    update({ qualityCheckingProxyIds: next })
  }

  const runProxyTest = async (proxyId: number, notify: boolean, captured?: Proxy) => {
    if (disposed.current) return null
    const owner = stateRef.current.proxies.find(proxy => proxy.id === proxyId) || captured
    const snapshot = owner ? proxyTestSnapshot(owner) : undefined
    const pending = connectionRuns.current.get(proxyId)
    if (pending && pending.snapshot === snapshot) return pending.promise
    const run: ProbeRun<Awaited<ReturnType<typeof adminAPI.proxies.testProxy>>> = { snapshot, promise: Promise.resolve(null) }
    connectionRuns.current.set(proxyId, run)
    const isCurrent = () => connectionRuns.current.get(proxyId) === run && snapshot !== undefined && stateRef.current.proxies.some(proxy => proxy.id === proxyId && proxyTestSnapshot(proxy) === snapshot)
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
            useAppStore.getState().showSuccess(message)
          } else {
            useAppStore.getState().showError(result.message || t('admin.proxies.proxyTestFailed'))
          }
        }
        return result
      } catch (error: any) {
        if (!isCurrent()) return null
        const message = error.response?.data?.detail || t('admin.proxies.failedToTest')
        applyLatencyResult(proxyId, { success: false, message })
        if (notify) {
          useAppStore.getState().showError(message)
        }
        console.error('Error testing proxy:', error)
        return null
      } finally {
        if (connectionRuns.current.get(proxyId) === run) {
          connectionRuns.current.delete(proxyId)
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
    if (disposed.current) return null
    const owner = stateRef.current.proxies.find(proxy => proxy.id === proxyId) || captured
    const snapshot = owner ? proxyTestSnapshot(owner) : undefined
    const pending = qualityRuns.current.get(proxyId)
    if (pending && pending.snapshot === snapshot) return pending.promise
    const visibleAtStart = stateRef.current.proxies.some(proxy => proxy.id === proxyId)
    const run: ProbeRun<ProxyQualityCheckResult> = { snapshot, promise: Promise.resolve(null) }
    qualityRuns.current.set(proxyId, run)
    const isCurrent = () => {
      if (qualityRuns.current.get(proxyId) !== run) return false
      const target = stateRef.current.proxies.find(proxy => proxy.id === proxyId)
      return target ? snapshot !== undefined && proxyTestSnapshot(target) === snapshot : !visibleAtStart
    }
    startQualityCheckingProxy(proxyId)
    run.promise = (async () => {
      try {
        const result = await adminAPI.proxies.checkProxyQuality(proxyId)
        if (!isCurrent()) return null
        if (notify && owner) {
          update({
            qualityReportProxy: owner,
            qualityReport: result,
            showQualityReportDialog: true,
          })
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
        if (notify) useAppStore.getState().showSuccess(t('admin.proxies.qualityCheckDone', { score: result.score, grade: result.grade }))
        return result
      } catch (error: any) {
        if (!isCurrent()) return null
        if (notify) {
          useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.qualityCheckFailed'))
          console.error('Error checking proxy quality:', error)
        }
        throw error
      } finally {
        if (qualityRuns.current.get(proxyId) === run) {
          qualityRuns.current.delete(proxyId)
          stopQualityCheckingProxy(proxyId)
        }
      }
    })()
    return run.promise
  }

  // Each row shows its two everyday actions; the rest live in one "more" menu.
  const proxyRowActions = (proxy: Proxy): ActionMenuItem[] => [
    { key: 'quality', label: t('admin.proxies.qualityCheck'), icon: 'shield', disabled: stateRef.current.qualityCheckingProxyIds.has(proxy.id) },
    { key: 'delete', label: t('common.delete'), icon: 'trash', tone: 'danger' },
  ]

  const handleProxyRowAction = (proxy: Proxy, action: string) => {
    if (action === 'quality') void handleQualityCheck(proxy)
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
      while (!disposed.current && index < ids.length) {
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
    update({ showQualityReportDialog: false, qualityReportProxy: null, qualityReport: null })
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

  // 编辑时有效期自「代理创建日」起算;创建时无 created_at → base='' 用今天
  const editBaseDate = state.editingProxy?.created_at ? state.editingProxy.created_at.slice(0, 10) : ''
  const createExpiresDays = daysFromBase('', state.createForm.expires_at)
  const editExpiresDays = daysFromBase(editBaseDate, state.editForm.expires_at)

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

    while (!disposed.current && page <= totalPages) {
      const current = stateRef.current
      const response = await adminAPI.proxies.list(
        page,
        pageSize,
        {
          protocol: current.filters.protocol || undefined,
          status: current.filters.status as any,
          search: current.searchQuery.trim() || undefined,
          sort_by: current.sortState.sort_by,
          sort_order: current.sortState.sort_order
        }
      )
      if (disposed.current) return []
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
      while (!disposed.current && index < ids.length) {
        const current = ids[index]
        index++
        await runProxyTest(current, false, snapshots.find(proxy => proxy.id === current))
      }
    }

    const workers = Array.from({ length: Math.min(concurrency, ids.length) }, () => worker())
    await Promise.all(workers)
  }

  const handleBatchTest = async () => {
    if (disposed.current || stateRef.current.batchTesting) return

    update({ batchTesting: true })
    try {
      let ids: number[] = []
      let snapshots: Proxy[] = []
      if (stateRef.current.selectedIds.size > 0) {
        ids = Array.from(stateRef.current.selectedIds)
      } else {
        const allProxies = await fetchAllProxiesForBatch()
        snapshots = allProxies
        ids = allProxies.map((proxy) => proxy.id)
      }
      if (disposed.current) return

      if (ids.length === 0) {
        useAppStore.getState().showInfo(t('admin.proxies.batchTestEmpty'))
        return
      }

      await runBatchProxyTests(ids, snapshots)
      if (disposed.current) return
      useAppStore.getState().showSuccess(t('admin.proxies.batchTestDone', { count: ids.length }))
      void loadProxies()
    } catch (error: any) {
      if (disposed.current) return
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.batchTestFailed'))
      console.error('Error batch testing proxies:', error)
    } finally {
      update({ batchTesting: false })
    }
  }

  const handleBatchQualityCheck = async () => {
    if (disposed.current || stateRef.current.batchQualityChecking) return

    update({ batchQualityChecking: true })
    try {
      let ids: number[] = []
      let snapshots: Proxy[] = []
      if (stateRef.current.selectedIds.size > 0) {
        ids = Array.from(stateRef.current.selectedIds)
      } else {
        const allProxies = await fetchAllProxiesForBatch()
        snapshots = allProxies
        ids = allProxies.map((proxy) => proxy.id)
      }
      if (disposed.current) return

      if (ids.length === 0) {
        useAppStore.getState().showInfo(t('admin.proxies.batchQualityEmpty'))
        return
      }

      const summary = await runBatchProxyQualityChecks(ids, snapshots)
      if (disposed.current) return
      useAppStore.getState().showSuccess(
        t('admin.proxies.batchQualityDone', {
          count: summary.total,
          healthy: summary.healthy,
          warn: summary.warn,
          challenge: summary.challenge,
          failed: summary.failed
        })
      )
      void loadProxies()
    } catch (error: any) {
      if (disposed.current) return
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.batchQualityFailed'))
      console.error('Error batch checking quality:', error)
    } finally {
      update({ batchQualityChecking: false })
    }
  }

  const handleExportData = async () => {
    if (stateRef.current.exportingData) return
    update({ exportingData: true })
    try {
      const dataPayload = await adminAPI.proxies.exportData(
        stateRef.current.exportSelectedOnly && stateRef.current.selectedIds.size > 0
          ? { ids: Array.from(stateRef.current.selectedIds) }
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
      useAppStore.getState().showSuccess(t('admin.proxies.dataExported'))
    } catch (error: any) {
      useAppStore.getState().showError(error?.message || t('admin.proxies.dataExportFailed'))
    } finally {
      update({ exportingData: false, showExportDataDialog: false, exportSelectedOnly: false })
    }
  }

  const handleDelete = (proxy: Proxy) => {
    if ((proxy.account_count || 0) > 0) {
      useAppStore.getState().showError(t('admin.proxies.deleteBlockedInUse'))
      return
    }
    update({ deletingProxy: proxy, showDeleteDialog: true })
  }

  const openBatchDelete = () => {
    if (stateRef.current.selectedIds.size === 0) {
      return
    }
    update({ showBatchDeleteDialog: true })
  }

  const confirmDelete = async () => {
    const deleting = stateRef.current.deletingProxy
    if (!deleting) return

    try {
      await adminAPI.proxies.delete(deleting.id)
      useAppStore.getState().showSuccess(t('admin.proxies.proxyDeleted'))
      update({ showDeleteDialog: false })
      removeSelectedProxies([deleting.id])
      update({ deletingProxy: null })
      void loadProxies()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.failedToDelete'))
      console.error('Error deleting proxy:', error)
    }
  }

  const confirmBatchDelete = async () => {
    if (stateRef.current.batchDeleting) return
    const ids = Array.from(stateRef.current.selectedIds)
    if (ids.length === 0) {
      update({ showBatchDeleteDialog: false })
      return
    }

    update({ batchDeleting: true })
    try {
      const result = await adminAPI.proxies.batchDelete(ids)
      const deletedIds = new Set(result.deleted_ids ?? [])
      const deleted = deletedIds.size
      const skipped = result.skipped?.length || 0

      if (deleted > 0) {
        useAppStore.getState().showSuccess(t('admin.proxies.batchDeleteDone', { deleted, skipped }))
      } else if (skipped > 0) {
        useAppStore.getState().showInfo(t('admin.proxies.batchDeleteSkipped', { skipped }))
      }

      update({
        selectedIds: new Set([...stateRef.current.selectedIds].filter(id => !deletedIds.has(id))),
        proxies: stateRef.current.proxies.filter(proxy => !deletedIds.has(proxy.id)),
        showBatchDeleteDialog: false,
      })
      void loadProxies()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.batchDeleteFailed'))
      console.error('Error batch deleting proxies:', error)
    } finally {
      update({ batchDeleting: false })
    }
  }

  const openAccountsModal = async (proxy: Proxy) => {
    update({ accountsProxy: proxy, proxyAccounts: [], accountsLoading: true, showAccountsModal: true })

    try {
      update({ proxyAccounts: await adminAPI.proxies.getProxyAccounts(proxy.id) })
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.proxies.accountsFailed'))
      console.error('Error loading proxy accounts:', error)
    } finally {
      update({ accountsLoading: false })
    }
  }

  const closeAccountsModal = () => {
    update({ showAccountsModal: false, accountsProxy: null, proxyAccounts: [] })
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
    update({ copyMenuProxyId: null })
  }

  function toggleCopyMenu(id: number) {
    update({ copyMenuProxyId: stateRef.current.copyMenuProxyId === id ? null : id })
  }

  function copyFormat(value: string) {
    copyToClipboard(value, t('admin.proxies.urlCopied'))
    update({ copyMenuProxyId: null })
  }

  function closeCopyMenu() {
    if (stateRef.current.copyMenuProxyId !== null) update({ copyMenuProxyId: null })
  }

  useEffect(() => {
    void loadProxies()
    void loadBackupProxyOptions()
    document.addEventListener('click', closeCopyMenu)
    return () => {
      disposed.current = true
      connectionRuns.current.clear()
      qualityRuns.current.clear()
      clearTimeout(searchTimeout.current)
      abortController.current?.abort()
      document.removeEventListener('click', closeCopyMenu)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <TablePageLayout actions={<PageHead title={t('admin.proxies.title')} description={t('admin.proxies.description')} />} filters={<Fragment><div className="filter-bar">
                  <div className="filter-field filter-field--search">
                    <span className="input-label">{t('common.search')}</span>
                    <div className="relative">
                      <Icon className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" name="search" size="md" />
                      <input className="input pl-10"
                        type="text"
                        placeholder={t('admin.proxies.searchProxies')}
                        onInput={handleSearch}
                        value={state.searchQuery ?? ''}
                        onChange={($event: any) => { update({ searchQuery: $event.target.value }) }} />
                    </div>
                  </div>
                  <div className="filter-field">
                    <span className="input-label">{t('admin.proxies.filters.protocol')}</span>
                    <Select options={protocolOptions}
                      placeholder={t('admin.proxies.allProtocols')}
                      value={state.filters.protocol}
                      onChange={(v: any) => { updateFilters({ protocol: v }); handleFilterChange() }} />
                  </div>
                  <div className="filter-field">
                    <span className="input-label">{t('common.status')}</span>
                    <Select options={statusOptions}
                      placeholder={t('admin.proxies.allStatus')}
                      value={state.filters.status}
                      onChange={(v: any) => { updateFilters({ status: v }); handleFilterChange() }} />
                  </div>
                  <div className="filter-actions">
                    <button className="btn btn-secondary" onClick={loadProxies} disabled={state.loading} title={t('common.refresh')}><Icon className={cls(state.loading ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                    <button className="btn btn-secondary"
                      onClick={handleBatchTest}
                      disabled={state.batchTesting || state.loading}
                      title={t('admin.proxies.testConnection')}><Icon className="mr-2" name="play" size="md" />{" "}{t('admin.proxies.testConnection')}</button>
                    <button className="btn btn-secondary"
                      onClick={handleBatchQualityCheck}
                      disabled={state.batchQualityChecking || state.loading}
                      title={t('admin.proxies.batchQualityCheck')}>
                      <Icon className={cls("mr-2", state.batchQualityChecking ? 'animate-pulse' : '')} name="shield" size="md" />
                      {" "}
                      {t('admin.proxies.batchQualityCheck')}
                    </button>
                    <button className="btn btn-secondary" onClick={() => update({ showImportData: true })}>{t('admin.proxies.dataImport')}</button>
                    <button className="btn btn-secondary" onClick={() => update({ exportSelectedOnly: false, showExportDataDialog: true })}>
                      {t('admin.proxies.dataExport')}
                    </button>
                    <button className="btn btn-primary" onClick={() => update({ showCreateModal: true })}><Icon className="mr-2" name="plus" size="md" />{" "}{t('admin.proxies.createProxy')}</button>
                  </div>
                </div></Fragment>}
              bulkActions={selectedCount > 0 ? <div className="bulk-bar-card justify-between" data-test="proxies-bulk-actions">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-primary-800 dark:text-primary-200">{t('admin.proxies.bulkSelected', { count: selectedCount })}</span>
                  <button type="button" className="bulk-bar-link" onClick={() => update({ selectedIds: new Set() })}>{t('common.clearSelection')}</button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => update({ exportSelectedOnly: true, showExportDataDialog: true })}>
                    {t('admin.proxies.dataExportSelected')}
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={openBatchDelete}>
                    <Icon className="mr-2" name="trash" size="md" />
                    {t('admin.proxies.batchDeleteAction')}
                  </button>
                </div>
              </div> : undefined}
              table={<Fragment><div className="flex min-h-0 flex-1 flex-col overflow-hidden" ref={proxyTableRef}>
                  <DataTable columns={columns}
                    data={state.proxies}
                    loading={state.loading}
                    serverSideSort={true}
                    defaultSortKey="id"
                    defaultSortOrder="desc"
                    onSortChange={handleSort}
                    slots={{ "header-select": () => (<Fragment><input className="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={allVisibleSelected}
                        onClick={($event: any) => { $event.stopPropagation() }}
                        onChange={($event: any) => toggleSelectAllVisible($event)} /></Fragment>), "cell-select": ({ row }: any) => (<Fragment><input className="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={state.selectedIds.has(row.id)}
                        onClick={($event: any) => { $event.stopPropagation() }}
                        onChange={($event: any) => toggleSelectRow(row.id, $event)} /></Fragment>), "cell-name": ({ value }: any) => (<Fragment><span className="font-medium text-gray-900 dark:text-white">{value}</span></Fragment>), "cell-protocol": ({ value }: any) => (<Fragment>{value ? <span className={cls(['badge', value.startsWith('socks5') ? 'badge-primary' : 'badge-gray'])}>{value.toUpperCase()}</span> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-address": ({ row }: any) => (<Fragment><div className="flex items-center gap-1.5">
                        <code className="code text-xs">{row.host}:{row.port}</code>
                        <div className="relative">
                          <button className="rounded p-0.5 hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                            type="button"
                            title={t('admin.proxies.copyProxyUrl')}
                            onClick={($event: any) => { $event.stopPropagation(); copyProxyUrl(row) }}
                            onContextMenu={($event: any) => { $event.preventDefault(); toggleCopyMenu(row.id) }}><Icon name="copy" size="sm" /></button>
                          {state.copyMenuProxyId === row.id ? <div className="absolute left-0 top-full z-50 mt-1 w-auto min-w-[180px] space-y-0.5 border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
                              {getCopyFormats(row).map((fmt) => (<button className="flex w-full items-center gap-2 rounded-[var(--surface-radius-item)] px-3 py-1.5 text-left text-xs hover:surface-hover surface-control"
                                  onClick={($event: any) => { $event.stopPropagation(); copyFormat(fmt.value) }}
                                  key={fmt.label}><span className="truncate font-mono surface-muted">{fmt.label}</span></button>))}
                            </div> : null}
                        </div>
                      </div></Fragment>), "cell-auth": ({ row }: any) => (<Fragment>{row.username || row.password ? <div className="flex items-center gap-1.5">
                          <div className="flex flex-col text-xs">
                            {row.username ? <span className="surface-muted">{row.username}</span> : null}
                            {row.password ? <span className="font-mono surface-muted">{state.visiblePasswordIds.has(row.id) ? row.password : '••••••'}</span> : null}
                          </div>
                          {row.password ? <button className="ml-1 rounded p-0.5 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                              type="button"
                              onClick={($event: any) => {
                                $event.stopPropagation()
                                const next = new Set(stateRef.current.visiblePasswordIds)
                                if (next.has(row.id)) next.delete(row.id)
                                else next.add(row.id)
                                update({ visiblePasswordIds: next })
                              }}><Icon name={state.visiblePasswordIds.has(row.id) ? 'eyeOff' : 'eye'} size="sm" /></button> : null}
                        </div> : <span className="text-sm surface-muted">-</span>}</Fragment>), "cell-location": ({ row }: any) => (<Fragment><div className="flex items-center gap-2">
                        {row.country_code ? <img className="h-4 w-6 rounded-sm" src={flagUrl(row.country_code)} alt={row.country || row.country_code} /> : null}
                        {formatLocation(row) ? <span className="text-sm surface-muted">{formatLocation(row)}</span> : <span className="text-sm surface-muted">-</span>}
                      </div></Fragment>), "cell-account_count": ({ row, value }: any) => (<Fragment>{(value || 0) > 0 ? <button className="inline-flex items-center rounded px-2 py-0.5 text-xs font-medium text-primary-700 hover:surface-hover dark:text-primary-300 dark:hover:bg-dark-500 surface-control"
                          type="button"
                          onClick={() => openAccountsModal(row)}>{t('admin.groups.accountsCount', { count: value || 0 })}</button> : <span className="badge badge-gray">{t('admin.groups.accountsCount', { count: 0 })}</span>}</Fragment>), "cell-latency": ({ row }: any) => (<Fragment><div className="flex flex-col gap-1">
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
                          disabled={state.testingProxyIds.has(row.id)}>
                          {state.testingProxyIds.has(row.id) ? <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon name="checkCircle" size="sm" />}
                          <span className="text-xs">{t('admin.proxies.testConnection')}</span>
                        </button>
                        <button className="table-action" onClick={() => handleEdit(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
                        <ActionMenu items={proxyRowActions(row)} onSelect={($event: any) => handleProxyRowAction(row, $event)} />
                      </div></Fragment>), "empty": () => (<Fragment><EmptyStateAdapter title={t('admin.proxies.noProxiesYet')}
                        description={t('admin.proxies.createFirstProxy')}
                        actionText={t('admin.proxies.createProxy')}
                        onAction={() => update({ showCreateModal: true })} /></Fragment>) }} />
                </div></Fragment>}
              pagination={<Fragment>{state.pagination.total > 0 ? <Pagination page={state.pagination.page}
                    total={state.pagination.total}
                    pageSize={state.pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <BaseDialog open={state.showCreateModal}
              title={t('admin.proxies.createProxy')}
              width="normal"
              onClose={closeCreateModal}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeCreateModal} type="button">{t('common.cancel')}</button>
                  {state.createMode === 'standard' ? <button className="btn btn-primary" type="submit" form="create-proxy-form" disabled={state.submitting}>
                      {state.submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {state.submitting ? t('admin.proxies.creating') : t('common.create')}
                    </button> : <button className="btn btn-primary"
                      onClick={handleBatchCreate}
                      type="button"
                      disabled={state.submitting || state.batchParseResult.valid === 0}>
                      {state.submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {state.submitting
                      ? t('admin.proxies.importing')
                      : t('admin.proxies.importProxies', { count: state.batchParseResult.valid })}
                    </button>}
                </div></Fragment>}>
              <div className="mb-6 flex items-center justify-between gap-3">
                <div className="card-tabs" role="tablist" aria-label={t('admin.proxies.createProxy')}>
                  <button className="card-tab"
                    type="button"
                    role="tab"
                    aria-selected={state.createMode === 'standard'}
                    onClick={() => update({ createMode: 'standard' })}>
                    <Icon className="mr-1.5 inline" name="plus" size="sm" />
                    {" "}
                    {t('admin.proxies.standardAdd')}
                  </button>
                  <button className="card-tab"
                    type="button"
                    role="tab"
                    aria-selected={state.createMode === 'batch'}
                    onClick={() => update({ createMode: 'batch' })}>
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
              {state.createMode === 'standard' ? <form className="modal-section"
                  id="create-proxy-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleCreateProxy() }}>
                  <div>
                    <label className="input-label">{t('admin.proxies.name')}</label>
                    <input className="input"
                      type="text"
                      required
                      placeholder={t('admin.proxies.enterProxyName')}
                      value={state.createForm.name ?? ''}
                      onChange={($event: any) => updateCreateForm({ name: $event.target.value })} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.protocol')}</label>
                    <Select options={protocolSelectOptions} value={state.createForm.protocol} onChange={(v: any) => updateCreateForm({ protocol: v })} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.proxies.host')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.proxies.form.hostPlaceholder')}
                        value={state.createForm.host ?? ''}
                        onChange={($event: any) => updateCreateForm({ host: $event.target.value })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.port')}</label>
                      <input className="input"
                        type="number"
                        required
                        min="1"
                        max="65535"
                        placeholder={t('admin.proxies.form.portPlaceholder')}
                        value={state.createForm.port ?? ''}
                        onChange={($event: any) => updateCreateForm({ port: Number($event.target.value) })} />
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.username')}</label>
                    <input className="input"
                      type="text"
                      placeholder={t('admin.proxies.optionalAuth')}
                      value={state.createForm.username ?? ''}
                      onChange={($event: any) => updateCreateForm({ username: $event.target.value })} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.password')}</label>
                    <div className="relative">
                      <input className="input pr-10"
                        type={state.createPasswordVisible ? 'text' : 'password'}
                        placeholder={t('admin.proxies.optionalAuth')}
                        value={state.createForm.password ?? ''}
                        onChange={($event: any) => updateCreateForm({ password: $event.target.value })} />
                      <button className="absolute right-3 top-1/2 -translate-y-1/2 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                        type="button"
                        onClick={() => update({ createPasswordVisible: !stateRef.current.createPasswordVisible })}><Icon name={state.createPasswordVisible ? 'eyeOff' : 'eye'} size="md" /></button>
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.expiresAt')}</label>
                    <div className="mb-2 flex flex-wrap gap-2">
                      {EXPIRY_PRESETS.map((d) => (<button className={cls("btn btn-sm", state.createForm.expires_at === addDaysToBase('', d) ? 'btn-primary' : 'btn-secondary')}
                          type="button"
                          onClick={() => updateCreateForm({ expires_at: addDaysToBase('', d) })}
                          key={d}>{t('admin.proxies.nDays', { days: d })}</button>))}
                    </div>
                    <input className="input mb-2"
                      type="number"
                      min="0"
                      placeholder={t('admin.proxies.expiryDaysPlaceholder')}
                      value={createExpiresDays ?? ''}
                      onChange={($event: any) => updateCreateForm({ expires_at: addDaysToBase('', Number($event.target.value)) })} />
                    <DateTimePicker className="input"
                      aria-label={t('admin.proxies.expiresAt')}
                      type="date"
                      max="9999-12-31"
                      value={state.createForm.expires_at}
                      onChange={(v: any) => updateCreateForm({ expires_at: v })} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.fallbackMode')}</label>
                    <Select options={[
                  { label: t('admin.proxies.fallbackNone'), value: 'none' },
                  { label: t('admin.proxies.fallbackProxy'), value: 'proxy' },
                  { label: t('admin.proxies.fallbackDirect'), value: 'direct' },
                ]}
                      value={state.createForm.fallback_mode}
                      onChange={(v: any) => updateCreateForm({ fallback_mode: v })} />
                  </div>
                  {state.createForm.fallback_mode === 'proxy' ? <div>
                      <label className="input-label">{t('admin.proxies.backupProxy')}</label>
                      <Select options={backupProxyOptions()}
                        value={state.createForm.backup_proxy_id}
                        onChange={(v: any) => updateCreateForm({ backup_proxy_id: v })} />
                    </div> : null}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="input-label">{t('admin.proxies.egressTimezone')}</label>
                      <Select options={egressTimezoneOptions}
                        searchable
                        value={state.createForm.egress_timezone}
                        onChange={(v: any) => updateCreateForm({ egress_timezone: v })} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressTimezoneHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.egressCountry')}</label>
                      <Select options={egressCountryOptions}
                        searchable
                        value={state.createForm.egress_country}
                        onChange={(v: any) => updateCreateForm({ egress_country: v })} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressCountryHint')}</p>
                    </div>
                  </div>
                </form> : <div className="modal-section">
                  <div>
                    <label className="input-label">{t('admin.proxies.batchInput')}</label>
                    <textarea className="input font-mono text-sm"
                      rows={10}
                      placeholder={t('admin.proxies.batchInputPlaceholder')}
                      onInput={($event: any) => { const value = $event.target.value; update({ batchInput: value }); parseBatchInput(value) }}
                      value={state.batchInput ?? ''}
                      onChange={($event: any) => { update({ batchInput: $event.target.value }) }}></textarea>
                    <p className="input-hint mt-2">{t('admin.proxies.batchInputHint')}</p>
                  </div>
                  {state.batchParseResult.total > 0 ? <div className="surface-subcard p-4">
                      <div className="flex items-center gap-4 text-sm">
                        <div className="flex items-center gap-1.5">
                          <Icon className="text-primary-500" name="checkCircle" size="sm" strokeWidth={2} />
                          <span className="surface-muted">{t('admin.proxies.parsedCount', { count: state.batchParseResult.valid })}</span>
                        </div>
                        {state.batchParseResult.invalid > 0 ? <div className="flex items-center gap-1.5">
                            <Icon className="text-amber-500" name="exclamationCircle" size="sm" strokeWidth={2} />
                            <span className="text-amber-600 dark:text-amber-400">{t('admin.proxies.invalidCount', { count: state.batchParseResult.invalid })}</span>
                          </div> : null}
                        {state.batchParseResult.duplicate > 0 ? <div className="flex items-center gap-1.5">
                            <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75"></path>
                            </svg>
                            <span className="surface-muted">{t('admin.proxies.duplicateCount', { count: state.batchParseResult.duplicate })}</span>
                          </div> : null}
                      </div>
                    </div> : null}
                </div>}
            </BaseDialog>
      <BaseDialog open={state.showEditModal}
              title={t('admin.proxies.editProxy')}
              width="normal"
              onClose={closeEditModal}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeEditModal} type="button">{t('common.cancel')}</button>
                  {state.editingProxy ? <button className="btn btn-primary" type="submit" form="edit-proxy-form" disabled={state.submitting}>
                      {state.submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {state.submitting ? t('admin.proxies.updating') : t('common.update')}
                    </button> : null}
                </div></Fragment>}>
              {state.editingProxy ? <form className="modal-section"
                  id="edit-proxy-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleUpdateProxy() }}>
                  <div>
                    <label className="input-label">{t('admin.proxies.name')}</label>
                    <input className="input"
                      type="text"
                      required
                      value={state.editForm.name ?? ''}
                      onChange={($event: any) => updateEditForm({ name: $event.target.value })} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.protocol')}</label>
                    <Select options={protocolSelectOptions} value={state.editForm.protocol} onChange={(v: any) => updateEditForm({ protocol: v })} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.proxies.host')}</label>
                      <input className="input"
                        type="text"
                        required
                        value={state.editForm.host ?? ''}
                        onChange={($event: any) => updateEditForm({ host: $event.target.value })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.port')}</label>
                      <input className="input"
                        type="number"
                        required
                        min="1"
                        max="65535"
                        value={state.editForm.port ?? ''}
                        onChange={($event: any) => updateEditForm({ port: Number($event.target.value) })} />
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.username')}</label>
                    <input className="input"
                      type="text"
                      value={state.editForm.username ?? ''}
                      onChange={($event: any) => updateEditForm({ username: $event.target.value })} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.password')}</label>
                    <div className="relative">
                      <input className="input pr-10"
                        type={state.editPasswordVisible ? 'text' : 'password'}
                        placeholder={t('admin.proxies.leaveEmptyToKeep')}
                        onInput={() => update({ editPasswordDirty: true })}
                        value={state.editForm.password ?? ''}
                        onChange={($event: any) => updateEditForm({ password: $event.target.value })} />
                      <button className="absolute right-3 top-1/2 -translate-y-1/2 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                        type="button"
                        onClick={() => update({ editPasswordVisible: !stateRef.current.editPasswordVisible })}><Icon name={state.editPasswordVisible ? 'eyeOff' : 'eye'} size="md" /></button>
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.status')}</label>
                    <Select options={editStatusOptions} value={state.editForm.status} onChange={(v: any) => updateEditForm({ status: v })} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.expiresAt')}</label>
                    <div className="mb-2 flex flex-wrap gap-2">
                      {EXPIRY_PRESETS.map((d) => (<button className={cls("btn btn-sm", state.editForm.expires_at === addDaysToBase(editBaseDate, d) ? 'btn-primary' : 'btn-secondary')}
                          type="button"
                          onClick={() => updateEditForm({ expires_at: addDaysToBase(editBaseDate, d) })}
                          key={d}>{t('admin.proxies.nDays', { days: d })}</button>))}
                    </div>
                    <input className="input mb-2"
                      type="number"
                      min="0"
                      placeholder={t('admin.proxies.expiryDaysPlaceholder')}
                      value={editExpiresDays ?? ''}
                      onChange={($event: any) => updateEditForm({ expires_at: addDaysToBase(editBaseDate, Number($event.target.value)) })} />
                    <DateTimePicker className="input"
                      aria-label={t('admin.proxies.expiresAt')}
                      type="date"
                      max="9999-12-31"
                      value={state.editForm.expires_at}
                      onChange={(v: any) => updateEditForm({ expires_at: v })} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.proxies.fallbackMode')}</label>
                    <Select options={[
                  { label: t('admin.proxies.fallbackNone'), value: 'none' },
                  { label: t('admin.proxies.fallbackProxy'), value: 'proxy' },
                  { label: t('admin.proxies.fallbackDirect'), value: 'direct' },
                ]}
                      value={state.editForm.fallback_mode}
                      onChange={(v: any) => updateEditForm({ fallback_mode: v })} />
                  </div>
                  {state.editForm.fallback_mode === 'proxy' ? <div>
                      <label className="input-label">{t('admin.proxies.backupProxy')}</label>
                      <Select options={backupProxyOptions(state.editingProxy?.id)}
                        value={state.editForm.backup_proxy_id}
                        onChange={(v: any) => updateEditForm({ backup_proxy_id: v })} />
                    </div> : null}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="input-label">{t('admin.proxies.egressTimezone')}</label>
                      <Select options={egressTimezoneOptions}
                        searchable
                        value={state.editForm.egress_timezone}
                        onChange={(v: any) => updateEditForm({ egress_timezone: v })} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressTimezoneHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.proxies.egressCountry')}</label>
                      <Select options={egressCountryOptions}
                        searchable
                        value={state.editForm.egress_country}
                        onChange={(v: any) => updateEditForm({ egress_country: v })} />
                      <p className="input-hint mt-1">{t('admin.proxies.egressCountryHint')}</p>
                    </div>
                  </div>
                </form> : null}
            </BaseDialog>
      <ConfirmDialog open={state.showDeleteDialog}
              title={t('admin.proxies.deleteProxy')}
              message={t('admin.proxies.deleteConfirm', { name: state.deletingProxy?.name })}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmDelete}
              onClose={() => update({ showDeleteDialog: false })} />
      <ConfirmDialog open={state.showBatchDeleteDialog}
              title={t('admin.proxies.batchDelete')}
              message={t('admin.proxies.batchDeleteConfirm', { count: selectedCount })}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmBatchDelete}
              onClose={() => update({ showBatchDeleteDialog: false })} />
      <ConfirmDialog open={state.showExportDataDialog}
              title={t('admin.proxies.dataExport')}
              message={t('admin.proxies.dataExportConfirmMessage')}
              confirmText={t('admin.proxies.dataExportConfirm')}
              cancelText={t('common.cancel')}
              onConfirm={handleExportData}
              onClose={() => update({ showExportDataDialog: false, exportSelectedOnly: false })} />
      <ImportDataModal show={state.showImportData} onClose={() => update({ showImportData: false })} onImported={handleDataImported} />
      <BaseDialog open={state.showQualityReportDialog}
              title={t('admin.proxies.qualityReportTitle')}
              width="normal"
              onClose={closeQualityReportDialog}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={closeQualityReportDialog}>{t('common.close')}</button>
                </div></Fragment>}>
              {state.qualityReport ? <div className="modal-section">
                  <div className="surface-subcard tone-cyan p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="kpi-icon shrink-0"><Icon name="shield" size="sm" /></span>
                        <div className="min-w-0">
                          <div className="text-sm surface-muted">{state.qualityReportProxy?.name || '-'}</div>
                          <div className="mt-1 text-sm surface-muted">{state.qualityReport.summary}</div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="kpi-value mt-0"><NumberFlowValue value={state.qualityReport.score} locales="en-US" /></div>
                        <div className="text-xs surface-muted">{t('admin.proxies.qualityGrade', { grade: state.qualityReport.grade })}</div>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs surface-muted">
                      <div>{t('admin.proxies.qualityExitIP')}{": "}{state.qualityReport.exit_ip || '-'}</div>
                      <div>{t('admin.proxies.qualityCountry')}{": "}{state.qualityReport.country || '-'}</div>
                      <div>
                        {t('admin.proxies.qualityBaseLatency')}
                        {": "}
                        {typeof state.qualityReport.base_latency_ms === 'number' ? <NumberFlowValue value={state.qualityReport.base_latency_ms} suffix="ms" locales="en-US" /> : '-'}
                      </div>
                      <div>
                        {t('admin.proxies.qualityCheckedAt')}
                        {": "}
                        {new Date(state.qualityReport.checked_at * 1000).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div className="record-table-scroll max-h-80 overflow-auto surface-subcard">
                    <table className="record-table record-table-cards min-w-full divide-y divide-[var(--surface-edge)] text-sm">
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
                        {state.qualityReport.items.map((item) => (<tr key={item.target}>
                            <td data-label={t('admin.proxies.qualityTableTarget')} data-primary className="whitespace-nowrap px-3 py-2 text-gray-900 dark:text-white">{qualityTargetLabel(item.target)}</td>
                            <td data-label={t('admin.proxies.qualityTableStatus')} className="whitespace-nowrap px-3 py-2">
                              <span className={cls("badge whitespace-nowrap", qualityStatusClass(item.status))}>{qualityStatusLabel(item.status)}</span>
                            </td>
                            <td data-label="HTTP" className="whitespace-nowrap px-3 py-2 surface-muted">{item.http_status ?? '-'}</td>
                            <td data-label={t('admin.proxies.qualityTableLatency')} className="whitespace-nowrap px-3 py-2 surface-muted">{typeof item.latency_ms === 'number' ? `${item.latency_ms}ms` : '-'}</td>
                            <td data-label={t('admin.proxies.qualityTableMessage')} className="px-3 py-2 surface-muted">
                              <span>{item.message || '-'}</span>
                              {item.cf_ray ? <span className="ml-1 text-xs surface-muted">{"(cf-ray: "}{item.cf_ray})</span> : null}
                            </td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>
                </div> : null}
            </BaseDialog>
      <BaseDialog open={state.showAccountsModal}
              title={t('admin.proxies.accountsTitle', { name: state.accountsProxy?.name || '' })}
              width="normal"
              onClose={closeAccountsModal}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={closeAccountsModal}>{t('common.close')}</button>
                </div></Fragment>}>
              {state.accountsLoading ? <div className="flex items-center justify-center py-8 text-sm surface-muted"><Icon className="mr-2 animate-spin" name="refresh" size="md" />{" "}{t('common.loading')}</div> : state.proxyAccounts.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.proxies.accountsEmpty')}</div> : <div className="record-table-scroll table-container max-h-80 overflow-auto">
                  <table className="record-table record-table-cards record-table-compact min-w-full divide-y divide-[var(--surface-edge)] text-sm">
                    <thead className="text-xs uppercase surface-muted">
                      <tr>
                        <th className="px-4 py-2 text-left">{t('admin.proxies.accountName')}</th>
                        <th className="px-4 py-2 text-left">{t('admin.accounts.columns.platformType')}</th>
                        <th className="px-4 py-2 text-left">{t('admin.proxies.accountNotes')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--surface-edge)]">
                      {state.proxyAccounts.map((account) => (<tr key={account.id}>
                          <td data-label={t('admin.proxies.accountName')} data-primary className="px-4 py-2 font-medium text-gray-900 dark:text-white">{account.name}</td>
                          <td data-label={t('admin.accounts.columns.platformType')} className="px-4 py-2"><PlatformTypeBadge platform={account.platform} type={account.type} /></td>
                          <td data-label={t('admin.proxies.accountNotes')} className="px-4 py-2 surface-muted">{account.notes || '-'}</td>
                        </tr>))}
                    </tbody>
                  </table>
                </div>}
            </BaseDialog>
    </>
  )
}
