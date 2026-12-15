import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { useAppStore } from '@/stores/app'
import { unreadAnnouncementCount, useAnnouncementStore } from '@/stores/announcements'
import { formatRelativeTime, formatRelativeWithDateTime } from '@/utils/format'
import { useSignal } from '@/lib/useSignal'
import { adminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'
import type { UserAnnouncement } from '@/types'
import { Icon } from './Icon'
import { Dialog } from './overlay'
import { EmptyState, LoadingSpinner } from './primitives'
import '@/styles/announcement-markdown.css'

function renderMarkdown(content: string): string {
  if (!content) return ''
  return DOMPurify.sanitize(marked.parse(content, { async: false, breaks: true, gfm: true }) as string)
}

const PANEL_GAP = 8
const PANEL_EDGE = 12
const PANEL_MAX_WIDTH = 380

export function AnnouncementBell() {
  const { t } = useTranslation()
  const announcements = useAnnouncementStore(state => state.announcements)
  const loading = useAnnouncementStore(state => state.loading)
  const unreadCount = useAnnouncementStore(unreadAnnouncementCount)
  const [isOpen, setIsOpen] = useState(false)
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({})
  const [selected, setSelected] = useState<UserAnnouncement | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const target = useSignal(adminSupportContext)
  const switching = useSignal(supportTransitioning)
  const readOnly = !!target || switching

  useEffect(() => {
    setIsOpen(false)
    setSelected(null)
  }, [target, switching])

  // The list panel is portalled (the header's backdrop filter would otherwise
  // become the containing block), so anchor it to the bell by hand: right edges
  // aligned like the user menu, clamped inside the viewport on narrow screens.
  const positionPanel = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth
    const width = Math.min(PANEL_MAX_WIDTH, viewportWidth - PANEL_EDGE * 2)
    const left = Math.min(Math.max(rect.right - width, PANEL_EDGE), viewportWidth - width - PANEL_EDGE)
    setPanelStyle({
      position: 'fixed',
      top: `${Math.round(rect.bottom + PANEL_GAP)}px`,
      left: `${Math.round(left)}px`,
      width: `${Math.round(width)}px`,
      maxHeight: `calc(100dvh - ${Math.round(rect.bottom + PANEL_GAP + PANEL_EDGE)}px)`,
    })
  }, [])

  const closePanel = useCallback(() => setIsOpen(false), [])
  const closePanelAndFocus = () => { closePanel(); buttonRef.current?.focus() }

  useEffect(() => {
    if (!isOpen) return
    window.addEventListener('resize', positionPanel)
    // Capture phase: registered while the opening click is still bubbling, so
    // that click cannot close the panel it just opened.
    const outside = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) return
      closePanel()
    }
    document.addEventListener('click', outside, true)
    panelRef.current?.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('resize', positionPanel)
      document.removeEventListener('click', outside, true)
    }
  }, [isOpen, positionPanel, closePanel])

  const markAsRead = async (id: number) => {
    const app = useAppStore.getState()
    try {
      const ok = await useAnnouncementStore.getState().markAsRead(id)
      if (ok === false) app.showError(t('common.unknownError'))
      return ok
    } catch (err) {
      app.showError((err as Error)?.message || t('common.unknownError'))
      return false
    }
  }

  const openDetail = (announcement: UserAnnouncement) => {
    closePanel()
    setSelected(announcement)
    if (!readOnly && !announcement.read_at) void markAsRead(announcement.id)
  }
  // The detail view tracks the store so "read" flips as soon as it is marked.
  const detail = selected ? announcements.find(item => item.id === selected.id) ?? selected : null
  const closeDetail = () => setSelected(null)
  const markAsReadAndClose = async (id: number) => {
    if (!await markAsRead(id)) return
    useAppStore.getState().showSuccess(t('announcements.markedAsRead'))
    closeDetail()
  }
  const markAllAsRead = async () => {
    const app = useAppStore.getState()
    try {
      const changed = await useAnnouncementStore.getState().markAllAsRead()
      if (changed) app.showSuccess(t('announcements.allMarkedAsRead'))
    } catch (err) {
      app.showError((err as Error)?.message || t('common.unknownError'))
    }
  }
  const toggle = () => {
    if (isOpen) return closePanel()
    positionPanel()
    setIsOpen(true)
  }

  return <div className="relative">
    <button ref={buttonRef} type="button" onClick={toggle}
      className={'relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:surface-hover surface-control surface-muted' + (unreadCount > 0 ? ' text-primary-600 dark:text-primary-400' : '')}
      aria-label={t('announcements.title')} aria-expanded={isOpen} aria-controls="announcement-panel">
      <Icon name="bell" size="md" />
      {unreadCount > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500"></span>}
    </button>

    {isOpen && createPortal(<div id="announcement-panel" ref={panelRef} className="dropdown announcement-dropdown" style={panelStyle}
      role="dialog" tabIndex={-1} aria-label={t('announcements.title')}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closePanelAndFocus() } }}>
      <div className="announcement-dropdown-header">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('announcements.title')}</p>
          {unreadCount > 0 && <p className="mt-0.5 text-xs surface-muted">
            <span className="font-medium">{unreadCount}</span>{' '}{t('announcements.unread')}
          </p>}
        </div>
        {unreadCount > 0 && <button type="button" onClick={() => void markAllAsRead()} disabled={loading || readOnly} className="btn btn-ghost btn-sm shrink-0">
          {t('announcements.markAllRead')}
        </button>}
      </div>

      {loading ? <div className="flex items-center justify-center py-12"><LoadingSpinner /></div>
        : announcements.length > 0 ? <div className="announcement-dropdown-list">
          {announcements.map(item => <button key={item.id} type="button" className={'announcement-dropdown-item' + (!item.read_at ? ' is-unread' : '')}
            data-testid="announcement-row" onClick={() => openDetail(item)}>
            <span className="announcement-dropdown-icon surface-inset surface-muted">
              {!item.read_at ? <Icon name="infoCircle" size="sm" /> : <Icon name="check" size="sm" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={'block truncate text-sm text-gray-900 dark:text-white ' + (item.read_at ? 'font-normal' : 'font-semibold')}>{item.title}</span>
              <span className="mt-0.5 flex items-center gap-2 text-xs surface-muted">
                <time>{formatRelativeTime(item.created_at)}</time>
                {!item.read_at && <span className="inline-flex items-center gap-1">
                  <span className="console-data-mark h-1.5 w-1.5 rounded-full bg-rose-500"></span>
                  {t('announcements.unread')}
                </span>}
              </span>
            </span>
            <Icon name="chevronRight" size="sm" className="flex-shrink-0 surface-muted" />
          </button>)}
        </div>
          : <div className="px-4 py-6">
            <EmptyState size="sm" title={t('announcements.empty')} description={t('announcements.emptyDescription')} />
          </div>}
    </div>, document.body)}

    <Dialog open={!!detail} title={detail?.title || ''} width="wide" zIndex={110} onClose={closeDetail}
      footer={<>
        <span className="mr-auto text-xs surface-muted">{detail?.read_at ? t('announcements.readStatus') : t('announcements.markReadHint')}</span>
        <button onClick={closeDetail} className="btn btn-secondary">{t('common.close')}</button>
        {detail && !detail.read_at && <button disabled={readOnly} onClick={() => void markAsReadAndClose(detail.id)} className="btn btn-primary">
          <span className="flex items-center gap-2"><Icon name="check" size="sm" />{t('announcements.markRead')}</span>
        </button>}
      </>}>
      <p className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm surface-muted">
        <span className="flex items-center gap-1.5"><Icon name="clock" size="sm" /><time>{detail ? formatRelativeWithDateTime(detail.created_at) : ''}</time></span>
        <span className="flex items-center gap-1.5"><Icon name="eye" size="sm" />{detail?.read_at ? t('announcements.read') : t('announcements.unread')}</span>
      </p>
      <div className="markdown-body prose prose-sm max-w-none dark:prose-invert" dangerouslySetInnerHTML={{ __html: detail ? renderMarkdown(detail.content) : '' }} />
    </Dialog>
  </div>
}
