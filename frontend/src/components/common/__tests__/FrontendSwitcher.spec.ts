import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import FrontendSwitcher from '../FrontendSwitcher.vue'

const api = vi.hoisted(() => ({
  getFrontendSelection: vi.fn(),
  setFrontendPreference: vi.fn(),
  setFrontendDefault: vi.fn(),
}))
const i18n = vi.hoisted(() => ({ t: (key: string) => key }))
vi.mock('@/api/admin/system', () => api)
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => i18n }
})

const ConfirmDialogStub = defineComponent({
  props: ['show', 'title'],
  emits: ['confirm', 'cancel'],
  template: '<div v-if="show" role="dialog" :aria-label="title"><button @click="$emit(\'confirm\')">confirm</button><button @click="$emit(\'cancel\')">cancel</button></div>',
})

const selection = {
  default_frontend: 'vue' as const,
  override_frontend: '' as const,
  effective_frontend: 'vue' as const,
  available_frontends: ['vue', 'react'] as const,
}

const originalLocation = window.location
let reload: ReturnType<typeof vi.fn>

function mountSwitcher() {
  return mount(FrontendSwitcher, { global: { stubs: { ConfirmDialog: ConfirmDialogStub } } })
}

beforeEach(() => {
  vi.clearAllMocks()
  reload = vi.fn()
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, reload } })
  api.getFrontendSelection.mockResolvedValue(selection)
  api.setFrontendPreference.mockResolvedValue({ ...selection, override_frontend: 'react', effective_frontend: 'react' })
  api.setFrontendDefault.mockResolvedValue({ ...selection, default_frontend: 'react', override_frontend: 'vue', effective_frontend: 'vue' })
})

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
})

describe('FrontendSwitcher', () => {
  it('loads selection and reloads after a personal override is confirmed', async () => {
    const wrapper = mountSwitcher()
    await flushPromises()
    expect(wrapper.text()).toContain('version.frontend.title')
    const personal = wrapper.get('[role="group"][aria-label="version.frontend.personal"]')
    const reactButton = personal.findAll('button').find(button => button.text() === 'version.frontend.react')!
    await reactButton.trigger('click')
    await nextTick()
    expect(wrapper.get('[role="dialog"]').attributes('aria-label')).toBe('version.frontend.switchConfirmTitle')
    await wrapper.get('[role="dialog"]').findAll('button')[0].trigger('click')
    await flushPromises()
    expect(api.setFrontendPreference).toHaveBeenCalledWith('react')
    expect(reload).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('confirms global default changes without reloading an overridden browser', async () => {
    const wrapper = mountSwitcher()
    await flushPromises()
    const global = wrapper.get('[role="group"][aria-label="version.frontend.globalDefault"]')
    await global.findAll('button')[1].trigger('click')
    await nextTick()
    expect(wrapper.get('[role="dialog"]').attributes('aria-label')).toBe('version.frontend.globalConfirmTitle')
    await wrapper.get('[role="dialog"]').findAll('button')[0].trigger('click')
    await flushPromises()
    expect(api.setFrontendDefault).toHaveBeenCalledWith('react')
    expect(reload).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('keeps the current page and surfaces save failures', async () => {
    api.setFrontendPreference.mockRejectedValueOnce(new Error('save failed'))
    const wrapper = mountSwitcher()
    await flushPromises()
    const personal = wrapper.get('[role="group"][aria-label="version.frontend.personal"]')
    const reactButton = personal.findAll('button').find(button => button.text() === 'version.frontend.react')!
    await reactButton.trigger('click')
    await wrapper.get('[role="dialog"]').findAll('button')[0].trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('save failed')
    expect(reload).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('clears a personal override and reloads when the effective frontend changes', async () => {
    api.getFrontendSelection.mockResolvedValueOnce({ ...selection, override_frontend: 'react', effective_frontend: 'react' })
    api.setFrontendPreference.mockResolvedValueOnce(selection)
    const wrapper = mountSwitcher()
    await flushPromises()
    const personal = wrapper.get('[role="group"][aria-label="version.frontend.personal"]')
    await personal.findAll('button')[0].trigger('click')
    await wrapper.get('[role="dialog"]').findAll('button')[0].trigger('click')
    await flushPromises()
    expect(api.setFrontendPreference).toHaveBeenCalledWith('default')
    expect(reload).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('does not reload when clearing an override leaves the effective frontend unchanged', async () => {
    api.getFrontendSelection.mockResolvedValueOnce({ ...selection, default_frontend: 'react', override_frontend: 'react', effective_frontend: 'react' })
    api.setFrontendPreference.mockResolvedValueOnce({ ...selection, default_frontend: 'react', effective_frontend: 'react' })
    const wrapper = mountSwitcher()
    await flushPromises()
    const personal = wrapper.get('[role="group"][aria-label="version.frontend.personal"]')
    await personal.findAll('button')[0].trigger('click')
    await wrapper.get('[role="dialog"]').findAll('button')[0].trigger('click')
    await flushPromises()
    expect(api.setFrontendPreference).toHaveBeenCalledWith('default')
    expect(reload).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('reloads after a global default change only when it changes the effective frontend', async () => {
    api.setFrontendDefault.mockResolvedValueOnce({ ...selection, default_frontend: 'react', effective_frontend: 'react' })
    const wrapper = mountSwitcher()
    await flushPromises()
    const global = wrapper.get('[role="group"][aria-label="version.frontend.globalDefault"]')
    await global.findAll('button')[1].trigger('click')
    await wrapper.get('[role="dialog"]').findAll('button')[0].trigger('click')
    await flushPromises()
    expect(api.setFrontendDefault).toHaveBeenCalledWith('react')
    expect(reload).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('does not write or reload when the selected option is already active', async () => {
    const wrapper = mountSwitcher()
    await flushPromises()
    const personal = wrapper.get('[role="group"][aria-label="version.frontend.personal"]')
    const global = wrapper.get('[role="group"][aria-label="version.frontend.globalDefault"]')
    await personal.findAll('button')[0].trigger('click')
    await global.findAll('button')[0].trigger('click')
    expect(wrapper.findComponent(ConfirmDialogStub).props('show')).toBe(false)
    expect(api.setFrontendPreference).not.toHaveBeenCalled()
    expect(api.setFrontendDefault).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('surfaces selection load failures without exposing controls', async () => {
    api.getFrontendSelection.mockRejectedValueOnce(new Error('load failed'))
    const wrapper = mountSwitcher()
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('load failed')
    expect(wrapper.findAll('[role="group"]')).toHaveLength(0)
    wrapper.unmount()
  })
})
