import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import CustomPageView from '../CustomPageView.vue'

const state = vi.hoisted(() => ({
  route: { params: { id: 'guide' } },
  appStore: {
    publicSettingsLoaded: true,
    cachedPublicSettings: { custom_menu_items: [] as Array<Record<string, unknown>> },
    fetchPublicSettings: vi.fn().mockResolvedValue(undefined),
  },
  authStore: { isAdmin: false, user: { id: 7 }, token: 'test-token' },
  adminSettingsStore: { customMenuItems: [] as Array<Record<string, unknown>> },
  portal: { mode: 'user', ref: null as { value: string } | null },
  fetchPage: vi.fn(),
}))

vi.mock('vue-router', () => ({ useRoute: () => state.route }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }))
vi.mock('@/stores', () => ({
  useAppStore: () => state.appStore,
  useAuthStore: () => state.authStore,
  useAdminSettingsStore: () => state.adminSettingsStore,
}))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => state.authStore }))
vi.mock('@/stores/adminSettings', () => ({ useAdminSettingsStore: () => state.adminSettingsStore }))
vi.mock('@/composables/usePortalArea', async () => {
  const { ref } = await import('vue')
  const value = ref(state.portal.mode)
  state.portal.ref = value
  return { usePortalArea: () => state.portal.ref! }
})
vi.mock('@/api/client', () => ({ buildApiUrl: (path: string) => `/api/v1${path}` }))
vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))

enableAutoUnmount(afterEach)

function markdownResponse(markdown: string) {
  return { ok: true, text: async () => markdown } as Response
}

function mountPage() {
  return mount(CustomPageView, { global: { stubs: { Icon: true } } })
}

beforeEach(() => {
  state.route.params.id = 'guide'
  state.appStore.publicSettingsLoaded = true
  state.appStore.fetchPublicSettings.mockReset().mockResolvedValue(undefined)
  state.appStore.cachedPublicSettings = {
    custom_menu_items: [{ id: 'guide', url: 'md:guide' }],
  }
  state.authStore.token = 'test-token'
  state.adminSettingsStore.customMenuItems = []
  state.portal.mode = 'user'
  if (state.portal.ref) state.portal.ref.value = 'user'
  state.fetchPage.mockReset()
  vi.stubGlobal('fetch', state.fetchPage)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = vi.fn()
  }
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('CustomPageView markdown rendering', () => {
  it('rewrites relative images and builds heading ids and TOC entries', async () => {
    state.fetchPage.mockResolvedValue(markdownResponse([
      '# Guide',
      '',
      '## Section One',
      '',
      '### Section One',
      '',
      '#### ???',
      '',
      '![rel](img/a.png)',
      '![dot](./b.png?x=1#y)',
      '![abs](https://cdn.example.com/x.png)',
      '![proto](//cdn.example.com/y.png)',
      '![root](/root.png)',
      '![up](../up.png)',
      '![win](a\\b.png)',
      '![blank](   )',
      '![query](?v=1)',
      '',
      '```js',
      'console.log(1)',
      '```',
    ].join('\n')))

    const wrapper = mountPage()
    await flushPromises()
    await flushPromises()

    const content = wrapper.get('.markdown-page-content')
    const html = content.html()
    expect(html).toContain('/api/v1/pages/guide/images/img/a.png')
    expect(html).toContain('/api/v1/pages/guide/images/b.png?x=1#y')
    expect(html).toContain('https://cdn.example.com/x.png')
    expect(html).toContain('/api/v1/pages/guide/images/?v=1')
    expect(html).not.toContain('/api/v1/pages/guide/images/root.png')
    expect(html).not.toContain('/api/v1/pages/guide/images/../up.png')
    expect(html).not.toContain('/api/v1/pages/guide/images/a\\b.png')

    const toc = wrapper.findAll('.toc-item')
    expect(toc.map(item => item.text())).toEqual(['Guide', 'Section One', 'Section One', '???'])
    expect(toc[0].attributes('href')).toBe('#guide-0')
    expect(toc[1].attributes('href')).toBe('#section-one-1')
    expect(toc[2].attributes('href')).toBe('#section-one-2')
    expect(toc[3].attributes('href')).toBe('#heading-3')
    expect(content.get('#guide-0').text()).toBe('Guide')
    expect(content.get('#heading-3').text()).toBe('???')
  })

  it('handles TOC visibility, heading scroll, scroll spy and copy buttons', async () => {
    state.fetchPage.mockResolvedValue(markdownResponse('# Guide\n\n## Second\n\n```js\ncode()\n```'))
    const wrapper = mountPage()
    await flushPromises()
    await flushPromises()

    const close = wrapper.get('.toc-close-btn')
    await close.trigger('click')
    expect(wrapper.get('.toc-sidebar').attributes('style') || '').toContain('display: none')
    await wrapper.get('.toc-toggle-btn').trigger('click')
    expect(wrapper.get('.toc-sidebar').attributes('style') || '').not.toContain('display: none')

    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 500 })
    const second = wrapper.findAll('.toc-item')[1]
    await second.trigger('click')
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect(second.classes()).toContain('toc-active')
    expect(wrapper.get('.toc-sidebar').attributes('style') || '').toContain('display: none')
    await wrapper.get('.toc-toggle-btn').trigger('click')
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 })
    await second.trigger('click')
    expect(wrapper.get('.toc-sidebar').attributes('style') || '').not.toContain('display: none')

    const content = wrapper.get('.markdown-page-content')
    const containerRect = { top: 0 } as DOMRect
    content.element.getBoundingClientRect = () => containerRect
    const headings = content.findAll('h1, h2')
    headings[0].element.getBoundingClientRect = () => ({ top: 50 } as DOMRect)
    headings[1].element.getBoundingClientRect = () => ({ top: 300 } as DOMRect)
    let rafCallback: FrameRequestCallback | null = null
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { rafCallback = cb; return 1 })
    await content.trigger('scroll')
    await content.trigger('scroll')
    rafCallback!(0)
    await flushPromises()
    expect(wrapper.findAll('.toc-item')[0].classes()).toContain('toc-active')

    const copyButton = content.get('pre .copy-btn')
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.useFakeTimers()
    await copyButton.trigger('click')
    await flushPromises()
    expect(copyButton.text()).toBe('customPage.copiedCode')
    await vi.advanceTimersByTimeAsync(2000)
    expect(copyButton.text()).toBe('customPage.copyCode')

    writeText.mockRejectedValue(new Error('denied'))
    await copyButton.trigger('click')
    await flushPromises()
    expect(copyButton.text()).toBe('customPage.copyCodeFailed')
    await vi.advanceTimersByTimeAsync(2000)
    expect(copyButton.text()).toBe('customPage.copyCode')
  })

  it('shows page-not-found, failed-to-load and tokenless request branches', async () => {
    state.fetchPage.mockResolvedValueOnce({ ok: false } as Response)
    const first = mountPage()
    await flushPromises()
    expect(first.text()).toContain('common.pageNotFound')

    state.fetchPage.mockRejectedValueOnce(new Error('offline'))
    state.route.params.id = 'guide2'
    state.appStore.cachedPublicSettings = {
      custom_menu_items: [{ id: 'guide2', url: 'md:guide2' }],
    }
    const second = mountPage()
    await flushPromises()
    expect(second.text()).toContain('Failed to load page')

    state.authStore.token = ''
    state.fetchPage.mockResolvedValueOnce(markdownResponse('# No token'))
    state.route.params.id = 'guide3'
    state.appStore.cachedPublicSettings = {
      custom_menu_items: [{ id: 'guide3', page_slug: 'slug3' }],
    }
    const third = mountPage()
    await flushPromises()
    expect(state.fetchPage).toHaveBeenLastCalledWith('/api/v1/pages/slug3', { headers: {} })
    expect(third.get('.markdown-page-content h1').text()).toBe('No token')
  })

  it('resolves admin menus, visibility filters and invalid embedded URLs', async () => {
    state.portal.ref!.value = 'admin'
    state.route.params.id = 'admin-doc'
    state.appStore.cachedPublicSettings = {
      custom_menu_items: [
        { id: 'hidden', url: 'https://example.com/hidden', visibility: 'admin' },
        { id: 'public', url: 'https://example.com/public' },
      ],
    }
    state.adminSettingsStore.customMenuItems = [
      { id: 'admin-doc', url: 'https://example.com/admin', visibility: 'admin' },
      { id: 'other-admin', url: 'https://example.com/other', visibility: 'admin' },
    ]
    const admin = mountPage()
    await flushPromises()
    expect(admin.get('iframe').attributes('src')).toContain('https://example.com/admin')

    state.portal.ref!.value = 'user'
    state.route.params.id = 'admin-doc'
    const missing = mountPage()
    await flushPromises()
    expect(missing.text()).toContain('customPage.notFoundTitle')
    expect(missing.find('iframe').exists()).toBe(false)

    state.route.params.id = 'bad-url'
    state.appStore.cachedPublicSettings = {
      custom_menu_items: [{ id: 'bad-url', url: 'javascript:alert(1)' }],
    }
    const invalid = mountPage()
    await flushPromises()
    expect(invalid.text()).toContain('customPage.notConfiguredTitle')

    state.route.params.id = 'public'
    state.appStore.cachedPublicSettings = {
      custom_menu_items: [{ id: 'public', url: 'http://example.com/pub' }],
    }
    state.authStore.token = ''
    const noToken = mountPage()
    await flushPromises()
    expect(noToken.get('iframe').attributes('src')).toContain('http://example.com/pub')
  })

  it('loads public settings when not preloaded and observes theme class changes', async () => {
    state.appStore.publicSettingsLoaded = false
    state.route.params.id = 'guide'
    state.fetchPage.mockResolvedValue(markdownResponse('# Guide'))
    const wrapper = mountPage()
    await flushPromises()
    expect(state.appStore.fetchPublicSettings).toHaveBeenCalled()
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Guide')

    document.documentElement.classList.add('dark')
    await flushPromises()
    document.documentElement.classList.remove('dark')
    wrapper.unmount()
  })
})
