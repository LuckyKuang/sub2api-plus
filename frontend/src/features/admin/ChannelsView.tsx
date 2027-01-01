/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { adminAPI } from '@/api/admin'
import channelsAPI from '@/api/admin/channels'
import type { Channel, ChannelModelPricing, CreateChannelRequest, UpdateChannelRequest, AccountStatsPricingRule } from '@/api/admin/channels'
import type { PricingFormEntry } from '@/components/admin/channel/types'
import { apiIntervalsToForm, apiTimePricingToForm, buildSyncedPricingEntries, createDefaultTimePricingForm, filterAlreadyCoveredModels, findModelConflict, formIntervalsToAPI, formReasoningEffortMultipliersToAPI, formTimePricingToAPI, isValidPositiveMultiplier, mTokToPerToken, perTokenToMTok, referenceToPricingRule, validateIntervals, validateReasoningEffortMultipliers, validateTimePricing } from '@/components/admin/channel/types'
import type { AdminGroup, GroupPlatform } from '@/types'
import { platformTextClass, platformBadgeLightClass, platformLabel as catalogPlatformLabel } from '@/utils/platformColors'
import { listPlatformIds, supportsPricingModelSync } from '@/constants/platformCatalog'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { createKeyedDebouncedSearch } from '@/hooks/useKeyedDebouncedSearch'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn as Column } from '@/components/common/DataTable'
import { Toggle } from '@/components/common/Toggle'
import EmptyStateAdapter from '@/components/common/EmptyStateAdapter'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import PlatformIcon from '@/components/common/PlatformIcon'
import PricingEntryCard from '@/components/admin/channel/PricingEntryCard'
import { GroupModelRateLink } from '@/components/admin/group/GroupModelRateLink'
import { ConfirmDialog } from '@/components/common/overlay'
import './channelsView.css'

interface FormPricingRule {
  name: string
  group_ids: number[]
  account_ids: number[]
  pricing: PricingFormEntry[]
}

interface PlatformSection {
  platform: GroupPlatform
  enabled: boolean
  collapsed: boolean
  group_ids: number[]
  model_mapping: Record<string, string>
  model_pricing: PricingFormEntry[]
  web_search_emulation: boolean
  codex_image_generation_bridge: boolean
  bedrock_cc_compat: boolean
  account_stats_pricing_rules: FormPricingRule[]
}

interface SimpleAccount { id: number; name: string; platform: string }

// Channel-level Web Search emulation controls. Rendering and submission share
// this list; account-level overrides retain their provider-specific contract.
const WEB_SEARCH_EMULATION_PLATFORMS: ReadonlySet<string> = new Set([
  'anthropic',
  'openai',
  'command_code',
  'opencode_go',
  'minimax',
  'zhipu',
])

const platformOrder: GroupPlatform[] = ['composite', ...listPlatformIds()]

function emptyPricingEntry(): PricingFormEntry {
  return {
    models: [],
    billing_mode: 'token',
    input_price: null,
    output_price: null,
    cache_write_price: null,
    cache_write_1h_price: null,
    cache_write_12h_price: null,
    cache_read_price: null,
    fast_multiplier: null,
    flex_multiplier: null,
    ultrafast_multiplier: null,
    reasoning_effort_multipliers: null,
    image_input_price: null,
    image_output_price: null,
    per_request_price: null,
    intervals: [],
    time_pricing: createDefaultTimePricingForm(),
  }
}

function compositeSectionFor(platforms: PlatformSection[]): PlatformSection | undefined {
  return platforms.find(section => section.enabled && section.platform === 'composite')
}
function compositeOnlyFor(platforms: PlatformSection[]): boolean {
  return !!compositeSectionFor(platforms) && !platforms.some(section => section.enabled && section.platform !== 'composite' && section.group_ids.length > 0)
}

interface ChannelsState {
  channels: Channel[]
  loading: boolean
  searchQuery: string
  filters: { status: string }
  pagination: { page: number; page_size: number; total: number }
  sortState: { sort_by: string; sort_order: 'asc' | 'desc' }
  showDialog: boolean
  editingChannel: Channel | null
  submitting: boolean
  showDeleteDialog: boolean
  deletingChannel: Channel | null
  activeTab: string
  allGroups: AdminGroup[]
  groupsLoading: boolean
  allChannelsForConflict: Channel[]
  form: {
    name: string
    description: string
    status: string
    restrict_models: boolean
    billing_model_source: string
    platforms: PlatformSection[]
    apply_pricing_to_account_stats: boolean
  }
  compositeSupplier: GroupPlatform
  syncingPlatform: string | null
  webSearchGlobalEnabled: boolean
  ruleAccountSearchKeyword: Record<string, string>
  ruleAccountSearchResults: Record<string, SimpleAccount[]>
  showRuleAccountDropdown: Record<string, boolean>
  ruleAccountNameCache: Record<number, string>
}

function createInitialState(): ChannelsState {
  return {
    channels: [],
    loading: false,
    searchQuery: '',
    filters: { status: '' },
    pagination: { page: 1, page_size: getPersistedPageSize(), total: 0 },
    sortState: { sort_by: 'created_at', sort_order: 'desc' },
    showDialog: false,
    editingChannel: null,
    submitting: false,
    showDeleteDialog: false,
    deletingChannel: null,
    activeTab: 'basic',
    allGroups: [],
    groupsLoading: false,
    allChannelsForConflict: [],
    form: {
      name: '',
      description: '',
      status: 'active',
      restrict_models: false,
      billing_model_source: 'channel_mapped',
      platforms: [],
      apply_pricing_to_account_stats: false,
    },
    compositeSupplier: 'openai',
    syncingPlatform: null,
    webSearchGlobalEnabled: false,
    ruleAccountSearchKeyword: {},
    ruleAccountSearchResults: {},
    showRuleAccountDropdown: {},
    ruleAccountNameCache: {},
  }
}

export default function ChannelsView() {
  const { t } = useTranslation()
  const [state, setState] = useState<ChannelsState>(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<ChannelsState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const updateForm = (patch: Partial<ChannelsState['form']>) => {
    update({ form: { ...stateRef.current.form, ...patch } })
  }
  const updatePlatforms = (updater: (platforms: PlatformSection[]) => PlatformSection[]) => {
    const current = stateRef.current.form
    update({ form: { ...current, platforms: updater(current.platforms) } })
  }
  const updateSection = (sectionIdx: number, updater: (section: PlatformSection) => PlatformSection) => {
    updatePlatforms(platforms => platforms.map((section, index) => index === sectionIdx ? updater(section) : section))
  }
  const updateRule = (sectionIdx: number, ruleIndex: number, updater: (rule: FormPricingRule) => FormPricingRule) => {
    updateSection(sectionIdx, section => ({
      ...section,
      account_stats_pricing_rules: section.account_stats_pricing_rules.map((rule, index) => index === ruleIndex ? updater(rule) : rule)
    }))
  }

  async function loadWebSearchGlobalState() {
    try {
      const cfg = await adminAPI.settings.getWebSearchEmulationConfig()
      update({ webSearchGlobalEnabled: cfg?.enabled === true && (cfg?.providers?.length ?? 0) > 0 })
    } catch (err: unknown) {
      console.warn('Failed to load web search global state:', err)
      update({ webSearchGlobalEnabled: false })
    }
  }

  // ── Table columns ──
  const columns: Column<Channel>[] = [
    { key: 'name', label: t('admin.channels.columns.name', 'Name'), sortable: true },
    { key: 'description', label: t('admin.channels.columns.description', 'Description'), sortable: false },
    { key: 'status', label: t('admin.channels.columns.status', 'Status'), sortable: true },
    { key: 'group_count', label: t('admin.channels.columns.groups', 'Groups'), sortable: false },
    { key: 'pricing_count', label: t('admin.channels.columns.pricing', 'Pricing'), sortable: false },
    { key: 'created_at', label: t('admin.channels.columns.createdAt', 'Created'), sortable: true },
    { key: 'actions', label: t('admin.channels.columns.actions', 'Actions'), sortable: false }
  ]

  const statusFilterOptions = [
    { value: '', label: t('admin.channels.allStatus', 'All Status') },
    { value: 'active', label: t('admin.channels.statusActive', 'Active') },
    { value: 'disabled', label: t('admin.channels.statusDisabled', 'Disabled') }
  ]

  const statusEditOptions = [
    { value: 'active', label: t('admin.channels.statusActive', 'Active') },
    { value: 'disabled', label: t('admin.channels.statusDisabled', 'Disabled') }
  ]

  const billingModelSourceOptions = [
    { value: 'channel_mapped', label: t('admin.channels.form.billingModelSourceChannelMapped', 'Bill by channel-mapped model') },
    { value: 'requested', label: t('admin.channels.form.billingModelSourceRequested', 'Bill by requested model') },
    { value: 'upstream', label: t('admin.channels.form.billingModelSourceUpstream', 'Bill by final upstream model') },
    { value: 'response_model', label: t('admin.channels.form.billingModelSourceResponse', 'Bill by upstream response model') }
  ]

  // ── Platform config ──
  // 平台清单中的全部具体平台（展示顺序）。
  const compositeOnly = compositeOnlyFor(state.form.platforms)
  const supplierOptions = listPlatformIds().map(value => ({ value, label: catalogPlatformLabel(value) }))
  function selectCompositeSupplier(value: string | number | boolean | null) {
    if (!value || !listPlatformIds().includes(value as GroupPlatform)) return
    update({ compositeSupplier: value as GroupPlatform })
    const platforms = stateRef.current.form.platforms
    if (!platforms.some(section => section.platform === value)) addPlatformSection(value as GroupPlatform)
    else updatePlatforms(list => list.map(section => section.platform === value ? { ...section, enabled: true } : section))
  }
  function sectionGroupIds(section: PlatformSection): number[] {
    return [...new Set([...section.group_ids, ...(compositeSectionFor(stateRef.current.form.platforms)?.group_ids ?? [])])]
  }

  // ── Helpers ──
  function formatDate(value: string): string {
    if (!value) return '-'
    return new Date(value).toLocaleDateString()
  }

  // ── Platform section helpers ──
  const activePlatforms = state.form.platforms.filter(s => s.enabled).map(s => s.platform)

  function addPlatformSection(platform: GroupPlatform) {
    updatePlatforms(platforms => [...platforms, {
      platform,
      enabled: true,
      collapsed: false,
      group_ids: [],
      model_mapping: {},
      model_pricing: [],
      web_search_emulation: false,
      codex_image_generation_bridge: false,
      bedrock_cc_compat: false,
      account_stats_pricing_rules: [],
    }])
  }

  function togglePlatform(platform: GroupPlatform) {
    const platforms = stateRef.current.form.platforms
    const section = platforms.find(s => s.platform === platform)
    if (section) {
      const nextEnabled = !section.enabled
      updatePlatforms(list => list.map(s => s.platform === platform ? { ...s, enabled: nextEnabled } : s))
      if (!nextEnabled && stateRef.current.activeTab === platform) {
        update({ activeTab: 'basic' })
      }
    } else {
      addPlatformSection(platform)
    }
    if (platform === 'composite' && compositeSectionFor(stateRef.current.form.platforms)) selectCompositeSupplier(stateRef.current.compositeSupplier)
  }

  function getGroupsForPlatform(platform: GroupPlatform): AdminGroup[] {
    return stateRef.current.allGroups.filter(
      g => g.platform === platform
    )
  }

  // ── Group helpers ──
  const groupToChannelMap = () => {
    const map = new Map<number, Channel>()
    const current = stateRef.current
    for (const ch of current.allChannelsForConflict) {
      if (current.editingChannel && ch.id === current.editingChannel.id) continue
      for (const gid of ch.group_ids || []) {
        map.set(gid, ch)
      }
    }
    return map
  }

  function isGroupInOtherChannel(groupId: number, _platform: string): boolean {
    return groupToChannelMap().has(groupId)
  }

  function getGroupChannelName(groupId: number): string {
    return groupToChannelMap().get(groupId)?.name || ''
  }

  function getGroupInOtherChannelLabel(groupId: number): string {
    const name = getGroupChannelName(groupId)
    return t('admin.channels.form.inOtherChannel', { name, defaultValue: `In "${name}"` })
  }

  const deleteConfirmMessage = (() => {
    const name = state.deletingChannel?.name || ''
    return t(
      'admin.channels.deleteConfirm',
      { name, defaultValue: `Are you sure you want to delete channel "${name}"? This action cannot be undone.` },
    )
  })()

  function toggleGroupInSection(sectionIdx: number, groupId: number) {
    updateSection(sectionIdx, section => ({
      ...section,
      group_ids: section.group_ids.includes(groupId)
        ? section.group_ids.filter(id => id !== groupId)
        : [...section.group_ids, groupId]
    }))
  }

  // ── Pricing helpers ──
  function addPricingEntry(sectionIdx: number) {
    updateSection(sectionIdx, section => ({ ...section, model_pricing: [...section.model_pricing, emptyPricingEntry()] }))
  }

  async function syncLatestModels(sectionIdx: number) {
    const section = stateRef.current.form.platforms[sectionIdx]
    if (!section || stateRef.current.syncingPlatform || !supportsPricingModelSync(section.platform)) return
    const platform = section.platform
    update({ syncingPlatform: platform })
    try {
      const result = await adminAPI.channels.syncPricingModels(platform)
      // 只新建本平台还没有覆盖的型号：精确匹配与通配符规则都要算，否则重复同步
      // 或已有 `claude-*` 规则时会建出重复条目。
      const currentPricing = stateRef.current.form.platforms[sectionIdx]?.model_pricing ?? []
      const newModels = filterAlreadyCoveredModels(
        result.models.map(ref => ref.model),
        currentPricing,
      )
      if (newModels.length === 0) {
        useAppStore.getState().showSuccess(t('admin.channels.form.syncModelsAlreadyUpToDate'))
        return
      }

      const newModelSet = new Set(newModels)
      // 每个模型一条独立规则，各自带自己的官方价（同步每次都会新鲜返回）。
      const rules = buildSyncedPricingEntries(
        result.models.filter(ref => newModelSet.has(ref.model)),
      )
      updateSection(sectionIdx, current => ({
        ...current,
        model_pricing: [...current.model_pricing, ...rules.map(rule => rule.entry)]
      }))

      const priced = rules.filter(rule => rule.reference.status === 'priced').length
      const needsPricing = rules.length - priced
      if (needsPricing > 0) {
        useAppStore.getState().showSuccess(
          t('admin.channels.form.syncModelsPartial', { count: newModels.length, priced, needsPricing })
        )
      } else {
        useAppStore.getState().showSuccess(t('admin.channels.form.syncModelsSuccess', { count: newModels.length }))
      }
      if (result.refresh_status === 'stale' || result.warning_code) {
        useAppStore.getState().showWarning(t('admin.channels.form.syncModelsStaleCatalog'))
      }
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('admin.channels.form.syncModelsError')))
    } finally {
      update({ syncingPlatform: null })
    }
  }

  function updatePricingEntry(sectionIdx: number, idx: number, updated: PricingFormEntry) {
    updateSection(sectionIdx, section => ({
      ...section,
      model_pricing: section.model_pricing.map((entry, index) => index === idx ? updated : entry)
    }))
  }

  function removePricingEntry(sectionIdx: number, idx: number) {
    updateSection(sectionIdx, section => ({
      ...section,
      model_pricing: section.model_pricing.filter((_, index) => index !== idx)
    }))
  }

  /**
   * 一次粘贴多个模型时，把多出来的模型拆成独立规则。
   * 不拆分就只能给它们填同一套价（一条规则本来就是一套价）。
   * 拆分出的每个模型都要独立查一次参考价：早期实现只查第一个型号，
   * 其余型号拿到的是第一条规则的空价或第一个型号的价。
   */
  async function splitPricingEntry(sectionIdx: number, idx: number, models: string[]) {
    const section = stateRef.current.form.platforms[sectionIdx]
    const source = section?.model_pricing[idx]
    if (!section || !source || !models.length) return
    const platform = section.platform
    const additions = await Promise.all(models.map(model => resolveSplitEntry(platform, model)))
    updateSection(sectionIdx, current => {
      const entries = [...current.model_pricing]
      entries.splice(idx + 1, 0, ...additions)
      return { ...current, model_pricing: entries }
    })
  }

  async function splitRulePricingEntry(sectionIdx: number, ruleIndex: number, pIdx: number, models: string[]) {
    const section = stateRef.current.form.platforms[sectionIdx]
    const source = section?.account_stats_pricing_rules[ruleIndex]?.pricing[pIdx]
    if (!section || !source || !models.length) return
    const platform = section.platform
    const additions = await Promise.all(models.map(model => resolveSplitEntry(platform, model)))
    updateRule(sectionIdx, ruleIndex, rule => {
      const pricing = [...rule.pricing]
      pricing.splice(pIdx + 1, 0, ...additions)
      return { ...rule, pricing }
    })
  }

  /**
   * 为拆分出来的单个模型查参考价并生成独立规则。
   * manual/unsupported：保留空规则但带上参考价元数据，卡片上显示原因；
   * 查询失败：同样留空，由运营者手填（不阻断拆分本身）。
   */
  async function resolveSplitEntry(platform: string, model: string): Promise<PricingFormEntry> {
    const base = emptyPricingEntry()
    base.models = [model]
    if (!platform) return base
    try {
      const reference = await channelsAPI.getModelDefaultPricing(platform, model)
      const { entry } = referenceToPricingRule(reference)
      return entry
    } catch {
      return base
    }
  }

  // ── Model Mapping helpers ──
  function addMappingEntry(sectionIdx: number) {
    const mapping = stateRef.current.form.platforms[sectionIdx]?.model_mapping ?? {}
    let key = ''
    let i = 1
    while (key === '' || key in mapping) {
      key = `model-${i}`
      i++
    }
    updateSection(sectionIdx, section => ({ ...section, model_mapping: { ...section.model_mapping, [key]: '' } }))
  }

  function removeMappingEntry(sectionIdx: number, key: string) {
    updateSection(sectionIdx, section => {
      const mapping = { ...section.model_mapping }
      delete mapping[key]
      return { ...section, model_mapping: mapping }
    })
  }

  function renameMappingKey(sectionIdx: number, oldKey: string, newKey: string) {
    newKey = newKey.trim()
    if (!newKey || newKey === oldKey) return
    const mapping = stateRef.current.form.platforms[sectionIdx]?.model_mapping ?? {}
    if (newKey in mapping) return
    const value = mapping[oldKey]
    updateSection(sectionIdx, section => {
      const next = { ...section.model_mapping }
      delete next[oldKey]
      next[newKey] = value
      return { ...section, model_mapping: next }
    })
  }

  function updateMappingTarget(sectionIdx: number, srcModel: string, value: string) {
    updateSection(sectionIdx, section => ({
      ...section,
      model_mapping: { ...section.model_mapping, [srcModel]: value }
    }))
  }

  // ── Account Stats Pricing helpers ──
  function addAccountStatsRule(sectionIdx: number) {
    updateSection(sectionIdx, section => ({
      ...section,
      account_stats_pricing_rules: [
        ...section.account_stats_pricing_rules,
        { name: '', group_ids: [], account_ids: [], pricing: [] }
      ]
    }))
  }

  function addRulePricingEntry(sectionIdx: number, ruleIndex: number) {
    updateRule(sectionIdx, ruleIndex, rule => ({ ...rule, pricing: [...rule.pricing, emptyPricingEntry()] }))
  }

  function removeAccountStatsRule(sectionIdx: number, ruleIndex: number) {
    updateSection(sectionIdx, section => ({
      ...section,
      account_stats_pricing_rules: section.account_stats_pricing_rules.filter((_, index) => index !== ruleIndex)
    }))
    // Clear all search state since indices shift after removal
    ruleAccountSearchRunner.clearAll()
    clearAllRuleAccountSearchState()
  }

  function removeRulePricingEntry(sectionIdx: number, ruleIndex: number, pricingIndex: number) {
    updateRule(sectionIdx, ruleIndex, rule => ({
      ...rule,
      pricing: rule.pricing.filter((_, index) => index !== pricingIndex)
    }))
  }

  function updateRulePricingEntry(sectionIdx: number, ruleIndex: number, pricingIndex: number, updated: PricingFormEntry) {
    updateRule(sectionIdx, ruleIndex, rule => ({
      ...rule,
      pricing: rule.pricing.map((entry, index) => index === pricingIndex ? updated : entry)
    }))
  }

  function getGroupNameById(groupId: number): string {
    const group = stateRef.current.allGroups.find(g => g.id === groupId)
    return group ? group.name : `#${groupId}`
  }

  // ── Account search for pricing rules ──
  const ruleAccountSearchRunnerRef = useRef<ReturnType<typeof createKeyedDebouncedSearch<SimpleAccount[]>> | null>(null)
  if (!ruleAccountSearchRunnerRef.current) {
    ruleAccountSearchRunnerRef.current = createKeyedDebouncedSearch<SimpleAccount[]>(() => ({
      delay: 300,
      search: async (keyword, { key, signal }) => {
        const platform = key.split('-')[0]
        const res = await adminAPI.accounts.list(1, 20, { platform, search: keyword }, { signal })
        return res.items.map(a => ({ id: a.id, name: a.name, platform: a.platform }))
      },
      onSuccess: (key: string, result: SimpleAccount[]) => { update({ ruleAccountSearchResults: { ...stateRef.current.ruleAccountSearchResults, [key]: result } }) },
      onError: (key: string) => { update({ ruleAccountSearchResults: { ...stateRef.current.ruleAccountSearchResults, [key]: [] } }) },
    }))
  }
  const ruleAccountSearchRunner = ruleAccountSearchRunnerRef.current

  function onRuleAccountSearchInput(platform: string, ruleIndex: number, keyword: string) {
    const key = `${platform}-${ruleIndex}`
    update({ showRuleAccountDropdown: { ...stateRef.current.showRuleAccountDropdown, [key]: true } })
    ruleAccountSearchRunner.trigger(key, keyword)
  }

  function onRuleAccountSearchFocus(platform: string, ruleIndex: number) {
    const key = `${platform}-${ruleIndex}`
    update({ showRuleAccountDropdown: { ...stateRef.current.showRuleAccountDropdown, [key]: true } })
    if (!stateRef.current.ruleAccountSearchResults[key]?.length) {
      ruleAccountSearchRunner.trigger(key, stateRef.current.ruleAccountSearchKeyword[key] || '')
    }
  }

  function selectRuleAccount(
    sectionIdx: number,
    ruleIndex: number,
    account: SimpleAccount,
    platform: string,
  ) {
    updateRule(sectionIdx, ruleIndex, rule => rule.account_ids.includes(account.id) ? rule : { ...rule, account_ids: [...rule.account_ids, account.id] })
    update({ ruleAccountNameCache: { ...stateRef.current.ruleAccountNameCache, [account.id]: account.name } })
    const key = `${platform}-${ruleIndex}`
    update({
      ruleAccountSearchKeyword: { ...stateRef.current.ruleAccountSearchKeyword, [key]: '' },
      showRuleAccountDropdown: { ...stateRef.current.showRuleAccountDropdown, [key]: false }
    })
  }

  function removeRuleAccount(sectionIdx: number, ruleIndex: number, accountId: number) {
    updateRule(sectionIdx, ruleIndex, rule => ({ ...rule, account_ids: rule.account_ids.filter(id => id !== accountId) }))
  }

  function getRuleAccountLabel(accountId: number): string {
    const name = stateRef.current.ruleAccountNameCache[accountId]
    return name ? `${name} #${accountId}` : `#${accountId}`
  }

  function handleRuleAccountClickOutside(event: MouseEvent) {
    const target = event.target as HTMLElement
    if (!target.closest('.rule-account-search-container')) {
      const current = stateRef.current.showRuleAccountDropdown
      if (Object.values(current).some(Boolean)) {
        const next: Record<string, boolean> = {}
        Object.keys(current).forEach(key => { next[key] = false })
        update({ showRuleAccountDropdown: next })
      }
    }
  }

  function clearAllRuleAccountSearchState() {
    update({ ruleAccountSearchKeyword: {}, ruleAccountSearchResults: {}, showRuleAccountDropdown: {} })
  }

  function accountStatsRulesToAPI(): AccountStatsPricingRule[] {
    const rules: AccountStatsPricingRule[] = []
    for (const section of stateRef.current.form.platforms) {
      if (!section.enabled) continue
      for (const rule of section.account_stats_pricing_rules) {
        rules.push({
          name: rule.name,
          group_ids: rule.group_ids,
          account_ids: rule.account_ids,
          pricing: rule.pricing
            .filter(p => p.models.length > 0)
            .map(p => ({
              platform: section.platform,
              models: p.models,
              billing_mode: p.billing_mode,
              input_price: mTokToPerToken(p.input_price),
              output_price: mTokToPerToken(p.output_price),
              cache_write_price: mTokToPerToken(p.cache_write_price),
              cache_write_1h_price: mTokToPerToken(p.cache_write_1h_price),
              cache_write_12h_price: mTokToPerToken(p.cache_write_12h_price),
              cache_read_price: mTokToPerToken(p.cache_read_price),
              reasoning_effort_multipliers: formReasoningEffortMultipliersToAPI(p.reasoning_effort_multipliers),
              image_input_price: mTokToPerToken(p.image_input_price),
              image_output_price: mTokToPerToken(p.image_output_price),
              per_request_price: p.per_request_price != null && p.per_request_price !== '' ? Number(p.per_request_price) : null,
              intervals: formIntervalsToAPI(p.intervals || []),
              time_pricing: null
            }))
        })
      }
    }
    return rules
  }

  // ── Form ↔ API conversion ──
  function formToAPI(): { group_ids: number[], model_pricing: ChannelModelPricing[], model_mapping: Record<string, Record<string, string>>, features_config: Record<string, unknown> } {
    const current = stateRef.current
    const group_ids: number[] = []
    const model_pricing: ChannelModelPricing[] = []
    const model_mapping: Record<string, Record<string, string>> = {}
    // Preserve existing features_config fields not managed by the form
    const featuresConfig: Record<string, unknown> = current.editingChannel?.features_config
      ? { ...current.editingChannel.features_config }
      : {}

    for (const section of current.form.platforms) {
      if (!section.enabled) continue
      group_ids.push(...section.group_ids)
      if (section.platform === 'composite') continue

      // Model mapping per platform
      if (Object.keys(section.model_mapping).length > 0) {
        model_mapping[section.platform] = { ...section.model_mapping }
      }

      // Model pricing with platform tag
      for (const entry of section.model_pricing) {
        if (entry.models.length === 0) continue
        model_pricing.push({
          platform: section.platform,
          models: entry.models,
          billing_mode: entry.billing_mode,
          input_price: mTokToPerToken(entry.input_price),
          output_price: mTokToPerToken(entry.output_price),
          cache_write_price: mTokToPerToken(entry.cache_write_price),
          cache_write_1h_price: mTokToPerToken(entry.cache_write_1h_price),
          cache_write_12h_price: mTokToPerToken(entry.cache_write_12h_price),
          cache_read_price: mTokToPerToken(entry.cache_read_price),
          fast_multiplier: entry.fast_multiplier != null && entry.fast_multiplier !== '' ? Number(entry.fast_multiplier) : null,
          flex_multiplier: entry.flex_multiplier != null && entry.flex_multiplier !== '' ? Number(entry.flex_multiplier) : null,
          ultrafast_multiplier: entry.ultrafast_multiplier != null && entry.ultrafast_multiplier !== '' ? Number(entry.ultrafast_multiplier) : null,
          reasoning_effort_multipliers: formReasoningEffortMultipliersToAPI(entry.reasoning_effort_multipliers),
          image_input_price: mTokToPerToken(entry.image_input_price),
          image_output_price: mTokToPerToken(entry.image_output_price),
          per_request_price: entry.per_request_price != null && entry.per_request_price !== '' ? Number(entry.per_request_price) : null,
          intervals: formIntervalsToAPI(entry.intervals || []),
          time_pricing: formTimePricingToAPI(entry.time_pricing)
        })
      }
    }
    const uniqueGroupIds = Array.from(new Set(group_ids))

    // Preserve dimensions without an editable section. Every displayed platform
    // writes an explicit value, including false when its section is disabled.
    const wsEmulation: Record<string, boolean> = {
      ...(featuresConfig.web_search_emulation as Record<string, boolean> | undefined)
    }
    for (const section of current.form.platforms) {
      if (!WEB_SEARCH_EMULATION_PLATFORMS.has(section.platform)) continue
      wsEmulation[section.platform] = section.enabled ? !!section.web_search_emulation : false
    }
    if (Object.keys(wsEmulation).length > 0) {
      featuresConfig.web_search_emulation = wsEmulation
    } else {
      delete featuresConfig.web_search_emulation
    }

    const codexImageGenerationBridge: Record<string, boolean> = {}
    for (const section of current.form.platforms) {
      if (!section.enabled) continue
      if (section.platform === 'openai') {
        codexImageGenerationBridge[section.platform] = !!section.codex_image_generation_bridge
      }
    }
    if (Object.keys(codexImageGenerationBridge).length > 0) {
      featuresConfig.codex_image_generation_bridge = codexImageGenerationBridge
    } else {
      delete featuresConfig.codex_image_generation_bridge
    }

    // The backend reads a channel-level boolean; send false explicitly to clear it on update.
    featuresConfig.bedrock_cc_compat = current.form.platforms.some(
      section => section.enabled && section.platform === 'anthropic' && section.bedrock_cc_compat
    )

    return { group_ids: uniqueGroupIds, model_pricing, model_mapping, features_config: featuresConfig }
  }

  function apiToForm(channel: Channel): PlatformSection[] {
    // Build a map: groupID → platform
    const groupPlatformMap = new Map<number, GroupPlatform>()
    for (const g of stateRef.current.allGroups) {
      groupPlatformMap.set(g.id, g.platform)
    }

    // Determine which platforms are active (from groups + pricing + mapping)
    const active = new Set<GroupPlatform>()
    for (const gid of channel.group_ids || []) {
      const p = groupPlatformMap.get(gid)
      if (p) {
        active.add(p)
      }
    }
    for (const p of channel.model_pricing || []) {
      if (p.platform) active.add(p.platform as GroupPlatform)
    }
    for (const p of Object.keys(channel.model_mapping || {})) {
      if (platformOrder.includes(p as GroupPlatform)) active.add(p as GroupPlatform)
    }

    // Build sections in platform order
    const sections: PlatformSection[] = []
    for (const platform of platformOrder) {
      if (!active.has(platform)) continue

      const groupIds = (channel.group_ids || []).filter(gid => {
        const groupPlatform = groupPlatformMap.get(gid)
        return groupPlatform === platform
      })
      const mapping = (channel.model_mapping || {})[platform] || {}
      const pricing = (channel.model_pricing || [])
        .filter(p => (p.platform || 'anthropic') === platform)
        .map(p => ({
          models: p.models || [],
          billing_mode: p.billing_mode,
          input_price: perTokenToMTok(p.input_price),
          output_price: perTokenToMTok(p.output_price),
          cache_write_price: perTokenToMTok(p.cache_write_price),
          cache_write_1h_price: perTokenToMTok(p.cache_write_1h_price),
          cache_write_12h_price: perTokenToMTok(p.cache_write_12h_price),
          cache_read_price: perTokenToMTok(p.cache_read_price),
          fast_multiplier: p.fast_multiplier,
          flex_multiplier: p.flex_multiplier,
          ultrafast_multiplier: p.ultrafast_multiplier,
          reasoning_effort_multipliers: p.reasoning_effort_multipliers ? { ...p.reasoning_effort_multipliers } : null,
          image_input_price: perTokenToMTok(p.image_input_price),
          image_output_price: perTokenToMTok(p.image_output_price),
          per_request_price: p.per_request_price,
          intervals: apiIntervalsToForm(p.intervals || []),
          time_pricing: apiTimePricingToForm(p.time_pricing)
        } as PricingFormEntry))

      // Read web_search_emulation from features_config
      const fc = channel.features_config
      const wsEmulation = fc?.web_search_emulation as Record<string, boolean> | undefined
      const webSearchEnabled = wsEmulation?.[platform] === true
      const codexImageGenerationBridge = fc?.codex_image_generation_bridge as Record<string, boolean> | undefined
      const codexImageGenerationBridgeEnabled = codexImageGenerationBridge?.[platform] === true
      const bedrockCCCompatEnabled = fc?.bedrock_cc_compat === true

      sections.push({
        platform,
        enabled: true,
        collapsed: false,
        group_ids: groupIds,
        model_mapping: { ...mapping },
        model_pricing: pricing,
        web_search_emulation: webSearchEnabled,
        codex_image_generation_bridge: codexImageGenerationBridgeEnabled,
        bedrock_cc_compat: bedrockCCCompatEnabled,
        account_stats_pricing_rules: [],
      })
    }

    return sections
  }

  // ── Load data ──
  const abortController = useRef<AbortController | null>(null)
  async function loadChannels() {
    if (abortController.current) abortController.current.abort()
    const ctrl = new AbortController()
    abortController.current = ctrl
    update({ loading: true })

    try {
      const current = stateRef.current
      const response = await adminAPI.channels.list(current.pagination.page, current.pagination.page_size, {
        status: current.filters.status || undefined,
        search: current.searchQuery || undefined,
        sort_by: current.sortState.sort_by,
        sort_order: current.sortState.sort_order
      }, { signal: ctrl.signal })

      if (ctrl.signal.aborted || abortController.current !== ctrl) return
      update({
        channels: response.items || [],
        pagination: { ...stateRef.current.pagination, total: response.total }
      })
    } catch (error: unknown) {
      const e = error as { name?: string; code?: string }
      if (e?.name === 'AbortError' || e?.code === 'ERR_CANCELED') return
      useAppStore.getState().showError(extractApiErrorMessage(error, t('admin.channels.loadError', 'Failed to load channels')))
    } finally {
      if (abortController.current === ctrl) {
        update({ loading: false })
        abortController.current = null
      }
    }
  }

  async function loadGroups() {
    update({ groupsLoading: true })
    try {
      update({ allGroups: await adminAPI.groups.getAll() })
    } catch (error) {
      console.error('Error loading groups:', error)
    } finally {
      update({ groupsLoading: false })
    }
  }

  async function loadAllChannelsForConflict() {
    try {
      const response = await adminAPI.channels.list(1, 1000)
      update({ allChannelsForConflict: response.items || [] })
    } catch (error) {
      // Fallback to current page data
      update({ allChannelsForConflict: stateRef.current.channels })
    }
  }

  const searchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  function handleSearch() {
    clearTimeout(searchTimeout.current)
    searchTimeout.current = setTimeout(() => {
      update({ pagination: { ...stateRef.current.pagination, page: 1 } })
      void loadChannels()
    }, 300)
  }

  function handlePageChange(page: number) {
    update({ pagination: { ...stateRef.current.pagination, page } })
    void loadChannels()
  }

  function handlePageSizeChange(pageSize: number) {
    update({ pagination: { ...stateRef.current.pagination, page_size: pageSize, page: 1 } })
    void loadChannels()
  }

  function handleSort(key: string, order: 'asc' | 'desc') {
    update({
      sortState: { sort_by: key, sort_order: order },
      pagination: { ...stateRef.current.pagination, page: 1 }
    })
    void loadChannels()
  }

  // ── Dialog ──
  function resetForm() {
    update({
      form: {
        name: '',
        description: '',
        status: 'active',
        restrict_models: false,
        billing_model_source: 'channel_mapped',
        platforms: [],
        apply_pricing_to_account_stats: false,
      },
      activeTab: 'basic',
      ruleAccountNameCache: {},
    })
    ruleAccountSearchRunner.clearAll()
    clearAllRuleAccountSearchState()
  }

  async function openCreateDialog() {
    update({ editingChannel: null })
    resetForm()
    await Promise.all([loadGroups(), loadAllChannelsForConflict()])
    if (compositeOnlyFor(stateRef.current.form.platforms)) {
      selectCompositeSupplier(stateRef.current.form.platforms.find(section => section.platform !== 'composite')?.platform || 'openai')
    }
    update({ showDialog: true })
  }

  async function openEditDialog(channel: Channel) {
    let fullChannel: Channel
    try {
      [fullChannel] = await Promise.all([
        channelsAPI.getById(channel.id),
        loadGroups(),
        loadAllChannelsForConflict(),
      ])
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('admin.channels.updateError', 'Failed to update channel')))
      return
    }
    update({
      editingChannel: fullChannel,
      form: {
        name: fullChannel.name,
        description: fullChannel.description || '',
        status: fullChannel.status,
        restrict_models: fullChannel.restrict_models || false,
        billing_model_source: fullChannel.billing_model_source || 'channel_mapped',
        platforms: apiToForm(fullChannel),
        apply_pricing_to_account_stats: fullChannel.apply_pricing_to_account_stats || false
      }
    })

    // Distribute channel-level rules into per-platform sections
    distributeRulesToPlatforms(fullChannel.account_stats_pricing_rules || [])

    // Populate ruleAccountNameCache for existing rule accounts
    await populateRuleAccountNameCache()

    if (compositeOnlyFor(stateRef.current.form.platforms)) {
      selectCompositeSupplier(stateRef.current.form.platforms.find(section => section.platform !== 'composite')?.platform || 'openai')
    }
    update({ showDialog: true })
  }

  /** Distribute flat channel-level rules into the matching platform section based on group_ids */
  function distributeRulesToPlatforms(apiRules: AccountStatsPricingRule[]) {
    // Build groupID → platform lookup
    const groupPlatformMap = new Map<number, GroupPlatform>()
    for (const g of stateRef.current.allGroups) {
      groupPlatformMap.set(g.id, g.platform)
    }
    const rulesByPlatform = new Map<string, FormPricingRule[]>()

    for (const apiRule of apiRules) {
      // Infer platform from group_ids
      const platforms = new Set<GroupPlatform>()
      for (const gid of apiRule.group_ids || []) {
        const p = groupPlatformMap.get(gid)
        if (p && p !== 'composite') platforms.add(p)
      }
      // If pricing has a platform field, use that as fallback
      if (platforms.size === 0 && apiRule.pricing?.length > 0) {
        const p = apiRule.pricing[0].platform as GroupPlatform | undefined
        if (p) platforms.add(p)
      }
      const targetPlatform = platforms.size >= 1 ? [...platforms][0] : null
      if (!targetPlatform) continue

      if (!stateRef.current.form.platforms.some(s => s.platform === targetPlatform)) continue

      const formRule: FormPricingRule = {
        name: apiRule.name || '',
        group_ids: [...(apiRule.group_ids || [])],
        account_ids: [...(apiRule.account_ids || [])],
        pricing: (apiRule.pricing || []).map(p => ({
          models: [...(p.models || [])],
          billing_mode: p.billing_mode,
          input_price: perTokenToMTok(p.input_price),
          output_price: perTokenToMTok(p.output_price),
          cache_write_price: perTokenToMTok(p.cache_write_price),
          cache_write_1h_price: perTokenToMTok(p.cache_write_1h_price),
          cache_write_12h_price: perTokenToMTok(p.cache_write_12h_price),
          cache_read_price: perTokenToMTok(p.cache_read_price),
          reasoning_effort_multipliers: p.reasoning_effort_multipliers ? { ...p.reasoning_effort_multipliers } : null,
          image_input_price: perTokenToMTok(p.image_input_price),
          image_output_price: perTokenToMTok(p.image_output_price),
          per_request_price: p.per_request_price,
          intervals: apiIntervalsToForm(p.intervals || []),
          time_pricing: createDefaultTimePricingForm()
        } as PricingFormEntry))
      }
      const list = rulesByPlatform.get(targetPlatform) ?? []
      list.push(formRule)
      rulesByPlatform.set(targetPlatform, list)
    }

    if (rulesByPlatform.size === 0) return
    updatePlatforms(platforms => platforms.map(section => {
      const additions = rulesByPlatform.get(section.platform)
      return additions ? { ...section, account_stats_pricing_rules: [...section.account_stats_pricing_rules, ...additions] } : section
    }))
  }

  /** Populate ruleAccountNameCache by fetching account details for all account_ids in rules */
  async function populateRuleAccountNameCache() {
    const allAccountIds = new Set<number>()
    for (const section of stateRef.current.form.platforms) {
      for (const rule of section.account_stats_pricing_rules) {
        for (const id of rule.account_ids) {
          allAccountIds.add(id)
        }
      }
    }
    if (allAccountIds.size === 0) return

    // Fetch account details in parallel (batch of individual getById calls)
    const ids = [...allAccountIds]
    const results = await Promise.allSettled(
      ids.map(id => adminAPI.accounts.getById(id))
    )
    const nextCache = { ...stateRef.current.ruleAccountNameCache }
    for (let i = 0; i < ids.length; i++) {
      const result = results[i]
      if (result.status === 'fulfilled') {
        nextCache[ids[i]] = result.value.name
      }
      // If rejected, the cache won't have the name, so it'll show "#ID" which is acceptable
    }
    update({ ruleAccountNameCache: nextCache })
  }

  function closeDialog() {
    update({ showDialog: false, editingChannel: null })
    resetForm()
  }

  async function handleSubmit() {
    if (stateRef.current.submitting) return
    const form = stateRef.current.form
    if (!form.name.trim()) {
      useAppStore.getState().showError(t('admin.channels.nameRequired', 'Please enter a channel name'))
      return
    }

    // Check for pricing entries with empty models (would be silently skipped)
    for (const section of form.platforms.filter(s => s.enabled)) {
      if (section.group_ids.length === 0 && (section.platform === 'composite' || !compositeSectionFor(form.platforms)?.group_ids.length)) {
        const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
        useAppStore.getState().showError(t('admin.channels.noGroupsSelected', { platform: platformLabel }))
        update({ activeTab: section.platform })
        return
      }
      for (const entry of section.model_pricing) {
        if (entry.models.length === 0) {
          const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
          useAppStore.getState().showError(t('admin.channels.emptyModelsInPricing', { platform: platformLabel }))
          update({ activeTab: section.platform })
          return
        }
      }
    }

    // Check model pattern conflicts per platform (duplicate / wildcard overlap)
    for (const section of form.platforms.filter(s => s.enabled)) {
      // Collect all pricing models for this platform
      const allModels: string[] = []
      for (const entry of section.model_pricing) {
        allModels.push(...entry.models)
      }
      const pricingConflict = findModelConflict(allModels)
      if (pricingConflict) {
        useAppStore.getState().showError(
          t('admin.channels.modelConflict',
            { model1: pricingConflict[0], model2: pricingConflict[1] })
        )
        update({ activeTab: section.platform })
        return
      }
      // Check model mapping source pattern conflicts
      const mappingKeys = Object.keys(section.model_mapping)
      if (mappingKeys.length > 0) {
        const mappingConflict = findModelConflict(mappingKeys)
        if (mappingConflict) {
          useAppStore.getState().showError(
            t('admin.channels.mappingConflict',
              { model1: mappingConflict[0], model2: mappingConflict[1] })
          )
          update({ activeTab: section.platform })
          return
        }
      }
    }

    // 校验 per_request/image 模式必须有价格 (只校验启用的平台)
    for (const section of form.platforms.filter(s => s.enabled)) {
      for (const entry of section.model_pricing) {
        if (entry.models.length === 0) continue
        if ((entry.billing_mode === 'per_request' || entry.billing_mode === 'image') &&
            (entry.per_request_price == null || entry.per_request_price === '') &&
            (!entry.intervals || entry.intervals.length === 0)) {
          useAppStore.getState().showError(t('admin.channels.form.perRequestPriceRequired'))
          return
        }
      }
    }

    // 思考等级倍率同时适用于渠道计价和独立的账号统计计价规则。
    for (const section of form.platforms.filter(s => s.enabled)) {
      const entries = [
        ...section.model_pricing,
        ...section.account_stats_pricing_rules.flatMap(rule => rule.pricing),
      ]
      for (const entry of entries) {
        const error = validateReasoningEffortMultipliers(entry.reasoning_effort_multipliers, t)
        if (!error) continue
        const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
        const modelLabel = entry.models.join(', ') || t('admin.channels.form.unnamed')
        useAppStore.getState().showError(`${platformLabel} - ${modelLabel}: ${error}`)
        update({ activeTab: section.platform })
        return
      }
    }

    // 校验区间合法性（范围、重叠等）
    for (const section of form.platforms.filter(s => s.enabled)) {
      for (const entry of section.model_pricing) {
        if (!isValidPositiveMultiplier(entry.fast_multiplier) ||
            !isValidPositiveMultiplier(entry.flex_multiplier) ||
            !isValidPositiveMultiplier(entry.ultrafast_multiplier)) {
          const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
          const modelLabel = entry.models.join(', ') || t('admin.channels.form.unnamed')
          useAppStore.getState().showError(`${platformLabel} - ${modelLabel}: ${t('admin.channels.form.multiplierPositive')}`)
          update({ activeTab: section.platform })
          return
        }
        if (!entry.intervals || entry.intervals.length === 0) continue
        const intervalErr = validateIntervals(entry.intervals, entry.billing_mode, t)
        if (intervalErr) {
          const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
          const modelLabel = entry.models.join(', ') || t('admin.channels.form.unnamed')
          useAppStore.getState().showError(`${platformLabel} - ${modelLabel}: ${intervalErr}`)
          update({ activeTab: section.platform })
          return
        }
      }
    }

    // 校验时间段定价，并切换到对应平台便于修正
    for (const section of form.platforms.filter(s => s.enabled)) {
      for (const entry of section.model_pricing) {
        const timePricingError = validateTimePricing(entry.time_pricing, t)
        if (timePricingError) {
          const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
          const modelLabel = entry.models.join(', ') || t('admin.channels.form.unnamed')
          useAppStore.getState().showError(`${platformLabel} - ${modelLabel}: ${timePricingError}`)
          update({ activeTab: section.platform })
          return
        }
      }
    }

    const { group_ids, model_pricing, model_mapping, features_config } = formToAPI()
    const editingChannel = stateRef.current.editingChannel

    update({ submitting: true })
    try {
      if (editingChannel) {
        const req: UpdateChannelRequest = {
          name: form.name.trim(),
          description: form.description.trim(),
          status: form.status,
          group_ids,
          model_pricing,
          model_mapping: Object.keys(model_mapping).length > 0 ? model_mapping : {},
          billing_model_source: form.billing_model_source,
          restrict_models: form.restrict_models,
          features_config,
          apply_pricing_to_account_stats: form.apply_pricing_to_account_stats,
          account_stats_pricing_rules: accountStatsRulesToAPI()
        }
        await adminAPI.channels.update(editingChannel.id, req)
        useAppStore.getState().showSuccess(t('admin.channels.updateSuccess', 'Channel updated'))
      } else {
        const req: CreateChannelRequest = {
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          group_ids,
          model_pricing,
          model_mapping: Object.keys(model_mapping).length > 0 ? model_mapping : {},
          billing_model_source: form.billing_model_source,
          restrict_models: form.restrict_models,
          features_config,
          apply_pricing_to_account_stats: form.apply_pricing_to_account_stats,
          account_stats_pricing_rules: accountStatsRulesToAPI()
        }
        await adminAPI.channels.create(req)
        useAppStore.getState().showSuccess(t('admin.channels.createSuccess', 'Channel created'))
      }
      closeDialog()
      void loadChannels()
    } catch (error: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(error, editingChannel
        ? t('admin.channels.updateError', 'Failed to update channel')
        : t('admin.channels.createError', 'Failed to create channel')))
    } finally {
      update({ submitting: false })
    }
  }

  // ── Toggle status ──
  async function toggleChannelStatus(channel: Channel) {
    const newStatus = channel.status === 'active' ? 'disabled' : 'active'
    try {
      await adminAPI.channels.update(channel.id, { status: newStatus })
      if (stateRef.current.filters.status && stateRef.current.filters.status !== newStatus) {
        // Item no longer matches the active filter — reload list
        await loadChannels()
      } else {
        update({
          channels: stateRef.current.channels.map(ch => ch.id === channel.id ? { ...ch, status: newStatus } : ch)
        })
      }
    } catch (error) {
      useAppStore.getState().showError(t('admin.channels.updateError', 'Failed to update channel'))
      console.error('Error toggling channel status:', error)
    }
  }

  // ── Delete ──
  function handleDelete(channel: Channel) {
    update({ deletingChannel: channel, showDeleteDialog: true })
  }

  async function confirmDelete() {
    const deleting = stateRef.current.deletingChannel
    if (!deleting) return

    try {
      await adminAPI.channels.remove(deleting.id)
      useAppStore.getState().showSuccess(t('admin.channels.deleteSuccess', 'Channel deleted'))
      update({ showDeleteDialog: false, deletingChannel: null })
      void loadChannels()
    } catch (error: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('admin.channels.deleteError', 'Failed to delete channel')))
    }
  }

  // ── Lifecycle ──
  useEffect(() => {
    void loadChannels()
    void loadGroups()
    void loadWebSearchGlobalState()
    document.addEventListener('click', handleRuleAccountClickOutside)
    return () => {
      clearTimeout(searchTimeout.current)
      abortController.current?.abort()
      document.removeEventListener('click', handleRuleAccountClickOutside)
      ruleAccountSearchRunner.clearAll()
      clearAllRuleAccountSearchState()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <TablePageLayout actions={<PageHead title={t('admin.channels.title')} description={t('admin.channels.description')} />} filters={<Fragment><div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="filter-bar flex-1">
                    <div className="filter-field filter-field--search">
                      <span className="input-label">{t('common.search')}</span>
                      <div className="relative">
                        <Icon className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" name="search" size="md" />
                        <input className="input pl-10"
                          type="text"
                          placeholder={t('admin.channels.searchChannels', 'Search channels...')}
                          onInput={handleSearch}
                          value={state.searchQuery ?? ''}
                          onChange={($event: any) => { update({ searchQuery: $event.target.value }) }} />
                      </div>
                    </div>
                    <div className="filter-field">
                      <span className="input-label">{t('common.status')}</span>
                      <Select options={statusFilterOptions}
                        placeholder={t('admin.channels.allStatus', 'All Status')}
                        value={state.filters.status}
                        onChange={(v: any) => { update({ filters: { status: v } }); void loadChannels() }} />
                    </div>
                  </div>
                  <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-3 lg:w-auto">
                    <button className="btn btn-secondary" onClick={loadChannels} disabled={state.loading} title={t('common.refresh', 'Refresh')}><Icon className={cls(state.loading ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                    <button className="btn btn-primary" onClick={openCreateDialog}>
                      <Icon className="mr-2" name="plus" size="md" />
                      {" "}
                      {t('admin.channels.createChannel', 'Create Channel')}
                    </button>
                  </div>
                </div></Fragment>}
              table={<Fragment><DataTable columns={columns}
                  data={state.channels}
                  loading={state.loading}
                  serverSideSort={true}
                  defaultSortKey="created_at"
                  defaultSortOrder="desc"
                  onSortChange={handleSort}
                  slots={{ "cell-name": ({ value }: any) => (<Fragment><span className="font-medium text-gray-900 dark:text-white">{value}</span></Fragment>), "cell-description": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value || '-'}</span></Fragment>), "cell-status": ({ row }: any) => (<Fragment><Toggle aria-label={`${t('admin.channels.form.status')} ${row.name}`} modelValue={row.status === 'active'} onChange={() => toggleChannelStatus(row)} /></Fragment>), "cell-group_count": ({ row }: any) => (<Fragment><span className="badge badge-gray">{(row.group_ids || []).length}{" "}{t('admin.channels.groupsUnit', 'groups')}</span></Fragment>), "cell-pricing_count": ({ row }: any) => (<Fragment><span className="badge badge-gray">{(row.model_pricing || []).length}{" "}{t('admin.channels.pricingUnit', 'pricing rules')}</span></Fragment>), "cell-created_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{formatDate(value)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
                      <button className="table-action" onClick={() => openEditDialog(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit', 'Edit')}</span></button>
                      <button className="table-action table-action-danger" onClick={() => handleDelete(row)}>
                        <Icon name="trash" size="sm" />
                        <span className="text-xs">{t('common.delete', 'Delete')}</span>
                      </button>
                    </div></Fragment>), "empty": () => (<Fragment><EmptyStateAdapter title={t('admin.channels.noChannelsYet', 'No Channels Yet')}
                      description={t('admin.channels.createFirstChannel', 'Create your first channel to manage model pricing')}
                      actionText={t('admin.channels.createChannel', 'Create Channel')}
                      onAction={openCreateDialog} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment>{state.pagination.total > 0 ? <Pagination page={state.pagination.page}
                    total={state.pagination.total}
                    pageSize={state.pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <BaseDialog open={state.showDialog}
              title={state.editingChannel ? t('admin.channels.editChannel', 'Edit Channel') : t('admin.channels.createChannel', 'Create Channel')}
              width="extra-wide"
              onClose={closeDialog}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeDialog} type="button">{t('common.cancel', 'Cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="channel-form" disabled={state.submitting}>
                    {state.submitting
                    ? t('common.submitting', 'Submitting...')
                    : state.editingChannel
                      ? t('common.update', 'Update')
                      : t('common.create', 'Create')}
                  </button>
                </div></Fragment>}>
              <div className="channel-dialog-body">
                <div className="card-tabs shrink-0" role="tablist" aria-label={t('admin.channels.form.basicSettings')}>
                  <button className="card-tab"
                    type="button"
                    role="tab"
                    onClick={() => update({ activeTab: 'basic' })}
                    aria-selected={state.activeTab === 'basic'}>{t('admin.channels.form.basicSettings')}</button>
                  {state.form.platforms.filter(s => s.enabled && (!compositeOnly || s.platform === 'composite')).map((section) => (<button className="card-tab group"
                      type="button"
                      role="tab"
                      onClick={() => update({ activeTab: section.platform })}
                      aria-selected={state.activeTab === section.platform}
                      key={section.platform}>
                      <span className={cls(platformTextClass(section.platform))}><PlatformIcon platform={section.platform} size="xs" /></span>
                      <span className={cls(platformTextClass(section.platform))}>{t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))}</span>
                    </button>))}
                </div>
                <form className="flex-1 overflow-y-auto pt-4"
                  id="channel-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                  <div className="modal-section" style={sty({ display: (state.activeTab === 'basic') ? undefined : 'none' })}>
                    <div>
                      <label className="input-label">{t('admin.channels.form.name', 'Name')}{" "}<span className="text-red-500">*</span></label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.channels.form.namePlaceholder', 'Enter channel name')}
                        aria-label={t('admin.channels.form.name')}
                        value={state.form.name ?? ''}
                        onChange={($event: any) => updateForm({ name: $event.target.value })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.channels.form.description', 'Description')}</label>
                      <textarea className="input"
                        rows={2}
                        placeholder={t('admin.channels.form.descriptionPlaceholder', 'Optional description')}
                        value={state.form.description ?? ''}
                        onChange={($event: any) => updateForm({ description: $event.target.value })}></textarea>
                    </div>
                    {state.editingChannel ? <div>
                        <label className="input-label">{t('admin.channels.form.status', 'Status')}</label>
                        <Select options={statusEditOptions} ariaLabel={t('admin.channels.form.status')} value={state.form.status} onChange={(v: any) => updateForm({ status: v })} />
                      </div> : null}
                    <div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          checked={state.form.restrict_models}
                          onChange={($event: any) => updateForm({ restrict_models: $event.target.checked })} />
                        <span className="input-label mb-0">{t('admin.channels.form.restrictModels', 'Restrict Models')}</span>
                      </label>
                      <p className="mt-1 ml-6 text-xs surface-muted">
                        {t('admin.channels.form.restrictModelsHint', 'Require channel, system, or platform fallback pricing. Group and account rules still control model access.')}
                      </p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.channels.form.billingModelSource', 'Billing Basis')}</label>
                      <Select options={billingModelSourceOptions}
                        value={state.form.billing_model_source}
                        onChange={(v: any) => updateForm({ billing_model_source: v })} />
                      <p className="mt-1 text-xs surface-muted">
                        {t('admin.channels.form.billingModelSourceHint', 'Controls which model name is used for pricing lookup')}
                      </p>
                    </div>
                    <div className="space-y-3">
                      <label className="input-label mb-0">{t('admin.channels.form.platformConfig')}</label>
                      <div className="flex flex-wrap gap-2">
                        {platformOrder.map((p) => (<label className={cls("inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors", activePlatforms.includes(p)
                          ? 'bg-primary-50/[0.15] border-primary-300 dark:bg-primary-900/20 dark:border-primary-700'
                          : 'border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover')}
                            key={p}>
                            <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="checkbox"
                              checked={activePlatforms.includes(p)}
                              onChange={() => togglePlatform(p)} />
                            <span className={cls(platformTextClass(p))}><PlatformIcon platform={p} size="xs" /></span>
                            <span className={cls(platformTextClass(p))}>{t('admin.groups.platforms.' + p, catalogPlatformLabel(p))}</span>
                          </label>))}
                      </div>
                    </div>
                    <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="text-sm font-medium surface-muted">{t('admin.channels.form.applyPricingToAccountStats')}</label>
                          <p className="mt-0.5 text-xs surface-muted">{t('admin.channels.form.applyPricingToAccountStatsDesc')}</p>
                        </div>
                        <Toggle modelValue={state.form.apply_pricing_to_account_stats}
                          onChange={($event: any) => updateForm({ apply_pricing_to_account_stats: $event })} />
                      </div>
                    </div>
                  </div>
                  {state.form.platforms.map((section, sIdx) => (<div className="modal-section"
                      style={sty({ display: (section.enabled && (state.activeTab === section.platform || (state.activeTab === 'composite' && section.platform === state.compositeSupplier))) ? undefined : 'none' })}
                      key={'tab-' + section.platform}>
                      {section.platform === 'composite' ? <div className="space-y-3">
                          <p className="input-hint">{t('nativeAccess.channelHint')}</p>
                          <label>
                            <span className="input-label">{t('billingRates.editor.choosePlatform')}</span>
                            <Select value={state.compositeSupplier} options={supplierOptions} onChange={selectCompositeSupplier} />
                          </label>
                        </div> : null}
                      {section.platform === 'composite' || !compositeOnly ? <div>
                          <label className="input-label text-xs">
                            {t('admin.channels.form.groups', 'Associated Groups')}
                            {" "}
                            <span className="text-red-500">*</span>
                            {section.group_ids.length > 0 ? <span className="ml-1 font-normal surface-muted">{" ("}{t('admin.channels.form.selectedCount', { count: section.group_ids.length })}{") "}</span> : null}
                          </label>
                          <div className="max-h-40 overflow-auto surface-subcard p-2">
                            {state.groupsLoading ? <div className="py-2 text-center text-xs surface-muted">{t('common.loading', 'Loading...')}</div> : getGroupsForPlatform(section.platform).length === 0 ? <div className="py-2 text-center text-xs surface-muted">{t('admin.channels.form.noGroupsAvailable', 'No groups available')}</div> : <div className="flex flex-wrap gap-1">
                                {getGroupsForPlatform(section.platform).map((group) => (<label className={cls("inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--surface-edge)] px-2 py-1 text-xs transition-colors hover:surface-hover", [
                            section.group_ids.includes(group.id) ? 'bg-primary-50/[0.15] border-primary-300 dark:bg-primary-900/20 dark:border-primary-700' : '',
                            isGroupInOtherChannel(group.id, section.platform) ? 'opacity-40' : ''
                          ])}
                                    key={group.id}>
                                    <input className="h-3 w-3 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                      type="checkbox"
                                      checked={section.group_ids.includes(group.id)}
                                      disabled={isGroupInOtherChannel(group.id, section.platform)}
                                      onChange={() => toggleGroupInSection(sIdx, group.id)} />
                                    <span className={cls(['font-medium', platformTextClass(group.platform)])}>{group.name}</span>
                                    <span className={cls(['rounded-md px-1 py-0 text-[10px]', platformBadgeLightClass(group.platform)])}>{group.rate_multiplier}x</span>
                                    <span className="text-[10px] surface-muted">{group.account_count || 0}</span>
                                    {isGroupInOtherChannel(group.id, section.platform) ? <span className="text-[10px] surface-muted">{getGroupInOtherChannelLabel(group.id)}</span> : null}
                                  </label>))}
                              </div>}
                          </div>
                        </div> : null}
                      {section.platform !== 'composite' ? <Fragment>{WEB_SEARCH_EMULATION_PLATFORMS.has(section.platform) && state.webSearchGlobalEnabled ? <div className="border-t border-[var(--surface-edge)] pt-3">
                              <div className="flex items-center justify-between gap-4">
                                <div>
                                  <label className="text-xs font-medium surface-muted">{t('admin.channels.form.webSearchEmulation')}</label>
                                  <p className="mt-0.5 text-[11px] text-red-500 dark:text-red-400">{t('admin.channels.form.webSearchEmulationHint')}</p>
                                </div>
                                <Toggle aria-label={t('admin.channels.form.webSearchEmulation')}
                                  modelValue={section.web_search_emulation}
                                  onChange={(v: any) => updateSection(sIdx, current => ({ ...current, web_search_emulation: v }))} />
                              </div>
                            </div> : null}{section.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] pt-3">
                              <div className="flex items-center justify-between gap-4">
                                <div>
                                  <label className="text-xs font-medium surface-muted">{t('admin.channels.form.codexImageGenerationBridge')}</label>
                                  <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">{t('admin.channels.form.codexImageGenerationBridgeHint')}</p>
                                </div>
                                <Toggle modelValue={section.codex_image_generation_bridge} onChange={(v: any) => updateSection(sIdx, current => ({ ...current, codex_image_generation_bridge: v }))} />
                              </div>
                            </div> : null}{section.platform === 'anthropic' ? <div className="border-t border-[var(--surface-edge)] pt-3">
                              <div className="flex items-center justify-between gap-4">
                                <div>
                                  <label className="text-xs font-medium surface-muted">{t('admin.channels.form.bedrockCCCompat')}</label>
                                  <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">{t('admin.channels.form.bedrockCCCompatHint')}</p>
                                </div>
                                <Toggle modelValue={section.bedrock_cc_compat} onChange={(v: any) => updateSection(sIdx, current => ({ ...current, bedrock_cc_compat: v }))} />
                              </div>
                            </div> : null}<div>
                            <div className="mb-1 flex items-center justify-between">
                              <label className="input-label text-xs mb-0">{t('admin.channels.form.modelMapping', 'Model Mapping')}</label>
                              <button className="text-xs text-primary-600 hover:text-primary-700 surface-control"
                                type="button"
                                aria-label={`${t('common.add')} ${t('admin.channels.form.modelMapping')}`}
                                onClick={() => addMappingEntry(sIdx)}>{" + "}{t('common.add', 'Add')}</button>
                            </div>
                            {Object.keys(section.model_mapping).length === 0 ? <div className="state-card surface-subcard border-dashed p-2 text-xs surface-muted">{t('admin.channels.form.noMappingRules', 'No mapping rules. Click "Add" to create one.')}</div> : <div className="space-y-1">
                                {Object.entries(section.model_mapping).map(([srcModel, targetModel]) => (<div className="flex items-center gap-2" key={srcModel}>
                                    <input className={cls("input flex-1 text-xs", platformTextClass(section.platform))}
                                      defaultValue={srcModel}
                                      type="text"
                                      placeholder={t('admin.channels.form.mappingSource', 'Source model')}
                                      aria-label={t('admin.channels.form.mappingSource')}
                                      onBlur={($event: any) => renameMappingKey(sIdx, String(srcModel), ($event.target as HTMLInputElement).value)} />
                                    <span className="text-xs surface-muted">→</span>
                                    <input className={cls("input flex-1 text-xs", platformTextClass(section.platform))}
                                      value={targetModel}
                                      type="text"
                                      placeholder={t('admin.channels.form.mappingTarget', 'Target model')}
                                      aria-label={t('admin.channels.form.mappingTarget')}
                                      onInput={($event: any) => updateMappingTarget(sIdx, String(srcModel), ($event.target as HTMLInputElement).value)} />
                                    <button className="rounded p-0.5 hover:text-red-500 surface-control surface-muted"
                                      type="button"
                                      onClick={() => removeMappingEntry(sIdx, String(srcModel))}><Icon name="trash" size="sm" /></button>
                                  </div>))}
                              </div>}
                          </div><div>
                            <div className="mb-1 flex items-center justify-between">
                              <label className="input-label text-xs mb-0">{t('admin.channels.form.modelPricing', 'Model Pricing')}</label>
                              <div className="flex items-center gap-2">
                                {supportsPricingModelSync(section.platform) ? <button className="text-xs hover:text-primary-600 disabled:opacity-50 surface-control surface-muted"
                                    type="button"
                                    onClick={() => syncLatestModels(sIdx)}
                                    disabled={!!state.syncingPlatform}>
                                    {state.syncingPlatform === section.platform ? t('admin.channels.form.syncingModels') : t('admin.channels.form.syncLatestModels')}
                                  </button> : null}
                                <button className="text-xs text-primary-600 hover:text-primary-700 surface-control"
                                  type="button"
                                  aria-label={`${t('common.add')} ${t('admin.channels.form.modelPricing')}`}
                                  onClick={() => addPricingEntry(sIdx)}>{" + "}{t('common.add', 'Add')}</button>
                              </div>
                            </div>
                            {section.model_pricing.length === 0 ? <div className="state-card surface-subcard border-dashed p-2 text-xs surface-muted">
                                {t('admin.channels.form.noPricingRules', 'No pricing rules yet. Click "Add" to create one.')}
                              </div> : <div className="space-y-2">
                                {section.model_pricing.map((entry, idx) => (<PricingEntryCard entry={entry}
                                    platform={section.platform}
                                    enableTimePricing
                                    enableTierMultipliers
                                    onUpdate={($event: any) => updatePricingEntry(sIdx, idx, $event)}
                                    onRemove={() => removePricingEntry(sIdx, idx)}
                                    onSplit={($event: any) => splitPricingEntry(sIdx, idx, $event)}
                                    key={idx} />))}
                              </div>}
                          </div><GroupModelRateLink groups={state.allGroups.filter(group => section.group_ids.includes(group.id))} /><div className="mt-4 border-t border-[var(--surface-edge)] pt-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <h4 className="text-sm font-medium surface-muted">{t('admin.channels.form.accountStatsPricingRules')}</h4>
                              <button className="rounded-lg border border-primary-300 px-3 py-1 text-xs font-medium text-primary-600 hover:bg-primary-50/25 dark:border-primary-600 dark:text-primary-400 dark:hover:bg-primary-900/20 surface-control"
                                type="button"
                                aria-label={`${t('common.add')} ${t('admin.channels.form.accountStatsPricingRules')}`}
                                onClick={() => addAccountStatsRule(sIdx)}>{" + "}{t('admin.channels.form.addRule')}</button>
                            </div>
                            {section.account_stats_pricing_rules.length === 0 ? <p className="text-xs italic surface-muted">{t('admin.channels.form.noRulesConfigured')}</p> : null}
                            {section.account_stats_pricing_rules.map((rule, ruleIndex) => (<div className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" key={ruleIndex}>
                                <div className="flex items-center justify-between">
                                  <input className="bg-transparent text-sm font-medium placeholder:text-gray-400 outline-hidden surface-muted"
                                    placeholder={t('admin.channels.form.ruleName')}
                                    value={rule.name ?? ''}
                                    onChange={($event: any) => updateRule(sIdx, ruleIndex, current => ({ ...current, name: $event.target.value }))} />
                                  <button className="text-xs text-red-500 hover:text-red-700 surface-control"
                                    type="button"
                                    onClick={() => removeAccountStatsRule(sIdx, ruleIndex)}>{t('common.delete')}</button>
                                </div>
                                <div>
                                  <label className="text-xs surface-muted">{t('admin.channels.form.ruleGroups')}</label>
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {sectionGroupIds(section).map((gid) => (<label className={cls("inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors", rule.group_ids.includes(gid)
                              ? 'border-primary-300 bg-primary-50/[0.15] dark:border-primary-700 dark:bg-primary-900/20'
                              : 'border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover')}
                                        key={gid}>
                                        <input className="h-3 w-3 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                          type="checkbox"
                                          checked={rule.group_ids.includes(gid)}
                                          onChange={() => updateRule(sIdx, ruleIndex, current => ({
                                            ...current,
                                            group_ids: current.group_ids.includes(gid)
                                              ? current.group_ids.filter(id => id !== gid)
                                              : [...current.group_ids, gid]
                                          }))} />
                                        <span className={cls(['font-medium', platformTextClass(section.platform)])}>{getGroupNameById(gid)}</span>
                                      </label>))}
                                  </div>
                                  {section.group_ids.length === 0 ? <p className="mt-1 text-xs surface-muted">{t('admin.channels.form.noGroupsInChannel')}</p> : null}
                                </div>
                                <div>
                                  <label className="text-xs surface-muted">{t('admin.channels.form.ruleAccounts')}</label>
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {rule.account_ids.map((accountId) => (<span className="inline-flex items-center gap-1 rounded-md border border-primary-300 bg-primary-50/[0.15] px-2 py-0.5 text-xs dark:border-primary-700 dark:bg-primary-900/20"
                                        key={accountId}>
                                        <span className={cls(['font-medium', platformTextClass(section.platform)])}>{getRuleAccountLabel(accountId)}</span>
                                        <button className="hover:text-red-500 surface-control surface-muted"
                                          type="button"
                                          onClick={() => removeRuleAccount(sIdx, ruleIndex, accountId)}><Icon name="x" size="xs" /></button>
                                      </span>))}
                                  </div>
                                  <div className="relative mt-1 rule-account-search-container">
                                    <input className="input text-sm"
                                      type="text"
                                      placeholder={t('admin.channels.form.searchAccountPlaceholder')}
                                      aria-label={t('admin.channels.form.searchAccountPlaceholder')}
                                      onInput={($event: any) => onRuleAccountSearchInput(section.platform, ruleIndex, $event.target.value)}
                                      onFocus={() => onRuleAccountSearchFocus(section.platform, ruleIndex)}
                                      value={state.ruleAccountSearchKeyword[`${section.platform}-${ruleIndex}`] ?? ''}
                                      onChange={($event: any) => update({ ruleAccountSearchKeyword: { ...stateRef.current.ruleAccountSearchKeyword, [`${section.platform}-${ruleIndex}`]: $event.target.value } })} />
                                    {state.showRuleAccountDropdown[`${section.platform}-${ruleIndex}`] && (state.ruleAccountSearchResults[`${section.platform}-${ruleIndex}`]?.length ?? 0) > 0 ? <div className="absolute z-50 mt-1 max-h-48 w-full overflow-auto rounded-lg border shadow-lg border-[var(--surface-edge)] surface-panel">
                                        {state.ruleAccountSearchResults[`${section.platform}-${ruleIndex}`].map((account) => (<button className={cls("w-full px-3 py-2 text-left text-sm hover:surface-hover surface-control", { 'opacity-50': rule.account_ids.includes(account.id) })}
                                            type="button"
                                            onClick={() => selectRuleAccount(sIdx, ruleIndex, account, section.platform)}
                                            disabled={rule.account_ids.includes(account.id)}
                                            key={account.id}>
                                            <span className={cls(platformTextClass(account.platform))}>{account.name}</span>
                                            <span className="ml-2 text-xs surface-muted">#{account.id}</span>
                                          </button>))}
                                      </div> : null}
                                  </div>
                                  <p className="mt-1 text-xs surface-muted">{t('admin.channels.form.ruleAccountsHint')}</p>
                                </div>
                                <div>
                                  <div className="mb-1 flex items-center justify-between">
                                    <label className="text-xs surface-muted">{t('admin.channels.form.ruleModelPricing')}</label>
                                    <button className="text-xs text-primary-600 hover:text-primary-700 surface-control"
                                      type="button"
                                      aria-label={`${t('common.add')} ${t('admin.channels.form.ruleModelPricing')}`}
                                      onClick={() => addRulePricingEntry(sIdx, ruleIndex)}>{" + "}{t('common.add')}</button>
                                  </div>
                                  {rule.pricing.length === 0 ? <div className="state-card surface-subcard border-dashed p-2 text-xs surface-muted">{t('admin.channels.form.noPricingRules')}</div> : <div className="space-y-2">
                                      {rule.pricing.map((entry, pIdx) => (<PricingEntryCard entry={entry}
                                          platform={section.platform}
                                          onUpdate={($event: any) => updateRulePricingEntry(sIdx, ruleIndex, pIdx, $event)}
                                          onRemove={() => removeRulePricingEntry(sIdx, ruleIndex, pIdx)}
                                          onSplit={($event: any) => splitRulePricingEntry(sIdx, ruleIndex, pIdx, $event)}
                                          key={pIdx} />))}
                                    </div>}
                                </div>
                              </div>))}
                          </div></Fragment> : null}
                    </div>))}
                </form>
              </div>
            </BaseDialog>
      <ConfirmDialog open={state.showDeleteDialog}
              title={t('admin.channels.deleteChannel', 'Delete Channel')}
              message={deleteConfirmMessage}
              confirmText={t('common.delete', 'Delete')}
              cancelText={t('common.cancel', 'Cancel')}
              danger={true}
              onConfirm={confirmDelete}
              onClose={() => update({ showDeleteDialog: false })} />
    </>
  )
}
