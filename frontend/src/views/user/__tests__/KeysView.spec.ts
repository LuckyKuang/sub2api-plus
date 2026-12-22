import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { setAdminSupportContext } from '@/utils/adminSupportContext'
import type { ApiKey } from '@/types'
import { keysAPI } from '@/api'
import { getKeyQuotes } from '@/api/channels'
import { group as catalogGroup, offer as catalogOffer, pricing as catalogPricing, rateQuote } from '@/components/channels/__tests__/catalogFixtures'
import PlanModelCatalog from '@/components/payment/PlanModelCatalog.vue'
import CheckboxDropdown from '@/components/common/CheckboxDropdown.vue'
import KeysView from '../KeysView.vue'
import NativeAccessFields from '@/components/keys/NativeAccessFields.vue'
import en from '@/i18n/locales/en'
import zh from '@/i18n/locales/zh'
import { notifyLocaleChanged } from '@/utils/localeRefresh'

let statusLocale: 'en' | 'zh' = 'en'

const {
  listKeys,
  getKeyById,
  updateKey,
  getPublicSettings,
  getDashboardApiKeysUsage,
  getAvailableGroups,
  getUserGroupRates,
  showError,
  showSuccess,
  copyToClipboard,
  isCurrentStep,
  nextStep,
} = vi.hoisted(() => ({
  listKeys: vi.fn(),
  getKeyById: vi.fn(),
  updateKey: vi.fn(),
  getPublicSettings: vi.fn(),
  getDashboardApiKeysUsage: vi.fn(),
  getAvailableGroups: vi.fn(),
  getUserGroupRates: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  copyToClipboard: vi.fn(),
  isCurrentStep: vi.fn(),
  nextStep: vi.fn(),
}))

const messages: Record<string, string> = {
  'common.actions': 'Actions',
  'common.name': 'Name',
  'common.refresh': 'Refresh',
  'common.status': 'Status',
  'keys.apiKey': 'API Key',
  'keys.allGroups': 'All Groups',
  'keys.allStatus': 'All Status',
  'keys.columnSettings': 'Column Settings',
  'keys.createKey': 'Create API Key',
  'keys.created': 'Created',
  'keys.expiresAt': 'Expires',
  'keys.group': 'Group',
  'keys.id': 'ID',
  'keys.currentConcurrency': 'Current Concurrency',
  'keys.lastUsedAt': 'Last Used',
  'keys.lastUsedIP': 'Last Used IP',
  'keys.rateLimitColumn': 'Rate Limit',
  'keys.searchPlaceholder': 'Search name or key...',
  'keys.status.active': 'Active',
  'keys.status.expired': 'Expired',
  'keys.status.inactive': 'Inactive',
  'keys.status.quota_exhausted': 'Quota exhausted',
  'keys.testKey': 'Test',
  'keys.usage': 'Usage',
}

vi.mock('@/api', () => ({
  keysAPI: {
    list: listKeys,
    getById: getKeyById,
    create: vi.fn(),
    update: updateKey,
    delete: vi.fn(),
    toggleStatus: vi.fn(),
  },
  authAPI: {
    getPublicSettings,
  },
  usageAPI: {
    getDashboardApiKeysUsage,
  },
  userGroupsAPI: {
    getAvailable: getAvailableGroups,
    getUserGroupRates,
  },
}))

vi.mock('@/api/client', () => ({ apiClient: { get: vi.fn(async () => ({ data: { endpoints: ['/v1/responses'], conversion_endpoints: ['/v1/responses'], models: [{ name: 'public-model', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: ['/v1/responses'] }] } })) } }))

vi.mock('@/api/channels', () => ({ getKeyQuotes: vi.fn(async () => ({ groups: [], user_rate_status: 'loaded' })) }))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError,
    showSuccess,
  }),
}))

vi.mock('@/stores/onboarding', () => ({
  useOnboardingStore: () => ({
    isCurrentStep,
    nextStep,
  }),
}))

vi.mock('@/composables/useClipboard', () => ({
  useClipboard: () => ({
    copyToClipboard,
  }),
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key.startsWith('keys.status.')
        ? { en, zh }[statusLocale].keys.status[key.slice('keys.status.'.length) as ApiKey['status']] ?? key
        : key.startsWith('keys.errors.')
          ? { en, zh }[statusLocale].keys.errors[key.slice('keys.errors.'.length) as keyof typeof en.keys.errors] ?? key
        : messages[key] ?? key,
    }),
  }
})

const createApiKey = (): ApiKey => ({
  id: 1,
  user_id: 1,
  key: 'sk-test-key',
  name: 'test-key',
  group_id: null,
  status: 'active',
  ip_whitelist: [],
  ip_blacklist: [],
  last_used_at: null,
  last_used_ip: null,
  quota: 0,
  quota_used: 0,
  expires_at: null,
  created_at: '2026-06-27T00:00:00Z',
  updated_at: '2026-06-27T00:00:00Z',
  current_concurrency: 3,
  rate_limit_5h: 0,
  rate_limit_1d: 0,
  rate_limit_7d: 0,
  usage_5h: 0,
  usage_1d: 0,
  usage_7d: 0,
  window_5h_start: null,
  window_1d_start: null,
  window_7d_start: null,
  reset_5h_at: null,
  reset_1d_at: null,
  reset_7d_at: null,
})

const AppLayoutStub = {
  template: '<div><slot /></div>',
}

const TablePageLayoutStub = {
  template: `
    <div>
      <slot name="filters" />
      <slot name="actions" />
      <slot name="table" />
      <slot name="pagination" />
    </div>
  `,
}

const DataTableStub = {
  name: 'DataTable',
  props: { columns: Array, data: Array, selectedKeys: Array, selectable: Boolean, loading: Boolean },
  emits: ['sort', 'update:selectedKeys'],
  template: `
    <div>
      <div data-test="columns">{{ columns.map((col) => col.key).join(',') }}</div>
      <div data-test="columns-meta">{{ JSON.stringify(columns.map((col) => ({ key: col.key, sortable: !!col.sortable }))) }}</div>
      <button data-test="sort-current-concurrency" @click="$emit('sort', 'current_concurrency', 'asc')">
        Sort Current Concurrency
      </button>
      <div v-for="row in data" :key="row.id">
        <div
          v-if="columns.some((col) => col.key === 'id')"
          data-test="key-id"
        >
          <slot name="cell-id" :value="row.id" :row="row" />
        </div>
        <slot name="cell-name" :value="row.name" :row="row" />
        <slot name="cell-key" :value="row.key" :row="row" />
        <div data-test="key-status"><slot name="cell-status" :value="row.status" :row="row" /></div>
        <div data-test="key-group"><slot name="cell-group" :row="row" /></div>
        <div data-test="key-rate-limit"><slot name="cell-rate_limit" :row="row" /></div>
        <slot name="cell-actions" :row="row" />
        <div data-test="current-concurrency">
          <slot name="cell-current_concurrency" :value="row.current_concurrency" :row="row" />
        </div>
        <div data-test="usage">
          <slot name="cell-usage" :row="row" />
        </div>
        <div
          v-if="columns.some((col) => col.key === 'last_used_ip')"
          data-test="last-used-ip"
        >
          <slot name="cell-last_used_ip" :value="row.last_used_ip" :row="row" />
        </div>
      </div>
      <slot name="empty" />
    </div>
  `,
}

const SelectStub = {
  name: 'Select',
  props: ['modelValue', 'options'],
  emits: ['update:modelValue'],
  template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"></select>',
}

const SearchInputStub = {
  name: 'SearchInput',
  props: ['modelValue'],
  emits: ['update:modelValue', 'search'],
  template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

const PaginationStub = {
  name: 'Pagination',
  props: ['page', 'total', 'pageSize'],
  emits: ['update:page', 'update:pageSize'],
  template: `
    <div>
      <button data-test="page-size-50" @click="$emit('update:pageSize', 50)">50</button>
      <button data-test="page-2" @click="$emit('update:page', 2)">Page 2</button>
    </div>
  `,
}

const IconStub = {
  props: ['name'],
  template: '<span data-test="icon">{{ name }}</span>',
}

const mountView = async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  })
  await router.push('/keys')
  await router.isReady()
  const wrapper = mount(KeysView, {
    global: {
      plugins: [router],
      stubs: {
        AppLayout: AppLayoutStub,
        TablePageLayout: TablePageLayoutStub,
        DataTable: DataTableStub,
        Pagination: PaginationStub,
        BaseDialog: {
          props: ['show', 'title'],
          emits: ['close'],
          template: '<div v-if="show" role="dialog"><button data-test="close-dialog" @click="$emit(\'close\')">Close</button><slot /><slot name="footer" /></div>',
        },
        ConfirmDialog: true,
        EmptyState: true,
        Select: SelectStub,
        SearchInput: SearchInputStub,
        Icon: IconStub,
        UseKeyModal: true,
        KeyTestModal: true,
        BulkEditKeysModal: true,
        EndpointPopover: true,
        GroupBadge: true,
        GroupOptionItem: true,
        Teleport: true,
      },
    },
  })
  await flushPromises()
  await nextTick()
  return wrapper
}

const visibleColumnKeys = (wrapper: VueWrapper) =>
  wrapper.get('[data-test="columns"]').text().split(',').filter(Boolean)

const visibleColumnMeta = (wrapper: VueWrapper): Array<{ key: string; sortable: boolean }> =>
  JSON.parse(wrapper.get('[data-test="columns-meta"]').text())

const getButtonByText = (wrapper: VueWrapper, text: string) => {
  const button = wrapper.findAll('button').find((item) => item.text().includes(text))
  if (!button) {
    throw new Error(`Button not found: ${text}`)
  }
  return button
}

const openRowMenu = async (wrapper: VueWrapper, index = 0) => {
  const moreButtons = wrapper.findAll('button').filter((button) => button.text().includes('common.more'))
  await moreButtons[index]!.trigger('click')
  await flushPromises()
}

const clickRowEdit = async (wrapper: VueWrapper, index = 0) => {
  await openRowMenu(wrapper, index)
  await getButtonByText(wrapper, 'common.edit').trigger('click')
  await flushPromises()
}

describe('user KeysView column settings', () => {
  it('refreshes translated groups and keys while preserving an open create draft', async () => {
    const wrapper = await mountView()
    await getButtonByText(wrapper, 'Create API Key').trigger('click')
    await nextTick()
    const name = wrapper.get('input[data-tour="key-form-name"]')
    await name.setValue('Unsubmitted key')
    const beforeKeys = listKeys.mock.calls.length
    const beforeGroups = getAvailableGroups.mock.calls.length
    notifyLocaleChanged()
    await flushPromises()
    expect(listKeys.mock.calls.length).toBe(beforeKeys + 1)
    expect(getAvailableGroups.mock.calls.length).toBe(beforeGroups + 1)
    expect(wrapper.get('input[data-tour="key-form-name"]').element).toBe(name.element)
    expect((name.element as HTMLInputElement).value).toBe('Unsubmitted key')
    expect(keysAPI.create).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  afterEach(() => setAdminSupportContext(null))
  beforeEach(() => {
    statusLocale = 'en'
    localStorage.clear()

    listKeys.mockReset()
    getKeyById.mockReset().mockResolvedValue({ ...createApiKey(), group_binding_mode: 'custom', aggregate_group_ids: [1, 2] })
    updateKey.mockReset()
    vi.mocked(keysAPI.create).mockReset()
    vi.mocked(keysAPI.toggleStatus).mockReset()
    vi.mocked(keysAPI.delete).mockReset()
    getPublicSettings.mockReset()
    getDashboardApiKeysUsage.mockReset()
    getAvailableGroups.mockReset()
    getUserGroupRates.mockReset()
    vi.mocked(getKeyQuotes).mockReset().mockResolvedValue({ groups: [], user_rate_status: 'loaded' })
    showError.mockReset()
    showSuccess.mockReset()
    copyToClipboard.mockReset()
    isCurrentStep.mockReset()
    nextStep.mockReset()

    listKeys.mockResolvedValue({
      items: [createApiKey()],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    getPublicSettings.mockResolvedValue({})
    getDashboardApiKeysUsage.mockResolvedValue({ stats: {} })
    getAvailableGroups.mockResolvedValue([])
    getUserGroupRates.mockResolvedValue({})
    isCurrentStep.mockReturnValue(false)
  })

  it.each([
    { locale: 'en', label: 'Disabled' },
    { locale: 'zh', label: '已禁用' },
  ] as const)('translates backend disabled status and filter in $locale', async ({ locale, label }) => {
    statusLocale = locale
    const key: ApiKey = { ...createApiKey(), group_id: 1, status: 'disabled' }
    listKeys.mockResolvedValue({ items: [key], total: 1, page: 1, page_size: 20, pages: 1 })
    const wrapper = await mountView()
    expect(wrapper.get('[data-test="key-status"]').text()).toBe(label)
    expect(wrapper.text()).not.toContain('keys.status.disabled')
    const filter = wrapper.findAllComponents({ name: 'Select' })
      .find(select => select.props('options').some((option: { value: string }) => option.value === 'disabled'))!
    expect(filter.props('options')).toContainEqual({ value: 'disabled', label })
    filter.vm.$emit('update:modelValue', 'disabled')
    await flushPromises()
    expect(listKeys).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ status: 'disabled' }), expect.any(Object))

    await clickRowEdit(wrapper)
    const status = wrapper.findAllComponents({ name: 'Select' })
      .find(select => select.props('options').length === 2 && select.props('options')[0].value === 'active')!
    expect(status.props('modelValue')).toBe('inactive')
    await wrapper.get('#key-form').trigger('submit')
    await flushPromises()
    const updates = updateKey.mock.calls[0][1]
    expect(updates).not.toHaveProperty('status')
    wrapper.unmount()
  })

  // Cancel must not launch, selecting one transport launches once, and
  // Antigravity retains its independent client choices.
  it.each([
    { platform: 'openai', choice: 'codexHttp', app: 'codex', webSocket: false },
    { platform: 'openai', choice: 'codexWebSocket', app: 'codex', webSocket: true },
    { platform: 'antigravity', choice: 'geminiCli', app: 'gemini', webSocket: undefined },
  ])('imports a $platform key to CC Switch after choosing $choice', async ({ platform, choice, app, webSocket }) => {
    listKeys.mockResolvedValueOnce({
      items: [{ ...createApiKey(), group_id: 1, group: { id: 1, name: 'Test group', platform } }],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    const wrapper = await mountView()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    try {
      await getButtonByText(wrapper, 'common.more').trigger('click')
      await getButtonByText(wrapper, 'keys.importToCcSwitch').trigger('click')
      expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
      await wrapper.get('[data-test="close-dialog"]').trigger('click')
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      expect(open).not.toHaveBeenCalled()

      await getButtonByText(wrapper, 'common.more').trigger('click')
      await getButtonByText(wrapper, 'keys.importToCcSwitch').trigger('click')
      await getButtonByText(wrapper, `keys.ccsClientSelect.${choice}`).trigger('click')
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      expect(open).toHaveBeenCalledTimes(1)
      expect(open).toHaveBeenCalledWith(expect.stringMatching(/^ccswitch:\/\/v1\/import\?/), '_self')
      const params = new URL(open.mock.calls[0][0] as string).searchParams
      expect(params.get('app')).toBe(app)

      if (webSocket === undefined) {
        expect(params.get('endpoint')).toBe(`${window.location.origin}/antigravity`)
        expect(params.has('config')).toBe(false)
      } else {
        const { config } = JSON.parse(atob(params.get('config') || '')) as { config: string }
        const [, provider] = config.split('[model_providers.sub2api]\n')
        expect(provider).toContain(`\nsupports_websockets = ${webSocket}\n`)
        expect(provider).toContain(`base_url = "${window.location.origin}"`)
        expect(provider).toContain('experimental_bearer_token = "sk-test-key"')
      }
    } finally {
      open.mockRestore()
      wrapper.unmount()
    }
  })

  it.each([
    { choice: 'claudeCode', app: 'claude' },
    { choice: 'codexHttp', app: 'codex' },
    { choice: 'geminiCli', app: 'gemini' },
  ])('imports a Composite key as $app after choosing $choice', async ({ choice, app }) => {
    listKeys.mockResolvedValueOnce({
      items: [{ ...createApiKey(), group_id: 1, group: { id: 1, name: 'Composite group', platform: 'composite' } }],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    const wrapper = await mountView()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    try {
      await openRowMenu(wrapper)
      await getButtonByText(wrapper, 'keys.importToCcSwitch').trigger('click')
      const dialog = wrapper.get('[role="dialog"]')
      expect(dialog.text()).toContain('keys.ccsClientSelect.claudeCode')
      expect(dialog.text()).toContain('keys.ccsClientSelect.codexHttp')
      expect(dialog.text()).toContain('keys.ccsClientSelect.geminiCli')
      expect(dialog.text()).not.toContain('keys.ccsClientSelect.codexWebSocket')
      expect(open).not.toHaveBeenCalled()

      await getButtonByText(wrapper, `keys.ccsClientSelect.${choice}`).trigger('click')
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      expect(open).toHaveBeenCalledTimes(1)
      expect(open).toHaveBeenCalledWith(expect.stringMatching(/^ccswitch:\/\/v1\/import\?/), '_self')
      const params = new URL(open.mock.calls[0][0] as string).searchParams
      expect(params.get('app')).toBe(app)
      expect(params.get('endpoint')).toBe(window.location.origin)
      expect(params.get('apiKey')).toBe('sk-test-key')
      if (app === 'codex') {
        expect(params.get('model')).toBe('gpt-6.1-sol')
        const { config } = JSON.parse(atob(params.get('config') || '')) as { config: string }
        expect(config).toContain('\nsupports_websockets = false\n')
        expect(config).toContain(`base_url = "${window.location.origin}"`)
        expect(config).toContain('wire_api = "responses"')
      } else {
        expect(params.has('config')).toBe(false)
      }
    } finally {
      open.mockRestore()
      wrapper.unmount()
    }
  })

  it('does not dispatch a cancelled Composite import or reuse its stale key for another row', async () => {
    const group = { id: 1, name: 'Composite group', platform: 'composite' as const }
    listKeys.mockResolvedValueOnce({
      items: [
        { ...createApiKey(), id: 1, key: 'sk-first', group_id: 1, group },
        { ...createApiKey(), id: 2, key: 'sk-second', group_id: 1, group },
      ],
      total: 2,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    const wrapper = await mountView()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    try {
      await openRowMenu(wrapper, 0)
      await getButtonByText(wrapper, 'keys.importToCcSwitch').trigger('click')
      await wrapper.get('[data-test="close-dialog"]').trigger('click')
      expect(open).not.toHaveBeenCalled()

      await openRowMenu(wrapper, 1)
      await getButtonByText(wrapper, 'keys.importToCcSwitch').trigger('click')
      await getButtonByText(wrapper, 'keys.ccsClientSelect.claudeCode').trigger('click')
      expect(open).toHaveBeenCalledTimes(1)
      const params = new URL(open.mock.calls[0][0] as string).searchParams
      expect(params.get('apiKey')).toBe('sk-second')
    } finally {
      open.mockRestore()
      wrapper.unmount()
    }
  })

  it.each(['all', 'custom'] as const)('preserves the Plus aggregate-key guide early return for %s binding', async (mode) => {
    listKeys.mockResolvedValueOnce({
      items: [{ ...createApiKey(), group_binding_mode: mode, group_id: null }],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    const wrapper = await mountView()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    try {
      await openRowMenu(wrapper)
      await getButtonByText(wrapper, 'keys.importToCcSwitch').trigger('click')
      await flushPromises()
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      const guide = wrapper.findComponent({ name: 'UseKeyModal' })
      expect(guide.props('show')).toBe(true)
      expect(guide.props('apiKey')).toBe('sk-test-key')
      expect(open).not.toHaveBeenCalled()
    } finally {
      open.mockRestore()
      wrapper.unmount()
    }
  })

  it('shows Test and Use Key before one more menu and opens the row test dialog', async () => {
    const wrapper = await mountView()
    const actions = wrapper.get('.table-actions').findAll('button')
    expect(actions[0]!.text()).toContain('Test')
    expect(actions[1]!.text()).toContain('keys.useKey')
    expect(actions[2]!.text()).toContain('common.more')

    await actions[2]!.trigger('click')
    await flushPromises()
    const menuItems = wrapper.findAll('[role="menuitem"]')
    expect(menuItems[0]!.text()).toContain('common.edit')
    expect(menuItems[1]!.text()).toContain('keys.importToCcSwitch')
    expect(menuItems[2]!.text()).toContain('keys.disable')
    expect(menuItems[3]!.text()).toContain('common.delete')

    await getButtonByText(wrapper, 'Test').trigger('click')
    await flushPromises()
    const testModal = wrapper.findComponent({ name: 'KeyTestModal' })
    expect(testModal.props('show')).toBe(true)
    expect(testModal.props('apiKey')).toMatchObject({ id: 1, key: 'sk-test-key' })
    wrapper.unmount()
  })

  it('keeps full key copying and configuration guides available in read-only assistance', async () => {
    setAdminSupportContext({ actorId: 1, userId: 42 })
    const wrapper = await mountView()
    expect(wrapper.get('[data-tour="keys-create-btn"]').attributes()).toHaveProperty('disabled')
    // Disable and delete live in the row's "more" menu; opening it stays allowed.
    await getButtonByText(wrapper, 'common.more').trigger('click')
    await flushPromises()
    expect(getButtonByText(wrapper, 'keys.disable').attributes()).toHaveProperty('disabled')
    expect(getButtonByText(wrapper, 'common.delete').attributes()).toHaveProperty('disabled')
    await wrapper.get('button[title="keys.copyToClipboard"]').trigger('click')
    expect(copyToClipboard).toHaveBeenCalledWith('sk-test-key', 'keys.copied')
    await getButtonByText(wrapper, 'keys.useKey').trigger('click')
    await flushPromises()
    const guide = wrapper.findComponent({ name: 'UseKeyModal' })
    expect(guide.props('show')).toBe(true)
    expect(guide.props('apiKey')).toBe('sk-test-key')
    await getButtonByText(wrapper, 'Test').trigger('click')
    await flushPromises()
    const testModal = wrapper.findComponent({ name: 'KeyTestModal' })
    expect(testModal.props('show')).toBe(true)
    expect(testModal.props('apiKey')).toMatchObject({ id: 1, key: 'sk-test-key' })
    await getButtonByText(wrapper, 'common.edit').trigger('click')
    expect((wrapper.get('[data-tour="key-form-name"]').element as HTMLInputElement).value).toBe('test-key')
    expect(wrapper.get('[data-tour="key-form-name"]').attributes()).toHaveProperty('readonly')
    await wrapper.get('#key-form').trigger('submit')
    expect(updateKey).not.toHaveBeenCalled()
    expect(keysAPI.create).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([
    { initialStatus: 'quota_exhausted', status: 'active', formStatus: 'active' },
    { initialStatus: 'inactive', status: 'inactive', formStatus: 'inactive' },
    { initialStatus: 'active', status: 'active', formStatus: 'inactive' },
  ] as const)('syncs quota reset from $initialStatus to $status with form status $formStatus', async ({ initialStatus, status, formStatus }) => {
    const key: ApiKey = {
      ...createApiKey(), group_id: 1, quota: 10, quota_used: 10,
      status: initialStatus,
    }
    listKeys.mockResolvedValueOnce({ items: [key], total: 1, page: 1, page_size: 20, pages: 1 })
    updateKey.mockResolvedValue({ ...key, status, quota_used: 0 })
    const wrapper = await mountView()
    await clickRowEdit(wrapper)
    await wrapper.get('[data-tour="key-form-name"]').setValue('Unsaved name')
    const statusSelect = wrapper.findAllComponents({ name: 'Select' })
      .find((select) => select.props('options').length === 2 &&
        select.props('options')[0].value === 'active')!
    statusSelect.vm.$emit('update:modelValue', 'inactive')
    await wrapper.get('button[title="keys.resetQuotaUsed"]').trigger('click')
    const confirmation = wrapper.findAllComponents({ name: 'ConfirmDialog' })
      .find((dialog) => dialog.props('title') === 'keys.resetQuotaTitle')!
    confirmation.vm.$emit('confirm')
    await flushPromises()

    expect(updateKey).toHaveBeenNthCalledWith(1, key.id, { reset_quota: true })
    expect(wrapper.findComponent({ name: 'DataTable' }).props('data')[0])
      .toMatchObject({ status, quota_used: 0 })
    expect(statusSelect.props('modelValue')).toBe(formStatus)
    expect((wrapper.get('[data-tour="key-form-name"]').element as HTMLInputElement).value)
      .toBe('Unsaved name')

    await wrapper.get('#key-form').trigger('submit')
    await flushPromises()
    expect(updateKey).toHaveBeenNthCalledWith(2, key.id, expect.objectContaining({ name: 'Unsaved name', status: formStatus }))
    wrapper.unmount()
  })

  it('uses the default API key columns with low-frequency columns hidden', async () => {
    const wrapper = await mountView()

    expect(visibleColumnKeys(wrapper)).toEqual([
      'name',
      'key',
      'group',
      'current_concurrency',
      'usage',
      'expires_at',
      'status',
      'created_at',
      'actions',
    ])
    expect(visibleColumnKeys(wrapper)).not.toContain('rate_limit')
    expect(visibleColumnKeys(wrapper)).not.toContain('last_used_at')
    expect(visibleColumnKeys(wrapper)).not.toContain('last_used_ip')
    expect(visibleColumnKeys(wrapper)).not.toContain('id')
  })

  it('opens bulk editing with only selected visible keys', async () => {
    const wrapper = await mountView()
    const table = wrapper.findComponent({ name: 'DataTable' })
    expect(table.props('selectable')).toBe(true)
    table.vm.$emit('update:selectedKeys', [1, 99])
    await nextTick()
    await wrapper.get('[data-test="bulk-edit-keys"]').trigger('click')
    const modal = wrapper.findComponent({ name: 'BulkEditKeysModal' })
    expect(modal.props('show')).toBe(true)
    expect(modal.props('selectedKeys').map((key: ApiKey) => key.id)).toEqual([1])
    wrapper.unmount()
  })

  it.each(['filter', 'page size', 'sort'])('clears selection on %s changes', async (change) => {
    const wrapper = await mountView()
    const table = wrapper.findComponent({ name: 'DataTable' })
    table.vm.$emit('update:selectedKeys', [1])
    await nextTick()
    if (change === 'filter') {
      wrapper.findComponent({ name: 'SearchInput' }).vm.$emit('search')
    } else if (change === 'page size') {
      await wrapper.get('[data-test="page-size-50"]').trigger('click')
    } else {
      table.vm.$emit('sort', 'created_at', 'asc')
    }
    await flushPromises()
    expect(table.props('selectedKeys')).toEqual([])
    expect(wrapper.find('[data-test="bulk-edit-keys"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('removes successful keys from the selection and refreshes the table', async () => {
    listKeys.mockResolvedValue({
      items: [createApiKey(), { ...createApiKey(), id: 2, name: 'Second' }],
      total: 2, pages: 1
    })
    const wrapper = await mountView()
    const table = wrapper.findComponent({ name: 'DataTable' })
    table.vm.$emit('update:selectedKeys', [1, 2])
    await nextTick()
    await wrapper.get('[data-test="bulk-edit-keys"]').trigger('click')
    wrapper.findComponent({ name: 'BulkEditKeysModal' }).vm.$emit('updated', [1])
    await flushPromises()
    expect(listKeys).toHaveBeenCalledTimes(2)
    expect(table.props('selectedKeys')).toEqual([2])
    wrapper.unmount()
  })

  it('drops keys that are no longer visible after a refresh', async () => {
    const wrapper = await mountView()
    const table = wrapper.findComponent({ name: 'DataTable' })
    table.vm.$emit('update:selectedKeys', [1])
    await nextTick()
    listKeys.mockResolvedValue({ items: [], total: 0, pages: 0 })
    await wrapper.get('button[title="Refresh"]').trigger('click')
    await flushPromises()
    expect(table.props('selectedKeys')).toEqual([])
    wrapper.unmount()
  })

  it('shows a hidden column when toggled and persists the preference', async () => {
    const wrapper = await mountView()

    await wrapper.get('button[title="Column Settings"]').trigger('click')
    await getButtonByText(wrapper, 'Rate Limit').trigger('click')
    await nextTick()

    expect(visibleColumnKeys(wrapper)).toContain('rate_limit')
    expect(localStorage.getItem('api-key-hidden-columns')).toBe(
      JSON.stringify(['id', 'last_used_at', 'last_used_ip'])
    )
    expect(localStorage.getItem('api-key-column-settings-version')).toBe('3')
  })

  it('shows the API key ID column when toggled', async () => {
    const wrapper = await mountView()

    await wrapper.get('button[title="Column Settings"]').trigger('click')
    await getButtonByText(wrapper, 'ID').trigger('click')
    await nextTick()

    expect(visibleColumnKeys(wrapper)).toContain('id')
    expect(wrapper.get('[data-test="key-id"]').text()).toBe('#1')
    expect(visibleColumnMeta(wrapper).find((column) => column.key === 'id')?.sortable).toBe(true)
  })

  it('shows the last used IP column when toggled', async () => {
    listKeys.mockResolvedValueOnce({
      items: [{ ...createApiKey(), last_used_ip: '203.0.113.10' }],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    const wrapper = await mountView()

    await wrapper.get('button[title="Column Settings"]').trigger('click')
    await getButtonByText(wrapper, 'Last Used IP').trigger('click')
    await nextTick()

    expect(visibleColumnKeys(wrapper)).toContain('last_used_ip')
    expect(wrapper.get('[data-test="last-used-ip"]').text()).toBe('203.0.113.10')
  })

  it('restores column preferences from localStorage on mount', async () => {
    localStorage.setItem('api-key-hidden-columns', JSON.stringify(['group', 'created_at']))
    localStorage.setItem('api-key-column-settings-version', '1')

    const wrapper = await mountView()

    expect(visibleColumnKeys(wrapper)).toEqual([
      'name',
      'key',
      'current_concurrency',
      'usage',
      'rate_limit',
      'expires_at',
      'status',
      'last_used_at',
      'actions',
    ])
    expect(localStorage.getItem('api-key-hidden-columns')).toBe(
      JSON.stringify(['group', 'created_at', 'last_used_ip', 'id'])
    )
    expect(localStorage.getItem('api-key-column-settings-version')).toBe('3')
  })

  it('does not include always-visible columns in the toggleable menu', async () => {
    const wrapper = await mountView()

    await wrapper.get('button[title="Column Settings"]').trigger('click')
    await nextTick()

    const columnMenuText = wrapper.text()
    expect(columnMenuText).toContain('API Key')
    expect(columnMenuText).toContain('ID')
    expect(columnMenuText).toContain('Current Concurrency')
    expect(columnMenuText).toContain('Rate Limit')
    expect(columnMenuText).toContain('Last Used IP')
    expect(columnMenuText).not.toContain('Name')
    expect(columnMenuText).not.toContain('Actions')
  })

  it('renders the current concurrency value', async () => {
    const wrapper = await mountView()

    expect(wrapper.get('[data-test="current-concurrency"]').text()).toBe('3')
  })

  it('marks current concurrency as sortable', async () => {
    const wrapper = await mountView()

    const currentConcurrencyColumn = visibleColumnMeta(wrapper).find(
      (column) => column.key === 'current_concurrency'
    )
    expect(currentConcurrencyColumn?.sortable).toBe(true)
  })

  it.each([
    { key: 'current_concurrency', order: 'asc' },
    { key: 'group', order: 'asc' },
    { key: 'group', order: 'desc' },
  ] as const)('keeps filters and resets pagination and selection when sorting $key $order', async ({ key, order }) => {
    getAvailableGroups.mockResolvedValue([{ id: 42, name: 'OpenAI' }])
    const wrapper = await mountView()

    await wrapper.get('[data-test="page-size-50"]').trigger('click')
    await flushPromises()

    await wrapper.findComponent({ name: 'SearchInput' }).vm.$emit('update:modelValue', 'target')
    await wrapper.findComponent({ name: 'SearchInput' }).vm.$emit('search')
    await flushPromises()

    const selects = wrapper.findAllComponents({ name: 'Select' })
    await selects[0].vm.$emit('update:modelValue', 42)
    await flushPromises()
    await selects[1].vm.$emit('update:modelValue', 'active')
    await flushPromises()

    await wrapper.get('[data-test="page-2"]').trigger('click')
    await flushPromises()
    const table = wrapper.findComponent({ name: 'DataTable' })
    table.vm.$emit('update:selectedKeys', [1])
    await nextTick()
    expect(table.props('selectedKeys')).toEqual([1])
    expect(visibleColumnMeta(wrapper).find((column) => column.key === key)?.sortable).toBe(true)
    listKeys.mockClear()

    table.vm.$emit('sort', key, order)
    await flushPromises()

    expect(table.props('selectedKeys')).toEqual([])
    expect(listKeys).toHaveBeenLastCalledWith(
      1,
      50,
      {
        search: 'target',
        status: 'active',
        group_id: 42,
        sort_by: key,
        sort_order: order,
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
  })

  describe('create provider selection', () => {
    const platforms = ['anthropic', 'openai', 'kimi', 'zhipu', 'deepseek', 'minimax', 'gemini', 'grok', 'antigravity', 'composite', 'opencode_go', 'typesafe']
    const availableGroups = platforms.map((platform, index) => ({
      id: index + 1,
      // Deliberately ambiguous names: classification must follow the platform.
      name: `Shared group ${index + 1}`,
      platform,
      rate_multiplier: 1,
      subscription_type: 'standard',
    }))
    const groupSelect = (wrapper: VueWrapper) => wrapper.findComponent('[data-tour="key-form-group"]')
    const optionIds = (wrapper: VueWrapper) => groupSelect(wrapper).props('options').map((option: { value: number }) => option.value)
    const chooseProvider = (wrapper: VueWrapper, value: string) => wrapper.get(`input[name="key-provider"][value="${value}"]`).setValue()
    const openCreate = async () => {
      const wrapper = await mountView()
      await wrapper.get('[data-tour="keys-create-btn"]').trigger('click')
      return wrapper
    }

    beforeEach(() => {
      getAvailableGroups.mockResolvedValue(availableGroups)
    })

    it('creates an independent aggregate key with dynamic all scope by default', async () => {
      const wrapper = await mountView()
      await wrapper.get('[data-testid="create-aggregate-key"]').trigger('click')
      expect(wrapper.find('[data-testid="aggregate-key-fields"]').exists()).toBe(true)
      expect(wrapper.find('[data-tour="key-form-provider"]').exists()).toBe(false)
      expect(wrapper.find('[data-tour="key-form-group"]').exists()).toBe(false)
      expect(wrapper.findComponent(NativeAccessFields).exists()).toBe(false)
      await wrapper.get('[data-tour="key-form-name"]').setValue('All suppliers')
      let finishCreate!: (key: ApiKey) => void
      vi.mocked(keysAPI.create).mockReturnValueOnce(new Promise<ApiKey>(resolve => { finishCreate = resolve }))
      await wrapper.get('#key-form').trigger('submit')
      await wrapper.get('#key-form').trigger('submit')
      expect(keysAPI.create).toHaveBeenCalledOnce()
      finishCreate({ ...createApiKey(), group_binding_mode: 'all', group_id: null })
      await flushPromises()
      const args = vi.mocked(keysAPI.create).mock.calls[0]!
      expect(args[1]).toBeNull()
      expect(args[8]).toEqual({ conversion_enabled: false, default_client: '', default_endpoint: '' })
      expect(args[9]).toEqual({ group_binding_mode: 'all', aggregate_group_ids: [] })
      wrapper.unmount()
    })

    it('requires a custom selection and excludes Composite and subscription groups', async () => {
      getAvailableGroups.mockResolvedValue([...availableGroups, { id: 99, name: 'Subscription', platform: 'openai', subscription_type: 'subscription', rate_multiplier: 1 }])
      const wrapper = await mountView()
      await wrapper.get('[data-testid="create-aggregate-key"]').trigger('click')
      wrapper.findComponent('#key-aggregate-mode').vm.$emit('update:modelValue', 'custom')
      await nextTick()
      const dropdown = wrapper.getComponent(CheckboxDropdown)
      expect(dropdown.props('searchable')).toBe(true)
      const ids = dropdown.props('options').map(option => option.value)
      expect(ids).toContain(1)
      expect(ids).toContain(2)
      expect(ids).not.toContain(10)
      expect(ids).not.toContain(99)
      await wrapper.get('[data-tour="key-form-name"]').setValue('Chosen suppliers')
      await wrapper.get('#key-form').trigger('submit')
      expect(keysAPI.create).not.toHaveBeenCalled()
      expect(showError).toHaveBeenCalledWith('keys.aggregateGroupsRequired')
      dropdown.vm.$emit('update:modelValue', [1, 2])
      await nextTick()
      vi.mocked(keysAPI.create).mockResolvedValue({ ...createApiKey(), group_binding_mode: 'custom', aggregate_group_ids: [1, 2], group_id: null })
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(vi.mocked(keysAPI.create).mock.calls[0]![9]).toEqual({ group_binding_mode: 'custom', aggregate_group_ids: [1, 2] })
      wrapper.unmount()
    })

    it('edits aggregate scope without introducing Composite conversion or a single binding', async () => {
      listKeys.mockResolvedValue({ items: [{ ...createApiKey(), group_binding_mode: 'custom', aggregate_group_ids: [1, 2], group_id: null }], total: 1, page: 1, page_size: 20, pages: 1 })
      const wrapper = await mountView()
      await clickRowEdit(wrapper)
      await flushPromises()
      expect(wrapper.getComponent(CheckboxDropdown).props('modelValue')).toEqual([1, 2])
      expect(wrapper.findComponent(NativeAccessFields).exists()).toBe(false)
      wrapper.findComponent('#key-aggregate-mode').vm.$emit('update:modelValue', 'all')
      await nextTick()
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(updateKey).toHaveBeenCalledWith(1, expect.objectContaining({ group_binding_mode: 'all', aggregate_group_ids: [], group_id: undefined, conversion_enabled: false }))
      wrapper.unmount()
    })

    it('blocks editing custom keys if the stored scope cannot be loaded', async () => {
      expectConsoleDiagnostic('error', 'Error loading API key detail:')
      // List membership is redacted for display. Falling back to [1] would
      // replace persisted [1, 2] when saving an unrelated name change.
      listKeys.mockResolvedValue({ items: [{ ...createApiKey(), group_binding_mode: 'custom', aggregate_group_ids: [1], group_id: null }], total: 1, page: 1, page_size: 20, pages: 1 })
      getKeyById.mockRejectedValue(new Error('temporary read failure'))
      const wrapper = await mountView()
      await clickRowEdit(wrapper)
      await flushPromises()
      expect(wrapper.find('#key-form').exists()).toBe(false)
      expect(showError).toHaveBeenCalledWith('keys.failedToLoad')
      expect(updateKey).not.toHaveBeenCalled()
      wrapper.unmount()
    })

    it('omits unchanged aggregate scope on an unrelated edit and submits deliberate changes', async () => {
      // Revoked members remain stored for later restoration. A name-only edit
      // must neither remove them nor rebind them through current authorization.
      listKeys.mockResolvedValue({ items: [{ ...createApiKey(), group_binding_mode: 'custom', aggregate_group_ids: [1], group_id: null }], total: 1, page: 1, page_size: 20, pages: 1 })
      getKeyById.mockResolvedValue({ ...createApiKey(), group_binding_mode: 'custom', aggregate_group_ids: [1, 2], group_id: null })
      const wrapper = await mountView()
      await clickRowEdit(wrapper)
      await flushPromises()
      expect(wrapper.getComponent(CheckboxDropdown).props('modelValue')).toEqual([1, 2])
      await wrapper.get('[data-tour="key-form-name"]').setValue('Renamed key')
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(updateKey).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Renamed key' }))
      expect(updateKey.mock.calls[0]![1]).not.toHaveProperty('aggregate_group_ids')
      expect(updateKey.mock.calls[0]![1]).not.toHaveProperty('group_binding_mode')

      await clickRowEdit(wrapper)
      await flushPromises()
      wrapper.getComponent(CheckboxDropdown).vm.$emit('update:modelValue', [1])
      await nextTick()
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(updateKey).toHaveBeenLastCalledWith(1, expect.objectContaining({ group_binding_mode: 'custom', aggregate_group_ids: [1] }))
      wrapper.unmount()
    })

    it('keeps a late detail response for another key out of the active edit', async () => {
      const first: ApiKey = { ...createApiKey(), group_binding_mode: 'custom', aggregate_group_ids: [1], group_id: null }
      const second: ApiKey = { ...first, id: 2, name: 'Second key', aggregate_group_ids: [2] }
      let resolveFirst!: (key: ApiKey) => void
      const pendingFirst = new Promise<ApiKey>(resolve => { resolveFirst = resolve })
      getKeyById.mockImplementation((id: number) => id === 1 ? pendingFirst : Promise.resolve(second))
      listKeys.mockResolvedValue({ items: [first, second], total: 2, page: 1, page_size: 20, pages: 1 })
      const wrapper = await mountView()
      await clickRowEdit(wrapper, 0)
      await clickRowEdit(wrapper, 1)
      await flushPromises()
      await wrapper.get('[data-tour="key-form-name"]').setValue('Second key draft')
      resolveFirst(first)
      await flushPromises()
      expect((wrapper.get('[data-tour="key-form-name"]').element as HTMLInputElement).value).toBe('Second key draft')
      expect(wrapper.getComponent(CheckboxDropdown).props('modelValue')).toEqual([2])
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(updateKey).toHaveBeenCalledWith(2, expect.objectContaining({ name: 'Second key draft' }))
      expect(updateKey.mock.calls[0]![1]).not.toHaveProperty('aggregate_group_ids')
      wrapper.unmount()
    })

    it.each([
      { locale: 'en', reason: 'API_KEY_COUNT_EXCEEDED', status: 403, expected: 'API key count limit reached. Delete unused keys before creating another.' },
      { locale: 'zh', reason: 'API_KEY_COUNT_EXCEEDED', status: 403, expected: 'API 密钥数量已达上限，请先删除不用的密钥再创建。' },
      { locale: 'zh', reason: 'API_KEY_CREATE_RATE_LIMITED', status: 429, expected: '近期创建 API 密钥过于频繁，请稍后再试。' },
    ] as const)('shows the $reason save rejection in $locale and preserves the draft', async ({ locale, reason, status, expected }) => {
      statusLocale = locale
      // Shape emitted by the real API response interceptor for HTTP failures.
      vi.mocked(keysAPI.create).mockRejectedValue({ status, code: status, reason, message: 'Backend rejection' })
      const wrapper = await openCreate()
      await wrapper.get('[data-tour="key-form-name"]').setValue('New key')
      await chooseProvider(wrapper, 'openai')
      groupSelect(wrapper).vm.$emit('update:modelValue', 2)
      await flushPromises()
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()

      expect(keysAPI.create).toHaveBeenCalledOnce()
      expect(showError).toHaveBeenCalledWith(expected)
      expect(showSuccess).not.toHaveBeenCalled()
      expect((wrapper.get('[data-tour="key-form-name"]').element as HTMLInputElement).value).toBe('New key')
      wrapper.unmount()
    })

    it.each([
      { error: { status: 400, message: 'This group is unavailable' }, expected: 'This group is unavailable' },
      { error: { status: 0, message: 'Network error. Please check your connection.' }, expected: 'Network error. Please check your connection.' },
      { error: {}, expected: 'keys.failedToSave' },
    ])('preserves actionable save errors and falls back only when no message exists: $expected', async ({ error, expected }) => {
      const wrapper = await mountView()
      await clickRowEdit(wrapper)
      const select = wrapper.findComponent('[data-tour="key-form-group"]')
      select.vm.$emit('update:modelValue', 2)
      await flushPromises()
      updateKey.mockRejectedValue(error)
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(updateKey).toHaveBeenCalledOnce()
      expect(showError).toHaveBeenCalledWith(expected)
      expect(showSuccess).not.toHaveBeenCalled()
      wrapper.unmount()
    })

    it('persists Composite native defaults and only saves conversion after explicit opt-in', async () => {
      const wrapper = await openCreate()
      await wrapper.get('[data-tour="key-form-name"]').setValue('Composite key')
      await chooseProvider(wrapper, 'other')
      groupSelect(wrapper).vm.$emit('update:modelValue', 10)
      await flushPromises()
      const fields = wrapper.getComponent(NativeAccessFields)
      expect(fields.props('conversionEnabled')).toBe(false)
      vi.mocked(keysAPI.create).mockResolvedValue({ ...createApiKey(), group_id: 10 })
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(vi.mocked(keysAPI.create).mock.calls.at(-1)?.[8]).toEqual({ conversion_enabled: false, default_client: '', default_endpoint: '' })
      listKeys.mockResolvedValue({ items: [{ ...createApiKey(), group_id: 10, group: availableGroups[9], default_client: 'codex', default_endpoint: '/v1/responses' }], total: 1, page: 1, page_size: 20, pages: 1 })
      await wrapper.get('button[title="Refresh"]').trigger('click')
      await flushPromises()
      await clickRowEdit(wrapper)
      const edited = wrapper.getComponent(NativeAccessFields)
      expect(edited.props('conversionEnabled')).toBe(false)
      edited.vm.$emit('update:conversionEnabled', true)
      edited.vm.$emit('update:client', 'codex')
      edited.vm.$emit('update:endpoint', '/v1/responses')
      await nextTick()
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(updateKey).toHaveBeenCalledWith(1, expect.objectContaining({ conversion_enabled: true, default_client: 'codex', default_endpoint: '/v1/responses' }))
      wrapper.unmount()
    })

    it('shows supplier and model quote details for the selected mixed group and on editing a key', async () => {
      const quoted = catalogGroup(10, [catalogOffer('public-model')], { platform: 'composite', rate_summary: {
        status: 'available', policy_version: 2, as_of: 'now', entries: [
          { platform: 'openai', billing_unit: 'token', default_quote: rateQuote(1.2), rate_min: 1.2, rate_max: 1.8, model_count: 1, has_model_exceptions: true },
          { platform: 'stepfun', billing_unit: 'token', default_quote: rateQuote(0), rate_min: 0, rate_max: 0, model_count: 1, has_model_exceptions: false }
        ]
      } })
      vi.mocked(getKeyQuotes).mockResolvedValue({ groups: [quoted], user_rate_status: 'loaded' })
      const wrapper = await openCreate()
      await chooseProvider(wrapper, 'other')
      groupSelect(wrapper).vm.$emit('update:modelValue', 10)
      await nextTick()
      expect(wrapper.get('[data-rate-entry="openai:token"]').text()).toContain('×1.2')
      expect(wrapper.get('[data-rate-entry="openai:token"]').text()).toContain('×1.2–×1.8')
      expect(wrapper.get('[data-rate-entry="stepfun:token"]').text()).toContain('×0')
      await wrapper.get('[data-test="close-dialog"]').trigger('click')
      listKeys.mockResolvedValue({ items: [{ ...createApiKey(), group_id: 10, group: quoted }], total: 1, page: 1, page_size: 20, pages: 1 })
      await wrapper.get('button[title="Refresh"]').trigger('click')
      await flushPromises()
      await clickRowEdit(wrapper)
      expect(wrapper.get('[data-rate-entry="openai:token"]').text()).toContain('×1.2–×1.8')
      wrapper.unmount()
    })

    it('expands same-named supplier models with independent rates and charges when creating and editing a mixed-group key', async () => {
      const asOf = '2026-10-26T08:00:00Z'
      const requestPrice = { ...catalogPricing(), billing_mode: 'per_request' as const, input_price: null, output_price: null, per_request_price: 2 }
      const quoted = catalogGroup(10, [
        catalogOffer('model001', { offer_key: 'openai-model001', platform: 'openai', billing_mode: 'per_request', billing_unit: 'request', pricing: requestPrice,
          rate_quote: rateQuote(6, { platform: 'openai', model: 'model001', billing_unit: 'request', base_multiplier: 1, platform_multiplier: 2, model_multiplier: 3, policy_multiplier: 6, as_of: asOf }) }),
        catalogOffer('model001', { offer_key: 'stepfun-model001', platform: 'stepfun', billing_mode: 'per_request', billing_unit: 'request', pricing: requestPrice,
          rate_quote: rateQuote(2, { platform: 'stepfun', model: 'model001', billing_unit: 'request', base_multiplier: 1, platform_multiplier: 0.5, model_multiplier: 4, policy_multiplier: 2, as_of: asOf }) })
      ], { platform: 'composite', rate_summary: {
        status: 'available', policy_version: 2, as_of: asOf, entries: [
          { platform: 'openai', billing_unit: 'request', default_quote: rateQuote(2), rate_min: 6, rate_max: 6, model_count: 1, has_model_exceptions: true },
          { platform: 'stepfun', billing_unit: 'request', default_quote: rateQuote(0.5), rate_min: 2, rate_max: 2, model_count: 1, has_model_exceptions: true }
        ]
      } })
      vi.mocked(getKeyQuotes).mockResolvedValue({ groups: [quoted], user_rate_status: 'loaded' })
      const wrapper = await openCreate()
      const expectIndependentModelQuotes = async () => {
        const catalog = wrapper.getComponent(PlanModelCatalog)
        await catalog.get('summary').trigger('click')
        const rows = catalog.findAll('details > details')
        expect(rows).toHaveLength(2)
        expect(rows[0]!.get('summary').text()).toContain('OpenAI')
        expect(rows[0]!.get('summary').text()).toContain('model001')
        expect(rows[0]!.get('summary').text()).toContain('×6')
        expect(rows[1]!.get('summary').text()).toContain('StepFun')
        expect(rows[1]!.get('summary').text()).toContain('model001')
        expect(rows[1]!.get('summary').text()).toContain('×2')
        await rows[0]!.get('summary').trigger('click')
        expect(rows[0]!.get('table').findAll('tbody td').map(cell => cell.text())).toEqual(['$12'])
        expect(rows[1]!.find('table').exists()).toBe(false)
        await rows[1]!.get('summary').trigger('click')
        expect(rows[1]!.get('table').findAll('tbody td').map(cell => cell.text())).toEqual(['$4'])
        expect(rows[0]!.get('table').findAll('tbody td').map(cell => cell.text())).toEqual(['$12'])
      }
      await chooseProvider(wrapper, 'other')
      groupSelect(wrapper).vm.$emit('update:modelValue', 10)
      await nextTick()
      await expectIndependentModelQuotes()
      await wrapper.get('[data-test="close-dialog"]').trigger('click')
      listKeys.mockResolvedValue({ items: [{ ...createApiKey(), group_id: 10, group: quoted }], total: 1, page: 1, page_size: 20, pages: 1 })
      await wrapper.get('button[title="Refresh"]').trigger('click')
      await flushPromises()
      await clickRowEdit(wrapper)
      await expectIndependentModelQuotes()
      expect(keysAPI.create).not.toHaveBeenCalled()
      expect(updateKey).not.toHaveBeenCalled()
      wrapper.unmount()
    })

    it('renders unavailable and retries the authorized quote after catalog failure', async () => {
      vi.mocked(getKeyQuotes).mockRejectedValueOnce(new Error('catalog unavailable'))
      const wrapper = await openCreate()
      await chooseProvider(wrapper, 'other')
      groupSelect(wrapper).vm.$emit('update:modelValue', 10)
      await nextTick()
      expect(wrapper.text()).toContain('billingRates.unknown')
      await getButtonByText(wrapper, 'billingRates.retry').trigger('click')
      await flushPromises()
      expect(getKeyQuotes).toHaveBeenCalledTimes(2)
      wrapper.unmount()
    })

    it('classifies all configured platforms and retains the complete table filter', async () => {
      const wrapper = await openCreate()
      expect(wrapper.findAll('input[name="key-provider"]')).toHaveLength(4)
      expect(optionIds(wrapper)).toEqual([1])
      await chooseProvider(wrapper, 'openai')
      expect(optionIds(wrapper)).toEqual([2])
      await chooseProvider(wrapper, 'domestic')
      expect(optionIds(wrapper)).toEqual([3, 4, 5, 6])
      await chooseProvider(wrapper, 'other')
      expect(optionIds(wrapper)).toEqual([7, 8, 9, 10, 11, 12])
      expect(wrapper.findAllComponents({ name: 'Select' })[0].props('options')).toHaveLength(14)
    })

    it('clears the previous group on provider change and submits only the newly selected group', async () => {
      const wrapper = await openCreate()
      await wrapper.get('[data-tour="key-form-name"]').setValue('My key')
      await groupSelect(wrapper).vm.$emit('update:modelValue', 1)
      await chooseProvider(wrapper, 'domestic')
      expect(groupSelect(wrapper).props('modelValue')).toBeNull()
      await wrapper.get('#key-form').trigger('submit')
      expect(keysAPI.create).not.toHaveBeenCalled()
      expect(showError).toHaveBeenCalledWith('keys.groupRequired')

      await groupSelect(wrapper).vm.$emit('update:modelValue', 5)
      vi.mocked(keysAPI.create).mockResolvedValue({ ...createApiKey(), group_id: 5 })
      await wrapper.get('#key-form').trigger('submit')
      await flushPromises()
      expect(keysAPI.create).toHaveBeenCalledOnce()
      expect(vi.mocked(keysAPI.create).mock.calls[0].slice(0, 2)).toEqual(['My key', 5])
    })

    it('defaults to a provider with available groups and disables empty categories', async () => {
      getAvailableGroups.mockResolvedValue([availableGroups[5]])
      const wrapper = await openCreate()
      expect(wrapper.get<HTMLInputElement>('input[value="domestic"]').element.checked).toBe(true)
      expect(wrapper.get<HTMLInputElement>('input[value="anthropic"]').element.disabled).toBe(true)
      expect(optionIds(wrapper)).toEqual([6])
    })

    it('shows the empty state when no groups are available', async () => {
      getAvailableGroups.mockResolvedValue([])
      const wrapper = await openCreate()
      expect(wrapper.get('[data-tour="key-form-provider"]').text()).toContain('common.noGroupsAvailable')
      expect(optionIds(wrapper)).toEqual([])
      expect(wrapper.findAll<HTMLInputElement>('input[name="key-provider"]').every((input) => input.element.disabled)).toBe(true)
    })

    it('selects an available provider when groups arrive after opening', async () => {
      let resolveGroups!: (value: typeof availableGroups) => void
      getAvailableGroups.mockReturnValue(new Promise((resolve) => { resolveGroups = resolve }))
      const wrapper = await openCreate()
      resolveGroups([availableGroups[1]])
      await flushPromises()
      expect(wrapper.get<HTMLInputElement>('input[value="openai"]').element.checked).toBe(true)
      expect(optionIds(wrapper)).toEqual([2])
    })

    it('resets provider and group when reopening create, and preserves edit options', async () => {
      const wrapper = await openCreate()
      await chooseProvider(wrapper, 'domestic')
      await groupSelect(wrapper).vm.$emit('update:modelValue', 5)
      await wrapper.get('[data-test="close-dialog"]').trigger('click')
      await wrapper.get('[data-tour="keys-create-btn"]').trigger('click')
      expect(optionIds(wrapper)).toEqual([1])
      expect(groupSelect(wrapper).props('modelValue')).toBeNull()
      await wrapper.get('[data-test="close-dialog"]').trigger('click')
      await clickRowEdit(wrapper)
      expect(wrapper.find('[data-tour="key-form-provider"]').exists()).toBe(false)
      expect(optionIds(wrapper)).toHaveLength(12)
    })
  })

  describe('usage stats loading', () => {
    it('renders the key list without waiting for slow usage stats', async () => {
      let resolveUsage!: (value: { stats: Record<string, unknown> }) => void
      getDashboardApiKeysUsage.mockReturnValue(new Promise((resolve) => { resolveUsage = resolve }))
      const wrapper = await mountView()

      const table = wrapper.findComponent({ name: 'DataTable' })
      expect(table.props('loading')).toBe(false)
      expect(table.props('data')).toHaveLength(1)
      expect(wrapper.find('[data-test="usage-pending"]').exists()).toBe(true)

      resolveUsage({
        stats: { 1: { api_key_id: 1, today_actual_cost: 0.5, total_actual_cost: 12.25 } },
      })
      await flushPromises()
      expect(wrapper.find('[data-test="usage-pending"]').exists()).toBe(false)
      expect(wrapper.get('[data-test="usage"]').text()).toContain('$12.2500')
    })

    it('stops showing usage placeholders when the usage request fails', async () => {
      expectConsoleDiagnostic('error', 'Failed to load usage stats:')
      getDashboardApiKeysUsage.mockRejectedValue(new Error('timeout'))
      const wrapper = await mountView()

      expect(wrapper.find('[data-test="usage-pending"]').exists()).toBe(false)
      expect(wrapper.get('[data-test="usage"]').text()).toContain('$0.0000')
    })

    it('ignores aborted usage requests without logging or surfacing an error', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      getDashboardApiKeysUsage.mockRejectedValue({ name: 'AbortError' })
      const wrapper = await mountView()
      expect(consoleError.mock.calls.some(call => String(call[0]).includes('Failed to load usage stats'))).toBe(false)
      expect(showError).not.toHaveBeenCalledWith('keys.failedToLoad')
      consoleError.mockRestore()
      wrapper.unmount()
    })
  })

  it('validates custom keys and submits IP restrictions, quota, rate limits, and expiration', async () => {
    getAvailableGroups.mockResolvedValue([{ id: 1, name: 'Anthropic', platform: 'anthropic', rate_multiplier: 1, subscription_type: 'standard' }])
    vi.mocked(keysAPI.create).mockResolvedValue({ ...createApiKey(), group_id: 1 })
    isCurrentStep.mockReturnValue(true)
    const wrapper = await mountView()
    await wrapper.get('[data-tour="keys-create-btn"]').trigger('click')
    await wrapper.get('[data-tour="key-form-name"]').setValue('Custom key')
    wrapper.findComponent('[data-tour="key-form-group"]').vm.$emit('update:modelValue', 1)
    await nextTick()

    const toggles = wrapper.findAllComponents({ name: 'Toggle' })
    await toggles[0]!.find('button').trigger('click')
    await nextTick()
    const customInput = wrapper.get('input[placeholder="keys.customKeyPlaceholder"]')
    await wrapper.get('#key-form').trigger('submit')
    expect(showError).toHaveBeenLastCalledWith('keys.customKeyRequired')

    await customInput.setValue('short')
    expect(wrapper.text()).toContain('keys.customKeyTooShort')
    await wrapper.get('#key-form').trigger('submit')
    expect(showError).toHaveBeenLastCalledWith('keys.customKeyTooShort')

    await customInput.setValue('invalid key with spaces!')
    expect(wrapper.text()).toContain('keys.customKeyInvalidChars')
    await wrapper.get('#key-form').trigger('submit')
    expect(showError).toHaveBeenLastCalledWith('keys.customKeyInvalidChars')

    await customInput.setValue('valid_custom_key_123')
    await toggles[1]!.find('button').trigger('click')
    await nextTick()
    await wrapper.get('textarea[placeholder="keys.ipWhitelistPlaceholder"]').setValue(' 1.2.3.4 \n\n 5.6.7.8 ')
    await wrapper.get('textarea[placeholder="keys.ipBlacklistPlaceholder"]').setValue('\n 9.9.9.9 ')

    await toggles[2]!.find('button').trigger('click')
    await nextTick()
    await wrapper.get('input[placeholder="keys.quotaAmountPlaceholder"]').setValue('25')
    const rateInputs = wrapper.findAll('input[placeholder="0"]')
    await rateInputs[0]!.setValue('10')
    await rateInputs[1]!.setValue('20')
    await rateInputs[2]!.setValue('30')

    await toggles[3]!.find('button').trigger('click')
    await nextTick()
    await wrapper.findAll('button').find(button => button.text().includes('keys.expiresInDays'))!.trigger('click')
    await nextTick()
    await wrapper.get('#key-form').trigger('submit')
    await flushPromises()

    expect(keysAPI.create).toHaveBeenCalledOnce()
    expect(vi.mocked(keysAPI.create).mock.calls[0]).toEqual([
      'Custom key',
      1,
      'valid_custom_key_123',
      ['1.2.3.4', '5.6.7.8'],
      ['9.9.9.9'],
      25,
      7,
      { rate_limit_5h: 10, rate_limit_1d: 20, rate_limit_7d: 30 },
      { conversion_enabled: false, default_client: '', default_endpoint: '' },
      undefined,
    ])
    expect(showSuccess).toHaveBeenCalledWith('keys.keyCreatedSuccess')
    expect(nextStep).toHaveBeenCalledWith(500)
    expect(listKeys).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-tour="key-form-name"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('copies keys with a timed indicator and handles row status, delete, and rate-limit reset errors', async () => {
    const key: ApiKey = {
      ...createApiKey(),
      group_id: 1,
      quota: 10,
      quota_used: 5,
      rate_limit_5h: 10,
      rate_limit_1d: 20,
      rate_limit_7d: 30,
      usage_5h: 1,
      usage_1d: 2,
      usage_7d: 3,
      reset_5h_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      reset_1d_at: new Date(Date.now() - 1000).toISOString(),
      reset_7d_at: new Date(Date.now() + 2 * 86_400_000 + 3 * 3_600_000).toISOString(),
      group: { id: 1, name: 'G', platform: 'anthropic', rate_multiplier: 1, subscription_type: 'standard' },
    }
    listKeys.mockResolvedValue({ items: [key], total: 1, page: 1, page_size: 20, pages: 1 })
    localStorage.setItem('api-key-hidden-columns', JSON.stringify(['id', 'last_used_at', 'last_used_ip']))
    localStorage.setItem('api-key-column-settings-version', '3')
    copyToClipboard.mockResolvedValue(true)
    vi.mocked(keysAPI.toggleStatus).mockResolvedValue(undefined as any)
    vi.mocked(keysAPI.delete).mockResolvedValue(undefined as any)
    updateKey.mockResolvedValue({ ...key, status: 'active' })
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('keys.resetNow')
    expect(wrapper.text()).toContain('d ')
    expect(wrapper.text()).toContain('m')

    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      await wrapper.get('button[title="keys.copyToClipboard"]').trigger('click')
      await flushPromises()
      expect(copyToClipboard).toHaveBeenCalledWith('sk-test-key', 'keys.copied')
      expect(wrapper.get('button[title="keys.copied"]').exists()).toBe(true)
      vi.advanceTimersByTime(800)
      await nextTick()
      expect(wrapper.get('button[title="keys.copyToClipboard"]').exists()).toBe(true)
    } finally {
      vi.useRealTimers()
    }

    await openRowMenu(wrapper)
    await getButtonByText(wrapper, 'keys.disable').trigger('click')
    await flushPromises()
    expect(keysAPI.toggleStatus).toHaveBeenCalledWith(1, 'inactive')
    expect(showSuccess).toHaveBeenCalledWith('keys.keyDisabledSuccess')
    vi.mocked(keysAPI.toggleStatus).mockRejectedValueOnce(new Error('toggle refused'))
    await openRowMenu(wrapper)
    await getButtonByText(wrapper, 'keys.disable').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('keys.failedToUpdateStatus')

    await openRowMenu(wrapper)
    await getButtonByText(wrapper, 'common.delete').trigger('click')
    const deleteDialog = wrapper.findAllComponents({ name: 'ConfirmDialog' })
      .find(dialog => dialog.props('title') === 'keys.deleteKey')!
    vi.mocked(keysAPI.delete).mockRejectedValueOnce({ message: 'forbidden delete' })
    deleteDialog.vm.$emit('confirm')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('forbidden delete')
    vi.mocked(keysAPI.delete).mockRejectedValueOnce({})
    deleteDialog.vm.$emit('confirm')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('keys.failedToDelete')
    vi.mocked(keysAPI.delete).mockResolvedValueOnce(undefined as any)
    deleteDialog.vm.$emit('confirm')
    await flushPromises()
    expect(keysAPI.delete).toHaveBeenCalledWith(1)
    expect(showSuccess).toHaveBeenCalledWith('keys.keyDeletedSuccess')

    await wrapper.get('button[title="keys.resetRateLimitUsage"]').trigger('click')
    const rateDialog = () => wrapper.findAllComponents({ name: 'ConfirmDialog' })
      .find(dialog => dialog.props('title') === 'keys.resetRateLimitTitle')!
    updateKey.mockRejectedValueOnce({ response: { data: { detail: 'rate reset refused' } } })
    rateDialog().vm.$emit('confirm')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('rate reset refused')
    await wrapper.get('button[title="keys.resetRateLimitUsage"]').trigger('click')
    updateKey.mockRejectedValueOnce({})
    rateDialog().vm.$emit('confirm')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('keys.failedToResetRateLimit')
    await wrapper.get('button[title="keys.resetRateLimitUsage"]').trigger('click')
    updateKey.mockResolvedValueOnce({ ...key, status: 'active' })
    rateDialog().vm.$emit('confirm')
    await flushPromises()
    expect(updateKey).toHaveBeenLastCalledWith(1, { reset_rate_limit_usage: true })
    expect(showSuccess).toHaveBeenCalledWith('keys.rateLimitResetSuccess')
    wrapper.unmount()
  })

  it('searches and changes groups inline, closes dropdowns on outside clicks, and reports change errors', async () => {
    const groups = [
      { id: 1, name: 'Alpha Group', description: 'first', platform: 'anthropic', rate_multiplier: 1, subscription_type: 'standard', peak_rate_enabled: false, peak_start: '', peak_end: '', peak_rate_multiplier: 1 },
      { id: 2, name: 'Beta Group', description: 'second', platform: 'openai', rate_multiplier: 1, subscription_type: 'standard', peak_rate_enabled: false, peak_start: '', peak_end: '', peak_rate_multiplier: 1 },
    ]
    getAvailableGroups.mockResolvedValue(groups as any)
    listKeys.mockResolvedValue({
      items: [{ ...createApiKey(), group_id: 1, group: groups[0] as any }],
      total: 1, page: 1, page_size: 20, pages: 1,
    })
    updateKey.mockResolvedValue({ ...createApiKey(), group_id: 2 })
    const wrapper = await mountView()

    await wrapper.get('button[title="keys.clickToChangeGroup"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="key-inline-group-selector"]').exists()).toBe(true)
    const search = wrapper.get('input[placeholder="keys.searchGroup"]')
    await search.setValue('beta')
    expect(wrapper.find('[data-test="key-inline-group-selector"] button[title="second"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="key-inline-group-selector"] button[title="first"]').exists()).toBe(false)
    await search.setValue('missing')
    expect(wrapper.text()).toContain('keys.noGroupFound')
    await search.setValue('beta')
    await wrapper.get('[data-test="key-inline-group-selector"] button[title="second"]').trigger('click')
    await flushPromises()
    expect(updateKey).toHaveBeenCalledWith(1, { group_id: 2 })
    expect(showSuccess).toHaveBeenCalledWith('keys.groupChangedSuccess')

    updateKey.mockRejectedValueOnce(new Error('group change refused'))
    await wrapper.get('button[title="keys.clickToChangeGroup"]').trigger('click')
    await flushPromises()
    await wrapper.get('input[placeholder="keys.searchGroup"]').setValue('beta')
    await wrapper.get('[data-test="key-inline-group-selector"] button[title="second"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('keys.failedToChangeGroup')

    await wrapper.get('button[title="keys.clickToChangeGroup"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="key-inline-group-selector"]').exists()).toBe(true)
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect(wrapper.find('[data-test="key-inline-group-selector"]').exists()).toBe(false)

    await wrapper.get('button[title="Column Settings"]').trigger('click')
    await nextTick()
    expect(wrapper.findAll('button').some(button => button.text().includes('Rate Limit'))).toBe(true)
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.findAll('button').some(button => button.text().includes('Rate Limit'))).toBe(false)
    wrapper.unmount()
  })

  it('recovers from invalid column storage and reports load failures without crashing', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      localStorage.setItem('api-key-hidden-columns', '{invalid')
      const wrapper = await mountView()
      expect(consoleError.mock.calls.some(call => String(call[0]).includes('Failed to load API key table columns'))).toBe(true)
      expect(visibleColumnKeys(wrapper)).toEqual([
        'name', 'key', 'group', 'current_concurrency', 'usage', 'expires_at', 'status', 'created_at', 'actions'
      ])
      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota exceeded') })
      await wrapper.get('button[title="Column Settings"]').trigger('click')
      await getButtonByText(wrapper, 'Rate Limit').trigger('click')
      expect(consoleError.mock.calls.some(call => String(call[0]).includes('Failed to save API key table columns'))).toBe(true)
      expect(visibleColumnKeys(wrapper)).toContain('rate_limit')
      setItem.mockRestore()
      wrapper.unmount()

      getPublicSettings.mockRejectedValue(new Error('settings failed'))
      getUserGroupRates.mockRejectedValue(new Error('rates failed'))
      getAvailableGroups.mockRejectedValue(new Error('groups failed'))
      const failedDeps = await mountView()
      expect(consoleError.mock.calls.some(call => String(call[0]).includes('Failed to load groups'))).toBe(true)
      expect(consoleError.mock.calls.some(call => String(call[0]).includes('Failed to load user group rates'))).toBe(true)
      expect(consoleError.mock.calls.some(call => String(call[0]).includes('Failed to load public settings'))).toBe(true)
      failedDeps.unmount()

      listKeys.mockRejectedValueOnce({ name: 'AbortError' })
      showError.mockClear()
      const aborted = await mountView()
      expect(showError).not.toHaveBeenCalledWith('keys.failedToLoad')
      aborted.unmount()

      listKeys.mockRejectedValueOnce({ code: 'ERR_CANCELED' })
      showError.mockClear()
      const canceled = await mountView()
      expect(showError).not.toHaveBeenCalledWith('keys.failedToLoad')
      canceled.unmount()

      listKeys.mockRejectedValueOnce('plain failure')
      showError.mockClear()
      const primitives = await mountView()
      expect(showError).toHaveBeenCalledWith('keys.failedToLoad')
      primitives.unmount()

      let resolveFirst!: (value: unknown) => void
      listKeys.mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
        .mockResolvedValueOnce({ items: [{ ...createApiKey(), id: 2, name: 'newest' }], total: 1, page: 1, page_size: 20, pages: 1 })
      const stale = await mountView()
      await (stale.vm as any).loadApiKeys()
      await flushPromises()
      expect(stale.findComponent({ name: 'DataTable' }).props('data')[0].name).toBe('newest')
      resolveFirst({ items: [createApiKey()], total: 1, page: 1, page_size: 20, pages: 1 })
      await flushPromises()
      expect(stale.findComponent({ name: 'DataTable' }).props('data')[0].name).toBe('newest')
      stale.unmount()
    } finally {
      consoleError.mockRestore()
    }
  })
})

describe('user KeysView modal and reset coverage', () => {
  beforeEach(() => {
    listKeys.mockResolvedValue({ items: [createApiKey()], total: 1, page: 1, page_size: 20, pages: 1 })
    getKeyById.mockResolvedValue(createApiKey())
    updateKey.mockReset().mockResolvedValue({ ...createApiKey(), status: 'active', quota_used: 0 })
    getPublicSettings.mockResolvedValue({})
    getDashboardApiKeysUsage.mockResolvedValue({ stats: {} })
    getAvailableGroups.mockResolvedValue([])
    getUserGroupRates.mockResolvedValue({})
    showError.mockReset()
    showSuccess.mockReset()
    copyToClipboard.mockReset()
  })

  it('closes use/test dialogs, opens reset-rate-limit confirmation and handles reset outcomes', async () => {
    const wrapper = await mountView()
    const vm = wrapper.vm as any
    const key = createApiKey()

    vm.openUseKeyModal(key)
    expect(vm.showUseKeyModal).toBe(true)
    expect(vm.selectedKey).toEqual(key)
    vm.closeUseKeyModal()
    expect(vm.showUseKeyModal).toBe(false)
    expect(vm.selectedKey).toBeNull()

    vm.openTestModal(key)
    expect(vm.showTestModal).toBe(true)
    expect(vm.selectedTestKey).toEqual(key)
    vm.closeTestModal()
    expect(vm.showTestModal).toBe(false)
    expect(vm.selectedTestKey).toBeNull()

    vm.confirmResetRateLimit()
    expect(vm.showResetRateLimitDialog).toBe(true)
    vm.showResetRateLimitDialog = false
    vm.confirmResetRateLimitFromTable(key)
    expect(vm.selectedKey).toEqual(key)
    expect(vm.showResetRateLimitDialog).toBe(true)
    await vm.resetRateLimitUsage()
    expect(updateKey).toHaveBeenCalledWith(key.id, { reset_rate_limit_usage: true })
    expect(showSuccess).toHaveBeenCalledWith('keys.rateLimitResetSuccess')
    expect(vm.showResetRateLimitDialog).toBe(false)

    updateKey.mockRejectedValueOnce({ response: { data: { detail: 'reset denied' } } })
    vm.selectedKey = key
    await vm.resetRateLimitUsage()
    expect(showError).toHaveBeenLastCalledWith('reset denied')
    updateKey.mockRejectedValueOnce(new Error('reset failed'))
    vm.selectedKey = key
    await vm.resetRateLimitUsage()
    expect(showError).toHaveBeenLastCalledWith('keys.failedToResetRateLimit')
    vm.selectedKey = null
    updateKey.mockClear()
    await vm.resetRateLimitUsage()
    expect(updateKey).not.toHaveBeenCalled()

    expect(vm.formatResetTime(null)).toBe('')
    expect(vm.formatResetTime(new Date(Date.now() - 1000).toISOString())).toBe('keys.resetNow')
    expect(vm.formatResetTime(new Date(Date.now() + 2 * 86400000 + 3 * 3600000).toISOString())).toContain('d')
    expect(vm.formatResetTime(new Date(Date.now() + 2 * 3600000 + 5 * 60000).toISOString())).toContain('h')
    expect(vm.formatResetTime(new Date(Date.now() + 5 * 60000).toISOString())).toContain('m')
    wrapper.unmount()
  })

  it('refreshes reset countdowns every minute and exposes bulk selection labels and clear action', async () => {
    const originalSetInterval = globalThis.setInterval
    let resetCallback: (() => void) | null = null
    const intervalSpy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      if (timeout === 60000 && typeof handler === 'function') resetCallback = handler as () => void
      return originalSetInterval(handler as any, timeout, ...args) as any
    }) as typeof setInterval)
    const wrapper = await mountView()
    try {
      const vm = wrapper.vm as any
      expect(resetCallback).toBeTruthy()
      vm.now = new Date(0)
      resetCallback!()
      expect(vm.now.getTime()).toBeGreaterThan(0)

      const table = wrapper.findComponent(DataTableStub)
      const selectionLabel = (table.vm.$attrs['selection-label'] ?? table.props('selectionLabel')) as (key: { name: string }) => string
      expect(selectionLabel({ name: 'First key' })).toContain('keys.bulkEdit.selectKey')
      const firstId = vm.apiKeys[0].id
      table.vm.$emit('update:selectedKeys', [firstId])
      await flushPromises()
      const clearButton = wrapper.findAll('button').find(button => button.text() === 'keys.bulkEdit.clearSelection')!
      await clearButton.trigger('click')
      expect(vm.selectedIds).toEqual([])
    } finally {
      intervalSpy.mockRestore()
      wrapper.unmount()
    }
  })
})