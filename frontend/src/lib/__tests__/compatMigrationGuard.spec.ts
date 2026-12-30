import { readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import baseline from '../../compat-baseline.json'

// The Vue-style compatibility layer is retired file by file. New code must use
// React state and effects; the baseline only shrinks as files are converted.
const here = dirname(fileURLToPath(import.meta.url))
const srcRoot = resolve(here, '../..')
const compatModules = new Set(['lib/compatRuntime.ts', 'lib/compatServices.ts'])
const IMPORT_PATTERN = /from\s+['"]@\/lib\/compat(?:Runtime|Services)['"]/

function collectSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : collectSourceFiles(full)
    if (!/\.(ts|tsx)$/.test(entry.name) || /\.(spec|test)\.(ts|tsx)$/.test(entry.name)) return []
    return [full]
  })
}

const consumers = collectSourceFiles(srcRoot)
  .map(file => relative(srcRoot, file).split(sep).join('/'))
  .filter(path => !compatModules.has(path))
  .filter(path => IMPORT_PATTERN.test(readFileSync(resolve(srcRoot, path), 'utf8')))
  .sort()

describe('compat runtime migration guard', () => {
  it('only the recorded baseline files import the compatibility layer', () => {
    const recorded = new Set(baseline as string[])
    const actual = new Set(consumers)
    const added = consumers.filter(path => !recorded.has(path))
    const stale = [...recorded].filter(path => !actual.has(path)).sort()
    expect(added, 'new files must use React hooks/state instead of compatRuntime/compatServices').toEqual([])
    expect(stale, 'converted files must be removed from src/compat-baseline.json').toEqual([])
  })

  it('keeps the baseline list unique and sorted', () => {
    const list = baseline as string[]
    expect(new Set(list).size).toBe(list.length)
    expect([...list].sort()).toEqual(list)
  })
})
