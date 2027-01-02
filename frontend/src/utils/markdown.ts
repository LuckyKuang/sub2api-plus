import { marked } from 'marked'
import DOMPurify from 'dompurify'

marked.setOptions({ gfm: true, breaks: false })

export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(marked.parse(source, { async: false }) as string, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'iframe', 'object', 'embed'], FORBID_ATTR: ['srcdoc'] })
}

export function plainTextFromMarkdown(source: string): string {
  const template = document.createElement('template')
  template.innerHTML = renderMarkdown(source)
  return template.content.textContent || ''
}
