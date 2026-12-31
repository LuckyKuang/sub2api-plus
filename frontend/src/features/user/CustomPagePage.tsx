import { useEffect, useMemo, useRef, useState, type ReactNode, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { usePortalArea } from '@/hooks/usePortalArea'
import { buildApiUrl } from '@/api/client'
import { buildEmbeddedUrl, detectTheme } from '@/utils/embedded-url'
import { getLocale } from '@/i18n'
import type { CustomMenuItem } from '@/types'
import { Icon } from '@/components/common/Icon'

interface TocItem { id: string; text: string; level: number }

function Workspace({ children }: { children: ReactNode }) {
  return <div className="custom-page-layout flex h-[calc(100vh-64px-4rem)] flex-col">
    <div className="card workspace-shell card-enter min-h-0 flex-1 overflow-hidden">{children}</div>
  </div>
}

export default function CustomPagePage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const settings = useAppStore(state => state.cachedPublicSettings)
  const publicSettingsLoaded = useAppStore(state => state.publicSettingsLoaded)
  const fetchSettings = useAppStore(state => state.fetchPublicSettings)
  const user = useAuthStore(state => state.user)
  const token = useAuthStore(state => state.token)
  const portalArea = usePortalArea()
  const adminMenuItems = useAdminSettingsStore(state => state.customMenuItems)
  const [loading, setLoading] = useState(false)
  const [theme, setTheme] = useState(detectTheme)
  const [html, setHtml] = useState('')
  const [toc, setToc] = useState<TocItem[]>([])
  const [tocVisible, setTocVisible] = useState(() => window.innerWidth > 768)
  const [activeHeading, setActiveHeading] = useState('')
  const [copiedBlock, setCopiedBlock] = useState<number | null>(null)
  const [copyFailedBlock, setCopyFailedBlock] = useState<number | null>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const suppressClick = useRef(false)
  const shell = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLAnchorElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null)
  const copyTimer = useRef<number | undefined>(undefined)
  const userItem = settings?.custom_menu_items?.find(entry => entry.id === id && entry.visibility !== 'admin') ?? null
  const item: CustomMenuItem | null = userItem ?? (portalArea === 'admin'
    ? adminMenuItems.find(entry => entry.id === id && entry.visibility === 'admin') ?? null
    : null)
  const slug = item?.page_slug || (item?.url.startsWith('md:') ? item.url.slice(3) : '')
  const embeddedUrl = item && !slug ? buildEmbeddedUrl(item.url, user?.id, token, theme, getLocale()) : ''
  const validUrl = embeddedUrl.startsWith('https://') || embeddedUrl.startsWith('http://')

  useEffect(() => { if (!publicSettingsLoaded) void fetchSettings() }, [publicSettingsLoaded, fetchSettings])
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(detectTheme()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!slug) { setHtml(''); setToc([]); setLoading(false); return }
    const controller = new AbortController()
    let current = true
    setLoading(true); setHtml(''); setToc([]); setActiveHeading('')
    const load = async () => {
      try {
        const response = await fetch(buildApiUrl(`/pages/${encodeURIComponent(slug)}`), { signal: controller.signal, headers: token ? { Authorization: `Bearer ${token}` } : {} })
        if (!current) return
        if (!response.ok) { setHtml(`<p class="text-red-500">${t('common.pageNotFound')}</p>`); return }
        let raw = await response.text()
        if (!current) return
        raw = raw.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (match, alt: string, src: string) => {
          const trimmed = src.trim()
          if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//') || trimmed.startsWith('/')) return match
          const [pathPart, suffix = ''] = trimmed.split(/([?#].*)/, 2)
          const segments: string[] = []
          for (const part of pathPart.split('/')) {
            if (!part || part === '.') continue
            if (part === '..') { if (segments.length) segments.pop(); continue }
            if (part.includes('\\')) return match
            segments.push(part)
          }
          const encoded = segments.map(part => encodeURIComponent(part)).join('/')
          return `![${alt}](${buildApiUrl(`/pages/${encodeURIComponent(slug)}/images/${encoded}${suffix}`)})`
        })
        const parsed = DOMPurify.sanitize(marked.parse(raw) as string, { ADD_TAGS: ['iframe'], ADD_ATTR: ['allowfullscreen', 'frameborder', 'src'] })
        const safeDocument = new DOMParser().parseFromString(parsed, 'text/html')
        safeDocument.querySelectorAll('iframe').forEach(frame => {
          const src = frame.getAttribute('src') || ''
          if (!/^https?:\/\//i.test(src)) frame.remove()
        })
        const safeHtml = safeDocument.body.innerHTML
        const headings: TocItem[] = []
        let index = 0
        const withIds = safeHtml.replace(/<(h[1-4])[^>]*>(.*?)<\/h[1-4]>/gi, (_, tag: string, body: string) => {
          const text = body.replace(/<[^>]+>/g, '').trim()
          const base = text.toLowerCase().replace(/[^\w\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '')
          const headingId = `${base || 'heading'}-${index++}`
          headings.push({ id: headingId, text, level: Number(tag[1]) })
          return `<${tag} id="${headingId}">${body}</${tag}>`
        })
        if (current) { setHtml(withIds); setToc(headings) }
      } catch (error) {
        if (current && (error as Error).name !== 'AbortError') setHtml('<p class="text-red-500">Failed to load page</p>')
      } finally { if (current) setLoading(false) }
    }
    void load()
    return () => { current = false; controller.abort() }
  }, [slug, token, t])

  useEffect(() => () => { window.clearTimeout(copyTimer.current) }, [])
  const copyCode = async (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-copy-code]')
    if (!target || !content.current) return
    const index = Number(target.dataset.copyCode)
    const pre = content.current.querySelectorAll('pre')[index]
    const code = pre?.querySelector('code')?.textContent ?? pre?.textContent?.replace(/copy.*$/i, '') ?? ''
    window.clearTimeout(copyTimer.current)
    try {
      await navigator.clipboard.writeText(code)
      setCopyFailedBlock(null); setCopiedBlock(index)
      copyTimer.current = window.setTimeout(() => setCopiedBlock(null), 2000)
    } catch {
      setCopiedBlock(null); setCopyFailedBlock(index)
      copyTimer.current = window.setTimeout(() => setCopyFailedBlock(null), 2000)
    }
  }
  const renderMarkdown = useMemo(() => {
    if (!html) return null
    const doc = new DOMParser().parseFromString(html, 'text/html')
    doc.querySelectorAll('pre').forEach((pre, index) => {
      const button = doc.createElement('button'); button.type = 'button'; button.dataset.copyCode = String(index); button.className = 'copy-btn'
      button.textContent = index === copiedBlock ? t('customPage.copiedCode') : index === copyFailedBlock ? t('customPage.copyCodeFailed') : t('customPage.copyCode')
      pre.appendChild(button)
    })
    return doc.body.innerHTML
  }, [html, copiedBlock, copyFailedBlock, t])
  const scrollTo = (headingId: string) => {
    const element = content.current?.querySelector<HTMLElement>(`#${CSS.escape(headingId)}`)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActiveHeading(headingId)
      if (window.innerWidth <= 640) setTocVisible(false)
    }
  }
  const startDrag = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || !event.isPrimary || !button.current) return
    suppressClick.current = false
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: button.current.offsetLeft, y: button.current.offsetTop, moved: false }
    button.current.setPointerCapture(event.pointerId)
  }
  const moveDrag = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    const state = drag.current
    if (!state || state.pointerId !== event.pointerId || !shell.current || !button.current) return
    const dx = event.clientX - state.startX; const dy = event.clientY - state.startY
    if (!state.moved && Math.hypot(dx, dy) < 4) return
    state.moved = true
    suppressClick.current = true
    event.preventDefault()
    setPosition({ x: Math.max(0, Math.min(state.x + dx, shell.current.clientWidth - button.current.offsetWidth)), y: Math.max(0, Math.min(state.y + dy, shell.current.clientHeight - button.current.offsetHeight)) })
  }
  const endDrag = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    if (button.current?.hasPointerCapture(event.pointerId)) button.current.releasePointerCapture(event.pointerId)
  }
  const openClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (suppressClick.current && event.detail !== 0) event.preventDefault()
    suppressClick.current = false
  }
  useEffect(() => {
    const container = shell.current
    const trigger = button.current
    if (!container || !trigger || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      setPosition(previous => {
        if (!previous) return previous
        const x = Math.max(0, Math.min(previous.x, container.clientWidth - trigger.offsetWidth))
        const y = Math.max(0, Math.min(previous.y, container.clientHeight - trigger.offsetHeight))
        return x === previous.x && y === previous.y ? previous : { x, y }
      })
    })
    observer.observe(container)
    observer.observe(trigger)
    return () => observer.disconnect()
  }, [item, loading, validUrl])

  if (!settings || loading) return <Workspace><div className="flex h-full items-center justify-center py-12" role="status">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
  </div></Workspace>
  if (!item || (!slug && !validUrl)) return <Workspace>
    <div className="flex h-full items-center justify-center p-10 text-center">
      <div className="state-card max-w-md">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-lg bg-linear-to-br from-indigo-500 to-cyan-500 text-white shadow-sm">
          <Icon name="link" size="lg" />
        </div>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{item ? t('customPage.notConfiguredTitle') : t('customPage.notFoundTitle')}</h3>
        <p className="mt-2 text-sm surface-muted">{item ? t('customPage.notConfiguredDesc') : t('customPage.notFoundDesc')}</p>
      </div>
    </div>
  </Workspace>
  if (slug) return <Workspace><div className="relative flex h-full overflow-hidden">
    <aside className="toc-sidebar flex h-full w-[min(240px,30%)] min-w-40 max-w-[280px] flex-col overflow-hidden border-r border-[var(--surface-edge)] surface-soft max-[640px]:absolute max-[640px]:inset-y-0 max-[640px]:left-0 max-[640px]:z-20 max-[640px]:w-[70%] max-[640px]:max-w-[240px] max-[640px]:shadow-lg"
      style={tocVisible ? undefined : { display: 'none' }}>
      <div className="flex items-center justify-between p-3">
        <span className="text-sm font-medium">{t('customPage.tableOfContents')}</span>
        <button type="button" className="toc-close-btn p-1" onClick={() => setTocVisible(false)} aria-label={t('common.close')}>×</button>
      </div>
      <nav className="toc-nav overflow-y-auto p-2">{toc.map(heading => <a key={heading.id} href={`#${heading.id}`}
        className={`toc-item toc-level-${heading.level} block rounded-lg px-2 py-1.5 text-sm hover:surface-hover ${activeHeading === heading.id ? 'toc-active surface-selected' : 'surface-muted'}`}
        style={{ paddingLeft: `${(heading.level - 1) * 12 + 8}px` }}
        onClick={event => { event.preventDefault(); scrollTo(heading.id) }}>{heading.text}</a>)}</nav>
    </aside>
    {toc.length > 0 && <button type="button" className="toc-toggle-btn absolute left-2 top-2 z-10" style={tocVisible ? { display: 'none' } : undefined} onClick={() => setTocVisible(true)}>{t('customPage.tableOfContents')}</button>}
    <div ref={content} className="markdown-page-content min-w-0 flex-1 overflow-auto p-6 md:p-10" onScroll={() => {
      if (!content.current) return
      const top = content.current.getBoundingClientRect().top
      let current = ''
      for (const heading of toc) { const element = content.current.querySelector(`#${CSS.escape(heading.id)}`); if (element && element.getBoundingClientRect().top - top <= 100) current = heading.id }
      setActiveHeading(current)
    }} onClick={event => void copyCode(event)} dangerouslySetInnerHTML={{ __html: renderMarkdown || '' }} />
  </div></Workspace>
  return <Workspace><div ref={shell} className="custom-embed-shell relative h-full w-full overflow-hidden bg-linear-to-b from-gray-50 to-white dark:from-dark-900 dark:to-dark-950">
    {!item.hide_open_button && <a ref={button} href={embeddedUrl} target="_blank" rel="noopener noreferrer"
      className="btn btn-secondary btn-sm custom-open-fab absolute right-3 top-3 z-10 w-max max-w-full touch-none select-none shadow-sm transition-colors surface-soft"
      style={position ? { left: position.x, top: position.y, right: 'auto' } : undefined}
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
      onLostPointerCapture={endDrag} onDragStart={event => event.preventDefault()} onClick={openClick}>
      <Icon name="externalLink" size="sm" className="mr-1.5" strokeWidth={2} />{t('customPage.openInNewTab')}
    </a>}
    <iframe src={embeddedUrl} title={item.label} className="custom-embed-frame block h-full w-full border-0" allowFullScreen />
  </div></Workspace>
}
