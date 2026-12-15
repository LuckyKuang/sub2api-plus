import { advanceOnboarding } from '@/stores/onboarding'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { platformLabel } from '@/utils/platformColors'
import { GROUP_PLATFORM_OPTIONS } from '@/constants/platforms'
import { ActionMenu } from '@/components/common/ActionMenu'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { GroupCapacityBadge } from '@/components/common/GroupCapacityBadge'
import { DataTable as RecordDataTable } from '@/components/common/DataTable'
import { Pagination as RecordPagination } from '@/components/common/Pagination'
import { Icon } from '@/components/common/Icon'
import { createVideoModelPricesForm, serializeVideoModelPrices, videoModelPriceFamilyRows } from './groupsVideoModelPricing'
import { normalizeGroupOpenAIFast, supportsGroupOpenAIFast } from './groupsOpenAIFast'
import { normalizeSupportedModelScopesForPlatform } from './groupsSupportedModelScopes'
import { isProfitControlPlatform, profitDecimalToPercent, profitPercentToDecimal, validateProfitControlFormState } from './groupsProfitControl'
import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import groupsAPI from '@/api/admin/groups'
import type { AdminGroup, CreateGroupRequest, GroupI18n, ReasoningEffortMapping, UpdateGroupRequest } from '@/types'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { Button, Checkbox, Input, Switch, Textarea } from '@/components/common/primitives'
import { formatCurrency } from '@/utils/format'
import { DataTable, Select, StatusBadge } from './AdminUI'
import { ChannelPricingEditor, normalizeChannelPricing } from './ChannelPricingEditor'
import { ChoiceField, NumberField, SectionTitle, StringListField, StringMapField } from './formControls'
import { JsonBlock, useAdminListCache, useAdminMutation, useAdminQuery, usePageState } from './hooks'
import { assertSupportGeneration } from './safety'
import { supportRequestGeneration } from '@/utils/adminSupportContext'
import { billingRatePolicyError } from '@/utils/billingRate'
import { BillingRatePolicyEditor } from './BillingRatePolicyEditor'
import { CompositeRoutesPanel } from './CompositeRoutesPanel'
import { GroupRateOverridesPanel } from './GroupRateOverridesPanel'
import { RemoteAccountPicker } from './RemoteAccountPicker'

const formatGroupCost = (cost:number) => '$'+cost.toFixed(cost >= 1000 ? 0 : cost >= 100 ? 1 : 2)
const platforms = ['anthropic', 'openai', 'gemini', 'grok', 'antigravity', 'kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'composite']
type GroupDraft = Partial<CreateGroupRequest & UpdateGroupRequest> & { id?: number; [key: string]: unknown }
const emptyDraft: GroupDraft = { name: '', description: '', platform: 'anthropic', rate_multiplier: 1, rpm_limit: 0, is_exclusive: false, status: 'active', subscription_type: 'standard', model_routing_enabled: false, model_allowlist: { enabled: false, models: [] }, messages_dispatch_model_config: {}, reasoning_effort_mappings: [] }

function loadGroupHiddenColumns(): Set<string> {
  const hidden = new Set<string>()
  try {
    const saved = localStorage.getItem('group-hidden-columns')
    if (saved) {
      JSON.parse(saved).filter((key: unknown) => typeof key === 'string' && ['id','platform','billing_type','rate_multiplier','is_exclusive','account_count','capacity','usage','status'].includes(key)).forEach((key: string) => hidden.add(key))
      if (Number(localStorage.getItem('group-column-settings-version') || 1) < 2) hidden.add('id')
    } else hidden.add('id')
  } catch { hidden.add('id') }
  return hidden
}

export default function GroupsPage() {
  const { t } = useTranslation()
  const pagination = usePageState()
  const [appliedSearch, setAppliedSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [showColumnDropdown, setShowColumnDropdown] = useState(false)
  const columnDropdownRef = useRef<HTMLDivElement>(null)
  const simple = useAuthStore.getState().isSimpleMode
  const [exclusive, setExclusive] = useState('')
  const [platform, setPlatform] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState<{ key: string; order: 'asc' | 'desc' }>({ key: 'sort_order', order: 'asc' })
  const [hiddenColumns, setHiddenColumns] = useState(loadGroupHiddenColumns)
  const [editing, setEditing] = useState<AdminGroup | null>(null)
  const [draft, setDraft] = useState<GroupDraft | null>(null)
  const [tab, setTab] = useState<'basic' | 'limits' | 'routing' | 'media' | 'pricing'>('basic')
  const [draftError, setDraftError] = useState('')
  const [batchResult, setBatchResult] = useState<unknown>(null)
  const [detail, setDetail] = useState<AdminGroup | null>(null)
  const [deleting, setDeleting] = useState<AdminGroup | null>(null)
  const editorRequest = useRef(0)
  const queryKey = ['admin-groups', pagination.page, pagination.pageSize, appliedSearch, platform, status, exclusive, simple, sort] as const
  const groups = useAdminQuery(queryKey, signal => groupsAPI.list(pagination.page, pagination.pageSize, { is_exclusive: simple || !exclusive ? undefined : exclusive === 'true', search: appliedSearch || undefined, platform: (platform || undefined) as CreateGroupRequest['platform'], status: (status || undefined) as 'active' | 'inactive' | undefined, sort_by: sort.key, sort_order: sort.order }, { signal }))
  useEffect(() => { try { localStorage.setItem('group-hidden-columns', JSON.stringify([...hiddenColumns])); localStorage.setItem('group-column-settings-version', '2') } catch { /* Preferences are optional. */ } }, [hiddenColumns])
  useEffect(() => {
    const timer = window.setTimeout(() => { setAppliedSearch(searchInput); pagination.setPage(1) }, 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput])
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (columnDropdownRef.current && !columnDropdownRef.current.contains(event.target as Node)) setShowColumnDropdown(false)
    }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [])
  const needUsage = !simple && (!hiddenColumns.has('usage') || !hiddenColumns.has('billing_type'))
  const needCapacity = !simple && !hiddenColumns.has('capacity')
  const usage = useAdminQuery(['admin-group-usage'], () => groupsAPI.getUsageSummary(), needUsage)
  const capacity = useAdminQuery(['admin-group-capacity'], () => groupsAPI.getCapacitySummary(), needCapacity)
  const capacityById = new Map((Array.isArray(capacity.data) ? capacity.data : []).map(item => [item.group_id, item]))
  const allGroups = useAdminQuery(['admin-group-editor-options'], groupsAPI.getAllIncludingInactive)
  const candidates = useAdminQuery(['admin-group-model-candidates', draft?.id ?? 0, draft?.platform], () => groupsAPI.getModelAllowlistCandidates(draft?.id ?? 0, draft?.platform as CreateGroupRequest['platform']).then(models => ({ models }), () => ({ models: [] })), !simple && !!draft && (draft.platform !== 'composite'))
  const usageById = new Map((Array.isArray(usage.data) ? usage.data : []).map(item => [item.group_id, item]))
  const { refresh } = useAdminListCache(queryKey)
  const save = useAdminMutation({ mutate: async ({ group, payload }: { group: AdminGroup | null; payload: CreateGroupRequest | UpdateGroupRequest }) => {
    const generation = supportRequestGeneration()
    if (group) {
      const current = await groupsAPI.getById(group.id)
      assertSupportGeneration(generation)
      return groupsAPI.update(group.id, { ...payload, expected_billing_policy_version: current.billing_policy_version })
    }
    return groupsAPI.create(payload as CreateGroupRequest)
  }, successMessage: t('adminConsole.groupSaved', { defaultValue: 'Group saved' }), onSuccess: () => { advanceOnboarding('[data-tour="group-form-submit"]'); setDraft(null); setEditing(null); void refresh() } })
  const remove = useAdminMutation({ mutate: (group: AdminGroup) => groupsAPI.delete(group.id), successMessage: t('adminConsole.groupDeleted', { defaultValue: 'Group deleted' }), onSuccess: () => { setDeleting(null); void refresh() } })
  const duplicate = useAdminMutation({ mutate: (group: AdminGroup) => groupsAPI.duplicate(group.id), successMessage: t('adminConsole.groupDuplicated', { defaultValue: 'Group duplicated' }), onSuccess: () => void refresh() })
  const toggle = useAdminMutation({ mutate: (group: AdminGroup) => groupsAPI.toggleStatus(group.id, group.status === 'active' ? 'inactive' : 'active'), successMessage: t('adminConsole.groupStatusUpdated', { defaultValue: 'Group status updated' }), onSuccess: () => void refresh() })
  const openEditor = (group: AdminGroup | null) => {
    const request = ++editorRequest.current
    const generation = supportRequestGeneration()
    setDraftError(''); setTab('basic')
    if (!group) { setEditing(null); setDraft(structuredClone(emptyDraft)); return }
    groupsAPI.getById(group.id).then(full => { if (request === editorRequest.current && generation === supportRequestGeneration()) { setEditing(full); setDraft(structuredClone(full) as unknown as GroupDraft) } }).catch(err => { if (request === editorRequest.current && generation === supportRequestGeneration()) setDraftError(err instanceof Error ? err.message : 'Could not load group') })
  }
  const submitDraft = () => {
    if (!draft) return
    if (!draft.name?.trim()) { setDraftError('Name is required'); return }
    if (draft.model_allowlist?.enabled && !draft.model_allowlist.models?.length) { setDraftError('An enabled model allowlist needs at least one model'); return }
    if (draft.billing_rate_policy) { const policyError = billingRatePolicyError(draft.billing_rate_policy); if (policyError) { setDraftError(`Invalid billing rate policy: ${policyError}`); return } }
    const profitError = validateProfitControlFormState({
      platform: draft.platform ?? '', profit_control_enabled: !!draft.profit_control_enabled,
      profit_min_margin_percent: (draft.profit_min_margin ?? 0) * 100,
      profit_safety_buffer_percent: (draft.profit_safety_buffer ?? 0) * 100,
    })
    if (profitError) { setDraftError(t('admin.groups.profitControl.' + profitError)); return }
    setDraftError('')
    const payload = { ...draft } as GroupDraft
    for (const key of ['id', 'account_count', 'active_account_count', 'rate_limited_account_count', 'created_at', 'updated_at', 'quota_reset_source_account_name', 'quota_reset_source_reset_at', 'quota_reset_source_status', 'billing_policy_version']) delete payload[key]
    payload.force_openai_fast = normalizeGroupOpenAIFast(draft.platform ?? '', !!draft.force_openai_fast)
    for (const key of ['daily_limit_usd', 'weekly_limit_usd', 'monthly_limit_usd', 'five_hour_limit_usd'] as const) if (payload[key] === undefined) payload[key] = null
    payload.force_openai_ultrafast = normalizeGroupOpenAIFast(draft.platform ?? '', !!draft.force_openai_ultrafast)
    payload.free_openai_fast = normalizeGroupOpenAIFast(draft.platform ?? '', !!draft.free_openai_fast)
    payload.supported_model_scopes = normalizeSupportedModelScopesForPlatform(draft.platform ?? '', draft.supported_model_scopes)
    if (draft.platform !== 'anthropic') { payload.model_routing_enabled = false; payload.model_routing = null }
    if (payload.model_pricing) payload.model_pricing = normalizeChannelPricing(payload.model_pricing)
    if (draft.platform !== 'openai' || draft.subscription_type !== 'subscription') { payload.quota_reset_source_account_id = null; payload.quota_reset_include_monthly = false }
    if (draft.platform !== 'gemini' || draft.subscription_type === 'subscription' || !draft.allow_image_generation) payload.allow_batch_image_generation = false
    if (!payload.allow_batch_image_generation) { payload.batch_image_discount_multiplier = 0.5; payload.batch_image_hold_multiplier = 0.6 }
    if (!draft.allow_image_generation || (draft.platform !== 'composite' && draft.platform !== 'openai')) payload.image_count_billing = false
    payload.profit_control_enabled = isProfitControlPlatform(draft.platform ?? '') ? !!draft.profit_control_enabled : false
    payload.messages_dispatch_model_config = draft.platform === 'openai' ? draft.messages_dispatch_model_config ?? {} : undefined
    if (!editing) payload.codex_models_manifest_config = { enabled: false, account_ids: [], fallback_to_scheduler: true }
    save.mutate({ group: editing, payload: payload as CreateGroupRequest })
  }
  const toggleColumn = (key: string) => setHiddenColumns(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const updateDraft = (patch: Partial<GroupDraft>) => setDraft(current => current ? { ...current, ...patch } : current)
  const [order, setOrder] = useState<AdminGroup[] | null>(null)
  const reorder = useAdminMutation({
    mutate: (items: AdminGroup[]) => groupsAPI.updateSortOrder(items.map((row, index) => ({ id: row.id, sort_order: index * 10 }))),
    onSuccess: () => { setOrder(null); void refresh() },
    successMessage: t('admin.groups.sortOrderUpdated'),
  })
  const openOrder = async () => {
    const generation = supportRequestGeneration()
    try {
      const items = await groupsAPI.getAll()
      assertSupportGeneration(generation)
      setOrder([...items].sort((a,b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)))
    } catch { useAppStore.getState().showToast('error', t('admin.groups.failedToLoad')) }
  }
  const groupOptions = (allGroups.data ?? []).filter(group => group.id !== draft?.id).map(group => ({ value: group.id, label: `${group.name} · ${group.platform}` }))
  const rows = groups.data?.items ?? []
  const formatCostNumber = (cost: number) => cost >= 1000 ? cost.toFixed(0) : cost >= 100 ? cost.toFixed(1) : cost.toFixed(2)
  const formatUsd = (cost: number | null | undefined) => `$${formatCostNumber(cost ?? 0)}`
  const quotaUsageClass = (used: number, limit: number | null | undefined) => {
    if (!limit || limit <= 0) return 'font-medium surface-muted'
    const ratio = used / limit
    if (ratio >= 1) return 'font-semibold text-red-600 dark:text-red-400'
    if (ratio >= 0.8) return 'font-semibold text-amber-600 dark:text-amber-400'
    return 'font-medium surface-muted'
  }
  const platformCellClass = (value: string) => {
    switch (value) {
      case 'anthropic': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-orange-100/[0.15] text-orange-700 dark:bg-orange-900/30 dark:text-orange-400'
      case 'openai': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
      case 'antigravity': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
      case 'grok': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100'
      case 'kimi': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-pink-100/[0.15] text-pink-700 dark:bg-pink-900/30 dark:text-pink-400'
      case 'zhipu': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400'
      case 'deepseek': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-teal-100/[0.15] text-teal-700 dark:bg-teal-900/30 dark:text-teal-400'
      case 'minimax': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
      case 'opencode_go': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
      case 'ollama_cloud': return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-stone-100 text-stone-800 dark:bg-stone-900/30 dark:text-stone-300'
      default: return 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
    }
  }
  const allColumns: { key: string; label: string; sortable: boolean }[] = [
    { key: 'name', label: t('admin.groups.columns.name'), sortable: true },
    { key: 'id', label: t('admin.groups.columns.id'), sortable: true },
    { key: 'platform', label: t('admin.groups.columns.platform'), sortable: true },
    { key: 'billing_type', label: t('admin.groups.columns.billingType'), sortable: true },
    { key: 'rate_multiplier', label: t('admin.groups.columns.rateMultiplier'), sortable: true },
    { key: 'is_exclusive', label: t('admin.groups.columns.type'), sortable: true },
    { key: 'account_count', label: t('admin.groups.columns.accounts'), sortable: true },
    { key: 'capacity', label: t('admin.groups.columns.capacity'), sortable: false },
    { key: 'usage', label: t('admin.groups.columns.usage'), sortable: false },
    { key: 'status', label: t('admin.groups.columns.status'), sortable: true },
    { key: 'actions', label: t('admin.groups.columns.actions'), sortable: false },
  ]
  const visibleDefs = simple ? allColumns.filter(c => ['name', 'platform', 'account_count', 'status', 'actions'].includes(c.key)) : allColumns.filter(c => ['name', 'actions'].includes(c.key) || !hiddenColumns.has(c.key))
  const renderGroupCell = (key: string, row: AdminGroup): ReactNode => {
    const r = row as any
    switch (key) {
      case 'name': return <span className="font-medium text-gray-900 dark:text-white">{row.name}</span>
      case 'id': return <span className="font-mono text-xs surface-muted">#{row.id}</span>
      case 'platform': return <span className={platformCellClass(row.platform)}><PlatformIcon platform={row.platform} size="xs" />{t('admin.groups.platforms.' + row.platform, platformLabel(row.platform))}</span>
      case 'billing_type': {
        const isSub = row.subscription_type === 'subscription'
        const u = usageById.get(row.id)
        const limitParts: ReactNode[] = []
        if (r.daily_limit_usd || r.weekly_limit_usd || r.monthly_limit_usd || r.five_hour_limit_usd) {
          if (r.daily_limit_usd) limitParts.push(<span key="d" className="whitespace-nowrap">{usage.isLoading ? <span className="font-medium surface-muted">—</span> : <span className={quotaUsageClass(u?.today_cost ?? 0, r.daily_limit_usd)}>{formatUsd(u?.today_cost ?? 0)}</span>}<span className="surface-muted"> / {formatUsd(r.daily_limit_usd)}/{t('admin.groups.limitDay')}</span></span>)
          if (r.daily_limit_usd && (r.weekly_limit_usd || r.monthly_limit_usd || r.five_hour_limit_usd)) limitParts.push(<span key="s1" className="mx-1 text-gray-300 dark:text-gray-600">·</span>)
          if (r.weekly_limit_usd) limitParts.push(<span key="w" className="whitespace-nowrap">{formatUsd(r.weekly_limit_usd)}/{t('admin.groups.limitWeek')}</span>)
          if (r.weekly_limit_usd && (r.monthly_limit_usd || r.five_hour_limit_usd)) limitParts.push(<span key="s2" className="mx-1 text-gray-300 dark:text-gray-600">·</span>)
          if (r.monthly_limit_usd) limitParts.push(<span key="m" className="whitespace-nowrap">{formatUsd(r.monthly_limit_usd)}/{t('admin.groups.limitMonth')}</span>)
          if (r.monthly_limit_usd && r.five_hour_limit_usd) limitParts.push(<span key="s3" className="mx-1 text-gray-300 dark:text-gray-600">·</span>)
          if (r.five_hour_limit_usd) limitParts.push(<span key="f" className="whitespace-nowrap">{formatUsd(r.five_hour_limit_usd)}/{t('admin.groups.limitFiveHours')}</span>)
        }
        return <div className="space-y-1">
          <span className={'inline-block rounded-md px-2 py-0.5 text-xs font-medium ' + (isSub ? 'bg-violet-100/[0.15] text-violet-700 dark:bg-violet-900/30 dark:text-violet-400' : 'surface-inset text-gray-600 dark:text-gray-300')}>
            {isSub ? t('admin.groups.subscription.subscription') : t('admin.groups.subscription.standard')}
          </span>
          {isSub && <div className="space-y-0.5 text-xs surface-muted">
            {limitParts.length ? <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">{limitParts}</div> : <span className="surface-muted">{t('admin.groups.subscription.noLimit')}</span>}
            <div className="surface-muted">{t('admin.groups.usageTotal')}<span className="ml-1 font-medium surface-muted">{usage.isLoading ? '—' : formatUsd(u?.total_cost ?? 0)}</span></div>
            {row.platform === 'openai' && r.quota_reset_source_account_id ? <div className={'flex items-center gap-1 ' + (r.quota_reset_source_status === 'invalid' ? 'text-red-600 dark:text-red-400' : 'surface-muted')}>
              <Icon name={r.quota_reset_source_status === 'invalid' ? 'exclamationTriangle' : 'refresh'} size="xs" />
              <span>{t(`admin.groups.subscription.quotaFollowReset.status.${r.quota_reset_source_status || 'waiting'}`, { source: r.quota_reset_source_account_name || `#${r.quota_reset_source_account_id}` })}</span>
            </div> : null}
          </div>}
        </div>
      }
      case 'rate_multiplier': return <span className="text-sm surface-muted">{row.rate_multiplier}x</span>
      case 'is_exclusive': return <span className={'badge ' + (row.is_exclusive ? 'badge-primary' : 'badge-gray')}>{row.is_exclusive ? t('admin.groups.exclusive') : t('admin.groups.public')}</span>
      case 'account_count': return <div className="space-y-0.5 text-xs">
        <div><span className="surface-muted">{t('admin.groups.accountsAvailable')}</span><span className="ml-1 font-medium text-emerald-600 dark:text-emerald-400">{row.active_account_count || 0}</span><span className="ml-1 inline-flex items-center rounded surface-inset px-1.5 py-0.5 font-medium text-gray-800 dark:text-gray-300">{t('admin.groups.accountsUnit')}</span></div>
        {r.rate_limited_account_count ? <div><span className="surface-muted">{t('admin.groups.accountsRateLimited')}</span><span className="ml-1 font-medium text-amber-600 dark:text-amber-400">{r.rate_limited_account_count}</span><span className="ml-1 inline-flex items-center rounded surface-inset px-1.5 py-0.5 font-medium text-gray-800 dark:text-gray-300">{t('admin.groups.accountsUnit')}</span></div> : null}
        <div><span className="surface-muted">{t('admin.groups.accountsTotal')}</span><span className="ml-1 font-medium surface-muted">{row.account_count || 0}</span><span className="ml-1 inline-flex items-center rounded surface-inset px-1.5 py-0.5 font-medium text-gray-800 dark:text-gray-300">{t('admin.groups.accountsUnit')}</span></div>
      </div>
      case 'capacity': {
        const c = capacityById.get(row.id)
        return c ? <GroupCapacityBadge concurrencyUsed={c.concurrency_used} concurrencyMax={c.concurrency_max} sessionsUsed={c.sessions_used} sessionsMax={c.sessions_max} rpmUsed={c.rpm_used} rpmMax={c.rpm_max} />
          : <span className="text-xs surface-muted">—</span>
      }
      case 'usage': {
        const u = usageById.get(row.id)
        return usage.isLoading ? <div className="text-xs surface-muted">—</div> : <div className="space-y-0.5 text-xs">
          <div className="surface-muted"><span className="surface-muted">{t('admin.groups.usageToday')}</span><span className="ml-1 font-medium surface-muted">{formatGroupCost(u?.today_cost ?? 0)}</span></div>
          <div className="surface-muted"><span className="surface-muted">{t('admin.groups.usageYesterday')}</span><span className="ml-1 font-medium surface-muted">{formatGroupCost(u?.yesterday_cost ?? 0)}</span></div>
          <div className="surface-muted"><span className="surface-muted">{t('admin.groups.usageTotal')}</span><span className="ml-1 font-medium surface-muted">{formatGroupCost(u?.total_cost ?? 0)}</span></div>
        </div>
      }
      case 'status': return <span className={'badge ' + (row.status === 'active' ? 'badge-success' : 'badge-danger')}>{t('admin.accounts.status.' + row.status)}</span>
      case 'actions': return <div className="table-actions">
        <button onClick={() => openEditor(row)} className="table-action"><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
        {!simple && <button data-testid="group-duplicate" title={duplicate.isPending ? t('admin.groups.duplicating') : t('admin.groups.duplicate')} disabled={duplicate.isPending} onClick={() => duplicate.mutate(row)} className="table-action">
          <Icon name="copy" size="sm" /><span className="text-xs">{duplicate.isPending ? t('admin.groups.duplicating') : t('admin.groups.duplicate')}</span>
        </button>}
        <ActionMenu label={t('common.more')} items={[
          { key: 'status', label: t(row.status === 'active' ? 'admin.users.disable' : 'admin.users.enable') },
          { key: 'delete', label: t('common.delete'), tone: 'danger' },
        ]} onSelect={key => key === 'status' ? toggle.mutate(row) : setDeleting(row)} />
      </div>
      default: return null
    }
  }
  const tableColumns = visibleDefs.map(column => ({ key: column.key, label: column.label, sortable: column.sortable, render: (row: AdminGroup) => renderGroupCell(column.key, row) }))
  const platformFilterOptions = [{ value: '', label: t('admin.groups.allPlatforms') }, ...GROUP_PLATFORM_OPTIONS.filter(option => !simple || option.value !== 'composite').map(option => ({ value: String(option.value), label: platformLabel(option.value) }))]
  const statusFilterOptions = [{ value: '', label: t('admin.groups.allStatus') }, { value: 'active', label: t('admin.accounts.status.active') }, { value: 'inactive', label: t('admin.accounts.status.inactive') }]
  const exclusiveFilterOptions = [{ value: '', label: t('admin.groups.allGroups') }, { value: 'true', label: t('admin.groups.exclusive') }, { value: 'false', label: t('admin.groups.nonExclusive') }]
  const refreshGroups = () => { void groups.refetch(); if (needUsage) void usage.refetch(); if (needCapacity) void capacity.refetch() }
  return <div className="table-page-layout workspace-page groups-page">
    <div className="layout-section-fixed workspace-fixed">
      <div className="filter-bar">
        <div className="filter-bar filter-bar--inline">
          <div className="filter-field filter-field--search relative">
            <Icon name="search" size="md" className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" />
            <input value={searchInput} type="text" placeholder={t('admin.groups.searchGroups')} className="input pl-10" onChange={event => setSearchInput(event.target.value)} />
          </div>
          <div className="filter-field"><Select value={platform} placeholder={t('admin.groups.allPlatforms')} options={platformFilterOptions} onChange={value => { setPlatform(value); pagination.setPage(1) }} /></div>
          <div className="filter-field"><Select searchable={false} value={status} placeholder={t('admin.groups.allStatus')} options={statusFilterOptions} onChange={value => { setStatus(value); pagination.setPage(1) }} /></div>
          {!simple && <div className="filter-field"><Select searchable={false} value={exclusive} placeholder={t('admin.groups.allGroups')} options={exclusiveFilterOptions} onChange={value => { setExclusive(value); pagination.setPage(1) }} /></div>}
        </div>
        <div className="filter-actions">
          <button onClick={refreshGroups} disabled={groups.isFetching} className="btn btn-secondary" title={t('common.refresh')}>
            <Icon name="refresh" size="md" className={groups.isFetching ? 'animate-spin' : ''} />
          </button>
          <div ref={columnDropdownRef} className="relative">
            <button onClick={() => setShowColumnDropdown(value => !value)} className="btn btn-secondary" title={t('admin.groups.columnSettings')}>
              <Icon name="grid" size="md" className="mr-2" />
              <span className="hidden md:inline">{t('admin.groups.columnSettings')}</span>
            </button>
            {showColumnDropdown && <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
              {allColumns.filter(col => !['name', 'actions'].includes(col.key) && (!simple || ['platform', 'account_count', 'status'].includes(col.key))).map(col => <button key={col.key} onClick={() => toggleColumn(col.key)} className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control surface-muted">
                <span>{col.label}</span>
                {!hiddenColumns.has(col.key) && <Icon name="check" size="sm" className="text-primary-500" strokeWidth={2} />}
              </button>)}
            </div>}
          </div>
          {!simple && <button onClick={() => void openOrder()} className="btn btn-secondary" title={t('admin.groups.sortOrder')}>
            <Icon name="arrowsUpDown" size="md" className="mr-2" />{t('admin.groups.sortOrder')}
          </button>}
          <button onClick={() => openEditor(null)} data-tour="groups-create-btn" className="btn btn-primary">
            <Icon name="plus" size="md" className="mr-2" />{t('admin.groups.createGroup')}
          </button>
        </div>
      </div>
    </div>
    <div className="layout-section-scrollable workspace-scroll">
      <div className="card table-scroll-container workspace-shell workspace-table-card">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={groups.isLoading}>
          <RecordDataTable<AdminGroup>
            columns={tableColumns as any}
            data={rows}
            loading={groups.isLoading}
            rowKey="id"
            serverSideSort
            defaultSortKey="sort_order"
            defaultSortOrder="asc"
            onSortChange={(key, order) => { pagination.setPage(1); setSort({ key, order }) }}
            emptyState={<span className="text-sm surface-muted">{t('adminConsole.noRecords')}</span>}
          />
          {groups.error && <p role="alert" className="p-3 text-red-600">{(groups.error as Error).message}</p>}
        </div>
      </div>
    </div>
    {(groups.data?.total ?? 0) > 0 ? <div className="layout-section-fixed table-page-pagination workspace-fixed">
      <RecordPagination total={groups.data?.total ?? 0} page={pagination.page} pageSize={pagination.pageSize}
        onPageChange={next => pagination.setPagination(next, pagination.pageSize)}
        onPageSizeChange={size => pagination.setPagination(1, size)} />
    </div> : null}
    <Dialog open={!!order} title={t('admin.groups.sortOrder')} onClose={() => setOrder(null)} width="normal"
      footer={<div className="flex justify-end gap-3 pt-4">
        <button onClick={() => setOrder(null)} type="button" className="btn btn-secondary">{t('common.cancel')}</button>
        <button onClick={() => order && reorder.mutate(order)} disabled={!order?.length || reorder.isPending} className="btn btn-primary">{reorder.isPending ? t('common.saving') : t('common.save')}</button>
      </div>}>
      <div className="space-y-4">
        <p className="text-sm surface-muted">{t('admin.groups.sortOrderHint')}</p>
        <div className="space-y-2">
          {order?.map(group => <div key={group.id} draggable
            onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; (event.currentTarget as HTMLElement).dataset.dragId = String(group.id) }}
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault()
              const dragId = Number((event.currentTarget as HTMLElement).dataset.dragId)
              if (!order || !dragId || dragId === group.id) return
              const next = [...order]
              const from = next.findIndex(row => row.id === dragId)
              const to = next.findIndex(row => row.id === group.id)
              if (from < 0 || to < 0) return
              const [moved] = next.splice(from, 1)
              next.splice(to, 0, moved)
              setOrder(next)
            }}
            className="flex cursor-grab items-center gap-3 rounded-lg border border-[var(--surface-edge)] p-3 transition-shadow hover:shadow-md active:cursor-grabbing surface-inset">
            <div className="surface-muted"><Icon name="menu" size="md" /></div>
            <div className="flex-1">
              <div className="font-medium text-gray-900 dark:text-white">{group.name}</div>
              <div className="text-xs surface-muted">
                <span className={platformCellClass(group.platform).replace('px-2.5', 'px-2')}>{t('admin.groups.platforms.' + group.platform, platformLabel(group.platform))}</span>
              </div>
            </div>
            <div className="text-sm surface-muted">#{group.id}</div>
          </div>)}
        </div>
      </div>
    </Dialog>
    <Dialog open={!!draft} onClose={() => { if (!save.isPending) { setDraft(null); setEditing(null) } }} title={editing ? `Edit ${editing.name}` : t('adminConsole.createGroup', { defaultValue: 'Create group' })} width="extra-wide" footer={<><Button variant="secondary" disabled={save.isPending} onClick={() => { setDraft(null); setEditing(null) }}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button><Button data-tour="group-form-submit" loading={save.isPending} onClick={submitDraft}>{t('adminConsole.saveGroup', { defaultValue: 'Save group' })}</Button></>}>
      {draft && <div className="space-y-5"><div className="flex flex-wrap gap-2" role="tablist" aria-label={t('adminConsole.groupEditorSections', { defaultValue: 'Group editor sections' })}>{(['basic', 'limits', 'routing', 'media', 'pricing'] as const).map(value => <Button key={value} size="sm" variant={tab === value ? 'primary' : 'secondary'} onClick={() => setTab(value)}>{t(`adminConsole.groupTabs.${value}`, { defaultValue: value })}</Button>)}</div>
        {tab === 'basic' && <section className="space-y-3"><SectionTitle title={t('adminConsole.basicSettings', { defaultValue: 'Basic settings' })} /><div className="grid gap-3 md:grid-cols-2"><div data-tour="group-form-name"><Input label={t('common.name', { defaultValue: 'Name' })} required value={draft.name} onChange={name => updateDraft({ name })} /></div><div data-tour="group-form-platform"><ChoiceField label={t('common.platform', { defaultValue: 'Platform' })} value={draft.platform ?? 'anthropic'} onChange={value => updateDraft({ platform: value as GroupDraft['platform'] })} options={platforms.map(value => ({ value, label: value }))} disabled={!!editing} /></div></div><Textarea label={t('admin.users.attributes.fieldDescription', { defaultValue: 'Description' })} value={draft.description ?? ''} onChange={description => updateDraft({ description })} rows={2} /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div data-tour="group-form-multiplier"><NumberField label={t('adminConsole.rateMultiplier', { defaultValue: 'Rate multiplier' })} value={draft.rate_multiplier} min={0} step="0.1" onChange={rate_multiplier => updateDraft({ rate_multiplier: rate_multiplier ?? 0 })} /></div><NumberField label={t('adminConsole.defaultRpmLimit', { defaultValue: 'Default RPM limit' })} value={draft.rpm_limit} min={0} onChange={rpm_limit => updateDraft({ rpm_limit: rpm_limit ?? 0 })} /><ChoiceField label={t('adminConsole.subscriptionType', { defaultValue: 'Subscription type' })} value={draft.subscription_type ?? 'standard'} onChange={value => updateDraft({ subscription_type: value as GroupDraft['subscription_type'] })} options={[{ value: 'standard', label: t('admin.dashboard.standard', { defaultValue: 'Standard' }) }, { value: 'subscription', label: t('admin.users.typeSubscription', { defaultValue: 'Subscription' }) }]} />{editing && <ChoiceField label={t('common.status', { defaultValue: 'Status' })} value={draft.status ?? 'active'} onChange={value => updateDraft({ status: value as GroupDraft['status'] })} options={[{ value: 'active', label: t('common.active', { defaultValue: 'Active' }) }, { value: 'inactive', label: t('common.inactive', { defaultValue: 'Inactive' }) }]} />}</div><div className="flex flex-wrap gap-5"><div data-tour="group-form-exclusive"><Checkbox label={t('admin.groups.exclusiveFilter', { defaultValue: 'Exclusive' })} checked={!!draft.is_exclusive} onChange={is_exclusive => updateDraft({ is_exclusive })} /></div><Checkbox label={t('adminConsole.claudeCodeOnly', { defaultValue: 'Claude Code only' })} checked={!!draft.claude_code_only} onChange={claude_code_only => updateDraft({ claude_code_only })} /><Checkbox label={t('adminConsole.oauthAccountsOnly', { defaultValue: 'OAuth accounts only' })} checked={!!draft.require_oauth_only} onChange={require_oauth_only => updateDraft({ require_oauth_only })} /><Checkbox label={t('adminConsole.requirePrivacyMode', { defaultValue: 'Require privacy mode' })} checked={!!draft.require_privacy_set} onChange={require_privacy_set => updateDraft({ require_privacy_set })} /></div><div className="grid gap-3 sm:grid-cols-2"><ChoiceField label={t('adminConsole.fallbackGroup', { defaultValue: 'Fallback group' })} value={draft.fallback_group_id ?? ''} onChange={value => updateDraft({ fallback_group_id: value ? Number(value) : null })} options={groupOptions} /><ChoiceField label={t('adminConsole.invalidRequestFallbackGroup', { defaultValue: 'Invalid-request fallback group' })} value={draft.fallback_group_id_on_invalid_request ?? ''} onChange={value => updateDraft({ fallback_group_id_on_invalid_request: value ? Number(value) : null })} options={groupOptions} /></div><GroupI18nEditor value={draft.i18n} onChange={i18n => updateDraft({ i18n })} />{!editing && <fieldset><legend className="input-label mb-2">{t('adminConsole.copyAccountsFromGroups', { defaultValue: 'Copy accounts from groups' })}</legend><div className="grid gap-2 sm:grid-cols-3">{allGroups.data?.map(group => <Checkbox key={group.id} label={group.name} checked={draft.copy_accounts_from_group_ids?.includes(group.id) ?? false} onChange={checked => updateDraft({ copy_accounts_from_group_ids: checked ? [...(draft.copy_accounts_from_group_ids ?? []), group.id] : (draft.copy_accounts_from_group_ids ?? []).filter(id => id !== group.id) })} />)}</div></fieldset>}</section>}
        {tab === 'limits' && <section className="space-y-4"><SectionTitle title={t('adminConsole.usageLimitsAndPeakPricing', { defaultValue: 'Usage limits and peak pricing' })} description="Blank limits are submitted as null (unlimited); zero is preserved." /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{(['daily_limit_usd', 'weekly_limit_usd', 'monthly_limit_usd', 'five_hour_limit_usd'] as const).map(key => <NumberField key={key} label={key.replaceAll('_', ' ')} value={draft[key]} nullable min={0} step="0.01" onChange={value => updateDraft({ [key]: value })} />)}</div><div className="flex items-center gap-2"><Switch label={t('adminConsole.enablePeakPricing', { defaultValue: 'Enable peak pricing' })} checked={!!draft.peak_rate_enabled} onChange={peak_rate_enabled => updateDraft({ peak_rate_enabled })} />{t('adminConsole.enablePeakPricing', { defaultValue: 'Enable peak pricing' })}</div><div className="grid gap-3 sm:grid-cols-3"><Input label={t('admin.groups.peakRate.peakStart', { defaultValue: 'Peak start' })} type="time" value={draft.peak_start ?? ''} onChange={peak_start => updateDraft({ peak_start })} /><Input label={t('admin.groups.peakRate.peakEnd', { defaultValue: 'Peak end' })} type="time" value={draft.peak_end ?? ''} onChange={peak_end => updateDraft({ peak_end })} /><NumberField label={t('adminConsole.peakRateMultiplier', { defaultValue: 'Peak rate multiplier' })} value={draft.peak_rate_multiplier} min={0} step="0.1" onChange={peak_rate_multiplier => updateDraft({ peak_rate_multiplier: peak_rate_multiplier ?? 0 })} /></div>{draft.platform === 'openai' && draft.subscription_type === 'subscription' && <div className="grid gap-3 sm:grid-cols-2"><RemoteAccountPicker label={t('adminConsole.quotaResetSourceAccount', { defaultValue: 'Quota reset source account' })} single value={draft.quota_reset_source_account_id ? [draft.quota_reset_source_account_id] : []} onChange={ids => updateDraft({ quota_reset_source_account_id: ids[0] ?? null })} /><Checkbox label={t('adminConsole.includeMonthlyReset', { defaultValue: 'Include monthly reset' })} checked={!!draft.quota_reset_include_monthly} onChange={quota_reset_include_monthly => updateDraft({ quota_reset_include_monthly })} /></div>}<ProfitControls draft={draft} update={updateDraft} /></section>}
        {tab === 'routing' && <section className="space-y-5"><SectionTitle title={t('adminConsole.modelRoutingAndAccess', { defaultValue: 'Model routing and access' })} />{draft.platform === 'anthropic' && <><div className="flex items-center gap-2"><Switch label={t('adminConsole.enableModelRouting', { defaultValue: 'Enable model routing' })} checked={!!draft.model_routing_enabled} onChange={model_routing_enabled => updateDraft({ model_routing_enabled })} />{t('adminConsole.enableModelRouting', { defaultValue: 'Enable model routing' })}</div>{draft.model_routing_enabled && <RoutingEditor value={draft.model_routing} onChange={model_routing => updateDraft({ model_routing })} />}</>}<div className="flex items-center gap-2"><Switch label={t('adminConsole.enableModelAllowlist', { defaultValue: 'Enable model allowlist' })} checked={!!draft.model_allowlist?.enabled} onChange={enabled => updateDraft({ model_allowlist: { enabled, models: draft.model_allowlist?.models ?? [] } })} />{t('adminConsole.enableModelAllowlist', { defaultValue: 'Enable model allowlist' })}</div>{draft.model_allowlist?.enabled && <><StringListField label={t('adminConsole.allowedModels', { defaultValue: 'Allowed models' })} value={draft.model_allowlist.models} onChange={models => updateDraft({ model_allowlist: { enabled: true, models } })} />{!!candidates.data?.models.length && <div className="flex flex-wrap gap-1">{candidates.data.models.filter(model => !draft.model_allowlist?.models?.includes(model)).slice(0, 30).map(model => <Button key={model} size="sm" variant="secondary" onClick={() => updateDraft({ model_allowlist: { enabled: true, models: [...(draft.model_allowlist?.models ?? []), model] } })}>+ {model}</Button>)}</div>}</>}{draft.platform === 'openai' && <><Checkbox label={t('adminConsole.allowOpenaiMessagesDispatch', { defaultValue: 'Allow OpenAI Messages dispatch' })} checked={!!draft.allow_messages_dispatch} onChange={allow_messages_dispatch => updateDraft({ allow_messages_dispatch })} /><Input label={t('adminConsole.defaultMappedModel', { defaultValue: 'Default mapped model' })} value={draft.default_mapped_model ?? ''} onChange={default_mapped_model => updateDraft({ default_mapped_model })} /><StringMapField label={t('adminConsole.exactMessagesModelMappings', { defaultValue: 'Exact Messages model mappings' })} value={draft.messages_dispatch_model_config?.exact_model_mappings} onChange={exact_model_mappings => updateDraft({ messages_dispatch_model_config: { ...(draft.messages_dispatch_model_config ?? {}), exact_model_mappings } })} /><div className="grid gap-3 sm:grid-cols-3">{(['opus_mapped_model', 'sonnet_mapped_model', 'haiku_mapped_model'] as const).map(key => <Input key={key} label={key.replaceAll('_', ' ')} value={draft.messages_dispatch_model_config?.[key] ?? ''} onChange={value => updateDraft({ messages_dispatch_model_config: { ...(draft.messages_dispatch_model_config ?? {}), [key]: value } })} />)}</div><Checkbox label={t('adminConsole.allowOpenaiLive', { defaultValue: 'Allow OpenAI Live' })} checked={!!draft.allow_live} onChange={allow_live => updateDraft({ allow_live })} /><CodexManifestControls draft={draft} update={updateDraft} creating={!editing} /></>}{draft.platform === 'antigravity' && <><Checkbox label={t('adminConsole.mcpXmlInjection', { defaultValue: 'MCP XML injection' })} checked={!!draft.mcp_xml_inject} onChange={mcp_xml_inject => updateDraft({ mcp_xml_inject })} /><StringListField label={t('adminConsole.supportedModelScopes', { defaultValue: 'Supported model scopes' })} value={draft.supported_model_scopes} onChange={supported_model_scopes => updateDraft({ supported_model_scopes })} /></>}<ReasoningControls draft={draft} update={updateDraft} /></section>}
        {tab === 'media' && <section className="space-y-4"><SectionTitle title={t('adminConsole.imageVideoAndAudioBilling', { defaultValue: 'Image, video and audio billing' })} /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Checkbox label={t('adminConsole.allowImageGeneration', { defaultValue: 'Allow image generation' })} checked={!!draft.allow_image_generation} onChange={allow_image_generation => updateDraft({ allow_image_generation })} /><Checkbox label={t('adminConsole.allowBatchImageGeneration', { defaultValue: 'Allow batch image generation' })} checked={!!draft.allow_batch_image_generation} onChange={allow_batch_image_generation => updateDraft({ allow_batch_image_generation })} /><Checkbox label={t('adminConsole.imageCountBilling', { defaultValue: 'Image count billing' })} checked={!!draft.image_count_billing} onChange={image_count_billing => updateDraft({ image_count_billing })} /><Checkbox label={t('adminConsole.independentImageRate', { defaultValue: 'Independent image rate' })} checked={!!draft.image_rate_independent} onChange={image_rate_independent => updateDraft({ image_rate_independent })} /><NumberField label={t('adminConsole.imageRateMultiplier', { defaultValue: 'Image rate multiplier' })} value={draft.image_rate_multiplier} min={0} step="0.1" onChange={image_rate_multiplier => updateDraft({ image_rate_multiplier: image_rate_multiplier ?? 0 })} /><NumberField label={t('adminConsole.batchImageDiscountMultiplier', { defaultValue: 'Batch image discount multiplier' })} value={draft.batch_image_discount_multiplier} min={0} step="0.1" onChange={batch_image_discount_multiplier => updateDraft({ batch_image_discount_multiplier: batch_image_discount_multiplier ?? 0 })} /><NumberField label={t('adminConsole.batchImageHoldMultiplier', { defaultValue: 'Batch image hold multiplier' })} value={draft.batch_image_hold_multiplier} min={0} step="0.1" onChange={batch_image_hold_multiplier => updateDraft({ batch_image_hold_multiplier: batch_image_hold_multiplier ?? 0 })} /></div><div className="grid gap-3 sm:grid-cols-3">{(['image_price_1k', 'image_price_2k', 'image_price_4k'] as const).map(key => <NumberField key={key} label={key.replaceAll('_', ' ')} value={draft[key]} nullable min={0} step="0.000001" onChange={value => updateDraft({ [key]: value })} />)}</div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Checkbox label={t('adminConsole.independentVideoRate', { defaultValue: 'Independent video rate' })} checked={!!draft.video_rate_independent} onChange={video_rate_independent => updateDraft({ video_rate_independent })} /><NumberField label={t('adminConsole.videoRateMultiplier', { defaultValue: 'Video rate multiplier' })} value={draft.video_rate_multiplier} min={0} step="0.1" onChange={video_rate_multiplier => updateDraft({ video_rate_multiplier: video_rate_multiplier ?? 0 })} />{(['video_price_480p', 'video_price_720p', 'video_price_1080p'] as const).map(key => <NumberField key={key} label={key.replaceAll('_', ' ')} value={draft[key]} nullable min={0} step="0.000001" onChange={value => updateDraft({ [key]: value })} />)}</div><VideoPrices draft={draft} update={updateDraft} /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(['web_search_price_per_call', 'search_price_per_1k', 'audio_realtime_price_per_min', 'audio_tts_price_per_million_chars', 'audio_stt_price_per_hour'] as const).map(key => <NumberField key={key} label={key.replaceAll('_', ' ')} value={draft[key]} nullable min={0} step="0.000001" onChange={value => updateDraft({ [key]: value })} />)}</div></section>}
        {tab === 'pricing' && <section className="space-y-4"><SectionTitle title={t('adminConsole.modelPricing', { defaultValue: 'Model pricing' })} /><BillingRatePolicyEditor value={draft.billing_rate_policy} platform={draft.platform} onChange={billing_rate_policy => updateDraft({ billing_rate_policy })} /><ChannelPricingEditor value={draft.model_pricing ?? []} platform={draft.platform === 'composite' ? undefined : draft.platform} onChange={model_pricing => updateDraft({ model_pricing })} /><div className="flex flex-wrap gap-5"><Checkbox label={t('adminConsole.longContextPricing', { defaultValue: 'Long-context pricing' })} checked={!!draft.long_context_pricing_enabled} onChange={long_context_pricing_enabled => updateDraft({ long_context_pricing_enabled })} />{supportsGroupOpenAIFast(draft.platform ?? '') && <><Checkbox label={t('adminConsole.forceOpenaiFast', { defaultValue: 'Force OpenAI Fast' })} checked={!!draft.force_openai_fast} onChange={force_openai_fast => updateDraft({ force_openai_fast })} /><Checkbox label={t('adminConsole.forceOpenaiUltrafast', { defaultValue: 'Force OpenAI Ultrafast' })} checked={!!draft.force_openai_ultrafast} onChange={force_openai_ultrafast => updateDraft({ force_openai_ultrafast })} /><Checkbox label={t('adminConsole.freeOpenaiFast', { defaultValue: 'Free OpenAI Fast' })} checked={!!draft.free_openai_fast} onChange={free_openai_fast => updateDraft({ free_openai_fast })} /></>}</div></section>}
        {draftError && <p role="alert" className="text-red-600">{draftError}</p>}
      </div>}
    </Dialog>
    <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={t('adminConsole.deleteGroup', { defaultValue: 'Delete group' })} message={`Delete ${deleting?.name ?? 'group'}?`} danger confirmText="Delete" loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)} />
    <GroupDetails group={detail} onClose={() => setDetail(null)} />
    <Dialog open={!!batchResult} onClose={() => setBatchResult(null)} title={t('adminConsole.batchGroupOperationResult', { defaultValue: 'Batch group operation result' })} width="wide"><JsonBlock value={batchResult} /></Dialog>
  </div>
}

function GroupI18nEditor({ value, onChange }: { value: GroupI18n | undefined; onChange: (value: GroupI18n) => void }) {
  const { t } = useTranslation()
  return <fieldset className="space-y-3"><legend className="input-label">{t('adminConsole.translatedNameAndDescription', { defaultValue: 'Translated name and description' })}</legend>{['en', 'zh'].map(locale => <div key={locale} className="grid gap-3 sm:grid-cols-2"><Input label={`${locale} name`} value={value?.[locale]?.name ?? ''} onChange={name => onChange({ ...(value ?? {}), [locale]: { ...(value?.[locale] ?? {}), name } })} /><Input label={`${locale} description`} value={value?.[locale]?.description ?? ''} onChange={description => onChange({ ...(value ?? {}), [locale]: { ...(value?.[locale] ?? {}), description } })} /></div>)}</fieldset>
}

function RoutingEditor({ value, onChange }: { value: Record<string, number[]> | null | undefined; onChange: (value: Record<string, number[]>) => void }) {
  const { t } = useTranslation()
  const rows = Object.entries(value ?? {})
  return <fieldset className="space-y-3"><legend className="input-label">{t('adminConsole.anthropicModelRoutingRules', { defaultValue: 'Anthropic model routing rules' })}</legend>{rows.map(([pattern, ids], index) => <div key={index} className="space-y-2 rounded-lg surface-inset p-3"><Input label={t('adminConsole.modelPattern', { defaultValue: 'Model pattern' })} value={pattern} onChange={next => onChange(Object.fromEntries(rows.map(([key, accountIds], position) => [position === index ? next : key, accountIds])))} /><RemoteAccountPicker label={`Accounts for ${pattern || `rule ${index + 1}`}`} value={ids} onChange={next => onChange(Object.fromEntries(rows.map(([key, accountIds], position) => [key, position === index ? next : accountIds])))} /><Button size="sm" variant="ghost" onClick={() => onChange(Object.fromEntries(rows.filter((_, position) => position !== index)))}>{t('admin.accounts.opencodeGo.protocolRules.remove', { defaultValue: 'Remove rule' })}</Button></div>)}<Button size="sm" variant="secondary" onClick={() => onChange({ ...(value ?? {}), '': [] })}>{t('adminConsole.addRoutingRule', { defaultValue: 'Add routing rule' })}</Button></fieldset>
}

function ReasoningControls({ draft, update }: { draft: GroupDraft; update: (patch: Partial<GroupDraft>) => void }) {
  const { t } = useTranslation()
  const rows = draft.reasoning_effort_mappings ?? []
  return <fieldset className="space-y-3"><legend className="input-label">{t('adminConsole.reasoningEffortPolicy', { defaultValue: 'Reasoning effort policy' })}</legend><div className="grid gap-3 sm:grid-cols-2"><Input label={t('adminConsole.maximumReasoningEffort', { defaultValue: 'Maximum reasoning effort' })} value={draft.max_reasoning_effort ?? ''} onChange={max_reasoning_effort => update({ max_reasoning_effort })} /><ChoiceField label={t('adminConsole.overLimitBehavior', { defaultValue: 'Over-limit behavior' })} value={draft.max_reasoning_effort_over_limit ?? 'downgrade'} onChange={max_reasoning_effort_over_limit => update({ max_reasoning_effort_over_limit })} options={[{ value: 'downgrade', label: t('adminConsole.downgrade', { defaultValue: 'Downgrade' }) }, { value: 'deny', label: t('admin.groups.form.reasoningEffortToDeny', { defaultValue: 'Deny' }) }]} /></div>{rows.map((row, index) => <ReasoningRow key={index} row={row} onChange={next => update({ reasoning_effort_mappings: rows.map((entry, position) => position === index ? next : entry) })} onRemove={() => update({ reasoning_effort_mappings: rows.filter((_, position) => position !== index) })} />)}<Button size="sm" variant="secondary" onClick={() => update({ reasoning_effort_mappings: [...rows, { from: '', to: '' } as ReasoningEffortMapping] })}>{t('adminConsole.addEffortMapping', { defaultValue: 'Add effort mapping' })}</Button></fieldset>
}

function ReasoningRow({ row, onChange, onRemove }: { row: ReasoningEffortMapping; onChange: (row: ReasoningEffortMapping) => void; onRemove: () => void }) {
  const { t } = useTranslation()
  return <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end"><Input label={t('admin.riskControl.filters.from', { defaultValue: 'From' })} value={row.from} onChange={from => onChange({ ...row, from })} /><Input label={t('admin.riskControl.filters.to', { defaultValue: 'To' })} value={row.to} onChange={to => onChange({ ...row, to })} /><ChoiceField label={t('admin.groups.compositeRoutes.matchType', { defaultValue: 'Match' })} value={row.match_type ?? 'exact'} onChange={match_type => onChange({ ...row, match_type: match_type as ReasoningEffortMapping['match_type'] })} options={[{ value: 'exact', label: t('admin.groups.form.reasoningEffortMatchExact', { defaultValue: 'Exact' }) }, { value: 'prefix', label: t('admin.groups.form.reasoningEffortMatchPrefix', { defaultValue: 'Prefix' }) }, { value: 'suffix', label: t('admin.groups.form.reasoningEffortMatchSuffix', { defaultValue: 'Suffix' }) }]} /><Input label={t('admin.dashboard.model', { defaultValue: 'Model' })} value={row.model ?? ''} onChange={model => onChange({ ...row, model })} /><Button size="sm" variant="ghost" onClick={onRemove}>{t('common.remove', { defaultValue: 'Remove' })}</Button></div>
}

function CodexManifestControls({ draft, update, creating }: { draft: GroupDraft; update: (patch: Partial<GroupDraft>) => void; creating: boolean }) {
  const { t } = useTranslation()
  const config = draft.codex_models_manifest_config ?? { enabled: false, account_ids: [], fallback_to_scheduler: true }
  return <fieldset className="space-y-3 rounded-lg surface-inset p-3"><legend className="input-label">{t('adminConsole.codexModelManifest', { defaultValue: 'Codex model manifest' })}</legend>{creating ? <p className="text-xs surface-muted">{t('adminConsole.manifestPinningCanOnlyBeEnabledAfter', { defaultValue: 'Manifest pinning can only be enabled after the group is created.' })}</p> : <><Checkbox label={t('adminConsole.useFixedAccounts', { defaultValue: 'Use fixed accounts' })} checked={config.enabled} onChange={enabled => update({ codex_models_manifest_config: { ...config, enabled } })} /><Checkbox label={t('adminConsole.fallBackToScheduler', { defaultValue: 'Fall back to scheduler' })} checked={config.fallback_to_scheduler} onChange={fallback_to_scheduler => update({ codex_models_manifest_config: { ...config, fallback_to_scheduler } })} /><RemoteAccountPicker label={t('adminConsole.manifestAccounts', { defaultValue: 'Manifest accounts' })} value={config.account_ids} onChange={account_ids => update({ codex_models_manifest_config: { ...config, account_ids } })} /></>}</fieldset>
}

function ProfitControls({ draft, update }: { draft: GroupDraft; update: (patch: Partial<GroupDraft>) => void }) {
  const { t } = useTranslation()
  if (!isProfitControlPlatform(draft.platform ?? '')) return null
  return <fieldset className="space-y-3"><legend className="input-label">{t('adminConsole.profitControl', { defaultValue: 'Profit control' })}</legend><Checkbox label={t('admin.groups.profitControl.enable', { defaultValue: 'Enable profit control' })} checked={!!draft.profit_control_enabled} onChange={profit_control_enabled => update({ profit_control_enabled })} /><div className="grid gap-3 sm:grid-cols-2"><NumberField label={t('adminConsole.minimumMarginPercent', { defaultValue: 'Minimum margin percent' })} value={draft.profit_min_margin == null ? undefined : profitDecimalToPercent(draft.profit_min_margin)} min={0} step="0.1" onChange={value => update({ profit_min_margin: profitPercentToDecimal(value) })} /><NumberField label={t('adminConsole.safetyBufferPercent', { defaultValue: 'Safety buffer percent' })} value={draft.profit_safety_buffer == null ? undefined : profitDecimalToPercent(draft.profit_safety_buffer)} min={0} step="0.1" onChange={value => update({ profit_safety_buffer: profitPercentToDecimal(value) })} /></div></fieldset>
}

function VideoPrices({ draft, update }: { draft: GroupDraft; update: (patch: Partial<GroupDraft>) => void }) {
  const { t } = useTranslation()
  const form = createVideoModelPricesForm(draft.video_model_prices)
  return <fieldset className="space-y-3">
    <legend className="input-label">{t('adminConsole.grokVideoModelFamilyPrices', { defaultValue: 'Grok video model-family prices' })}</legend>
    {videoModelPriceFamilyRows(form).map(({ key, label }) => <div key={key} className="rounded-lg surface-inset p-3">
      <span className="input-label">{label}</span>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {Object.entries(form[key]).map(([resolution, price]) => <NumberField key={resolution} label={resolution}
          value={price == null ? null : Number(price)} min={0} nullable step="0.000001" onChange={value => {
            const next = { ...form, [key]: { ...form[key], [resolution]: value } }
            update({ video_model_prices: serializeVideoModelPrices(next) })
          }} />)}
      </div>
    </div>)}
  </fieldset>
}

function GroupDetails({ group, onClose }: { group: AdminGroup | null; onClose: () => void }) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<'overview' | 'rates' | 'routes' | 'keys'>('overview')
  const detail = useAdminQuery(['admin-group-detail', group?.id], () => groupsAPI.getById(group!.id), !!group)
  const keys = useAdminQuery(['admin-group-keys', group?.id], () => groupsAPI.getGroupApiKeys(group!.id), !!group && tab === 'keys')
  return <Dialog open={!!group} onClose={onClose} title={group?.name ?? 'Group details'} width="extra-wide">{!group ? null : <><div className="mb-3 flex flex-wrap gap-2">{(['overview', 'rates', 'routes', 'keys'] as const).map(value => <Button key={value} size="sm" variant={tab === value ? 'primary' : 'secondary'} onClick={() => setTab(value)}>{t('adminConsole.detailTabs.'+value, {defaultValue:value})}</Button>)}</div>{tab === 'overview' && <><div className="grid gap-3 sm:grid-cols-3"><div>{t('common.platform', { defaultValue: 'Platform' })}<p>{detail.data?.platform ?? group.platform}</p></div><div>{t('common.status', { defaultValue: 'Status' })}<p><StatusBadge status={detail.data?.status ?? group.status} /></p></div><div>{t('usage.rate', { defaultValue: 'Rate' })}<p>{detail.data?.rate_multiplier ?? group.rate_multiplier}×</p></div></div><Textarea className="mt-3" label={t('adminConsole.fullGroupContract', { defaultValue: 'Full group contract' })} readOnly value={JSON.stringify(detail.data ?? group, null, 2)} rows={18} /></>}{tab === 'rates' && <GroupRateOverridesPanel groupId={group.id} />}{tab === 'routes' && ((detail.data?.platform ?? group.platform) === 'composite' ? <CompositeRoutesPanel groupId={group.id} /> : <p className="surface-muted">{t('adminConsole.compositeRoutesAreAvailableOnlyForComposite', { defaultValue: 'Composite routes are available only for composite groups.' })}</p>)}{tab === 'keys' && <DataTable rows={keys.data?.items ?? []} loading={keys.isLoading} columns={[{ key: 'name', header: t('adminConsole.key', { defaultValue: 'Key' }), render: row => row.name }, { key: 'user', header: t('common.user', { defaultValue: 'User' }), render: row => row.user_id }, { key: 'status', header: t('common.status', { defaultValue: 'Status' }), render: row => row.status }, { key: 'used', header: t('admin.redeem.used', { defaultValue: 'Used' }), render: row => formatCurrency(row.quota_used) }]} />}</>}</Dialog>
}
