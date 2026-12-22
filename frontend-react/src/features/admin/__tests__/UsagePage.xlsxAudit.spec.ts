import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// xlsx is pinned to the patched local tarball and only used for writer output.
// Guard the parse/writer boundary, package pin and audit exception ledger.
describe('UsagePage xlsx audit exception', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const frontendRoot = resolve(here, '../../../..')
  const srcRoot = resolve(frontendRoot, 'src')
  const packageJsonPath = resolve(frontendRoot, 'package.json')
  const auditExceptionsPath = resolve(frontendRoot, '../.github/audit-exceptions.yml')
  const guardFile = resolve(here, 'UsagePage.xlsxAudit.spec.ts')

  const XLSX_SPECIFIER = /['"]xlsx['"]/
  const XLSX_PARSE_PATTERNS = [
    /XLSX\s*\.\s*read[A-Za-z]*\s*\(/,
    /\breadFile[A-Za-z]*\s*\(/,
    /\bsheet_to_[A-Za-z0-9_]+\s*\(/,
  ]

  const collectSourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const fullPath = resolve(dir, entry.name)
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : collectSourceFiles(fullPath)
      if (!entry.isFile() || !/\.(ts|tsx)$/.test(entry.name)) return []
      return fullPath === guardFile ? [] : [fullPath]
    })

  it('parses no spreadsheet input anywhere under frontend-react/src', async () => {
    const offenders: string[] = []
    const files = collectSourceFiles(srcRoot)
    for (let offset = 0; offset < files.length; offset += 32) {
      const sources = await Promise.all(files.slice(offset, offset + 32).map(async file => ({
        file,
        source: await readFile(file, 'utf8'),
      })))
      for (const { file, source } of sources) {
        if (!XLSX_SPECIFIER.test(source)) continue
        for (const pattern of XLSX_PARSE_PATTERNS) {
          if (pattern.test(source)) offenders.push(`${relative(frontendRoot, file)}: ${pattern.source}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('pins no audit exceptions in frontend-react/package.json', () => {
    const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
    expect(pkg.pnpm?.auditConfig?.ignoreCves ?? []).toEqual([])
    expect(pkg.dependencies.xlsx).toBe('file:third-party/xlsx-0.20.3.tgz')
  })

  it('keeps xlsx out of the audit exception ledger', () => {
    const ledger = readFileSync(auditExceptionsPath, 'utf8')
    expect(ledger).toMatch(/^version:\s*1$/m)
    expect(ledger).not.toMatch(/\bxlsx\b/i)
  })
})
