import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
enableAutoUnmount(afterEach)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

import OpsAlertEventsCard from '../OpsAlertEventsCard.vue'
import { ref } from 'vue'
const { listAlertEvents, getAlertEvent, createAlertSilence, updateAlertEventStatus, showError, showSuccess } = vi.hoisted(() => ({
  listAlertEvents: vi.fn(),
  getAlertEvent: vi.fn(),
  createAlertSilence: vi.fn(),
  updateAlertEventStatus: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@vueuse/core', () => ({ useMediaQuery: () => ref(true) }))
vi.mock('@/api/admin/ops', () => ({ opsAPI: { listAlertEvents, getAlertEvent, createAlertSilence, updateAlertEventStatus } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
const rows = (first: number, count = 10) => Array.from({ length: count }, (_, i) => ({
  id: first + i, severity: 'P1', status: 'firing', created_at: '2026-10-03T00:00:00Z',
}))
type View = { events: ReturnType<typeof rows>; loading: boolean; loadingMore: boolean; hasMore: boolean; loadMore: () => Promise<void> }
function mountCard(workspace = false) {
  const wrapper = shallowMount(OpsAlertEventsCard, { props: { workspace } })
  return { wrapper, vm: wrapper.vm as unknown as View }
}

describe('alert events filtered pagination', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('loads the next cursor page from the workspace table viewport near its bottom', async () => {
    listAlertEvents.mockResolvedValueOnce(rows(1)).mockResolvedValueOnce(rows(11, 1))
    const { wrapper, vm } = mountCard(true)
    await flushPromises()
    const viewport = wrapper.get('.workspace-table-viewport')
    Object.defineProperties(viewport.element, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1000 },
      scrollTop: { configurable: true, value: 500 },
    })
    await viewport.trigger('scroll')
    await flushPromises()

    expect(listAlertEvents).toHaveBeenCalledTimes(2)
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({
      before_id: 10, before_fired_at: '2026-10-03T00:00:00Z',
    }))
    expect(vm.events.map((event) => event.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(vm.hasMore).toBe(false)
  })

  it.each(['resolve', 'reject'] as const)('ignores a superseded first page that %ss', async outcome => {
    const old = deferred<ReturnType<typeof rows>>()
    listAlertEvents.mockReturnValueOnce(old.promise).mockResolvedValueOnce(rows(100))
    const { wrapper, vm } = mountCard()
    wrapper.findAllComponents({ name: 'Select' })[1].vm.$emit('change', 'P2')
    await flushPromises()
    if (outcome === 'resolve') old.resolve(rows(1))
    else old.reject(new Error('obsolete request'))
    await flushPromises()
    expect(vm.events.map(row => row.id)).toEqual(rows(100).map(row => row.id))
    expect(vm.hasMore).toBe(true)
    expect(showError).not.toHaveBeenCalled()
  })

  it.each(['resolve', 'reject'] as const)('ignores an old next page that %ss after changing filters', async outcome => {
    const old = deferred<ReturnType<typeof rows>>()
    const current = deferred<ReturnType<typeof rows>>()
    listAlertEvents.mockResolvedValueOnce(rows(1)).mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(rows(100)).mockReturnValueOnce(current.promise)
    const { wrapper, vm } = mountCard()
    await flushPromises()
    const oldLoad = vm.loadMore()
    wrapper.findAllComponents({ name: 'Select' })[1].vm.$emit('change', 'P2')
    await flushPromises()
    expect(vm.loadingMore).toBe(false)
    const nextLoad = vm.loadMore()
    if (outcome === 'resolve') old.resolve(rows(11, 1))
    else old.reject(new Error('obsolete request'))
    await oldLoad
    expect(vm.loadingMore).toBe(true)
    expect(vm.events.map(row => row.id)).toEqual(rows(100).map(row => row.id))
    expect(vm.hasMore).toBe(true)
    current.resolve(rows(110, 1))
    await nextLoad
    expect(vm.events.map(row => row.id)).toEqual([...rows(100), ...rows(110, 1)].map(row => row.id))
    expect(vm.hasMore).toBe(false)
  })
})

describe('alert event detail lifecycle', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    listAlertEvents.mockResolvedValue([])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const row = (overrides: Record<string, unknown> = {}) => ({
    id: 7,
    rule_id: 3,
    severity: 'P1',
    status: 'firing',
    title: 'High error rate',
    description: 'too many errors',
    fired_at: '2026-10-03T00:00:00Z',
    created_at: '2026-10-03T00:00:00Z',
    dimensions: { platform: 'openai', group_id: 11, region: 'us' },
    ...overrides,
  })

  it('loads detail and filtered history on open and clears state on close', async () => {
    const selected = row()
    getAlertEvent.mockResolvedValue(selected)
    const { vm } = mountCard()
    await flushPromises()
    listAlertEvents.mockResolvedValue([selected, row({ id: 8, rule_id: 4 }), row({ id: 9, dimensions: { platform: 'anthropic', group_id: 11 } })])
    listAlertEvents.mockClear()

    await vm.openDetail(selected)

    expect(getAlertEvent).toHaveBeenCalledWith(7)
    expect(listAlertEvents).toHaveBeenCalledWith({
      limit: 20,
      time_range: '7d',
      platform: 'openai',
      group_id: 11,
      status: ''
    })
    expect(vm.showDetail).toBe(true)
    expect(vm.selected).toEqual(selected)
    expect((vm as any).history.map((item: any) => item.id)).toEqual([7])
    expect((vm as any).detailLoading).toBe(false)
    expect((vm as any).historyLoading).toBe(false)

    ;(vm as any).closeDetail()
    expect(vm.showDetail).toBe(false)
    expect(vm.selected).toBeNull()
    expect((vm as any).history).toEqual([])
  })

  it('keeps selected event and reports error when detail fails, then still loads history', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getAlertEvent.mockRejectedValueOnce({ response: { data: { detail: 'detail missing' } } })
    listAlertEvents.mockResolvedValueOnce([])
    const { vm } = mountCard()
    await flushPromises()
    listAlertEvents.mockClear()

    const selected = row()
    await vm.openDetail(selected)

    expect(showError).toHaveBeenCalledWith('detail missing')
    expect(vm.selected).toEqual(selected)
    expect((vm as any).detailLoading).toBe(false)
    expect(listAlertEvents).toHaveBeenCalledTimes(1)
    consoleError.mockRestore()
  })

  it('builds silence payloads for each duration and rejects duplicate or incomplete actions', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-03T00:00:00Z'))
    const { vm } = mountCard()
    await flushPromises()
    createAlertSilence.mockResolvedValue({})
    const selected = row({ dimensions: { platform: 'openai', group_id: 11, region: 42 } })
    vm.showDetail = true
    vm.selected = selected

    await vm.silenceAlert()
    expect(createAlertSilence).toHaveBeenLastCalledWith({
      rule_id: 3,
      platform: 'openai',
      group_id: 11,
      region: '42',
      until: '2026-10-03T01:00:00.000Z',
      reason: 'silence from UI (1h)'
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.alertEvents.detail.silenceSuccess')

    ;(vm as any).silenceDuration = '24h'
    await vm.silenceAlert()
    expect(createAlertSilence).toHaveBeenLastCalledWith(expect.objectContaining({ until: '2026-10-04T00:00:00.000Z' }))

    ;(vm as any).silenceDuration = '7d'
    await vm.silenceAlert()
    expect(createAlertSilence).toHaveBeenLastCalledWith(expect.objectContaining({ until: '2026-10-10T00:00:00.000Z' }))

    ;(vm as any).silenceDuration = 'other'
    await vm.silenceAlert()
    expect(createAlertSilence).toHaveBeenLastCalledWith(expect.objectContaining({ until: '2026-10-03T01:00:00.000Z' }))

    createAlertSilence.mockClear()
    vm.selected = null
    await vm.silenceAlert()
    expect(createAlertSilence).not.toHaveBeenCalled()

    vm.selected = selected
    let rejectSilence!: (error: unknown) => void
    createAlertSilence.mockReturnValueOnce(new Promise((_, reject) => { rejectSilence = reject }))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const first = vm.silenceAlert()
    await vm.silenceAlert()
    expect(createAlertSilence).toHaveBeenCalledOnce()
    rejectSilence({ response: { data: { detail: 'silence denied' } } })
    await first
    expect(showError).toHaveBeenLastCalledWith('silence denied')
    expect((vm as any).detailActionLoading).toBe(false)
    consoleError.mockRestore()
  })

  it('manual resolve updates the event, refreshes detail and pages, and resists duplicates', async () => {
    const { vm } = mountCard()
    await flushPromises()
    const selected = row()
    const resolved = row({ status: 'manual_resolved' })
    getAlertEvent.mockResolvedValue(resolved)
    updateAlertEventStatus.mockResolvedValue(resolved)
    listAlertEvents.mockResolvedValue([resolved])
    vm.showDetail = true
    vm.selected = selected
    listAlertEvents.mockClear()
    getAlertEvent.mockClear()

    let resolveStatus!: (value: unknown) => void
    updateAlertEventStatus.mockReturnValueOnce(new Promise(resolve => { resolveStatus = resolve }))
    const first = vm.manualResolve()
    await vm.manualResolve()
    expect(updateAlertEventStatus).toHaveBeenCalledOnce()
    resolveStatus(resolved)
    await first
    await flushPromises()

    expect(updateAlertEventStatus).toHaveBeenCalledWith(7, 'manual_resolved')
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.alertEvents.detail.manualResolvedSuccess')
    expect(getAlertEvent).toHaveBeenCalledWith(7)
    expect(vm.selected).toEqual(resolved)
    expect(listAlertEvents).toHaveBeenCalledTimes(2)
    expect((vm as any).detailActionLoading).toBe(false)
  })

  it('keeps the selected event when manual resolve fails', async () => {
    const { vm } = mountCard()
    await flushPromises()
    const selected = row()
    vm.showDetail = true
    vm.selected = selected
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    updateAlertEventStatus.mockRejectedValueOnce({ response: { data: { detail: 'resolve denied' } } })
    getAlertEvent.mockClear()
    listAlertEvents.mockClear()

    await vm.manualResolve()

    expect(showSuccess).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('resolve denied')
    expect(vm.selected).toEqual(selected)
    expect(getAlertEvent).not.toHaveBeenCalled()
    expect(listAlertEvents).not.toHaveBeenCalled()
    expect((vm as any).detailActionLoading).toBe(false)
    consoleError.mockRestore()
  })

  it('renders resolved, manual and firing durations and dimension summaries', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-03T01:05:00Z'))
    listAlertEvents.mockResolvedValueOnce([
      row({ id: 1, status: 'resolved', resolved_at: '2026-10-03T00:00:30Z' }),
      row({ id: 2, status: 'manual_resolved', resolved_at: '2026-10-03T00:02:00Z' }),
      row({ id: 3, fired_at: 'invalid', resolved_at: null }),
      row({ id: 4, dimensions: { platform: 7, group_id: 0, region: true } }),
      row({ id: 5, dimensions: undefined }),
    ])
    const { wrapper } = mountCard()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('admin.ops.alertEvents.status.resolved 30s')
    expect(text).toContain('admin.ops.alertEvents.status.manualResolved 2m')
    expect(text).toContain('admin.ops.alertEvents.status.firing 1h')
    expect(text).toContain('platform=7 group_id=0 region=true')
    expect(text).toContain('#3')
  })

  it('loads history when the detail range changes and reports history failures quietly', async () => {
    const { vm } = mountCard()
    await flushPromises()
    const selected = row()
    getAlertEvent.mockResolvedValue(selected)
    listAlertEvents.mockResolvedValue([selected])
    await vm.openDetail(selected)
    listAlertEvents.mockClear()
    ;(vm as any).historyRange = '30d'
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '30d', limit: 20 }))

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    listAlertEvents.mockRejectedValueOnce(new Error('history failed'))
    await (vm as any).loadHistory()
    expect((vm as any).history).toEqual([])
    expect((vm as any).historyLoading).toBe(false)
    consoleError.mockRestore()
  })

  it('uses fallback error messages when first page loading fails and resets on filter changes', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    listAlertEvents.mockRejectedValueOnce(new Error('network'))
    const { wrapper, vm } = mountCard()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.ops.alertEvents.loadFailed')
    expect(vm.events).toEqual([])
    expect(vm.hasMore).toBe(false)

    listAlertEvents.mockResolvedValueOnce([])
    wrapper.findAllComponents({ name: 'Select' })[0].vm.$emit('change', '1h')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '1h' }))
    consoleError.mockRestore()
  })
})
