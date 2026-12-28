import { describe, expect, it } from 'vitest'
import { accessRedirect, type AccessState } from '../access'

const backendAnonymous: AccessState = {
  isAuthenticated: false,
  isAdmin: false,
  isSimpleMode: false,
  backendModeEnabled: true,
  hasPendingAuthSession: false,
}

describe('backend mode route guard', () => {
  it.each([
    '/key-usage/prefix/key',
    '/payment/airwallex',
    '/legal',
    '/legal/terms',
    '/auth/callback',
    '/auth/linuxdo/callback',
    '/auth/dingtalk/callback',
    '/auth/dingtalk/email-completion',
    '/auth/oidc/callback',
  ])('allows anonymous access to public path %s', (path) => {
    expect(accessRedirect(path, { requiresAuth: false }, backendAnonymous)).toBeNull()
  })

  it.each([
    ['/email-verify', true, true],
    ['/register', false, false],
    ['/dashboard', false, false],
    ['/model-plaza', false, false],
  ] as const)(
    'applies pending-auth rules to %s with pending session %s',
    (path, pending, allowed) => {
      const redirect = accessRedirect(
        path,
        { requiresAuth: false },
        { ...backendAnonymous, hasPendingAuthSession: pending }
      )
      if (allowed) expect(redirect).toBeNull()
      else expect(redirect).toBe('/login')
    }
  )
})
