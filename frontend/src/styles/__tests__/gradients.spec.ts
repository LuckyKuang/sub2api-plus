import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function filesWithExtension(dir: string, extension: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules') continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...filesWithExtension(full, extension))
    else if (entry.endsWith(extension)) out.push(full)
  }
  return out
}

const rel = (file: string) => relative(srcRoot, file).replaceAll('\\', '/')

// Solid-only palette: no gradients are allowed in CSS, Tailwind utilities,
// Canvas chart fills or inline SVG. Primary actions, active navigation, the
// current pager, progress bars, the recommended badge, charts, health bands
// and platform marks all render as single-tone flat colors.
describe('solid-only palette', () => {
  it('ships no CSS gradients or gradient variables', () => {
    const offenders: string[] = []
    for (const file of filesWithExtension(srcRoot, '.css')) {
      const content = readFileSync(file, 'utf8')
      if (/gradient\(/.test(content) || /--brand-gradient/.test(content) || /--tw-gradient/.test(content)) {
        offenders.push(rel(file))
      }
    }
    expect(offenders).toEqual([])
  })

  it('ships no gradient utility classes, canvas gradients or SVG gradient defs', () => {
    const offenders: string[] = []
    for (const extension of ['.ts', '.tsx']) {
      for (const file of filesWithExtension(srcRoot, extension)) {
        const content = readFileSync(file, 'utf8')
        if (/bg-(?:linear|gradient|radial|conic)-|createLinearGradient|chartGradient|var\(--brand-gradient\)|linearGradient|radialGradient/.test(content)) {
          offenders.push(rel(file))
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('renders text-gradient as flat theme text instead of a gradient clip', () => {
    const utilities = readFileSync(resolve(srcRoot, 'styles/tailwind-utilities.css'), 'utf8')
    expect(utilities).toMatch(/\.text-gradient \{\s*color: var\(--surface-text\);\s*\}/)
    expect(utilities).not.toMatch(/\.text-gradient[^{]*\{[^}]*background-clip/)
  })
})
