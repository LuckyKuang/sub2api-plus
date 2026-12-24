import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import NotFoundView from '../NotFoundView.vue'

const back = vi.hoisted(() => vi.fn())
const productAppearance = vi.hoisted(() => vi.fn())

vi.mock('vue-router', () => ({ useRouter: () => ({ back }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/composables/useProductAppearance', () => ({ useProductAppearance: productAppearance }))

describe('NotFoundView', () => {
  it('renders the localized 404 recovery actions and navigates back without a forward push', async () => {
    back.mockClear()
    productAppearance.mockClear()
    const wrapper = mount(NotFoundView, {
      global: {
        stubs: {
          Icon: true,
          RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        },
      },
    })

    expect(productAppearance).toHaveBeenCalledOnce()
    expect(wrapper.get('h1').text()).toBe('errors.pageNotFound')
    expect(wrapper.text()).toContain('404')
    expect(wrapper.text()).toContain('errors.pageNotFoundDescription')
    expect(wrapper.get('a').attributes('href')).toBe('/home')
    expect(wrapper.get('a').text()).toBe('errors.backToHome')

    await wrapper.get('button').trigger('click')
    expect(back).toHaveBeenCalledOnce()
  })
})
