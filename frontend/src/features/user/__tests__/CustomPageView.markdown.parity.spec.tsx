import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import CustomPagePage from '../CustomPagePage'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import type { PublicSettings } from '@/types'

const portal = vi.hoisted(() => ({ area: 'user' as 'user' | 'admin' }))
const i18nMock = vi.hoisted(() => {
  const t = (key: string) => key
  return { t, i18n: { language: 'en' }, value: { t, i18n: { language: 'en' } } }
})
vi.mock('react-i18next', () => ({ useTranslation: () => i18nMock.value }))
vi.mock('@/api/client', () => ({ buildApiUrl: (path: string) => `/api/v1${path}` }))
vi.mock('@/composables/usePortalArea', () => ({ usePortalArea: () => portal.area }))

const markdownResponse = (markdown: string) => ({ ok: true, status: 200, text: async () => markdown })
function mountAt(id: string) {
  return render(<MemoryRouter initialEntries={[`/custom/${id}`]}><Routes><Route path="/custom/:id" element={<CustomPagePage />} /></Routes></MemoryRouter>)
}
const setSettings = (items: Array<Record<string, unknown>>, loaded = true) => {
  useAppStore.setState({
    publicSettingsLoaded: loaded,
    cachedPublicSettings: { custom_menu_items: items } as unknown as PublicSettings,
  })
}

beforeEach(() => {
  portal.area = 'user'
  setSettings([{ id: 'guide', url: 'md:guide' }])
  useAuthStore.setState({ token: 'test-token', user: { id: 7 } as never })
  useAdminSettingsStore.setState({ customMenuItems: [] })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks()
  document.documentElement.classList.remove('dark')
})

describe('CustomPageView markdown rendering', () => {
  it('rewrites relative images and builds heading ids and TOC entries', async () => {
    const fetchPage = vi.fn().mockResolvedValue(markdownResponse([
      '# Guide', '', '## Section One', '', '### Section One', '', '#### ???', '',
      '![rel](img/a.png)', '![dot](./b.png?x=1#y)', '![abs](https://cdn.example.com/x.png)', '![proto](//cdn.example.com/y.png)',
      '![root](/root.png)', '![up](../up.png)', '![win](a\\b.png)', '![blank](   )', '![query](?v=1)', '',
      '```js', 'console.log(1)', '```',
    ].join('\n')))
    vi.stubGlobal('fetch', fetchPage)
    const view = mountAt('guide')
    await waitFor(() => expect(view.container.querySelector('.markdown-page-content')?.querySelector('#guide-0')).not.toBeNull())
    const content = view.container.querySelector('.markdown-page-content')!
    const html = content.innerHTML
    expect(html).toContain('/api/v1/pages/guide/images/img/a.png')
    expect(html).toContain('/api/v1/pages/guide/images/b.png?x=1#y')
    expect(html).toContain('https://cdn.example.com/x.png')
    expect(html).toContain('/api/v1/pages/guide/images/?v=1')
    expect(html).not.toContain('/api/v1/pages/guide/images/root.png')
    expect(html).not.toContain('/api/v1/pages/guide/images/../up.png')
    expect(html).not.toContain('/api/v1/pages/guide/images/a\\b.png')

    const toc = Array.from(view.container.querySelectorAll('.toc-item'))
    expect(toc.map(item => item.textContent)).toEqual(['Guide', 'Section One', 'Section One', '???'])
    expect(toc.map(item => item.getAttribute('href'))).toEqual(['#guide-0', '#section-one-1', '#section-one-2', '#heading-3'])
    expect(content.querySelector('#guide-0')?.textContent).toBe('Guide')
    expect(content.querySelector('#heading-3')?.textContent).toBe('???')
  })

  it('handles TOC visibility, heading scroll, scroll spy and copy buttons', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(markdownResponse('# Guide\n\n## Second\n\n```js\ncode()\n```')))
    const view = mountAt('guide')
    await waitFor(() => expect(view.container.querySelector('.toc-item')).not.toBeNull())
    const sidebar = () => view.container.querySelector('.toc-sidebar') as HTMLElement
    const scrollIntoView = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrollIntoView

    fireEvent.click(view.container.querySelector('.toc-close-btn')!)
    expect(sidebar().getAttribute('style') || '').toContain('display: none')
    fireEvent.click(view.container.querySelector('.toc-toggle-btn')!)
    expect(sidebar().getAttribute('style') || '').not.toContain('display: none')

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 500 })
    const second = Array.from(view.container.querySelectorAll('.toc-item'))[1] as HTMLElement
    fireEvent.click(second)
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect(second.className).toContain('toc-active')
    expect(sidebar().getAttribute('style') || '').toContain('display: none')
    fireEvent.click(view.container.querySelector('.toc-toggle-btn')!)
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 })
    fireEvent.click(second)
    expect(sidebar().getAttribute('style') || '').not.toContain('display: none')

    const content = view.container.querySelector('.markdown-page-content') as HTMLElement
    content.getBoundingClientRect = () => ({ top: 0 } as DOMRect)
    const headings = Array.from(content.querySelectorAll('h1, h2'))
    ;(headings[0] as HTMLElement).getBoundingClientRect = () => ({ top: 50 } as DOMRect)
    ;(headings[1] as HTMLElement).getBoundingClientRect = () => ({ top: 300 } as DOMRect)
    fireEvent.scroll(content)
    await waitFor(() => expect(view.container.querySelectorAll('.toc-item')[0]?.className).toContain('toc-active'))

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    vi.useFakeTimers()
    const copyButton = () => content.querySelector('pre .copy-btn') as HTMLButtonElement
    await act(async () => { fireEvent.click(copyButton()); await Promise.resolve() })
    expect(copyButton().textContent).toBe('customPage.copiedCode')
    await act(async () => { vi.advanceTimersByTime(2000) })
    expect(copyButton().textContent).toBe('customPage.copyCode')

    writeText.mockRejectedValueOnce(new Error('denied'))
    await act(async () => { fireEvent.click(copyButton()); await Promise.resolve() })
    expect(copyButton().textContent).toBe('customPage.copyCodeFailed')
    await act(async () => { vi.advanceTimersByTime(2000) })
    expect(copyButton().textContent).toBe('customPage.copyCode')
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  it('shows page-not-found, failed-to-load and tokenless request branches', async () => {
    const fetchPage = vi.fn()
    vi.stubGlobal('fetch', fetchPage)
    fetchPage.mockResolvedValueOnce({ ok: false, status: 404 })
    const first = mountAt('guide')
    await waitFor(() => expect(first.container.textContent).toContain('common.pageNotFound'))
    first.unmount()

    fetchPage.mockRejectedValueOnce(new Error('offline'))
    setSettings([{ id: 'guide2', url: 'md:guide2' }])
    const second = mountAt('guide2')
    await waitFor(() => expect(second.container.textContent).toContain('Failed to load page'))
    second.unmount()

    useAuthStore.setState({ token: '' })
    fetchPage.mockResolvedValueOnce(markdownResponse('# No token'))
    setSettings([{ id: 'guide3', page_slug: 'slug3' }])
    const third = mountAt('guide3')
    await waitFor(() => expect(third.container.querySelector('.markdown-page-content h1')?.textContent).toBe('No token'))
    expect(fetchPage).toHaveBeenLastCalledWith('/api/v1/pages/slug3', expect.objectContaining({ headers: {} }))
  })

  it('resolves admin menus, visibility filters and invalid embedded URLs', async () => {
    portal.area = 'admin'
    setSettings([
      { id: 'hidden', url: 'https://example.com/hidden', visibility: 'admin' },
      { id: 'public', url: 'https://example.com/public' },
    ])
    useAdminSettingsStore.setState({ customMenuItems: [
      { id: 'admin-doc', url: 'https://example.com/admin', visibility: 'admin' },
      { id: 'other-admin', url: 'https://example.com/other', visibility: 'admin' },
    ] as never[] })
    const admin = mountAt('admin-doc')
    await waitFor(() => expect(admin.container.querySelector('iframe')?.getAttribute('src')).toContain('https://example.com/admin'))
    admin.unmount()

    portal.area = 'user'
    const missing = mountAt('admin-doc')
    await waitFor(() => expect(missing.container.textContent).toContain('customPage.notFoundTitle'))
    expect(missing.container.querySelector('iframe')).toBeNull()
    missing.unmount()

    setSettings([{ id: 'bad-url', url: 'javascript:alert(1)' }])
    const invalid = mountAt('bad-url')
    await waitFor(() => expect(invalid.container.textContent).toContain('customPage.notConfiguredTitle'))
    invalid.unmount()

    setSettings([{ id: 'public', url: 'http://example.com/pub' }])
    useAuthStore.setState({ token: '' })
    const noToken = mountAt('public')
    await waitFor(() => expect(noToken.container.querySelector('iframe')?.getAttribute('src')).toContain('http://example.com/pub'))
  })

  it('loads public settings when not preloaded and observes theme class changes', async () => {
    const fetchSettings = vi.fn().mockResolvedValue(undefined)
    setSettings([{ id: 'guide', url: 'md:guide' }], false)
    useAppStore.setState({ fetchPublicSettings: fetchSettings })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(markdownResponse('# Guide')))
    const view = mountAt('guide')
    await waitFor(() => expect(fetchSettings).toHaveBeenCalled())
    await waitFor(() => expect(view.container.querySelector('.markdown-page-content h1')?.textContent).toBe('Guide'))
    await act(async () => { document.documentElement.classList.add('dark'); await Promise.resolve() })
    await act(async () => { document.documentElement.classList.remove('dark'); await Promise.resolve() })
    view.unmount()
  })
})
