import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

const mediaState = vi.hoisted(() => ({ desktop: true }))
vi.mock('@vueuse/core', async () => {
  const { ref } = await import('vue')
  return { useMediaQuery: () => ref(mediaState.desktop) }
})
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
enableAutoUnmount(afterEach)

import OpsAlertEventsCard from '../OpsAlertEventsCard.vue'
const { listAlertEvents, getAlertEvent, createAlertSilence, updateAlertEventStatus, showError, showSuccess } = vi.hoisted(() => ({
  listAlertEvents: vi.fn(),
  getAlertEvent: vi.fn(),
  createAlertSilence: vi.fn(),
  updateAlertEventStatus: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ opsAPI: { listAlertEvents, getAlertEvent, createAlertSilence, updateAlertEventStatus } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))

const stubs = {
  BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /></div>' },
  Select: {
    props: ['modelValue', 'options'],
    emits: ['change'],
    template: '<select class="select-stub" :value="modelValue" @change="$emit(\'change\', $event.target.value)"><option v-for="option in options" :key="String(option.value)" :value="option.value">{{ option.label }}</option></select>',
  },
  Icon: true,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const baseRow = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  rule_id: 10,
  severity: 'P0',
  status: 'firing',
  title: 'High CPU',
  description: 'CPU is hot',
  fired_at: '2026-12-18T00:00:00Z',
  created_at: '2026-12-18T00:00:00Z',
  email_sent: true,
  dimensions: { platform: 'openai', group_id: 11, region: 'us' },
  metric_value: 12.345,
  threshold_value: 9.876,
  ...overrides,
})

async function mountCard(desktop = true) {
  mediaState.desktop = desktop
  const wrapper = mount(OpsAlertEventsCard, { global: { stubs } })
  await flushPromises()
  return wrapper
}

type View = Record<string, any>

describe('OpsAlertEventsCard rendered interactions', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    listAlertEvents.mockResolvedValue([baseRow()])
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('renders desktop rows with severity, status, email and dimension summaries and rebuilds queries from filters', async () => {
    listAlertEvents.mockResolvedValueOnce([
      baseRow(),
      baseRow({
        id: 2, rule_id: 11, severity: 'warning', status: 'manual_resolved', title: '', description: '', email_sent: false,
        fired_at: '', created_at: '2026-12-18T01:00:00Z', dimensions: { platform: false, group_id: '', region: '', extra: { nested: true } },
        resolved_at: '2026-12-18T02:00:00Z',
      }),
      baseRow({
        id: 3, rule_id: 12, severity: 'info', status: 'resolved', title: undefined, email_sent: false,
        fired_at: 'not-a-date', created_at: 'not-a-date', dimensions: { platform: 7, group_id: 0, region: null },
      }),
      baseRow({ id: 4, rule_id: 13, severity: 'p3', status: '', fired_at: '2026-12-18T00:00:00Z' }),
      baseRow({ id: 5, rule_id: 14, severity: 'critical', status: undefined, dimensions: {} }),
      baseRow({ id: 6, rule_id: 15, severity: undefined, status: 'weird', title: 'Sixth' }),
    ])
    listAlertEvents.mockResolvedValue([])
    const wrapper = await mountCard(true)
    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(6)
    const text = wrapper.text()
    expect(text).toContain('High CPU')
    expect(text).toContain('CPU is hot')
    expect(text).toContain('admin.ops.alertEvents.table.emailSent')
    expect(text).toContain('admin.ops.alertEvents.table.emailIgnored')
    expect(text).toContain('admin.ops.alertEvents.status.manualResolved')
    expect(text).toContain('admin.ops.alertEvents.status.resolved')
    expect(text).toContain('platform=openai group_id=11 region=us')
    expect(text).toContain('platform=false')
    expect(text).toContain('platform=7 group_id=0')
    expect(text).toContain('WEIRD')
    expect(rows[1].text()).toContain('admin.ops.alertEvents.status.manualResolved')
    expect(rows[2].text()).toContain('-')
    expect(rows[5].findAll('span')[0].classes()).toEqual(expect.arrayContaining(['surface-muted']))
    expect(wrapper.text()).not.toContain('admin.ops.alertEvents.loading')

    const selects = wrapper.findAll('select.select-stub')
    expect(selects).toHaveLength(4)
    await selects[0].setValue('1h')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '1h', limit: 10 }))
    await selects[1].setValue('P1')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '1h', severity: 'P1' }))
    await selects[2].setValue('resolved')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'resolved' }))
    await selects[3].setValue('true')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ email_sent: true }))
    await selects[3].setValue('false')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ email_sent: false }))
    await wrapper.findAll('button').find((button) => button.text() === 'common.refresh')!.trigger('click')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenCalledWith(expect.objectContaining({ email_sent: false }))
  })

  it('renders mobile cards, opens detail from a card, and shows empty and loading-more states', async () => {
    listAlertEvents.mockResolvedValueOnce([
      baseRow({ id: 1, email_sent: true }),
      baseRow({ id: 2, title: '', description: '', email_sent: false, dimensions: {} }),
      ...Array.from({ length: 8 }, (_, i) => baseRow({ id: i + 3 })),
    ])
    const detail = baseRow({ id: 1, severity: 'P0', description: 'Detail description', resolved_at: '2026-12-18T03:30:00Z' })
    getAlertEvent.mockResolvedValue(detail)
    const wrapper = await mountCard(false)
    expect(wrapper.find('table').exists()).toBe(false)
    const cards = wrapper.findAll('.cursor-pointer')
    expect(cards).toHaveLength(10)
    expect(cards[0].text()).toContain('High CPU')
    expect(cards[0].text()).toContain('CPU is hot')
    expect(cards[1].text()).toContain('#10')
    expect(cards[1].find('.line-clamp-2').exists()).toBe(false)

    const nextPage = deferred<ReturnType<typeof baseRow>[]>()
    listAlertEvents.mockResolvedValueOnce([])
    await cards[0].trigger('click')
    await flushPromises()
    expect(getAlertEvent).toHaveBeenCalledWith(1)
    expect(listAlertEvents).toHaveBeenCalledWith(expect.objectContaining({ limit: 20, time_range: '7d', platform: 'openai', group_id: 11 }))
    const dialogText = wrapper.text()
    expect(dialogText).toContain('Detail description')
    expect(dialogText).toContain('platform=openai')
    expect(dialogText).toContain('group_id=11')
    expect(dialogText).toContain('region=us')

    listAlertEvents.mockReturnValueOnce(nextPage.promise)
    const scroll = wrapper.get('.record-table-scroll')
    Object.defineProperties(scroll.element, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1000 },
      scrollTop: { configurable: true, value: 500 },
    })
    await scroll.trigger('scroll')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenCalledWith(expect.objectContaining({
      before_id: 10, before_fired_at: '2026-12-18T00:00:00Z',
    }))
    expect(wrapper.text()).toContain('admin.ops.alertEvents.loading')
    nextPage.resolve([baseRow({ id: 11 })])
    await flushPromises()
    expect(wrapper.findAll('.cursor-pointer')).toHaveLength(11)
    expect(wrapper.text()).toContain('-')

    Object.defineProperty(scroll.element, 'scrollTop', { configurable: true, value: 0 })
    await scroll.trigger('scroll')
    expect(listAlertEvents).toHaveBeenCalledTimes(3)
  })

  it('renders detail branches, filters history rows, reloads history range and shows history loading and empty states', async () => {
    listAlertEvents.mockResolvedValueOnce([baseRow()])
    const detail = baseRow({
      id: 1, severity: 'warning', status: 'firing', title: '', description: '', resolved_at: '',
      dimensions: { platform: 'openai', group_id: 11, region: 5 }, metric_value: undefined,
    })
    getAlertEvent.mockResolvedValueOnce(detail)
    const pendingHistory = deferred<ReturnType<typeof baseRow>[]>()
    listAlertEvents.mockReturnValueOnce(pendingHistory.promise)
    const wrapper = await mountCard(true)
    await wrapper.findAll('tbody tr')[0].trigger('click')
    await flushPromises()
    const detailText = wrapper.text()
    expect(detailText).toContain('admin.ops.alertEvents.detail.historyLoading')
    expect(detailText).toContain('-')
    expect(wrapper.text()).toContain('platform=openai')
    expect(wrapper.text()).toContain('region=5')

    pendingHistory.resolve([
      baseRow({ id: 20, rule_id: 10, dimensions: { platform: 'openai', group_id: 11, region: 'us' } }),
      baseRow({ id: 21, rule_id: 10, dimensions: { platform: 'other', group_id: 11, region: 'us' } }),
      baseRow({ id: 22, rule_id: 10, dimensions: { platform: 'openai', group_id: 12, region: 'us' } }),
      baseRow({ id: 23, rule_id: 99, dimensions: { platform: 'openai', group_id: 11, region: 'us' } }),
      baseRow({ id: 24, rule_id: 10, dimensions: { platform: 'openai', group_id: 11, region: 'us' }, metric_value: 'n/a', threshold_value: null }),
    ])
    await flushPromises()
    const historyRows = wrapper.findAll('table.record-table-compact tbody tr')
    expect(historyRows).toHaveLength(2)
    expect(historyRows[0].text()).toContain('12.35 / 9.88')
    expect(historyRows[1].text()).toContain('-')

    const historySelect = wrapper.findAll('select.select-stub').at(-1)!
    listAlertEvents.mockReturnValueOnce(deferred<ReturnType<typeof baseRow>[]>().promise)
    await historySelect.setValue('30d')
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '30d', limit: 20 }))
    expect(wrapper.text()).toContain('admin.ops.alertEvents.detail.historyLoading')

    const pendingEmpty = deferred<ReturnType<typeof baseRow>[]>()
    listAlertEvents.mockReturnValueOnce(pendingEmpty.promise)
    const historySelectAgain = wrapper.findAll('select.select-stub').at(-1)!
    await historySelectAgain.setValue('7d')
    pendingEmpty.resolve([])
    await flushPromises()
    expect(wrapper.text()).toContain('admin.ops.alertEvents.detail.historyEmpty')

    listAlertEvents.mockResolvedValueOnce([])
    await wrapper.findAll('select.select-stub').at(-1)!.setValue('30d')
    await flushPromises()
    const vm = wrapper.vm as View
    const secondRow = { ...baseRow(), id: 2, dimensions: { platform: '', group_id: '11' } }
    getAlertEvent.mockResolvedValueOnce(secondRow)
    listAlertEvents.mockResolvedValueOnce([])
    await vm.openDetail(secondRow)
    await flushPromises()
    expect(listAlertEvents).toHaveBeenLastCalledWith(expect.objectContaining({ platform: undefined, group_id: undefined }))

    vm.closeDetail()
    await nextTick()
    expect(wrapper.text()).not.toContain('Detail description')
    expect(wrapper.text()).toContain('admin.ops.alertEvents.table.time')
    vm.selected = null
    vm.showDetail = true
    await nextTick()
    expect(wrapper.text()).toContain('admin.ops.alertEvents.detail.empty')
  })

  it('drives silence and manual resolve actions from the detail dialog', async () => {
    expectConsoleDiagnostic('error', '[OpsAlertEventsCard] Failed to silence alert')
    expectConsoleDiagnostic('error', '[OpsAlertEventsCard] Failed to resolve alert')
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T00:00:00Z'))
    listAlertEvents.mockResolvedValueOnce([baseRow()])
    getAlertEvent.mockResolvedValueOnce(baseRow({ dimensions: { platform: 'openai', group_id: 11, region: 42 } }))
    listAlertEvents.mockResolvedValueOnce([])
    createAlertSilence.mockResolvedValueOnce({})
    const wrapper = await mountCard(true)
    await wrapper.findAll('tbody tr')[0].trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('CPU is hot')

    const selects = wrapper.findAll('select.select-stub')
    const silenceSelect = selects[4]
    await silenceSelect.setValue('24h')
    await wrapper.findAll('button').find((button) => button.text() === 'common.apply')!.trigger('click')
    await flushPromises()
    expect(createAlertSilence).toHaveBeenCalledWith({
      rule_id: 10,
      platform: 'openai',
      group_id: 11,
      region: '42',
      until: '2026-12-19T00:00:00.000Z',
      reason: 'silence from UI (24h)',
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.alertEvents.detail.silenceSuccess')

    updateAlertEventStatus.mockResolvedValueOnce({})
    getAlertEvent.mockResolvedValueOnce({ ...baseRow(), status: 'manual_resolved' })
    listAlertEvents.mockResolvedValue([])
    await wrapper.findAll('button').find((button) => button.text() === 'admin.ops.alertEvents.detail.manualResolve')!.trigger('click')
    await flushPromises()
    expect(updateAlertEventStatus).toHaveBeenCalledWith(1, 'manual_resolved')
    expect(showSuccess).toHaveBeenCalledWith('admin.ops.alertEvents.detail.manualResolvedSuccess')
    expect(wrapper.text()).toContain('admin.ops.alertEvents.status.manualResolved')

    createAlertSilence.mockRejectedValueOnce({ response: { data: { detail: 'silence denied' } } })
    await wrapper.findAll('button').find((button) => button.text() === 'common.apply')!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('silence denied')
    updateAlertEventStatus.mockRejectedValueOnce({})
    await wrapper.findAll('button').find((button) => button.text() === 'admin.ops.alertEvents.detail.manualResolve')!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.ops.alertEvents.detail.manualResolvedFailed')

    const vm = wrapper.vm as View
    vm.selected = null
    await vm.silenceAlert()
    await vm.manualResolve()
    await vm.loadHistory()
    expect(vm.history).toEqual([])
    expect(vm.historyLoading).toBe(false)
    vi.useRealTimers()
  })

  it('exposes deterministic formatting helpers for severity, status, dimensions and durations', async () => {
    const wrapper = await mountCard(true)
    const vm = wrapper.vm as View
    expect(vm.getDimensionString(null, 'platform')).toBe('')
    expect(vm.getDimensionString({ dimensions: { a: 'text', b: 3, c: false, d: { x: 1 } } }, 'a')).toBe('text')
    expect(vm.getDimensionString({ dimensions: { b: 3 } }, 'b')).toBe('3')
    expect(vm.getDimensionString({ dimensions: { c: false } }, 'c')).toBe('false')
    expect(vm.getDimensionString({ dimensions: { d: { x: 1 } } }, 'd')).toBe('')

    expect(vm.formatDurationMs(-10)).toBe('0s')
    expect(vm.formatDurationMs(59_999)).toBe('59s')
    expect(vm.formatDurationMs(60_000)).toBe('1m')
    expect(vm.formatDurationMs(3_600_000)).toBe('1h')
    expect(vm.formatDurationMs(86_400_000 * 2)).toBe('2d')

    expect(vm.formatDurationLabel({ fired_at: 'bad', created_at: '' })).toBe('-')
    expect(vm.formatDurationLabel({ fired_at: '2026-12-18T00:00:00Z', status: 'firing' })).toContain('firing')
    expect(vm.formatDurationLabel({ fired_at: '2026-12-18T00:00:00Z', resolved_at: 'bad', status: 'firing' })).toContain('firing')
    expect(vm.formatDurationLabel({ fired_at: '2026-12-18T00:00:00Z', resolved_at: '2026-12-18T01:02:03Z', status: 'resolved' })).toContain('resolved')
    expect(vm.formatDurationLabel({ fired_at: '2026-12-18T00:00:00Z', resolved_at: '2026-12-18T01:02:03Z', status: 'manual_resolved' })).toContain('manualResolved')

    expect(vm.formatDimensionsSummary({ dimensions: {} })).toBe('-')
    expect(vm.formatDimensionsSummary({ dimensions: { group_id: '', flag: true } })).toBe('-')
    expect(vm.formatDimensionsSummary({ dimensions: { group_id: '7', platform: 9 } })).toBe('platform=9 group_id=7')
    expect(vm.formatDimensionsSummary({ dimensions: { platform: false, group_id: '7', region: 0 } })).toBe('platform=false group_id=7 region=0')

    expect(vm.severityBadgeClass('P0')).toContain('red')
    expect(vm.severityBadgeClass('warning')).toContain('amber')
    expect(vm.severityBadgeClass('info')).toContain('blue')
    expect(vm.severityBadgeClass('p3')).toContain('surface-muted')
    expect(vm.severityBadgeClass(undefined)).toContain('surface-muted')
    expect(vm.statusBadgeClass('firing')).toContain('red')
    expect(vm.statusBadgeClass('resolved')).toContain('green')
    expect(vm.statusBadgeClass('manual_resolved')).toContain('slate')
    expect(vm.statusBadgeClass(undefined)).toContain('ring-gray')
    expect(vm.formatStatusLabel('')).toBe('-')
    expect(vm.formatStatusLabel('firing')).toBe('admin.ops.alertEvents.status.firing')
    expect(vm.formatStatusLabel('resolved')).toBe('admin.ops.alertEvents.status.resolved')
    expect(vm.formatStatusLabel('manual_resolved')).toBe('admin.ops.alertEvents.status.manualResolved')
    expect(vm.formatStatusLabel('paused')).toBe('PAUSED')
  })

  it('handles load-more guards, empty pages, scroll boundaries and quiet history failures', async () => {
    expectConsoleDiagnostic('error', '[OpsAlertEventsCard] Failed to load more alert events')
    expectConsoleDiagnostic('error', '[OpsAlertEventsCard] Failed to load alert history')
    expectConsoleDiagnostic('error', '[OpsAlertEventsCard] Failed to load alert events')
    listAlertEvents.mockResolvedValueOnce([baseRow()])
    const wrapper = await mountCard(true)
    const vm = wrapper.vm as View

    vm.hasMore = false
    listAlertEvents.mockClear()
    await vm.loadMore()
    expect(listAlertEvents).not.toHaveBeenCalled()

    vm.events = []
    vm.hasMore = true
    await vm.loadMore()
    expect(listAlertEvents).not.toHaveBeenCalled()

    vm.onScroll({ target: null })
    vm.onScroll({ target: { scrollTop: 0, clientHeight: 100, scrollHeight: 1000 } })
    expect(listAlertEvents).not.toHaveBeenCalled()

    vm.events = [baseRow()]
    vm.loadingMore = true
    await vm.loadMore()
    expect(listAlertEvents).not.toHaveBeenCalled()
    vm.loadingMore = false
    vm.loading = true
    await vm.loadMore()
    expect(listAlertEvents).not.toHaveBeenCalled()
    vm.loading = false

    listAlertEvents.mockResolvedValueOnce([])
    await vm.loadMore()
    expect(vm.hasMore).toBe(false)
    expect(vm.loadingMore).toBe(false)

    vm.events = [baseRow()]
    vm.hasMore = true
    listAlertEvents.mockRejectedValueOnce(new Error('load more failed'))
    await vm.loadMore()
    expect(vm.hasMore).toBe(false)
    expect(vm.loadingMore).toBe(false)

    getAlertEvent.mockResolvedValueOnce(baseRow())
    listAlertEvents.mockRejectedValueOnce(new Error('history failed'))
    await vm.openDetail(baseRow())
    expect(vm.history).toEqual([])
    expect(vm.historyLoading).toBe(false)

    listAlertEvents.mockResolvedValueOnce([baseRow({ status: 'resolved', resolved_at: '2026-12-18T01:00:00Z' })])
    await vm.loadFirstPage()
    expect(vm.events[0].status).toBe('resolved')

    listAlertEvents.mockRejectedValueOnce({})
    await vm.loadFirstPage()
    expect(showError).toHaveBeenLastCalledWith('admin.ops.alertEvents.loadFailed')
    expect(vm.events).toEqual([])
    expect(vm.hasMore).toBe(false)
  })
})
