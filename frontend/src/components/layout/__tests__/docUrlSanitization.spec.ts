import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sanitizeUrl } from '@/utils/url'

// Enforce the shared helper at each link, without the image-only URL exceptions.
// Only absolute web links may survive. Empty or local values must omit the link.
describe('doc_url sanitization', () => {
  for (const [name, path, variable] of [
    ['AppHeader', 'app/AppHeader', 'docs'],
    ['HomeView', 'features/public/HomePage', 'docUrl'],
    ['KeyUsageView', 'features/public/KeyUsagePage', 'docUrl'],
  ]) {
    const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../' + path + '.tsx'), 'utf8')
    it(name + ' imports sanitizeUrl', () => {
      expect(source).toContain("import { sanitizeUrl } from '@/utils/url'")
    })
    it(name + ' applies sanitizeUrl to docUrl', () => {
      expect(source).toContain("const " + variable + " = sanitizeUrl(settings?.doc_url || '')")
      expect(source).toContain('href={' + variable + '}')
      expect(source).not.toContain('href={settings?.doc_url}')
    })
  }
  it('omits relative and image-only sources while preserving absolute documentation paths', () => {
    for (const value of ['', '/docs', '//example.test/docs', 'data:image/png;base64,AA==']) expect(sanitizeUrl(value)).toBe('')
    expect(sanitizeUrl(' https://example.test/docs ')).toBe('https://example.test/docs')
  })
})
