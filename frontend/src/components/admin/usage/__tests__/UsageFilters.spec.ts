import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from '@/stores'

import UsageFilters from '../UsageFilters.vue'

enableAutoUnmount(afterEach)

// --- i18n messages (only what UsageFilters needs) ---
const messages: Record<string, string> = {
  'admin.usage.userDeletedBadge': 'deleted',
  'admin.usage.userFilter': 'User',
  'admin.usage.searchUserPlaceholder': 'Search user...',
  'usage.apiKeyFilter': 'API Key',
  'admin.usage.searchApiKeyPlaceholder': 'Search API key...',
  'usage.model': 'Model',
  'admin.usage.allModels': 'All Models',
  'admin.usage.account': 'Account',
  'admin.usage.searchAccountPlaceholder': 'Search account...',
  'usage.type': 'Type',
  'admin.usage.allTypes': 'All Types',
  'usage.ws': 'WS',
  'usage.stream': 'Stream',
  'usage.sync': 'Sync',
  'usage.compactionFilter': 'Request Kind',
  'usage.allCompactionTypes': 'All Requests',
  'usage.compactionOnly': 'Compaction Only',
  'admin.usage.billingType': 'Billing Type',
  'admin.usage.allBillingTypes': 'All Billing Types',
  'admin.usage.billingTypeBalance': 'Balance',
  'admin.usage.billingTypeSubscription': 'Subscription',
  'admin.usage.billingMode': 'Billing Mode',
  'admin.usage.allBillingModes': 'All Billing Modes',
  'admin.usage.billingModeToken': 'Token',
  'admin.usage.billingModePerRequest': 'Per Request',
  'admin.usage.billingModeImage': 'Image',
	'admin.usage.upstreamModelAudit': 'Upstream model audit',
	'admin.usage.allUpstreamModelAudit': 'All response model states',
	'admin.usage.upstreamModelMismatchOnly': 'Mismatched only',
	'admin.usage.upstreamModelMatchedOnly': 'Matched only',
  'admin.usage.group': 'Group',
  'admin.usage.allGroups': 'All Groups',
  'admin.usage.moreFilters': 'More filters',
  'admin.usage.fewerFilters': 'Fewer filters',
  'common.refresh': 'Refresh',
  'common.reset': 'Reset',
  'admin.usage.cleanup.button': 'Cleanup',
  'usage.exportExcel': 'Export',
}

// Mock vue-i18n
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => messages[key] ?? key,
    }),
  }
})

// Mock the admin API module — we control searchUsers return value per test
const mockSearchUsers = vi.fn()
const mockSearchApiKeys = vi.fn().mockResolvedValue([])
const mockGroupsList = vi.fn().mockResolvedValue({ items: [] })
const mockGetModelStats = vi.fn().mockResolvedValue({ models: [] })
const mockAccountsList = vi.fn().mockResolvedValue({ items: [] })

vi.mock('@/api/admin', () => ({
  adminAPI: {
    usage: {
      searchUsers: (...args: any[]) => mockSearchUsers(...args),
      searchApiKeys: (...args: any[]) => mockSearchApiKeys(...args),
    },
    groups: { list: (...args: any[]) => mockGroupsList(...args) },
    dashboard: { getModelStats: (...args: any[]) => mockGetModelStats(...args) },
    accounts: { list: (...args: any[]) => mockAccountsList(...args) },
  },
}))

// Default props helper
const defaultFilters = () => ({
  user_id: undefined,
  api_key_id: undefined,
  account_id: undefined,
  model: null,
  request_type: null,
  native_compaction_v2: null,
  billing_type: null,
  billing_mode: null,
	upstream_model_mismatch: null,
  group_id: null,
  start_date: '',
  end_date: '',
})

function mountFilters(filters = defaultFilters()) {
  // The user dropdown pins the signed-in administrator first.
  setActivePinia(createPinia())
  useAuthStore().user = { id: 99, email: 'admin@test.com', role: 'admin' } as any
  return mount(UsageFilters, {
    props: {
      modelValue: filters,
      exporting: false,
      startDate: '2026-05-01',
      endDate: '2026-05-28',
      showActions: false,
      modelOptions: [],
    },
    global: {
      stubs: {
        Select: true,
        Teleport: true,
      },
    },
  })
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve
    reject = promiseReject
  })

  return { promise, resolve, reject }
}

describe('UsageFilters — user search dropdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockSearchUsers.mockReset()
    mockSearchApiKeys.mockResolvedValue([])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('portals workspace search results outside the scrolling fields and still applies the selected user', async () => {
    const filters = defaultFilters()
    mockSearchUsers.mockResolvedValue([{ id: 7, email: 'workspace@test.com', deleted: false }])
    setActivePinia(createPinia())
    useAuthStore().user = { id: 99, email: 'admin@test.com', role: 'admin' } as any
    const wrapper = mount(UsageFilters, {
      attachTo: document.body,
      props: { workspace: true, modelValue: filters, exporting: false, startDate: '2026-10-01', endDate: '2026-10-24', modelOptions: [] },
      global: { stubs: { Select: true } },
    })
    const fields = wrapper.get('.usage-filter-fields').element
    const actions = wrapper.get('.usage-filter-actions').element
    const advanced = wrapper.get('[data-testid="usage-advanced-filters"]').element
    expect(fields.contains(actions)).toBe(false)
    expect(fields.contains(advanced)).toBe(false)
    // Primary row keeps 4 high-frequency filters + the more/fewer toggle stable.
    expect(fields.children).toHaveLength(5)
    const input = wrapper.get('input[placeholder="Search user..."]')
    await input.trigger('focus')
    await input.setValue('workspace')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    const menu = document.body.querySelector<HTMLElement>('[data-testid="usage-user-options"]')!
    expect(menu).not.toBeNull()
    expect(fields.contains(menu)).toBe(false)
    expect(menu.style.position).toBe('fixed')
    menu.querySelector('button')!.click()
    await flushPromises()
    expect(filters.user_id).toBe(7)
    expect(wrapper.emitted('change')).toHaveLength(1)
    expect((input.element as HTMLInputElement).value).toBe('workspace@test.com')
    expect(document.body.querySelector('[data-testid="usage-user-options"]')).toBeNull()
  })

  it('pins the signed-in administrator first so an admin can switch back to their own view', async () => {
    // The administrator is deliberately last in the response, and a deleted user
    // leads it, so only the admin pin can put the administrator on top.
    mockSearchUsers.mockResolvedValue([
      { id: 5, email: 'gone@test.com', deleted: true },
      { id: 3, email: 'other@test.com', deleted: false },
      { id: 99, email: 'admin@test.com', deleted: false },
    ])

    const wrapper = mountFilters()
    const input = wrapper.find('input[type="text"]')
    await input.trigger('focus')
    await input.setValue('test')
    await input.trigger('input')
    vi.advanceTimersByTime(300)
    await flushPromises()

    const buttons = wrapper.findAll('.usage-filter-dropdown button[type="button"]')
    const emails = buttons.map((b) => b.text())
    expect(emails[0]).toContain('admin@test.com')
    // Active users still sort ahead of deleted ones behind the administrator.
    expect(emails[1]).toContain('other@test.com')
    expect(emails[2]).toContain('gone@test.com')
  })

  it('(a) labels deleted users with the i18n badge and (b) sorts active users before deleted ones, (c) selection sets user_id', async () => {
    // Arrange: mock returns deleted FIRST (proves sorting re-orders to active-first)
    mockSearchUsers.mockResolvedValue([
      { id: 2, email: 'gone@test.com', deleted: true },
      { id: 1, email: 'active@test.com', deleted: false },
    ])

    const wrapper = mountFilters()

    // Trigger focus (sets showUserDropdown = true) then input (fires debounceUserSearch)
    const input = wrapper.find('input[type="text"]')
    await input.trigger('focus')
    await input.setValue('test')
    await input.trigger('input')

    // Advance debounce timer (300ms) then flush the resolved promise
    vi.advanceTimersByTime(300)
    await flushPromises()

    // --- (b) Sort: active user should appear BEFORE deleted user ---
    // Check the underlying component state via rendered DOM order
    const buttons = wrapper.findAll('.usage-filter-dropdown button[type="button"]')
    const emailTexts = buttons.map((b) => b.text())

    // active@test.com should be listed first
    const activeIdx = emailTexts.findIndex((t) => t.includes('active@test.com'))
    const deletedIdx = emailTexts.findIndex((t) => t.includes('gone@test.com'))
    expect(activeIdx).toBeGreaterThanOrEqual(0)
    expect(deletedIdx).toBeGreaterThanOrEqual(0)
    expect(activeIdx).toBeLessThan(deletedIdx)

    // --- (a) Label: deleted user's button shows the badge text ---
    const deletedButton = buttons[deletedIdx]
    expect(deletedButton.text()).toContain('deleted')

    // active user's button does NOT show the badge text
    const activeButton = buttons[activeIdx]
    expect(activeButton.text()).not.toContain('deleted')

    // --- (c) Selection: clicking active user button sets filters.user_id ---
    await activeButton.trigger('click')
    await flushPromises()

    // The component emits 'update:modelValue' or modifies filters.user_id via toRef
    // selectUser sets filters.value.user_id = u.id and emits 'change'
    const changeEmits = wrapper.emitted('change')
    expect(changeEmits).toBeTruthy()
    expect(changeEmits!.length).toBeGreaterThan(0)

    // Also confirm user_id was set by checking the emitted change came through
    // (the component uses toRef so modelValue is mutated in place and 'change' is emitted)
    expect(wrapper.props('modelValue').user_id).toBe(1)
  })

  it('keeps results from the latest user search when responses arrive out of order', async () => {
    const firstSearch = deferred<Array<{ id: number; email: string; deleted: boolean }>>()
    const secondSearch = deferred<Array<{ id: number; email: string; deleted: boolean }>>()
    mockSearchUsers
      .mockImplementationOnce(() => firstSearch.promise)
      .mockImplementationOnce(() => secondSearch.promise)

    const wrapper = mountFilters()
    const input = wrapper.find('input[type="text"]')
    await input.trigger('focus')

    await input.setValue('a')
    vi.advanceTimersByTime(300)
    await flushPromises()

    await input.setValue('ab')
    vi.advanceTimersByTime(300)
    await flushPromises()

    secondSearch.resolve([{ id: 2, email: 'ab@test.com', deleted: false }])
    await flushPromises()
    expect(wrapper.text()).toContain('ab@test.com')

    firstSearch.resolve([{ id: 1, email: 'a@test.com', deleted: false }])
    await flushPromises()
    expect(wrapper.text()).toContain('ab@test.com')
    expect(wrapper.text()).not.toContain('a@test.com')
  })

  it('does not restore stale user results after the search is cleared', async () => {
    const pendingSearch = deferred<Array<{ id: number; email: string; deleted: boolean }>>()
    mockSearchUsers.mockImplementationOnce(() => pendingSearch.promise)

    const wrapper = mountFilters()
    const input = wrapper.find('input[type="text"]')
    await input.trigger('focus')

    await input.setValue('stale')
    vi.advanceTimersByTime(300)
    await flushPromises()

    await input.setValue('')
    vi.advanceTimersByTime(300)
    await flushPromises()

    pendingSearch.resolve([{ id: 3, email: 'stale@test.com', deleted: false }])
    await flushPromises()
    expect(wrapper.text()).not.toContain('stale@test.com')
  })
})

describe('UsageFilters — model options come from prop (no dup request)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockGetModelStats.mockClear()
    mockGroupsList.mockClear()
  })
  afterEach(() => { vi.useRealTimers() })

  it('does not call dashboard.getModelStats on mount and renders model options from prop', async () => {
    const wrapper = mount(UsageFilters, {
      props: {
        modelValue: defaultFilters(),
        exporting: false,
        startDate: '2026-05-01',
        endDate: '2026-05-28',
        showActions: false,
        modelOptions: ['claude-3', 'gpt-4o'],
      },
      global: { stubs: { Select: true, Teleport: true } },
    })
    await flushPromises()

    expect(mockGetModelStats).not.toHaveBeenCalled()

    const opts = (wrapper.vm as any).modelOptions as Array<{ value: string | null; label: string }>
    expect(opts.map((o) => o.value)).toEqual([null, 'claude-3', 'gpt-4o'])
  })
})

describe('UsageFilters — native compaction filter', () => {
  it('offers only All/Compaction and emits the independent boolean filter', async () => {
    const SelectStub = {
      name: 'Select',
      props: ['modelValue', 'options'],
      emits: ['update:modelValue', 'change'],
      template: '<div />',
    }
    const filters = defaultFilters()
    const wrapper = mount(UsageFilters, {
      props: {
        modelValue: filters,
        exporting: false,
        startDate: '2026-05-01',
        endDate: '2026-05-28',
        showActions: false,
        modelOptions: [],
      },
      global: { stubs: { Select: SelectStub, Teleport: true } },
    })

    const compactionSelect = wrapper.findAllComponents(SelectStub).find((select: any) =>
      (select.props('options') as Array<{ value: unknown }>).some((option) => option.value === true)
    )
    expect(compactionSelect).toBeDefined()
    expect(compactionSelect!.props('options')).toEqual([
      { value: null, label: 'All Requests' },
      { value: true, label: 'Compaction Only' },
    ])
    expect(compactionSelect!.props('options')).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ value: false })])
    )

    compactionSelect!.vm.$emit('update:modelValue', true)
    compactionSelect!.vm.$emit('change')
    await wrapper.vm.$nextTick()

    expect(filters.native_compaction_v2).toBe(true)
    expect(wrapper.emitted('change')).toBeTruthy()
  })
})

// Approved audit: the admin usage filter must actually emit the dedicated
// refusal category, not merely display a translated row label.
describe('security audit error filter', () => {
  it('offers the refusal category and forwards the selected filter', async () => {
    const wrapper = mount(UsageFilters, {
      props: { modelValue: defaultFilters(), mode: 'errors', exporting: false, startDate: '2026-10-07', endDate: '2026-10-08', modelOptions: [], showActions: false },
      global: { stubs: { Select: true, Teleport: true } }
    })
    const select = wrapper.findAllComponents({ name: 'Select' }).find(component =>
      component.props('options')?.some((option: { value: string }) => option.value === 'security_audit'))
    expect(select).toBeDefined()
    select!.vm.$emit('update:modelValue', 'security_audit')
    select!.vm.$emit('change')
    await wrapper.vm.$nextTick()
    expect((wrapper.props('modelValue') as { error_category?: string }).error_category).toBe('security_audit')
    expect(wrapper.emitted('change')).toHaveLength(1)
  })
})

// Requirement: the advanced block is collapsed with v-show, so its filters stay
// active while invisible. The collapsed toggle must therefore disclose how many
// advanced filters are applied, and must not count a field the current mode
// never renders (a stale value would otherwise be reported as a live filter).
describe('UsageFilters — collapsed advanced filters disclose their count', () => {
  const mountWith = (filters: Record<string, unknown>, mode: 'usage' | 'errors' | 'ranking' | 'cleanup' = 'usage') =>
    mount(UsageFilters, {
      props: {
        modelValue: { ...defaultFilters(), ...filters } as never,
        mode,
        exporting: false,
        startDate: '2026-10-07',
        endDate: '2026-10-08',
        modelOptions: [],
        showActions: false,
      },
      global: { stubs: { Select: true, Teleport: true } },
    })

  const badge = (wrapper: ReturnType<typeof mountWith>) =>
    wrapper.find('[data-testid="usage-advanced-filter-count"]')

  it('shows no badge when every advanced filter is at its default', () => {
    expect(badge(mountWith({})).exists()).toBe(false)
  })

  it('counts each applied advanced filter in usage mode', () => {
    const wrapper = mountWith({ request_type: 'stream', billing_mode: 'token', group_id: 7 })
    expect(badge(wrapper).text()).toBe('3')
  })

  it('does not count an errors-only field while in usage mode', () => {
    const wrapper = mountWith({ request_type: 'stream', error_category: 'security_audit' })
    expect(badge(wrapper).text()).toBe('1')
  })

  it('counts only the fields the errors mode renders', () => {
    const wrapper = mountWith(
      { error_phase: 'upstream', status_code: 429, group_id: 3 },
      'errors',
    )
    expect(badge(wrapper).text()).toBe('3')
  })

  it('does not count usage-only fields that are unrendered in ranking mode', () => {
    const wrapper = mountWith(
      {
        request_type: 'stream',
        upstream_model_mismatch: true,
        completion_status: 'completed',
        usage_source: 'partial',
      },
      'ranking',
    )
    expect(badge(wrapper).text()).toBe('1')
  })

  it('counts only cleanup-supported advanced fields, including zero billing type', () => {
    const wrapper = mountWith({
      request_type: 'stream',
      billing_type: 0,
      group_id: 7,
      native_compaction_v2: true,
      billing_mode: 'image',
      upstream_model_mismatch: false,
      completion_status: 'completed',
      usage_source: 'partial',
    }, 'cleanup')
    expect(badge(wrapper).text()).toBe('3')
  })

  it('keeps completion status and usage source available only on the ordinary usage list', () => {
    const cleanup = mountWith({
      completion_status: 'completed',
      usage_source: 'partial',
      native_compaction_v2: true,
      billing_mode: 'image',
      upstream_model_mismatch: true,
    }, 'cleanup')
    const cleanupLabels = cleanup.findAll('label').map(label => label.text())
    expect(cleanupLabels).not.toEqual(expect.arrayContaining([
      'admin.usage.completionStatus',
      'admin.usage.usageSource',
      'usage.compactionFilter',
      'admin.usage.billingMode',
      'admin.usage.upstreamModelAudit',
    ]))
    expect(badge(cleanup).exists()).toBe(false)

    const usage = mountWith({ completion_status: 'completed', usage_source: 'partial' })
    const usageLabels = usage.findAll('label').map(label => label.text())
    expect(usageLabels).toEqual(expect.arrayContaining([
      'admin.usage.completionStatus',
      'admin.usage.usageSource',
    ]))
    expect(badge(usage).text()).toBe('2')
  })

  it('uses a wrapping bar for advanced rows in every mode while keeping primary fields inline', () => {
    for (const mode of ['usage', 'errors', 'ranking', 'cleanup'] as const) {
      const wrapper = mountWith({}, mode)
      const advanced = wrapper.get('[data-testid="usage-advanced-filters"]')
      expect(advanced.classes()).toContain('filter-bar')
      expect(advanced.classes()).not.toContain('filter-bar--inline')
      expect(advanced.findAll('.filter-field').length).toBeGreaterThan(0)
      expect(wrapper.get('.usage-filter-fields').classes()).toContain('filter-bar--inline')
      wrapper.unmount()
    }
  })

  it('omits pr-8 on search inputs until a value is selected', async () => {
    const filters = defaultFilters()
    const wrapper = mountWith(filters)
    const userInput = wrapper.get('input[placeholder="Search user..."]')
    expect(userInput.classes()).not.toContain('pr-8')
    filters.user_id = 42 as any
    await wrapper.setProps({ modelValue: { ...filters } as never })
    expect(userInput.classes()).toContain('pr-8')
  })

  it('counts a non-default error record view, and stops once expanded', async () => {
    const wrapper = mount(UsageFilters, {
      props: {
        modelValue: defaultFilters() as never,
        mode: 'errors',
        errorView: 'all',
        exporting: false,
        startDate: '2026-10-07',
        endDate: '2026-10-08',
        modelOptions: [],
        showActions: false,
      },
      global: { stubs: { Select: true, Teleport: true } },
    })
    expect(badge(wrapper).text()).toBe('1')
    await wrapper.find('button.usage-filter-more').trigger('click')
    expect(badge(wrapper).exists()).toBe(false)
  })
})
