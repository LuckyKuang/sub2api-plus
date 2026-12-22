import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('PWA manifest contract', () => {
  it('links the React manifest and keeps it aligned with Vue', () => {
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'public/manifest.webmanifest'), 'utf8'))
    const vueManifest = JSON.parse(readFileSync(resolve(process.cwd(), '../frontend/public/manifest.webmanifest'), 'utf8'))
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')

    expect(manifest).toMatchObject({
      name: 'Sub2API Plus',
      short_name: 'Sub2API Plus',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      icons: [{ src: '/logo.svg', sizes: 'any', type: 'image/svg+xml' }],
    })
    expect(manifest).toEqual(vueManifest)
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />')
    expect(existsSync(resolve(process.cwd(), 'public/logo.svg'))).toBe(true)
  })
})
