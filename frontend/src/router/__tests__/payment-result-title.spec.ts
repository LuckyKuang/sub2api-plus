import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import en from '@/i18n/locales/en/misc'
import zh from '@/i18n/locales/zh/misc'
import { Protected, router } from '../index'

const routerRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const statusKeys = ['success', 'subscriptionSuccess', 'processing', 'failed'] as const

describe('/payment/result browser title', () => {
  it('uses a neutral title key while preserving the public result route', () => {
    const source = readFileSync(resolve(routerRoot, 'pageMeta.ts'), 'utf8')
    expect(source).toContain("'/payment/result': { title: 'Payment Result', titleKey: 'payment.result.title' }")
    for (const key of statusKeys) {
      expect(source).not.toContain(`'/payment/result': { title: 'Payment Result', titleKey: 'payment.result.${key}' }`)
    }

    const findRoute = (routes: any[], path: string, parents: any[] = []): any => {
      for (const route of routes) {
        if (route.path === path) return { route, parents }
        const found = route.children ? findRoute(route.children, path, [...parents, route]) : undefined
        if (found) return found
      }
      return undefined
    }
    const paymentRoute = findRoute(router.routes, '/payment/result')
    expect(paymentRoute).toBeDefined()
    expect(paymentRoute.parents.some(parent => parent.element?.type === Protected)).toBe(false)
  })

  it('provides distinct non-empty neutral titles in English and Chinese', () => {
    for (const [locale, messages] of Object.entries({ en, zh })) {
      const title = messages.payment.result.title
      expect(typeof title, `${locale} payment.result.title`).toBe('string')
      expect(title.trim().length, `${locale} payment.result.title`).toBeGreaterThan(0)
      for (const key of statusKeys) {
        expect(title, `${locale} payment.result.title`).not.toBe(messages.payment.result[key])
      }
    }
  })
})
