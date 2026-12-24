import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, TempUnschedulableStatus } from '@/types'
import TempUnschedStatusModal from '../TempUnschedStatusModal.vue'

const { getStatus, recoverState, showError, showSuccess } = vi.hoisted(() => ({
  getStatus: vi.fn(),
  recoverState: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn()
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showError, showSuccess })
}))

vi.mock('@/api/admin', () => ({
  adminAPI: { accounts: { getTempUnschedulableStatus: getStatus, recoverState } }
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        params ? `${key} ${Object.values(params).join(' ')}` : key
    })
  }
})

const account = {
  id: 9,
  name: 'Temp account',
  platform: 'anthropic',
  type: 'oauth'
} as Account

const baseState = {
  until_unix: 1_900_000_000,
  triggered_at_unix: 1_899_990_000,
  status_code: 529,
  matched_keyword: 'overloaded',
  rule_index: 2,
  error_message: 'upstream overloaded'
}

function activeStatus(overrides: Partial<NonNullable<TempUnschedulableStatus['state']>> = {}): TempUnschedulableStatus {
  return {
    active: true,
    state: { ...baseState, ...overrides }
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function openModal(modalAccount: Account | null = account) {
  const wrapper = mount(TempUnschedStatusModal, {
    props: { show: false, account: modalAccount },
    global: {
      stubs: {
        BaseDialog: {
          props: ['show'],
          template: '<div v-if="show"><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

const footerButton = (wrapper: ReturnType<typeof mount>, text: string) =>
  wrapper.findAll('button').find(button => button.text().includes(text))!

describe('TempUnschedStatusModal', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
    getStatus.mockReset()
    recoverState.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('loads active status and renders the state details and threshold evidence', async () => {
    const until = Math.floor(Date.now() / 1000) + 2 * 3600 + 30 * 60
    const triggered = Math.floor(Date.now() / 1000) - 60
    getStatus.mockResolvedValue(activeStatus({
      until_unix: until,
      triggered_at_unix: triggered,
      status_code: 529,
      matched_keyword: 'overloaded',
      rule_index: 2,
      error_message: 'upstream overloaded',
      trigger_count: 3,
      trigger_threshold: 2,
      trigger_window_minutes: 10
    }))
    const wrapper = await openModal()

    expect(getStatus).toHaveBeenCalledWith(account.id)
    const text = wrapper.text()
    expect(text).toContain('Temp account')
    expect(text).toContain('529')
    expect(text).toContain('overloaded')
    expect(text).toContain('admin.accounts.tempUnschedulable.ruleOrder')
    // rule_index is zero-based; operators see the one-based rule order.
    expect(wrapper.findAll('p').some(p => p.text() === '3')).toBe(true)
    expect(text).toContain('upstream overloaded')
    expect(text).toContain('admin.accounts.tempUnschedulable.multipleErrorTrigger 3 2 10')
    expect(wrapper.get('[data-testid="temp-unsched-trigger-evidence"]').text())
      .toContain('multipleErrorTrigger')
    expect(footerButton(wrapper, 'admin.accounts.recoverState').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('renders every threshold evidence variant without the trigger banner for one observation', async () => {
    const cases = [
      [{ trigger_count: 2, trigger_threshold: 3 }, 'multipleErrorTriggerNoWindow 2 3'],
      [{ trigger_count: 2, trigger_window_minutes: 5 }, 'multipleErrorCountInWindow 2 5'],
      [{ trigger_count: 2 }, 'multipleErrorCount 2']
    ] as const
    for (const [index, [stateOverrides, expected]] of cases.entries()) {
      getStatus.mockResolvedValueOnce(activeStatus({
        until_unix: Math.floor(Date.now() / 1000) + 1800,
        ...stateOverrides
      }))
      const wrapper = await openModal({ ...account, id: 100 + index })
      expect(wrapper.get('[data-testid="temp-unsched-trigger-evidence"]').text()).toContain(expected)
      wrapper.unmount()
    }

    getStatus.mockResolvedValueOnce(activeStatus({ ...baseState, trigger_count: 1 }))
    const single = await openModal({ ...account, id: 110 })
    expect(single.find('[data-testid="temp-unsched-trigger-evidence"]').exists()).toBe(false)
    single.unmount()
  })

  it('formats remaining time boundaries and falls back for missing display fields', async () => {
    const now = Math.floor(Date.now() / 1000)
    const remainingCases: Array<[number, string]> = [
      [now + 30 * 60, 'remainingMinutes 30'],
      [now + 2 * 3600, 'remainingHours 2'],
      [now + 2 * 3600 + 5 * 60, 'remainingHoursMinutes 2 5'],
      [now - 1, 'notActive']
    ]
    for (const [index, [until, expected]] of remainingCases.entries()) {
      getStatus.mockResolvedValueOnce(activeStatus({ until_unix: until }))
      const wrapper = await openModal({ ...account, id: 200 + index })
      expect(wrapper.text()).toContain(`admin.accounts.tempUnschedulable.${expected}`)
      wrapper.unmount()
    }

    getStatus.mockResolvedValueOnce(activeStatus({
      until_unix: now + 900,
      triggered_at_unix: 0,
      status_code: 0 as unknown as number,
      matched_keyword: '',
      rule_index: -1,
      error_message: ''
    }))
    const missing = await openModal({ ...account, id: 210 })
    expect(missing.text()).toContain('admin.accounts.tempUnschedulable.remainingMinutes 15')
    expect(missing.findAll('p').filter(p => p.text() === '-').length).toBeGreaterThanOrEqual(4)
    missing.unmount()

    getStatus.mockResolvedValueOnce({ active: false })
    const inactive = await openModal({ ...account, id: 211 })
    expect(inactive.text()).toContain('admin.accounts.tempUnschedulable.notActive')
    expect(footerButton(inactive, 'admin.accounts.recoverState').attributes('disabled')).toBeDefined()
    inactive.unmount()

    getStatus.mockResolvedValueOnce(activeStatus({ until_unix: now }))
    const expired = await openModal({ ...account, id: 212 })
    expect(expired.text()).toContain('admin.accounts.tempUnschedulable.notActive')
    expect(footerButton(expired, 'admin.accounts.recoverState').attributes('disabled')).toBeDefined()
    expired.unmount()
  })

  it('shows loading while pending, ignores a missing account, and reports load errors', async () => {
    const pending = deferred<TempUnschedulableStatus>()
    getStatus.mockReturnValueOnce(pending.promise)
    const wrapper = mount(TempUnschedStatusModal, {
      props: { show: false, account },
      global: { stubs: { BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' } } }
    })
    await wrapper.setProps({ show: true })
    expect(wrapper.find('svg.animate-spin').exists()).toBe(true)
    pending.resolve(activeStatus({ until_unix: Math.floor(Date.now() / 1000) + 600 }))
    await flushPromises()
    expect(wrapper.find('svg.animate-spin').exists()).toBe(false)
    wrapper.unmount()

    getStatus.mockClear()
    const noAccount = await openModal(null)
    expect(getStatus).not.toHaveBeenCalled()
    noAccount.unmount()

    getStatus.mockRejectedValueOnce(new Error('status unavailable'))
    const failed = await openModal({ ...account, id: 301 })
    expect(showError).toHaveBeenCalledWith('status unavailable')
    expect(failed.text()).toContain('admin.accounts.tempUnschedulable.notActive')
    failed.unmount()

    getStatus.mockRejectedValueOnce({})
    const fallback = await openModal({ ...account, id: 302 })
    expect(showError).toHaveBeenLastCalledWith('admin.accounts.tempUnschedulable.failedToLoad')
    fallback.unmount()
  })

  it('recovers the account once, blocks duplicate submits, and closes on success', async () => {
    getStatus.mockResolvedValue(activeStatus({ until_unix: Math.floor(Date.now() / 1000) + 600 }))
    const updated = { ...account, temp_unschedulable_until: null }
    const pending = deferred<Account>()
    recoverState.mockReturnValueOnce(pending.promise)
    const wrapper = await openModal()
    const recoverButton = footerButton(wrapper, 'admin.accounts.recoverState')
    await recoverButton.trigger('click')
    await recoverButton.trigger('click')
    expect(recoverState).toHaveBeenCalledTimes(1)
    expect(recoverState).toHaveBeenCalledWith(account.id)
    expect(recoverButton.attributes('disabled')).toBeDefined()
    expect(wrapper.find('svg.animate-spin').exists()).toBe(true)

    pending.resolve(updated)
    await flushPromises()
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.recoverStateSuccess')
    expect(wrapper.emitted('reset')).toEqual([[updated]])
    expect(wrapper.emitted('close')).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps the modal open when recovery fails and supports explicit close and hide reset', async () => {
    getStatus.mockResolvedValue(activeStatus({ until_unix: Math.floor(Date.now() / 1000) + 600 }))
    recoverState.mockRejectedValueOnce(new Error('recover refused'))
    const wrapper = await openModal()
    await footerButton(wrapper, 'admin.accounts.recoverState').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('recover refused')
    expect(wrapper.emitted('reset')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(footerButton(wrapper, 'admin.accounts.recoverState').attributes('disabled')).toBeUndefined()

    recoverState.mockRejectedValueOnce({})
    await footerButton(wrapper, 'admin.accounts.recoverState').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.accounts.recoverStateFailed')

    await footerButton(wrapper, 'common.close').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)

    await wrapper.setProps({ show: false })
    await flushPromises()
    expect(wrapper.text()).not.toContain('Temp account')
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(getStatus).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })
})
