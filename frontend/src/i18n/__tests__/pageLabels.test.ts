import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import en from '../locales/en'
import zh from '../locales/zh'

// OpenSpec 3.17. Both locales must render text for literal page labels.
// Missing keys and namespace objects leak implementation details into the UI.
// Dynamic labels and calls with explicit fallback copy have separate contracts.
// Read the dictionaries directly without changing language or browser storage.
const pages = resolve(process.cwd(), 'src')
const labels = new Set<string>()
for (const file of readdirSync(pages, { recursive: true, encoding: 'utf8' })) {
  if (!file.endsWith('.tsx') || /__tests__|\.(test|spec)\./.test(file)) continue
  const source = readFileSync(resolve(pages, file), 'utf8')
  // An English fallback can hide a broken management-page key in both
  // languages. It must not exempt a literal label from the dictionary check.
  if (file.startsWith('features/admin/')) {
    for (const match of source.matchAll(/\bt\(['"]([\w.-]+)['"]\s*,\s*\{\s*defaultValue/g)) labels.add(match[1]!)
  }
  for (const match of source.matchAll(/\bt\(['"]([\w.-]+)['"]\s*(?:\)|,\s*\{(?!\s*defaultValue))/g)) {
    labels.add(match[1]!)
  }
}

for (const [language, messages] of Object.entries({ en, zh })) {
  it(`renders string labels in ${language} across public, user and admin pages`, () => {
    const broken = [...labels].filter(key => {
      const value = key.split('.').reduce<unknown>((parent, part) =>
        parent && typeof parent === 'object' ? (parent as Record<string, unknown>)[part] : undefined, messages)
      return typeof value !== 'string' || !value.trim()
    })
    expect(broken.sort()).toEqual([])
  })
}
