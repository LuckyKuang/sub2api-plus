import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { adminAPI } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { Select, type SelectOption } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { Portal } from '@/components/common/overlay'
import { COMMON_ERROR_STATUS_CODES } from '@/utils/errorBadges'
import type { SimpleApiKey, SimpleUser } from '@/api/admin/usage'
import './usageFilters.css'

function useFixedDropdownStyle(anchor: RefObject<HTMLDivElement | null>, open: boolean) {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined)
  useEffect(() => {
    if (!open) { setStyle(undefined); return }
    const update = () => {
      const rect = anchor.current?.getBoundingClientRect()
      if (!rect) return
      const gutter = 12
      const gap = 6
      const width = Math.min(Math.max(rect.width, 240), window.innerWidth - gutter * 2)
      const below = Math.max(0, window.innerHeight - rect.bottom - gap - gutter)
      const above = Math.max(0, rect.top - gap - gutter)
      const upward = below < 160 && above > below
      setStyle({
        position: 'fixed', margin: 0, width: `${width}px`, right: 'auto',
        left: `${Math.max(gutter, Math.min(rect.left, window.innerWidth - width - gutter))}px`,
        ...(upward ? { bottom: `${window.innerHeight - rect.top + gap}px` } : { top: `${rect.bottom + gap}px` }),
        maxHeight: `${Math.min(240, upward ? above : below)}px`,
      })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [anchor, open])
  return style
}

type UsageFilterMode = 'usage' | 'errors' | 'ranking' | 'cleanup'
type Filters = Record<string, any>

interface SimpleAccount { id: number; name: string }

export interface UsageFiltersProps {
  filters: Filters
  onChange: (next: Filters, immediate?: boolean) => void
  exporting?: boolean
  startDate: string
  endDate: string
  showActions?: boolean
  modelOptions?: string[]
  mode?: UsageFilterMode
  errorView?: 'errors' | 'excluded' | 'all'
  onErrorViewChange?: (view: 'errors' | 'excluded' | 'all') => void
  onRefresh?: () => void
  onReset?: () => void
  onCleanup?: () => void
  onExport?: () => void
  afterReset?: ReactNode
  className?: string
  workspace?: boolean
}

const ADVANCED_FILTER_FIELDS: Record<UsageFilterMode, readonly string[]> = {
  usage: ['request_type', 'native_compaction_v2', 'billing_type', 'billing_mode', 'upstream_model_mismatch', 'completion_status', 'usage_source', 'group_id'],
  ranking: ['request_type', 'native_compaction_v2', 'billing_type', 'group_id'],
  errors: ['error_phase', 'error_category', 'status_code', 'group_id'],
  cleanup: ['request_type', 'billing_type', 'group_id'],
}

const errorCategoryCodes = ['auth', 'rate_limit', 'quota', 'invalid_request', 'service_unavailable', 'upstream', 'internal', 'cyber', 'security_audit']

export interface UsageFiltersHandle {
  setUserKeyword: (email: string) => void
}

/** Port of components/admin/usage/UsageFilters.vue (same DOM, classes and behaviour). */
export const UsageFilters = forwardRef<UsageFiltersHandle, UsageFiltersProps>(function UsageFilters({
  filters, onChange, exporting = false, startDate, endDate, showActions = true, modelOptions = [],
  mode = 'usage', errorView = 'errors', onErrorViewChange, onRefresh, onReset, onCleanup, onExport, afterReset, className, workspace = true,
}, ref) {
  const { t } = useTranslation()
  void startDate; void endDate
  const adminId = useAuthStore(state => state.user?.id)
  const userSearchRef = useRef<HTMLDivElement>(null)
  const apiKeySearchRef = useRef<HTMLDivElement>(null)
  const accountSearchRef = useRef<HTMLDivElement>(null)
  const [userKeyword, setUserKeyword] = useState('')
  const [userResults, setUserResults] = useState<SimpleUser[]>([])
  const [showUserDropdown, setShowUserDropdown] = useState(false)
  const [apiKeyKeyword, setApiKeyKeyword] = useState('')
  const [apiKeyResults, setApiKeyResults] = useState<SimpleApiKey[]>([])
  const [showApiKeyDropdown, setShowApiKeyDropdown] = useState(false)
  const [accountKeyword, setAccountKeyword] = useState('')
  const [accountResults, setAccountResults] = useState<SimpleAccount[]>([])
  const [showAccountDropdown, setShowAccountDropdown] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [groupOptions, setGroupOptions] = useState<SelectOption[]>([{ value: null, label: t('admin.usage.allGroups') }])
  const userTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const userSeq = useRef(0)
  const apiKeyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const accountTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  const patch = useCallback((changes: Filters) => {
    onChange({ ...filters, ...changes }, true)
  }, [filters, onChange])

  const activeAdvancedCount = useMemo(() => {
    const applied = ADVANCED_FILTER_FIELDS[mode].filter(field => {
      const value = filters[field]
      return value !== undefined && value !== null && value !== ''
    }).length
    if (mode === 'errors' && errorView !== 'errors') return applied + 1
    return applied
  }, [filters, mode, errorView])

  const modelSelectOptions = useMemo<SelectOption[]>(() => [
    { value: null, label: t('admin.usage.allModels') },
    ...modelOptions.map(model => ({ value: model, label: model })),
  ], [modelOptions, t])

  const requestTypeOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allTypes') },
    { value: 'ws_v2', label: t('usage.ws') },
    { value: 'live', label: t('usage.live') },
    { value: 'stream', label: t('usage.stream') },
    { value: 'sync', label: t('usage.sync') },
    { value: 'cyber', label: t('usage.cyber') },
  ]
  const compactionOptions: SelectOption[] = [
    { value: null, label: t('usage.allCompactionTypes') },
    { value: true, label: t('usage.compactionOnly') },
  ]
  const billingTypeOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allBillingTypes') },
    { value: 0, label: t('admin.usage.billingTypeBalance') },
    { value: 1, label: t('admin.usage.billingTypeSubscription') },
  ]
  const billingModeOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allBillingModes') },
    { value: 'token', label: t('admin.usage.billingModeToken') },
    { value: 'per_request', label: t('admin.usage.billingModePerRequest') },
    { value: 'image', label: t('admin.usage.billingModeImage') },
    { value: 'video', label: t('admin.usage.billingModeVideo') },
  ]
  const upstreamModelMismatchOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allUpstreamModelAudit') },
    { value: true, label: t('admin.usage.upstreamModelMismatchOnly') },
    { value: false, label: t('admin.usage.upstreamModelMatchedOnly') },
  ]
  const completionStatusOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allCompletionStatuses') },
    { value: 'completed', label: t('admin.usage.completionCompleted') },
    { value: 'client_disconnected', label: t('usage.clientDisconnected') },
    { value: 'incomplete', label: t('usage.incomplete') },
    { value: 'unknown', label: t('usage.unknown') },
  ]
  const usageSourceOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allUsageSources') },
    { value: 'upstream_exact', label: t('admin.usage.usageSourceExact') },
    { value: 'partial', label: t('admin.usage.usageSourcePartial') },
    { value: 'estimated', label: t('admin.usage.usageSourceEstimated') },
    { value: 'reconciled', label: t('admin.usage.usageSourceReconciled') },
    { value: 'unknown', label: t('usage.unknown') },
  ]
  const errorPhaseOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allTypes') },
    { value: 'upstream', label: t('admin.ops.errorLog.typeUpstream') },
    { value: 'account_auth', label: t('admin.ops.errorLog.typeAccountAuth') },
    { value: 'request', label: t('admin.ops.errorLog.typeRequest') },
    { value: 'auth', label: t('admin.ops.errorLog.typeAuth') },
    { value: 'routing', label: t('admin.ops.errorLog.typeRouting') },
    { value: 'internal', label: t('admin.ops.errorLog.typeInternal') },
  ]
  const errorCategoryOptions: SelectOption[] = [
    { value: null, label: t('usage.errors.allCategories') },
    ...errorCategoryCodes.map(code => ({ value: code, label: t('usage.errors.categories.' + code) })),
  ]
  const statusCodeOptions: SelectOption[] = [
    { value: null, label: t('usage.errors.allStatuses') },
    ...COMMON_ERROR_STATUS_CODES.map(code => ({ value: code, label: String(code) })),
  ]
  const errorViewOptions: SelectOption[] = [
    { value: 'errors', label: t('admin.ops.errorDetails.viewErrors') },
    { value: 'excluded', label: t('admin.ops.errorDetails.viewExcluded') },
    { value: 'all', label: t('admin.ops.errorDetails.viewAll') },
  ]

  const clearPendingUserSearch = useCallback(() => {
    if (userTimeout.current) { clearTimeout(userTimeout.current); userTimeout.current = null }
    userSeq.current += 1
  }, [])

  useImperativeHandle(ref, () => ({
    setUserKeyword: (email: string) => {
      clearPendingUserSearch()
      setUserKeyword(email)
      setUserResults([])
      setShowUserDropdown(false)
    },
  }), [clearPendingUserSearch])

  const debounceUserSearch = (keyword: string) => {
    clearPendingUserSearch()
    const query = keyword.trim()
    if (!query) { setUserResults([]); return }
    const sequence = userSeq.current
    userTimeout.current = setTimeout(async () => {
      userTimeout.current = null
      try {
        const results = await adminAPI.usage.searchUsers(query)
        if (sequence === userSeq.current) {
          const ordered = [...results].sort((a, b) => Number(a.deleted) - Number(b.deleted))
          setUserResults(adminId === undefined ? ordered : [...ordered.filter(u => u.id === adminId), ...ordered.filter(u => u.id !== adminId)])
        }
      } catch {
        if (sequence === userSeq.current) setUserResults([])
      }
    }, 300)
  }

  const debounceApiKeySearch = (keyword: string) => {
    if (apiKeyTimeout.current) clearTimeout(apiKeyTimeout.current)
    apiKeyTimeout.current = setTimeout(async () => {
      try { setApiKeyResults(await adminAPI.usage.searchApiKeys(filters.user_id, keyword || '')) }
      catch { setApiKeyResults([]) }
    }, 300)
  }

  const clearApiKey = () => {
    setApiKeyKeyword(''); setApiKeyResults([]); setShowApiKeyDropdown(false)
  }

  const selectUser = async (user: SimpleUser) => {
    clearPendingUserSearch()
    setUserKeyword(user.email)
    setShowUserDropdown(false)
    clearApiKey()
    try { setApiKeyResults(await adminAPI.usage.searchApiKeys(user.id, '')) } catch { setApiKeyResults([]) }
    patch({ user_id: user.id, api_key_id: undefined })
  }
  const clearUser = () => {
    clearPendingUserSearch()
    setUserKeyword(''); setUserResults([]); setShowUserDropdown(false)
    clearApiKey()
    patch({ user_id: undefined, api_key_id: undefined })
  }
  const selectApiKey = (key: SimpleApiKey) => {
    setApiKeyKeyword(key.name || String(key.id)); setShowApiKeyDropdown(false)
    patch({ api_key_id: key.id })
  }
  const onClearApiKey = () => { clearApiKey(); patch({ api_key_id: undefined }) }

  const debounceAccountSearch = (keyword: string) => {
    if (accountTimeout.current) clearTimeout(accountTimeout.current)
    accountTimeout.current = setTimeout(async () => {
      if (!keyword) { setAccountResults([]); return }
      try {
        const res = await adminAPI.accounts.list(1, 20, { search: keyword })
        setAccountResults(res.items.map(account => ({ id: account.id, name: account.name })))
      } catch { setAccountResults([]) }
    }, 300)
  }
  const selectAccount = (account: SimpleAccount) => {
    setAccountKeyword(account.name); setShowAccountDropdown(false)
    patch({ account_id: account.id })
  }
  const clearAccount = () => {
    setAccountKeyword(''); setAccountResults([]); setShowAccountDropdown(false)
    patch({ account_id: undefined })
  }

  const onApiKeyFocus = () => {
    setShowApiKeyDropdown(true)
    if (apiKeyResults.length === 0) debounceApiKeySearch(apiKeyKeyword)
  }

  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (target instanceof Element && target.closest('[data-testid="usage-user-options"], [data-testid="usage-api-key-options"], [data-testid="usage-account-options"]')) return
      if (!(userSearchRef.current?.contains(target))) setShowUserDropdown(false)
      if (!(apiKeySearchRef.current?.contains(target))) setShowApiKeyDropdown(false)
      if (!(accountSearchRef.current?.contains(target))) setShowAccountDropdown(false)
    }
    document.addEventListener('click', onDocumentClick)
    return () => { document.removeEventListener('click', onDocumentClick); clearPendingUserSearch() }
  }, [clearPendingUserSearch])
  const userDropdownStyle = useFixedDropdownStyle(userSearchRef, workspace && showUserDropdown)
  const apiKeyDropdownStyle = useFixedDropdownStyle(apiKeySearchRef, workspace && showApiKeyDropdown)
  const accountDropdownStyle = useFixedDropdownStyle(accountSearchRef, workspace && showAccountDropdown)

  useEffect(() => {
    void adminAPI.groups.list(1, 1000).then(res => {
      setGroupOptions([{ value: null, label: t('admin.usage.allGroups') }, ...res.items.map(group => ({ value: group.id, label: group.name }))])
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const userId = filters.user_id
    if (!userId) return
    let current = true
    const sequence = ++userSeq.current
    setUserKeyword(current => current || String(userId))
    void adminAPI.users.getById(userId, true).then(user => {
      if (current && sequence === userSeq.current) setUserKeyword(user.email || String(userId))
    }).catch(() => {})
    return () => { current = false; userSeq.current += 1 }
  }, [filters.user_id])
  useEffect(() => { if (!filters.api_key_id) { setApiKeyKeyword(''); setApiKeyResults([]) } }, [filters.api_key_id])
  useEffect(() => { if (!filters.account_id) { setAccountKeyword(''); setAccountResults([]) } }, [filters.account_id])

  const selectField = (key: string) => (value: unknown) => patch({ [key]: value === null ? undefined : value })

  const userOptions = showUserDropdown && (userResults.length > 0 || userKeyword) ? <div
    className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border shadow-lg surface-panel"
    style={workspace ? userDropdownStyle : undefined}
    data-testid="usage-user-options" onClick={event => event.stopPropagation()}>
    {userResults.map(user => <button key={user.id} type="button" onClick={() => void selectUser(user)}
      className="w-full px-4 py-2 text-left hover:surface-hover surface-control">
      <span>{user.email}{user.deleted ? <span className="ml-1 text-xs surface-muted">（{t('admin.usage.userDeletedBadge')}）</span> : null}</span>
      <span className="ml-2 text-xs surface-muted">#{user.id}</span>
    </button>)}
  </div> : null
  const apiKeyOptions = showApiKeyDropdown && apiKeyResults.length > 0 ? <div
    className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border shadow-lg surface-panel"
    style={workspace ? apiKeyDropdownStyle : undefined}
    data-testid="usage-api-key-options" onClick={event => event.stopPropagation()}>
    {apiKeyResults.map(key => <button key={key.id} type="button" onClick={() => selectApiKey(key)}
      className="w-full px-4 py-2 text-left hover:surface-hover surface-control">
      <span className="truncate">{key.name || `#${key.id}`}</span>
      <span className="ml-2 text-xs surface-muted">#{key.id}</span>
    </button>)}
  </div> : null
  const accountOptions = showAccountDropdown && (accountResults.length > 0 || accountKeyword) ? <div
    className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border shadow-lg surface-panel"
    style={workspace ? accountDropdownStyle : undefined}
    data-testid="usage-account-options" onClick={event => event.stopPropagation()}>
    {accountResults.map(account => <button key={account.id} type="button" onClick={() => selectAccount(account)}
      className="w-full px-4 py-2 text-left hover:surface-hover surface-control">
      <span className="truncate">{account.name}</span>
      <span className="ml-2 text-xs surface-muted">#{account.id}</span>
    </button>)}
  </div> : null

  return <div className={[workspace ? 'usage-workspace-filters' : '', className].filter(Boolean).join(' ')}>
    <div className="usage-filter-layout filter-bar">
      <div className="usage-filter-fields filter-bar--inline">
        <div ref={userSearchRef} className="usage-filter-dropdown filter-field relative">
          <label className="input-label">{t('admin.usage.userFilter')}</label>
          <div className="relative">
            <input value={userKeyword} type="text" className={'input' + (filters.user_id ? ' pr-8' : '')}
              placeholder={t('admin.usage.searchUserPlaceholder')}
              onChange={event => { const value = event.target.value; setUserKeyword(value); debounceUserSearch(value) }}
              onFocus={() => setShowUserDropdown(true)} />
            {filters.user_id ? <button type="button" onClick={clearUser}
              className="absolute right-2 top-1/2 -translate-y-1/2 surface-control surface-muted" aria-label="Clear user filter">✕</button> : null}
          </div>
          {workspace && userOptions ? <Portal>{userOptions}</Portal> : userOptions}
        </div>

        <div ref={apiKeySearchRef} className="usage-filter-dropdown filter-field relative">
          <label className="input-label">{t('usage.apiKeyFilter')}</label>
          <div className="relative">
            <input value={apiKeyKeyword} type="text" className={'input' + (filters.api_key_id ? ' pr-8' : '')}
              placeholder={t('admin.usage.searchApiKeyPlaceholder')}
              onChange={event => { const value = event.target.value; setApiKeyKeyword(value); debounceApiKeySearch(value) }}
              onFocus={onApiKeyFocus} />
            {filters.api_key_id ? <button type="button" onClick={onClearApiKey}
              className="absolute right-2 top-1/2 -translate-y-1/2 surface-control surface-muted" aria-label="Clear API key filter">✕</button> : null}
          </div>
          {workspace && apiKeyOptions ? <Portal>{apiKeyOptions}</Portal> : apiKeyOptions}
        </div>

        <div className="filter-field">
          <label className="input-label">{t('usage.model')}</label>
          <Select value={filters.model} placeholder={t('common.selectOption')} options={modelSelectOptions} searchable ariaLabel={t('usage.model')}
            onChange={selectField('model') as (value: any) => void} />
        </div>

        <div ref={accountSearchRef} className="usage-filter-dropdown filter-field relative">
          <label className="input-label">{t('admin.usage.account')}</label>
          <div className="relative">
            <input value={accountKeyword} type="text" className={'input' + (filters.account_id ? ' pr-8' : '')}
              placeholder={t('admin.usage.searchAccountPlaceholder')}
              onChange={event => { const value = event.target.value; setAccountKeyword(value); debounceAccountSearch(value) }}
              onFocus={() => setShowAccountDropdown(true)} />
            {filters.account_id ? <button type="button" onClick={clearAccount}
              className="absolute right-2 top-1/2 -translate-y-1/2 surface-control surface-muted" aria-label="Clear account filter">✕</button> : null}
          </div>
          {workspace && accountOptions ? <Portal>{accountOptions}</Portal> : accountOptions}
        </div>

        <button type="button"
          className={'usage-filter-more inline-flex items-center gap-1 border px-3 text-sm font-medium surface-control transition-colors ' +
            (showAdvanced ? 'border-primary-500/40 bg-primary-500/10 text-primary-700 dark:text-primary-300'
              : 'border-[var(--surface-edge)] surface-muted hover:surface-hover')}
          aria-expanded={showAdvanced} onClick={() => setShowAdvanced(value => !value)}>
          <span>{showAdvanced ? t('admin.usage.fewerFilters') : t('admin.usage.moreFilters')}</span>
          {!showAdvanced && activeAdvancedCount > 0 ? <span
            className="usage-filter-more-badge rounded bg-primary-500/15 px-1.5 py-0.5 text-xs font-semibold text-primary-700 dark:text-primary-300"
            data-testid="usage-advanced-filter-count">{activeAdvancedCount}</span> : null}
          <Icon name="chevronDown" size="sm" className={showAdvanced ? 'rotate-180' : ''} />
        </button>
      </div>

      {showActions ? <div className="usage-filter-actions filter-actions">
        <button type="button" onClick={onRefresh} className="btn btn-secondary">{t('common.refresh')}</button>
        <button type="button" onClick={onReset} className="btn btn-secondary">{t('common.reset')}</button>
        {afterReset}
        {mode === 'usage' ? <>
          <button type="button" onClick={onCleanup} className="btn btn-danger">{t('admin.usage.cleanup.button')}</button>
          <button type="button" onClick={onExport} disabled={exporting} className="btn btn-primary">{t('usage.exportExcel')}</button>
        </> : null}
      </div> : null}
    </div>

    <div style={{ display: showAdvanced ? undefined : 'none' }} data-testid="usage-advanced-filters"
      className="usage-filter-advanced filter-bar mt-3 border-t border-[var(--surface-edge)] pt-3">
      {mode !== 'errors' ? <>
        <div className="filter-field"><label className="input-label">{t('usage.type')}</label>
          <Select value={filters.request_type} placeholder={t('common.selectOption')} options={requestTypeOptions} ariaLabel={t('usage.type')} onChange={selectField('request_type') as (value: any) => void} /></div>
        {mode !== 'cleanup' ? <div className="filter-field"><label className="input-label">{t('usage.compactionFilter')}</label>
          <Select value={filters.native_compaction_v2} placeholder={t('common.selectOption')} options={compactionOptions} ariaLabel={t('usage.compactionFilter')} onChange={selectField('native_compaction_v2') as (value: any) => void} /></div> : null}
        <div className="filter-field"><label className="input-label">{t('admin.usage.billingType')}</label>
          <Select value={filters.billing_type} placeholder={t('common.selectOption')} options={billingTypeOptions} ariaLabel={t('admin.usage.billingType')} onChange={selectField('billing_type') as (value: any) => void} /></div>
      </> : null}
      {mode === 'usage' ? <>
        <div className="filter-field"><label className="input-label">{t('admin.usage.billingMode')}</label>
          <Select value={filters.billing_mode} placeholder={t('common.selectOption')} options={billingModeOptions} ariaLabel={t('admin.usage.billingMode')} onChange={selectField('billing_mode') as (value: any) => void} /></div>
        <div className="filter-field"><label className="input-label">{t('admin.usage.upstreamModelAudit')}</label>
          <Select value={filters.upstream_model_mismatch} placeholder={t('common.selectOption')} options={upstreamModelMismatchOptions} ariaLabel={t('admin.usage.upstreamModelAudit')} onChange={selectField('upstream_model_mismatch') as (value: any) => void} /></div>
        <div className="filter-field"><label className="input-label">{t('admin.usage.completionStatus')}</label>
          <Select value={filters.completion_status} placeholder={t('common.selectOption')} options={completionStatusOptions} ariaLabel={t('admin.usage.completionStatus')} onChange={selectField('completion_status') as (value: any) => void} /></div>
        <div className="filter-field"><label className="input-label">{t('admin.usage.usageSource')}</label>
          <Select value={filters.usage_source} placeholder={t('common.selectOption')} options={usageSourceOptions} ariaLabel={t('admin.usage.usageSource')} onChange={selectField('usage_source') as (value: any) => void} /></div>
      </> : null}
      {mode === 'errors' ? <>
        <div className="filter-field"><label className="input-label">{t('admin.ops.errorDetails.view')}</label>
          <Select value={errorView} options={errorViewOptions} ariaLabel={t('admin.ops.errorDetails.view')}
            onChange={value => { if (value === 'errors' || value === 'excluded' || value === 'all') onErrorViewChange?.(value) }} /></div>
        <div className="filter-field"><label className="input-label">{t('admin.ops.errorLog.type')}</label>
          <Select value={filters.error_phase} placeholder={t('common.selectOption')} options={errorPhaseOptions} ariaLabel={t('admin.ops.errorLog.type')} onChange={selectField('error_phase') as (value: any) => void} /></div>
        <div className="filter-field"><label className="input-label">{t('usage.errors.category')}</label>
          <Select value={filters.error_category} placeholder={t('common.selectOption')} options={errorCategoryOptions} ariaLabel={t('usage.errors.category')} onChange={selectField('error_category') as (value: any) => void} /></div>
        <div className="filter-field"><label className="input-label">{t('admin.ops.errorLog.status')}</label>
          <Select value={filters.status_code} placeholder={t('common.selectOption')} options={statusCodeOptions} ariaLabel={t('admin.ops.errorLog.status')} onChange={selectField('status_code') as (value: any) => void} /></div>
      </> : null}
      <div className="filter-field"><label className="input-label">{t('admin.usage.group')}</label>
        <Select value={filters.group_id} placeholder={t('common.selectOption')} options={groupOptions} searchable ariaLabel={t('admin.usage.group')} onChange={selectField('group_id') as (value: any) => void} /></div>
    </div>
  </div>
})

export default UsageFilters
