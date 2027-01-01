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

// Gradient convergence policy: gradients are limited to brand and functional
// roles — brand-gradient primary actions/active navigation/current pager,
// progress bars, logo, recommended badge, chart fills, health bands and
// platform accent bars. Cards, icon tiles, headings and page backgrounds stay
// flat. Custom background image masking is a functional flat-color overlay.
const CSS_GRADIENT_ALLOWLIST = new Set([
  'styles/console.css',
  'styles/product.css',
  'styles/tailwind-utilities.css',
  'components/payment/SubscriptionPlanCard.css',
  'components/common/NavigationProgress.css',
  'features/channel-monitor-v2/RelayPulseMatrix.css',
])

const BRAND_GRADIENT_ALLOWLIST = new Set([
  'styles/console.css',
  'styles/tables.css',
  'styles/tailwind-components.css',
  'components/payment/SubscriptionPlanCard.css',
])

const TS_GRADIENT_ALLOWLIST = new Set([
  'utils/platformColors.ts',
  'utils/latencyHealth.ts',
  'components/admin/usage/UsageTable.tsx',
  'features/user/channelStatus/ChannelStatusV2View.tsx',
])

describe('gradient convergence', () => {
  it('keeps CSS gradients only in brand and functional owners', () => {
    const offenders: string[] = []
    for (const file of filesWithExtension(srcRoot, '.css')) {
      const content = readFileSync(file, 'utf8')
      if (!/gradient\(/.test(content)) continue
      if (!CSS_GRADIENT_ALLOWLIST.has(rel(file))) offenders.push(rel(file))
    }
    expect(offenders).toEqual([])
  })

  it('keeps --brand-gradient for primary actions, active states and the recommended badge only', () => {
    const offenders: string[] = []
    for (const extension of ['.css', '.ts', '.tsx']) {
      for (const file of filesWithExtension(srcRoot, extension)) {
        const content = readFileSync(file, 'utf8')
        if (!content.includes('var(--brand-gradient)')) continue
        if (!BRAND_GRADIENT_ALLOWLIST.has(rel(file))) offenders.push(rel(file))
      }
    }
    expect(offenders).toEqual([])
    const home = readFileSync(resolve(srcRoot, 'features/public/home.css'), 'utf8')
    const templates = readFileSync(resolve(srcRoot, 'styles/templates.css'), 'utf8')
    expect(home).not.toMatch(/gradient\(/)
    expect(templates).not.toMatch(/gradient\(/)
  })

  it('keeps utility gradient classes only on platform bars and data bars', () => {
    const offenders: string[] = []
    for (const extension of ['.ts', '.tsx']) {
      for (const file of filesWithExtension(srcRoot, extension)) {
        const content = readFileSync(file, 'utf8')
        if (!/bg-(?:linear|gradient|radial|conic)-/.test(content)) continue
        if (!TS_GRADIENT_ALLOWLIST.has(rel(file))) offenders.push(rel(file))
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
