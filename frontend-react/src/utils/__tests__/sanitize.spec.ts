import { describe, expect, it } from 'vitest'

import { sanitizeSvg } from '../sanitize'

describe('sanitizeSvg', () => {
  // Success: safe vector artwork and filters survive. Failure/boundary: empty and
  // malformed input is safe. Security: executable elements, attributes and URLs
  // are removed. Side effects: input strings remain unchanged.
  it.each(['', undefined, null])('returns an empty string for %s', input => {
    expect(sanitizeSvg(input as string)).toBe('')
  })

  it('preserves safe SVG shapes, namespaces and filter definitions', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><filter id="blur"><feGaussianBlur stdDeviation="2"/></filter></defs><circle cx="5" cy="5" r="4" fill="#fff" filter="url(#blur)"/></svg>'
    const result = sanitizeSvg(svg)

    const document = new DOMParser().parseFromString(result, 'image/svg+xml')
    expect(document.querySelector('parsererror')).toBeNull()
    expect(document.documentElement.getAttribute('viewBox')).toBe('0 0 10 10')
    expect(document.querySelectorAll('filter')).toHaveLength(1)
    expect(document.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')).toBe('2')
    expect(document.querySelector('circle')?.getAttribute('fill')).toBe('#fff')
  })

  it.each([
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="2"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="2" onclick="alert(2)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><text>x</text></a></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:text/html,<script>alert(1)</script>"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe src="https://evil.test"></iframe></foreignObject></svg>',
  ])('removes executable content from %s', svg => {
    const result = sanitizeSvg(svg)
    expect(result).not.toMatch(/<script|<iframe|<foreignObject|javascript:|onload=|onclick=/i)
    expect(result).not.toContain('alert(1)')
  })

  it('removes event attributes while retaining safe siblings', () => {
    const result = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><g><path d="M0 0h10v10z"/><animate onbegin="alert(1)" attributeName="opacity"/></g></svg>')
    const document = new DOMParser().parseFromString(result, 'image/svg+xml')
    expect(document.querySelector('path')?.getAttribute('d')).toBe('M0 0h10v10z')
    expect(result).not.toMatch(/onload|onbegin|alert\(/i)
  })

  it('recovers from malformed SVG without returning executable markup', () => {
    const result = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle')
    expect(result).not.toMatch(/<script|alert\(/i)
    expect(result).toMatch(/^<svg/)
  })

  it('does not mutate the source string', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>'
    const original = svg
    sanitizeSvg(svg)
    expect(svg).toBe(original)
  })
})
