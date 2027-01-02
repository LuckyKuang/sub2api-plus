import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sanitizeUrl } from '@/utils/url'

// All three logo surfaces use the same image policy. Relative and data images
// remain displayable. Empty values and non-image data must use the built-in logo.
describe('site_logo sanitization', () => {
  const source = (path: string) => readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../' + path + '.tsx'), 'utf8')
  const sidebar = source('components/layout/AppSidebar')
  const home = source('features/public/HomePage')
  const usage = source('features/public/KeyUsagePage')
  it('AppSidebar imports sanitizeUrl and applies it to siteLogo', () => {
    expect(sidebar).toContain("import { sanitizeUrl } from '@/utils/url'")
    expect(sidebar).toContain("const siteLogo = sanitizeUrl(siteLogoRaw || '',")
  })
  it('HomeView applies sanitizeUrl to siteLogo', () => {
    expect(home).toContain("const siteLogo = sanitizeUrl(settings?.site_logo || defaultLogo || '',")
  })
  it('KeyUsageView applies sanitizeUrl to siteLogo', () => {
    expect(usage).toContain("const siteLogo = sanitizeUrl(settings?.site_logo || storeSiteLogo || '',")
  })
  it('all three pass allowRelative and allowDataUrl options', () => {
    for (const text of [sidebar, home, usage]) {
      expect(text).toMatch(/const siteLogo = sanitizeUrl\(.*allowRelative: true, allowDataUrl: true/)
      expect(text).toContain("src={siteLogo || '/logo.svg'}")
    }
    const options = { allowRelative: true, allowDataUrl: true }
    expect(sanitizeUrl('/brand.svg', options)).toBe('/brand.svg')
    expect(sanitizeUrl('data:image/png;base64,AA==', options)).toBe('data:image/png;base64,AA==')
    expect(sanitizeUrl('data:text/plain,Hello', options)).toBe('')
    expect(sanitizeUrl('', options)).toBe('')
  })
})
