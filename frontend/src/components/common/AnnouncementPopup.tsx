import { useTranslation } from 'react-i18next'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { useAnnouncementStore } from '@/stores/announcements'
import { formatRelativeWithDateTime } from '@/utils/format'
import type { Announcement, UserAnnouncement } from '@/types'
import { Icon } from './Icon'
import { Dialog } from './overlay'
import '@/styles/announcement-markdown.css'

type PreviewAnnouncement = Pick<Announcement | UserAnnouncement, 'title' | 'content' | 'created_at'>

function renderMarkdown(content: string | undefined): string {
  if (!content) return ''
  return DOMPurify.sanitize(marked.parse(content, { async: false, breaks: true, gfm: true }) as string)
}

export function AnnouncementPopup({ announcement = null, preview = false, onClose }: {
  announcement?: PreviewAnnouncement | null
  preview?: boolean
  onClose?: () => void
}) {
  const { t } = useTranslation()
  const current = useAnnouncementStore(state => state.currentPopup)
  const displayed = preview ? announcement : current
  const dismiss = () => {
    if (preview) onClose?.()
    else void useAnnouncementStore.getState().dismissPopup()
  }
  return <Dialog open={!!displayed} title={displayed?.title || ''} width="wide" zIndex={120} showCloseButton onClose={dismiss}
    footer={<button onClick={dismiss} data-testid="announcement-popup-dismiss" className="btn btn-primary">
      <span className="flex items-center gap-2">
        {preview ? <Icon name="x" size="sm" /> : <Icon name="check" size="sm" />}
        {preview ? t('common.close') : t('announcements.markRead')}
      </span>
    </button>}>
    <p className="mb-4 flex items-center gap-1.5 text-sm surface-muted">
      <Icon name="clock" size="sm" />
      <time>{displayed ? formatRelativeWithDateTime(displayed.created_at) : ''}</time>
    </p>
    <div className="markdown-body prose prose-sm max-w-none dark:prose-invert" dangerouslySetInnerHTML={{ __html: renderMarkdown(displayed?.content) }} />
  </Dialog>
}
