import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import ModelPlazaView from '../ModelPlazaView.vue'
import type { ModelPlazaResponse } from '@/api/modelPlaza'

const state = vi.hoisted(() => ({
  query: {} as Record<string, unknown>,
  authenticated: false,
  layout: 'cards',
  fetchPublicSettings: vi.fn(),
  getModelPlaza: vi.fn(),
  localeRefresh: undefined as (() => void | Promise<unknown>) | undefined,
}))

vi.mock('vue-router', () => ({ useRoute: () => state }))
vi.mock('@/composables/useProductAppearance', () => ({ useProductAppearance: vi.fn() }))
vi.mock('@/utils/localeRefresh', () => ({
  useLocaleRefresh: (refresh: () => void | Promise<unknown>) => { state.localeRefresh = refresh },
}))
vi.mock('@/api/modelPlaza', () => ({ getModelPlaza: state.getModelPlaza }))
vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ modelPlazaLayout: state.layout, fetchPublicSettings: state.fetchPublicSettings }),
}))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ isAuthenticated: state.authenticated }) }))

const contentStub = {
  props: { response: Object, loading: Boolean, error: Boolean, layout: String, embedded: Boolean },
  template: '<div class="plaza-content" />',
}

function mountView() {
  return shallowMount(ModelPlazaView, {
    global: {
      stubs: {
        AppLayout: { name: 'AppLayout', props: ['appearance'], template: '<main><slot /></main>' },
        PlazaNavBar: { name: 'PlazaNavBar', template: '<nav />' },
        ModelPlazaContent: contentStub,
      },
    },
  })
}

function response(description: string): ModelPlazaResponse {
  return { description, groups: [] }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('ModelPlazaView', () => {
  beforeEach(() => {
    state.query = {}
    state.authenticated = false
    state.layout = 'cards'
    state.localeRefresh = undefined
    state.fetchPublicSettings.mockReset().mockResolvedValue(undefined)
    state.getModelPlaza.mockReset()
  })

  it('loads public settings and renders the anonymous standalone plaza', async () => {
    state.getModelPlaza.mockResolvedValue(response('public'))
    const wrapper = mountView()
    await flushPromises()

    expect(state.fetchPublicSettings).toHaveBeenCalledOnce()
    expect(state.getModelPlaza).toHaveBeenCalledOnce()
    expect(wrapper.findComponent({ name: 'PlazaNavBar' }).exists()).toBe(true)
    expect(wrapper.findComponent(contentStub).props()).toMatchObject({
      response: response('public'), loading: false, error: false, layout: 'cards', embedded: false,
    })
  })

  it('uses the authenticated embedded shell only for embedded=1', async () => {
    state.query = { embedded: '1' }
    state.authenticated = true
    state.getModelPlaza.mockResolvedValue(response('embedded'))
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.findComponent({ name: 'AppLayout' }).props('appearance')).toBe('user')
    expect(wrapper.findComponent({ name: 'PlazaNavBar' }).exists()).toBe(false)
    expect(wrapper.findComponent(contentStub).props('embedded')).toBe(true)
  })

  it('does not trust embedded=1 for an anonymous forwarded link', async () => {
    state.query = { embedded: '1' }
    state.getModelPlaza.mockResolvedValue(response('anonymous'))
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.findComponent({ name: 'AppLayout' }).exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'PlazaNavBar' }).exists()).toBe(true)
    expect(wrapper.findComponent(contentStub).props('embedded')).toBe(false)
  })

  it('shows failure and clears it when a locale refresh succeeds', async () => {
    state.getModelPlaza.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response('recovered'))
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.findComponent(contentStub).props()).toMatchObject({ loading: false, error: true })

    void state.localeRefresh?.()
    await flushPromises()
    expect(wrapper.findComponent(contentStub).props()).toMatchObject({
      response: response('recovered'), loading: false, error: false,
    })
  })

  it('ignores a stale success after a newer locale refresh', async () => {
    const first = deferred<ModelPlazaResponse>()
    const second = deferred<ModelPlazaResponse>()
    state.getModelPlaza.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const wrapper = mountView()
    void state.localeRefresh?.()

    second.resolve(response('new'))
    await flushPromises()
    first.resolve(response('old'))
    await flushPromises()

    expect(wrapper.findComponent(contentStub).props('response')).toEqual(response('new'))
  })

  it('ignores a stale failure without replacing the newest data or loading state', async () => {
    const first = deferred<ModelPlazaResponse>()
    const second = deferred<ModelPlazaResponse>()
    state.getModelPlaza.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const wrapper = mountView()
    void state.localeRefresh?.()

    second.resolve(response('new'))
    await flushPromises()
    first.reject(new Error('stale'))
    await flushPromises()

    expect(wrapper.findComponent(contentStub).props()).toMatchObject({
      response: response('new'), loading: false, error: false,
    })
  })
})
