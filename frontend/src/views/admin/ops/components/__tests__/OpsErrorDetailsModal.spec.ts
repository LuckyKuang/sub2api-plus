import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'

import OpsErrorDetailsModal from '../OpsErrorDetailsModal.vue'

const { listRequestErrors, listUpstreamErrors } = vi.hoisted(() => ({
  listRequestErrors: vi.fn(),
  listUpstreamErrors: vi.fn()
}))

vi.mock('@/api/admin/ops', () => {
  const opsAPI = {
    listRequestErrors,
    listUpstreamErrors
  }
  return { opsAPI, default: opsAPI }
})

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key
    })
  }
})

const SelectStub = defineComponent({
  name: 'SelectStub',
  props: {
    modelValue: { type: [String, Number, null], default: null },
    options: { type: Array, default: () => [] }
  },
  emits: ['update:modelValue'],
  template: '<div class="select-stub" />'
})

const OpsErrorLogTableStub = defineComponent({
  name: 'OpsErrorLogTable',
  props: {
    rows: { type: Array, default: () => [] },
    total: { type: Number, default: 0 },
    loading: Boolean,
    page: { type: Number, default: 1 },
    pageSize: { type: Number, default: 10 },
    summaryFirst: Boolean
  },
  emits: ['openErrorDetail', 'sort', 'update:page', 'update:pageSize'],
  template: `
    <div data-test="error-table">
      <span data-test="rows">{{ rows.length }}</span>
      <span data-test="total">{{ total }}</span>
      <button data-test="sort" @click="$emit('sort', 'duration_ms', 'asc')">sort</button>
      <button data-test="page" @click="$emit('update:page', 2)">page</button>
      <button data-test="page-size" @click="$emit('update:pageSize', 20)">size</button>
      <button data-test="open" @click="$emit('openErrorDetail', 99)">open</button>
    </div>
  `
})

const mountModal = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(OpsErrorDetailsModal, {
    props: {
      show: false,
      timeRange: '24h',
      errorType: 'request',
      ...props
    },
    global: {
      stubs: {
        BaseDialog: {
          name: 'BaseDialog',
          props: ['show', 'title', 'width'],
          emits: ['close'],
          template: '<div v-if="show"><slot /></div>'
        },
        Select: SelectStub,
        OpsErrorLogTable: OpsErrorLogTableStub
      }
    }
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

describe('OpsErrorDetailsModal', () => {
  beforeEach(() => {
    listRequestErrors.mockReset().mockResolvedValue({
      items: [{ id: 1 }],
      total: 1
    })
    listUpstreamErrors.mockReset().mockResolvedValue({
      items: [{ id: 2 }],
      total: 1
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('loads request errors with default filters and passes the results to the table', async () => {
    const wrapper = await mountModal({ platform: ' openai ', groupId: 7 })

    expect(listRequestErrors).toHaveBeenCalledWith({
      page: 1,
      page_size: 10,
      view: 'errors',
      sort_by: 'created_at',
      sort_order: 'desc',
      time_range: '24h',
      platform: 'openai',
      group_id: 7
    })
    expect(listUpstreamErrors).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test="rows"]').text()).toBe('1')
    expect(wrapper.get('[data-test="total"]').text()).toBe('1')
    expect(wrapper.getComponent(SelectStub).props('options')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: null }),
        expect.objectContaining({ value: 400 }),
        expect.objectContaining({ value: 'other' })
      ])
    )
  })

  it('loads upstream errors and resets the default phase to upstream', async () => {
    await mountModal({ errorType: 'upstream' })

    expect(listUpstreamErrors).toHaveBeenCalledWith(expect.objectContaining({
      phase: 'upstream',
      page: 1,
      page_size: 10
    }))
    expect(listRequestErrors).not.toHaveBeenCalled()
  })

  it('uses explicit custom bounds and never sends time_range=custom', async () => {
    await mountModal({
      timeRange: 'custom',
      customStartTime: '2026-01-01T00:00:00Z',
      customEndTime: '2026-01-02T00:00:00Z'
    })
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      start_time: '2026-01-01T00:00:00Z',
      end_time: '2026-01-02T00:00:00Z'
    }))
    expect(listRequestErrors.mock.lastCall[0]).not.toHaveProperty('time_range')

    listRequestErrors.mockClear()
    await mountModal({ timeRange: 'custom', customStartTime: '2026-01-01T00:00:00Z' })
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '1h' }))
  })

  it('maps status, phase, owner and view filters and trims numeric/search values', async () => {
    const wrapper = await mountModal({ errorType: 'request' })
    listRequestErrors.mockClear()
    const selects = wrapper.findAllComponents(SelectStub)
    await selects[0].vm.$emit('update:modelValue', 429)
    await flushPromises()
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ status_codes: '429' }))

    vi.useFakeTimers()
    await wrapper.get('input[type="text"]').setValue('  upstream timeout  ')
    await vi.advanceTimersByTimeAsync(350)
    await flushPromises()
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'upstream timeout', page: 1 }))
    vi.useRealTimers()
  })

  it('maps other status and owner/view filters to the request', async () => {
    const wrapper = await mountModal()
    listRequestErrors.mockClear()
    const selects = wrapper.findAllComponents(SelectStub)

    await selects[0].vm.$emit('update:modelValue', 'other')
    await flushPromises()
    await selects[1].vm.$emit('update:modelValue', ' auth ')
    await flushPromises()
    await selects[2].vm.$emit('update:modelValue', ' client ')
    await flushPromises()
    await selects[3].vm.$emit('update:modelValue', 'excluded')
    await flushPromises()

    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      status_codes_other: '1',
      phase: 'auth',
      error_owner: 'client',
      view: 'excluded',
      page: 1
    }))
  })

  it('debounces search input before refetching the first page', async () => {
    const wrapper = await mountModal()
    listRequestErrors.mockClear()
    vi.useFakeTimers()
    const input = wrapper.get('input[type="text"]')
    await input.setValue('  first  ')
    await vi.advanceTimersByTimeAsync(200)
    await input.setValue('  second  ')
    await vi.advanceTimersByTimeAsync(349)
    expect(listRequestErrors).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await flushPromises()
    expect(listRequestErrors).toHaveBeenCalledTimes(1)
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'second', page: 1 }))
  })

  it('refetches on sort and page changes without dropping filters', async () => {
    const wrapper = await mountModal({ platform: 'openai' })
    listRequestErrors.mockClear()

    await wrapper.get('[data-test="sort"]').trigger('click')
    await flushPromises()
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      sort_by: 'duration_ms',
      sort_order: 'asc',
      page: 1,
      platform: 'openai'
    }))

    await wrapper.get('[data-test="page"]').trigger('click')
    await flushPromises()
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))

    await wrapper.get('[data-test="page-size"]').trigger('click')
    await flushPromises()
    expect(listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, page_size: 20 }))
  })

  it('resets filters when reset is clicked and emits close from the dialog', async () => {
    const wrapper = await mountModal({ errorType: 'upstream' })
    listUpstreamErrors.mockClear()

    await wrapper.findAll('button').find(button => button.text() === 'common.reset')!.trigger('click')
    await flushPromises()

    expect(listUpstreamErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1,
      phase: 'upstream',
      view: 'errors'
    }))
    expect(listUpstreamErrors.mock.lastCall[0]).not.toHaveProperty('q')
    expect(listUpstreamErrors.mock.lastCall[0]).not.toHaveProperty('status_codes')

    wrapper.getComponent({ name: 'BaseDialog' }).vm.$emit('close')
    expect(wrapper.emitted('update:show')).toEqual([[false]])
  })

  it('clears results and reports no crash when loading fails', async () => {
    expectConsoleDiagnostic('error', '[OpsErrorDetailsModal] Failed to fetch error logs')
    listRequestErrors.mockRejectedValueOnce(new Error('backend unavailable'))
    const wrapper = await mountModal()
    const vm = wrapper.vm as any

    expect(vm.loading).toBe(false)
    expect(vm.rows).toEqual([])
    expect(vm.total).toBe(0)
  })

  it('does not reset or refetch on open when resuming existing state', async () => {
    const wrapper = await mountModal({ resumeState: true })
    expect(listRequestErrors).not.toHaveBeenCalled()
    await wrapper.setProps({ platform: 'anthropic' })
    await flushPromises()
    expect(listRequestErrors).toHaveBeenCalledWith(expect.objectContaining({ platform: 'anthropic' }))
  })

  it('forwards row detail selection to the parent', async () => {
    const wrapper = await mountModal()
    await wrapper.get('[data-test="open"]').trigger('click')
    expect(wrapper.emitted('openErrorDetail')).toEqual([[99]])
  })
})
