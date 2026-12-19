import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import type { AdminUsageQueryParams } from '@/api/admin/usage'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import UsageCleanupDialog from '../UsageCleanupDialog.vue'
import UsageFilters from '../UsageFilters.vue'

const { createCleanupTask, showError } = vi.hoisted(() => ({
  createCleanupTask: vi.fn(),
  showError: vi.fn(),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    groups: { list: async () => ({ items: [] }) },
    accounts: { list: async () => ({ items: [] }) },
  },
}))
vi.mock('@/api/admin/usage', () => ({
  adminUsageAPI: {
    listCleanupTasks: async () => ({ items: [], total: 0, page: 1, page_size: 5 }),
    createCleanupTask,
  },
}))
vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showError, showSuccess: vi.fn() }),
}))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.clearAllMocks()
  createCleanupTask.mockResolvedValue({ id: 1 })
})
afterEach(() => { vi.restoreAllMocks() })

async function openDialog(
  filters: AdminUsageQueryParams = {},
  dates: { startDate?: string; endDate?: string } = {},
) {
  const wrapper = mount(UsageCleanupDialog, {
    props: {
      show: false,
      startDate: dates.startDate ?? '2026-09-01',
      endDate: dates.endDate ?? '2026-09-02',
      filters,
    },
    global: { stubs: { teleport: true } },
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

const confirmDialog = (wrapper: Awaited<ReturnType<typeof openDialog>>, index = 1) =>
  wrapper.findAll('[role="dialog"]')[index]!

const clickConfirm = async (dialog: ReturnType<typeof confirmDialog>) => {
  const button = dialog.findAll('button').find(item => item.text() === 'admin.usage.cleanup.confirmSubmit')
  expect(button).toBeDefined()
  await button!.trigger('click')
  await flushPromises()
}

const sync = ' · usage.type: usage.sync'
const stream = ' · usage.type: usage.stream'
const cyber = ' · usage.type: usage.cyber'
const balance = ' · admin.usage.billingType: admin.usage.billingTypeBalance'
const subscription = ' · admin.usage.billingType: admin.usage.billingTypeSubscription'

describe('usage cleanup effective scope', () => {
  it('previews and submits the same edited supported scope while retaining an absent model suggestion', async () => {
    const resolved = Intl.DateTimeFormat().resolvedOptions()
    const timezone = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ ...resolved, timeZone: 'Asia/Tokyo' })
    const wrapper = await openDialog({
      model: 'retired-model',
      user_id: 11,
      api_key_id: 22,
      account_id: 33,
      group_id: 44,
      billing_mode: 'image',
      native_compaction_v2: true,
      upstream_model_mismatch: false,
      completion_status: 'completed',
      usage_source: 'partial',
    })
    await wrapper.setProps({ modelOptions: ['second-model'] })

    const model = wrapper.get('.select-trigger')
    expect(model.text()).toBe('retired-model')
    expect(wrapper.text()).toContain('#11')
    expect(wrapper.text()).toContain('#22')
    expect(wrapper.text()).toContain('#33')
    expect(wrapper.text()).toContain('#44')
    expect(wrapper.text()).not.toMatch(/billingMode|compactionFilter|upstreamModelAudit|completionStatus|usageSource/)
    expect(wrapper.get('[data-testid="usage-advanced-filter-count"]').text()).toBe('1')

    await model.trigger('click')
    await wrapper.findAll('[role="option"]').find(option => option.text() === 'second-model')!.trigger('click')
    await wrapper.get('[aria-label="Clear user filter"]').trigger('click')
    const expectedScope = 'admin.usage.cleanup.range: 2026-09-01 – 2026-09-02 (Asia/Tokyo)' +
      ' · usage.model: second-model · admin.usage.account #33 · admin.usage.group #44'
    expect(wrapper.get('p.break-words').text()).toBe(expectedScope)

    timezone.mockReturnValue({ ...resolved, timeZone: 'Europe/Paris' })
    await wrapper.get('button.btn-danger').trigger('click')
    const confirmation = confirmDialog(wrapper)
    expect(confirmation.get('p.break-words').text()).toBe(expectedScope)
    await clickConfirm(confirmation)
    expect(createCleanupTask).toHaveBeenCalledTimes(1)
    expect(createCleanupTask).toHaveBeenCalledWith({
      start_date: '2026-09-01',
      end_date: '2026-09-02',
      timezone: 'Asia/Tokyo',
      model: 'second-model',
      account_id: 33,
      group_id: 44,
    })
  })

  it.each<[AdminUsageQueryParams, string, Partial<AdminUsageQueryParams>]>([
    [{}, '', {}],
    [{ request_type: 'sync', stream: true, billing_type: 0 }, sync + balance, { request_type: 'sync', stream: false, billing_type: 0 }],
    [{ request_type: 'stream', stream: false, billing_type: 1 }, stream + subscription, { request_type: 'stream', stream: true, billing_type: 1 }],
    [{ request_type: 'cyber', stream: true }, cyber, { request_type: 'cyber' }],
    [{ stream: false }, sync, { request_type: 'sync', stream: false }],
    [{ stream: true }, stream, { request_type: 'stream', stream: true }],
  ])('previews and submits effective request and billing filters %j', async (types, suffix, expected) => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const wrapper = await openDialog({ model: 'test-model', user_id: 11, group_id: 44, ...types })
    const scope = `admin.usage.cleanup.range: 2026-09-01 – 2026-09-02 (${timezone})` +
      ' · usage.model: test-model · admin.usage.userFilter #11 · admin.usage.group #44' + suffix
    expect(wrapper.get('p.break-words').text()).toBe(scope)
    await wrapper.get('button.btn-danger').trigger('click')
    const confirmation = confirmDialog(wrapper)
    expect(confirmation.get('p.break-words').text()).toBe(scope)
    await clickConfirm(confirmation)
    expect(createCleanupTask).toHaveBeenCalledTimes(1)
    expect(createCleanupTask).toHaveBeenCalledWith({
      start_date: '2026-09-01',
      end_date: '2026-09-02',
      timezone,
      model: 'test-model',
      user_id: 11,
      group_id: 44,
      ...expected,
    })
  })

  it('exposes an inherited legacy stream filter as the effective request type', async () => {
    const wrapper = await openDialog({ stream: true })
    expect(wrapper.getComponent(UsageFilters).props('modelValue')).toMatchObject({ request_type: 'stream' })
    expect(wrapper.get('[data-testid="usage-advanced-filter-count"]').text()).toBe('1')
  })

  // docs/UI_INTERACTION.md requires one effective scope. Clearing either legacy
  // value or a conflicting explicit type must remove both constraints from
  // the badge, previews and request. Keep the model and wait for confirmation.
  it.each<AdminUsageQueryParams>([
    { stream: false },
    { stream: true },
    { request_type: 'sync', stream: true },
  ])('clears inherited request filters when all types is selected: %j', async (filters) => {
    const wrapper = await openDialog({ ...filters, model: 'selected-model' })
    await wrapper.get('.usage-filter-more').trigger('click')
    await wrapper.get('[data-testid="usage-advanced-filters"] .select-trigger').trigger('click')
    await wrapper.findAll('[role="option"]').find(option => option.text() === 'admin.usage.allTypes')!.trigger('click')
    await wrapper.get('.usage-filter-more').trigger('click')
    expect(wrapper.find('[data-testid="usage-advanced-filter-count"]').exists()).toBe(false)
    const scope = wrapper.get('p.break-words').text()
    expect(scope).toContain('usage.model: selected-model')
    expect(scope).not.toContain('usage.type')
    await wrapper.get('button.btn-danger').trigger('click')
    const confirmation = confirmDialog(wrapper)
    expect(confirmation.get('p.break-words').text()).toBe(scope)
    expect(createCleanupTask).not.toHaveBeenCalled()
    await clickConfirm(confirmation)
    expect(createCleanupTask).toHaveBeenCalledTimes(1)
    expect(createCleanupTask).toHaveBeenCalledWith({
      start_date: '2026-09-01',
      end_date: '2026-09-02',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      model: 'selected-model',
    })
  })

  it.each([
    { startDate: '', endDate: '2026-09-02' },
    { startDate: '2026-09-01', endDate: '' },
  ])('does not create a task when a date is missing: %j', async (dates) => {
    const wrapper = await openDialog({}, dates)
    expect(wrapper.get('p.break-words').text()).toBe('admin.usage.cleanup.missingRange')
    await wrapper.get('button.btn-danger').trigger('click')
    const confirmation = confirmDialog(wrapper)
    expect(confirmation.get('p.break-words').text()).toBe('admin.usage.cleanup.missingRange')
    await clickConfirm(confirmation)
    expect(createCleanupTask).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.usage.cleanup.missingRange')
  })

  it('does not dispatch when the dialog or confirmation is cancelled', async () => {
    const wrapper = await openDialog({ user_id: 11 })
    await wrapper.get('button.btn-secondary').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(createCleanupTask).not.toHaveBeenCalled()

    await wrapper.get('button.btn-danger').trigger('click')
    const confirmation = confirmDialog(wrapper)
    const confirmationComponent = wrapper.findAllComponents(ConfirmDialog)[1]!
    await confirmation.findAll('button').find(button => button.text() === 'common.cancel')!.trigger('click')
    expect(confirmationComponent.props('show')).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(createCleanupTask).not.toHaveBeenCalled()
  })
})
