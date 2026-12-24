import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

describe('Markdown sanitization', () => {
  it('keeps formatting and links while removing executable HTML', () => {
    const html = renderMarkdown('**safe** [link](https://example.com)\n<script>alert(1)</script><img src=x onerror=alert(1)>')
    expect(html).toContain('<strong>safe</strong>')
    expect(html).toContain('href="https://example.com"')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
  })
  it('forbids nested documents even when hidden in attributes', () => {
    const html = renderMarkdown('<iframe srcdoc="<script>alert(1)</script>"></iframe>')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('srcdoc')
  })
})
