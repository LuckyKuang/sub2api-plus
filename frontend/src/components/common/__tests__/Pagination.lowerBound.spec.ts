import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import Pagination from '../Pagination.vue'
import en from '@/i18n/locales/en/dashboard'
import zh from '@/i18n/locales/zh/dashboard'

describe('Pagination with a lower bound from the server', () => {
  it.each([
    ['zh', '至少 21 条结果', '共 21 条结果', '下一页'],
    ['en', 'of at least 21 results', 'of 21 results', 'Next']
  ])('distinguishes exact and lookahead totals (%s)', async (locale, minimum, exact, next) => {
    const wrapper = mount(Pagination, {
      props: { page: 1, pageSize: 20, total: 21, totalIsLowerBound: true, showPageSizeSelector: false },
      global: {
        plugins: [createI18n({ legacy: false, locale, messages: { en, zh } })],
        stubs: { Icon: true, Select: true }
      }
    })
    expect(wrapper.text()).toContain(minimum)
    await wrapper.get(`button[aria-label="${next}"]`).trigger('click')
    expect(wrapper.emitted('update:page')).toEqual([[2]])

    await wrapper.setProps({ totalIsLowerBound: false })
    expect(wrapper.text()).toContain(exact)
    expect(wrapper.text()).not.toContain(minimum)
  })
})
