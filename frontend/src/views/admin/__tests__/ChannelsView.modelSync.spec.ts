import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BUILTIN_PLATFORM_CATALOG,
  resetPlatformCatalog,
  setPlatformCatalog
} from '@/constants/platformCatalog'
import ChannelsView from '@/views/admin/ChannelsView.vue'
import type { SyncPricingModelsResult } from '@/api/admin/channels'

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
        Toggle: true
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
