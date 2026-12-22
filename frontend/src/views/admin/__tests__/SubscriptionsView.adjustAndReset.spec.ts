import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount } from '@vue/test-utils'
import SubscriptionsView from '../SubscriptionsView.vue'

const { list, getById, getProgress, extend, resetQuota, revoke, restore, searchUsers, showError, showSuccess, publicSettings } = vi.hoisted(() => ({
  list: vi.fn(),
  getById: vi.fn(),
  getProgress: vi.fn(),
  extend: vi.fn(),
  resetQuota: vi.fn(),
  revoke: vi.fn(),
  restore: vi.fn(),
  searchUsers: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  publicSettings: { server_timezone: 'UTC' as string | undefined }
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    subscriptions: { list, getById, getProgress, extend, resetQuota, revoke, restore },
    groups: { getAll: vi.fn().mockResolvedValue([]) },
    users: { list: vi.fn().mockResolvedValue({ items: [] }) },
    usage: { searchUsers }
  }
}))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess, cachedPublicSettings: publicSettings }) }))
vi.mock('vue-i18n', async () => ({
  ...await vi.importActual<typeof import('vue-i18n')>('vue-i18n'),
  useI18n: () => ({ t: (key: string) => key })
}))

// The plan configures 5-hour, daily, weekly, and monthly usage in different
// combinations; only the configured windows may appear in the reset dialog.
const planGroup = {
  daily_limit_usd: 15,
  weekly_limit_usd: 75,
  monthly_limit_usd: 250,
  five_hour_limit_usd: null
}
const futureExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString()
const rows = [{
  id: 1,
  user_id: 11,
  group_id: 1,
  status: 'active',
  expires_at: futureExpiry,
  user: { email: 'active@example.com' }
}]

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function toLocal(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function mountView() {
  return mount(SubscriptionsView, {
    global: {
      stubs: {
        AppLayout: { template: '<div><slot /></div>' },
        TablePageLayout: { template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>' },
        DataTable: {
          name: 'DataTable',
          props: ['data'],
          template: '<div><div v-for="row in data" :key="row.id"><slot name="cell-actions" :row="row" /></div></div>'
        },
        BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' },
        DateTimePicker: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', ($event.target).value)" />'
        },
        Select: {
          props: ['modelValue', 'options'],
          emits: ['update:modelValue'],
          template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', ($event.target).value)"><option v-for="option in options" :key="String(option.value)" :value="option.value">{{ option.label }}</option></select>'
        },
        Pagination: true, ConfirmDialog: true, Icon: true,
        GroupBadge: true, GroupOptionItem: true, EmptyState: true, Teleport: true, RouterLink: true
      }
    }
  })
}

let wrapper: ReturnType<typeof mountView>

beforeEach(async () => {
  vi.clearAllMocks()
  vi.stubEnv('TZ', 'UTC')
  publicSettings.server_timezone = 'UTC'
  list.mockResolvedValue({ items: rows, total: 1, pages: 1 })
  getById.mockResolvedValue({ ...rows[0], group: planGroup })
  getProgress.mockResolvedValue(null)
  extend.mockResolvedValue({})
  resetQuota.mockResolvedValue({})
  revoke.mockReset().mockResolvedValue({})
  restore.mockReset().mockResolvedValue({})
  searchUsers.mockReset().mockResolvedValue([])
  showError.mockReset()
  showSuccess.mockReset()
  wrapper = mountView()
  await flushPromises()
})

afterEach(() => {
  wrapper.unmount()
  vi.unstubAllEnvs()
})

describe('subscription adjust and reset dialogs', () => {
  it('offers only the quota windows the plan configures', async () => {
    await wrapper.get('[data-test="reset-quota"]').trigger('click')
    await flushPromises()
    const form = wrapper.get('[data-test="reset-quota-form"]')
    expect(form.find('input[name="fiveHour"]').exists()).toBe(false)
    for (const name of ['daily', 'weekly', 'monthly']) {
      expect(form.find(`input[name="${name}"]`).exists()).toBe(true)
    }
  })

  it('resets only the selected configured quota windows', async () => {
    await wrapper.get('[data-test="reset-quota"]').trigger('click')
    await flushPromises()
    const form = wrapper.get('[data-test="reset-quota-form"]')
    for (const name of ['daily', 'weekly', 'monthly']) {
      await form.get(`input[name="${name}"]`).setValue(false)
    }
    await form.trigger('submit')
    expect(resetQuota).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.subscriptions.selectResetWindow')

    await form.get('input[name="weekly"]').setValue(true)
    await form.trigger('submit')
    await flushPromises()
    expect(resetQuota).toHaveBeenCalledWith(1, {
      five_hour: false,
      daily: false,
      weekly: true,
      monthly: false
    })
  })

  it('reports a plan without any configurable reset time', async () => {
    getById.mockResolvedValue({ ...rows[0], group: { daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null } })
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    expect(wrapper.text()).toContain('admin.subscriptions.extendNoQuotaWindows')
  })

  it('reports a plan without any configured usage limit', async () => {
    getById.mockResolvedValue({ ...rows[0], group: { daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null } })
    await wrapper.get('[data-test="reset-quota"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('admin.subscriptions.noQuotaWindows')
    expect(wrapper.get('button[form="reset-quota-form"]').attributes('disabled')).toBeDefined()
  })

  it('offers only the reset times the plan configures', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    expect(wrapper.find('[data-test="extend-fiveHour-reset"]').exists()).toBe(false)
    for (const window of ['daily', 'weekly', 'monthly']) {
      expect(wrapper.find(`[data-test="extend-${window}-reset"]`).exists()).toBe(true)
    }
    // The picker is capped by the subscription expiry.
    expect(wrapper.get('[data-test="extend-weekly-reset"]').attributes('max')).toBeTruthy()
  })

  it('refuses a reset time beyond the subscription expiry', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    const beyondExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    beyondExpiry.setMilliseconds(0)
    await wrapper.get('[data-test="extend-weekly-reset"]').setValue(toLocal(beyondExpiry))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.subscriptions.resetAfterExpiry')
  })

  it('pre-fills the reset time each configured window already has', async () => {
    const dailyReset = new Date(Date.now() + 6 * 60 * 60 * 1000)
    dailyReset.setMilliseconds(0)
    const monthlyReset = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    monthlyReset.setMilliseconds(0)
    getProgress.mockResolvedValue({
      daily: { used: 0, limit: 15, percentage: 0, reset_in_seconds: 1, resets_at: dailyReset.toISOString() },
      weekly: null,
      monthly: { used: 0, limit: 250, percentage: 0, reset_in_seconds: 1, resets_at: monthlyReset.toISOString() },
      five_hour: null
    })
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    const dailyValue = (wrapper.get('[data-test="extend-daily-reset"]').element as HTMLInputElement).value
    const monthlyValue = (wrapper.get('[data-test="extend-monthly-reset"]').element as HTMLInputElement).value
    const weeklyValue = (wrapper.get('[data-test="extend-weekly-reset"]').element as HTMLInputElement).value
    // The input normalizes its value, so compare the instant instead of text.
    expect(new Date(dailyValue).getTime()).toBe(dailyReset.getTime())
    expect(new Date(monthlyValue).getTime()).toBe(monthlyReset.getTime())
    expect(weeklyValue).toBe('')
  })

  it('does not echo a reset time that has already passed', async () => {
    const stale = new Date(Date.now() - 24 * 60 * 60 * 1000)
    getProgress.mockResolvedValue({
      daily: { used: 0, limit: 15, percentage: 0, reset_in_seconds: 0, resets_at: stale.toISOString() },
      weekly: null,
      monthly: null,
      five_hour: null
    })
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    expect((wrapper.get('[data-test="extend-daily-reset"]').element as HTMLInputElement).value).toBe('')
  })

  it('keeps unfilled reset times untouched', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    const monthlyReset = new Date(Date.now() + 5 * 60 * 60 * 1000)
    monthlyReset.setMilliseconds(0)
    await wrapper.get('[data-test="extend-monthly-reset"]').setValue(toLocal(monthlyReset))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).toHaveBeenCalledWith(1, { monthly_reset_at: monthlyReset.toISOString() })
  })

  it('preserves unedited reset times even when they are beyond expiry or have finer precision', async () => {
    // The adjustment API is partial: editing weekly must leave the current
    // monthly/daily anchors untouched, including values we cannot resubmit.
    const dailyReset = new Date(Date.now() + 6 * 60 * 60 * 1000)
    dailyReset.setMilliseconds(123)
    const monthlyReset = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    getProgress.mockResolvedValue({
      daily: { resets_at: dailyReset.toISOString() },
      monthly: { resets_at: monthlyReset.toISOString() }
    })
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    const weeklyReset = new Date(Date.now() + 3 * 60 * 60 * 1000)
    weeklyReset.setMilliseconds(0)
    await wrapper.get('[data-test="extend-weekly-reset"]').setValue(toLocal(weeklyReset))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(showError).not.toHaveBeenCalled()
    expect(extend).toHaveBeenCalledWith(1, { weekly_reset_at: weeklyReset.toISOString() })
  })

  it('accepts daily midnight in the configured server timezone rather than the browser timezone', async () => {
    // Server contract: dailyWindowStartFromResetAt uses timezone.Location().
    // Kathmandu midnight is 18:15 UTC on the preceding calendar day.
    publicSettings.server_timezone = 'Asia/Kathmandu'
    const reset = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    reset.setUTCHours(18, 15, 0, 0)
    expect(reset.getHours()).toBe(18)
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    await wrapper.get('[data-test="extend-daily-reset"]').setValue(toLocal(reset))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(showError).not.toHaveBeenCalled()
    expect(extend).toHaveBeenCalledWith(1, { daily_reset_at: reset.toISOString() })
  })

  it('rejects browser midnight when it is not midnight in the configured server timezone', async () => {
    publicSettings.server_timezone = 'Asia/Kathmandu'
    const reset = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    reset.setUTCHours(0, 0, 0, 0)
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    await wrapper.get('[data-test="extend-daily-reset"]').setValue(toLocal(reset))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.subscriptions.dailyResetMustBeMidnight')
  })

  it.each([undefined, 'unsupported/timezone'])('defers daily midnight validation to the API when server timezone is %s', async (timezone) => {
    publicSettings.server_timezone = timezone
    const reset = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    reset.setUTCHours(18, 15, 0, 0)
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    await wrapper.get('[data-test="extend-daily-reset"]').setValue(toLocal(reset))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(showError).not.toHaveBeenCalled()
    expect(extend).toHaveBeenCalledWith(1, { daily_reset_at: reset.toISOString() })
  })

  it('sends only quota reset times in the quota-reset mode', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    expect(wrapper.find('[data-test="extend-days"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="extend-expires-at"]').exists()).toBe(false)
    const weeklyReset = new Date(Date.now() + 3 * 60 * 60 * 1000)
    weeklyReset.setMilliseconds(0)
    await wrapper.get('[data-test="extend-weekly-reset"]').setValue(toLocal(weeklyReset))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).toHaveBeenCalledWith(1, { weekly_reset_at: weeklyReset.toISOString() })
  })

  it('keeps relative-day adjustments from sending unused window reset times', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).toHaveBeenCalledWith(1, { days: 30 })
  })

  it('requires a day count in the relative-day mode', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await wrapper.get('[data-test="extend-days"]').setValue('')
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.subscriptions.daysRequired')
  })

  it('sends an exact expiration timestamp in the browser timezone', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('absolute')
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000)
    expiresAt.setMilliseconds(0)
    await wrapper.get('[data-test="extend-expires-at"]').setValue(toLocal(expiresAt))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).toHaveBeenCalledWith(1, { expires_at: expiresAt.toISOString() })
  })

  it('keeps each adjustment direction from sending hidden fields', async () => {
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-days"]').setValue('5')
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    const weeklyReset = new Date(Date.now() + 3 * 60 * 60 * 1000)
    weeklyReset.setMilliseconds(0)
    await wrapper.get('[data-test="extend-weekly-reset"]').setValue(toLocal(weeklyReset))
    await wrapper.get('#extend-subscription-form').trigger('submit')
    await flushPromises()
    expect(extend).toHaveBeenCalledWith(1, { weekly_reset_at: weeklyReset.toISOString() })
  })

  it('revokes and restores subscriptions with failure retention and refresh', async () => {
    expectConsoleDiagnostic('error', 'Error revoking subscription:')
    expectConsoleDiagnostic('error', 'Error restoring subscription:')
    const vm = wrapper.vm as any
    await wrapper.findAll('button').find(button => button.text().includes('admin.subscriptions.revoke'))!.trigger('click')
    expect(vm.showRevokeDialog).toBe(true)
    expect(vm.revokingSubscription).toEqual(rows[0])

    revoke.mockRejectedValueOnce({ response: { data: { detail: 'revoke denied' } } })
    await vm.confirmRevoke()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('revoke denied')
    expect(vm.showRevokeDialog).toBe(true)
    expect(vm.revokingSubscription).toEqual(rows[0])

    const callsBefore = list.mock.calls.length
    revoke.mockResolvedValueOnce({})
    await vm.confirmRevoke()
    await flushPromises()
    expect(revoke).toHaveBeenLastCalledWith(1)
    expect(showSuccess).toHaveBeenLastCalledWith('admin.subscriptions.subscriptionRevoked')
    expect(vm.showRevokeDialog).toBe(false)
    expect(vm.revokingSubscription).toBeNull()
    expect(list.mock.calls.length).toBeGreaterThan(callsBefore)

    list.mockResolvedValueOnce({ items: [{ ...rows[0], status: 'revoked' }], total: 1, pages: 1 })
    await vm.loadSubscriptions()
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text().includes('admin.subscriptions.restore'))!.trigger('click')
    expect(vm.showRestoreDialog).toBe(true)
    restore.mockRejectedValueOnce({ response: { data: { detail: 'restore denied' } } })
    await vm.confirmRestore()
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('restore denied')
    expect(vm.showRestoreDialog).toBe(true)
    expect(vm.restoringSubscription?.id).toBe(1)

    restore.mockResolvedValueOnce({})
    await vm.confirmRestore()
    await flushPromises()
    expect(restore).toHaveBeenLastCalledWith(1)
    expect(showSuccess).toHaveBeenLastCalledWith('admin.subscriptions.subscriptionRestored')
    expect(vm.showRestoreDialog).toBe(false)
    expect(vm.restoringSubscription).toBeNull()
  })

  it('persists column visibility and user display mode and opens the guide', async () => {
    localStorage.clear()
    const vm = wrapper.vm as any
    await wrapper.get('button[title="admin.users.columnSettings"]').trigger('click')
    const menu = wrapper.get('button[title="admin.users.columnSettings"]').element.parentElement!
    const clickOption = async (label: string) => {
      const button = Array.from(menu.querySelectorAll('button')).find(item => item.textContent?.includes(label))!
      ;(button as HTMLButtonElement).click()
      await flushPromises()
    }
    await clickOption('admin.users.columns.username')
    expect(vm.userColumnMode).toBe('username')
    expect(localStorage.getItem('subscription-user-column-mode')).toBe('username')
    expect(vm.columns[0].label).toBe('admin.users.columns.username')

    await clickOption('admin.subscriptions.columns.usage')
    expect(JSON.parse(localStorage.getItem('subscription-hidden-columns')!)).toContain('usage')
    expect(vm.columns.map((column: any) => column.key)).not.toContain('usage')

    await wrapper.get('button[title="admin.subscriptions.guide.showGuide"]').trigger('click')
    expect(vm.showGuideModal).toBe(true)
    expect(vm.guideActionRows.map((row: any) => row.action)).toEqual([
      'admin.subscriptions.guide.actions.adjust',
      'admin.subscriptions.guide.actions.resetQuota',
      'admin.subscriptions.guide.actions.revoke',
    ])
    vm.showGuideModal = false

    wrapper.unmount()
    wrapper = mountView()
    await flushPromises()
    const reloaded = wrapper.vm as any
    expect(reloaded.userColumnMode).toBe('username')
    expect(reloaded.columns.map((column: any) => column.key)).not.toContain('usage')
  })

  it('debounces filter user search, selects a user and clears the active filter', async () => {
    vi.useFakeTimers()
    try {
      const vm = wrapper.vm as any
      searchUsers.mockResolvedValue([{ id: 11, email: 'alice@example.com' }])
      const input = wrapper.get('input[placeholder="admin.users.searchUsersShort"]')
      await input.trigger('focus')
      await input.setValue('  alice  ')
      await vi.advanceTimersByTimeAsync(299)
      expect(searchUsers).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await flushPromises()
      expect(searchUsers).toHaveBeenCalledWith('alice')
      expect(vm.filterUserResults).toEqual([{ id: 11, email: 'alice@example.com' }])

      await wrapper.findAll('button').find(button => button.text().includes('alice@example.com'))!.trigger('click')
      await flushPromises()
      expect(vm.selectedFilterUser).toEqual({ id: 11, email: 'alice@example.com' })
      expect(vm.filters.user_id).toBe(11)
      expect((input.element as HTMLInputElement).value).toBe('alice@example.com')
      expect(list).toHaveBeenLastCalledWith(1, expect.any(Number), expect.objectContaining({ user_id: 11 }), expect.any(Object))

      const callsBefore = list.mock.calls.length
      await wrapper.get('button[title="common.clear"]').trigger('click')
      await flushPromises()
      expect(vm.selectedFilterUser).toBeNull()
      expect(vm.filters.user_id).toBeNull()
      expect((input.element as HTMLInputElement).value).toBe('')
      expect(list.mock.calls.length).toBeGreaterThan(callsBefore)
      expect(list).toHaveBeenLastCalledWith(1, expect.any(Number), expect.objectContaining({ user_id: undefined }), expect.any(Object))

      searchUsers.mockResolvedValueOnce([])
      await input.setValue('bob')
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()
      expect(searchUsers).toHaveBeenLastCalledWith('bob')
      expect(vm.filterUserResults).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('covers plan options, duration formatting, progress helpers, pagination and bulk selection state', async () => {
    const vm = wrapper.vm as any
    vm.groups = [
      { id: 1, name: 'Monthly', subscription_type: 'subscription', status: 'active', description: 'desc', platform: 'openai', rate_multiplier: 1.2 },
      { id: 2, name: 'One-time', subscription_type: 'one_time', status: 'active' },
      { id: 3, name: 'Disabled', subscription_type: 'subscription', status: 'disabled' },
    ]
    expect(vm.groupOptions).toEqual([
      { value: '', label: 'admin.subscriptions.allGroups' },
      { value: '1', label: 'Monthly' },
      { value: '2', label: 'One-time' },
      { value: '3', label: 'Disabled' },
    ])
    expect(vm.subscriptionGroupOptions).toEqual([{
      value: 1, label: 'Monthly', description: 'desc', platform: 'openai', subscriptionType: 'subscription', rate: 1.2,
    }])

    expect(vm.getDaysRemaining('2000-01-01T00:00:00Z')).toBeNull()
    expect(vm.getDaysRemaining(new Date(Date.now() + 86400000 * 2).toISOString())).toBe(2)
    expect(vm.formatRemainingExpiry('2000-01-01T00:00:00Z')).toBeNull()
    expect(vm.formatRemainingExpiry(new Date(Date.now() + 86400000 * 2).toISOString())).toContain('admin.subscriptions.daysRemaining')
    expect(vm.formatRemainingExpiry(new Date(Date.now() + 3600000 * 2 + 60000 * 5).toISOString())).toContain('admin.subscriptions.hoursMinutesRemaining')
    expect(vm.formatRemainingExpiry(new Date(Date.now() + 60000 * 5).toISOString())).toContain('admin.subscriptions.minutesRemaining')
    expect(vm.isExpiringSoon('2000-01-01T00:00:00Z')).toBe(false)
    expect(vm.isExpiringSoon(new Date(Date.now() + 86400000 * 3).toISOString())).toBe(true)
    expect(vm.isExpiringSoon(new Date(Date.now() + 86400000 * 10).toISOString())).toBe(false)

    expect(vm.getProgressWidth(5, 0)).toBe('0%')
    expect(vm.getProgressWidth(null, 10)).toBe('0%')
    expect(vm.getProgressWidth(20, 10)).toBe('100%')
    expect(vm.getProgressClass(5, 0)).toBe('bg-gray-400')
    expect(vm.getProgressClass(95, 100)).toBe('bg-red-500')
    expect(vm.getProgressClass(75, 100)).toBe('bg-orange-500')
    expect(vm.getProgressClass(50, 100)).toBe('bg-green-500')
    expect(vm.getProgressClass(null, 100)).toBe('bg-green-500')

    expect(vm.formatResetDuration({ days: 2, hours: 3, minutes: 4 })).toBe('admin.subscriptions.resetInDaysHours')
    expect(vm.formatResetDuration({ days: 0, hours: 3, minutes: 4 })).toBe('admin.subscriptions.resetInHoursMinutes')
    expect(vm.formatResetDuration({ days: 0, hours: 0, minutes: 4 })).toBe('admin.subscriptions.resetInMinutes')
    expect(vm.formatQuotaEndDuration({ days: 1, hours: 2, minutes: 3 })).toBe('admin.subscriptions.quotaEndsInDaysHours')
    expect(vm.formatQuotaEndDuration({ days: 0, hours: 2, minutes: 3 })).toBe('admin.subscriptions.quotaEndsInHoursMinutes')
    expect(vm.formatQuotaEndDuration({ days: 0, hours: 0, minutes: 3 })).toBe('admin.subscriptions.quotaEndsInMinutes')

    const now = Date.now() - 60000
    expect(vm.formatResetTime(null, 'daily')).toBe('admin.subscriptions.windowNotActive')
    expect(vm.formatResetTime(new Date(now).toISOString(), 'daily')).toContain('admin.subscriptions.resetInHoursMinutes')
    expect(vm.formatResetTime(new Date(now).toISOString(), 'weekly')).toContain('admin.subscriptions.resetInDaysHours')
    expect(vm.formatResetTime(new Date(now).toISOString(), 'monthly')).toContain('admin.subscriptions.resetInDaysHours')
    expect(vm.formatResetTime(new Date(now).toISOString(), 'five_hour')).toContain('admin.subscriptions.resetInHoursMinutes')
    expect(vm.formatResetTime('bad-date', 'daily')).toBe('admin.subscriptions.windowNotActive')
    expect(vm.formatDailyUsageWindow({ starts_at: new Date(now - 1000).toISOString(), expires_at: new Date(now + 3600000).toISOString(), daily_window_start: null } as never)).toContain('admin.subscriptions.quotaEndsInMinutes')
    expect(vm.formatDailyUsageWindow({ starts_at: new Date(now - 1000).toISOString(), expires_at: new Date(now - 1000).toISOString(), daily_window_start: null } as never)).toBe('admin.subscriptions.windowNotActive')
    expect(vm.formatDailyUsageWindow({ daily_window_start: new Date(now).toISOString() } as never)).toContain('admin.subscriptions.resetInHoursMinutes')

    list.mockClear()
    vm.pagination.page = 3
    vm.handlePageSizeChange(50)
    expect(vm.pagination.page).toBe(1)
    expect(list).toHaveBeenCalled()
    list.mockClear()
    vm.handlePageChange(2)
    expect(vm.pagination.page).toBe(2)
    vm.handleSort('expires_at', 'asc')
    expect(vm.sortState).toEqual({ sort_by: 'expires_at', sort_order: 'asc' })
    expect(list).toHaveBeenLastCalledWith(1, expect.any(Number), expect.objectContaining({ sort_by: 'expires_at', sort_order: 'asc' }), expect.any(Object))
    await flushPromises()

    vm.subscriptions = [
      { ...rows[0], id: 1, status: 'active' },
      { ...rows[0], id: 2, status: 'revoked' },
      { ...rows[0], id: 3, status: 'expired' },
    ]
    vm.handleSelectedKeysUpdate([1, 2, 'bad', 99, 3])
    expect(vm.selectedIds).toEqual([1, 2, 3])
    expect(vm.getSubscriptionSelectionLabel({ id: 9 })).toBe('admin.subscriptions.bulk.selectSubscription')
    expect(vm.bulkTargets.extend.map((row: any) => row.id)).toEqual([1, 3])
    expect(vm.bulkTargets.reset_quota.map((row: any) => row.id)).toEqual([1])
    expect(vm.bulkTargets.revoke.map((row: any) => row.id)).toEqual([1])
    expect(vm.bulkTargets.restore.map((row: any) => row.id)).toEqual([2])
    vm.openBulkAction('restore')
    expect(vm.bulkAction).toBe('restore')
    expect(vm.bulkSubscriptions.map((row: any) => row.id)).toEqual([2])
    list.mockClear()
    list.mockResolvedValueOnce({ items: [vm.subscriptions[0], vm.subscriptions[2]], total: 2, pages: 1 })
    await vm.handleBulkCompleted({ results: [{ subscription_id: 2, success: true }, { subscription_id: 99, success: false }] } as never)
    expect(vm.selectedIds).toEqual([1, 3])
    expect(list).toHaveBeenCalled()

    vm.showUserDropdown = true
    vm.showFilterUserDropdown = true
    vm.showColumnDropdown = true
    vm.columnDropdownRef = document.createElement('div')
    vm.handleClickOutside({ target: document.createElement('div') })
    expect(vm.showUserDropdown).toBe(false)
    expect(vm.showFilterUserDropdown).toBe(false)
    expect(vm.showColumnDropdown).toBe(false)
  })

  it('handles reset quota modal guards, detail lookups and failure paths', async () => {
    expectConsoleDiagnostic('error', 'Error resetting quota:', { count: 2 })
    expectConsoleDiagnostic('error', 'Error loading subscription limits:')
    const vm = wrapper.vm as any

    vm.resettingQuota = true
    vm.closeResetQuotaModal()
    expect(vm.showResetQuotaConfirm).toBe(false)
    vm.resettingQuota = false
    vm.showResetQuotaConfirm = true
    vm.resettingSubscription = rows[0]
    vm.closeResetQuotaModal()
    expect(vm.showResetQuotaConfirm).toBe(false)
    expect(vm.resettingSubscription).toBeNull()

    showError.mockClear()
    await vm.confirmResetQuota()
    expect(resetQuota).not.toHaveBeenCalled()

    vm.resettingSubscription = rows[0]
    vm.resettingQuota = true
    await vm.confirmResetQuota()
    expect(resetQuota).not.toHaveBeenCalled()
    vm.resettingQuota = false
    vm.resetQuotaWindows = ['daily']
    vm.resetQuotaForm.fiveHour = false
    vm.resetQuotaForm.daily = false
    vm.resetQuotaForm.weekly = false
    vm.resetQuotaForm.monthly = false
    await vm.confirmResetQuota()
    expect(showError).toHaveBeenCalledWith('admin.subscriptions.selectResetWindow')

    vm.resetQuotaForm.daily = true
    resetQuota.mockResolvedValueOnce({})
    await vm.confirmResetQuota()
    expect(resetQuota).toHaveBeenCalledWith(1, { five_hour: false, daily: true, weekly: false, monthly: false })
    expect(showSuccess).toHaveBeenCalledWith('admin.subscriptions.quotaResetSuccess')
    expect(vm.showResetQuotaConfirm).toBe(false)

    vm.resettingSubscription = rows[0]
    vm.resetQuotaForm.daily = true
    resetQuota.mockRejectedValueOnce({ response: { data: { detail: 'reset denied' } } })
    await vm.confirmResetQuota()
    expect(showError).toHaveBeenLastCalledWith('reset denied')
    resetQuota.mockRejectedValueOnce(new Error('reset failed'))
    await vm.confirmResetQuota()
    expect(showError).toHaveBeenLastCalledWith('admin.subscriptions.failedToResetQuota')
    expect(vm.resettingQuota).toBe(false)

    getById.mockResolvedValueOnce({ ...rows[0], group: { five_hour_limit_usd: 1, daily_limit_usd: null, weekly_limit_usd: 2, monthly_limit_usd: null } })
    const windows = await vm.resolveQuotaWindows({ ...rows[0], group: {} })
    expect(getById).toHaveBeenCalledWith(1)
    expect(windows).toEqual(['fiveHour', 'weekly'])
    expect(await vm.resolveQuotaWindows({ ...rows[0], group: { id: 4, daily_limit_usd: 3 } })).toEqual(['daily'])

    getById.mockRejectedValueOnce(new Error('detail failed'))
    await vm.handleResetQuota({ ...rows[0], group: {} })
    expect(vm.resetQuotaWindows).toEqual(['fiveHour', 'daily', 'weekly', 'monthly'])
    expect(vm.showResetQuotaConfirm).toBe(true)
  })

  it('falls back to all quota windows when progress loading fails', async () => {
    getProgress.mockRejectedValueOnce(new Error('progress unavailable'))
    await wrapper.get('[data-test="adjust-subscription"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="extend-adjust-mode"]').setValue('windows')
    expect(getProgress).toHaveBeenCalledWith(1)
    expect(wrapper.find('[data-test="extend-daily-reset"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="extend-monthly-reset"]').exists()).toBe(true)
  })
})