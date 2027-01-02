import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { adminUsageAPI } from '@/api/admin/usage'
import type {
  ClientDisconnectCompletionStatus,
  ClientDisconnectEventQueryParams,
  ClientDisconnectOutcome,
  ClientDisconnectRiskEvent,
  SimpleApiKey,
  SimpleUser,
} from '@/api/admin/usage'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { formatDateTime } from '@/utils/format'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Pagination } from '@/components/common/Pagination'
import { Select, type SelectOption, type SelectValue } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'

type UsageSource = NonNullable<ClientDisconnectEventQueryParams['usage_source']>

interface Draft {
  user_id?: number
  api_key_id?: number
  request_id: string
  session_id: string
  protocol: string
  accepted_from: string
  accepted_to: string
  finalized_from: string
  finalized_to: string
  outcome: '' | ClientDisconnectOutcome
  completion_status: '' | ClientDisconnectCompletionStatus
  usage_source: '' | UsageSource
  usage_missing: '' | 'true' | 'false'
  enforce: '' | 'true' | 'false'
  auto_banned: '' | 'true' | 'false'
}

const EMPTY_DRAFT: Draft = {
  user_id: undefined, api_key_id: undefined,
  request_id: '', session_id: '', protocol: '',
  accepted_from: '', accepted_to: '', finalized_from: '', finalized_to: '',
  outcome: '', completion_status: '', usage_source: '',
  usage_missing: '', enforce: '', auto_banned: '',
}

const ADVANCED_FILTER_KEYS = [
  'request_id', 'session_id', 'protocol', 'usage_source', 'usage_missing',
  'enforce', 'auto_banned', 'accepted_from', 'accepted_to', 'finalized_from', 'finalized_to',
] as const

function booleanFilter(value: '' | 'true' | 'false'): boolean | undefined {
  return value === '' ? undefined : value === 'true'
}

function toRFC3339(value: string): string | undefined {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function useAnchoredDropdownStyle(anchorRef: RefObject<HTMLElement | null>, open: boolean) {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined)
  useEffect(() => {
    if (!open) { setStyle(undefined); return }
    const update = () => {
      const rect = anchorRef.current?.getBoundingClientRect()
      if (!rect) return
      setStyle({
        position: 'fixed',
        left: `${rect.left}px`,
        top: `${rect.bottom + 4}px`,
        width: `${rect.width}px`,
        zIndex: 50,
      })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [anchorRef, open])
  return style
}

export interface ClientDisconnectEventsPanelProps {
  workspace?: boolean
  filtersTarget?: HTMLElement | null
}

export default function ClientDisconnectEventsPanel({ workspace = false, filtersTarget = null }: ClientDisconnectEventsPanelProps) {
  const { t } = useTranslation()
  const appStore = useAppStore()
  const [loading, setLoading] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [events, setEvents] = useState<ClientDisconnectRiskEvent[]>([])

  const draftRef = useRef<Draft>({ ...EMPTY_DRAFT })
  const [draft, setDraftState] = useState<Draft>({ ...EMPTY_DRAFT })
  const updateDraft = useCallback((patch: Partial<Draft>) => {
    const next = { ...draftRef.current, ...patch }
    draftRef.current = next
    setDraftState(next)
  }, [])

  const [pagination, setPaginationState] = useState(() => ({ page: 1, page_size: getPersistedPageSize(), total: 0 }))
  const paginationRef = useRef(pagination)
  const updatePagination = useCallback((patch: Partial<{ page: number; page_size: number; total: number }>) => {
    const next = { ...paginationRef.current, ...patch }
    paginationRef.current = next
    setPaginationState(next)
  }, [])

  const userSearchRef = useRef<HTMLDivElement>(null)
  const apiKeySearchRef = useRef<HTMLDivElement>(null)
  const [userKeyword, setUserKeyword] = useState('')
  const [apiKeyKeyword, setApiKeyKeyword] = useState('')
  const [userResults, setUserResults] = useState<SimpleUser[]>([])
  const [apiKeyResults, setApiKeyResults] = useState<SimpleApiKey[]>([])
  const [showUserDropdown, setShowUserDropdown] = useState(false)
  const [showAPIKeyDropdown, setShowAPIKeyDropdown] = useState(false)
  const userSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const apiKeySearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const userSearchSequence = useRef(0)
  const apiKeySearchSequence = useRef(0)
  const eventLoadSequence = useRef(0)

  const userDropdownStyle = useAnchoredDropdownStyle(userSearchRef, workspace && showUserDropdown)
  const apiKeyDropdownStyle = useAnchoredDropdownStyle(apiKeySearchRef, workspace && showAPIKeyDropdown)

  const queryParams = (): ClientDisconnectEventQueryParams => {
    const current = draftRef.current
    const pages = paginationRef.current
    return {
      user_id: current.user_id, api_key_id: current.api_key_id,
      request_id: current.request_id || undefined, session_id: current.session_id || undefined,
      protocol: current.protocol || undefined,
      accepted_from: toRFC3339(current.accepted_from), accepted_to: toRFC3339(current.accepted_to),
      finalized_from: toRFC3339(current.finalized_from), finalized_to: toRFC3339(current.finalized_to),
      outcome: current.outcome || undefined, completion_status: current.completion_status || undefined,
      usage_source: current.usage_source || undefined, usage_missing: booleanFilter(current.usage_missing),
      enforce: booleanFilter(current.enforce), auto_banned: booleanFilter(current.auto_banned),
      page: pages.page, page_size: pages.page_size,
    }
  }

  const loadEvents = useCallback(async () => {
    eventLoadSequence.current += 1
    const sequence = eventLoadSequence.current
    setLoading(true)
    try {
      const result = await adminUsageAPI.listClientDisconnectEvents(queryParams())
      if (sequence !== eventLoadSequence.current) return
      setEvents(result.items || [])
      updatePagination({ total: result.total || 0, page: result.page, page_size: result.page_size })
    } catch (error: unknown) {
      if (sequence !== eventLoadSequence.current) return
      appStore.showError(extractApiErrorMessage(error, t('admin.usage.disconnectEvents.failedToLoad')))
    } finally {
      if (sequence === eventLoadSequence.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appStore, t, updatePagination])

  const clearAPIKey = useCallback(() => {
    if (apiKeySearchTimer.current) { clearTimeout(apiKeySearchTimer.current); apiKeySearchTimer.current = null }
    apiKeySearchSequence.current += 1
    setApiKeyKeyword('')
    updateDraft({ api_key_id: undefined })
    setApiKeyResults([])
    setShowAPIKeyDropdown(false)
  }, [updateDraft])

  const loadAPIKeys = useCallback(async (query: string) => {
    apiKeySearchSequence.current += 1
    const sequence = apiKeySearchSequence.current
    try {
      const result = await adminUsageAPI.searchApiKeys(draftRef.current.user_id, query)
      if (sequence === apiKeySearchSequence.current) setApiKeyResults(result)
    } catch {
      if (sequence === apiKeySearchSequence.current) setApiKeyResults([])
    }
  }, [])

  const applyFilters = useCallback(() => {
    updatePagination({ page: 1 })
    void loadEvents()
  }, [loadEvents, updatePagination])

  const searchUsersInput = useCallback((value: string) => {
    setUserKeyword(value)
    const clearedAppliedIdentity = draftRef.current.user_id !== undefined || draftRef.current.api_key_id !== undefined
    updateDraft({ user_id: undefined })
    clearAPIKey()
    if (clearedAppliedIdentity) applyFilters()
    userSearchSequence.current += 1
    const sequence = userSearchSequence.current
    if (userSearchTimer.current) { clearTimeout(userSearchTimer.current); userSearchTimer.current = null }
    const query = value.trim()
    if (!query) { setUserResults([]); return }
    userSearchTimer.current = setTimeout(async () => {
      try {
        const result = await adminUsageAPI.searchUsers(query)
        if (sequence === userSearchSequence.current) setUserResults(result)
      } catch {
        if (sequence === userSearchSequence.current) setUserResults([])
      }
    }, 300)
  }, [applyFilters, clearAPIKey, updateDraft])

  const selectUser = useCallback((user: SimpleUser) => {
    if (userSearchTimer.current) { clearTimeout(userSearchTimer.current); userSearchTimer.current = null }
    userSearchSequence.current += 1
    setUserKeyword(user.email)
    updateDraft({ user_id: user.id })
    setUserResults([])
    setShowUserDropdown(false)
    clearAPIKey()
    void loadAPIKeys('')
    applyFilters()
  }, [applyFilters, clearAPIKey, loadAPIKeys, updateDraft])

  const clearUser = useCallback(() => {
    if (userSearchTimer.current) { clearTimeout(userSearchTimer.current); userSearchTimer.current = null }
    userSearchSequence.current += 1
    setUserKeyword('')
    updateDraft({ user_id: undefined })
    setUserResults([])
    setShowUserDropdown(false)
    clearAPIKey()
  }, [clearAPIKey, updateDraft])

  const onClearUser = useCallback(() => { clearUser(); applyFilters() }, [applyFilters, clearUser])

  const searchAPIKeysInput = useCallback((value: string) => {
    setApiKeyKeyword(value)
    const clearedAppliedAPIKey = draftRef.current.api_key_id !== undefined
    updateDraft({ api_key_id: undefined })
    if (clearedAppliedAPIKey) applyFilters()
    apiKeySearchSequence.current += 1
    if (apiKeySearchTimer.current) clearTimeout(apiKeySearchTimer.current)
    apiKeySearchTimer.current = setTimeout(() => { void loadAPIKeys(value.trim()) }, 300)
  }, [applyFilters, loadAPIKeys, updateDraft])

  const openAPIKeyDropdown = useCallback(() => {
    setShowAPIKeyDropdown(true)
    if (apiKeyResults.length === 0) void loadAPIKeys(apiKeyKeyword.trim())
  }, [apiKeyKeyword, apiKeyResults.length, loadAPIKeys])

  const selectAPIKey = useCallback((key: SimpleApiKey) => {
    if (apiKeySearchTimer.current) { clearTimeout(apiKeySearchTimer.current); apiKeySearchTimer.current = null }
    apiKeySearchSequence.current += 1
    setApiKeyKeyword(key.name || String(key.id))
    updateDraft({ api_key_id: key.id })
    setShowAPIKeyDropdown(false)
    applyFilters()
  }, [applyFilters, updateDraft])

  const onClearAPIKey = useCallback(() => { clearAPIKey(); applyFilters() }, [applyFilters, clearAPIKey])

  const resetFilters = useCallback(() => {
    clearUser()
    updateDraft({
      request_id: '', session_id: '', protocol: '', accepted_from: '', accepted_to: '',
      finalized_from: '', finalized_to: '', outcome: '', completion_status: '', usage_source: '',
      usage_missing: '', enforce: '', auto_banned: '',
    })
    applyFilters()
  }, [applyFilters, clearUser, updateDraft])

  const changePage = useCallback((page: number) => {
    updatePagination({ page })
    void loadEvents()
  }, [loadEvents, updatePagination])

  const changePageSize = useCallback((pageSize: number) => {
    updatePagination({ page_size: pageSize, page: 1 })
    void loadEvents()
  }, [loadEvents, updatePagination])

  const activeAdvancedCount = useMemo(() =>
    ADVANCED_FILTER_KEYS.filter(key => Boolean(draft[key])).length, [draft])

  const headings = useMemo(() => [
    t('admin.usage.disconnectEvents.acceptedAt'), t('admin.usage.disconnectEvents.finalizedAt'),
    t('admin.usage.disconnectEvents.userAccount'), t('admin.usage.disconnectEvents.apiKeyName'),
    t('admin.usage.disconnectEvents.requestId'), t('admin.usage.disconnectEvents.sessionId'),
    t('admin.usage.disconnectEvents.protocol'), t('admin.usage.disconnectEvents.completionStatus'),
    t('admin.usage.disconnectEvents.outcome'), t('admin.usage.disconnectEvents.usageSource'),
    t('admin.usage.disconnectEvents.usageMissing'), t('admin.usage.disconnectEvents.consecutiveCount'),
    t('admin.usage.disconnectEvents.threshold'), t('admin.usage.disconnectEvents.enforcement'),
    t('admin.usage.disconnectEvents.action'),
  ], [t])

  const statusLabel = (status: ClientDisconnectCompletionStatus): string =>
    t(`admin.usage.disconnectEvents.${status.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase())}`)
  const outcomeLabel = (outcome: ClientDisconnectOutcome): string =>
    t(`admin.usage.disconnectEvents.${outcome.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase())}`)
  const usageSourceLabel = (source: UsageSource): string =>
    t(`admin.usage.disconnectEvents.${source.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase())}`)
  const enforcementLabel = (enforce: boolean | undefined): string => {
    if (enforce === undefined) return '-'
    return enforce ? t('admin.usage.disconnectEvents.enforced') : t('admin.usage.disconnectEvents.auditOnly')
  }
  const statusClass = (status: ClientDisconnectCompletionStatus): string => {
    if (status === 'client_disconnected' || status === 'usage_missing') return 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
    if (status === 'completed') return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
    if (status === 'pending') return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
    return 'surface-inset surface-muted'
  }
  const copyValue = (value: string) => { void navigator.clipboard?.writeText(value) }

  useEffect(() => {
    const closeDropdowns = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (!userSearchRef.current?.contains(target)) setShowUserDropdown(false)
      if (!apiKeySearchRef.current?.contains(target)) setShowAPIKeyDropdown(false)
    }
    document.addEventListener('click', closeDropdowns)
    void loadEvents()
    return () => {
      eventLoadSequence.current += 1
      if (userSearchTimer.current) clearTimeout(userSearchTimer.current)
      if (apiKeySearchTimer.current) clearTimeout(apiKeySearchTimer.current)
      document.removeEventListener('click', closeDropdowns)
    }
    // Load once on mount; subsequent loads are driven by explicit filter actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const outcomeOptions: SelectOption[] = [
    { value: '', label: t('admin.usage.disconnectEvents.allOutcomes') },
    { value: 'pending', label: t('admin.usage.disconnectEvents.pending') },
    { value: 'completed', label: t('admin.usage.disconnectEvents.completed') },
    { value: 'client_disconnected', label: t('admin.usage.disconnectEvents.clientDisconnected') },
    { value: 'neutral', label: t('admin.usage.disconnectEvents.neutral') },
  ]
  const completionOptions: SelectOption[] = [
    { value: '', label: t('admin.usage.disconnectEvents.allStatuses') },
    { value: 'pending', label: t('admin.usage.disconnectEvents.pending') },
    { value: 'completed', label: t('admin.usage.disconnectEvents.completed') },
    { value: 'client_disconnected', label: t('admin.usage.disconnectEvents.clientDisconnected') },
    { value: 'upstream_failed', label: t('admin.usage.disconnectEvents.upstreamFailed') },
    { value: 'upstream_timeout', label: t('admin.usage.disconnectEvents.upstreamTimeout') },
    { value: 'usage_missing', label: t('admin.usage.disconnectEvents.usageMissing') },
  ]
  const usageSourceOptions: SelectOption[] = [
    { value: '', label: t('admin.usage.disconnectEvents.allSources') },
    { value: 'upstream_exact', label: t('admin.usage.disconnectEvents.upstreamExact') },
    { value: 'partial', label: t('admin.usage.disconnectEvents.partial') },
    { value: 'estimated', label: t('admin.usage.disconnectEvents.estimated') },
    { value: 'reconciled', label: t('admin.usage.disconnectEvents.reconciled') },
  ]
  const yesNoOptions: SelectOption[] = [
    { value: '', label: t('admin.usage.disconnectEvents.allValues') },
    { value: 'true', label: t('common.yes') },
    { value: 'false', label: t('common.no') },
  ]
  const enforceOptions: SelectOption[] = [
    { value: '', label: t('admin.usage.disconnectEvents.allValues') },
    { value: 'true', label: t('admin.usage.disconnectEvents.enforced') },
    { value: 'false', label: t('admin.usage.disconnectEvents.auditOnly') },
  ]

  const selectDraft = (key: keyof Draft) => (value: SelectValue) => {
    updateDraft({ [key]: value ?? '' } as Partial<Draft>)
    applyFilters()
  }

  const userOptions = showUserDropdown && userResults.length > 0 ? <div
    className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-[var(--surface-radius-panel)] border border-[var(--surface-edge)] shadow-lg surface-panel"
    style={workspace ? userDropdownStyle : undefined}
    data-testid="disconnect-user-options"
    onClick={event => event.stopPropagation()}
  >
    {userResults.map(user => <button
      key={user.id}
      type="button"
      className="block w-full px-3 py-2 text-left text-sm hover:surface-hover surface-control"
      onClick={() => selectUser(user)}
    >
      <span>{user.email}</span>
      {user.deleted ? <span className="ml-2 text-xs surface-muted">{t('admin.usage.userDeletedBadge')}</span> : null}
    </button>)}
  </div> : null

  const apiKeyOptions = showAPIKeyDropdown && apiKeyResults.length > 0 ? <div
    className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-[var(--surface-radius-panel)] border border-[var(--surface-edge)] shadow-lg surface-panel"
    style={workspace ? apiKeyDropdownStyle : undefined}
    data-testid="disconnect-api-key-options"
    onClick={event => event.stopPropagation()}
  >
    {apiKeyResults.map(key => <button
      key={key.id}
      type="button"
      className="block w-full px-3 py-2 text-left text-sm hover:surface-hover surface-control"
      onClick={() => selectAPIKey(key)}
    >
      {key.name || `#${key.id}`}
    </button>)}
  </div> : null

  const filtersContent = <div
    className={`disconnect-filters ${filtersTarget
      ? 'disconnect-filters--embedded'
      : `border-b border-[var(--surface-edge)] px-4 py-3${workspace ? ' workspace-fixed' : ''}`}`}
  >
    <div className="filter-bar">
      <div className="disconnect-filter-fields filter-bar--inline">
        <div ref={userSearchRef} className="filter-field relative">
          <label className="input-label">{t('admin.usage.disconnectEvents.userAccount')}</label>
          <div className="relative">
            <input
              value={userKeyword}
              data-testid="disconnect-user-filter"
              type="text"
              className={`input${draft.user_id ? ' pr-8' : ''}`}
              placeholder={t('admin.usage.searchUserPlaceholder')}
              onChange={event => searchUsersInput(event.target.value)}
              onFocus={() => setShowUserDropdown(true)}
            />
            {draft.user_id ? <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted"
              title={t('admin.usage.disconnectEvents.clearFilter')}
              onClick={onClearUser}
            >
              <Icon name="x" size="xs" />
            </button> : null}
          </div>
          {workspace && userOptions ? createPortal(userOptions, document.body) : userOptions}
        </div>

        <div ref={apiKeySearchRef} className="filter-field relative">
          <label className="input-label">{t('admin.usage.disconnectEvents.apiKeyName')}</label>
          <div className="relative">
            <input
              value={apiKeyKeyword}
              data-testid="disconnect-api-key-filter"
              type="text"
              className={`input${draft.api_key_id ? ' pr-8' : ''}`}
              placeholder={t('admin.usage.searchApiKeyPlaceholder')}
              onChange={event => searchAPIKeysInput(event.target.value)}
              onFocus={openAPIKeyDropdown}
            />
            {draft.api_key_id ? <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted"
              title={t('admin.usage.disconnectEvents.clearFilter')}
              onClick={onClearAPIKey}
            >
              <Icon name="x" size="xs" />
            </button> : null}
          </div>
          {workspace && apiKeyOptions ? createPortal(apiKeyOptions, document.body) : apiKeyOptions}
        </div>

        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.outcome')}</label>
          <Select
            value={draft.outcome}
            data-testid="disconnect-outcome-filter"
            ariaLabel={t('admin.usage.disconnectEvents.outcome')}
            searchable={false}
            options={outcomeOptions}
            onChange={selectDraft('outcome')}
          />
        </div>

        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.completionStatus')}</label>
          <Select
            value={draft.completion_status}
            data-testid="disconnect-completion-filter"
            ariaLabel={t('admin.usage.disconnectEvents.completionStatus')}
            searchable={false}
            options={completionOptions}
            onChange={selectDraft('completion_status')}
          />
        </div>

        <button
          type="button"
          data-testid="disconnect-advanced-toggle"
          className={`disconnect-advanced-toggle inline-flex items-center gap-1 border px-3 text-sm font-medium surface-control transition-colors ${showAdvanced
            ? 'border-primary-500/40 bg-primary-500/10 text-primary-700 dark:text-primary-300'
            : 'border-[var(--surface-edge)] surface-muted hover:surface-hover'}`}
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced(value => !value)}
        >
          <span>{showAdvanced ? t('admin.usage.fewerFilters') : t('admin.usage.moreFilters')}</span>
          {!showAdvanced && activeAdvancedCount > 0 ? <span
            data-testid="disconnect-advanced-count"
            className="rounded bg-primary-500/15 px-1.5 py-0.5 text-xs font-semibold text-primary-700 dark:text-primary-300"
          >{activeAdvancedCount}</span> : null}
          <Icon name="chevronDown" size="sm" className={showAdvanced ? 'rotate-180' : ''} />
        </button>
      </div>

      <div className="disconnect-filter-actions filter-actions">
        <button type="button" className="btn btn-secondary inline-flex items-center gap-1.5" disabled={loading} onClick={applyFilters}>
          <Icon name="refresh" size="sm" className={loading ? 'animate-spin' : ''} />
          {t('common.refresh')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={resetFilters}>{t('common.reset')}</button>
      </div>
    </div>

    <div
      style={{ display: showAdvanced ? undefined : 'none' }}
      data-testid="disconnect-advanced-panel"
      className="mt-3 space-y-3 border-t border-[var(--surface-edge)] pt-3"
    >
      <div data-testid="disconnect-advanced-attributes" className="filter-bar">
        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.requestId')}</label>
          <input
            value={draft.request_id}
            data-testid="disconnect-request-filter"
            type="text"
            className="input"
            onChange={event => updateDraft({ request_id: event.target.value.trim() })}
            onKeyDown={event => { if (event.key === 'Enter') applyFilters() }}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.sessionId')}</label>
          <input
            value={draft.session_id}
            data-testid="disconnect-session-filter"
            type="text"
            className="input"
            onChange={event => updateDraft({ session_id: event.target.value.trim() })}
            onKeyDown={event => { if (event.key === 'Enter') applyFilters() }}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.protocol')}</label>
          <input
            value={draft.protocol}
            data-testid="disconnect-protocol-filter"
            type="text"
            className="input"
            onChange={event => updateDraft({ protocol: event.target.value.trim() })}
            onKeyDown={event => { if (event.key === 'Enter') applyFilters() }}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.usageSource')}</label>
          <Select
            value={draft.usage_source}
            data-testid="disconnect-usage-source-filter"
            ariaLabel={t('admin.usage.disconnectEvents.usageSource')}
            searchable={false}
            options={usageSourceOptions}
            onChange={selectDraft('usage_source')}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.usageMissing')}</label>
          <Select
            value={draft.usage_missing}
            data-testid="disconnect-usage-missing-filter"
            ariaLabel={t('admin.usage.disconnectEvents.usageMissing')}
            searchable={false}
            options={yesNoOptions}
            onChange={selectDraft('usage_missing')}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.enforcement')}</label>
          <Select
            value={draft.enforce}
            data-testid="disconnect-enforce-filter"
            ariaLabel={t('admin.usage.disconnectEvents.enforcement')}
            searchable={false}
            options={enforceOptions}
            onChange={selectDraft('enforce')}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.usage.disconnectEvents.autoBanned')}</label>
          <Select
            value={draft.auto_banned}
            data-testid="disconnect-auto-ban-filter"
            ariaLabel={t('admin.usage.disconnectEvents.autoBanned')}
            searchable={false}
            options={yesNoOptions}
            onChange={selectDraft('auto_banned')}
          />
        </div>
      </div>

      <div data-testid="disconnect-advanced-times" className="filter-bar">
        <div className="filter-field filter-field--date">
          <label className="input-label">{t('admin.usage.disconnectEvents.acceptedFrom')}</label>
          <DateTimePicker
            aria-label={t('admin.usage.disconnectEvents.acceptedFrom')}
            value={draft.accepted_from}
            onChange={value => updateDraft({ accepted_from: value })}
            type="datetime-local"
            className="input"
          />
        </div>
        <div className="filter-field filter-field--date">
          <label className="input-label">{t('admin.usage.disconnectEvents.acceptedTo')}</label>
          <DateTimePicker
            aria-label={t('admin.usage.disconnectEvents.acceptedTo')}
            value={draft.accepted_to}
            onChange={value => updateDraft({ accepted_to: value })}
            type="datetime-local"
            className="input"
          />
        </div>
        <div className="filter-field filter-field--date">
          <label className="input-label">{t('admin.usage.disconnectEvents.finalizedFrom')}</label>
          <DateTimePicker
            aria-label={t('admin.usage.disconnectEvents.finalizedFrom')}
            value={draft.finalized_from}
            onChange={value => updateDraft({ finalized_from: value })}
            type="datetime-local"
            className="input"
          />
        </div>
        <div className="filter-field filter-field--date">
          <label className="input-label">{t('admin.usage.disconnectEvents.finalizedTo')}</label>
          <DateTimePicker
            aria-label={t('admin.usage.disconnectEvents.finalizedTo')}
            value={draft.finalized_to}
            onChange={value => updateDraft({ finalized_to: value })}
            type="datetime-local"
            className="input"
          />
        </div>
      </div>
    </div>

    {!filtersTarget ? <p className="mt-2 text-xs surface-muted">{t('admin.usage.disconnectEvents.hint')}</p> : null}
  </div>

  return <div
    className={`min-w-0 w-full${workspace ? ' workspace-body gap-0! disconnect-workspace' : ''}`}
    data-testid="client-disconnect-events-panel"
  >
    {filtersTarget ? createPortal(filtersContent, filtersTarget) : filtersContent}

    <div className={`record-table-scroll table-container min-w-0 w-full max-w-full overflow-x-auto${workspace ? ' workspace-table-viewport' : ''}`}>
      <table className="record-table record-table-cards w-full min-w-[2200px] divide-y divide-[var(--surface-edge)]">
        <thead>
          <tr>
            {headings.map(heading => <th key={heading} className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium uppercase surface-muted">{heading}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--surface-edge)]">
          {loading ? <tr>
            <td colSpan={headings.length} className="px-4 py-12 text-center text-sm surface-muted">{t('common.loading')}</td>
          </tr> : events.length === 0 ? <tr>
            <td colSpan={headings.length} className="px-4 py-12 text-center text-sm surface-muted">{t('admin.usage.disconnectEvents.empty')}</td>
          </tr> : events.map(event => <tr key={`${event.user_id}:${event.generation}:${event.request_id}`} className="hover:surface-hover">
            <td data-label={headings[0]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{formatDateTime(event.accepted_at)}</td>
            <td data-label={headings[1]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{event.finalized_at ? formatDateTime(event.finalized_at) : '-'}</td>
            <td data-label={headings[2]} data-primary className="max-w-[240px] truncate px-4 py-2.5 text-sm surface-muted" title={event.user_email || ''}>{event.user_email || '-'}</td>
            <td data-label={headings[3]} className="max-w-[220px] truncate px-4 py-2.5 text-sm surface-muted" title={event.api_key_name || ''}>{event.api_key_name || '-'}</td>
            <td data-label={headings[4]} className="max-w-[240px] px-4 py-2.5 text-sm surface-muted">
              <div className="flex items-center gap-2">
                <span className="truncate font-mono" title={event.request_id}>{event.request_id || '-'}</span>
                {event.request_id ? <button type="button" className="shrink-0 hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted" title={t('common.copy')} onClick={() => copyValue(event.request_id)}><Icon name="copy" size="xs" /></button> : null}
              </div>
            </td>
            <td data-label={headings[5]} className="max-w-[240px] px-4 py-2.5 text-sm surface-muted">
              <div className="flex items-center gap-2">
                <span className="truncate font-mono" title={event.session_id || ''}>{event.session_id || '-'}</span>
                {event.session_id ? <button type="button" className="shrink-0 hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted" title={t('common.copy')} onClick={() => copyValue(event.session_id || '')}><Icon name="copy" size="xs" /></button> : null}
              </div>
            </td>
            <td data-label={headings[6]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{event.protocol || '-'}</td>
            <td data-label={headings[7]} className="whitespace-nowrap px-4 py-2.5"><span className={`inline-flex rounded-md px-2 py-1 text-xs font-medium ${statusClass(event.completion_status)}`}>{statusLabel(event.completion_status)}</span></td>
            <td data-label={headings[8]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{outcomeLabel(event.outcome)}</td>
            <td data-label={headings[9]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{event.usage_source ? usageSourceLabel(event.usage_source) : '-'}</td>
            <td data-label={headings[10]} className={`whitespace-nowrap px-4 py-2.5 text-sm ${event.usage_missing ? 'font-medium text-red-600 dark:text-red-300' : 'surface-muted'}`}>{event.usage_missing ? t('common.yes') : t('common.no')}</td>
            <td data-label={headings[11]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{event.consecutive_after ?? '-'}</td>
            <td data-label={headings[12]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{event.threshold ?? '-'}</td>
            <td data-label={headings[13]} className="whitespace-nowrap px-4 py-2.5 text-sm surface-muted">{enforcementLabel(event.enforce)}</td>
            <td data-label={headings[14]} className="whitespace-nowrap px-4 py-2.5 text-sm">
              {event.auto_banned
                ? <span className="inline-flex rounded-md bg-red-100/[0.15] px-2 py-1 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-300">{t('admin.usage.disconnectEvents.banned')}</span>
                : <span className="surface-muted">-</span>}
            </td>
          </tr>)}
        </tbody>
      </table>
    </div>

    {pagination.total > 0 ? <Pagination
      className={workspace ? 'workspace-fixed' : undefined}
      page={pagination.page}
      total={pagination.total}
      pageSize={pagination.page_size}
      onPageChange={changePage}
      onPageSizeChange={changePageSize}
    /> : null}
  </div>
}
