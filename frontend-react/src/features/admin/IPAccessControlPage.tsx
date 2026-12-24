import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import ipAPI, {
  type IPAccessControlSettings,
  type IPAccessRule,
  type IPAccessRuleKind,
  type IPAccessRuleStatus,
  type IPLoginFailureState,
  type TrustedProxyStatus,
} from '@/api/admin/ipAccessControl'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { Pagination } from '@/components/common/Pagination'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import { Toggle } from '@/components/common/Toggle'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { isStepUpBlocked, isStepUpCancelled, stepUpMarker, useStepUp } from '@/features/admin-advanced/stepUp'
import './ipAccessControl.css'

type Tab = 'protection' | 'failures' | 'rules'
type RuleKindCreate = Extract<IPAccessRuleKind, 'manual_block' | 'allow'>
const deployGuideModes = ['binary', 'docker', 'standalone'] as const

export default function IPAccessControlPage() {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const featureEnabled = useAppStore(state => state.cachedPublicSettings?.global_ip_access_control_enabled === true)
  const stepUp = useStepUp()
  const showSuccess = (message: string) => showToast('success', message)
  const showError = (message: string) => showToast('error', message)

  const [activeTab, setActiveTab] = useState<Tab>('protection')
  const workspaceTabs = useMemo(() => [
    { value: 'protection' as const, label: t('workspace.protectionAndProxy'), panelId: 'ip-panel-protection' },
    { value: 'failures' as const, label: t('workspace.loginFailures'), panelId: 'ip-panel-failures' },
    { value: 'rules' as const, label: t('workspace.rules'), panelId: 'ip-panel-rules' },
  ], [t])

  const [showDeployGuide, setShowDeployGuide] = useState(false)
  const [deployGuideMode, setDeployGuideMode] = useState<(typeof deployGuideModes)[number]>('binary')
  const [proxyStatus, setProxyStatus] = useState<TrustedProxyStatus | null>(null)
  const [proxyStatusLoading, setProxyStatusLoading] = useState(true)
  const [settings, setSettings] = useState<IPAccessControlSettings>({ enforcement_enabled: false, login_failure_auto_block_enabled: false, login_failure_threshold: 8, login_failure_window_minutes: 15, login_failure_block_minutes: 1440 })
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [settingsSaving, setSettingsSaving] = useState(false)

  const [failureStatesLoading, setFailureStatesLoading] = useState(false)
  const [failureStates, setFailureStates] = useState<IPLoginFailureState[]>([])
  const [failureStatesUpdatedAt, setFailureStatesUpdatedAt] = useState<Date | null>(null)
  const [failureStatesUnavailable, setFailureStatesUnavailable] = useState(false)
  const [failureTotal, setFailureTotal] = useState(0)
  const [failurePage, setFailurePage] = useState(1)
  const [failurePageSize, setFailurePageSize] = useState(20)
  const [failureQuery, setFailureQuery] = useState('')
  const failureStatesRequestSequence = useRef(0)

  const [rulesLoading, setRulesLoading] = useState(false)
  const [rules, setRules] = useState<IPAccessRule[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [ruleQuery, setRuleQuery] = useState('')
  const [ruleStatus, setRuleStatus] = useState<'' | IPAccessRuleStatus>('active')
  const rulesRequestSequence = useRef(0)

  const [createVisible, setCreateVisible] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createForm, setCreateForm] = useState<{ ip_or_cidr: string; rule_kind: RuleKindCreate; reason: string; expires_at: string }>({ ip_or_cidr: '', rule_kind: 'manual_block', reason: '', expires_at: '' })
  const [releaseTarget, setReleaseTarget] = useState<IPAccessRule | null>(null)
  const [releaseSubmitting, setReleaseSubmitting] = useState(false)
  const [resetCounterTarget, setResetCounterTarget] = useState<string | null>(null)
  const [resetCounterSubmitting, setResetCounterSubmitting] = useState(false)
  const [manualBlockTarget, setManualBlockTarget] = useState<IPLoginFailureState | null>(null)
  const [manualBlockSubmitting, setManualBlockSubmitting] = useState(false)
  const rulesSection = useRef<HTMLElement | null>(null)

  const trustedProxies = Array.isArray(proxyStatus?.trusted_proxies) ? proxyStatus!.trusted_proxies : []
  const forwardedHeaders = Array.isArray(proxyStatus?.forwarded_headers) ? proxyStatus!.forwarded_headers : []
  const automaticBlockingReady = proxyStatus?.automatic_blocking_ready === true
  const manualBlockingReady = proxyStatus?.manual_blocking_ready === true
  const releaseIsAllow = releaseTarget?.rule_kind === 'allow'

  const reportSensitiveError = useCallback((error: unknown) => {
    if (isStepUpCancelled(error)) return
    if (isStepUpBlocked(error)) {
      showError(stepUpMarker(error) === 'STEP_UP_ADMIN_API_KEY_FORBIDDEN' ? t('stepUp.adminApiKeyForbidden') : t('stepUp.notEnabled'))
      return
    }
    showError(extractApiErrorMessage(error, t('common.error')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true)
    try {
      setSettings(await ipAPI.getSettings())
    } catch (error) {
      showError(extractApiErrorMessage(error, t('common.error')))
    } finally { setSettingsLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])

  const loadProxyStatus = useCallback(async () => {
    setProxyStatusLoading(true)
    try { setProxyStatus(await ipAPI.getTrustedProxyStatus()) }
    catch (error) { showError(extractApiErrorMessage(error, t('common.error'))) }
    finally { setProxyStatusLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])

  const loadFailureStates = useCallback(async (pageOverride?: number, sizeOverride?: number, queryOverride?: string) => {
    const requestSequence = ++failureStatesRequestSequence.current
    const requestedPage = pageOverride ?? failurePage
    const requestedSize = sizeOverride ?? failurePageSize
    const requestedQuery = queryOverride ?? failureQuery
    setFailureStatesLoading(true)
    try {
      let result = await ipAPI.listFailureStates({ page: requestedPage, page_size: requestedSize, query: requestedQuery || undefined })
      if (requestSequence !== failureStatesRequestSequence.current) return
      const lastPage = Math.max(1, Math.ceil(result.total / requestedSize))
      if (requestedPage > lastPage) {
        setFailurePage(lastPage)
        result = await ipAPI.listFailureStates({ page: lastPage, page_size: requestedSize, query: requestedQuery || undefined })
        if (requestSequence !== failureStatesRequestSequence.current) return
      }
      setFailureStates(result.items)
      setFailureTotal(result.total)
      setFailureStatesUpdatedAt(new Date())
      setFailureStatesUnavailable(false)
    } catch (error) {
      if (requestSequence !== failureStatesRequestSequence.current) return
      setFailureStatesUnavailable(true)
      showError(extractApiErrorMessage(error, t('common.error')))
    } finally {
      if (requestSequence === failureStatesRequestSequence.current) setFailureStatesLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failurePage, failurePageSize, failureQuery, t])

  const loadRules = useCallback(async (pageOverride?: number, sizeOverride?: number, queryOverride?: string, statusOverride?: '' | IPAccessRuleStatus) => {
    const requestSequence = ++rulesRequestSequence.current
    const requestedPage = pageOverride ?? page
    const requestedSize = sizeOverride ?? pageSize
    const requestedQuery = queryOverride ?? ruleQuery
    const requestedStatus = statusOverride ?? ruleStatus
    setRulesLoading(true)
    try {
      let result = await ipAPI.listRules({ page: requestedPage, page_size: requestedSize, query: requestedQuery || undefined, status: requestedStatus || undefined })
      if (requestSequence !== rulesRequestSequence.current) return
      const lastPage = Math.max(1, Math.ceil(result.total / requestedSize))
      if (requestedPage > lastPage) {
        setPage(lastPage)
        result = await ipAPI.listRules({ page: lastPage, page_size: requestedSize, query: requestedQuery || undefined, status: requestedStatus || undefined })
        if (requestSequence !== rulesRequestSequence.current) return
      }
      setRules(result.items)
      setTotal(result.total)
    } catch (error) {
      if (requestSequence !== rulesRequestSequence.current) return
      showError(extractApiErrorMessage(error, t('common.error')))
    } finally {
      if (requestSequence === rulesRequestSequence.current) setRulesLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, ruleQuery, ruleStatus, t])

  useEffect(() => {
    void loadProxyStatus()
    void loadSettings()
    void loadFailureStates(1, 20, '')
    void loadRules(1, 20, '', 'active')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const formatTimestamp = (value?: string) => value ? new Date(value).toLocaleString() : '—'
  const formatExpiryTime = (value?: string) => value ? new Date(value).toLocaleString() : t('admin.ipAccessControl.rules.never')
  const formatLastSeenTime = (value?: string) => value ? new Date(value).toLocaleString() : t('admin.ipAccessControl.rules.lastSeenNever')

  const statusLabel = (rule: IPAccessRule) => {
    if (rule.status === 'active') return t('admin.ipAccessControl.rules.statusActive')
    if (rule.status === 'released') return t(rule.rule_kind === 'allow' ? 'admin.ipAccessControl.rules.statusRemoved' : 'admin.ipAccessControl.rules.statusReleased')
    return t('admin.ipAccessControl.rules.statusExpired')
  }
  const kindLabel = (value: IPAccessRuleKind) => value === 'allow' ? t('admin.ipAccessControl.rules.allow') : value === 'auto_block' ? t('admin.ipAccessControl.rules.autoBlock') : t('admin.ipAccessControl.rules.manualBlock')
  const statusClass = (value: IPAccessRuleStatus) => value === 'active' ? 'rounded-md bg-emerald-100/[0.15] px-2 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : 'rounded-md border border-[var(--surface-edge)] px-2 py-1 text-xs font-medium surface-muted'
  const kindClass = (value: IPAccessRuleKind) => value === 'allow' ? 'rounded-md bg-sky-100/[0.15] px-2 py-1 text-xs font-medium text-sky-700 dark:bg-sky-950/50 dark:text-sky-300' : value === 'auto_block' ? 'rounded-md bg-amber-100/[0.15] px-2 py-1 text-xs font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'rounded-md bg-rose-100/[0.15] px-2 py-1 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'

  const failureBlockStatusLabel = (state: IPLoginFailureState) => {
    if (state.effectively_blocked) return t('admin.ipAccessControl.failureStates.blocked')
    if (state.emergency_allowlisted) return t('admin.ipAccessControl.failureStates.emergencyAllowlisted')
    if (state.suppressed_by_allow_rule) return t('admin.ipAccessControl.failureStates.suppressedByAllow')
    if (state.active_block_rule && !state.runtime_enforcement_enabled) return t('admin.ipAccessControl.failureStates.ruleNotEnforced')
    if (state.active_block_rule) return t('admin.ipAccessControl.failureStates.ruleActive')
    return t('admin.ipAccessControl.failureStates.observing', { count: state.failure_count, threshold: state.failure_threshold })
  }
  const failureBlockStatusClass = (state: IPLoginFailureState) => {
    if (state.effectively_blocked) return 'rounded-md bg-rose-100/[0.15] px-2 py-1 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
    if (state.emergency_allowlisted) return 'rounded-md bg-violet-100/[0.15] px-2 py-1 text-xs font-medium text-violet-700 dark:bg-violet-950/50 dark:text-violet-300'
    if (state.suppressed_by_allow_rule) return 'rounded-md bg-sky-100/[0.15] px-2 py-1 text-xs font-medium text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
    if (state.active_block_rule) return 'rounded-md bg-amber-100/[0.15] px-2 py-1 text-xs font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
    return 'rounded-md border border-[var(--surface-edge)] px-2 py-1 text-xs font-medium surface-muted'
  }
  const manualBlockDisabledReason = (state: IPLoginFailureState): string => {
    if (failureStatesUnavailable) return t('admin.ipAccessControl.failureStates.manualBlockDisabledStale')
    if (state.emergency_allowlisted) return t('admin.ipAccessControl.failureStates.manualBlockDisabledEmergencyAllow')
    if (state.suppressed_by_allow_rule) return t('admin.ipAccessControl.failureStates.manualBlockDisabledAllow')
    if (state.active_block_rule || state.effectively_blocked) return t('admin.ipAccessControl.failureStates.manualBlockDisabledAlreadyBlocked')
    if (!state.runtime_enforcement_enabled) return t('admin.ipAccessControl.failureStates.manualBlockDisabledEnforcement')
    if (!manualBlockingReady) return t('admin.ipAccessControl.failureStates.manualBlockDisabledIdentity')
    if (settingsSaving || failureStatesLoading || manualBlockSubmitting) return t('admin.ipAccessControl.failureStates.manualBlockDisabledBusy')
    return ''
  }
  const canManuallyBlockFailureState = (state: IPLoginFailureState) => manualBlockDisabledReason(state) === ''

  const saveSettings = async () => {
    setSettingsSaving(true)
    try {
      const next = { ...settings }
      if (!next.enforcement_enabled) next.login_failure_auto_block_enabled = false
      const saved = await stepUp.run(() => ipAPI.updateSettings(next))
      setSettings(saved)
      await loadFailureStates()
      showSuccess(t('common.saved'))
    } catch (error) {
      reportSensitiveError(error)
      await Promise.all([loadSettings(), loadProxyStatus()])
    } finally { setSettingsSaving(false) }
  }

  const searchFailureStates = () => {
    setFailurePage(1)
    void loadFailureStates(1, failurePageSize, failureQuery)
  }
  const refreshFailureStates = () => { if (!failureStatesLoading) void loadFailureStates() }
  const changeFailurePage = (value: number) => { setFailurePage(value); void loadFailureStates(value, failurePageSize, failureQuery) }
  const changeFailurePageSize = (value: number) => { setFailurePageSize(value); setFailurePage(1); void loadFailureStates(1, value, failureQuery) }

  const search = () => { setPage(1); void loadRules(1, pageSize, ruleQuery, ruleStatus) }
  const changePage = (value: number) => { setPage(value); void loadRules(value, pageSize, ruleQuery, ruleStatus) }
  const changePageSize = (value: number) => { setPageSize(value); setPage(1); void loadRules(1, value, ruleQuery, ruleStatus) }

  const openCreateDialog = () => {
    setCreateForm({ ip_or_cidr: '', rule_kind: manualBlockingReady ? 'manual_block' : 'allow', reason: '', expires_at: '' })
    setCreateVisible(true)
  }
  const createRule = async () => {
    setCreating(true)
    try {
      await stepUp.run(() => ipAPI.createRule({
        ip_or_cidr: createForm.ip_or_cidr,
        rule_kind: createForm.rule_kind,
        reason: createForm.reason || undefined,
        expires_at: createForm.expires_at ? new Date(createForm.expires_at).toISOString() : undefined,
      }))
      setCreateVisible(false)
      await Promise.all([loadRules(), loadFailureStates()])
      showSuccess(t('common.saved'))
    } catch (error) {
      reportSensitiveError(error)
    } finally { setCreating(false) }
  }
  const releaseAndReset = async () => {
    const rule = releaseTarget
    if (!rule || releaseSubmitting) return
    setReleaseSubmitting(true)
    try {
      await stepUp.run(() => ipAPI.releaseRuleAndReset(rule.id))
      setReleaseTarget(null)
      await Promise.all([loadRules(), loadFailureStates()])
      showSuccess(t('common.saved'))
    } catch (error) {
      if (isStepUpCancelled(error)) setReleaseTarget(null)
      reportSensitiveError(error)
    } finally { setReleaseSubmitting(false) }
  }
  const resetCounter = async () => {
    const ip = resetCounterTarget
    if (!ip || resetCounterSubmitting) return
    setResetCounterSubmitting(true)
    try {
      await stepUp.run(() => ipAPI.resetFailureState(ip))
      setResetCounterTarget(null)
      showSuccess(t('admin.ipAccessControl.failureStates.resetSuccess'))
      await Promise.all([loadFailureStates(), loadRules()])
    } catch (error) {
      if (isStepUpCancelled(error)) setResetCounterTarget(null)
      reportSensitiveError(error)
    } finally { setResetCounterSubmitting(false) }
  }
  const confirmManualBlock = (state: IPLoginFailureState) => {
    if (!canManuallyBlockFailureState(state)) return
    const currentState = failureStates.find(item => item.normalized_ip === state.normalized_ip)
    if (!currentState) { showError(t('admin.ipAccessControl.failureStates.manualBlockDisabledStale')); return }
    if (canManuallyBlockFailureState(currentState)) setManualBlockTarget(currentState)
  }
  const cancelManualBlock = () => { if (!manualBlockSubmitting) setManualBlockTarget(null) }
  const manualBlockFailureState = async () => {
    const target = manualBlockTarget
    if (!target || manualBlockSubmitting) return
    const currentState = failureStates.find(state => state.normalized_ip === target.normalized_ip)
    if (!currentState) {
      setManualBlockTarget(null)
      showError(t('admin.ipAccessControl.failureStates.manualBlockDisabledStale'))
      return
    }
    if (!canManuallyBlockFailureState(currentState)) {
      setManualBlockTarget(null)
      showError(manualBlockDisabledReason(currentState))
      return
    }
    setManualBlockSubmitting(true)
    try {
      const result = await stepUp.run(() => ipAPI.blockFailureState({ ip: target.normalized_ip }))
      setManualBlockTarget(null)
      showSuccess(t(result.already_blocked ? 'admin.ipAccessControl.failureStates.alreadyBlocked' : 'admin.ipAccessControl.failureStates.manualBlockSuccess'))
      await Promise.all([loadFailureStates(), loadRules()])
    } catch (error) {
      setManualBlockTarget(null)
      reportSensitiveError(error)
      if (!isStepUpCancelled(error)) await Promise.all([loadFailureStates(), loadRules()])
    } finally { setManualBlockSubmitting(false) }
  }
  const focusRulesForFailureState = async (state: IPLoginFailureState, showAllActive = false) => {
    setActiveTab('rules')
    const nextQuery = showAllActive ? '' : (state.block_rule_ip_or_cidr || state.normalized_ip)
    setRuleStatus('active')
    setRuleQuery(nextQuery)
    setPage(1)
    await loadRules(1, pageSize, nextQuery, 'active')
    window.setTimeout(() => rulesSection.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 0)
  }

  const failureStateColumns: DataColumn<IPLoginFailureState>[] = [
    { key: 'normalized_ip', label: t('admin.ipAccessControl.failureStates.ip'), render: row => <span className="font-mono text-sm">{row.normalized_ip}</span> },
    { key: 'failure_count', label: t('admin.ipAccessControl.failureStates.failureCount'), render: row => <span className="font-medium tabular-nums text-gray-900 dark:text-white">{row.failure_count} / {row.failure_threshold}</span> },
    { key: 'window_started_at', label: t('admin.ipAccessControl.failureStates.windowStartedAt'), render: row => <span className="whitespace-nowrap text-sm tabular-nums surface-muted">{formatTimestamp(row.window_started_at)}</span> },
    { key: 'last_failed_at', label: t('admin.ipAccessControl.failureStates.lastFailedAt'), render: row => <span className="whitespace-nowrap text-sm tabular-nums surface-muted">{formatTimestamp(row.last_failed_at)}</span> },
    { key: 'window_expires_at', label: t('admin.ipAccessControl.failureStates.windowExpiresAt'), render: row => <span className="whitespace-nowrap text-sm tabular-nums surface-muted">{formatTimestamp(row.window_expires_at)}</span> },
    { key: 'effectively_blocked', label: t('admin.ipAccessControl.failureStates.blockStatus'), render: row => <span className={failureBlockStatusClass(row)}>{failureBlockStatusLabel(row)}</span> },
    { key: 'actions', label: t('common.actions'), render: row => <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setResetCounterTarget(row.normalized_ip)}>{t('admin.ipAccessControl.failureStates.resetCounter')}</button>
      {row.emergency_allowlisted ? <button type="button" className="btn btn-secondary btn-sm" disabled title={t('admin.ipAccessControl.failureStates.manualBlockDisabledEmergencyAllow')}>{t('admin.ipAccessControl.failureStates.emergencyAllowActive')}</button>
        : row.suppressed_by_allow_rule ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => void focusRulesForFailureState(row, true)}>{t('admin.ipAccessControl.failureStates.handleAllow')}</button>
          : row.active_block_rule ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => void focusRulesForFailureState(row)}>{t('admin.ipAccessControl.failureStates.viewRule')}</button>
            : <button type="button" className="btn btn-danger btn-sm" disabled={!canManuallyBlockFailureState(row)} title={manualBlockDisabledReason(row)} onClick={() => confirmManualBlock(row)}>{t('admin.ipAccessControl.failureStates.manualBlock')}</button>}
    </div> },
  ]

  const columns: DataColumn<IPAccessRule>[] = [
    { key: 'ip_or_cidr', label: t('admin.ipAccessControl.rules.ip'), render: row => <span className="font-mono text-sm">{row.ip_or_cidr}</span> },
    { key: 'rule_kind', label: t('admin.ipAccessControl.rules.type'), render: row => <span className={kindClass(row.rule_kind)}>{kindLabel(row.rule_kind)}</span> },
    { key: 'status', label: t('common.status'), render: row => <span className={statusClass(row.status)}>{statusLabel(row)}</span> },
    { key: 'failure_count', label: t('admin.ipAccessControl.rules.failureCount'), render: row => <span className="tabular-nums">{row.failure_count || '—'}</span> },
    { key: 'hit_count', label: t('admin.ipAccessControl.rules.hitCount'), render: row => <span className="tabular-nums">{row.hit_count ?? 0}</span> },
    { key: 'last_seen_at', label: t('admin.ipAccessControl.rules.lastSeenAt'), render: row => <span className="whitespace-nowrap text-sm tabular-nums surface-muted">{formatLastSeenTime(row.last_seen_at)}</span> },
    { key: 'expires_at', label: t('admin.ipAccessControl.rules.expiresAt'), render: row => <span className="whitespace-nowrap text-sm tabular-nums surface-muted">{formatExpiryTime(row.expires_at)}</span> },
    { key: 'actions', label: t('common.actions'), render: row => <div className="flex flex-wrap items-center gap-2">
      {row.status === 'active' && !row.ip_or_cidr.includes('/') && row.rule_kind !== 'allow' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => setResetCounterTarget(row.ip_or_cidr)}>{t('admin.ipAccessControl.rules.resetCounter')}</button> : null}
      {row.status === 'active' ? <button type="button" className="btn btn-danger btn-sm" onClick={() => setReleaseTarget(row)}>{row.rule_kind === 'allow' ? t('admin.ipAccessControl.rules.removeAllow') : t('admin.ipAccessControl.rules.releaseReset')}</button> : <span className="text-xs surface-muted">—</span>}
    </div> },
  ]

  const statusOptions = [
    { value: 'active', label: t('admin.ipAccessControl.rules.statusActive') },
    { value: 'released', label: t('admin.ipAccessControl.rules.statusReleased') },
    { value: 'expired', label: t('admin.ipAccessControl.rules.statusExpired') },
  ]
  const createKindOptions = [
    { value: 'manual_block', label: t('admin.ipAccessControl.rules.manualBlock'), disabled: !manualBlockingReady },
    { value: 'allow', label: t('admin.ipAccessControl.rules.allow') },
  ]
  const proxyStateLabel = t(`admin.ipAccessControl.trustedProxy.states.${proxyStatus?.configuration_state || 'not_configured'}`)
  const proxyStateClass = (() => {
    const state = proxyStatus?.configuration_state
    if (state === 'configured') return 'rounded-md bg-emerald-100/[0.15] px-2 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
    if (state === 'invalid') return 'rounded-md bg-rose-100/[0.15] px-2 py-1 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
    return 'rounded-md bg-amber-100/[0.15] px-2 py-1 text-xs font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
  })()
  const proxyStatusMessage = (() => {
    const status = proxyStatus
    if (!status || status.configuration_state === 'not_configured') return t('admin.ipAccessControl.trustedProxy.messages.notConfigured')
    if (status.configuration_state === 'empty') return t('admin.ipAccessControl.trustedProxy.messages.empty')
    if (status.configuration_state === 'invalid') return t('admin.ipAccessControl.trustedProxy.messages.invalid')
    if (status.trusted_proxy_applied) return t('admin.ipAccessControl.trustedProxy.messages.applied')
    if (status.direct_peer_trusted) return t('admin.ipAccessControl.trustedProxy.messages.trustedPeerNoForwarded')
    return t('admin.ipAccessControl.trustedProxy.messages.notApplied')
  })()
  const proxyStatusMessageClass = proxyStatus?.configuration_state === 'configured' && proxyStatus.trusted_proxy_applied
    ? 'border-emerald-200 bg-emerald-50/[0.15] text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-200'
    : proxyStatus?.configuration_state === 'invalid'
      ? 'border-rose-200 bg-rose-50/[0.15] text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/30 dark:text-rose-200'
      : 'border-amber-200 bg-amber-50/[0.15] text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200'

  return <div className="workspace-page ip-access-workspace">
    <section className="workspace-fixed card ip-page-heading grid grid-cols-1 items-center gap-4 p-5 md:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.title')}</h1>
        <p className="mt-1 max-w-3xl text-sm surface-muted">{t('admin.ipAccessControl.description')}</p>
      </div>
      <Link className="btn btn-secondary" to="/admin/settings">{t('admin.ipAccessControl.backToSettings')}</Link>
      <div className="col-span-full min-w-0 w-full">
        <WorkspaceTabs value={activeTab} onChange={value => setActiveTab(value as Tab)} embedded tabs={workspaceTabs} label={t('admin.ipAccessControl.title')} />
      </div>
    </section>

    <section style={{ display: activeTab === 'failures' ? undefined : 'none' }} id="ip-panel-failures" data-testid="ip-panel-failures" role="tabpanel" aria-label={t('workspace.loginFailures')} className="card workspace-table-card workspace-shell ip-data-panel">
      <div className="workspace-fixed ip-table-heading border-b border-[var(--surface-edge)] px-5 py-4">
        <h2 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.failureStates.title')}</h2>
        <div className="ip-failure-meta flex flex-wrap items-center gap-3">
          {failureStatesUnavailable ? <span className="rounded-md bg-rose-100/[0.15] px-2 py-1 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">{t('admin.ipAccessControl.failureStates.unavailable')}</span> : null}
          {failureStatesUpdatedAt ? <span className="text-xs tabular-nums surface-muted">{t('admin.ipAccessControl.failureStates.lastUpdated', { time: failureStatesUpdatedAt.toLocaleString() })}</span> : null}
          <button type="button" className="btn btn-secondary btn-sm" disabled={failureStatesLoading} onClick={refreshFailureStates}>{t('admin.ipAccessControl.failureStates.refresh')}</button>
        </div>
        <p className="ip-table-description text-sm surface-muted">{t('admin.ipAccessControl.failureStates.description')}</p>
      </div>
      <div className="workspace-fixed ip-table-filters ip-failure-filters filter-bar border-b border-[var(--surface-edge)] p-4">
        <label className="ip-filter-field filter-field filter-field--search">
          <span className="input-label">{t('common.search')}</span>
          <input value={failureQuery} onChange={event => setFailureQuery(event.target.value)} className="input" placeholder={t('admin.ipAccessControl.failureStates.searchPlaceholder')} onKeyUp={event => { if (event.key === 'Enter') searchFailureStates() }} />
        </label>
        <button type="button" className="btn btn-secondary" disabled={failureStatesLoading} onClick={searchFailureStates}>{t('common.search')}</button>
      </div>
      <DataTable<IPLoginFailureState> className="workspace-table-viewport" columns={failureStateColumns} data={failureStates} loading={failureStatesLoading} rowKey="normalized_ip"
        emptyState={<div className="py-10 text-center text-sm surface-muted">{t('admin.ipAccessControl.failureStates.empty')}</div>} />
      <p className="workspace-fixed ip-table-note border-t border-[var(--surface-edge)] px-5 py-3 text-xs surface-muted">{t('admin.ipAccessControl.failureStates.operationHint')}</p>
      <div className="workspace-fixed ip-pagination border-t border-[var(--surface-edge)]" data-testid="ip-failures-pagination">
        {failureTotal > 0 ? <Pagination total={failureTotal} page={failurePage} pageSize={failurePageSize} onPageChange={changeFailurePage} onPageSizeChange={changeFailurePageSize} /> : null}
      </div>
    </section>

    <div style={{ display: activeTab === 'protection' ? undefined : 'none' }} id="ip-panel-protection" data-testid="ip-panel-protection" role="tabpanel" aria-label={t('workspace.protectionAndProxy')} className="workspace-body workspace-scroll">
      <div className="grid flex-none grid-cols-1 gap-4 lg:grid-cols-2">
        <section data-testid="ip-card-protection" className="card flex flex-col">
          <div className="border-b border-[var(--surface-edge)] px-5 py-4">
            <h2 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.protection.title')}</h2>
            <p className="mt-1 text-sm surface-muted">{t('admin.ipAccessControl.protection.description')}</p>
          </div>
          {settingsLoading ? <div className="p-6 text-sm surface-muted">{t('common.loading')}</div>
            : <div className="flex flex-1 flex-col gap-4 p-5">
              <div className="surface-subcard flex items-center justify-between gap-4 p-4">
                <div>
                  <label className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.protection.enforcement')}</label>
                  <p className="mt-1 text-sm surface-muted">{t('admin.ipAccessControl.protection.enforcementHint')}</p>
                </div>
                <Toggle modelValue={settings.enforcement_enabled} disabled={proxyStatusLoading || (!settings.enforcement_enabled && !automaticBlockingReady)}
                  onChange={value => setSettings(current => ({ ...current, enforcement_enabled: value }))} />
              </div>
              <div className="surface-subcard flex items-center justify-between gap-4 p-4">
                <div>
                  <label className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.protection.autoBlock')}</label>
                  <p className="mt-1 text-sm surface-muted">{t('admin.ipAccessControl.protection.autoBlockHint')}</p>
                </div>
                <Toggle modelValue={settings.login_failure_auto_block_enabled} disabled={!settings.enforcement_enabled || (!settings.login_failure_auto_block_enabled && !automaticBlockingReady)}
                  onChange={value => setSettings(current => ({ ...current, login_failure_auto_block_enabled: value }))} />
              </div>
              {settings.enforcement_enabled ? <div className="grid grid-cols-1 gap-4 border-t border-[var(--surface-edge)] pt-4 sm:grid-cols-3">
                {settings.login_failure_auto_block_enabled ? <label className="block"><span className="input-label">{t('admin.ipAccessControl.protection.threshold')}</span><input value={settings.login_failure_threshold} min="2" max="100" type="number" className="input" onChange={event => setSettings(current => ({ ...current, login_failure_threshold: Number(event.target.value) }))} /></label> : null}
                {settings.login_failure_auto_block_enabled ? <label className="block"><span className="input-label">{t('admin.ipAccessControl.protection.window')}</span><input value={settings.login_failure_window_minutes} min="1" max="525600" type="number" className="input" onChange={event => setSettings(current => ({ ...current, login_failure_window_minutes: Number(event.target.value) }))} /></label> : null}
                <label className="block"><span className="input-label">{t('admin.ipAccessControl.protection.duration')}</span><input value={settings.login_failure_block_minutes} min="1" max="525600" type="number" className="input" onChange={event => setSettings(current => ({ ...current, login_failure_block_minutes: Number(event.target.value) }))} /></label>
              </div> : null}
              {!featureEnabled ? <p className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">{t('admin.ipAccessControl.protection.masterSwitchOff')}</p> : null}
              <p className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">{t('admin.ipAccessControl.protection.proxyHint')}</p>
              {!proxyStatusLoading && !automaticBlockingReady ? <p className="rounded-lg border border-rose-200 bg-rose-50/[0.15] px-3 py-2 text-xs leading-5 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/30 dark:text-rose-200">
                {t('admin.ipAccessControl.protection.proxyNotReady')}
                <button type="button" className="ml-1 underline surface-control" onClick={() => setShowDeployGuide(true)}>{t('admin.ipAccessControl.trustedProxy.guideLink')}</button>
              </p> : null}
              <div className="mt-auto flex justify-end border-t border-[var(--surface-edge)] pt-4"><button type="button" className="btn btn-primary" disabled={settingsSaving} onClick={() => void saveSettings()}>{settingsSaving ? t('common.saving') : t('common.save')}</button></div>
            </div>}
        </section>

        <section id="ip-panel-proxies" data-testid="ip-panel-proxies" className="card flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--surface-edge)] px-5 py-4">
            <div>
              <div className="flex flex-wrap items-center">
                <h2 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.trustedProxy.title')}</h2>
                <HelpTooltip widthClass="w-80"><p>{t('admin.ipAccessControl.trustedProxy.guideHelp')}</p></HelpTooltip>
                <button type="button" className="ml-2 text-sm text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control" onClick={() => setShowDeployGuide(true)}>{t('admin.ipAccessControl.trustedProxy.guideLink')}</button>
              </div>
              <p className="mt-1 text-sm surface-muted">{t('admin.ipAccessControl.trustedProxy.description')}</p>
            </div>
            {proxyStatus ? <span className={proxyStateClass}>{proxyStateLabel}</span> : null}
          </div>
          {proxyStatusLoading ? <div className="p-6 text-sm surface-muted">{t('common.loading')}</div>
            : proxyStatus ? <div className="flex flex-1 flex-col gap-4 p-5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                <div className="surface-subcard min-w-0 px-3 py-2.5"><p className="text-xs font-medium surface-muted">{t('admin.ipAccessControl.trustedProxy.clientIp')}</p><p className="mt-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{proxyStatus.client_ip || '—'}</p></div>
                <div className="surface-subcard min-w-0 px-3 py-2.5"><p className="text-xs font-medium surface-muted">{t('admin.ipAccessControl.trustedProxy.directPeerIp')}</p><p className="mt-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{proxyStatus.direct_peer_ip || '—'}</p></div>
                <div className="surface-subcard min-w-0 px-3 py-2.5"><p className="text-xs font-medium surface-muted">{t('admin.ipAccessControl.trustedProxy.directPeerTrust')}</p><p className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{proxyStatus.direct_peer_trusted ? t('common.yes') : t('common.no')}</p></div>
                <div className="surface-subcard min-w-0 px-3 py-2.5"><p className="text-xs font-medium surface-muted">{t('admin.ipAccessControl.trustedProxy.forwardedHeaders')}</p><p className="mt-1 break-words font-mono text-sm font-medium text-gray-900 dark:text-white">{forwardedHeaders.length ? forwardedHeaders.join(', ') : t('admin.ipAccessControl.trustedProxy.none')}</p></div>
              </div>
              <div>
                <p className="text-xs font-medium surface-muted">{t('admin.ipAccessControl.trustedProxy.loadedCidrs')}</p>
                <div className="mt-2 rounded-lg border border-dashed border-[var(--surface-edge)] p-3">
                  {trustedProxies.length ? <div className="flex flex-wrap gap-2">{trustedProxies.map(proxy => <span key={proxy} className="rounded-md border border-[var(--surface-edge)] px-2 py-1 font-mono text-xs surface-muted">{proxy}</span>)}</div>
                    : <p className="text-sm surface-muted">{t('admin.ipAccessControl.trustedProxy.noneConfigured')}</p>}
                </div>
              </div>
              <p className={proxyStatusMessageClass + ' rounded-lg border px-3 py-2 text-xs leading-5'}>{proxyStatusMessage}</p>
              <div className="grid grid-cols-1 gap-2.5 text-xs md:grid-cols-2 xl:grid-cols-3" data-testid="ip-proxy-status-grid">
                <p className="surface-subcard px-3 py-2.5 surface-muted"><span className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.trustedProxy.identitySafety')}</span><br />{proxyStatus.safe_for_enforcement ? t('admin.ipAccessControl.trustedProxy.safe') : t('admin.ipAccessControl.trustedProxy.unsafe')}</p>
                <p className="surface-subcard px-3 py-2.5 surface-muted"><span className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.trustedProxy.legacyMode')}</span><br />{proxyStatus.legacy_forwarded_mode ? t('admin.ipAccessControl.trustedProxy.enabled') : t('admin.ipAccessControl.trustedProxy.disabled')}</p>
                <p className="surface-subcard px-3 py-2.5 surface-muted"><span className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.trustedProxy.emergencyAllowlist')}</span><br />{proxyStatus.emergency_allowlist_configured ? t('admin.ipAccessControl.trustedProxy.emergencyConfigured', { count: proxyStatus.emergency_allowlist_count }) : t('admin.ipAccessControl.trustedProxy.none')}</p>
                <p className="surface-subcard px-3 py-2.5 surface-muted"><span className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.trustedProxy.globalEnforcement')}</span><br />{automaticBlockingReady ? t('admin.ipAccessControl.trustedProxy.ready') : t('admin.ipAccessControl.trustedProxy.notReady')}</p>
                <p className="surface-subcard px-3 py-2.5 surface-muted"><span className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.trustedProxy.manualBlocking')}</span><br />{manualBlockingReady ? t('admin.ipAccessControl.trustedProxy.ready') : t('admin.ipAccessControl.trustedProxy.notReady')}</p>
              </div>
            </div> : null}
        </section>
      </div>
    </div>

    <section style={{ display: activeTab === 'rules' ? undefined : 'none' }} ref={rulesSection} id="ip-panel-rules" data-testid="ip-panel-rules" role="tabpanel" aria-label={t('workspace.rules')} className="card workspace-table-card workspace-shell ip-data-panel">
      <div className="workspace-fixed ip-table-heading border-b border-[var(--surface-edge)] px-5 py-4">
        <h2 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.rules.title')}</h2>
        <button type="button" className="btn btn-primary" onClick={openCreateDialog}><Icon name="plus" size="sm" className="mr-1.5" />{t('admin.ipAccessControl.rules.add')}</button>
        <p className="ip-table-description text-sm surface-muted">{t('admin.ipAccessControl.rules.description')}</p>
      </div>
      <div className="workspace-fixed ip-table-filters filter-bar border-b border-[var(--surface-edge)] p-4">
        <label className="ip-filter-field filter-field filter-field--search"><span className="input-label">{t('common.search')}</span><input value={ruleQuery} onChange={event => setRuleQuery(event.target.value)} className="input" placeholder={t('admin.ipAccessControl.rules.searchPlaceholder')} onKeyUp={event => { if (event.key === 'Enter') search() }} /></label>
        <label className="ip-filter-field filter-field"><span className="input-label">{t('common.status')}</span><Select value={ruleStatus} options={statusOptions} onChange={value => { setRuleStatus((value ?? '') as '' | IPAccessRuleStatus); search() }} /></label>
        <button type="button" className="btn btn-secondary" disabled={rulesLoading} onClick={search}>{t('common.search')}</button>
      </div>
      <DataTable<IPAccessRule> className="workspace-table-viewport" columns={columns} data={rules} loading={rulesLoading} rowKey="id"
        emptyState={<div className="py-10 text-center text-sm surface-muted">{t('admin.ipAccessControl.rules.empty')}</div>} />
      <p className="workspace-fixed ip-table-note border-t border-[var(--surface-edge)] px-5 py-3 text-xs surface-muted">{t('admin.ipAccessControl.rules.hitCountHint')}</p>
      <div className="workspace-fixed ip-pagination border-t border-[var(--surface-edge)]" data-testid="ip-rules-pagination">
        {total > 0 ? <Pagination total={total} page={page} pageSize={pageSize} onPageChange={changePage} onPageSizeChange={changePageSize} /> : null}
      </div>
    </section>

    <Dialog open={createVisible} onClose={() => setCreateVisible(false)} title={t('admin.ipAccessControl.rules.addTitle')} width="narrow"
      footer={<><button type="button" className="btn btn-secondary" onClick={() => setCreateVisible(false)}>{t('common.cancel')}</button><button type="button" className="btn btn-primary" disabled={creating || !createForm.ip_or_cidr || (createForm.rule_kind === 'manual_block' && !manualBlockingReady)} onClick={() => void createRule()}>{creating ? t('common.saving') : t('common.create')}</button></>}>
      <div className="space-y-4 py-2">
        <label className="block"><span className="input-label">{t('admin.ipAccessControl.rules.ip')}</span><input value={createForm.ip_or_cidr} onChange={event => setCreateForm(current => ({ ...current, ip_or_cidr: event.target.value.trim() }))} className="input font-mono" placeholder="203.0.113.8 or 2001:db8::/32" /></label>
        <label className="block"><span className="input-label">{t('admin.ipAccessControl.rules.type')}</span><Select value={createForm.rule_kind} options={createKindOptions} onChange={value => setCreateForm(current => ({ ...current, rule_kind: value as RuleKindCreate }))} /></label>
        {!manualBlockingReady ? <p className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">{t('admin.ipAccessControl.rules.manualBlockUnavailable')}</p> : null}
        <label className="block"><span className="input-label">{t('admin.ipAccessControl.rules.reason')}</span><textarea value={createForm.reason} onChange={event => setCreateForm(current => ({ ...current, reason: event.target.value.trim() }))} rows={3} className="input resize-y" /></label>
        <label className="block"><span className="input-label">{t('admin.ipAccessControl.rules.expiresAt')}</span><DateTimePicker aria-label={t('admin.ipAccessControl.rules.expiresAt')} value={createForm.expires_at} onChange={value => setCreateForm(current => ({ ...current, expires_at: value }))} type="datetime-local" className="input" /></label>
      </div>
    </Dialog>

    <ConfirmDialog open={releaseTarget !== null} title={t(releaseIsAllow ? 'admin.ipAccessControl.rules.removeAllowTitle' : 'admin.ipAccessControl.rules.releaseTitle')}
      message={t(releaseIsAllow ? 'admin.ipAccessControl.rules.removeAllowMessage' : 'admin.ipAccessControl.rules.releaseMessage')}
      confirmText={t(releaseIsAllow ? 'admin.ipAccessControl.rules.removeAllow' : 'admin.ipAccessControl.rules.releaseReset')} cancelText={t('common.cancel')} danger
      loading={releaseSubmitting} onClose={() => { if (!releaseSubmitting) setReleaseTarget(null) }} onConfirm={() => void releaseAndReset()} />
    <ConfirmDialog open={resetCounterTarget !== null} title={t('admin.ipAccessControl.failureStates.resetTitle')}
      message={t('admin.ipAccessControl.failureStates.resetMessage', { ip: resetCounterTarget })} confirmText={t('admin.ipAccessControl.failureStates.resetCounter')} cancelText={t('common.cancel')} danger
      loading={resetCounterSubmitting} onClose={() => { if (!resetCounterSubmitting) setResetCounterTarget(null) }} onConfirm={() => void resetCounter()} />
    <ConfirmDialog open={manualBlockTarget !== null} title={t('admin.ipAccessControl.failureStates.manualBlockTitle')}
      message={t('admin.ipAccessControl.failureStates.manualBlockMessage', { ip: manualBlockTarget?.normalized_ip || '' })}
      confirmText={manualBlockSubmitting ? t('admin.ipAccessControl.failureStates.blocking') : t('admin.ipAccessControl.failureStates.manualBlock')} cancelText={t('common.cancel')}
      loading={manualBlockSubmitting} danger onClose={cancelManualBlock} onConfirm={() => void manualBlockFailureState()} />

    {showDeployGuide ? <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={event => { if (event.target === event.currentTarget) setShowDeployGuide(false) }}>
      <div className="fixed inset-0 surface-overlay" onClick={() => setShowDeployGuide(false)} />
      <div className="relative max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6 shadow-2xl surface-panel">
        <button type="button" className="absolute right-4 top-4 hover:text-gray-600 dark:hover:text-gray-200 surface-control surface-muted" aria-label={t('common.close')} onClick={() => setShowDeployGuide(false)}>
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
        <h2 className="mb-3 text-lg font-bold text-gray-900 dark:text-white">{t('admin.ipAccessControl.deployGuide.title')}</h2>
        <p className="mb-2 text-sm surface-muted">{t('admin.ipAccessControl.deployGuide.intro')}</p>
        <p className="mb-4 text-sm surface-muted">{t('admin.ipAccessControl.deployGuide.whenNeeded')}</p>
        <p className="mb-3 text-sm font-medium surface-muted">{t('admin.ipAccessControl.deployGuide.pickDeploy')}</p>
        <div className="mb-5 flex flex-wrap gap-2">
          {deployGuideModes.map(mode => <button key={mode} type="button"
            className={deployGuideMode === mode ? 'rounded-lg bg-primary-600 px-3 py-1.5 text-sm text-white surface-control' : 'rounded-lg border border-[var(--surface-edge)] px-3 py-1.5 text-sm text-gray-700 dark:text-gray-300 surface-control'}
            onClick={() => setDeployGuideMode(mode)}>{t(`admin.ipAccessControl.deployGuide.${mode}`)}</button>)}
        </div>
        {deployGuideMode === 'binary' ? <div className="space-y-3 text-sm surface-muted">
          <h3 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.deployGuide.binaryTitle')}</h3>
          <p>{t('admin.ipAccessControl.deployGuide.binaryWhere')}</p>
          <ol className="ml-5 list-decimal space-y-1"><li>{t('admin.ipAccessControl.deployGuide.binaryStep1')}</li><li>{t('admin.ipAccessControl.deployGuide.binaryStep2')}</li><li>{t('admin.ipAccessControl.deployGuide.binaryStep3')}</li><li>{t('admin.ipAccessControl.deployGuide.binaryStep4')}</li></ol>
          <p>{t('admin.ipAccessControl.deployGuide.binaryYamlHint')}</p>
          <pre className="overflow-x-auto rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-xs text-gray-800 dark:text-gray-200">{t('admin.ipAccessControl.deployGuide.binaryYaml')}</pre>
          <p>{t('admin.ipAccessControl.deployGuide.binaryStep5')}</p>
          <code className="block rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-xs">{t('admin.ipAccessControl.deployGuide.binaryRestart')}</code>
          <code className="block rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-xs">{t('admin.ipAccessControl.deployGuide.binaryStatus')}</code>
          <p>{t('admin.ipAccessControl.deployGuide.binaryCustomFile')}</p>
          <p>{t('admin.ipAccessControl.deployGuide.binaryEnvOverride')}</p>
        </div> : deployGuideMode === 'docker' ? <div className="space-y-3 text-sm surface-muted">
          <h3 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.deployGuide.dockerTitle')}</h3>
          <p>{t('admin.ipAccessControl.deployGuide.dockerWhere')}</p>
          <ol className="ml-5 list-decimal space-y-1"><li>{t('admin.ipAccessControl.deployGuide.dockerStep1')}</li><li>{t('admin.ipAccessControl.deployGuide.dockerStep2')}</li><li>{t('admin.ipAccessControl.deployGuide.dockerStep3')}</li><li>{t('admin.ipAccessControl.deployGuide.dockerStep4')}</li><li>{t('admin.ipAccessControl.deployGuide.dockerStep5')}</li><li>{t('admin.ipAccessControl.deployGuide.dockerStep6')}</li></ol>
          <code className="block rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-xs">{t('admin.ipAccessControl.deployGuide.dockerRestart')}</code>
          <code className="block rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-xs">{t('admin.ipAccessControl.deployGuide.dockerLogs')}</code>
          <p>{t('admin.ipAccessControl.deployGuide.dockerFileHint')}</p>
        </div> : <div className="space-y-3 text-sm surface-muted">
          <h3 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.deployGuide.standaloneTitle')}</h3>
          <p>{t('admin.ipAccessControl.deployGuide.standaloneWhere')}</p>
          <ol className="ml-5 list-decimal space-y-1"><li>{t('admin.ipAccessControl.deployGuide.standaloneStep1')}</li><li>{t('admin.ipAccessControl.deployGuide.standaloneStep2')}</li></ol>
        </div>}
        <div className="mt-5 space-y-2 text-sm surface-muted">
          <h3 className="font-semibold text-gray-900 dark:text-white">{t('admin.ipAccessControl.deployGuide.proxyTitle')}</h3>
          <p>{t('admin.ipAccessControl.deployGuide.proxyHint')}</p>
          <p>{t('admin.ipAccessControl.deployGuide.proxyCloudflareHint')}</p>
          <pre className="overflow-x-auto rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-xs text-gray-800 dark:text-gray-200">{t('admin.ipAccessControl.deployGuide.proxyCloudflareHttp')}</pre>
          <p>{t('admin.ipAccessControl.deployGuide.proxyHeaderHint')}</p>
          <pre className="overflow-x-auto rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2 text-xs text-gray-800 dark:text-gray-200">{t('admin.ipAccessControl.deployGuide.proxyNginx')}</pre>
          <p>{t('admin.ipAccessControl.deployGuide.proxyVerify')}</p>
          <p>{t('admin.ipAccessControl.deployGuide.proxyTunnelHint')}</p>
        </div>
        <div className="surface-subcard mt-5 p-3 text-sm surface-muted">
          <p className="font-medium text-gray-900 dark:text-white">{t('admin.ipAccessControl.deployGuide.afterTitle')}</p>
          <p className="mt-1">{t('admin.ipAccessControl.deployGuide.afterHint')}</p>
        </div>
        <div className="mt-4 rounded-lg border border-amber-200/70 bg-amber-50/[0.15] p-3 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-900/20 dark:text-amber-300">
          <p className="font-medium">{t('admin.ipAccessControl.deployGuide.warningsTitle')}</p>
          <ul className="mt-2 list-disc space-y-1 pl-4"><li>{t('admin.ipAccessControl.deployGuide.warningCloudflare')}</li><li>{t('admin.ipAccessControl.deployGuide.warningEnv')}</li><li>{t('admin.ipAccessControl.deployGuide.warningLegacy')}</li><li>{t('admin.ipAccessControl.deployGuide.warningWizard')}</li></ul>
        </div>
        <div className="mt-4 text-right"><button type="button" className="btn btn-primary btn-sm" onClick={() => setShowDeployGuide(false)}>{t('common.close')}</button></div>
      </div>
    </div> : null}
    {stepUp.dialog}
  </div>
}
