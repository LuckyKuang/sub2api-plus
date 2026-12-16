/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ChannelsView.vue
import { useSetup, ref, reactive, computed, onMounted, onUnmounted, useI18n, cls, sty, vFor, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import { adminAPI } from '@/api/admin'
import channelsAPI from '@/api/admin/channels'
import type { Channel, ChannelModelPricing, CreateChannelRequest, UpdateChannelRequest, AccountStatsPricingRule } from '@/api/admin/channels'
import type { PricingFormEntry } from '@/components/admin/channel/types'
import { apiIntervalsToForm, apiTimePricingToForm, buildSyncedPricingEntries, createDefaultTimePricingForm, filterAlreadyCoveredModels, findModelConflict, formIntervalsToAPI, formReasoningEffortMultipliersToAPI, formTimePricingToAPI, isValidPositiveMultiplier, mTokToPerToken, perTokenToMTok, referenceToPricingRule, validateIntervals, validateReasoningEffortMultipliers, validateTimePricing } from '@/components/admin/channel/types'
import type { AdminGroup, GroupPlatform } from '@/types'
import type { Column } from '@/components/common/types'
import { platformTextClass, platformBadgeLightClass, platformLabel as catalogPlatformLabel } from '@/utils/platformColors'
import { listPlatformIds, supportsPricingModelSync } from '@/constants/platformCatalog'
import { getPersistedPageSize } from '@/composables/usePersistedPageSize'
import { createKeyedDebouncedSearch } from '@/composables/useKeyedDebouncedSearch'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable } from '@/components/common/DataTable'
import { Toggle } from '@/components/common/Toggle'
import VueEmptyState from '@/components/common/VueEmptyState'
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

export default function ChannelsView() {
  const $s = useSetup(() => {


    const { t } = useI18n()
    const appStore = useAppStore()

    // Web Search global enabled state (loaded once on mount)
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

    const webSearchGlobalEnabled = ref(false)
    async function loadWebSearchGlobalState() {
      try {
        const cfg = await adminAPI.settings.getWebSearchEmulationConfig()
        webSearchGlobalEnabled.value = cfg?.enabled === true && (cfg?.providers?.length ?? 0) > 0
      } catch (err: unknown) {
        console.warn('Failed to load web search global state:', err)
        webSearchGlobalEnabled.value = false
      }
    }

    // ── Form-level pricing rule type (per-platform) ──

    // ── Platform Section type ──

    // ── Table columns ──
    const columns = computed<Column[]>(() => [
      { key: 'name', label: t('admin.channels.columns.name', 'Name'), sortable: true },
      { key: 'description', label: t('admin.channels.columns.description', 'Description'), sortable: false },
      { key: 'status', label: t('admin.channels.columns.status', 'Status'), sortable: true },
      { key: 'group_count', label: t('admin.channels.columns.groups', 'Groups'), sortable: false },
      { key: 'pricing_count', label: t('admin.channels.columns.pricing', 'Pricing'), sortable: false },
      { key: 'created_at', label: t('admin.channels.columns.createdAt', 'Created'), sortable: true },
      { key: 'actions', label: t('admin.channels.columns.actions', 'Actions'), sortable: false }
    ])

    const statusFilterOptions = computed(() => [
      { value: '', label: t('admin.channels.allStatus', 'All Status') },
      { value: 'active', label: t('admin.channels.statusActive', 'Active') },
      { value: 'disabled', label: t('admin.channels.statusDisabled', 'Disabled') }
    ])

    const statusEditOptions = computed(() => [
      { value: 'active', label: t('admin.channels.statusActive', 'Active') },
      { value: 'disabled', label: t('admin.channels.statusDisabled', 'Disabled') }
    ])

    const billingModelSourceOptions = computed(() => [
      { value: 'channel_mapped', label: t('admin.channels.form.billingModelSourceChannelMapped', 'Bill by channel-mapped model') },
      { value: 'requested', label: t('admin.channels.form.billingModelSourceRequested', 'Bill by requested model') },
      { value: 'upstream', label: t('admin.channels.form.billingModelSourceUpstream', 'Bill by final upstream model') },
      { value: 'response_model', label: t('admin.channels.form.billingModelSourceResponse', 'Bill by upstream response model') }
    ])

    // ── State ──
    const channels = ref<Channel[]>([])
    const loading = ref(false)
    const searchQuery = ref('')
    const filters = reactive({ status: '' })
    const pagination = reactive({
      page: 1,
      page_size: getPersistedPageSize(),
      total: 0
    })
    const sortState = reactive({
      sort_by: 'created_at',
      sort_order: 'desc' as 'asc' | 'desc'
    })

    // Dialog state
    const showDialog = ref(false)
    const editingChannel = ref<Channel | null>(null)
    const submitting = ref(false)
    const showDeleteDialog = ref(false)
    const deletingChannel = ref<Channel | null>(null)
    const activeTab = ref<string>('basic')

    // Groups
    const allGroups = ref<AdminGroup[]>([])
    const groupsLoading = ref(false)

    // All channels for group-conflict detection (independent of current page)
    const allChannelsForConflict = ref<Channel[]>([])

    // Form data
    const form = reactive({
      name: '',
      description: '',
      status: 'active',
      restrict_models: false,
      billing_model_source: 'channel_mapped' as string,
      platforms: [] as PlatformSection[],
      apply_pricing_to_account_stats: false,
    })

    let abortController: AbortController | null = null

    // ── Platform config ──
    // 平台清单中的全部具体平台（展示顺序）。
    const platformOrder = computed<GroupPlatform[]>(() => ['composite', ...listPlatformIds()])
    const compositeSupplier = ref<GroupPlatform>('openai')
    const compositeSection = computed(() => form.platforms.find(section => section.enabled && section.platform === 'composite'))
    const compositeOnly = computed(() => !!compositeSection.value && !form.platforms.some(section => section.enabled && section.platform !== 'composite' && section.group_ids.length > 0))
    const supplierOptions = computed(() => listPlatformIds().map(value => ({ value, label: catalogPlatformLabel(value) })))
    function selectCompositeSupplier(value: string | number | boolean | null) {
      if (!value || !listPlatformIds().includes(value as GroupPlatform)) return
      compositeSupplier.value = value as GroupPlatform
      if (!form.platforms.some(section => section.platform === value)) addPlatformSection(value as GroupPlatform)
      else form.platforms.find(section => section.platform === value)!.enabled = true
    }
    function sectionGroupIds(section: PlatformSection): number[] {
      return [...new Set([...section.group_ids, ...(compositeSection.value?.group_ids ?? [])])]
    }

    // ── Helpers ──
    function formatDate(value: string): string {
      if (!value) return '-'
      return new Date(value).toLocaleDateString()
    }

    // ── Platform section helpers ──
    const activePlatforms = computed(() => form.platforms.filter(s => s.enabled).map(s => s.platform))

    function addPlatformSection(platform: GroupPlatform) {
      form.platforms.push({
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
      })
    }

    function togglePlatform(platform: GroupPlatform) {
      const section = form.platforms.find(s => s.platform === platform)
      if (section) {
        section.enabled = !section.enabled
        if (!section.enabled && activeTab.value === platform) {
          activeTab.value = 'basic'
        }
      } else {
        addPlatformSection(platform)
      }
      if (platform === 'composite' && compositeSection.value) selectCompositeSupplier(compositeSupplier.value)
    }

    function getGroupsForPlatform(platform: GroupPlatform): AdminGroup[] {
      return allGroups.value.filter(
        g => g.platform === platform
      )
    }

    // ── Group helpers ──
    const groupToChannelMap = computed(() => {
      const map = new Map<number, Channel>()
      for (const ch of allChannelsForConflict.value) {
        if (editingChannel.value && ch.id === editingChannel.value.id) continue
        for (const gid of ch.group_ids || []) {
          map.set(gid, ch)
        }
      }
      return map
    })

    function isGroupInOtherChannel(groupId: number, _platform: string): boolean {
      return groupToChannelMap.value.has(groupId)
    }

    function getGroupChannelName(groupId: number): string {
      return groupToChannelMap.value.get(groupId)?.name || ''
    }

    function getGroupInOtherChannelLabel(groupId: number): string {
      const name = getGroupChannelName(groupId)
      return t('admin.channels.form.inOtherChannel', { name }, `In "${name}"`)
    }

    const deleteConfirmMessage = computed(() => {
      const name = deletingChannel.value?.name || ''
      return t(
        'admin.channels.deleteConfirm',
        { name },
        `Are you sure you want to delete channel "${name}"? This action cannot be undone.`
      )
    })

    function toggleGroupInSection(sectionIdx: number, groupId: number) {
      const section = form.platforms[sectionIdx]
      const idx = section.group_ids.indexOf(groupId)
      if (idx >= 0) {
        section.group_ids.splice(idx, 1)
      } else {
        section.group_ids.push(groupId)
      }
    }

    // ── Pricing helpers ──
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

    function addPricingEntry(sectionIdx: number) {
      form.platforms[sectionIdx].model_pricing.push(emptyPricingEntry())
    }

    const syncingPlatform = ref<string | null>(null)

    async function syncLatestModels(sectionIdx: number) {
      const section = form.platforms[sectionIdx]
      if (!section || syncingPlatform.value || !supportsPricingModelSync(section.platform)) return
      const platform = section.platform
      syncingPlatform.value = platform
      try {
        const result = await adminAPI.channels.syncPricingModels(platform)
        // 只新建本平台还没有覆盖的型号：精确匹配与通配符规则都要算，否则重复同步
        // 或已有 `claude-*` 规则时会建出重复条目。
        const newModels = filterAlreadyCoveredModels(
          result.models.map(ref => ref.model),
          form.platforms[sectionIdx].model_pricing,
        )
        if (newModels.length === 0) {
          appStore.showSuccess(t('admin.channels.form.syncModelsAlreadyUpToDate'))
          return
        }

        const newModelSet = new Set(newModels)
        // 每个模型一条独立规则，各自带自己的官方价（同步每次都会新鲜返回）。
        const rules = buildSyncedPricingEntries(
          result.models.filter(ref => newModelSet.has(ref.model)),
        )
        for (const rule of rules) {
          form.platforms[sectionIdx].model_pricing.push(rule.entry)
        }

        const priced = rules.filter(rule => rule.reference.status === 'priced').length
        const needsPricing = rules.length - priced
        if (needsPricing > 0) {
          appStore.showSuccess(
            t('admin.channels.form.syncModelsPartial', { count: newModels.length, priced, needsPricing })
          )
        } else {
          appStore.showSuccess(t('admin.channels.form.syncModelsSuccess', { count: newModels.length }))
        }
        if (result.refresh_status === 'stale' || result.warning_code) {
          appStore.showWarning(t('admin.channels.form.syncModelsStaleCatalog'))
        }
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('admin.channels.form.syncModelsError')))
      } finally {
        syncingPlatform.value = null
      }
    }

    function updatePricingEntry(sectionIdx: number, idx: number, updated: PricingFormEntry) {
      form.platforms[sectionIdx].model_pricing.splice(idx, 1, updated)
    }

    function removePricingEntry(sectionIdx: number, idx: number) {
      form.platforms[sectionIdx].model_pricing.splice(idx, 1)
    }

    /**
     * 一次粘贴多个模型时，把多出来的模型拆成独立规则。
     * 不拆分就只能给它们填同一套价（一条规则本来就是一套价）。
     * 拆分出的每个模型都要独立查一次参考价：早期实现只查第一个型号，
     * 其余型号拿到的是第一条规则的空价或第一个型号的价。
     */
    async function splitPricingEntry(sectionIdx: number, idx: number, models: string[]) {
      const entries = form.platforms[sectionIdx].model_pricing
      const source = entries[idx]
      if (!source || !models.length) return
      const platform = form.platforms[sectionIdx].platform
      const additions = await Promise.all(models.map(model => resolveSplitEntry(platform, model)))
      entries.splice(idx + 1, 0, ...additions)
    }

    async function splitRulePricingEntry(platform: string, rule: { pricing: PricingFormEntry[] }, pIdx: number, models: string[]) {
      const source = rule.pricing[pIdx]
      if (!source || !models.length) return
      const additions = await Promise.all(models.map(model => resolveSplitEntry(platform, model)))
      rule.pricing.splice(pIdx + 1, 0, ...additions)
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
      const mapping = form.platforms[sectionIdx].model_mapping
      let key = ''
      let i = 1
      while (key === '' || key in mapping) {
        key = `model-${i}`
        i++
      }
      mapping[key] = ''
    }

    function removeMappingEntry(sectionIdx: number, key: string) {
      delete form.platforms[sectionIdx].model_mapping[key]
    }

    function renameMappingKey(sectionIdx: number, oldKey: string, newKey: string) {
      newKey = newKey.trim()
      if (!newKey || newKey === oldKey) return
      const mapping = form.platforms[sectionIdx].model_mapping
      if (newKey in mapping) return
      const value = mapping[oldKey]
      delete mapping[oldKey]
      mapping[newKey] = value
    }

    // ── Account Stats Pricing helpers ──
    function addAccountStatsRule(sectionIdx: number) {
      form.platforms[sectionIdx].account_stats_pricing_rules.push({
        name: '',
        group_ids: [],
        account_ids: [],
        pricing: []
      })
    }

    function addRulePricingEntry(sectionIdx: number, ruleIndex: number) {
      form.platforms[sectionIdx].account_stats_pricing_rules[ruleIndex].pricing.push(emptyPricingEntry())
    }

    function removeAccountStatsRule(sectionIdx: number, ruleIndex: number) {
      form.platforms[sectionIdx].account_stats_pricing_rules.splice(ruleIndex, 1)
      // Clear all search state since indices shift after removal
      ruleAccountSearchRunner.clearAll()
      clearAllRuleAccountSearchState()
    }

    function removeRulePricingEntry(sectionIdx: number, ruleIndex: number, pricingIndex: number) {
      form.platforms[sectionIdx].account_stats_pricing_rules[ruleIndex].pricing.splice(pricingIndex, 1)
    }

    function getGroupNameById(groupId: number): string {
      const group = allGroups.value.find(g => g.id === groupId)
      return group ? group.name : `#${groupId}`
    }

    // ── Account search for pricing rules ──

    const ruleAccountSearchKeyword = ref<Record<string, string>>({})
    const ruleAccountSearchResults = ref<Record<string, SimpleAccount[]>>({})
    const showRuleAccountDropdown = ref<Record<string, boolean>>({})
    // Cache: account ID → name, populated when search results are selected
    const ruleAccountNameCache = ref<Record<number, string>>({})

    const ruleAccountSearchRunner = createKeyedDebouncedSearch<SimpleAccount[]>(() => ({
      delay: 300,
      search: async (keyword, { key, signal }) => {
        const platform = key.split('-')[0]
        const res = await adminAPI.accounts.list(1, 20, { platform, search: keyword }, { signal })
        return res.items.map(a => ({ id: a.id, name: a.name, platform: a.platform }))
      },
      onSuccess: (key: string, result: SimpleAccount[]) => { ruleAccountSearchResults.value = { ...ruleAccountSearchResults.value, [key]: result } },
      onError: (key: string) => { ruleAccountSearchResults.value = { ...ruleAccountSearchResults.value, [key]: [] } },
    }))

    function onRuleAccountSearchInput(platform: string, ruleIndex: number, keyword: string) {
      const key = `${platform}-${ruleIndex}`
      showRuleAccountDropdown.value = { ...showRuleAccountDropdown.value, [key]: true }
      ruleAccountSearchRunner.trigger(key, keyword)
    }

    function onRuleAccountSearchFocus(platform: string, ruleIndex: number) {
      const key = `${platform}-${ruleIndex}`
      showRuleAccountDropdown.value = { ...showRuleAccountDropdown.value, [key]: true }
      if (!ruleAccountSearchResults.value[key]?.length) {
        ruleAccountSearchRunner.trigger(key, ruleAccountSearchKeyword.value[key] || '')
      }
    }

    function selectRuleAccount(
      rule: { account_ids: number[] },
      account: SimpleAccount,
      platform: string,
      ruleIndex: number,
    ) {
      if (!rule.account_ids.includes(account.id)) {
        rule.account_ids = [...rule.account_ids, account.id]
        ruleAccountNameCache.value = { ...ruleAccountNameCache.value, [account.id]: account.name }
      }
      const key = `${platform}-${ruleIndex}`
      ruleAccountSearchKeyword.value = { ...ruleAccountSearchKeyword.value, [key]: '' }
      showRuleAccountDropdown.value = { ...showRuleAccountDropdown.value, [key]: false }
    }

    function removeRuleAccount(rule: { account_ids: number[] }, accountId: number) {
      const idx = rule.account_ids.indexOf(accountId)
      if (idx !== -1) rule.account_ids = rule.account_ids.filter((_, index) => index !== idx)
    }

    function getRuleAccountLabel(accountId: number): string {
      const name = ruleAccountNameCache.value[accountId]
      return name ? `${name} #${accountId}` : `#${accountId}`
    }

    function handleRuleAccountClickOutside(event: MouseEvent) {
      const target = event.target as HTMLElement
      if (!target.closest('.rule-account-search-container')) {
        Object.keys(showRuleAccountDropdown.value).forEach(key => {
          showRuleAccountDropdown.value[key] = false
        })
      }
    }

    function clearAllRuleAccountSearchState() {
      ruleAccountSearchKeyword.value = {}
      ruleAccountSearchResults.value = {}
      showRuleAccountDropdown.value = {}
    }

    function accountStatsRulesToAPI(): AccountStatsPricingRule[] {
      const rules: AccountStatsPricingRule[] = []
      for (const section of form.platforms) {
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
      const group_ids: number[] = []
      const model_pricing: ChannelModelPricing[] = []
      const model_mapping: Record<string, Record<string, string>> = {}
      // Preserve existing features_config fields not managed by the form
      const featuresConfig: Record<string, unknown> = editingChannel.value?.features_config
        ? { ...editingChannel.value.features_config }
        : {}

      for (const section of form.platforms) {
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
      for (const section of form.platforms) {
        if (!WEB_SEARCH_EMULATION_PLATFORMS.has(section.platform)) continue
        wsEmulation[section.platform] = section.enabled ? !!section.web_search_emulation : false
      }
      if (Object.keys(wsEmulation).length > 0) {
        featuresConfig.web_search_emulation = wsEmulation
      } else {
        delete featuresConfig.web_search_emulation
      }

      const codexImageGenerationBridge: Record<string, boolean> = {}
      for (const section of form.platforms) {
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
      featuresConfig.bedrock_cc_compat = form.platforms.some(
        section => section.enabled && section.platform === 'anthropic' && section.bedrock_cc_compat
      )

      return { group_ids: uniqueGroupIds, model_pricing, model_mapping, features_config: featuresConfig }
    }

    function apiToForm(channel: Channel): PlatformSection[] {
      // Build a map: groupID → platform
      const groupPlatformMap = new Map<number, GroupPlatform>()
      for (const g of allGroups.value) {
        groupPlatformMap.set(g.id, g.platform)
      }

      // Determine which platforms are active (from groups + pricing + mapping)
      const activePlatforms = new Set<GroupPlatform>()
      for (const gid of channel.group_ids || []) {
        const p = groupPlatformMap.get(gid)
        if (p) {
          activePlatforms.add(p)
        }
      }
      for (const p of channel.model_pricing || []) {
        if (p.platform) activePlatforms.add(p.platform as GroupPlatform)
      }
      for (const p of Object.keys(channel.model_mapping || {})) {
        if (platformOrder.value.includes(p as GroupPlatform)) activePlatforms.add(p as GroupPlatform)
      }

      // Build sections in platform order
      const sections: PlatformSection[] = []
      for (const platform of platformOrder.value) {
        if (!activePlatforms.has(platform)) continue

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
    async function loadChannels() {
      if (abortController) abortController.abort()
      const ctrl = new AbortController()
      abortController = ctrl
      loading.value = true

      try {
        const response = await adminAPI.channels.list(pagination.page, pagination.page_size, {
          status: filters.status || undefined,
          search: searchQuery.value || undefined,
          sort_by: sortState.sort_by,
          sort_order: sortState.sort_order
        }, { signal: ctrl.signal })

        if (ctrl.signal.aborted || abortController !== ctrl) return
        channels.value = response.items || []
        pagination.total = response.total
      } catch (error: unknown) {
        const e = error as { name?: string; code?: string }
        if (e?.name === 'AbortError' || e?.code === 'ERR_CANCELED') return
        appStore.showError(extractApiErrorMessage(error, t('admin.channels.loadError', 'Failed to load channels')))
      } finally {
        if (abortController === ctrl) {
          loading.value = false
          abortController = null
        }
      }
    }

    async function loadGroups() {
      groupsLoading.value = true
      try {
        allGroups.value = await adminAPI.groups.getAll()
      } catch (error) {
        console.error('Error loading groups:', error)
      } finally {
        groupsLoading.value = false
      }
    }

    async function loadAllChannelsForConflict() {
      try {
        const response = await adminAPI.channels.list(1, 1000)
        allChannelsForConflict.value = response.items || []
      } catch (error) {
        // Fallback to current page data
        allChannelsForConflict.value = channels.value
      }
    }

    let searchTimeout: ReturnType<typeof setTimeout>
    function handleSearch() {
      clearTimeout(searchTimeout)
      searchTimeout = setTimeout(() => {
        pagination.page = 1
        loadChannels()
      }, 300)
    }

    function handlePageChange(page: number) {
      pagination.page = page
      loadChannels()
    }

    function handlePageSizeChange(pageSize: number) {
      pagination.page_size = pageSize
      pagination.page = 1
      loadChannels()
    }

    function handleSort(key: string, order: 'asc' | 'desc') {
      sortState.sort_by = key
      sortState.sort_order = order
      pagination.page = 1
      loadChannels()
    }

    // ── Dialog ──
    function resetForm() {
      form.name = ''
      form.description = ''
      form.status = 'active'
      form.restrict_models = false
      form.billing_model_source = 'channel_mapped'
      form.platforms = []
      form.apply_pricing_to_account_stats = false
      activeTab.value = 'basic'
      ruleAccountSearchRunner.clearAll()
      clearAllRuleAccountSearchState()
      ruleAccountNameCache.value = {}
    }

    async function openCreateDialog() {
      editingChannel.value = null
      resetForm()
      await Promise.all([loadGroups(), loadAllChannelsForConflict()])
      if (compositeOnly.value) selectCompositeSupplier(form.platforms.find(section => section.platform !== 'composite')?.platform || 'openai')
      showDialog.value = true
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
        appStore.showError(extractApiErrorMessage(error, t('admin.channels.updateError', 'Failed to update channel')))
        return
      }
      editingChannel.value = fullChannel
      form.name = fullChannel.name
      form.description = fullChannel.description || ''
      form.status = fullChannel.status
      form.restrict_models = fullChannel.restrict_models || false
      form.billing_model_source = fullChannel.billing_model_source || 'channel_mapped'
      form.apply_pricing_to_account_stats = fullChannel.apply_pricing_to_account_stats || false
      form.platforms = apiToForm(fullChannel)

      // Distribute channel-level rules into per-platform sections
      distributeRulesToPlatforms(fullChannel.account_stats_pricing_rules || [])

      // Populate ruleAccountNameCache for existing rule accounts
      await populateRuleAccountNameCache()

      if (compositeOnly.value) selectCompositeSupplier(form.platforms.find(section => section.platform !== 'composite')?.platform || 'openai')
      showDialog.value = true
    }

    /** Distribute flat channel-level rules into the matching platform section based on group_ids */
    function distributeRulesToPlatforms(apiRules: AccountStatsPricingRule[]) {
      // Build groupID → platform lookup
      const groupPlatformMap = new Map<number, GroupPlatform>()
      for (const g of allGroups.value) {
        groupPlatformMap.set(g.id, g.platform)
      }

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

        const section = form.platforms.find(s => s.platform === targetPlatform)
        if (!section) continue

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
        section.account_stats_pricing_rules.push(formRule)
      }
    }

    /** Populate ruleAccountNameCache by fetching account details for all account_ids in rules */
    async function populateRuleAccountNameCache() {
      const allAccountIds = new Set<number>()
      for (const section of form.platforms) {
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
      for (let i = 0; i < ids.length; i++) {
        const result = results[i]
        if (result.status === 'fulfilled') {
          ruleAccountNameCache.value[ids[i]] = result.value.name
        }
        // If rejected, the cache won't have the name, so it'll show "#ID" which is acceptable
      }
    }

    function closeDialog() {
      showDialog.value = false
      editingChannel.value = null
      resetForm()
    }

    async function handleSubmit() {
      if (submitting.value) return
      if (!form.name.trim()) {
        appStore.showError(t('admin.channels.nameRequired', 'Please enter a channel name'))
        return
      }

      // Check for pricing entries with empty models (would be silently skipped)
      for (const section of form.platforms.filter(s => s.enabled)) {
        if (section.group_ids.length === 0 && (section.platform === 'composite' || !compositeSection.value?.group_ids.length)) {
          const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
          appStore.showError(t('admin.channels.noGroupsSelected', { platform: platformLabel }))
          activeTab.value = section.platform
          return
        }
        for (const entry of section.model_pricing) {
          if (entry.models.length === 0) {
            const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
            appStore.showError(t('admin.channels.emptyModelsInPricing', { platform: platformLabel }))
            activeTab.value = section.platform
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
          appStore.showError(
            t('admin.channels.modelConflict',
              { model1: pricingConflict[0], model2: pricingConflict[1] })
          )
          activeTab.value = section.platform
          return
        }
        // Check model mapping source pattern conflicts
        const mappingKeys = Object.keys(section.model_mapping)
        if (mappingKeys.length > 0) {
          const mappingConflict = findModelConflict(mappingKeys)
          if (mappingConflict) {
            appStore.showError(
              t('admin.channels.mappingConflict',
                { model1: mappingConflict[0], model2: mappingConflict[1] })
            )
            activeTab.value = section.platform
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
            appStore.showError(t('admin.channels.form.perRequestPriceRequired'))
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
          appStore.showError(`${platformLabel} - ${modelLabel}: ${error}`)
          activeTab.value = section.platform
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
            appStore.showError(`${platformLabel} - ${modelLabel}: ${t('admin.channels.form.multiplierPositive')}`)
            activeTab.value = section.platform
            return
          }
          if (!entry.intervals || entry.intervals.length === 0) continue
          const intervalErr = validateIntervals(entry.intervals, entry.billing_mode, t)
          if (intervalErr) {
            const platformLabel = t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))
            const modelLabel = entry.models.join(', ') || t('admin.channels.form.unnamed')
            appStore.showError(`${platformLabel} - ${modelLabel}: ${intervalErr}`)
            activeTab.value = section.platform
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
            appStore.showError(`${platformLabel} - ${modelLabel}: ${timePricingError}`)
            activeTab.value = section.platform
            return
          }
        }
      }

      const { group_ids, model_pricing, model_mapping, features_config } = formToAPI()

      submitting.value = true
      try {
        if (editingChannel.value) {
          const req: UpdateChannelRequest = {
            name: form.name.trim(),
            description: form.description.trim() || undefined,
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
          await adminAPI.channels.update(editingChannel.value.id, req)
          appStore.showSuccess(t('admin.channels.updateSuccess', 'Channel updated'))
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
          appStore.showSuccess(t('admin.channels.createSuccess', 'Channel created'))
        }
        closeDialog()
        loadChannels()
      } catch (error: unknown) {
        appStore.showError(extractApiErrorMessage(error, editingChannel.value
          ? t('admin.channels.updateError', 'Failed to update channel')
          : t('admin.channels.createError', 'Failed to create channel')))
      } finally {
        submitting.value = false
      }
    }

    // ── Toggle status ──
    async function toggleChannelStatus(channel: Channel) {
      const newStatus = channel.status === 'active' ? 'disabled' : 'active'
      try {
        await adminAPI.channels.update(channel.id, { status: newStatus })
        if (filters.status && filters.status !== newStatus) {
          // Item no longer matches the active filter — reload list
          await loadChannels()
        } else {
          channel.status = newStatus
        }
      } catch (error) {
        appStore.showError(t('admin.channels.updateError', 'Failed to update channel'))
        console.error('Error toggling channel status:', error)
      }
    }

    // ── Delete ──
    function handleDelete(channel: Channel) {
      deletingChannel.value = channel
      showDeleteDialog.value = true
    }

    async function confirmDelete() {
      if (!deletingChannel.value) return

      try {
        await adminAPI.channels.remove(deletingChannel.value.id)
        appStore.showSuccess(t('admin.channels.deleteSuccess', 'Channel deleted'))
        showDeleteDialog.value = false
        deletingChannel.value = null
        loadChannels()
      } catch (error: unknown) {
        appStore.showError(extractApiErrorMessage(error, t('admin.channels.deleteError', 'Failed to delete channel')))
      }
    }

    // ── Lifecycle ──
    onMounted(() => {
      loadChannels()
      loadGroups()
      loadWebSearchGlobalState()
      document.addEventListener('click', handleRuleAccountClickOutside)
    })

    onUnmounted(() => {
      clearTimeout(searchTimeout)
      abortController?.abort()
      document.removeEventListener('click', handleRuleAccountClickOutside)
      ruleAccountSearchRunner.clearAll()
      clearAllRuleAccountSearchState()
    })

    return { t, handleSearch, loadChannels, filters, openCreateDialog, handleSort, toggleChannelStatus, formatDate, openEditDialog, handleDelete, pagination, handlePageChange, handlePageSizeChange, closeDialog, form, handleSubmit, togglePlatform, selectCompositeSupplier, getGroupsForPlatform, isGroupInOtherChannel, toggleGroupInSection, getGroupInOtherChannelLabel, WEB_SEARCH_EMULATION_PLATFORMS, addMappingEntry, renameMappingKey, removeMappingEntry, syncLatestModels, addPricingEntry, updatePricingEntry, removePricingEntry, splitPricingEntry, addAccountStatsRule, removeAccountStatsRule, sectionGroupIds, getGroupNameById, getRuleAccountLabel, removeRuleAccount, onRuleAccountSearchInput, onRuleAccountSearchFocus, selectRuleAccount, addRulePricingEntry, removeRulePricingEntry, splitRulePricingEntry, confirmDelete, searchQuery, statusFilterOptions, loading, columns, channels, showDialog, editingChannel, submitting, activeTab, compositeOnly, statusEditOptions, billingModelSourceOptions, platformOrder, activePlatforms, compositeSupplier, supplierOptions, groupsLoading, webSearchGlobalEnabled, syncingPlatform, allGroups, ruleAccountSearchKeyword, ruleAccountSearchResults, showRuleAccountDropdown, showDeleteDialog, deleteConfirmMessage }
  })
  const { t, handleSearch, loadChannels, filters, openCreateDialog, handleSort, toggleChannelStatus, formatDate, openEditDialog, handleDelete, pagination, handlePageChange, handlePageSizeChange, closeDialog, form, handleSubmit, togglePlatform, selectCompositeSupplier, getGroupsForPlatform, isGroupInOtherChannel, toggleGroupInSection, getGroupInOtherChannelLabel, WEB_SEARCH_EMULATION_PLATFORMS, addMappingEntry, renameMappingKey, removeMappingEntry, syncLatestModels, addPricingEntry, updatePricingEntry, removePricingEntry, splitPricingEntry, addAccountStatsRule, removeAccountStatsRule, sectionGroupIds, getGroupNameById, getRuleAccountLabel, removeRuleAccount, onRuleAccountSearchInput, onRuleAccountSearchFocus, selectRuleAccount, addRulePricingEntry, removeRulePricingEntry, splitRulePricingEntry, confirmDelete, searchQuery, statusFilterOptions, loading, columns, channels, showDialog, editingChannel, submitting, activeTab, compositeOnly, statusEditOptions, billingModelSourceOptions, platformOrder, activePlatforms, compositeSupplier, supplierOptions, groupsLoading, webSearchGlobalEnabled, syncingPlatform, allGroups, ruleAccountSearchKeyword, ruleAccountSearchResults, showRuleAccountDropdown, showDeleteDialog, deleteConfirmMessage } = $s
  return (
    <>
      <TablePageLayout filters={<Fragment><div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="filter-bar flex-1">
                    <div className="filter-field filter-field--search relative">
                      <Icon className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" name="search" size="md" />
                      <input className="input pl-10"
                        type="text"
                        placeholder={t('admin.channels.searchChannels', 'Search channels...')}
                        onInput={handleSearch}
                        value={searchQuery.value ?? ''}
                        onChange={($event: any) => { searchQuery.value = $event.target.value }} />
                    </div>
                    <div className="filter-field">
                      <Select options={statusFilterOptions.value}
                        placeholder={t('admin.channels.allStatus', 'All Status')}
                        value={filters.status}
                        onChange={(v: any) => { filters.status = v; loadChannels() }} />
                    </div>
                  </div>
                  <div className="flex w-full flex-shrink-0 flex-wrap items-center justify-end gap-3 lg:w-auto">
                    <button className="btn btn-secondary" onClick={loadChannels} disabled={loading.value} title={t('common.refresh', 'Refresh')}><Icon className={cls(loading.value ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                    <button className="btn btn-primary" onClick={openCreateDialog}>
                      <Icon className="mr-2" name="plus" size="md" />
                      {" "}
                      {t('admin.channels.createChannel', 'Create Channel')}
                    </button>
                  </div>
                </div></Fragment>}
              table={<Fragment><DataTable columns={columns.value}
                  data={channels.value}
                  loading={loading.value}
                  serverSideSort={true}
                  defaultSortKey="created_at"
                  defaultSortOrder="desc"
                  onSortChange={handleSort}
                  slots={{ "cell-name": ({ value }: any) => (<Fragment><span className="font-medium text-gray-900 dark:text-white">{value}</span></Fragment>), "cell-description": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value || '-'}</span></Fragment>), "cell-status": ({ row }: any) => (<Fragment><Toggle aria-label={`${t('admin.channels.form.status')} ${row.name}`} modelValue={row.status === 'active'} onChange={($event: any) => toggleChannelStatus(row)} /></Fragment>), "cell-group_count": ({ row }: any) => (<Fragment><span className="inline-flex items-center rounded surface-inset px-2 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-300">{(row.group_ids || []).length}{" "}{t('admin.channels.groupsUnit', 'groups')}</span></Fragment>), "cell-pricing_count": ({ row }: any) => (<Fragment><span className="inline-flex items-center rounded surface-inset px-2 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-300">{(row.model_pricing || []).length}{" "}{t('admin.channels.pricingUnit', 'pricing rules')}</span></Fragment>), "cell-created_at": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{formatDate(value)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
                      <button className="table-action" onClick={($event: any) => openEditDialog(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit', 'Edit')}</span></button>
                      <button className="table-action table-action-danger" onClick={($event: any) => handleDelete(row)}>
                        <Icon name="trash" size="sm" />
                        <span className="text-xs">{t('common.delete', 'Delete')}</span>
                      </button>
                    </div></Fragment>), "empty": () => (<Fragment><VueEmptyState title={t('admin.channels.noChannelsYet', 'No Channels Yet')}
                      description={t('admin.channels.createFirstChannel', 'Create your first channel to manage model pricing')}
                      actionText={t('admin.channels.createChannel', 'Create Channel')}
                      onAction={openCreateDialog} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment>{pagination.total > 0 ? <Pagination page={pagination.page}
                    total={pagination.total}
                    pageSize={pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <BaseDialog open={showDialog.value}
              title={editingChannel.value ? t('admin.channels.editChannel', 'Edit Channel') : t('admin.channels.createChannel', 'Create Channel')}
              width="extra-wide"
              onClose={closeDialog}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeDialog} type="button">{t('common.cancel', 'Cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="channel-form" disabled={submitting.value}>
                    {submitting.value
                    ? t('common.submitting', 'Submitting...')
                    : editingChannel.value
                      ? t('common.update', 'Update')
                      : t('common.create', 'Create')}
                  </button>
                </div></Fragment>}>
              <div className="channel-dialog-body">
                <div className="card-tabs flex-shrink-0" role="tablist" aria-label={t('admin.channels.form.basicSettings')}>
                  <button className="card-tab"
                    type="button"
                    role="tab"
                    onClick={($event: any) => activeTab.value = 'basic'}
                    aria-selected={activeTab.value === 'basic'}>{t('admin.channels.form.basicSettings')}</button>
                  {vFor(form.platforms.filter(s => s.enabled && (!compositeOnly.value || s.platform === 'composite')), (section) => (<button className="card-tab group"
                      type="button"
                      role="tab"
                      onClick={($event: any) => activeTab.value = section.platform}
                      aria-selected={activeTab.value === section.platform}
                      key={section.platform}>
                      <PlatformIcon className={cls(platformTextClass(section.platform))} platform={section.platform} size="xs" />
                      <span className={cls(platformTextClass(section.platform))}>{t('admin.groups.platforms.' + section.platform, catalogPlatformLabel(section.platform))}</span>
                    </button>))}
                </div>
                <form className="flex-1 overflow-y-auto pt-4"
                  id="channel-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleSubmit($event) }}>
                  <div className="space-y-5" style={sty({ display: (activeTab.value === 'basic') ? undefined : 'none' })}>
                    <div>
                      <label className="input-label">{t('admin.channels.form.name', 'Name')}{" "}<span className="text-red-500">*</span></label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.channels.form.namePlaceholder', 'Enter channel name')}
                        aria-label={t('admin.channels.form.name')}
                        value={form.name ?? ''}
                        onChange={($event: any) => { form.name = $event.target.value }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.channels.form.description', 'Description')}</label>
                      <textarea className="input"
                        rows="2"
                        placeholder={t('admin.channels.form.descriptionPlaceholder', 'Optional description')}
                        value={form.description ?? ''}
                        onChange={($event: any) => { form.description = $event.target.value }}></textarea>
                    </div>
                    {editingChannel.value ? <div>
                        <label className="input-label">{t('admin.channels.form.status', 'Status')}</label>
                        <Select options={statusEditOptions.value} ariaLabel={t('admin.channels.form.status')} value={form.status} onChange={(v: any) => { form.status = v }} />
                      </div> : null}
                    <div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          checked={chkChecked(form.restrict_models, undefined, undefined)}
                          onChange={($event: any) => { form.restrict_models = chkNext(form.restrict_models, undefined, $event.target.checked, undefined, undefined) as any }} />
                        <span className="input-label mb-0">{t('admin.channels.form.restrictModels', 'Restrict Models')}</span>
                      </label>
                      <p className="mt-1 ml-6 text-xs surface-muted">
                        {t('admin.channels.form.restrictModelsHint', 'Require channel, system, or platform fallback pricing. Group and account rules still control model access.')}
                      </p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.channels.form.billingModelSource', 'Billing Basis')}</label>
                      <Select options={billingModelSourceOptions.value}
                        value={form.billing_model_source}
                        onChange={(v: any) => { form.billing_model_source = v }} />
                      <p className="mt-1 text-xs surface-muted">
                        {t('admin.channels.form.billingModelSourceHint', 'Controls which model name is used for pricing lookup')}
                      </p>
                    </div>
                    <div className="space-y-3">
                      <label className="input-label mb-0">{t('admin.channels.form.platformConfig')}</label>
                      <div className="flex flex-wrap gap-2">
                        {vFor(platformOrder.value, (p) => (<label className={cls("inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors", activePlatforms.value.includes(p)
                          ? 'bg-primary-50/[0.15] border-primary-300 dark:bg-primary-900/20 dark:border-primary-700'
                          : 'border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover')}
                            key={p}>
                            <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="checkbox"
                              checked={activePlatforms.value.includes(p)}
                              onChange={($event: any) => togglePlatform(p)} />
                            <PlatformIcon className={cls(platformTextClass(p))} platform={p} size="xs" />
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
                        <Toggle modelValue={form.apply_pricing_to_account_stats}
                          onChange={($event: any) => form.apply_pricing_to_account_stats = $event} />
                      </div>
                    </div>
                  </div>
                  {vFor(form.platforms, (section, sIdx) => (<div className="space-y-4"
                      style={sty({ display: (section.enabled && (activeTab.value === section.platform || (activeTab.value === 'composite' && section.platform === compositeSupplier.value))) ? undefined : 'none' })}
                      key={'tab-' + section.platform}>
                      {section.platform === 'composite' ? <div className="space-y-3">
                          <p className="input-hint">{t('nativeAccess.channelHint')}</p>
                          <label>
                            <span className="input-label">{t('billingRates.editor.choosePlatform')}</span>
                            <Select value={compositeSupplier.value} options={supplierOptions.value} onChange={selectCompositeSupplier} />
                          </label>
                        </div> : null}
                      {section.platform === 'composite' || !compositeOnly.value ? <div>
                          <label className="input-label text-xs">
                            {t('admin.channels.form.groups', 'Associated Groups')}
                            {" "}
                            <span className="text-red-500">*</span>
                            {section.group_ids.length > 0 ? <span className="ml-1 font-normal surface-muted">{" ("}{t('admin.channels.form.selectedCount', { count: section.group_ids.length })}{") "}</span> : null}
                          </label>
                          <div className="max-h-40 overflow-auto rounded-lg border border-[var(--surface-edge)] surface-inset p-2">
                            {groupsLoading.value ? <div className="py-2 text-center text-xs surface-muted">{t('common.loading', 'Loading...')}</div> : getGroupsForPlatform(section.platform).length === 0 ? <div className="py-2 text-center text-xs surface-muted">{t('admin.channels.form.noGroupsAvailable', 'No groups available')}</div> : <div className="flex flex-wrap gap-1">
                                {vFor(getGroupsForPlatform(section.platform), (group) => (<label className={cls("inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--surface-edge)] px-2 py-1 text-xs transition-colors hover:surface-hover", [
                            section.group_ids.includes(group.id) ? 'bg-primary-50/[0.15] border-primary-300 dark:bg-primary-900/20 dark:border-primary-700' : '',
                            isGroupInOtherChannel(group.id, section.platform) ? 'opacity-40' : ''
                          ])}
                                    key={group.id}>
                                    <input className="h-3 w-3 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                      type="checkbox"
                                      checked={section.group_ids.includes(group.id)}
                                      disabled={isGroupInOtherChannel(group.id, section.platform)}
                                      onChange={($event: any) => toggleGroupInSection(sIdx, group.id)} />
                                    <span className={cls(['font-medium', platformTextClass(group.platform)])}>{group.name}</span>
                                    <span className={cls(['rounded-md px-1 py-0 text-[10px]', platformBadgeLightClass(group.platform)])}>{group.rate_multiplier}x</span>
                                    <span className="text-[10px] surface-muted">{group.account_count || 0}</span>
                                    {isGroupInOtherChannel(group.id, section.platform) ? <span className="text-[10px] surface-muted">{getGroupInOtherChannelLabel(group.id)}</span> : null}
                                  </label>))}
                              </div>}
                          </div>
                        </div> : null}
                      {section.platform !== 'composite' ? <Fragment>{WEB_SEARCH_EMULATION_PLATFORMS.has(section.platform) && webSearchGlobalEnabled.value ? <div className="border-t border-[var(--surface-edge)] pt-3">
                              <div className="flex items-center justify-between gap-4">
                                <div>
                                  <label className="text-xs font-medium surface-muted">{t('admin.channels.form.webSearchEmulation')}</label>
                                  <p className="mt-0.5 text-[11px] text-red-500 dark:text-red-400">{t('admin.channels.form.webSearchEmulationHint')}</p>
                                </div>
                                <Toggle aria-label={t('admin.channels.form.webSearchEmulation')}
                                  modelValue={section.web_search_emulation}
                                  onChange={(v: any) => { section.web_search_emulation = v }} />
                              </div>
                            </div> : null}{section.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] pt-3">
                              <div className="flex items-center justify-between gap-4">
                                <div>
                                  <label className="text-xs font-medium surface-muted">{t('admin.channels.form.codexImageGenerationBridge')}</label>
                                  <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">{t('admin.channels.form.codexImageGenerationBridgeHint')}</p>
                                </div>
                                <Toggle modelValue={section.codex_image_generation_bridge} onChange={(v: any) => { section.codex_image_generation_bridge = v }} />
                              </div>
                            </div> : null}{section.platform === 'anthropic' ? <div className="border-t border-[var(--surface-edge)] pt-3">
                              <div className="flex items-center justify-between gap-4">
                                <div>
                                  <label className="text-xs font-medium surface-muted">{t('admin.channels.form.bedrockCCCompat')}</label>
                                  <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">{t('admin.channels.form.bedrockCCCompatHint')}</p>
                                </div>
                                <Toggle modelValue={section.bedrock_cc_compat} onChange={(v: any) => { section.bedrock_cc_compat = v }} />
                              </div>
                            </div> : null}<div>
                            <div className="mb-1 flex items-center justify-between">
                              <label className="input-label text-xs mb-0">{t('admin.channels.form.modelMapping', 'Model Mapping')}</label>
                              <button className="text-xs text-primary-600 hover:text-primary-700 surface-control"
                                type="button"
                                aria-label={`${t('common.add')} ${t('admin.channels.form.modelMapping')}`}
                                onClick={($event: any) => addMappingEntry(sIdx)}>{" + "}{t('common.add', 'Add')}</button>
                            </div>
                            {Object.keys(section.model_mapping).length === 0 ? <div className="rounded border border-dashed border-[var(--surface-edge)] p-2 text-center text-xs surface-muted">{t('admin.channels.form.noMappingRules', 'No mapping rules. Click "Add" to create one.')}</div> : <div className="space-y-1">
                                {vFor(section.model_mapping, (_, srcModel) => (<div className="flex items-center gap-2" key={srcModel}>
                                    <input className={cls("input flex-1 text-xs", platformTextClass(section.platform))}
                                      value={srcModel}
                                      type="text"
                                      placeholder={t('admin.channels.form.mappingSource', 'Source model')}
                                      aria-label={t('admin.channels.form.mappingSource')}
                                      onBlur={($event: any) => renameMappingKey(sIdx, srcModel, ($event.target as HTMLInputElement).value)} />
                                    <span className="text-xs surface-muted">→</span>
                                    <input className={cls("input flex-1 text-xs", platformTextClass(section.platform))}
                                      value={section.model_mapping[srcModel]}
                                      type="text"
                                      placeholder={t('admin.channels.form.mappingTarget', 'Target model')}
                                      aria-label={t('admin.channels.form.mappingTarget')}
                                      onInput={($event: any) => section.model_mapping[srcModel] = ($event.target as HTMLInputElement).value} />
                                    <button className="rounded p-0.5 hover:text-red-500 surface-control surface-muted"
                                      type="button"
                                      onClick={($event: any) => removeMappingEntry(sIdx, srcModel)}><Icon name="trash" size="sm" /></button>
                                  </div>))}
                              </div>}
                          </div><div>
                            <div className="mb-1 flex items-center justify-between">
                              <label className="input-label text-xs mb-0">{t('admin.channels.form.modelPricing', 'Model Pricing')}</label>
                              <div className="flex items-center gap-2">
                                {supportsPricingModelSync(section.platform) ? <button className="text-xs hover:text-primary-600 disabled:opacity-50 surface-control surface-muted"
                                    type="button"
                                    onClick={($event: any) => syncLatestModels(sIdx)}
                                    disabled={!!syncingPlatform.value}>
                                    {syncingPlatform.value === section.platform ? t('admin.channels.form.syncingModels') : t('admin.channels.form.syncLatestModels')}
                                  </button> : null}
                                <button className="text-xs text-primary-600 hover:text-primary-700 surface-control"
                                  type="button"
                                  aria-label={`${t('common.add')} ${t('admin.channels.form.modelPricing')}`}
                                  onClick={($event: any) => addPricingEntry(sIdx)}>{" + "}{t('common.add', 'Add')}</button>
                              </div>
                            </div>
                            {section.model_pricing.length === 0 ? <div className="rounded border border-dashed border-[var(--surface-edge)] p-2 text-center text-xs surface-muted">
                                {t('admin.channels.form.noPricingRules', 'No pricing rules yet. Click "Add" to create one.')}
                              </div> : <div className="space-y-2">
                                {vFor(section.model_pricing, (entry, idx) => (<PricingEntryCard entry={entry}
                                    platform={section.platform}
                                    enableTimePricing
                                    enableTierMultipliers
                                    onUpdate={($event: any) => updatePricingEntry(sIdx, idx, $event)}
                                    onRemove={($event: any) => removePricingEntry(sIdx, idx)}
                                    onSplit={($event: any) => splitPricingEntry(sIdx, idx, $event)}
                                    key={idx} />))}
                              </div>}
                          </div><GroupModelRateLink groups={allGroups.value.filter(group => section.group_ids.includes(group.id))} /><div className="mt-4 border-t border-[var(--surface-edge)] pt-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <h4 className="text-sm font-medium surface-muted">{t('admin.channels.form.accountStatsPricingRules')}</h4>
                              <button className="rounded-lg border border-primary-300 px-3 py-1 text-xs font-medium text-primary-600 hover:bg-primary-50/25 dark:border-primary-600 dark:text-primary-400 dark:hover:bg-primary-900/20 surface-control"
                                type="button"
                                aria-label={`${t('common.add')} ${t('admin.channels.form.accountStatsPricingRules')}`}
                                onClick={($event: any) => addAccountStatsRule(sIdx)}>{" + "}{t('admin.channels.form.addRule')}</button>
                            </div>
                            {section.account_stats_pricing_rules.length === 0 ? <p className="text-xs italic surface-muted">{t('admin.channels.form.noRulesConfigured')}</p> : null}
                            {vFor(section.account_stats_pricing_rules, (rule, ruleIndex) => (<div className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" key={ruleIndex}>
                                <div className="flex items-center justify-between">
                                  <input className="bg-transparent text-sm font-medium placeholder-gray-400 outline-none surface-muted"
                                    placeholder={t('admin.channels.form.ruleName')}
                                    value={rule.name ?? ''}
                                    onChange={($event: any) => { rule.name = $event.target.value }} />
                                  <button className="text-xs text-red-500 hover:text-red-700 surface-control"
                                    type="button"
                                    onClick={($event: any) => removeAccountStatsRule(sIdx, ruleIndex)}>{t('common.delete')}</button>
                                </div>
                                <div>
                                  <label className="text-xs surface-muted">{t('admin.channels.form.ruleGroups')}</label>
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {vFor(sectionGroupIds(section), (gid) => (<label className={cls("inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors", rule.group_ids.includes(gid)
                              ? 'border-primary-300 bg-primary-50/[0.15] dark:border-primary-700 dark:bg-primary-900/20'
                              : 'border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover')}
                                        key={gid}>
                                        <input className="h-3 w-3 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                          type="checkbox"
                                          checked={rule.group_ids.includes(gid)}
                                          onChange={($event: any) => rule.group_ids.includes(gid) ? rule.group_ids.splice(rule.group_ids.indexOf(gid), 1) : rule.group_ids.push(gid)} />
                                        <span className={cls(['font-medium', platformTextClass(section.platform)])}>{getGroupNameById(gid)}</span>
                                      </label>))}
                                  </div>
                                  {section.group_ids.length === 0 ? <p className="mt-1 text-xs surface-muted">{t('admin.channels.form.noGroupsInChannel')}</p> : null}
                                </div>
                                <div>
                                  <label className="text-xs surface-muted">{t('admin.channels.form.ruleAccounts')}</label>
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {vFor(rule.account_ids, (accountId) => (<span className="inline-flex items-center gap-1 rounded-md border border-primary-300 bg-primary-50/[0.15] px-2 py-0.5 text-xs dark:border-primary-700 dark:bg-primary-900/20"
                                        key={accountId}>
                                        <span className={cls(['font-medium', platformTextClass(section.platform)])}>{getRuleAccountLabel(accountId)}</span>
                                        <button className="hover:text-red-500 surface-control surface-muted"
                                          type="button"
                                          onClick={($event: any) => removeRuleAccount(rule, accountId)}><Icon name="x" size="xs" /></button>
                                      </span>))}
                                  </div>
                                  <div className="relative mt-1 rule-account-search-container">
                                    <input className="input text-sm"
                                      type="text"
                                      placeholder={t('admin.channels.form.searchAccountPlaceholder')}
                                      aria-label={t('admin.channels.form.searchAccountPlaceholder')}
                                      onInput={($event: any) => onRuleAccountSearchInput(section.platform, ruleIndex, $event.target.value)}
                                      onFocus={($event: any) => onRuleAccountSearchFocus(section.platform, ruleIndex)}
                                      value={ruleAccountSearchKeyword.value[`${section.platform}-${ruleIndex}`] ?? ''}
                                      onChange={($event: any) => { ruleAccountSearchKeyword.value[`${section.platform}-${ruleIndex}`] = $event.target.value }} />
                                    {showRuleAccountDropdown.value[`${section.platform}-${ruleIndex}`] && (ruleAccountSearchResults.value[`${section.platform}-${ruleIndex}`]?.length ?? 0) > 0 ? <div className="absolute z-50 mt-1 max-h-48 w-full overflow-auto rounded-lg border shadow-lg border-[var(--surface-edge)] surface-panel">
                                        {vFor(ruleAccountSearchResults.value[`${section.platform}-${ruleIndex}`], (account) => (<button className={cls("w-full px-3 py-2 text-left text-sm hover:surface-hover surface-control", { 'opacity-50': rule.account_ids.includes(account.id) })}
                                            type="button"
                                            onClick={($event: any) => selectRuleAccount(rule, account, section.platform, ruleIndex)}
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
                                      onClick={($event: any) => addRulePricingEntry(sIdx, ruleIndex)}>{" + "}{t('common.add')}</button>
                                  </div>
                                  {rule.pricing.length === 0 ? <div className="rounded border border-dashed border-[var(--surface-edge)] p-2 text-center text-xs surface-muted">{t('admin.channels.form.noPricingRules')}</div> : <div className="space-y-2">
                                      {vFor(rule.pricing, (entry, pIdx) => (<PricingEntryCard entry={entry}
                                          platform={section.platform}
                                          onUpdate={($event: any) => rule.pricing.splice(pIdx, 1, $event)}
                                          onRemove={($event: any) => removeRulePricingEntry(sIdx, ruleIndex, pIdx)}
                                          onSplit={($event: any) => splitRulePricingEntry(section.platform, rule, pIdx, $event)}
                                          key={pIdx} />))}
                                    </div>}
                                </div>
                              </div>))}
                          </div></Fragment> : null}
                    </div>))}
                </form>
              </div>
            </BaseDialog>
      <ConfirmDialog open={showDeleteDialog.value}
              title={t('admin.channels.deleteChannel', 'Delete Channel')}
              message={deleteConfirmMessage.value}
              confirmText={t('common.delete', 'Delete')}
              cancelText={t('common.cancel', 'Cancel')}
              danger={true}
              onConfirm={confirmDelete}
              onClose={($event: any) => showDeleteDialog.value = false} />
    </>
  )
}
