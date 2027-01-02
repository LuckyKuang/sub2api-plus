import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const frontendRoot = resolve(__dirname, '../../../..')
const stripeConsumers = [
  'src/features/payment/StripePaymentPage.tsx',
  'src/features/payment/StripePopupPage.tsx',
]

function readFrontendFile(path: string): string {
  return readFileSync(resolve(frontendRoot, path), 'utf8')
}

describe('Stripe lazy-loading contract', () => {
  it.each(stripeConsumers)('%s uses the side-effect-free Stripe loader', (path) => {
    const source = readFrontendFile(path)

    expect(source).toContain("await import('@stripe/stripe-js/pure')")
    expect(source).not.toMatch(/await import\(['"]@stripe\/stripe-js['"]\)/)
  })

  // The legacy inline component is not part of the React tree; every React
  // consumer in src must still keep the side-effectful entry out of the graph.
  it('keeps every React Stripe consumer on the side-effect-free loader', () => {
    let offenders: string[] = []
    try {
      offenders = execFileSync('git', ['grep', '-lE', "await import\\(['\"]@stripe/stripe-js['\"]\\)", '--', 'src'], { cwd: frontendRoot, encoding: 'utf8' })
        .split(/\r?\n/)
        .filter(Boolean)
        .filter(path => !path.includes('__tests__') && !/\.(test|spec)\.(ts|tsx)$/.test(path))
    } catch (error: any) {
      if (error.status !== 1) throw error
    }

    expect(offenders).toEqual([])
  })

  it('keeps Stripe out of the shared vendor chunk', () => {
    const viteConfig = readFrontendFile('vite.config.ts')
    const stripeRule = viteConfig.indexOf("id.includes('/@stripe/')")
    const chartRule = viteConfig.indexOf("id.includes('/chart.js/')")
    const fallback = viteConfig.indexOf('return undefined', stripeRule)

    expect(stripeRule).toBeGreaterThan(-1)
    expect(chartRule).toBeGreaterThan(stripeRule)
    expect(fallback).toBeGreaterThan(stripeRule)
    expect(viteConfig.slice(stripeRule, fallback)).toContain("return 'vendor-stripe'")
  })
})
