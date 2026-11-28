import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

import EventWorkspace from '../components/EventWorkspace.vue'
import { emptyEventFilters } from '../viewModel'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      locale: { value: 'en' },
      t: (key: string) => key,
    }),
  }
})

describe('EventWorkspace filters', () => {
  it('collapses 8 advanced filters by default, tracks active count when collapsed, and resets all filters', async () => {
    const wrapper = mount(EventWorkspace, {
      attachTo: document.body,
      props: {
        events: [],
        total: 0,
        page: 1,
        pageSize: 20,
        filters: emptyEventFilters(),
        selectedIds: [],
        loading: false,
        error: '',
      },
      global: {
        stubs: {
          Select: { props: ['modelValue', 'options'], template: '<div />' },
          DateTimePicker: {
            props: ['modelValue'],
            emits: ['update:modelValue', 'change'],
            template: '<input class="dt-stub" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
          },
          Pagination: true,
        },
      },
    })

    const primary = wrapper.get('[data-testid="event-primary-filters"]')
    const advanced = wrapper.get('[data-testid="event-advanced-panel"]')
    expect(primary.findAll('.filter-field')).toHaveLength(4)
    expect(advanced.findAll('.filter-field')).toHaveLength(8)
    expect(advanced.isVisible()).toBe(false)
    expect(wrapper.find('[data-testid="event-advanced-count"]').exists()).toBe(false)

    await wrapper.get('[data-testid="event-advanced-toggle"]').trigger('click')
    expect(advanced.isVisible()).toBe(true)

    await advanced.get('input[aria-label="admin.promptAudit.events.endpoint"]').setValue('/v1/responses')
    await advanced.get('input[aria-label="admin.promptAudit.events.requestId"]').setValue('req-99')

    await wrapper.get('[data-testid="event-advanced-toggle"]').trigger('click')
    expect(advanced.isVisible()).toBe(false)
    expect(wrapper.get('[data-testid="event-advanced-count"]').text()).toBe('2')

    await wrapper.get('[data-test="event-reset"]').trigger('click')
    expect(wrapper.find('[data-testid="event-advanced-count"]').exists()).toBe(false)
    const searchEmits = wrapper.emitted('search')
    expect(searchEmits?.[searchEmits.length - 1]?.[0]).toEqual(emptyEventFilters())
    wrapper.unmount()
  })
})
