import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useAnnouncementStore } from '@/stores/announcements'
import { AnnouncementPopup } from '../AnnouncementPopup'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const styles = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../styles/announcement-markdown.css'), 'utf8')
const notice = {
  id: 1, title: 'Notice', notify_mode: 'popup' as const, created_at: '2026-07-24T07:30:00Z', read_at: null,
  content: [
    '## Markdown heading', '',
    '<div><h3>HTML heading</h3><ul><li>HTML list item</li></ul></div>', '',
    '<table><thead><tr><th>Status</th></tr></thead><tbody><tr><td>OK</td></tr></tbody></table>',
    '<script>window.unwanted = true</script>',
  ].join('\n'),
}

// Mixed content retains formatting while unsafe markup disappears. Empty
// previews release the page lock. Only a real user dismissal may mark read.
describe('AnnouncementPopup', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    act(() => useAnnouncementStore.getState().reset())
  })
  it('renders mixed Markdown and HTML inside the shared styled container', () => {
    useAnnouncementStore.setState({ currentPopup: notice })
    render(<AnnouncementPopup />)
    const content = screen.getByRole('dialog').querySelector('.markdown-body')!
    expect(content.querySelector('h2')).toHaveTextContent('Markdown heading')
    expect(content.querySelector('h3')).toHaveTextContent('HTML heading')
    expect(content.querySelector('li')).toHaveTextContent('HTML list item')
    expect(content.querySelector('table td')).toHaveTextContent('OK')
    expect(content.querySelector('script')).toBeNull()
  })
  it.each(['h2', 'h3', 'ul', 'li', 'blockquote', 'table', 'th', 'td', 'code'])(
    'loads a shared style rule for mixed-content <%s> elements', tag => {
      expect(styles).toContain('.markdown-body ' + tag)
    },
  )
  it('previews an admin announcement without marking it as read', () => {
    const dismiss = vi.spyOn(useAnnouncementStore.getState(), 'dismissPopup')
    const close = vi.fn()
    const { rerender } = render(<AnnouncementPopup preview onClose={close} announcement={notice} />)
    const dialog = screen.getByRole('dialog', { name: 'Notice' })
    expect(dialog.querySelector('.markdown-body h2')).toHaveTextContent('Markdown heading')
    expect(dialog.querySelector('script')).toBeNull()
    expect(document.body).toHaveClass('modal-open')
    const button = screen.getByTestId('announcement-popup-dismiss')
    expect(button).toHaveTextContent('common.close')
    fireEvent.click(button)
    expect(close).toHaveBeenCalledTimes(1)
    expect(dismiss).not.toHaveBeenCalled()
    rerender(<AnnouncementPopup preview announcement={null} />)
    expect(document.body).not.toHaveClass('modal-open')
  })
  it('keeps the existing user popup dismissal behavior', () => {
    useAnnouncementStore.setState({ currentPopup: notice })
    const dismiss = vi.spyOn(useAnnouncementStore.getState(), 'dismissPopup').mockResolvedValue()
    const close = vi.fn()
    render(<AnnouncementPopup onClose={close} />)
    fireEvent.click(screen.getByRole('button', { name: 'announcements.markRead' }))
    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()
  })
})
