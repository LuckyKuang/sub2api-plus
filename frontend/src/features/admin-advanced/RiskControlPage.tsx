/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent as ReactClipboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cls, sty } from '@/utils/classNames'
import { adminAPI } from '@/api/admin'
import type {
  ContentModerationAPIKeyLoad,
  ContentModerationAPIKeyStatus,
  ContentModerationConfig,
  ContentModerationEndpoint,
  ContentModerationEndpointStatus,
  ContentModerationLog,
  ContentModerationSessionBlock,
  ContentModerationModelFilter,
  ContentModerationModelFilterType,
  ContentModerationRuntimeStatus,
  ContentModerationTextAPIMode,
  ContentModerationTestAuditResult,
  KeywordBlockingMode,
  ModerationMode,
  UpdateContentModerationConfig,
} from '@/api/admin/riskControl'
import type { AdminGroup, Proxy, SelectOption } from '@/types'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { formatDateTime as formatDateTimeValue } from '@/utils/format'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { Select } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'
import ProxySelector from '@/components/common/ProxySelector'
import ModelWhitelistSelector from '@/components/account/ModelWhitelistSelector'
import './riskControlPage.css'

type SettingsTab = 'basic' | 'scope' | 'runtime' | 'response' | 'riskThresholds' | 'retention' | 'keywords' | 'sessionBlocks'

type WorkerSlotState = 'active' | 'idle' | 'disabled'

type APIKeysWriteMode = 'append' | 'replace'

type OverviewIcon = 'shield' | 'key' | 'users' | 'document'

type OverviewItem = {
  key: string
  label: string
  value: string
  numericValue?: number
  meta: string
  icon: OverviewIcon
  tone: string
  badge?: string
  badgeClass?: string
}

type ModerationScoreRow = {
  category: string
  score: number
  threshold: number
  hit: boolean
}

type RiskThresholdRow = {
  category: string
  value: number
  defaultValue: number
}

type ModerationEndpointDraft = ContentModerationEndpoint & { api_keys_text: string; persisted: boolean }

type KeywordNoticeView = {
  title: string
  description: string
  icon: 'infoCircle' | 'exclamationTriangle'
  toneClass: string
  iconClass: string
  titleClass: string
}

const maxModerationTestImages = 16
const maxModerationTestImageSize = 8 * 1024 * 1024
const maxVisibleApiKeyRows: number = 3
const blockedKeywordMax = 10000
const riskThresholdDefaults: Record<string, number> = {
  harassment: 98,
  'harassment/threatening': 90,
  hate: 65,
  'hate/threatening': 65,
  illicit: 95,
  'illicit/violent': 95,
  'self-harm': 65,
  'self-harm/intent': 85,
  'self-harm/instructions': 65,
  sexual: 65,
  'sexual/minors': 65,
  violence: 95,
  'violence/graphic': 95,
}
const riskThresholdCategories = Object.keys(riskThresholdDefaults)

interface ConfigFormState {
  enabled: boolean
  mode: ModerationMode
  base_url: string
  model: string
  proxy_id: number | null
  api_keys_text: string
  api_key_configured: boolean
  api_key_masked: string
  api_key_count: number
  api_key_masks: string[]
  api_key_statuses: ContentModerationAPIKeyStatus[]
  endpoints: ModerationEndpointDraft[]
  api_keys_mode: APIKeysWriteMode
  clear_api_key: boolean
  timeout_ms: number
  retry_count: number
  sample_rate: number
  all_groups: boolean
  group_ids: number[]
  record_non_hits: boolean
  worker_count: number
  queue_size: number
  block_status: number
  block_message: string
  email_on_hit: boolean
  auto_ban_enabled: boolean
  cyber_policy_auto_ban_enabled: boolean
  cyber_policy_exclude_from_ban_count: boolean
  ban_threshold: number
  violation_window_hours: number
  hit_retention_days: number
  non_hit_retention_days: number
  pre_hash_check_enabled: boolean
  session_block_enabled: boolean
  session_block_ttl_seconds: number
  thresholds: Record<string, number>
  blocked_keywords_text: string
  keyword_blocking_mode: KeywordBlockingMode
  text_api_mode: ContentModerationTextAPIMode
  model_filter_type: ContentModerationModelFilterType
  model_filter_models: string[]
}

interface RiskState {
  activePageTab: string
  loading: boolean
  saving: boolean
  logsLoading: boolean
  statusLoading: boolean
  apiKeyTesting: boolean
  endpointTestingID: string | null
  hashActionLoading: boolean
  unbanningUserID: number | null
  settingsOpen: boolean
  policyHelpOpen: boolean
  activeSettingsTab: SettingsTab
  groupSearch: string
  flaggedHashInput: string
  sessionActionLoading: boolean
  sessionBlocksLoading: boolean
  sessionBlocks: ContentModerationSessionBlock[]
  sessionFilters: { search: string }
  sessionPagination: { page: number; page_size: number; total: number; pages: number }
  groups: AdminGroup[]
  proxies: Proxy[]
  logs: ContentModerationLog[]
  status: ContentModerationRuntimeStatus | null
  testedApiKeyStatuses: ContentModerationAPIKeyStatus[]
  pendingDeleteApiKeyHashes: string[]
  apiKeyRowsExpanded: boolean
  moderationTestPrompt: string
  moderationTestImages: string[]
  moderationTestResult: ContentModerationTestAuditResult | null
  inputDetailRow: ContentModerationLog | null
  configForm: ConfigFormState
  pagination: { page: number; page_size: number; total: number; pages: number }
  filters: { result: string; group_id: number; endpoint: string; search: string; from: string; to: string }
}

function createInitialState(t: (key: string) => string): RiskState {
  return {
    activePageTab: 'overview',
    loading: true,
    saving: false,
    logsLoading: false,
    statusLoading: false,
    apiKeyTesting: false,
    endpointTestingID: null,
    hashActionLoading: false,
    unbanningUserID: null,
    settingsOpen: false,
    policyHelpOpen: false,
    activeSettingsTab: 'basic',
    groupSearch: '',
    flaggedHashInput: '',
    sessionActionLoading: false,
    sessionBlocksLoading: false,
    sessionBlocks: [],
    sessionFilters: { search: '' },
    sessionPagination: { page: 1, page_size: 20, total: 0, pages: 1 },
    groups: [],
    proxies: [],
    logs: [],
    status: null,
    testedApiKeyStatuses: [],
    pendingDeleteApiKeyHashes: [],
    apiKeyRowsExpanded: false,
    moderationTestPrompt: '',
    moderationTestImages: [],
    moderationTestResult: null,
    inputDetailRow: null,
    configForm: {
      enabled: false,
      mode: 'pre_block',
      base_url: 'https://api.openai.com',
      model: 'omni-moderation-latest',
      proxy_id: null,
      api_keys_text: '',
      api_key_configured: false,
      api_key_masked: '',
      api_key_count: 0,
      api_key_masks: [],
      api_key_statuses: [],
      endpoints: [],
      api_keys_mode: 'append',
      clear_api_key: false,
      timeout_ms: 3000,
      retry_count: 2,
      sample_rate: 100,
      all_groups: true,
      group_ids: [],
      record_non_hits: false,
      worker_count: 4,
      queue_size: 32768,
      block_status: 403,
      block_message: t('admin.riskControl.defaultBlockMessage'),
      email_on_hit: true,
      auto_ban_enabled: true,
      cyber_policy_auto_ban_enabled: false,
      cyber_policy_exclude_from_ban_count: false,
      ban_threshold: 10,
      violation_window_hours: 720,
      hit_retention_days: 180,
      non_hit_retention_days: 3,
      pre_hash_check_enabled: false,
      session_block_enabled: false,
      session_block_ttl_seconds: 2592000,
      thresholds: { ...riskThresholdDefaults },
      blocked_keywords_text: '',
      keyword_blocking_mode: 'keyword_and_api',
      text_api_mode: 'blocking',
      model_filter_type: 'all',
      model_filter_models: [],
    },
    pagination: { page: 1, page_size: 20, total: 0, pages: 1 },
    filters: { result: '', group_id: 0, endpoint: '', search: '', from: '', to: '' },
  }
}

export default function RiskControlView(props: any) {
  const { t } = useTranslation()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const [state, setState] = useState<RiskState>(() => createInitialState(t))
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<RiskState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const updateConfigForm = (patch: Partial<ConfigFormState>) => {
    update({ configForm: { ...stateRef.current.configForm, ...patch } })
  }
  const updateFilters = (patch: Partial<RiskState['filters']>) => {
    update({ filters: { ...stateRef.current.filters, ...patch } })
  }
  const updatePagination = (patch: Partial<RiskState['pagination']>) => {
    update({ pagination: { ...stateRef.current.pagination, ...patch } })
  }
  const updateSessionFilters = (patch: Partial<RiskState['sessionFilters']>) => {
    update({ sessionFilters: { ...stateRef.current.sessionFilters, ...patch } })
  }
  const updateSessionPagination = (patch: Partial<RiskState['sessionPagination']>) => {
    update({ sessionPagination: { ...stateRef.current.sessionPagination, ...patch } })
  }
  const {
    activePageTab,
    loading,
    saving,
    logsLoading,
    statusLoading,
    apiKeyTesting,
    endpointTestingID,
    hashActionLoading,
    unbanningUserID,
    settingsOpen,
    policyHelpOpen,
    activeSettingsTab,
    groupSearch,
    flaggedHashInput,
    sessionActionLoading,
    sessionBlocksLoading,
    sessionBlocks,
    sessionFilters,
    sessionPagination,
    groups,
    proxies,
    logs,
    status,
    testedApiKeyStatuses,
    pendingDeleteApiKeyHashes,
    apiKeyRowsExpanded,
    moderationTestPrompt,
    moderationTestImages,
    moderationTestResult,
    inputDetailRow,
    configForm,
    pagination,
    filters,
  } = state
  const statusTimer = useRef<number | null>(null)
  const statusRequestSeq = useRef(0)
  const defaultBlockMessage = () => t('admin.riskControl.defaultBlockMessage')

  const pageTabs = [
    { value: 'overview', label: t('workspace.riskControl'), panelId: 'risk-overview-panel' },
    { value: 'records', label: t('workspace.auditRecords'), panelId: 'risk-records-panel' },
  ]
  const settingsTabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'basic', label: t('admin.riskControl.tabs.basic') },
    { id: 'scope', label: t('admin.riskControl.tabs.scope') },
    { id: 'runtime', label: t('admin.riskControl.tabs.runtime') },
    { id: 'response', label: t('admin.riskControl.tabs.response') },
    { id: 'riskThresholds', label: t('admin.riskControl.tabs.riskThresholds') },
    { id: 'keywords', label: t('admin.riskControl.tabs.keywords') },
    { id: 'sessionBlocks', label: t('admin.riskControl.tabs.sessionBlocks') },
    { id: 'retention', label: t('admin.riskControl.tabs.retention') },
  ]
  const modeOptions: SelectOption[] = [
    { value: 'pre_block', label: t('admin.riskControl.modePreBlock') },
    { value: 'observe', label: t('admin.riskControl.modeObserve') },
    { value: 'off', label: t('admin.riskControl.modeOff') },
  ]
  const textAPIModeOptions: SelectOption[] = [
    { value: 'auto', label: t(configForm.mode === 'observe' ? 'admin.riskControl.textApiModes.autoObserve' : 'admin.riskControl.textApiModes.auto') },
    { value: 'blocking', label: t(configForm.mode === 'observe' ? 'admin.riskControl.textApiModes.normalObserve' : 'admin.riskControl.textApiModes.blocking') },
    { value: 'observe', label: t('admin.riskControl.textApiModes.observe') },
    { value: 'off', label: t('admin.riskControl.textApiModes.off') },
  ]
  const effectiveTextPolicyDescription = (() => {
    const mode = configForm.mode === 'off' ? 'off' : configForm.mode
    const policy = mode === 'off' ? 'any' : configForm.text_api_mode
    return t(`admin.riskControl.policyHelp.combinations.${mode}.${policy}`)
  })()
  const policyMatrixRows = (() => {
    const combinations = [
      ['pre_block', 'auto', 'depends'], ['pre_block', 'blocking', 'yes'],
      ['pre_block', 'observe', 'textNoImageYes'], ['pre_block', 'off', 'textNo'],
      ['observe', 'auto', 'no'], ['observe', 'blocking', 'no'],
      ['observe', 'observe', 'no'], ['observe', 'off', 'no'], ['off', 'any', 'no'],
    ] as const
    return combinations.map(([mode, policy, block]) => ({
      mode, policy,
      modeLabel: t(`admin.riskControl.policyHelp.modeLabels.${mode}`),
      policyLabel: t(`admin.riskControl.policyHelp.policyLabels.${policy}`),
      behavior: t(`admin.riskControl.policyHelp.combinations.${mode}.${policy}`),
      canBlock: t(`admin.riskControl.policyHelp.blockLabels.${block}`),
    }))
  })()
  const keywordBlockingModeOptions: Array<{ value: KeywordBlockingMode; label: string; description: string }> = [
    { value: 'keyword_and_api', label: t('admin.riskControl.keywordModeKeywordAndApi'), description: t('admin.riskControl.keywordModeKeywordAndApiDesc') },
    { value: 'keyword_only', label: t('admin.riskControl.keywordModeKeywordOnly'), description: t('admin.riskControl.keywordModeKeywordOnlyDesc') },
    { value: 'api_only', label: t('admin.riskControl.keywordModeApiOnly'), description: t('admin.riskControl.keywordModeApiOnlyDesc') },
  ]
  const modelFilterOptions: Array<{ value: ContentModerationModelFilterType; label: string; description: string }> = [
    { value: 'all', label: t('admin.riskControl.modelFilterAll'), description: t('admin.riskControl.modelFilterAllDesc') },
    { value: 'include', label: t('admin.riskControl.modelFilterInclude'), description: t('admin.riskControl.modelFilterIncludeDesc') },
    { value: 'exclude', label: t('admin.riskControl.modelFilterExclude'), description: t('admin.riskControl.modelFilterExcludeDesc') },
  ]
  const keywordNoticeTones = {
    info: {
      icon: 'infoCircle' as const,
      toneClass: 'border-primary-100 bg-primary-50/60 dark:border-primary-900/40 dark:bg-primary-900/10',
      iconClass: 'mt-0.5 shrink-0 text-primary-500 dark:text-primary-300',
      titleClass: 'text-primary-700 dark:text-primary-200',
    },
    warning: {
      icon: 'exclamationTriangle' as const,
      toneClass: 'border-amber-200 bg-amber-50/[0.15] dark:border-amber-900/40 dark:bg-amber-900/20',
      iconClass: 'mt-0.5 shrink-0 text-amber-500 dark:text-amber-300',
      titleClass: 'text-amber-700 dark:text-amber-200',
    },
  }
  const keywordNotice: KeywordNoticeView = (() => {
    const strategy = configForm.keyword_blocking_mode
    if (strategy === 'api_only') {
      return { ...keywordNoticeTones.info, title: t('admin.riskControl.keywordModeApiOnlyNotice'), description: t('admin.riskControl.keywordModeApiOnlyDesc') }
    }
    if (configForm.mode !== 'pre_block') {
      return { ...keywordNoticeTones.warning, title: t('admin.riskControl.blockedKeywordsModeWarning', { mode: modeLabel(configForm.mode) }), description: t('admin.riskControl.blockedKeywordsDescription') }
    }
    if (strategy === 'keyword_only') {
      return { ...keywordNoticeTones.info, title: t('admin.riskControl.keywordModeKeywordOnlyNotice'), description: t('admin.riskControl.keywordModeKeywordOnlyDesc') }
    }
    return { ...keywordNoticeTones.info, title: t('admin.riskControl.blockedKeywordsPreBlockHint'), description: t('admin.riskControl.blockedKeywordsDescription') }
  })()
  const resultOptions: SelectOption[] = [
    { value: '', label: t('admin.riskControl.result.all') },
    { value: 'hit', label: t('admin.riskControl.result.hit') },
    { value: 'blocked', label: t('admin.riskControl.result.blocked') },
    { value: 'pass', label: t('admin.riskControl.result.pass') },
    { value: 'error', label: t('admin.riskControl.result.error') },
  ]
  const endpointOptions: SelectOption[] = [
    { value: '', label: t('admin.riskControl.filters.allEndpoints') },
    { value: '/v1/messages', label: '/v1/messages' },
    { value: '/v1/responses', label: '/v1/responses' },
    { value: '/v1/chat/completions', label: '/v1/chat/completions' },
    { value: '/v1beta/models', label: '/v1beta/models' },
    { value: '/v1/images/generations', label: '/v1/images/generations' },
    { value: '/v1/images/edits', label: '/v1/images/edits' },
  ]
  const groupFilterOptions: SelectOption[] = [
    { value: 0, label: t('admin.riskControl.filters.allGroups') },
    ...groups.map((group) => ({ value: group.id, label: `${group.name} (${group.platform})` })),
  ]
  const selectedGroupCount = String(configForm.group_ids.length)
  const modelFilterModelCount = configForm.model_filter_models.length
  const modelFilterSummary = (() => {
    if (configForm.model_filter_type === 'include') return t('admin.riskControl.modelFilterIncludeSummary', { count: modelFilterModelCount })
    if (configForm.model_filter_type === 'exclude') return t('admin.riskControl.modelFilterExcludeSummary', { count: modelFilterModelCount })
    return t('admin.riskControl.modelFilterAllSummary')
  })()
  const modelFilterPreviewModels = configForm.model_filter_models.slice(0, 6)
  const hiddenModelFilterModelCount = Math.max(0, configForm.model_filter_models.length - modelFilterPreviewModels.length)
  const filteredGroups = (() => {
    const keyword = groupSearch.trim().toLowerCase()
    if (!keyword) return groups
    return groups.filter((group) => group.name.toLowerCase().includes(keyword) || String(group.platform).toLowerCase().includes(keyword))
  })()
  const inputApiKeyCount = parseApiKeys(configForm.api_keys_text).length
  const blockedKeywordList = parseBlockedKeywords(configForm.blocked_keywords_text)
  const blockedKeywordCount = blockedKeywordList.length
  const pendingDeletedApiKeyCount = pendingDeleteApiKeyHashes.length
  const effectiveStoredApiKeyCount = Math.max(0, configForm.api_key_count - pendingDeletedApiKeyCount)
  const apiKeysPlaceholder = configForm.api_keys_mode === 'replace'
    ? t('admin.riskControl.apiKeysPlaceholderReplace')
    : t('admin.riskControl.apiKeysPlaceholder')
  const apiKeysModeHint = configForm.api_keys_mode === 'replace'
    ? t('admin.riskControl.apiKeysModeReplaceHint')
    : t('admin.riskControl.apiKeysModeAppendHint')
  const hasModerationAuditInput = moderationTestPrompt.trim() !== '' || moderationTestImages.length > 0
  const isFlaggedHashInputValid = /^[a-fA-F0-9]{64}$/.test(flaggedHashInput.trim())
  const storedApiKeyTestButtonText = (() => {
    if (apiKeyTesting) return t('admin.riskControl.testingApiKeys')
    if (hasModerationAuditInput) return t('admin.riskControl.testContentWithStoredApiKey')
    return t('admin.riskControl.testStoredApiKeys')
  })()
  const savedApiKeyRowsFor = (snapshot: RiskState): ContentModerationAPIKeyStatus[] => {
    const rows = snapshot.status?.api_key_statuses?.length ? snapshot.status.api_key_statuses : snapshot.configForm.api_key_statuses
    return Array.isArray(rows) ? rows : []
  }
  const savedApiKeyRows = savedApiKeyRowsFor(state)
  const apiKeyRows = [...savedApiKeyRows, ...testedApiKeyStatuses]
  const visibleApiKeyRows = apiKeyRowsExpanded ? apiKeyRows : apiKeyRows.slice(0, maxVisibleApiKeyRows)
  const hiddenApiKeyRowCount = Math.max(0, apiKeyRows.length - visibleApiKeyRows.length)
  const canToggleApiKeyRows = apiKeyRows.length > maxVisibleApiKeyRows
  const activeSavedApiKeyRows = savedApiKeyRows.filter((row) => !isStoredApiKeyPendingDelete(row))
  const apiKeyHealthBadges = (() => {
    const counts: Record<ContentModerationAPIKeyStatus['status'], number> = { ok: 0, error: 0, frozen: 0, unknown: 0 }
    for (const row of activeSavedApiKeyRows) {
      counts[row.status] = (counts[row.status] ?? 0) + 1
    }
    if (activeSavedApiKeyRows.length === 0 && effectiveStoredApiKeyCount > 0) {
      counts.unknown = effectiveStoredApiKeyCount
    }
    return (['ok', 'frozen', 'error', 'unknown'] as Array<ContentModerationAPIKeyStatus['status']>)
      .map((item) => ({ status: item, count: counts[item] }))
      .filter((item) => item.count > 0)
  })()
  const apiKeyHealthSummary = (() => {
    if (!configForm.api_key_configured) return ''
    if (apiKeyHealthBadges.length === 0) return t('admin.riskControl.apiKeyStatusUnknown')
    return apiKeyHealthBadges.map((badge) => `${apiKeyStatusLabel(badge.status)} ${badge.count}`).join(' · ')
  })()
  const runtimeMode: ModerationMode = status?.mode ?? configForm.mode
  const runtimeBadgeText = (() => {
    if (!status?.risk_control_enabled) return t('admin.riskControl.riskSwitchOff')
    if (!configForm.enabled || configForm.mode === 'off') return t('admin.riskControl.overview.disabled')
    return t('admin.riskControl.overview.enabled')
  })()
  const runtimeBadgeClass = (() => {
    if (!status?.risk_control_enabled || !configForm.enabled || configForm.mode === 'off') {
      return 'badge-gray'
    }
    return 'badge-success'
  })()
  const overviewItems: OverviewItem[] = [
    {
      key: 'status',
      label: t('admin.riskControl.overview.status'),
      value: configForm.enabled ? t('admin.riskControl.overview.enabled') : t('admin.riskControl.overview.disabled'),
      meta: modeLabel(configForm.mode),
      icon: 'shield',
      tone: configForm.enabled ? 'tone-emerald' : 'tone-amber',
      badge: runtimeBadgeText,
      badgeClass: runtimeBadgeClass,
    },
    {
      key: 'api-key',
      label: t('admin.riskControl.overview.apiKey'),
      value: configForm.api_key_configured ? t('admin.riskControl.apiKeyCount', { count: configForm.api_key_count }) : t('admin.riskControl.notConfigured'),
      meta: configForm.api_key_configured ? apiKeyHealthSummary || configForm.model || '-' : configForm.model || '-',
      icon: 'key',
      tone: 'tone-cyan',
    },
    {
      key: 'scope',
      label: t('admin.riskControl.overview.groupScope'),
      value: configForm.all_groups ? t('admin.riskControl.allGroups') : selectedGroupCount,
      meta: modelFilterSummary,
      icon: 'users',
      tone: 'tone-indigo',
    },
    {
      key: 'logs',
      label: t('admin.riskControl.overview.logs'),
      value: formatNumber(pagination.total),
      numericValue: pagination.total,
      meta: t('admin.riskControl.overview.currentFilter'),
      icon: 'document',
      tone: 'tone-amber',
    },
  ]
  const moderationScoreRows: ModerationScoreRow[] = (() => {
    const result = moderationTestResult
    if (!result) return []
    return Object.entries(result.category_scores || {})
      .map(([category, score]) => {
        const threshold = result.thresholds?.[category] ?? 1
        return { category, score, threshold, hit: score >= threshold }
      })
      .sort((a, b) => b.score - a.score)
  })()
  const riskThresholdRows: RiskThresholdRow[] = riskThresholdCategories.map((category) => ({
    category,
    value: configForm.thresholds[category] ?? riskThresholdDefaults[category],
    defaultValue: riskThresholdDefaults[category],
  }))
  const inputDetailText = (() => {
    if (!inputDetailRow) return '-'
    return inputDetailRow.input_content || inputDetailRow.input_excerpt || inputDetailRow.error || '-'
  })()
  const inputDetailSecondaryError = (() => {
    if (!inputDetailRow) return ''
    if (!inputDetailRow.input_excerpt || !inputDetailRow.error) return ''
    return inputDetailRow.error
  })()
  const queueUsagePercent = `${Math.min(100, Math.max(0, status?.queue_usage_percent ?? 0)).toFixed(1)}%`
  const queueUsageStyle = { width: queueUsagePercent }
  const showPreBlockRuntimeCard = runtimeMode === 'pre_block'
  const showWorkerRuntimeCard = runtimeMode === 'observe'
  const extractionMetricItems = [
    { key: 'attempted', label: t('admin.riskControl.extractionAttempted'), value: status?.extraction_attempted ?? 0, valueClass: 'text-gray-900 dark:text-white' },
    { key: 'succeeded', label: t('admin.riskControl.extractionSucceeded'), value: status?.extraction_succeeded ?? 0, valueClass: 'text-emerald-700 dark:text-emerald-300' },
    { key: 'empty', label: t('admin.riskControl.extractionEmpty'), value: status?.extraction_empty ?? 0, valueClass: 'text-gray-900 dark:text-white' },
    { key: 'failed', label: t('admin.riskControl.extractionFailed'), value: status?.extraction_failed ?? 0, valueClass: (status?.extraction_failed ?? 0) > 0 ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-white' },
  ]
  const preBlockMetricItems = [
    { key: 'active', label: t('admin.riskControl.preBlockActive'), value: status?.pre_block_active ?? 0, suffix: '', meta: t('admin.riskControl.preBlockActiveHint'), tone: 'tone-cyan' },
    { key: 'checked', label: t('admin.riskControl.preBlockChecked'), value: status?.pre_block_checked ?? 0, suffix: '', meta: t('admin.riskControl.preBlockCheckedHint'), tone: 'tone-indigo' },
    { key: 'allowed', label: t('admin.riskControl.preBlockAllowed'), value: status?.pre_block_allowed ?? 0, suffix: '', meta: t('admin.riskControl.preBlockAllowedHint'), tone: 'tone-emerald' },
    { key: 'blocked', label: t('admin.riskControl.preBlockBlocked'), value: status?.pre_block_blocked ?? 0, suffix: '', meta: t('admin.riskControl.preBlockBlockedHint'), tone: 'tone-rose' },
    { key: 'errors', label: t('admin.riskControl.preBlockErrors'), value: status?.pre_block_errors ?? 0, suffix: '', meta: t('admin.riskControl.preBlockErrorsHint'), tone: 'tone-amber' },
    { key: 'latency', label: t('admin.riskControl.preBlockAvgLatency'), value: status?.pre_block_avg_latency_ms ?? 0, suffix: ' ms', meta: t('admin.riskControl.preBlockAvgLatencyHint'), tone: 'tone-pink' },
  ]
  const preBlockAPIKeyLoads: ContentModerationAPIKeyLoad[] = [...(status?.pre_block_api_key_loads ?? [])].sort((a, b) => a.index - b.index)
  const preBlockAPIKeyMaxTotal = Math.max(1, ...preBlockAPIKeyLoads.map((item) => item.total || 0))
  const preBlockAPIKeyLoadSummaryText = t('admin.riskControl.preBlockAPIKeyLoadSummary', {
    active: formatNumber(status?.pre_block_api_key_active ?? 0),
    available: formatNumber(status?.pre_block_api_key_available_count ?? 0),
    total: formatNumber(status?.pre_block_api_key_total_calls ?? 0),
    workerActive: formatNumber(status?.active_workers ?? 0),
    workerTotal: formatNumber(status?.worker_count ?? configForm.worker_count),
  })
  function preBlockAPIKeyLoadWidth(total: number): string {
    return `${Math.min(100, Math.max(0, (total / preBlockAPIKeyMaxTotal) * 100)).toFixed(1)}%`
  }
  const workerSlots = (() => {
    const total = Math.max(0, status?.worker_count ?? configForm.worker_count)
    const active = Math.max(0, status?.active_workers ?? 0)
    const enabled = Boolean(status?.risk_control_enabled && status?.enabled && status?.mode !== 'off')
    return Array.from({ length: total }, (_, index) => ({
      id: index + 1,
      state: (!enabled ? 'disabled' : index < active ? 'active' : 'idle') as WorkerSlotState,
      label: !enabled
        ? t('admin.riskControl.workerDisabled')
        : index < active
          ? t('admin.riskControl.workerActive')
          : t('admin.riskControl.workerIdle'),
    }))
  })()

    function applyConfig(config: ContentModerationConfig) {
      const modelFilter = normalizeModelFilter(config.model_filter)
      update({
        pendingDeleteApiKeyHashes: [],
        testedApiKeyStatuses: [],
        apiKeyRowsExpanded: false,
        configForm: {
          enabled: config.enabled,
          mode: config.mode,
          base_url: config.base_url || 'https://api.openai.com',
          model: config.model || 'omni-moderation-latest',
          proxy_id: config.proxy_id || null,
          api_keys_text: '',
          api_key_configured: config.api_key_configured,
          api_key_masked: config.api_key_masked || '',
          api_key_count: config.api_key_count || 0,
          api_key_masks: Array.isArray(config.api_key_masks) ? [...config.api_key_masks] : [],
          api_key_statuses: Array.isArray(config.api_key_statuses) ? [...config.api_key_statuses] : [],
          endpoints: (Array.isArray(config.endpoints) ? config.endpoints : []).map((endpoint) => ({
            ...endpoint,
            proxy_id: endpoint.proxy_id ?? null,
            api_key_masks: [...(endpoint.api_key_masks || [])],
            api_key_statuses: [...(endpoint.api_key_statuses || [])],
            api_keys_text: '',
            persisted: true,
          })),
          api_keys_mode: 'append',
          clear_api_key: false,
          timeout_ms: config.timeout_ms || 3000,
          retry_count: config.retry_count ?? 2,
          sample_rate: config.sample_rate ?? 100,
          all_groups: config.all_groups,
          group_ids: Array.isArray(config.group_ids) ? [...config.group_ids] : [],
          record_non_hits: config.record_non_hits,
          worker_count: config.worker_count || 4,
          queue_size: config.queue_size || 32768,
          block_status: config.block_status || 403,
          block_message: config.block_message || defaultBlockMessage(),
          email_on_hit: config.email_on_hit ?? true,
          auto_ban_enabled: config.auto_ban_enabled ?? true,
          cyber_policy_auto_ban_enabled: config.cyber_policy_auto_ban_enabled ?? false,
          cyber_policy_exclude_from_ban_count: config.cyber_policy_exclude_from_ban_count ?? false,
          ban_threshold: config.ban_threshold || 10,
          violation_window_hours: config.violation_window_hours || 720,
          hit_retention_days: config.hit_retention_days || 180,
          non_hit_retention_days: Math.min(Math.max(config.non_hit_retention_days || 3, 1), 3),
          pre_hash_check_enabled: config.pre_hash_check_enabled ?? false,
          session_block_enabled: config.session_block_enabled ?? false,
          session_block_ttl_seconds: config.session_block_ttl_seconds || 2592000,
          thresholds: riskThresholdsFromConfig(config.thresholds),
          blocked_keywords_text: Array.isArray(config.blocked_keywords) ? config.blocked_keywords.join('\n') : '',
          keyword_blocking_mode: normalizeKeywordBlockingMode(config.keyword_blocking_mode),
          text_api_mode: config.text_api_mode || 'blocking',
          model_filter_type: modelFilter.type,
          model_filter_models: modelFilter.models,
        },
      })
    }

    async function loadAll() {
      update({ loading: true })
      try {
        const [config, groupItems, runtimeStatus, proxyItems] = await Promise.all([
          adminAPI.riskControl.getConfig(),
          adminAPI.groups.getAll(),
          adminAPI.riskControl.getStatus(),
          // 代理列表加载失败不阻塞风控页面（仅影响下拉可选项）
          adminAPI.proxies.getAll().catch(() => [] as Proxy[]),
        ])
        applyConfig(config)
        update({
          groups: Array.isArray(groupItems) ? groupItems : [],
          status: runtimeStatus,
          proxies: Array.isArray(proxyItems) ? proxyItems : [],
        })
        if (Array.isArray(runtimeStatus.api_key_statuses)) {
          updateConfigForm({ api_key_statuses: [...runtimeStatus.api_key_statuses] })
          prunePendingDeleteAPIKeyHashes()
        }
        mergeEndpointRuntime(runtimeStatus.endpoints)
        await Promise.all([loadLogs(), loadSessionBlocks()])
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.loadFailed')))
      } finally {
        update({ loading: false })
      }
    }

    async function loadStatus(silent = true) {
      const seq = ++statusRequestSeq.current
      update({ statusLoading: true })
      try {
        const runtimeStatus = await adminAPI.riskControl.getStatus()
        if (seq !== statusRequestSeq.current) return
        update({ status: runtimeStatus })
        if (Array.isArray(runtimeStatus.api_key_statuses)) {
          updateConfigForm({ api_key_statuses: [...runtimeStatus.api_key_statuses] })
          prunePendingDeleteAPIKeyHashes()
        }
        mergeEndpointRuntime(runtimeStatus.endpoints)
      } catch (err: unknown) {
        if (seq !== statusRequestSeq.current) return
        if (!silent) {
          useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.statusFailed')))
        }
      } finally {
        if (seq === statusRequestSeq.current) update({ statusLoading: false })
      }
    }

    async function saveConfig() {
      const snapshot = stateRef.current
      const configForm = snapshot.configForm
      update({ saving: true })
      try {
        const modelFilterPayload = buildModelFilterPayload()
        if (modelFilterPayload.type !== 'all' && modelFilterPayload.models.length === 0) {
          useAppStore.getState().showError(t('admin.riskControl.modelFilterModelsRequired'))
          return
        }
        const payload: UpdateContentModerationConfig = {
          enabled: configForm.enabled,
          mode: configForm.mode,
          base_url: configForm.base_url,
          model: configForm.model,
          // 后端语义：0 清除代理（直连），>0 指定代理
          proxy_id: configForm.proxy_id ?? 0,
          timeout_ms: Number(configForm.timeout_ms) || 3000,
          retry_count: Number(configForm.retry_count) || 0,
          sample_rate: Number(configForm.sample_rate) || 0,
          all_groups: configForm.all_groups,
          group_ids: configForm.all_groups ? [] : [...configForm.group_ids],
          record_non_hits: configForm.record_non_hits,
          clear_api_key: configForm.clear_api_key,
          worker_count: Number(configForm.worker_count) || 4,
          queue_size: Number(configForm.queue_size) || 32768,
          block_status: Number(configForm.block_status) || 403,
          block_message: configForm.block_message || defaultBlockMessage(),
          email_on_hit: configForm.email_on_hit,
          auto_ban_enabled: configForm.auto_ban_enabled,
          cyber_policy_auto_ban_enabled: configForm.cyber_policy_auto_ban_enabled,
          cyber_policy_exclude_from_ban_count: configForm.cyber_policy_exclude_from_ban_count,
          ban_threshold: Number(configForm.ban_threshold) || 10,
          violation_window_hours: Number(configForm.violation_window_hours) || 720,
          hit_retention_days: Number(configForm.hit_retention_days) || 180,
          non_hit_retention_days: Math.min(Math.max(Number(configForm.non_hit_retention_days) || 3, 1), 3),
          pre_hash_check_enabled: configForm.pre_hash_check_enabled,
          session_block_enabled: configForm.session_block_enabled,
          session_block_ttl_seconds: Number(configForm.session_block_ttl_seconds) || 2592000,
          thresholds: buildRiskThresholdPayload(),
          blocked_keywords: blockedKeywordList,
          keyword_blocking_mode: configForm.keyword_blocking_mode,
          text_api_mode: configForm.text_api_mode,
          model_filter: modelFilterPayload,
          endpoints: configForm.endpoints.map((endpoint, index) => ({
            id: endpoint.id,
            name: endpoint.name,
            enabled: endpoint.enabled,
            priority: index + 1,
            base_url: endpoint.base_url,
            model: endpoint.model,
            proxy_id: endpoint.proxy_id ?? null,
            api_keys: parseApiKeys(endpoint.api_keys_text),
            timeout_ms: Number(endpoint.timeout_ms) || 3000,
            cooldown_seconds: Number(endpoint.cooldown_seconds) || 60,
            failure_threshold: Number(endpoint.failure_threshold) || 1,
            manual_paused: endpoint.manual_paused,
          })),
        }
        const keys = parseApiKeys(configForm.api_keys_text)
        if (!payload.clear_api_key && configForm.api_keys_mode === 'replace' && keys.length === 0) {
          useAppStore.getState().showError(t('admin.riskControl.apiKeysReplaceNoInput'))
          return
        }
        if (keys.length > 0) {
          payload.api_keys = keys
          payload.api_keys_mode = configForm.api_keys_mode
          payload.clear_api_key = false
        }
        if (!payload.clear_api_key && configForm.api_keys_mode !== 'replace' && snapshot.pendingDeleteApiKeyHashes.length > 0) {
          payload.delete_api_key_hashes = [...snapshot.pendingDeleteApiKeyHashes]
        }

        const updated = await adminAPI.riskControl.updateConfig(payload)
        applyConfig(updated)
        update({ settingsOpen: false })
        useAppStore.getState().showSuccess(t('admin.riskControl.saved'))
        await Promise.all([loadStatus(true), loadLogs()])
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.saveFailed')))
      } finally {
        update({ saving: false })
      }
    }

    async function loadLogs() {
      const snapshot = stateRef.current
      update({ logsLoading: true })
      try {
        const params = {
          page: snapshot.pagination.page,
          page_size: snapshot.pagination.page_size,
          result: snapshot.filters.result || undefined,
          group_id: snapshot.filters.group_id || undefined,
          endpoint: snapshot.filters.endpoint || undefined,
          search: snapshot.filters.search || undefined,
          from: normalizeDateTimeLocal(snapshot.filters.from),
          to: normalizeDateTimeLocal(snapshot.filters.to),
        }
        const result = await adminAPI.riskControl.listLogs(params)
        update({
          logs: Array.isArray(result?.items) ? result.items : [],
          pagination: {
            total: Number(result?.total) || 0,
            page: Number(result?.page) || 1,
            page_size: Number(result?.page_size) || snapshot.pagination.page_size,
            pages: Number(result?.pages) || 0,
          },
        })
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.logsFailed')))
      } finally {
        update({ logsLoading: false })
      }
    }

    function canUnbanRow(row: ContentModerationLog): boolean {
      return Boolean(row.auto_banned && row.user_id && row.user_status === 'disabled')
    }

    function inputSummaryText(row: ContentModerationLog): string {
      return row.input_excerpt || row.error || '-'
    }

    function openInputDetail(row: ContentModerationLog) {
      update({ inputDetailRow: row })
    }

    function closeInputDetail() {
      update({ inputDetailRow: null })
    }

    async function unbanUser(row: ContentModerationLog) {
      if (!row.user_id || stateRef.current.unbanningUserID !== null) return
      update({ unbanningUserID: row.user_id })
      try {
        const result = await adminAPI.riskControl.unbanUser(row.user_id)
        update({
          logs: stateRef.current.logs.map((item) => {
            if (item.user_id !== row.user_id) return item
            return { ...item, user_status: result.status }
          }),
        })
        useAppStore.getState().showSuccess(t('admin.riskControl.unbanSuccess'))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.unbanFailed')))
      } finally {
        update({ unbanningUserID: null })
      }
    }

    async function deleteFlaggedHash() {
      const snapshot = stateRef.current
      if (!/^[a-fA-F0-9]{64}$/.test(snapshot.flaggedHashInput.trim()) || snapshot.hashActionLoading) return
      update({ hashActionLoading: true })
      try {
        const result = await adminAPI.riskControl.deleteFlaggedHash(snapshot.flaggedHashInput)
        update({ flaggedHashInput: '' })
        await loadStatus(true)
        useAppStore.getState().showSuccess(result.deleted ? t('admin.riskControl.flaggedHashDeleted') : t('admin.riskControl.flaggedHashNotFound'))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.flaggedHashDeleteFailed')))
      } finally {
        update({ hashActionLoading: false })
      }
    }

    async function clearFlaggedHashes() {
      if (stateRef.current.hashActionLoading) return
      const confirmed = window.confirm(t('admin.riskControl.clearFlaggedHashesConfirm'))
      if (!confirmed) return
      update({ hashActionLoading: true })
      try {
        const result = await adminAPI.riskControl.clearFlaggedHashes()
        await loadStatus(true)
        useAppStore.getState().showSuccess(t('admin.riskControl.flaggedHashesCleared', { count: result.deleted }))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.flaggedHashesClearFailed')))
      } finally {
        update({ hashActionLoading: false })
      }
    }

    async function loadSessionBlocks() {
      const snapshot = stateRef.current
      update({ sessionBlocksLoading: true })
      try {
        const result = await adminAPI.riskControl.listSessionBlocks({
          page: snapshot.sessionPagination.page,
          page_size: snapshot.sessionPagination.page_size,
          search: snapshot.sessionFilters.search || undefined,
        })
        update({
          sessionBlocks: Array.isArray(result?.items) ? result.items : [],
          sessionPagination: {
            total: Number(result?.total) || 0,
            pages: Number(result?.pages) || 0,
            page: Number(result?.page) || 1,
            page_size: Number(result?.page_size) || snapshot.sessionPagination.page_size,
          },
        })
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.sessionBlockDeleteFailed')))
      } finally {
        update({ sessionBlocksLoading: false })
      }
    }

    function reloadSessionBlocksFromFirstPage() {
      updateSessionPagination({ page: 1 })
      void loadSessionBlocks()
    }

    function onSessionPageChange(page: number) {
      updateSessionPagination({ page })
      void loadSessionBlocks()
    }

    function onSessionPageSizeChange(pageSize: number) {
      updateSessionPagination({ page_size: pageSize, page: 1 })
      void loadSessionBlocks()
    }

    async function deleteSessionBlock(blockKey: string) {
      if (!blockKey || stateRef.current.sessionActionLoading) return
      update({ sessionActionLoading: true })
      try {
        const result = await adminAPI.riskControl.deleteSessionBlock(blockKey)
        await loadSessionBlocks()
        await loadStatus(true)
        useAppStore.getState().showSuccess(result.deleted ? t('admin.riskControl.sessionBlockDeleted', { count: 1 }) : t('admin.riskControl.sessionBlockNotFound'))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.sessionBlockDeleteFailed')))
      } finally {
        update({ sessionActionLoading: false })
      }
    }

    async function clearSessionBlocks() {
      if (stateRef.current.sessionActionLoading) return
      const confirmed = window.confirm(t('admin.riskControl.clearSessionBlocksConfirm'))
      if (!confirmed) return
      update({ sessionActionLoading: true })
      try {
        const result = await adminAPI.riskControl.clearSessionBlocks()
        await loadSessionBlocks()
        await loadStatus(true)
        useAppStore.getState().showSuccess(t('admin.riskControl.sessionBlocksCleared', { count: result.deleted }))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.sessionBlocksClearFailed')))
      } finally {
        update({ sessionActionLoading: false })
      }
    }

    function openSettings() {
      update({ activeSettingsTab: 'basic', settingsOpen: true })
      void loadSessionBlocks()
    }

    function mergeEndpointRuntime(endpoints: ContentModerationEndpoint[] | undefined) {
      if (!Array.isArray(endpoints)) return
      const runtimeByID = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]))
      updateConfigForm({
        endpoints: stateRef.current.configForm.endpoints.map((endpoint) => {
          const latest = runtimeByID.get(endpoint.id)
          return latest ? { ...endpoint, runtime: latest.runtime, manual_paused: latest.manual_paused, enabled: latest.enabled } : endpoint
        }),
      })
    }

    function addModerationEndpoint() {
      const id = `endpoint-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
      const endpoints = stateRef.current.configForm.endpoints
      updateConfigForm({
        endpoints: [...endpoints, {
          id,
          name: t('admin.riskControl.endpointPool.defaultName', { index: endpoints.length + 1 }),
          enabled: true,
          priority: endpoints.length + 1,
          base_url: 'https://api.openai.com',
          model: 'omni-moderation-latest',
          proxy_id: null,
          api_key_configured: false,
          api_key_count: 0,
          api_key_masks: [],
          api_key_statuses: [],
          timeout_ms: 3000,
          cooldown_seconds: 60,
          failure_threshold: 1,
          manual_paused: false,
          runtime: { status: 'healthy', failure_count: 0, last_error: '', half_open: false },
          api_keys_text: '',
          persisted: false,
        }],
      })
    }

    function removeModerationEndpoint(index: number) {
      const endpoints = stateRef.current.configForm.endpoints
      if (endpoints.length <= 1) return
      updateConfigForm({ endpoints: endpoints.filter((_, i) => i !== index) })
    }

    function moveModerationEndpoint(index: number, direction: -1 | 1) {
      const endpoints = [...stateRef.current.configForm.endpoints]
      const next = index + direction
      if (next < 0 || next >= endpoints.length) return
      const [endpoint] = endpoints.splice(index, 1)
      if (endpoint) endpoints.splice(next, 0, endpoint)
      updateConfigForm({ endpoints })
    }

    function updateEndpoint(index: number, patch: Partial<ModerationEndpointDraft>) {
      updateConfigForm({
        endpoints: stateRef.current.configForm.endpoints.map((item, i) => i === index ? { ...item, ...patch } : item),
      })
    }

    function updateThreshold(category: string, value: number) {
      updateConfigForm({ thresholds: { ...stateRef.current.configForm.thresholds, [category]: value } })
    }

    function endpointStatusLabel(endpoint: ModerationEndpointDraft): string {
      return t(`admin.riskControl.endpointPool.status.${endpoint.manual_paused ? 'manual_pause' : endpoint.runtime.status}`)
    }

    function effectiveEndpointStatus(endpoint: ModerationEndpointDraft): ContentModerationEndpointStatus {
      return endpoint.manual_paused ? 'manual_pause' : endpoint.runtime.status
    }

    function endpointStatusBadgeClass(endpoint: ModerationEndpointDraft): string {
      const status = effectiveEndpointStatus(endpoint)
      if (status === 'healthy') return 'bg-emerald-50/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
      if (status === 'error') return 'bg-red-50/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
      if (status === 'disabled') return 'surface-inset surface-muted'
      return 'bg-amber-50/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
    }

    function endpointStatusDotClass(endpoint: ModerationEndpointDraft): string {
      const status = effectiveEndpointStatus(endpoint)
      if (status === 'healthy') return 'bg-emerald-500'
      if (status === 'error') return 'bg-red-500'
      if (status === 'disabled') return 'bg-gray-400'
      return 'bg-amber-500'
    }

    async function testModerationEndpoint(endpoint: ModerationEndpointDraft) {
      const keys = parseApiKeys(endpoint.api_keys_text)
      if (!endpoint.api_key_configured && keys.length === 0) {
        useAppStore.getState().showError(t('admin.riskControl.endpointPool.keysRequired'))
        return
      }
      const snapshot = stateRef.current
      update({ endpointTestingID: endpoint.id })
      try {
        await adminAPI.riskControl.testAPIKeys({
          endpoint_id: endpoint.persisted ? endpoint.id : undefined,
          api_keys: keys,
          base_url: endpoint.base_url,
          model: endpoint.model,
          timeout_ms: Number(endpoint.timeout_ms) || 3000,
          proxy_id: endpoint.proxy_id ?? 0,
          prompt: snapshot.moderationTestPrompt,
          images: snapshot.moderationTestImages,
        })
        useAppStore.getState().showSuccess(t('admin.riskControl.endpointPool.testSuccess', { name: endpoint.name }))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.endpointPool.testFailed')))
      } finally {
        update({ endpointTestingID: null })
      }
    }

    async function toggleEndpointPause(endpoint: ModerationEndpointDraft) {
      if (!endpoint.persisted) {
        updateConfigForm({
          endpoints: stateRef.current.configForm.endpoints.map((item) => item.id === endpoint.id ? { ...item, manual_paused: !item.manual_paused } : item),
        })
        return
      }
      try {
        const updated = await adminAPI.riskControl.setEndpointPaused(endpoint.id, !endpoint.manual_paused)
        applyConfig(updated)
        useAppStore.getState().showSuccess(t(endpoint.manual_paused ? 'admin.riskControl.endpointPool.resumed' : 'admin.riskControl.endpointPool.paused'))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.endpointPool.pauseFailed')))
      }
    }

    function reloadLogsFromFirstPage() {
      updatePagination({ page: 1 })
      void loadLogs()
    }

    function onPageChange(page: number) {
      updatePagination({ page })
      void loadLogs()
    }

    function onPageSizeChange(pageSize: number) {
      updatePagination({ page: 1, page_size: pageSize })
      void loadLogs()
    }

    function toggleClearApiKey() {
      const configForm = stateRef.current.configForm
      const nextClear = !configForm.clear_api_key
      update({
        configForm: {
          ...configForm,
          clear_api_key: nextClear,
          ...(nextClear ? { api_keys_text: '', api_keys_mode: 'append' as APIKeysWriteMode } : {}),
        },
        ...(nextClear ? { testedApiKeyStatuses: [], pendingDeleteApiKeyHashes: [] } : {}),
      })
    }

    function setAPIKeysMode(mode: APIKeysWriteMode) {
      updateConfigForm({ api_keys_mode: mode })
      if (mode === 'replace') {
        update({ pendingDeleteApiKeyHashes: [] })
      }
    }

    function setModelFilterType(type: ContentModerationModelFilterType) {
      updateConfigForm({ model_filter_type: type, ...(type === 'all' ? { model_filter_models: [] } : {}) })
    }

    async function testApiKeys(useInputKeys: boolean) {
      const snapshot = stateRef.current
      const configForm = snapshot.configForm
      const keys = useInputKeys ? parseApiKeys(configForm.api_keys_text) : []
      if (useInputKeys && keys.length === 0) {
        useAppStore.getState().showError(t('admin.riskControl.apiKeyTestNoInput'))
        return
      }
      update({ apiKeyTesting: true })
      try {
        const result = await adminAPI.riskControl.testAPIKeys({
          api_keys: keys,
          base_url: configForm.base_url,
          model: configForm.model,
          timeout_ms: Number(configForm.timeout_ms) || 3000,
          // 与保存语义一致：0 强制直连，>0 指定代理，确保测试与实际审计走同一条链路
          proxy_id: configForm.proxy_id ?? 0,
          prompt: snapshot.moderationTestPrompt,
          images: snapshot.moderationTestImages,
        })
        update({ moderationTestResult: result.audit_result ?? null })
        if (useInputKeys) {
          update({ testedApiKeyStatuses: result.items.map((item) => ({ ...item, configured: false })) })
        } else {
          mergeConfiguredAPIKeyStatuses(result.items)
          update({ testedApiKeyStatuses: [] })
          await loadStatus(true)
        }
        useAppStore.getState().showSuccess(t('admin.riskControl.apiKeyTestDone', { count: result.items.length }))
      } catch (err: unknown) {
        useAppStore.getState().showError(extractApiErrorMessage(err, t('admin.riskControl.apiKeyTestFailed')))
      } finally {
        update({ apiKeyTesting: false })
      }
    }

    function mergeConfiguredAPIKeyStatuses(items: ContentModerationAPIKeyStatus[]) {
      const snapshot = stateRef.current
      const hasAuditInput = snapshot.moderationTestPrompt.trim() !== '' || snapshot.moderationTestImages.length > 0
      if (!hasAuditInput || snapshot.configForm.api_key_statuses.length === 0) {
        updateConfigForm({ api_key_statuses: items })
        return
      }
      const updates = new Map(items.map((item) => [item.key_hash, item]))
      updateConfigForm({ api_key_statuses: snapshot.configForm.api_key_statuses.map((item) => updates.get(item.key_hash) ?? item) })
    }

    function toggleDeleteStoredApiKey(row: ContentModerationAPIKeyStatus) {
      if (!row.configured || !row.key_hash) return
      const current = stateRef.current.pendingDeleteApiKeyHashes
      if (current.includes(row.key_hash)) {
        update({ pendingDeleteApiKeyHashes: current.filter((hash) => hash !== row.key_hash) })
        return
      }
      update({ pendingDeleteApiKeyHashes: [...current, row.key_hash] })
    }

    function isStoredApiKeyPendingDelete(row: ContentModerationAPIKeyStatus): boolean {
      return row.configured && row.key_hash !== '' && stateRef.current.pendingDeleteApiKeyHashes.includes(row.key_hash)
    }

    function prunePendingDeleteAPIKeyHashes() {
      const snapshot = stateRef.current
      const currentHashes = new Set(savedApiKeyRowsFor(snapshot).map((row) => row.key_hash).filter(Boolean))
      update({ pendingDeleteApiKeyHashes: snapshot.pendingDeleteApiKeyHashes.filter((hash) => currentHashes.has(hash)) })
    }

    function clearModerationTestInput() {
      update({ moderationTestPrompt: '', moderationTestImages: [], moderationTestResult: null })
    }

    function removeModerationTestImage(index: number) {
      update({ moderationTestImages: stateRef.current.moderationTestImages.filter((_, i) => i !== index) })
    }

    async function handleModerationImageUpload(event: ChangeEvent<HTMLInputElement>) {
      const input = event.target as HTMLInputElement
      await addModerationTestFiles(input.files)
      input.value = ''
    }

    async function handleModerationImageDrop(event: DragEvent) {
      await addModerationTestFiles(event.dataTransfer?.files ?? null)
    }

    async function handleModerationImagePaste(event: ReactClipboardEvent<HTMLDivElement>) {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
      if (files.length === 0) return
      event.preventDefault()
      await addModerationTestFiles(files)
    }

    async function addModerationTestFiles(files: FileList | File[] | null) {
      if (!files) return
      const items = Array.from(files).filter((file) => file.type.startsWith('image/'))
      for (const file of items) {
        if (stateRef.current.moderationTestImages.length >= maxModerationTestImages) {
          useAppStore.getState().showError(t('admin.riskControl.auditTestImageLimit', { count: maxModerationTestImages }))
          return
        }
        if (file.size > maxModerationTestImageSize) {
          useAppStore.getState().showError(t('admin.riskControl.auditTestImageTooLarge'))
          continue
        }
        try {
          const dataUrl = await fileToDataURL(file)
          update({ moderationTestImages: [...stateRef.current.moderationTestImages, dataUrl] })
        } catch {
          useAppStore.getState().showError(t('admin.riskControl.auditTestImageReadFailed'))
        }
      }
    }

    function fileToDataURL(file: File): Promise<string> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
    }

    function toggleGroup(groupID: number) {
      const current = stateRef.current.configForm.group_ids
      updateConfigForm({ group_ids: current.includes(groupID) ? current.filter((id) => id !== groupID) : [...current, groupID] })
    }

    function isGroupSelected(groupID: number): boolean {
      return stateRef.current.configForm.group_ids.includes(groupID)
    }

    function modeLabel(mode: ModerationMode): string {
      const found = modeOptions.find((option) => option.value === mode)
      return found?.label ?? mode
    }

    function modeDescription(mode: ModerationMode): string {
      const descriptions: Record<ModerationMode, string> = {
        pre_block: t('admin.riskControl.modePreBlockDesc'),
        observe: t('admin.riskControl.modeObserveDesc'),
        off: t('admin.riskControl.modeOffDesc'),
      }
      return descriptions[mode] ?? ''
    }

    function resultLabel(row: ContentModerationLog): string {
      if (row.action === 'cyber_policy') return t('admin.riskControl.action.cyberPolicy')
      if (row.action === 'claude_safeguard') return t('admin.riskControl.action.claudeSafeguard')
      if (row.action === 'image_safety') return t('admin.riskControl.action.imageSafety')
      if (row.action === 'openai_safety') return t('admin.riskControl.action.openaiSafety')
      if (row.action === 'keyword_block') return t('admin.riskControl.action.keywordBlock')
      if (row.action === 'hash_block') return t('admin.riskControl.action.hashBlock')
      if (row.action === 'session_block') return t('admin.riskControl.action.sessionBlock')
      if (row.action === 'shadow') return t('admin.riskControl.action.shadow')
      if (row.action === 'block') return t('admin.riskControl.action.block')
      if (row.action === 'error' || row.error) return t('admin.riskControl.action.error')
      if (row.flagged) return t('admin.riskControl.result.hit')
      return t('admin.riskControl.result.pass')
    }

    function resultBadgeClass(row: ContentModerationLog): string {
      if (row.action === 'block' || row.action === 'keyword_block' || row.action === 'hash_block' || row.action === 'session_block') return 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
      // image_safety stores the upstream image rejection in `error`; it is always log-only evidence and never counts toward auto-ban.
      if (row.action === 'image_safety') return 'bg-pink-100/[0.15] text-pink-700 dark:bg-pink-900/30 dark:text-pink-300'
      if (row.action === 'cyber_policy' || row.action === 'claude_safeguard' || row.action === 'openai_safety') {
        if (row.mode === 'risk_control_log_only' || row.mode === 'cyber_log_only') {
          return 'bg-pink-100/[0.15] text-pink-700 dark:bg-pink-900/30 dark:text-pink-300'
        }
        return 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
      }
      if (row.action === 'error' || row.error) return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
      if (row.flagged) return 'bg-pink-100/[0.15] text-pink-700 dark:bg-pink-900/30 dark:text-pink-300'
      return 'bg-green-100/[0.15] text-green-700 dark:bg-green-900/30 dark:text-green-300'
    }

    function workerSlotClass(state: WorkerSlotState): string {
      if (state === 'active') {
        return 'border-sky-200 bg-sky-50/[0.15] text-sky-700 dark:border-sky-900/60 dark:bg-sky-900/20 dark:text-sky-300'
      }
      if (state === 'idle') {
        return 'border-emerald-200 bg-emerald-50/[0.15] text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-900/20 dark:text-emerald-300'
      }
      return 'border-[var(--surface-edge)] surface-inset surface-muted'
    }

    function workerDotClass(state: WorkerSlotState): string {
      if (state === 'active') return 'bg-sky-500'
      if (state === 'idle') return 'bg-emerald-500'
      return 'bg-gray-300 dark:bg-dark-500'
    }

    function percent(value: number): string {
      if (!Number.isFinite(value)) return '-'
      return `${(value * 100).toFixed(1)}%`
    }

    function percentWidth(value: number): string {
      if (!Number.isFinite(value)) return '0%'
      return `${Math.min(100, Math.max(0, value * 100)).toFixed(1)}%`
    }

    function latencyText(value: number | null): string {
      if (value === null || value === undefined) return '-'
      return `${value} ms`
    }

    function apiKeyRowKey(row: ContentModerationAPIKeyStatus, index: number): string {
      return `${row.configured ? 'saved' : 'test'}-${row.key_hash || index}`
    }

    function apiKeyStatusLabel(statusValue: ContentModerationAPIKeyStatus['status']): string {
      const labels: Record<ContentModerationAPIKeyStatus['status'], string> = {
        ok: t('admin.riskControl.apiKeyStatusOk'),
        error: t('admin.riskControl.apiKeyStatusError'),
        frozen: t('admin.riskControl.apiKeyStatusFrozen'),
        unknown: t('admin.riskControl.apiKeyStatusUnknown'),
      }
      return labels[statusValue] ?? labels.unknown
    }

    function apiKeyStatusBadgeClass(statusValue: ContentModerationAPIKeyStatus['status']): string {
      const classes: Record<ContentModerationAPIKeyStatus['status'], string> = {
        ok: 'bg-emerald-50/[0.15] text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300',
        error: 'bg-amber-50/[0.15] text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
        frozen: 'bg-red-50/[0.15] text-red-700 dark:bg-red-900/20 dark:text-red-300',
        unknown: 'surface-inset surface-muted',
      }
      return classes[statusValue] ?? classes.unknown
    }

    function apiKeyStatusDotClass(statusValue: ContentModerationAPIKeyStatus['status']): string {
      const classes: Record<ContentModerationAPIKeyStatus['status'], string> = {
        ok: 'bg-emerald-500',
        error: 'bg-amber-500',
        frozen: 'bg-red-500',
        unknown: 'bg-gray-400',
      }
      return classes[statusValue] ?? classes.unknown
    }

    function apiKeyStatusMeta(row: ContentModerationAPIKeyStatus): string {
      const parts: string[] = []
      parts.push(t('admin.riskControl.apiKeyFailureCount', { count: row.failure_count || 0 }))
      if (row.last_latency_ms > 0) {
        parts.push(t('admin.riskControl.apiKeyLatency', { ms: row.last_latency_ms }))
      }
      if (row.last_http_status > 0) {
        parts.push(t('admin.riskControl.apiKeyHTTPStatus', { status: row.last_http_status }))
      }
      if (row.frozen_until) {
        parts.push(t('admin.riskControl.apiKeyFrozenUntil', { time: formatDateTime(row.frozen_until) }))
      } else if (row.last_checked_at) {
        parts.push(t('admin.riskControl.apiKeyLastChecked', { time: formatDateTime(row.last_checked_at) }))
      } else {
        parts.push(t('admin.riskControl.apiKeyNotTested'))
      }
      return parts.join(' / ')
    }

    function parseApiKeys(value: string): string[] {
      return value
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter((item, index, arr) => item && arr.indexOf(item) === index)
    }

    function normalizeKeywordBlockingMode(value: unknown): KeywordBlockingMode {
      if (value === 'keyword_only' || value === 'api_only' || value === 'keyword_and_api') {
        return value
      }
      return 'keyword_and_api'
    }

    function normalizeModelFilter(value: unknown): ContentModerationModelFilter {
      if (!value || typeof value !== 'object') {
        return { type: 'all', models: [] }
      }
      const raw = value as Partial<ContentModerationModelFilter>
      const type = normalizeModelFilterType(raw.type)
      const models = type === 'all' ? [] : normalizeModelNames(raw.models)
      return { type, models }
    }

    function normalizeModelFilterType(value: unknown): ContentModerationModelFilterType {
      if (value === 'include' || value === 'exclude' || value === 'all') {
        return value
      }
      return 'all'
    }

    function normalizeModelNames(models: unknown): string[] {
      if (!Array.isArray(models)) return []
      const seen = new Set<string>()
      const out: string[] = []
      for (const item of models) {
        const model = String(item ?? '').trim()
        if (!model) continue
        const key = model.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        out.push(model)
      }
      return out
    }

    function buildModelFilterPayload(): ContentModerationModelFilter {
      const configForm = stateRef.current.configForm
      const type = normalizeModelFilterType(configForm.model_filter_type)
      if (type === 'all') {
        return { type: 'all', models: [] }
      }
      return {
        type,
        models: normalizeModelNames(configForm.model_filter_models),
      }
    }

    function riskThresholdsFromConfig(thresholds: Record<string, number> | null | undefined): Record<string, number> {
      const out: Record<string, number> = { ...riskThresholdDefaults }
      for (const category of riskThresholdCategories) {
        const value = thresholds?.[category]
        if (Number.isFinite(value)) {
          out[category] = clampPercent(Number(value) * 100)
        }
      }
      return out
    }

    function buildRiskThresholdPayload(): Record<string, number> {
      const payload: Record<string, number> = {}
      const thresholds = stateRef.current.configForm.thresholds
      for (const category of riskThresholdCategories) {
        payload[category] = Number((clampPercent(thresholds[category]) / 100).toFixed(4))
      }
      return payload
    }

    function resetRiskThresholds() {
      updateConfigForm({ thresholds: { ...riskThresholdDefaults } })
    }

    function clampPercent(value: unknown): number {
      const numeric = Number(value)
      if (!Number.isFinite(numeric)) {
        return 0
      }
      return Math.min(100, Math.max(0, numeric))
    }

    function formatThresholdPercent(value: number): string {
      return `${clampPercent(value).toFixed(1)}%`
    }

    function parseBlockedKeywords(value: string): string[] {
      const seen = new Set<string>()
      const out: string[] = []
      for (const line of value.split(/\r?\n/)) {
        const kw = line.trim()
        if (!kw) continue
        const key = kw.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        out.push(kw)
      }
      return out
    }

    function violationCountText(row: ContentModerationLog): string {
      if (!row.flagged) return '-'
      if (row.violation_count === 0) return t('admin.riskControl.violationNotCounted')
      return t('admin.riskControl.violationCount', { count: row.violation_count || 1 })
    }

    function normalizeDateTimeLocal(value: string): string | undefined {
      if (!value) return undefined
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return undefined
      return date.toISOString()
    }

    function formatDateTime(value: string): string {
      return formatDateTimeValue(value) || '-'
    }

    function formatNumber(value: number): string {
      return new Intl.NumberFormat().format(value)
    }

  useEffect(() => {
    void loadAll()
    statusTimer.current = window.setInterval(() => {
      void loadStatus(true)
    }, 15000)
    return () => {
      if (statusTimer.current !== null) {
        window.clearInterval(statusTimer.current)
        statusTimer.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className={cls("workspace-page", props.className)}>
              {loading ? <div className="flex items-center justify-center py-16"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-500"></div></div> : <Fragment><header className="workspace-fixed card page-head-card" data-testid="risk-page-heading">
                    <div className="page-head-actions" data-testid="risk-page-actions">
                      <button className="btn btn-secondary inline-flex items-center gap-2"
                        type="button"
                        disabled={statusLoading}
                        onClick={() => loadStatus(false)}>
                        <Icon className={cls(statusLoading ? 'animate-spin' : '')} name="refresh" size="sm" />
                        {" "}
                        {t('admin.riskControl.refreshStatus')}
                      </button>
                      <button className="btn btn-primary inline-flex items-center gap-2"
                        type="button"
                        onClick={openSettings}><Icon name="cog" size="sm" />{" "}{t('admin.riskControl.openSettings')}</button>
                    </div>
                    <div className="min-w-0 w-full" data-testid="risk-page-toolbar">
                      <WorkspaceTabs embedded
                        tabs={pageTabs}
                        label={t('admin.riskControl.title')}
                        value={activePageTab}
                        onChange={(v: any) => update({ activePageTab: v })} />
                    </div>
                  </header><div className="workspace-shell workspace-scroll"
                    id="risk-overview-panel"
                    role="tabpanel"
                    aria-label={t('workspace.riskControl')}
                    data-test="risk-overview"
                    style={sty({ display: (activePageTab === 'overview') ? undefined : 'none' })}>
                    <div className="workspace-stack space-y-6">
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                        {overviewItems.map((item) => (<div className={cls("card kpi-card", item.tone)} data-test={`risk-overview-${item.key}`} key={item.key}>
                            <div className="kpi-top">
                              <span className="min-w-0 truncate">{item.label}</span>
                              <span className="kpi-icon"><Icon name={item.icon} size="sm" /></span>
                            </div>
                            <div className="kpi-value">{item.numericValue !== undefined ? <NumberFlowValue value={item.numericValue} /> : item.value}</div>
                            <div className="kpi-meta">
                              {item.meta ? <span className="min-w-0 truncate">{item.meta}</span> : <span />}
                              {item.badge ? <span className={cls("badge", item.badgeClass)}>{item.badge}</span> : null}
                            </div>
                          </div>))}
                      </div>
                      <section className="card section-body" data-test="content-extraction-runtime">
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                          <div className="max-w-xl">
                            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.extractionStatus')}</h2>
                            <p className="mt-1 text-xs leading-5 surface-muted">{t('admin.riskControl.extractionStatusHint')}</p>
                          </div>
                          <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
                            {extractionMetricItems.map((item) => (<div className="min-w-[7rem]" data-test={`content-extraction-metric-${item.key}`} key={item.key}>
                                <dt className="text-xs surface-muted">{item.label}</dt>
                                <dd className={cls("mt-1 text-lg font-semibold tabular-nums", item.valueClass)}><NumberFlowValue value={item.value} /></dd>
                              </div>))}
                          </dl>
                        </div>
                      </section>
                      {showPreBlockRuntimeCard ? <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,520px)_minmax(0,1fr)]" data-test="pre-block-runtime-cards">
                          <div className="card" data-test="pre-block-sync-card">
                            <div className="section-head flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                              <div>
                                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.preBlockSyncStatus')}</h2>
                                <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.preBlockSyncHint')}</p>
                              </div>
                              <span className="inline-flex w-fit items-center rounded-md border border-[var(--surface-edge)] px-2.5 py-1 text-xs font-medium surface-muted">{modeLabel(status?.mode ?? configForm.mode)}</span>
                            </div>
                            <div className="section-body">
                              <div className="grid grid-cols-2 gap-3 md:grid-cols-3" data-test="pre-block-metric-grid">
                                {preBlockMetricItems.map((item) => (<div className={cls("card kpi-card", item.tone)} key={item.key}>
                                    <p className="text-xs surface-muted">{item.label}</p>
                                    <p className="kpi-value"><NumberFlowValue value={item.value} suffix={item.suffix} /></p>
                                    {item.meta ? <p className="kpi-meta">{item.meta}</p> : null}
                                  </div>))}
                              </div>
                            </div>
                          </div>
                          <div className="card" data-test="pre-block-api-key-load-card">
                            <div className="section-head flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                              <div>
                                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.preBlockAPIKeyLoad')}</h2>
                                <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.preBlockAPIKeyLoadHint')}</p>
                              </div>
                              <span className="inline-flex w-fit items-center rounded-md border border-[var(--surface-edge)] px-2.5 py-1 text-xs font-medium surface-muted">{preBlockAPIKeyLoadSummaryText}</span>
                            </div>
                            <div className="section-body">
                              {preBlockAPIKeyLoads.length > 0 ? <div className="max-h-[280px] space-y-3 overflow-y-auto pr-1" data-test="pre-block-api-key-load-list">
                                  {preBlockAPIKeyLoads.map((item) => (<div className="surface-subcard p-3" key={item.key_hash || item.index}>
                                      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="min-w-0">
                                          <div className="flex min-w-0 items-center gap-2">
                                            <span className="font-mono text-sm font-semibold text-gray-900 dark:text-white">#{item.index + 1}</span>
                                            <span className="truncate font-mono text-sm surface-muted">{item.masked || '-'}</span>
                                            <span className={cls("console-data-mark h-2 w-2 shrink-0 rounded-full", apiKeyStatusDotClass(item.status))}></span>
                                          </div>
                                          <p className="mt-1 text-xs tabular-nums surface-muted">
                                            {t('admin.riskControl.preBlockAPIKeyTotals', { total: formatNumber(item.total), success: formatNumber(item.success), errors: formatNumber(item.errors) })}
                                          </p>
                                        </div>
                                        <div className="grid grid-cols-4 gap-2 text-right text-xs tabular-nums sm:min-w-[280px] surface-muted">
                                          <div>
                                            <p>{t('admin.riskControl.preBlockKeyActiveShort')}</p>
                                            <p className="mt-1 text-sm font-semibold text-sky-700 dark:text-sky-300">{formatNumber(item.active)}</p>
                                          </div>
                                          <div>
                                            <p>{t('admin.riskControl.preBlockKeyTotalShort')}</p>
                                            <p className="mt-1 text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(item.total)}</p>
                                          </div>
                                          <div>
                                            <p>{t('admin.riskControl.preBlockKeyAvgShort')}</p>
                                            <p className="mt-1 text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(item.avg_latency_ms)}{" ms"}</p>
                                          </div>
                                          <div>
                                            <p>{t('admin.riskControl.preBlockKeyLastShort')}</p>
                                            <p className="mt-1 text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(item.last_latency_ms)}{" ms"}</p>
                                          </div>
                                        </div>
                                      </div>
                                      <div className="mt-3 h-1.5 overflow-hidden rounded-full surface-inset">
                                        <div className="console-data-mark h-full rounded-full bg-sky-500" style={sty({ width: preBlockAPIKeyLoadWidth(item.total) })}></div>
                                      </div>
                                    </div>))}
                                </div> : <p className="surface-subcard p-4 text-sm surface-muted">{t('admin.riskControl.preBlockAPIKeyLoadEmpty')}</p>}
                            </div>
                          </div>
                        </div> : null}
                      {showWorkerRuntimeCard ? <div className="card">
                          <div className="section-head flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.workerStatus')}</h2>
                              <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.workerStatusHint')}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-sm surface-muted">
                              <span>{t('admin.riskControl.autoRefresh')}</span>
                              {status?.last_cleanup_at ? <span className="tabular-nums">
                                  {t('admin.riskControl.lastCleanup', { time: formatDateTime(status.last_cleanup_at) })}
                                </span> : null}
                            </div>
                          </div>
                          <div className="section-body grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,360px)_1fr]">
                            <div className="space-y-4">
                              <div className="surface-subcard p-4">
                                <div className="flex items-center justify-between gap-3">
                                  <div>
                                    <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.queueUsage')}</p>
                                    <p className="mt-1 text-xs tabular-nums surface-muted">
                                      {formatNumber(status?.queue_length ?? 0)}
                                      {" / "}
                                      {formatNumber(status?.queue_size ?? configForm.queue_size)}
                                    </p>
                                  </div>
                                  <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{queueUsagePercent}</span>
                                </div>
                                <div className="mt-4 h-2 overflow-hidden rounded-full surface-inset">
                                  <div className="console-data-mark h-full rounded-full bg-primary-500 transition-all duration-300"
                                    style={sty(queueUsageStyle)}></div>
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-3">
                                <div className="card kpi-card tone-cyan">
                                  <p className="text-xs surface-muted">{t('admin.riskControl.activeWorkers')}</p>
                                  <p className="kpi-value"><NumberFlowValue value={status?.active_workers ?? 0} /></p>
                                </div>
                                <div className="card kpi-card tone-emerald">
                                  <p className="text-xs surface-muted">{t('admin.riskControl.idleWorkers')}</p>
                                  <p className="kpi-value"><NumberFlowValue value={status?.idle_workers ?? configForm.worker_count} /></p>
                                </div>
                                <div className="card kpi-card tone-indigo">
                                  <p className="text-xs surface-muted">{t('admin.riskControl.processed')}</p>
                                  <p className="kpi-value"><NumberFlowValue value={status?.processed ?? 0} /></p>
                                </div>
                                <div className="card kpi-card tone-rose">
                                  <p className="text-xs surface-muted">{t('admin.riskControl.droppedErrors')}</p>
                                  <p className="kpi-value"><NumberFlowValue value={(status?.dropped ?? 0) + (status?.errors ?? 0)} /></p>
                                </div>
                              </div>
                            </div>
                            <div>
                              <div className="mb-3 flex items-center justify-between gap-3">
                                <div>
                                  <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.workerPool')}</p>
                                  <p className="mt-1 text-xs tabular-nums surface-muted">
                                    {t('admin.riskControl.workerPoolMeta', { active: status?.active_workers ?? 0, idle: status?.idle_workers ?? configForm.worker_count, total: status?.worker_count ?? configForm.worker_count })}
                                  </p>
                                </div>
                                <span className="inline-flex items-center rounded-md border border-[var(--surface-edge)] px-2.5 py-1 text-xs font-medium surface-muted">{modeLabel(status?.mode ?? configForm.mode)}</span>
                              </div>
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10">
                                {workerSlots.map((worker) => (<div className={cls("flex h-12 items-center justify-between rounded-lg border px-3 transition-colors", workerSlotClass(worker.state))}
                                    title={worker.label}
                                    key={worker.id}>
                                    <span className="text-sm font-semibold">#{worker.id}</span>
                                    <span className={cls("console-data-mark h-2.5 w-2.5 rounded-full", workerDotClass(worker.state))}></span>
                                  </div>))}
                              </div>
                            </div>
                          </div>
                        </div> : null}
                    </div>
                  </div><div className="card workspace-table-card workspace-shell"
                    id="risk-records-panel"
                    role="tabpanel"
                    aria-label={t('workspace.auditRecords')}
                    data-test="risk-records"
                    style={sty({ display: (activePageTab === 'records') ? undefined : 'none' })}>
                    <div className="risk-records-toolbar workspace-fixed flex flex-col gap-4 border-b border-[var(--surface-edge)] px-6 py-4">
                      <div className="risk-records-heading flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0">
                          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.records')}</h2>
                          <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.recordsHint')}</p>
                        </div>
                        <button className="btn btn-secondary inline-flex shrink-0 items-center gap-2"
                          type="button"
                          disabled={logsLoading}
                          onClick={loadLogs}>
                          <Icon className={cls(logsLoading ? 'animate-spin' : '')} name="refresh" size="sm" />
                          {" "}
                          {t('admin.riskControl.refresh')}
                        </button>
                      </div>
                      <div className="surface-subcard flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-center gap-2 text-sm surface-muted">
                          <Icon className="shrink-0 text-gray-400" name="filter" size="sm" />
                          <span className="font-medium">{t('admin.riskControl.modelFilter')}</span>
                          <span className="truncate surface-muted">{modelFilterSummary}</span>
                        </div>
                        {modelFilterPreviewModels.length > 0 ? <div className="flex flex-wrap gap-1.5">
                            {modelFilterPreviewModels.map((model) => (<span className="inline-flex max-w-[180px] items-center truncate rounded-md border border-[var(--surface-edge)] px-2 py-1 font-mono text-xs surface-muted"
                                key={model}>{model}</span>))}
                            {hiddenModelFilterModelCount > 0 ? <span className="inline-flex rounded-md border border-[var(--surface-edge)] px-2 py-1 text-xs tabular-nums surface-muted">{" +"}{hiddenModelFilterModelCount}</span> : null}
                          </div> : null}
                      </div>
                      <div className="risk-records-filters grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
                        data-test="risk-records-filters">
                        <Select options={resultOptions}
                          value={filters.result}
                          onChange={(v: any) => { updateFilters({ result: v }); reloadLogsFromFirstPage() }} />
                        <Select options={groupFilterOptions}
                          value={filters.group_id}
                          onChange={(v: any) => { updateFilters({ group_id: v }); reloadLogsFromFirstPage() }} />
                        <Select options={endpointOptions}
                          value={filters.endpoint}
                          onChange={(v: any) => { updateFilters({ endpoint: v }); reloadLogsFromFirstPage() }} />
                        <input className="input"
                          type="search"
                          aria-label={t('admin.riskControl.filters.search')}
                          placeholder={t('admin.riskControl.filters.search')}
                          onKeyUp={($event: any) => { if ($event.key !== "Enter") return; reloadLogsFromFirstPage() }}
                          value={filters.search ?? ''}
                          onChange={($event: any) => updateFilters({ search: $event.target.value.trim() })} />
                        <DateTimePicker className="input"
                          aria-label={t('admin.riskControl.filters.from')}
                          type="datetime-local"
                          title={t('admin.riskControl.filters.from')}
                          value={filters.from}
                          onChange={(v: any) => { updateFilters({ from: v }); reloadLogsFromFirstPage() }} />
                        <DateTimePicker className="input"
                          aria-label={t('admin.riskControl.filters.to')}
                          type="datetime-local"
                          title={t('admin.riskControl.filters.to')}
                          value={filters.to}
                          onChange={(v: any) => { updateFilters({ to: v }); reloadLogsFromFirstPage() }} />
                      </div>
                    </div>
                    {isMobile ? <div className="record-cards space-y-3 p-4" data-testid="risk-records-mobile">
                      {logsLoading ? <div className="surface-card rounded-xl p-6 text-center text-sm surface-muted">{t('common.loading')}</div>
                        : logs.length === 0 ? <div className="surface-card rounded-xl p-6 text-center text-sm surface-muted">{t('admin.riskControl.emptyLogs')}</div>
                        : logs.map((row) => (<div className="surface-card rounded-xl p-3.5" key={row.id}>
                          <div className="record-card-fields space-y-3">
                            <div className="record-card-primary flex items-start justify-between gap-3">
                              <span className="text-sm tabular-nums surface-muted">{formatDateTime(row.created_at)}</span>
                              <span className={cls("badge shrink-0", resultBadgeClass(row))}>{resultLabel(row)}</span>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.group')}</span>
                              <span className="break-words text-right text-sm surface-muted">{row.group_name || '-'}</span>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.user')}</span>
                              <div className="min-w-0 text-right text-sm surface-muted">
                                <div className="break-all">{row.user_email || '-'}</div>
                                {row.user_id ? <div className="text-xs tabular-nums surface-muted">{"UID "}{row.user_id}</div> : null}
                              </div>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.apiKey')}</span>
                              <span className="break-words text-right text-sm surface-muted">{row.api_key_name || '-'}</span>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.moderationPlatform')}</span>
                              <span className="break-words text-right text-sm surface-muted">{row.moderation_endpoint_name || '-'}</span>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.endpoint')}</span>
                              <div className="min-w-0 text-right text-sm surface-muted">
                                <div className="break-all">{row.endpoint || '-'}</div>
                                <div className="break-all text-xs surface-muted">{row.provider || '-'}{" / "}{row.model || '-'}</div>
                              </div>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.highest')}</span>
                              <div className="min-w-0 text-right text-sm surface-muted">
                                <div className="break-words">{row.highest_category || '-'}</div>
                                <div className="text-xs tabular-nums surface-muted">{percent(row.highest_score)}</div>
                                {row.matched_keyword ? <div className="mt-0.5 break-words text-xs font-medium text-red-600 dark:text-red-300">{t('admin.riskControl.matchedKeyword')}{": "}{row.matched_keyword}</div> : null}
                              </div>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.actionMeta')}</span>
                              <div className="min-w-0 text-right text-sm surface-muted">
                                <div>{violationCountText(row)}</div>
                                <div className="text-xs surface-muted">
                                  {row.email_sent ? t('admin.riskControl.emailSent') : t('admin.riskControl.emailNotSent')}
                                  {" "}
                                  {row.auto_banned ? <span>{" / "}{t('admin.riskControl.autoBanned')}</span> : null}
                                </div>
                                {canUnbanRow(row) ? <button className="mt-2 inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/[0.15] px-2 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100/25 disabled:cursor-not-allowed disabled:opacity-60 dark:border-emerald-900/60 dark:bg-emerald-900/20 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
                                  type="button"
                                  disabled={unbanningUserID === row.user_id}
                                  onClick={() => unbanUser(row)}>
                                  <Icon className={cls(unbanningUserID === row.user_id ? 'animate-spin' : '')} name="checkCircle" size="xs" />
                                  {" "}
                                  {unbanningUserID === row.user_id ? t('common.processing') : t('admin.riskControl.unbanUser')}
                                </button> : null}
                              </div>
                            </div>
                            <div className="flex items-start justify-between gap-4">
                              <span className="text-xs font-medium surface-muted">{t('admin.riskControl.table.latency')}</span>
                              <div className="min-w-0 text-right text-sm tabular-nums surface-muted">
                                <div>{latencyText(row.upstream_latency_ms)}</div>
                                {row.queue_delay_ms !== null && row.queue_delay_ms !== undefined ? <div className="text-xs surface-muted">{t('admin.riskControl.queueDelay', { ms: row.queue_delay_ms })}</div> : null}
                              </div>
                            </div>
                            <div className="border-t border-[var(--surface-edge)] pt-3">
                              <button className="group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:surface-hover surface-control"
                                type="button"
                                onClick={() => openInputDetail(row)}>
                                <span className="min-w-0 flex-1 break-words surface-muted">{inputSummaryText(row)}</span>
                                <Icon className="shrink-0 text-gray-300 transition-colors group-hover:text-primary-500 dark:text-gray-500" name="eye" size="xs" />
                              </button>
                            </div>
                          </div>
                        </div>))}
                    </div> : <div className="record-table-scroll table-container workspace-table-viewport" data-test="risk-records-scroll">
                      <table className="record-table min-w-full divide-y divide-[var(--surface-edge)]">
                        <thead>
                          <tr>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.time')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.group')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.user')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.apiKey')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.moderationPlatform')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.endpoint')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.result')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.highest')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.actionMeta')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.latency')}</th>
                            <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.input')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--surface-edge)]">
                          {logsLoading ? <tr>
                              <td className="px-5 py-12 text-center text-sm surface-muted" colSpan={11}>{t('common.loading')}</td>
                            </tr> : logs.length === 0 ? <tr>
                              <td className="px-5 py-12 text-center text-sm surface-muted" colSpan={11}>{t('admin.riskControl.emptyLogs')}</td>
                            </tr> : <Fragment>{logs.map((row) => (<tr className="hover:surface-hover" key={row.id}>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm tabular-nums surface-muted">{formatDateTime(row.created_at)}</td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm surface-muted">{row.group_name || '-'}</td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm surface-muted">
                                    <div>{row.user_email || '-'}</div>
                                    {row.user_id ? <div className="text-xs tabular-nums surface-muted">{"UID "}{row.user_id}</div> : null}
                                  </td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm surface-muted">{row.api_key_name || '-'}</td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm surface-muted">{row.moderation_endpoint_name || '-'}</td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm surface-muted">
                                    <div>{row.endpoint || '-'}</div>
                                    <div className="text-xs surface-muted">{row.provider || '-'}{" / "}{row.model || '-'}</div>
                                  </td>
                                  <td className="whitespace-nowrap px-5 py-4">
                                    <span className={cls("badge", resultBadgeClass(row))}>{resultLabel(row)}</span>
                                  </td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm surface-muted">
                                    <div>{row.highest_category || '-'}</div>
                                    <div className="text-xs tabular-nums surface-muted">{percent(row.highest_score)}</div>
                                    {row.matched_keyword ? <div className="mt-0.5 text-xs font-medium text-red-600 dark:text-red-300"
                                        title={t('admin.riskControl.matchedKeyword') + ': ' + row.matched_keyword}>{t('admin.riskControl.matchedKeyword')}{": "}{row.matched_keyword}</div> : null}
                                  </td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm surface-muted">
                                    <div>{violationCountText(row)}</div>
                                    <div className="text-xs surface-muted">
                                      {row.email_sent ? t('admin.riskControl.emailSent') : t('admin.riskControl.emailNotSent')}
                                      {" "}
                                      {row.auto_banned ? <span>{" / "}{t('admin.riskControl.autoBanned')}</span> : null}
                                    </div>
                                    {canUnbanRow(row) ? <button className="mt-2 inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/[0.15] px-2 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100/25 disabled:cursor-not-allowed disabled:opacity-60 dark:border-emerald-900/60 dark:bg-emerald-900/20 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
                                        type="button"
                                        disabled={unbanningUserID === row.user_id}
                                        onClick={() => unbanUser(row)}>
                                        <Icon className={cls(unbanningUserID === row.user_id ? 'animate-spin' : '')} name="checkCircle" size="xs" />
                                        {" "}
                                        {unbanningUserID === row.user_id ? t('common.processing') : t('admin.riskControl.unbanUser')}
                                      </button> : null}
                                  </td>
                                  <td className="whitespace-nowrap px-5 py-4 text-sm tabular-nums surface-muted">
                                    <div>{latencyText(row.upstream_latency_ms)}</div>
                                    {row.queue_delay_ms !== null && row.queue_delay_ms !== undefined ? <div className="text-xs surface-muted">{t('admin.riskControl.queueDelay', { ms: row.queue_delay_ms })}</div> : null}
                                  </td>
                                  <td className="w-[320px] max-w-sm px-5 py-4 text-sm surface-muted">
                                    <button className="group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:surface-hover surface-control"
                                      type="button"
                                      title={inputSummaryText(row)}
                                      onClick={() => openInputDetail(row)}>
                                      <span className="min-w-0 flex-1 truncate">{inputSummaryText(row)}</span>
                                      <Icon className="shrink-0 text-gray-300 transition-colors group-hover:text-primary-500 dark:text-gray-500"
                                        name="eye"
                                        size="xs" />
                                    </button>
                                  </td>
                                </tr>))}</Fragment>}
                        </tbody>
                      </table>
                    </div>}
                    {pagination.total > 0 ? <Pagination className="risk-records-pagination workspace-fixed"
                        page={pagination.page}
                        total={pagination.total}
                        pageSize={pagination.page_size}
                        onPageChange={onPageChange}
                        onPageSizeChange={onPageSizeChange} /> : null}
                  </div></Fragment>}
              <BaseDialog open={settingsOpen}
                title={t('admin.riskControl.settingsTitle')}
                width="extra-wide"
                onClose={() => update({ settingsOpen: false })}
                footer={<Fragment><div className="flex justify-end gap-2">
                    <button className="btn btn-secondary" type="button" onClick={() => update({ settingsOpen: false })}>{t('common.cancel')}</button>
                    <button className="btn btn-primary inline-flex items-center gap-2" type="button" data-testid="risk-save-config" disabled={saving} onClick={saveConfig}>
                      {saving ? <Icon className="animate-spin" name="refresh" size="sm" /> : <Icon name="check" size="sm" />}
                      {saving ? t('common.saving') : t('admin.riskControl.saveConfig')}
                    </button>
                  </div></Fragment>}>
                <div className="space-y-6">
                  <div className="card p-1.5">
                  <div className="card-tabs overflow-x-auto" role="tablist" aria-label={t('admin.riskControl.settingsTitle')}>
                    {settingsTabs.map((tab) => (<button className="card-tab"
                        type="button"
                        role="tab"
                        aria-selected={activeSettingsTab === tab.id}
                        onClick={() => update({ activeSettingsTab: tab.id })}
                        key={tab.id}>{tab.label}</button>))}
                  </div>
                  </div>
                  {activeSettingsTab === 'basic' ? <div className="space-y-5">
                      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                        <div className="surface-subcard flex items-center justify-between p-4">
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.enabled')}</p>
                            <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.enabledHint')}</p>
                          </div>
                          <Toggle modelValue={configForm.enabled} onChange={(v: any) => updateConfigForm({ enabled: v })} />
                        </div>
                        <div>
                          <label className="input-label">{t('admin.riskControl.mode')}</label>
                          <Select options={modeOptions} value={configForm.mode} onChange={(v: any) => updateConfigForm({ mode: v })} />
                          <p className="mt-2 text-xs leading-5 surface-muted">{modeDescription(configForm.mode)}</p>
                        </div>
                        <div className="lg:col-span-2">
                          <div className="mb-1 flex items-center gap-1.5">
                            <label className="input-label mb-0">{t('admin.riskControl.textApiMode')}</label>
                            <button className="inline-flex h-6 w-6 items-center justify-center hover:text-gray-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500 dark:hover:text-gray-200 surface-control surface-muted"
                              type="button"
                              aria-label={t('admin.riskControl.policyHelp.open')}
                              onClick={() => update({ policyHelpOpen: true })}><Icon name="exclamationCircle" size="sm" /></button>
                          </div>
                          <Select options={textAPIModeOptions}
                            disabled={configForm.mode === 'off'}
                            value={configForm.text_api_mode}
                            onChange={(v: any) => updateConfigForm({ text_api_mode: v })} />
                          <p className="mt-2 text-xs leading-5 surface-muted" data-test="moderation-effective-behavior">{t('admin.riskControl.policyHelp.current')}{effectiveTextPolicyDescription}</p>
                        </div>
                        {configForm.endpoints.length === 0 ? <div>
                            <label className="input-label">{t('admin.riskControl.baseUrl')}</label>
                            <input className="input"
                              type="url"
                              placeholder="https://api.openai.com"
                              value={configForm.base_url ?? ''}
                              onChange={($event: any) => updateConfigForm({ base_url: $event.target.value.trim() })} />
                          </div> : null}
                        {configForm.endpoints.length === 0 ? <div>
                            <label className="input-label">{t('admin.riskControl.model')}</label>
                            <input className="input"
                              type="text"
                              placeholder="omni-moderation-latest"
                              value={configForm.model ?? ''}
                              onChange={($event: any) => updateConfigForm({ model: $event.target.value.trim() })} />
                          </div> : null}
                        {configForm.endpoints.length === 0 ? <div>
                            <label className="input-label">{t('admin.riskControl.timeoutMs')}</label>
                            <input className="input"
                              type="number"
                              min="500"
                              max="30000"
                              value={configForm.timeout_ms ?? ''}
                              onChange={($event: any) => updateConfigForm({ timeout_ms: Number($event.target.value) })} />
                          </div> : null}
                        <div>
                          <label className="input-label">{t('admin.riskControl.retryCount')}</label>
                          <input className="input"
                            type="number"
                            min="0"
                            max="5"
                            value={configForm.retry_count ?? ''}
                            onChange={($event: any) => updateConfigForm({ retry_count: Number($event.target.value) })} />
                        </div>
                        <div>
                          <label className="input-label">{t('admin.riskControl.sampleRate')}</label>
                          <div className="relative">
                            <input className="input pr-8"
                              type="number"
                              min="0"
                              max="100"
                              step="1"
                              value={configForm.sample_rate ?? ''}
                              onChange={($event: any) => updateConfigForm({ sample_rate: Number($event.target.value) })} />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 surface-muted">%</span>
                          </div>
                        </div>
                        {configForm.endpoints.length === 0 ? <div>
                            <label className="input-label">{t('admin.riskControl.proxy')}</label>
                            <ProxySelector proxies={proxies} modelValue={configForm.proxy_id} onUpdateModelValue={(v: any) => updateConfigForm({ proxy_id: v })} />
                            <p className="mt-2 text-xs leading-5 surface-muted">{t('admin.riskControl.proxyHint')}</p>
                          </div> : null}
                      </div>
                      <section className="border-t border-[var(--surface-edge)] pt-5" data-test="moderation-endpoint-pool">
                        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.endpointPool.title')}</h3>
                            <p className="mt-1 text-xs leading-5 surface-muted">{t('admin.riskControl.endpointPool.hint')}</p>
                          </div>
                          <button className="btn btn-secondary inline-flex items-center gap-2" type="button" onClick={addModerationEndpoint}><Icon name="plus" size="sm" />{" "}{t('admin.riskControl.endpointPool.add')}</button>
                        </div>
                        <div className="space-y-4">
                          {configForm.endpoints.map((endpoint, index) => (<div className="surface-subcard p-4" key={endpoint.id}>
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex min-w-0 items-center gap-3">
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md surface-inset text-sm font-semibold tabular-nums surface-muted">{index + 1}</span>
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{endpoint.name || t('admin.riskControl.endpointPool.unnamed')}</p>
                                    <span className={cls("mt-1 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium", endpointStatusBadgeClass(endpoint))}>
                                      <span className={cls("console-data-mark h-1.5 w-1.5 rounded-full", endpointStatusDotClass(endpoint))}></span>
                                      {" "}
                                      {endpointStatusLabel(endpoint)}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button className="btn btn-secondary"
                                    type="button"
                                    disabled={endpointTestingID === endpoint.id}
                                    onClick={() => testModerationEndpoint(endpoint)}><Icon name="beaker" size="sm" />{" "}{t('admin.riskControl.endpointPool.test')}</button>
                                  <button className="btn btn-secondary"
                                    type="button"
                                    disabled={index === 0}
                                    aria-label={t('admin.riskControl.endpointPool.moveUp')}
                                    onClick={() => moveModerationEndpoint(index, -1)}><Icon name="arrowUp" size="sm" /></button>
                                  <button className="btn btn-secondary"
                                    type="button"
                                    disabled={index === configForm.endpoints.length - 1}
                                    aria-label={t('admin.riskControl.endpointPool.moveDown')}
                                    onClick={() => moveModerationEndpoint(index, 1)}><Icon name="arrowDown" size="sm" /></button>
                                  <button className="btn btn-secondary" type="button" onClick={() => toggleEndpointPause(endpoint)}>
                                    {endpoint.manual_paused ? t('admin.riskControl.endpointPool.resume') : t('admin.riskControl.endpointPool.pause')}
                                  </button>
                                  <button className="btn btn-secondary text-red-600"
                                    type="button"
                                    disabled={configForm.endpoints.length === 1}
                                    aria-label={t('admin.riskControl.endpointPool.delete')}
                                    onClick={() => removeModerationEndpoint(index)}><Icon name="trash" size="sm" /></button>
                                  <Toggle modelValue={endpoint.enabled} onChange={(v: any) => updateEndpoint(index, { enabled: v })} />
                                </div>
                              </div>
                              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                                <div>
                                  <label className="input-label">{t('admin.riskControl.endpointPool.name')}</label>
                                  <input className="input"
                                    type="text"
                                    value={endpoint.name ?? ''}
                                    onChange={($event: any) => updateEndpoint(index, { name: $event.target.value.trim() })} />
                                </div>
                                <div className="md:col-span-2">
                                  <label className="input-label">{t('admin.riskControl.baseUrl')}</label>
                                  <input className="input"
                                    type="url"
                                    value={endpoint.base_url ?? ''}
                                    onChange={($event: any) => updateEndpoint(index, { base_url: $event.target.value.trim() })} />
                                </div>
                                <div>
                                  <label className="input-label">{t('admin.riskControl.model')}</label>
                                  <input className="input"
                                    type="text"
                                    value={endpoint.model ?? ''}
                                    onChange={($event: any) => updateEndpoint(index, { model: $event.target.value.trim() })} />
                                </div>
                                <div>
                                  <label className="input-label">{t('admin.riskControl.timeoutMs')}</label>
                                  <input className="input"
                                    type="number"
                                    min="500"
                                    max="30000"
                                    value={endpoint.timeout_ms ?? ''}
                                    onChange={($event: any) => updateEndpoint(index, { timeout_ms: Number($event.target.value) })} />
                                </div>
                                <div>
                                  <label className="input-label">{t('admin.riskControl.endpointPool.cooldown')}</label>
                                  <input className="input"
                                    type="number"
                                    min="1"
                                    max="86400"
                                    value={endpoint.cooldown_seconds ?? ''}
                                    onChange={($event: any) => updateEndpoint(index, { cooldown_seconds: Number($event.target.value) })} />
                                </div>
                                <div>
                                  <label className="input-label">{t('admin.riskControl.endpointPool.failureThreshold')}</label>
                                  <input className="input"
                                    type="number"
                                    min="1"
                                    max="20"
                                    value={endpoint.failure_threshold ?? ''}
                                    onChange={($event: any) => updateEndpoint(index, { failure_threshold: Number($event.target.value) })} />
                                </div>
                                <div>
                                  <label className="input-label">{t('admin.riskControl.proxy')}</label>
                                  <ProxySelector proxies={proxies} modelValue={endpoint.proxy_id} onUpdateModelValue={(v: any) => updateEndpoint(index, { proxy_id: v })} />
                                </div>
                                <div className="md:col-span-2 xl:col-span-4">
                                  <label className="input-label">{t('admin.riskControl.endpointPool.apiKeys')}</label>
                                  <textarea className="input min-h-20 resize-y font-mono text-sm"
                                    placeholder={endpoint.api_key_count ? t('admin.riskControl.endpointPool.keysKeep', { count: endpoint.api_key_count }) : t('admin.riskControl.endpointPool.keysRequired')}
                                    value={endpoint.api_keys_text ?? ''}
                                    onChange={($event: any) => updateEndpoint(index, { api_keys_text: $event.target.value })}></textarea>
                                  <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.endpointPool.keysHint')}</p>
                                </div>
                              </div>
                              {endpoint.runtime.last_error ? <p className="mt-3 break-words text-xs text-red-600 dark:text-red-300">{endpoint.runtime.last_error}</p> : null}
                            </div>))}
                        </div>
                      </section>
                      {configForm.endpoints.length === 0 ? <div className="surface-subcard overflow-hidden">
                          <div className="flex flex-col gap-4 border-b border-[var(--surface-edge)] px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="flex items-start gap-3">
                              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50/[0.15] text-primary-600 dark:bg-primary-900/30 dark:text-primary-300"><Icon name="key" size="md" /></span>
                              <div>
                                <label className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.apiKeys')}</label>
                                <p className="mt-1 max-w-3xl text-xs leading-5 surface-muted">{t('admin.riskControl.apiKeysHint', { count: configForm.api_key_count })}</p>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button className="btn btn-secondary inline-flex items-center gap-2"
                                type="button"
                                disabled={apiKeyTesting || inputApiKeyCount === 0 || configForm.clear_api_key}
                                onClick={() => testApiKeys(true)}>
                                <Icon className={cls(apiKeyTesting ? 'animate-pulse' : '')} name="beaker" size="sm" />
                                {" "}
                                {apiKeyTesting ? t('admin.riskControl.testingApiKeys') : t('admin.riskControl.testInputApiKeys')}
                              </button>
                              <button className="btn btn-secondary inline-flex items-center gap-2"
                                type="button"
                                disabled={apiKeyTesting || effectiveStoredApiKeyCount === 0 || pendingDeletedApiKeyCount > 0 || configForm.clear_api_key || configForm.api_keys_mode === 'replace'}
                                onClick={() => testApiKeys(false)}><Icon name="shield" size="sm" />{" "}{storedApiKeyTestButtonText}</button>
                              {configForm.api_key_configured ? <button className="btn btn-secondary inline-flex items-center gap-2" type="button" onClick={toggleClearApiKey}>
                                  <Icon name={configForm.clear_api_key ? 'x' : 'trash'} size="sm" />
                                  {" "}
                                  {configForm.clear_api_key ? t('admin.riskControl.keepApiKey') : t('admin.riskControl.clearApiKey')}
                                </button> : null}
                            </div>
                          </div>
                          <div className="grid grid-cols-1 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]">
                            <div className="space-y-3">
                              <div className="surface-subcard flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center sm:justify-between">
                                <div className="text-xs leading-5 surface-muted">
                                  <span className="font-medium surface-muted">{t('admin.riskControl.apiKeysWriteMode')}</span>
                                  <span className="ml-2">{apiKeysModeHint}</span>
                                </div>
                                <div className="inline-flex rounded-lg border border-[var(--surface-edge)] surface-inset p-1">
                                  <button className={cls("rounded-md px-3 py-1.5 text-xs font-medium transition-colors surface-control", configForm.api_keys_mode === 'append' ? 'bg-primary-500 text-white shadow-sm' : 'text-gray-600 hover:surface-hover dark:text-gray-300 dark:hover:surface-hover')}
                                    type="button"
                                    disabled={configForm.clear_api_key}
                                    onClick={() => setAPIKeysMode('append')}>{t('admin.riskControl.apiKeysModeAppend')}</button>
                                  <button className={cls("rounded-md px-3 py-1.5 text-xs font-medium transition-colors surface-control", configForm.api_keys_mode === 'replace' ? 'bg-amber-500 text-white shadow-sm' : 'text-gray-600 hover:surface-hover dark:text-gray-300 dark:hover:surface-hover')}
                                    type="button"
                                    disabled={configForm.clear_api_key}
                                    onClick={() => setAPIKeysMode('replace')}>{t('admin.riskControl.apiKeysModeReplace')}</button>
                                </div>
                              </div>
                              <textarea className="input min-h-44 resize-y font-mono text-sm"
                                aria-label={t('admin.riskControl.apiKeys')}
                                placeholder={apiKeysPlaceholder}
                                autoComplete="new-password"
                                disabled={configForm.clear_api_key}
                                value={configForm.api_keys_text ?? ''}
                                onChange={($event: any) => updateConfigForm({ api_keys_text: $event.target.value })}></textarea>
                              <div className="flex flex-wrap items-center gap-2 text-xs surface-muted">
                                <span className="inline-flex rounded-md surface-inset px-2 py-1 tabular-nums">{t('admin.riskControl.inputApiKeyCount', { count: inputApiKeyCount })}</span>
                                {configForm.api_key_configured ? <span className="inline-flex rounded-md surface-inset px-2 py-1 tabular-nums">{t('admin.riskControl.storedApiKeyCount', { count: configForm.api_key_count })}</span> : null}
                                {configForm.clear_api_key ? <span className="inline-flex rounded-md bg-red-50/[0.15] px-2 py-1 text-red-700 dark:bg-red-900/20 dark:text-red-300">{t('admin.riskControl.apiKeyWillClear')}</span> : pendingDeletedApiKeyCount > 0 ? <span className="inline-flex rounded-md bg-amber-50/[0.15] px-2 py-1 text-amber-700 tabular-nums dark:bg-amber-900/20 dark:text-amber-300">
                                    {t('admin.riskControl.apiKeyPendingDeleteCount', { count: pendingDeletedApiKeyCount })}
                                  </span> : null}
                                {configForm.api_keys_mode === 'replace' ? <span className="inline-flex rounded-md bg-amber-50/[0.15] px-2 py-1 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">{t('admin.riskControl.apiKeysReplaceWarning')}</span> : null}
                              </div>
                              <div className="surface-subcard p-3" onPaste={handleModerationImagePaste}>
                                <div className="mb-3 flex items-center justify-between gap-3">
                                  <div>
                                    <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.auditTestInput')}</p>
                                    <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.auditTestInputHint')}</p>
                                  </div>
                                  {moderationTestPrompt || moderationTestImages.length > 0 || moderationTestResult ? <button className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:surface-hover hover:text-gray-900 dark:hover:text-white surface-control surface-muted"
                                      type="button"
                                      onClick={clearModerationTestInput}><Icon name="x" size="xs" />{" "}{t('admin.riskControl.clearAuditTest')}</button> : null}
                                </div>
                                <textarea className="input min-h-24 resize-y text-sm"
                                  placeholder={t('admin.riskControl.auditTestPromptPlaceholder')}
                                  value={moderationTestPrompt ?? ''}
                                  onChange={($event: any) => update({ moderationTestPrompt: $event.target.value })}></textarea>
                                <div className="mt-3 rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset p-3"
                                  onDragOver={($event: any) => { $event.preventDefault() }}
                                  onDrop={($event: any) => { $event.preventDefault(); handleModerationImageDrop($event) }}>
                                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex items-start gap-2">
                                      <Icon className="mt-0.5 text-gray-400" name="upload" size="md" />
                                      <div>
                                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{t('admin.riskControl.auditTestImages')}</p>
                                        <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.auditTestImagesHint')}</p>
                                      </div>
                                    </div>
                                    <label className="btn btn-secondary inline-flex cursor-pointer items-center gap-2">
                                      <Icon name="plus" size="sm" />
                                      {" "}
                                      {t('admin.riskControl.addAuditTestImage')}
                                      {" "}
                                      <input className="sr-only" type="file" accept="image/*" multiple onChange={handleModerationImageUpload} />
                                    </label>
                                  </div>
                                  {moderationTestImages.length > 0 ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                      {moderationTestImages.map((image, index) => (<div className="group relative aspect-square overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset"
                                          key={image.slice(0, 64) + index}>
                                          <img className="h-full w-full object-cover" src={image} alt="" />
                                          <button className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 surface-control"
                                            type="button"
                                            onClick={() => removeModerationTestImage(index)}><Icon name="x" size="xs" strokeWidth={2} /></button>
                                        </div>))}
                                    </div> : null}
                                </div>
                              </div>
                            </div>
                            <div className="surface-subcard p-3">
                              <div className="mb-3 flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.apiKeyHealth')}</p>
                                  <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.apiKeyFreezeRule')}</p>
                                </div>
                                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-[var(--surface-edge)] surface-inset px-2 py-0.5 text-[11px] font-medium leading-5 tabular-nums surface-muted">{t('admin.riskControl.apiKeyRows', { count: apiKeyRows.length })}</span>
                              </div>
                              {apiKeyRows.length === 0 ? <div className="flex min-h-32 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-4 py-6 text-center">
                                  <Icon className="text-gray-300 dark:text-dark-500" name="infoCircle" size="lg" />
                                  <p className="mt-2 text-sm font-medium surface-muted">{t('admin.riskControl.apiKeyHealthEmpty')}</p>
                                  <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.apiKeyHealthEmptyHint')}</p>
                                </div> : <div className="space-y-2">
                                  <div className={cls("space-y-2", apiKeyRowsExpanded ? 'max-h-72 overflow-y-auto pr-1' : '')}>
                                    {visibleApiKeyRows.map((row, index) => (<div className={cls("rounded-lg border surface-field p-2.5", isStoredApiKeyPendingDelete(row) ? 'border-amber-200 opacity-70 dark:border-amber-800/60' : 'border-[var(--surface-edge)]')}
                                        key={apiKeyRowKey(row, index)}>
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="min-w-0">
                                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                                              <span className="truncate font-mono text-sm font-semibold text-gray-900 dark:text-white">{row.masked || '-'}</span>
                                              <span className={cls("inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium", row.configured ? 'bg-primary-50/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-300' : 'bg-purple-50/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-300')}>
                                                {isStoredApiKeyPendingDelete(row) ? t('admin.riskControl.apiKeyPendingDelete') : row.configured ? t('admin.riskControl.apiKeyConfigured') : t('admin.riskControl.apiKeyTemporary')}
                                              </span>
                                            </div>
                                            <p className="mt-1 text-xs leading-5 tabular-nums surface-muted">{apiKeyStatusMeta(row)}</p>
                                          </div>
                                          <div className="flex shrink-0 items-center gap-1.5">
                                            <span className={cls("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium", apiKeyStatusBadgeClass(row.status))}>
                                              <span className={cls("console-data-mark h-1.5 w-1.5 rounded-full", apiKeyStatusDotClass(row.status))}></span>
                                              {" "}
                                              {apiKeyStatusLabel(row.status)}
                                            </span>
                                            {row.configured && !configForm.clear_api_key ? <button className="inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:surface-hover hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted"
                                                type="button"
                                                aria-label={isStoredApiKeyPendingDelete(row) ? t('admin.riskControl.undoDeleteApiKey') : t('admin.riskControl.deleteApiKey')}
                                                title={isStoredApiKeyPendingDelete(row) ? t('admin.riskControl.undoDeleteApiKey') : t('admin.riskControl.deleteApiKey')}
                                                onClick={() => toggleDeleteStoredApiKey(row)}><Icon name={isStoredApiKeyPendingDelete(row) ? 'refresh' : 'trash'} size="xs" /></button> : null}
                                          </div>
                                        </div>
                                        {row.last_error ? <p className="mt-1.5 rounded-md bg-amber-50/[0.15] px-2 py-1.5 text-xs leading-5 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">{row.last_error}</p> : null}
                                      </div>))}
                                  </div>
                                  {canToggleApiKeyRows ? <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-3 py-2 text-xs surface-muted">
                                      <span className="min-w-0 truncate tabular-nums">
                                        {apiKeyRowsExpanded ? t('admin.riskControl.apiKeyRowsExpanded', { count: apiKeyRows.length }) : t('admin.riskControl.apiKeyRowsCollapsed', { count: hiddenApiKeyRowCount })}
                                      </span>
                                      <button className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-primary-600 transition-colors hover:bg-primary-50/25 hover:text-primary-700 dark:text-primary-300 dark:hover:bg-primary-900/20 surface-control"
                                        type="button"
                                        onClick={() => update({ apiKeyRowsExpanded: !stateRef.current.apiKeyRowsExpanded })}>
                                        <Icon name={apiKeyRowsExpanded ? 'chevronUp' : 'chevronDown'} size="xs" />
                                        {" "}
                                        {apiKeyRowsExpanded ? t('admin.riskControl.collapseApiKeyRows') : t('admin.riskControl.expandApiKeyRows')}
                                      </button>
                                    </div> : null}
                                </div>}
                              {moderationTestResult ? <div className="surface-subcard mt-4 p-3">
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.auditTestResult')}</p>
                                      <p className="mt-1 text-xs tabular-nums surface-muted">
                                        {t('admin.riskControl.auditTestHighest', { category: moderationTestResult.highest_category || '-', score: percent(moderationTestResult.highest_score) })}
                                      </p>
                                    </div>
                                    <span className={cls("inline-flex rounded-md px-2 py-1 text-xs font-medium", moderationTestResult.flagged ? 'bg-red-50/[0.15] text-red-700 dark:bg-red-900/20 dark:text-red-300' : 'bg-emerald-50/[0.15] text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300')}>
                                      {moderationTestResult.flagged ? t('admin.riskControl.auditTestFlagged') : t('admin.riskControl.auditTestPassed')}
                                    </span>
                                  </div>
                                  <div className="mt-3">
                                    <div className="mb-2 flex items-center justify-between text-xs surface-muted">
                                      <span>{t('admin.riskControl.auditTestComposite')}</span>
                                      <span className="font-semibold tabular-nums text-gray-900 dark:text-white">{percent(moderationTestResult.composite_score)}</span>
                                    </div>
                                    <div className="h-2 overflow-hidden rounded-full surface-inset">
                                      <div className={cls("console-data-mark h-full rounded-full", moderationTestResult.flagged ? 'bg-red-500' : 'bg-emerald-500')}
                                        style={sty({ width: percentWidth(moderationTestResult.composite_score) })}></div>
                                    </div>
                                  </div>
                                  <div className="mt-3 max-h-52 space-y-2 overflow-y-auto pr-1">
                                    {moderationScoreRows.map((score) => (<div key={score.category}>
                                        <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                                          <span className="truncate surface-muted">{score.category}</span>
                                          <span className="font-mono tabular-nums surface-muted">{percent(score.score)}{" / "}{percent(score.threshold)}</span>
                                        </div>
                                        <div className="h-1.5 overflow-hidden rounded-full surface-inset">
                                          <div className={cls("console-data-mark h-full rounded-full", score.hit ? 'bg-red-500' : 'bg-primary-500')}
                                            style={sty({ width: percentWidth(score.score) })}></div>
                                        </div>
                                      </div>))}
                                  </div>
                                </div> : null}
                            </div>
                          </div>
                        </div> : null}
                    </div> : activeSettingsTab === 'scope' ? <div className="space-y-5">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                          <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.groupScope')}</h3>
                          <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.groupScopeHint')}</p>
                        </div>
                        <div className="segmented-control">
                          <button className="segmented-option"
                            type="button"
                            aria-pressed={configForm.all_groups}
                            onClick={() => updateConfigForm({ all_groups: true })}>{t('admin.riskControl.allGroups')}</button>
                          <button className="segmented-option"
                            type="button"
                            aria-pressed={!configForm.all_groups}
                            onClick={() => updateConfigForm({ all_groups: false })}>{t('admin.riskControl.selectedGroups')}</button>
                        </div>
                      </div>
                      {!configForm.all_groups ? <div className="space-y-4">
                          <div className="relative">
                            <Icon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" name="search" size="sm" />
                            <input className="input pl-9"
                              type="search"
                              placeholder={t('admin.riskControl.searchGroups')}
                              value={groupSearch ?? ''}
                              onChange={($event: any) => update({ groupSearch: $event.target.value.trim() })} />
                          </div>
                          <div className="grid max-h-[420px] grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2 xl:grid-cols-3">
                            {filteredGroups.map((group) => (<button className={cls("flex min-h-20 items-center justify-between rounded-lg border p-4 text-left transition-colors surface-control", isGroupSelected(group.id) ? 'border-primary-300 bg-primary-50/[0.15] dark:border-primary-700 dark:bg-primary-900/20' : 'border-[var(--surface-edge)] hover:surface-hover')}
                                type="button"
                                onClick={() => toggleGroup(group.id)}
                                key={group.id}>
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-semibold text-gray-900 dark:text-white">{group.name}</span>
                                  <span className="mt-1 inline-flex rounded-md surface-inset px-2 py-0.5 text-xs surface-muted">{group.platform}</span>
                                </span>
                                <span className={cls("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border", isGroupSelected(group.id) ? 'border-primary-500 bg-primary-500 text-white' : 'border-[var(--surface-edge)] text-transparent')}><Icon name="check" size="xs" strokeWidth={2} /></span>
                              </button>))}
                            {filteredGroups.length === 0 ? <p className="text-sm surface-muted">{t('admin.riskControl.noGroups')}</p> : null}
                          </div>
                        </div> : null}
                      <div className="surface-subcard space-y-4 p-4">
                        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                          <div>
                            <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.modelFilter')}</h3>
                            <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.modelFilterHint')}</p>
                          </div>
                          <span className="inline-flex w-fit rounded-md border border-[var(--surface-edge)] surface-inset px-2.5 py-1 text-xs font-medium surface-muted">{modelFilterSummary}</span>
                        </div>
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                          {modelFilterOptions.map((option) => (<button className={cls("rounded-lg border p-3 text-left transition-colors surface-control", configForm.model_filter_type === option.value
                          ? 'border-primary-300 bg-primary-50/[0.15] text-primary-900 shadow-sm dark:border-primary-700 dark:bg-primary-900/20 dark:text-primary-100'
                          : 'border-[var(--surface-edge)] hover:surface-hover')}
                              type="button"
                              aria-label={option.label}
                              aria-pressed={configForm.model_filter_type === option.value}
                              onClick={() => setModelFilterType(option.value)}
                              key={option.value}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold">{option.label}</span>
                                <span className={cls("flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", configForm.model_filter_type === option.value
                              ? 'border-primary-500 bg-primary-500 text-white'
                              : 'border-[var(--surface-edge)] text-transparent')}><Icon name="check" size="xs" strokeWidth={2} /></span>
                              </div>
                              <p className="mt-1 text-xs leading-5 surface-muted">{option.description}</p>
                            </button>))}
                        </div>
                        {configForm.model_filter_type !== 'all' ? <div className="space-y-2">
                            <label className="input-label">{t('admin.riskControl.modelFilterModels')}</label>
                            <ModelWhitelistSelector modelValue={configForm.model_filter_models} onUpdateModelValue={(v: any) => updateConfigForm({ model_filter_models: v })} />
                            <p className="text-xs surface-muted">{t('admin.riskControl.modelFilterModelCount', { count: modelFilterModelCount })}</p>
                          </div> : null}
                      </div>
                    </div> : activeSettingsTab === 'runtime' ? <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                      <div>
                        <label className="input-label">{t('admin.riskControl.workerCount')}</label>
                        <input className="input"
                          type="number"
                          min="1"
                          max="32"
                          value={configForm.worker_count ?? ''}
                          onChange={($event: any) => updateConfigForm({ worker_count: Number($event.target.value) })} />
                      </div>
                      <div>
                        <label className="input-label">{t('admin.riskControl.queueSize')}</label>
                        <input className="input"
                          type="number"
                          min="100"
                          max="100000"
                          value={configForm.queue_size ?? ''}
                          onChange={($event: any) => updateConfigForm({ queue_size: Number($event.target.value) })} />
                      </div>
                      <div className="surface-subcard flex items-center justify-between p-4 lg:col-span-2">
                        <div>
                          <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.recordNonHits')}</p>
                          <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.recordNonHitsHint')}</p>
                        </div>
                        <Toggle modelValue={configForm.record_non_hits} onChange={(v: any) => updateConfigForm({ record_non_hits: v })} />
                      </div>
                      <div className="surface-subcard space-y-4 p-4 lg:col-span-2">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.preHashCheck')}</p>
                            <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.preHashCheckHint')}</p>
                          </div>
                          <Toggle modelValue={configForm.pre_hash_check_enabled} onChange={(v: any) => updateConfigForm({ pre_hash_check_enabled: v })} />
                        </div>
                        <div className="rounded-lg border border-[var(--surface-edge)] surface-field p-3">
                          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                            <div>
                              <p className="text-sm font-medium tabular-nums text-gray-900 dark:text-white">
                                {t('admin.riskControl.flaggedHashCount', { count: formatNumber(status?.flagged_hash_count ?? 0) })}
                              </p>
                              <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.flaggedHashHint')}</p>
                            </div>
                            <button className="btn btn-secondary inline-flex items-center justify-center gap-2 text-red-600 hover:text-red-700 dark:text-red-300"
                              type="button"
                              disabled={hashActionLoading || (status?.flagged_hash_count ?? 0) === 0}
                              onClick={clearFlaggedHashes}>
                              <Icon className={cls(hashActionLoading ? 'animate-pulse' : '')} name="trash" size="sm" />
                              {" "}
                              {t('admin.riskControl.clearFlaggedHashes')}
                            </button>
                          </div>
                          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                            <input className="input font-mono text-sm"
                              type="text"
                              placeholder={t('admin.riskControl.flaggedHashPlaceholder')}
                              value={flaggedHashInput ?? ''}
                              onChange={($event: any) => update({ flaggedHashInput: $event.target.value.trim() })} />
                            <button className="btn btn-secondary inline-flex items-center justify-center gap-2"
                              type="button"
                              disabled={hashActionLoading || !isFlaggedHashInputValid}
                              onClick={deleteFlaggedHash}><Icon name="trash" size="sm" />{" "}{t('admin.riskControl.deleteFlaggedHash')}</button>
                          </div>
                        </div>
                      </div>
                    </div> : activeSettingsTab === 'response' ? <div className="space-y-5">
                      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                        <div>
                          <label className="input-label">{t('admin.riskControl.blockStatus')}</label>
                          <input className="input"
                            type="number"
                            min="400"
                            max="599"
                            value={configForm.block_status ?? ''}
                            onChange={($event: any) => updateConfigForm({ block_status: Number($event.target.value) })} />
                        </div>
                        <div>
                          <label className="input-label">{t('admin.riskControl.blockMessage')}</label>
                          <input className="input"
                            type="text"
                            value={configForm.block_message ?? ''}
                            onChange={($event: any) => updateConfigForm({ block_message: $event.target.value.trim() })} />
                        </div>
                        <div className="surface-subcard flex items-center justify-between p-4">
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.emailOnHit')}</p>
                            <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.emailOnHitHint')}</p>
                          </div>
                          <Toggle modelValue={configForm.email_on_hit} onChange={(v: any) => updateConfigForm({ email_on_hit: v })} />
                        </div>
                        <div className="surface-subcard flex items-center justify-between p-4">
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.autoBan')}</p>
                            <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.autoBanHint')}</p>
                          </div>
                          <Toggle modelValue={configForm.auto_ban_enabled} onChange={(v: any) => updateConfigForm({ auto_ban_enabled: v })} />
                        </div>
                        <div className="surface-subcard flex items-center justify-between p-4">
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.cyberPolicyAutoBan')}</p>
                            <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.cyberPolicyAutoBanHint')}</p>
                          </div>
                          <Toggle modelValue={configForm.cyber_policy_auto_ban_enabled}
                            onChange={(v: any) => updateConfigForm({ cyber_policy_auto_ban_enabled: v })} />
                        </div>
                        <div className="surface-subcard flex items-center justify-between p-4 lg:col-span-2">
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.cyberPolicyExcludeBan')}</p>
                            <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.cyberPolicyExcludeBanHint')}</p>
                          </div>
                          <Toggle modelValue={configForm.cyber_policy_exclude_from_ban_count}
                            onChange={(v: any) => updateConfigForm({ cyber_policy_exclude_from_ban_count: v })} />
                        </div>
                        <div>
                          <label className="input-label">{t('admin.riskControl.banThreshold')}</label>
                          <input className="input"
                            type="number"
                            min="1"
                            max="1000"
                            value={configForm.ban_threshold ?? ''}
                            onChange={($event: any) => updateConfigForm({ ban_threshold: Number($event.target.value) })} />
                        </div>
                        <div>
                          <label className="input-label">{t('admin.riskControl.violationWindowHours')}</label>
                          <input className="input"
                            type="number"
                            min="1"
                            max="8760"
                            value={configForm.violation_window_hours ?? ''}
                            onChange={($event: any) => updateConfigForm({ violation_window_hours: Number($event.target.value) })} />
                        </div>
                        <div className="surface-subcard flex items-center justify-between p-4 lg:col-span-2">
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.riskControl.sessionBlock')}</p>
                            <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.sessionBlockHint')}</p>
                          </div>
                          <Toggle modelValue={configForm.session_block_enabled} onChange={(v: any) => updateConfigForm({ session_block_enabled: v })} />
                        </div>
                        <div>
                          <label className="input-label">{t('admin.riskControl.sessionBlockTTL')}</label>
                          <input className="input"
                            type="number"
                            min="60"
                            max="7776000"
                            value={configForm.session_block_ttl_seconds ?? ''}
                            onChange={($event: any) => updateConfigForm({ session_block_ttl_seconds: Number($event.target.value) })} />
                          <p className="mt-1 text-xs surface-muted">{t('admin.riskControl.sessionBlockTTLHint')}</p>
                        </div>
                      </div>
                    </div> : activeSettingsTab === 'riskThresholds' ? <div className="space-y-5">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                          <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.riskThresholds')}</h3>
                          <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.riskThresholdsHint')}</p>
                        </div>
                        <button className="btn btn-secondary inline-flex items-center justify-center gap-2" type="button" onClick={resetRiskThresholds}><Icon name="refresh" size="sm" />{" "}{t('admin.riskControl.riskThresholdReset')}</button>
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {riskThresholdRows.map((row) => (<div className="surface-subcard p-4" key={row.category}>
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <label className="block truncate text-sm font-semibold text-gray-900 dark:text-white"
                                  htmlFor={`risk-threshold-${row.category}`}>{row.category}</label>
                                <p className="mt-1 text-xs tabular-nums surface-muted">
                                  {t('admin.riskControl.riskThresholdDefault', { value: formatThresholdPercent(row.defaultValue) })}
                                </p>
                              </div>
                              <span className="inline-flex shrink-0 rounded-md border border-[var(--surface-edge)] surface-inset px-2 py-1 font-mono text-xs font-medium tabular-nums surface-muted">{formatThresholdPercent(row.value)}</span>
                            </div>
                            <div className="mt-3">
                              <label className="sr-only" htmlFor={`risk-threshold-${row.category}`}>{t('admin.riskControl.riskThresholdPercent')}</label>
                              <div className="relative">
                                <input className="input pr-8 font-mono"
                                  id={`risk-threshold-${row.category}`}
                                  data-test={`risk-threshold-${row.category}`}
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.1"
                                  value={configForm.thresholds[row.category] ?? ''}
                                  onChange={($event: any) => updateThreshold(row.category, Number($event.target.value))} />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 surface-muted">%</span>
                              </div>
                            </div>
                          </div>))}
                      </div>
                    </div> : activeSettingsTab === 'sessionBlocks' ? <div className="space-y-5">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                          <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.sessionBlocks')}</h3>
                          <p className="mt-1 text-sm surface-muted">{t('admin.riskControl.sessionBlocksHint')}</p>
                        </div>
                        <button className="btn btn-secondary inline-flex items-center justify-center gap-2 text-red-600 hover:text-red-700 dark:text-red-300"
                          type="button"
                          disabled={sessionActionLoading || sessionBlocks.length === 0}
                          onClick={clearSessionBlocks}><Icon name="trash" size="sm" />{" "}{t('admin.riskControl.clearSessionBlocks')}</button>
                      </div>
                      <p className="text-sm surface-muted">
                        {t('admin.riskControl.sessionBlockCount', { count: formatNumber(status?.blocked_session_count ?? sessionPagination.total) })}
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input className="input min-w-0 flex-1"
                          type="search"
                          placeholder={t('admin.riskControl.sessionBlockSearch')}
                          onKeyUp={($event: any) => { if ($event.key !== "Enter") return; reloadSessionBlocksFromFirstPage() }}
                          value={sessionFilters.search ?? ''}
                          onChange={($event: any) => updateSessionFilters({ search: $event.target.value.trim() })} />
                        <button className="btn btn-secondary shrink-0 whitespace-nowrap"
                          type="button"
                          disabled={sessionBlocksLoading}
                          onClick={reloadSessionBlocksFromFirstPage}>{t('admin.riskControl.refresh')}</button>
                      </div>
                      <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
                        <table className="record-table record-table-cards w-full min-w-[760px] divide-y divide-[var(--surface-edge)]">
                          <thead className={"[&_th]:whitespace-nowrap"}>
                            <tr>
                              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.time')}</th>
                              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">session_id</th>
                              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.user')}</th>
                              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.table.apiKey')}</th>
                              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted">{t('admin.riskControl.sessionBlockExpires')}</th>
                              <th className="px-4 py-3"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--surface-edge)]">
                            {sessionBlocksLoading ? <tr>
                                <td className="px-4 py-10 text-center text-sm surface-muted" colSpan={6}>{t('common.loading')}</td>
                              </tr> : sessionBlocks.length === 0 ? <tr>
                                <td className="px-4 py-10 text-center text-sm surface-muted" colSpan={6}>{t('admin.riskControl.sessionBlockEmpty')}</td>
                              </tr> : null}
                            {sessionBlocks.map((row) => (<tr className="hover:surface-hover" key={row.id}>
                                <td data-label={t('admin.riskControl.table.time')} className="whitespace-nowrap px-4 py-3 text-sm tabular-nums surface-muted">{formatDateTime(row.created_at)}</td>
                                <td data-label="session_id" data-primary className="px-4 py-3 font-mono text-sm surface-muted">{row.session_id}</td>
                                <td data-label={t('admin.riskControl.table.user')} className="whitespace-nowrap px-4 py-3 text-sm surface-muted">{row.user_email || '-'}</td>
                                <td data-label={t('admin.riskControl.table.apiKey')} className="whitespace-nowrap px-4 py-3 text-sm surface-muted">{row.api_key_name || '-'}</td>
                                <td data-label={t('admin.riskControl.sessionBlockExpires')} className="whitespace-nowrap px-4 py-3 text-sm tabular-nums surface-muted">{formatDateTime(row.expires_at)}</td>
                                <td data-actions className="px-4 py-3 text-right">
                                  <button className="btn btn-secondary text-xs"
                                    type="button"
                                    disabled={sessionActionLoading}
                                    onClick={() => deleteSessionBlock(row.block_key)}>{t('admin.riskControl.deleteSessionBlock')}</button>
                                </td>
                              </tr>))}
                          </tbody>
                        </table>
                      </div>
                      {sessionPagination.total > 0 ? <Pagination page={sessionPagination.page}
                          total={sessionPagination.total}
                          pageSize={sessionPagination.page_size}
                          onPageChange={onSessionPageChange}
                          onPageSizeChange={onSessionPageSizeChange} /> : null}
                    </div> : activeSettingsTab === 'keywords' ? <div className="space-y-5">
                      <div className={cls("flex items-start gap-3 rounded-lg border p-4", keywordNotice.toneClass)}>
                        <Icon className={cls(keywordNotice.iconClass)} name={keywordNotice.icon} size="md" />
                        <div className="text-sm leading-6">
                          <p className={cls("font-medium", keywordNotice.titleClass)}>{keywordNotice.title}</p>
                          <p className="mt-1 text-xs surface-muted">{keywordNotice.description}</p>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <label className="input-label">{t('admin.riskControl.keywordBlockingMode')}</label>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {keywordBlockingModeOptions.map((option) => (<button className={cls("rounded-lg border p-3 text-left transition-colors surface-control", configForm.keyword_blocking_mode === option.value
                          ? 'border-primary-300 bg-primary-50/[0.15] text-primary-900 shadow-sm dark:border-primary-700 dark:bg-primary-900/20 dark:text-primary-100'
                          : 'border-[var(--surface-edge)] hover:surface-hover')}
                              type="button"
                              onClick={() => updateConfigForm({ keyword_blocking_mode: option.value })}
                              key={option.value}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold">{option.label}</span>
                                <span className={cls("flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", configForm.keyword_blocking_mode === option.value
                              ? 'border-primary-500 bg-primary-500 text-white'
                              : 'border-[var(--surface-edge)] text-transparent')}><Icon name="check" size="xs" strokeWidth={2} /></span>
                              </div>
                              <p className="mt-1 text-xs leading-5 surface-muted">{option.description}</p>
                            </button>))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <label className="input-label mb-0">{t('admin.riskControl.blockedKeywords')}</label>
                          <span className="inline-flex rounded-md border border-[var(--surface-edge)] surface-inset px-2 py-1 text-xs tabular-nums surface-muted">{t('admin.riskControl.blockedKeywordCount', { count: blockedKeywordCount })}</span>
                        </div>
                        <textarea className="input min-h-52 resize-y font-mono text-sm"
                          placeholder={t('admin.riskControl.blockedKeywordsPlaceholder')}
                          disabled={configForm.keyword_blocking_mode === 'api_only'}
                          value={configForm.blocked_keywords_text ?? ''}
                          onChange={($event: any) => updateConfigForm({ blocked_keywords_text: $event.target.value })}></textarea>
                        <p className="mt-2 text-xs surface-muted">{t('admin.riskControl.blockedKeywordsLimit', { max: blockedKeywordMax })}</p>
                      </div>
                    </div> : <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                      <div>
                        <label className="input-label">{t('admin.riskControl.hitRetentionDays')}</label>
                        <input className="input"
                          type="number"
                          min="1"
                          max="3650"
                          value={configForm.hit_retention_days ?? ''}
                          onChange={($event: any) => updateConfigForm({ hit_retention_days: Number($event.target.value) })} />
                      </div>
                      <div>
                        <label className="input-label">{t('admin.riskControl.nonHitRetentionDays')}</label>
                        <input className="input"
                          type="number"
                          min="1"
                          max="3"
                          value={configForm.non_hit_retention_days ?? ''}
                          onChange={($event: any) => updateConfigForm({ non_hit_retention_days: Number($event.target.value) })} />
                      </div>
                      <div className="surface-subcard p-4 text-sm lg:col-span-2 surface-muted">
                        <div className="flex flex-wrap items-center gap-3 tabular-nums">
                          <Icon className="text-gray-400" name="database" size="md" />
                          <span>
                            {t('admin.riskControl.cleanupStats', { hit: status?.last_cleanup_deleted_hit ?? 0, nonHit: status?.last_cleanup_deleted_non_hit ?? 0 })}
                          </span>
                        </div>
                      </div>
                    </div>}
                </div>
              </BaseDialog>
              <BaseDialog open={policyHelpOpen}
                title={t('admin.riskControl.policyHelp.title')}
                width="extra-wide"
                onClose={() => update({ policyHelpOpen: false })}
                footer={<Fragment><button className="btn btn-primary" type="button" onClick={() => update({ policyHelpOpen: false })}>{t('common.close')}</button></Fragment>}>
                <div className="space-y-5">
                  <div className="surface-subcard border-primary-500/60 px-4 py-3">
                    <p className="text-sm surface-muted">{t('admin.riskControl.policyHelp.summary')}</p>
                    <p className="mt-2 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.policyHelp.current')}{effectiveTextPolicyDescription}</p>
                  </div>
                  <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
                    <table className="record-table record-table-cards min-w-[900px] w-full text-left text-sm">
                      <thead className="border-b border-[var(--surface-edge)] text-xs surface-muted">
                        <tr>
                          <th className="px-3 py-2">{t('admin.riskControl.policyHelp.globalMode')}</th>
                          <th className="px-3 py-2">{t('admin.riskControl.policyHelp.textPolicy')}</th>
                          <th className="px-3 py-2">{t('admin.riskControl.policyHelp.behavior')}</th>
                          <th className="px-3 py-2">{t('admin.riskControl.policyHelp.canBlock')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {policyMatrixRows.map((row) => (<tr key={`${row.mode}-${row.policy}`}>
                            <td data-label={t('admin.riskControl.policyHelp.globalMode')} data-primary className="px-3 py-3 font-medium text-gray-900 dark:text-white">{row.modeLabel}</td>
                            <td data-label={t('admin.riskControl.policyHelp.textPolicy')} className="px-3 py-3 surface-muted">{row.policyLabel}</td>
                            <td data-label={t('admin.riskControl.policyHelp.behavior')} className="px-3 py-3 leading-5 surface-muted">{row.behavior}</td>
                            <td data-label={t('admin.riskControl.policyHelp.canBlock')} className="px-3 py-3 surface-muted">{row.canBlock}</td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </BaseDialog>
              <BaseDialog open={inputDetailRow !== null}
                title={t('admin.riskControl.inputDetailTitle')}
                width="wide"
                onClose={closeInputDetail}
                footer={<Fragment><div className="flex justify-end">
                    <button className="btn btn-secondary" type="button" onClick={closeInputDetail}>{t('common.close')}</button>
                  </div></Fragment>}>
                {inputDetailRow ? <div className="space-y-5">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="surface-subcard p-4">
                        <p className="text-xs font-medium surface-muted">{t('admin.riskControl.table.time')}</p>
                        <p className="mt-1 truncate text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{formatDateTime(inputDetailRow.created_at)}</p>
                      </div>
                      <div className="surface-subcard p-4">
                        <p className="text-xs font-medium surface-muted">{t('admin.riskControl.table.user')}</p>
                        <p className="mt-1 truncate text-sm font-semibold text-gray-900 dark:text-white">{inputDetailRow.user_email || '-'}</p>
                      </div>
                      <div className="surface-subcard p-4">
                        <p className="text-xs font-medium surface-muted">{t('admin.riskControl.table.result')}</p>
                        <span className={cls("mt-1 inline-flex rounded-md px-2 py-1 text-xs font-medium", resultBadgeClass(inputDetailRow))}>{resultLabel(inputDetailRow)}</span>
                      </div>
                      <div className="surface-subcard p-4">
                        <p className="text-xs font-medium surface-muted">{t('admin.riskControl.table.highest')}</p>
                        <p className="mt-1 truncate text-sm font-semibold tabular-nums text-gray-900 dark:text-white">
                          {inputDetailRow.highest_category || '-'}
                          {" / "}
                          {percent(inputDetailRow.highest_score)}
                        </p>
                      </div>
                      <div className="surface-subcard p-4">
                        <p className="text-xs font-medium surface-muted">{t('admin.riskControl.table.moderationPlatform')}</p>
                        <p className="mt-1 truncate text-sm font-semibold text-gray-900 dark:text-white"
                          title={inputDetailRow.moderation_endpoint_name || ''}>{inputDetailRow.moderation_endpoint_name || '-'}</p>
                      </div>
                      {inputDetailRow.matched_keyword ? <div className="rounded-lg border border-red-200 bg-red-50/[0.15] p-4 dark:border-red-900/60 dark:bg-red-900/20">
                          <p className="text-xs font-medium text-red-500 dark:text-red-300">{t('admin.riskControl.matchedKeyword')}</p>
                          <p className="mt-1 truncate text-sm font-semibold text-red-700 dark:text-red-200"
                            title={inputDetailRow.matched_keyword}>{inputDetailRow.matched_keyword}</p>
                        </div> : null}
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.inputDetailContent')}</p>
                          <p className="mt-1 text-xs surface-muted">
                            {inputDetailRow.endpoint || '-'}
                            {" · "}
                            {inputDetailRow.provider || '-'}
                            {" / "}
                            {inputDetailRow.model || '-'}
                          </p>
                          {inputDetailRow.input_content_truncated ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{t('admin.riskControl.inputDetailTruncated')}</p> : null}
                        </div>
                        {inputDetailRow.group_name ? <span className="inline-flex rounded-md bg-sky-50/[0.15] px-2.5 py-1 text-xs font-medium text-sky-700 dark:bg-sky-900/20 dark:text-sky-300">{inputDetailRow.group_name}</span> : null}
                      </div>
                      <pre className="mt-4 max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--surface-edge)] surface-field p-4 font-mono text-sm leading-6 text-gray-900 dark:text-gray-100">{inputDetailText}</pre>
                    </div>
                    {inputDetailSecondaryError ? <div data-test="input-detail-upstream-error" className="surface-subcard p-4">
                        <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.riskControl.inputDetailUpstreamError')}</p>
                        <pre className="code-block mt-3 max-h-[280px] whitespace-pre-wrap break-words text-xs leading-6">{inputDetailSecondaryError}</pre>
                      </div> : null}
                  </div> : null}
              </BaseDialog>
            </div>
    </>
  )
}
