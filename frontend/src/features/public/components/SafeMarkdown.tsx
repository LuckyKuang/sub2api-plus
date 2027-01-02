import { useMemo } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'

/** Renders sanitized Markdown; `headingIds` assigns section-N ids to h2/h3 for the document outline. */
export function SafeMarkdown({ content, className, headingIds = false }: { content: string; className?: string; headingIds?: boolean }) {
  const html = useMemo(() => {
    const parsed = marked.parse(content, { async: false, breaks: true, gfm: true }) as string
    const clean = DOMPurify.sanitize(parsed, { FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button'], FORBID_ATTR: ['style'] })
    if (!headingIds) return clean
    let index = 0
    return clean.replace(/<(h[23])(\s[^>]*)?>/g, (_match, tag: string, attrs = '') => `<${tag}${attrs} id="section-${index++}">`)
  }, [content, headingIds])
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />
}
