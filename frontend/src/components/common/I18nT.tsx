import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** Minimal React port of the legacy <i18n-t> component used by 1:1 ports. */
export function I18nT({ keypath, tag: Tag = 'span', plural, className, children: _children, ...slots }: {
  keypath: string
  tag?: any
  scope?: string
  plural?: number
  className?: string
  [name: string]: unknown
}) {
  const { t } = useTranslation()
  const nodes = slots as Record<string, ReactNode>
  const tokens: Record<string, string> = {}
  const options: Record<string, unknown> = {}
  for (const key of Object.keys(nodes)) {
    tokens[key] = `\u0000${key}\u0000`
    if (key === 'count' && typeof plural === 'number') continue
    options[key] = tokens[key]
  }
  if (typeof plural === 'number') options.count = plural
  let text = String(t(keypath, options as never))
  if (typeof plural === 'number' && tokens.count) {
    text = text.replace(String(plural), tokens.count)
  }
  const parts: ReactNode[] = []
  const pattern = new RegExp(`${String.fromCharCode(0)}([a-zA-Z0-9_]+)${String.fromCharCode(0)}`, 'g')
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const node = nodes[match[1]]
    parts.push(node == null ? '' : node)
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  const Component = Tag as any
  return <Component className={className}>{parts.length ? parts : text}</Component>
}

export default I18nT
