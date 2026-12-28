import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { Link } from 'react-router-dom'
import { useAppStore } from '@/stores/app'
import CustomPagePage from '../CustomPagePage'
import { deferred, renderUser, testSettings } from './helpers'

beforeEach(() => {
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, custom_menu_items: [{ id: 'guide', label: 'Guide', icon_svg: '', url: 'md:guide', visibility: 'user', sort_order: 1 }] } })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('CustomPagePage requirement scenarios', () => {
  it('renders sanitized Markdown, keeps safe content, and removes executable HTML', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('# Safe heading\n\n<script>window.pwned=true</script>\n\n[bad](javascript:alert(1))\n\n<img src=x onerror="window.pwned=true">'))
    vi.stubGlobal('fetch', fetchMock)
    await renderUser(<CustomPagePage />, '/custom/guide')
    expect(await screen.findByRole('heading', { name: 'Safe heading' })).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
    expect(document.querySelector('.markdown-page-content a')?.getAttribute('href')).not.toBe('javascript:alert(1)')
    expect(document.querySelector('img')?.hasAttribute('onerror')).toBe(false)
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/pages/guide'), expect.objectContaining({ headers: { Authorization: 'Bearer token' } }))
  }, 20000)

  it('rewrites relative Markdown images to the authenticated page asset endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('![diagram](../images/diagram one.png)')))
    await renderUser(<CustomPagePage />, '/custom/guide')
    await screen.findByRole('img', { name: 'diagram' })
    expect(document.querySelector('img')?.getAttribute('src')).toContain('/pages/guide/images/images/diagram%20one.png')
  })

  it('late Markdown completion after unmount cannot update the document', async () => {
    const pending = deferred<Response>(); const fetchMock = vi.fn(() => pending.promise)
    vi.stubGlobal('fetch', fetchMock)
    const view = await renderUser(<CustomPagePage />, '/custom/guide')
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal
    view.unmount(); pending.resolve(new Response('# Late heading'))
    await Promise.resolve(); await Promise.resolve()
    expect(signal.aborted).toBe(true)
    expect(screen.queryByText('Late heading')).not.toBeInTheDocument()
  })

  it('non-http embedded URLs are rejected rather than loaded in an iframe', async () => {
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, custom_menu_items: [{ id: 'bad', label: 'Bad', icon_svg: '', url: 'javascript:alert(1)', visibility: 'user', sort_order: 1 }] } })
    await renderUser(<CustomPagePage />, '/custom/bad')
    expect(await screen.findByText('Page URL not configured')).toBeInTheDocument()
    expect(document.querySelector('iframe')).toBeNull()
  })
})

// A missing menu has its own workspace state. Markdown and hidden buttons
// never create an open link. A captured drag consumes only its trailing mouse
// click. Small movements, keyboard, cancellation and resize preserve access.
describe('custom page open button', () => {
  async function embed(hidden?: boolean) {
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, custom_menu_items: [
      { id: 'docs', url: 'https://example.test/docs', label: 'Docs', icon_svg: '', visibility: 'user', sort_order: 1, hide_open_button: hidden },
    ] } })
    return renderUser(<CustomPagePage />, '/custom/docs')
  }
  let resize: () => void
  async function buttonFixture() {
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe() {}
      disconnect() {}
    })
    await embed()
    const link = screen.getByRole('link') as HTMLAnchorElement
    const size = { width: 800, height: 600 }
    Object.defineProperties(link.parentElement!, { clientWidth: { get: () => size.width }, clientHeight: { get: () => size.height } })
    Object.defineProperties(link, {
      offsetWidth: { value: 100 }, offsetHeight: { value: 32 }, offsetLeft: { value: 688 }, offsetTop: { value: 12 },
      setPointerCapture: { value: vi.fn() }, hasPointerCapture: { value: () => true }, releasePointerCapture: { value: vi.fn() },
    })
    const pointer = (name: string, x: number, y: number, button = 0) => {
      const event = new MouseEvent(name, { bubbles: true, cancelable: true, clientX: x, clientY: y, button })
      Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } })
      fireEvent(link, event)
    }
    const click = (detail = 1) => fireEvent.click(link, { detail })
    return { link, size, pointer, click }
  }
  it('shows a missing page in its workspace without loading any content', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await renderUser(<CustomPagePage />, '/custom/missing')
    expect(screen.getByRole('heading', { name: 'Page not found' }).closest('.workspace-shell')).toBeVisible()
    expect(document.querySelector('iframe')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each([undefined, false, true])('honors the per-menu hide button setting %s while keeping the iframe', async hidden => {
    await embed(hidden)
    expect(!!document.querySelector('.custom-open-fab')).toBe(hidden !== true)
    expect(screen.getByTitle('Docs').getAttribute('src')).toContain('https://example.test/docs')
  })
  it('preserves the embedded URL, secure link attributes, and normal clicks with small pointer movements', async () => {
    const { link, pointer, click } = await buttonFixture()
    expect(link.href).toBe(screen.getByTitle('Docs').getAttribute('src'))
    expect(link.href).toContain('user_id=7')
    expect(link.href).toContain('token=token')
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer')
    pointer('pointerdown', 700, 24)
    pointer('pointermove', 702, 25)
    pointer('pointerup', 702, 25)
    expect(link.style.left).toBe('')
    expect(click()).toBe(true)
    expect(click(0)).toBe(true)
  })
  it('captures the pointer across iframe content and suppresses only the click following a drag', async () => {
    const { link, pointer, click } = await buttonFixture()
    for (const detail of [1, 0]) {
      pointer('pointerdown', 700, 24)
      expect(link.setPointerCapture).toHaveBeenCalledWith(1)
      pointer('pointermove', 200, 124)
      expect([link.style.left, link.style.top]).toEqual(['188px', '112px'])
      pointer('pointerup', 200, 124)
      expect(link.releasePointerCapture).toHaveBeenCalledWith(1)
      expect(click(detail)).toBe(detail === 0)
      expect(click()).toBe(true)
    }
  })
  it('keeps the button inside each boundary and reachable when the container shrinks', async () => {
    const { link, size, pointer } = await buttonFixture()
    pointer('pointerdown', 700, 24)
    pointer('pointermove', -1000, -1000)
    expect([link.style.left, link.style.top]).toEqual(['0px', '0px'])
    pointer('pointermove', 2000, 2000)
    expect([link.style.left, link.style.top]).toEqual(['700px', '568px'])
    pointer('pointerup', 2000, 2000)
    size.width = 300
    size.height = 200
    act(() => resize())
    expect([link.style.left, link.style.top]).toEqual(['200px', '168px'])
  })
  it('stops moving on cancellation or lost pointer capture and permits the next normal click', async () => {
    const { link, pointer, click } = await buttonFixture()
    for (const end of ['pointercancel', 'lostpointercapture']) {
      pointer('pointerdown', 700, 24)
      pointer('pointermove', 500, 124)
      pointer(end, 500, 124)
      const position = link.style.cssText
      pointer('pointermove', 400, 224)
      expect(link.style.cssText).toBe(position)
      pointer('pointerdown', 500, 124)
      pointer('pointerup', 500, 124)
      expect(click()).toBe(true)
    }
  })
  it('leaves secondary mouse button gestures alone', async () => {
    const { link, pointer } = await buttonFixture()
    pointer('pointerdown', 700, 24, 2)
    pointer('pointermove', 500, 124)
    expect(link.setPointerCapture).not.toHaveBeenCalled()
    expect(link.style.left).toBe('')
  })
  it('keeps Markdown pages separate from the embedded-page controls', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('# Guide')))
    await renderUser(<CustomPagePage />, '/custom/guide')
    expect(await screen.findByRole('heading', { name: 'Guide' })).toBeVisible()
    expect(document.querySelector('iframe, .custom-open-fab')).toBeNull()
  })
})

// A route change owns its loading flag, body and TOC. An older response,
// error, or pending body read cannot replace newer Markdown or an embed.
describe('custom Markdown page request ordering', () => {
  function mount(fetchPage: ReturnType<typeof vi.fn>) {
    vi.stubGlobal('fetch', fetchPage)
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, custom_menu_items: ['old', 'new', 'external'].map(id => ({
      id, label: id, icon_svg: '', url: id === 'external' ? 'https://example.test/docs' : 'md:' + id, visibility: 'user', sort_order: 1,
    })) } })
    return renderUser(<>
      <Link to="/custom/new">Switch</Link><Link to="/custom/external">Embed</Link><CustomPagePage />
    </>, '/custom/old')
  }

  it.each(['success', 'http error', 'network error'])('ignores an old %s after switching pages', async outcome => {
    const old = deferred<Response>()
    const read = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce(new Response('# New page'))
    await mount(read)
    fireEvent.click(screen.getByText('Switch'))
    expect(await screen.findByRole('heading', { name: 'New page' })).toBeVisible()
    await act(async () => {
      if (outcome === 'network error') old.reject(new Error('offline'))
      else old.resolve(new Response('# Old page', { status: outcome === 'success' ? 200 : 404 }))
    })
    expect(screen.getByRole('heading', { name: 'New page' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'New page' })).toBeVisible()
    expect(screen.queryByText('Old page')).toBeNull()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('ignores an old body that finishes reading after the new page', async () => {
    const body = deferred<string>()
    const text = vi.fn(() => body.promise)
    await mount(vi.fn().mockResolvedValueOnce({ ok: true, text }).mockResolvedValueOnce(new Response('# New page')))
    await waitFor(() => expect(text).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByText('Switch'))
    await screen.findByRole('heading', { name: 'New page' })
    await act(async () => body.resolve('# Old page'))
    expect(screen.getByRole('heading', { name: 'New page' })).toBeVisible()
  })

  it('keeps the current loading state when the old request completes', async () => {
    const old = deferred<Response>()
    const current = deferred<Response>()
    await mount(vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise))
    fireEvent.click(screen.getByText('Switch'))
    await act(async () => old.resolve(new Response('# Old page')))
    expect(screen.getByRole('status').querySelector('.animate-spin')).toBeVisible()
    expect(document.querySelector('.markdown-page-content')).toBeNull()
    current.resolve(new Response('# New page'))
    expect(await screen.findByRole('heading', { name: 'New page' })).toBeVisible()
  })

  it('shows an embedded page immediately after leaving a pending Markdown page', async () => {
    const old = deferred<Response>()
    await mount(vi.fn().mockReturnValueOnce(old.promise))
    fireEvent.click(screen.getByText('Embed'))
    expect(await screen.findByTitle('external')).toHaveAttribute('src', expect.stringContaining('https://example.test/docs'))
    await act(async () => old.resolve(new Response('# Old page')))
    expect(document.querySelector('.markdown-page-content')).toBeNull()
    expect(screen.getByTitle('external')).toBeVisible()
  })
})
