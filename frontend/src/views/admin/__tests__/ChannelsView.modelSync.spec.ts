import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BUILTIN_PLATFORM_CATALOG,
  resetPlatformCatalog,
  setPlatformCatalog
} from '@/constants/platformCatalog'
import ChannelsView from '@/views/admin/ChannelsView.vue'
import channelsAPI, { type SyncPricingModelsResult } from '@/api/admin/channels'
import { adminAPI } from '@/api/admin'

const { listChannels, getGroups, syncPricingModels, showSuccess, showError } = vi.hoisted(() => ({
  listChannels: vi.fn(),
  getGroups: vi.fn(),
  syncPricingModels: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    channels: { list: listChannels, syncPricingModels },
    groups: { getAll: getGroups },
    settings: { getWebSearchEmulationConfig: vi.fn().mockResolvedValue({ enabled: false }) }
  }
}))

vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showSuccess, showError }) }))

vi.mock('vue-i18n', async () => ({
  ...await vi.importActual<typeof import('vue-i18n')>('vue-i18n'),
  useI18n: () => ({ t: (key: string) => key })
}))

function mountView() {
  return mount(ChannelsView, {
    global: {
      stubs: {
        AppLayout: defineComponent({ template: '<main><slot /></main>' }),
        TablePageLayout: defineComponent({
          template: '<section><slot name="filters" /><slot name="table" /><slot name="pagination" /></section>'
        }),
        BaseDialog: defineComponent({
          props: ['show'],
          template: '<section v-if="show"><slot /><slot name="footer" /></section>'
        }),
        PricingEntryCard: defineComponent({
          props: ['entry'],
          template: '<div class="pricing-entry">{{ entry.models.join(", ") }}</div>'
        }),
        DataTable: true,
        Pagination: true,
        ConfirmDialog: true,
        EmptyState: true,
        Select: true,
        Icon: true,
        PlatformIcon: true,
        Toggle: true,
        RouterLink: defineComponent({ template: '<a><slot /></a>' })
      }
    }
  })
}

async function openDialog(wrapper: ReturnType<typeof mountView>) {
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'admin.channels.createChannel')!.trigger('click')
  await flushPromises()
}

async function enablePlatform(wrapper: ReturnType<typeof mountView>, platform: string) {
  const label = wrapper.findAll('label').find(label => label.text() === `admin.groups.platforms.${platform}`)
  expect(label).toBeDefined()
  await label!.get('input[type="checkbox"]').setValue(true)
  await wrapper.findAll('button[role="tab"]').find(button => button.text() === `admin.groups.platforms.${platform}`)!.trigger('click')
}

function visibleSyncButtons(wrapper: ReturnType<typeof mountView>) {
  return wrapper.findAll('button').filter(button => button.isVisible() && [
    'admin.channels.form.syncLatestModels',
    'admin.channels.form.syncingModels'
  ].includes(button.text()))
}

describe('ChannelsView pricing model sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    listChannels.mockResolvedValue({ items: [], total: 0 })
    getGroups.mockResolvedValue([])
    syncPricingModels.mockReset()
  })

  afterEach(() => {
    resetPlatformCatalog()
  })

  it.each([
    ['openai', true],
    ['opencode_go', true],
    ['typesafe', true],
    ['command_code', false],
    ['cline', false]
  ] as const)('offers pricing model sync for %s only when its pricing catalog exists', async (platform, expected) => {
    const wrapper = mountView()
    await openDialog(wrapper)
    await enablePlatform(wrapper, platform)

    expect(visibleSyncButtons(wrapper)).toHaveLength(expected ? 1 : 0)
    expect(syncPricingModels).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('reacts to a new platform gaining a pricing catalog', async () => {
    const platform = { id: 'acme_router', display_name: 'Acme Router', gateway: 'openai' as const, cn_provider: false }
    setPlatformCatalog({
      ...BUILTIN_PLATFORM_CATALOG,
      platforms: [...BUILTIN_PLATFORM_CATALOG.platforms, platform]
    })
    const wrapper = mountView()
    await openDialog(wrapper)
    await enablePlatform(wrapper, platform.id)
    expect(visibleSyncButtons(wrapper)).toHaveLength(0)

    setPlatformCatalog({
      ...BUILTIN_PLATFORM_CATALOG,
      platforms: [...BUILTIN_PLATFORM_CATALOG.platforms, { ...platform, litellm_provider: 'acme' }]
    })
    await flushPromises()
    expect(visibleSyncButtons(wrapper)).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps the newest channel list when an older request resolves last', async () => {
    const wrapper = mountView()
    try {
      await flushPromises()
      let resolveOlder!: (value: unknown) => void
      listChannels.mockReset()
      listChannels
        .mockReturnValueOnce(new Promise(resolve => { resolveOlder = resolve }))
        .mockResolvedValueOnce({ items: [{ id: 2, name: 'newest channel' }], total: 1 })
      const vm = wrapper.vm as any
      const older = vm.loadChannels()
      await vm.loadChannels()
      expect(vm.channels.map((channel: { name: string }) => channel.name)).toEqual(['newest channel'])
      expect(listChannels.mock.calls[0][3].signal.aborted).toBe(true)

      resolveOlder({ items: [{ id: 1, name: 'obsolete channel' }], total: 1 })
      await older
      expect(vm.channels.map((channel: { name: string }) => channel.name)).toEqual(['newest channel'])
      expect(vm.pagination.total).toBe(1)
      expect(vm.loading).toBe(false)
      expect(showError).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('blocks additional syncs while one request is in flight and adds its models once', async () => {
    let resolveSync!: (value: SyncPricingModelsResult) => void
    syncPricingModels.mockReturnValue(new Promise(resolve => { resolveSync = resolve }))
    const wrapper = mountView()
    await openDialog(wrapper)
    await enablePlatform(wrapper, 'openai')
    await visibleSyncButtons(wrapper)[0].trigger('click')
    await visibleSyncButtons(wrapper)[0].trigger('click')
    await enablePlatform(wrapper, 'opencode_go')

    expect(visibleSyncButtons(wrapper)[0].attributes('disabled')).toBeDefined()
    await visibleSyncButtons(wrapper)[0].trigger('click')
    expect(syncPricingModels).toHaveBeenCalledOnce()
    expect(syncPricingModels).toHaveBeenCalledWith('openai')

    resolveSync({ platform: 'openai', refresh_status: 'current', catalog_version: 'test', warning_code: '', models: [{
      model: 'gpt-latest', matched_model: '', platform: 'openai', status: 'manual_required',
      source: 'none', reason_code: 'exact_price_unavailable', pricing: null
    }] })
    await flushPromises()
    expect(wrapper.findAll('.pricing-entry')).toHaveLength(1)
    expect(wrapper.get('.pricing-entry').text()).toBe('gpt-latest')
    expect(visibleSyncButtons(wrapper)[0].attributes('disabled')).toBeUndefined()
    expect(showError).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('debounces search and resets pagination on page size, page and sort changes', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mountView()
      await flushPromises()
      const vm = wrapper.vm as any
      const search = wrapper.get('input[placeholder="admin.channels.searchChannels"]')
      await search.setValue('  relay  ')
      await vi.advanceTimersByTimeAsync(299)
      expect(listChannels).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      await flushPromises()
      expect(listChannels).toHaveBeenLastCalledWith(
        1,
        expect.any(Number),
        expect.objectContaining({ search: '  relay  ', sort_by: 'created_at', sort_order: 'desc' }),
        { signal: expect.any(AbortSignal) }
      )

      vm.handlePageChange(3)
      await flushPromises()
      expect(listChannels.mock.lastCall[0]).toBe(3)
      vm.handlePageSizeChange(50)
      await flushPromises()
      expect(listChannels.mock.lastCall[0]).toBe(1)
      expect(listChannels.mock.lastCall[1]).toBe(50)
      vm.handleSort('name', 'asc')
      await flushPromises()
      expect(listChannels).toHaveBeenLastCalledWith(
        1,
        50,
        expect.objectContaining({ sort_by: 'name', sort_order: 'asc' }),
        { signal: expect.any(AbortSignal) }
      )
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('manages model mappings, pricing entries, account-stat rules and composite suppliers', async () => {
    const wrapper = mountView()
    try {
      await openDialog(wrapper)
      await enablePlatform(wrapper, 'anthropic')
      const vm = wrapper.vm as any
      const sectionIndex = vm.form.platforms.findIndex((section: any) => section.platform === 'anthropic')
      const section = vm.form.platforms[sectionIndex]

      vm.addMappingEntry(sectionIndex)
      vm.addMappingEntry(sectionIndex)
      expect(Object.keys(section.model_mapping)).toEqual(['model-1', 'model-2'])
      vm.renameMappingKey(sectionIndex, 'model-1', '  gpt-4o  ')
      expect(section.model_mapping).toEqual({ 'model-2': '', 'gpt-4o': '' })
      vm.renameMappingKey(sectionIndex, 'gpt-4o', 'model-2')
      vm.renameMappingKey(sectionIndex, 'gpt-4o', '   ')
      expect(section.model_mapping).toEqual({ 'model-2': '', 'gpt-4o': '' })
      vm.removeMappingEntry(sectionIndex, 'model-2')
      expect(section.model_mapping).toEqual({ 'gpt-4o': '' })

      vm.addPricingEntry(sectionIndex)
      vm.addPricingEntry(sectionIndex)
      expect(section.model_pricing).toHaveLength(2)
      vm.removePricingEntry(sectionIndex, 0)
      expect(section.model_pricing).toHaveLength(1)

      vm.addAccountStatsRule(sectionIndex)
      expect(section.account_stats_pricing_rules).toHaveLength(1)
      vm.addRulePricingEntry(sectionIndex, 0)
      expect(section.account_stats_pricing_rules[0].pricing).toHaveLength(1)
      vm.removeRulePricingEntry(sectionIndex, 0, 0)
      expect(section.account_stats_pricing_rules[0].pricing).toEqual([])
      vm.removeAccountStatsRule(sectionIndex, 0)
      expect(section.account_stats_pricing_rules).toEqual([])
      expect(vm.getGroupNameById(999)).toBe('#999')

      vm.togglePlatform('composite')
      vm.selectCompositeSupplier('not-a-platform')
      expect(vm.compositeSupplier).toBe('openai')
      vm.selectCompositeSupplier('openai')
      const composite = vm.form.platforms.find((item: any) => item.platform === 'composite')
      composite.group_ids = [1, 2]
      const openai = vm.form.platforms.find((item: any) => item.platform === 'openai')
      openai.group_ids = [2, 3]
      expect(vm.sectionGroupIds(openai)).toEqual([2, 3, 1])
    } finally {
      wrapper.unmount()
    }
  })
})

describe('ChannelsView behavior branches', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    listChannels.mockResolvedValue({ items: [], total: 0 })
    getGroups.mockResolvedValue([
      { id: 1, name: 'OpenAI Group', platform: 'openai' },
      { id: 2, name: 'Claude Group', platform: 'claude' },
    ])
    syncPricingModels.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('covers grouping helpers, pricing splitting, rule account search state and API conversions', async () => {
    const wrapper = mountView()
    try {
      await openDialog(wrapper)
      const vm = wrapper.vm as any
      expect(vm.formatDate('')).toBe('-')
      expect(vm.formatDate('2026-12-18T00:00:00Z')).not.toBe('-')

      vm.allGroups = [
        { id: 1, name: 'OpenAI Group', platform: 'openai' },
        { id: 2, name: 'Claude Group', platform: 'claude' },
      ]
      vm.allChannelsForConflict = [
        { id: 1, name: 'Existing Channel', group_ids: [1, 2] },
      ]
      expect(vm.getGroupChannelName(1)).toBe('Existing Channel')
      expect(vm.getGroupChannelName(99)).toBe('')
      expect(vm.getGroupInOtherChannelLabel(1)).toBe('admin.channels.form.inOtherChannel')

      vm.togglePlatform('openai')
      const sectionIdx = vm.form.platforms.findIndex((section: any) => section.platform === 'openai')
      vm.toggleGroupInSection(sectionIdx, 1)
      expect(vm.form.platforms[sectionIdx].group_ids).toEqual([1])
      vm.toggleGroupInSection(sectionIdx, 1)
      expect(vm.form.platforms[sectionIdx].group_ids).toEqual([])

      const pricingSpy = vi.spyOn(channelsAPI, 'getModelDefaultPricing').mockRejectedValue(new Error('no pricing'))
      vm.addPricingEntry(sectionIdx)
      vm.form.platforms[sectionIdx].model_pricing[0].models = ['model-a']
      await vm.splitPricingEntry(sectionIdx, 0, [])
      await vm.splitPricingEntry(sectionIdx, 99, ['x'])
      await vm.splitPricingEntry(sectionIdx, 0, ['model-b', 'model-c'])
      expect(vm.form.platforms[sectionIdx].model_pricing.map((entry: any) => entry.models)).toEqual([
        ['model-a'], ['model-b'], ['model-c'],
      ])
      const rule = { pricing: [{ models: ['r-a'] }] }
      await vm.splitRulePricingEntry('openai', rule, 0, [])
      await vm.splitRulePricingEntry('openai', rule, 9, ['x'])
      await vm.splitRulePricingEntry('openai', rule, 0, ['r-b'])
      expect(rule.pricing.map((entry: any) => entry.models)).toEqual([['r-a'], ['r-b']])
      expect(await vm.resolveSplitEntry('', 'model-z')).toMatchObject({ models: ['model-z'] })
      pricingSpy.mockRestore()

      const ruleAccount = { account_ids: [] as number[] }
      vm.selectRuleAccount(ruleAccount, { id: 5, name: 'Account Five', platform: 'openai' }, 'openai', 0)
      vm.selectRuleAccount(ruleAccount, { id: 5, name: 'Account Five', platform: 'openai' }, 'openai', 0)
      expect(ruleAccount.account_ids).toEqual([5])
      expect(vm.getRuleAccountLabel(5)).toBe('Account Five #5')
      expect(vm.getRuleAccountLabel(77)).toBe('#77')
      vm.removeRuleAccount(ruleAccount, 5)
      vm.removeRuleAccount(ruleAccount, 5)
      expect(ruleAccount.account_ids).toEqual([])
      vm.showRuleAccountDropdown = { 'openai-0': true }
      vm.handleRuleAccountClickOutside({ target: document.createElement('div') })
      expect(vm.showRuleAccountDropdown['openai-0']).toBe(false)
      const container = document.createElement('div')
      container.className = 'rule-account-search-container'
      vm.showRuleAccountDropdown = { 'openai-0': true }
      vm.handleRuleAccountClickOutside({ target: container })
      expect(vm.showRuleAccountDropdown['openai-0']).toBe(true)
      vm.ruleAccountSearchKeyword = { 'openai-0': 'acc' }
      vm.ruleAccountSearchResults = { 'openai-0': [{ id: 5, name: 'Account Five', platform: 'openai' }] }
      vm.onRuleAccountSearchInput('openai', 0)
      vm.onRuleAccountSearchFocus('openai', 0)
      vm.clearAllRuleAccountSearchState()
      expect(vm.showRuleAccountDropdown).toEqual({})
      expect(vm.ruleAccountSearchKeyword).toEqual({})
      expect(vm.ruleAccountSearchResults).toEqual({})

      vm.form.platforms[sectionIdx].account_stats_pricing_rules = [{
        name: 'Rule', group_ids: [1], account_ids: [5],
        pricing: [
          { ...vm.form.platforms[sectionIdx].model_pricing[0], models: [] },
          { ...vm.form.platforms[sectionIdx].model_pricing[0], models: ['gpt-5'], input_price: 2, output_price: 3, per_request_price: '1.5', intervals: [] },
        ],
      }]
      const apiRules = vm.accountStatsRulesToAPI()
      expect(apiRules).toHaveLength(1)
      expect(apiRules[0].pricing).toHaveLength(1)
      expect(apiRules[0].pricing[0]).toMatchObject({
        platform: 'openai', models: ['gpt-5'], input_price: 0.000002, output_price: 0.000003, per_request_price: 1.5,
      });

      (adminAPI as any).accounts = {
        list: vi.fn(),
        getById: vi.fn()
          .mockResolvedValueOnce({ id: 5, name: 'Account Five' })
          .mockRejectedValueOnce(new Error('missing account')),
      }
      vm.ruleAccountNameCache = {}
      vm.form.platforms[sectionIdx].account_stats_pricing_rules[0].account_ids = [5, 6]
      await vm.populateRuleAccountNameCache()
      expect(vm.ruleAccountNameCache[5]).toBe('Account Five')
      expect(vm.getRuleAccountLabel(6)).toBe('#6')

      vm.form.platforms = []
      vm.allGroups = [{ id: 1, name: 'OpenAI Group', platform: 'openai' }]
      vm.togglePlatform('openai')
      vm.form.platforms[vm.form.platforms.findIndex((s: any) => s.platform === 'openai')].enabled = true
      vm.distributeRulesToPlatforms([
        { name: 'By group', group_ids: [1], account_ids: [5], pricing: [{ platform: 'openai', models: ['m1'], input_price: 0.000001, output_price: 0.000002, cache_write_price: null, cache_write_1h_price: null, cache_write_12h_price: null, cache_read_price: null, reasoning_effort_multipliers: { high: 2 }, image_input_price: null, image_output_price: null, per_request_price: null, intervals: [], billing_mode: 'token' }] },
        { name: 'By pricing platform', group_ids: [], account_ids: [], pricing: [{ platform: 'claude', models: ['c1'] }] },
        { name: 'Unknown', group_ids: [99], account_ids: [], pricing: [] },
      ])
      const sections = vm.form.platforms
      expect(sections.find((s: any) => s.platform === 'openai').account_stats_pricing_rules).toHaveLength(1)
      expect(sections.find((s: any) => s.platform === 'openai').account_stats_pricing_rules[0].pricing[0].input_price).toBe(1)
      vm.resetForm()
      expect(vm.form.platforms).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })

  it('validates submit branches and handles pagination, sorting and account search failures', async () => {
    const wrapper = mountView()
    try {
      await openDialog(wrapper)
      const vm = wrapper.vm as any

      await vm.handleSubmit()
      expect(showError).toHaveBeenLastCalledWith('admin.channels.nameRequired')
      vm.form.name = 'Channel A'
      vm.togglePlatform('openai')
      const sectionIdx = vm.form.platforms.findIndex((section: any) => section.platform === 'openai')
      await vm.handleSubmit()
      expect(showError).toHaveBeenLastCalledWith('admin.channels.noGroupsSelected')
      vm.form.platforms[sectionIdx].group_ids = [1]
      vm.addPricingEntry(sectionIdx)
      await vm.handleSubmit()
      expect(showError).toHaveBeenLastCalledWith('admin.channels.emptyModelsInPricing')
      vm.form.platforms[sectionIdx].model_pricing[0].models = ['gpt-5']
      vm.form.platforms[sectionIdx].model_pricing[0].billing_mode = 'per_request'
      await vm.handleSubmit()
      expect(showError).toHaveBeenLastCalledWith('admin.channels.form.perRequestPriceRequired')
      vm.form.platforms[sectionIdx].model_pricing[0].billing_mode = 'token'
      vm.form.platforms[sectionIdx].model_pricing[0].reasoning_effort_multipliers = { bad: 0 }
      await vm.handleSubmit()
      expect(showError).toHaveBeenLastCalledWith(expect.stringContaining('gpt-5'))
      vm.form.platforms[sectionIdx].model_pricing[0].reasoning_effort_multipliers = null
      vm.form.platforms[sectionIdx].model_pricing.push({ ...vm.form.platforms[sectionIdx].model_pricing[0], models: ['gpt-5'] })
      await vm.handleSubmit()
      expect(showError).toHaveBeenLastCalledWith('admin.channels.modelConflict')
      vm.form.platforms[sectionIdx].model_pricing.pop()
      vm.form.platforms[sectionIdx].model_mapping = { 'gpt-*': 'up', 'gpt-5': 'dup' }
      await vm.handleSubmit()
      expect(showError).toHaveBeenLastCalledWith('admin.channels.mappingConflict')

      listChannels.mockClear()
      vm.handlePageSizeChange(50)
      expect(vm.pagination.page).toBe(1)
      vm.handleSort('name', 'asc')
      expect(vm.sortState).toEqual({ sort_by: 'name', sort_order: 'asc' })
      await flushPromises()
      expect(listChannels).toHaveBeenCalled();

      (adminAPI as any).accounts = {
        list: vi.fn().mockRejectedValueOnce(new Error('search failed')).mockResolvedValueOnce({ items: [{ id: 5, name: 'Acc', platform: 'openai' }] }),
        getById: vi.fn(),
      }
      vi.useFakeTimers()
      vm.onRuleAccountSearchInput('openai', 0)
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()
      expect(vm.ruleAccountSearchResults['openai-0']).toEqual([])
      vm.onRuleAccountSearchFocus('openai', 0)
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()
      expect(vm.ruleAccountSearchResults['openai-0']).toEqual([{ id: 5, name: 'Acc', platform: 'openai' }])
    } finally {
      vi.useRealTimers()
      wrapper.unmount()
    }
  })

  it('labels group ids and validates account-stats rule pricing before channel submission', async () => {
    getGroups.mockResolvedValue([{ id: 1, name: 'Group A' }])
    const wrapper = mountView()
    await openDialog(wrapper)
    const vm = wrapper.vm as any
    try {
      expect(vm.getGroupNameById(1)).toBe('Group A')
      expect(vm.getGroupNameById(99)).toBe('#99')

      await enablePlatform(wrapper, 'openai')
      const section = vm.form.platforms.find((item: any) => item.platform === 'openai')
      const index = vm.form.platforms.indexOf(section)
      section.group_ids = [1]
      vm.form.name = 'Rule channel'

      vm.addAccountStatsRule(index)
      vm.addRulePricingEntry(index, 0)
      expect(section.account_stats_pricing_rules).toHaveLength(1)
      expect(section.account_stats_pricing_rules[0].pricing).toHaveLength(1)
      vm.addRulePricingEntry(index, 0)
      expect(section.account_stats_pricing_rules[0].pricing).toHaveLength(2)
      vm.removeRulePricingEntry(index, 0, 1)
      expect(section.account_stats_pricing_rules[0].pricing).toHaveLength(1)
      vm.addAccountStatsRule(index)
      expect(section.account_stats_pricing_rules).toHaveLength(2)
      vm.removeAccountStatsRule(index, 1)
      expect(section.account_stats_pricing_rules).toHaveLength(1)

      const entry = section.account_stats_pricing_rules[0].pricing[0]
      entry.models = ['gpt-5']
      entry.reasoning_effort_multipliers = { bogus: '2' }
      await vm.handleSubmit()
      expect(showError).toHaveBeenCalledWith(expect.stringContaining('reasoningEffortLevelInvalid'))
      expect(vm.activeTab).toBe('openai')
      expect(vm.showDialog).toBe(true)
    } finally {
      wrapper.unmount()
    }
  })
})