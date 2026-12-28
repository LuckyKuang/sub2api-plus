import { useMemo } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'

export function SafeMarkdown({ content, className }: { content: string; className?: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(content, { async: false, breaks: true, gfm: true }) as string, { FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button'], FORBID_ATTR: ['style'] }), [content])
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />
}
