import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

describe('PWA manifest contract', () => {
  it('links the manifest and keeps all same-site routes in standalone scope with Plus branding', () => {
    const html = readFileSync(resolve(frontendRoot, 'index.html'), 'utf8')
    const manifest = JSON.parse(readFileSync(resolve(frontendRoot, 'public/manifest.webmanifest'), 'utf8')) as {
      name: string
      short_name: string
      start_url: string
      scope: string
      display: string
      icons: Array<{ src: string; sizes: string; type: string }>
    }

    expect(html).toMatch(/<link\s+rel="manifest"\s+href="\/manifest\.webmanifest"\s*\/>/)
    expect(html).toContain('<title>Sub2API Plus - AI API Gateway</title>')
    expect(manifest.name).toBe('Sub2API Plus')
    expect(manifest.short_name).toBe('Sub2API Plus')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.icons).toContainEqual({ src: '/logo.svg', sizes: 'any', type: 'image/svg+xml' })
  })
})
