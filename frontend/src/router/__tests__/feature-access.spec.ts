import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RouteRecordRaw } from 'vue-router'
import { i18n } from '@/i18n'
import en from '@/i18n/locales/en'

type NavigationGuard = (
  to: Record<string, any>,
  from: Record<string, any>,
  next: ReturnType<typeof vi.fn>
) => Promise<void>

const routerHarness = vi.hoisted(() => ({
  guard: null as NavigationGuard | null,
  routes: [] as RouteRecordRaw[],
}))

const authStore = vi.hoisted(() => ({
  checkAuth: vi.fn(),
  isAuthenticated: true,
  isAdmin: false,
  isSimpleMode: false,
  hasPendingAuthSession: false,
}))

const appStore = vi.hoisted(() => ({
  siteName: 'Sub2API',
  backendModeEnabled: false,
  publicSettingsLoaded: false,
  cachedPublicSettings: null as null | {
    channel_monitor_enabled?: boolean
    channel_monitor_mode?: string
    payment_enabled?: boolean
    risk_control_enabled?: boolean
    global_ip_access_control_enabled?: boolean
    subscription_enabled?: boolean
    promo_code_enabled?: boolean
    custom_menu_items?: []
  },
  fetchPublicSettings: vi.fn(),
}))

const asyncImageAccess = vi.hoisted(() => ({
  canUseAsyncImage: { value: false },
  refreshAsyncImageAccess: vi.fn(),
}))

vi.mock('vue-router', () => ({
  createWebHistory: vi.fn(() => ({})),
  createRouter: vi.fn(({ routes }: { routes: RouteRecordRaw[] }) => {
    routerHarness.routes = routes
    return {
      beforeEach: vi.fn((guard: NavigationGuard) => {
        routerHarness.guard = guard
      }),
      afterEach: vi.fn(),
      onError: vi.fn(),
    }
  }),
}))

const getSetupStatus = vi.hoisted(() => vi.fn())
vi.mock('@/api/setup', () => ({ getSetupStatus }))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => authStore,
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => appStore,
}))

vi.mock('@/stores/adminSettings', () => ({
  useAdminSettingsStore: () => ({ customMenuItems: [] }),
}))

vi.mock('@/stores/adminCompliance', () => ({
  useAdminComplianceStore: () => ({
    initialized: true,
    fetchStatus: vi.fn(),
    requireAcknowledgement: vi.fn(),
  }),
}))

vi.mock('@/composables/useNavigationLoading', () => ({
  useNavigationLoadingState: () => ({
    startNavigation: vi.fn(),
    endNavigation: vi.fn(),
    isLoading: { value: false },
  }),
}))

vi.mock('@/composables/useRoutePrefetch', () => ({
  useRoutePrefetch: () => ({
    triggerPrefetch: vi.fn(),
    cancelPendingPrefetch: vi.fn(),
    resetPrefetchState: vi.fn(),
  }),
}))

vi.mock('@/composables/useAsyncImageAccess', () => ({
  useAsyncImageAccess: () => asyncImageAccess,
}))

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function runGuard(meta: Record<string, unknown>, path: string) {
  if (!routerHarness.guard) {
    throw new Error('router guard was not registered')
  }

  const next = vi.fn()
  const navigation = routerHarness.guard(
    {
      path,
      fullPath: path,
      name: 'FeatureRoute',
      params: {},
      meta: { requiresAuth: true, ...meta },
    },
    {},
    next
  )
  return { navigation, next }
}

describe('feature route guard', () => {
  beforeAll(async () => {
    i18n.global.locale.value = 'en'
    i18n.global.setLocaleMessage('en', en)
    await import('@/router')
  })

  beforeEach(() => {
    authStore.isAuthenticated = true
    authStore.isAdmin = false
    authStore.isSimpleMode = false
    appStore.publicSettingsLoaded = false
    appStore.cachedPublicSettings = null
    appStore.fetchPublicSettings.mockReset()
    asyncImageAccess.canUseAsyncImage.value = false
    asyncImageAccess.refreshAsyncImageAccess.mockReset()
    asyncImageAccess.refreshAsyncImageAccess.mockResolvedValue(false)
    getSetupStatus.mockReset()
    getSetupStatus.mockResolvedValue({ needs_setup: true })
  })

  it.each([
    ['v1', false, undefined], ['v1', true, undefined], ['v2', false, undefined],
    ['v2', true, undefined], ['v3', false, undefined], ['v3', true, undefined],
  ])('guards the actual monitor route for mode %s and admin %s', async (mode, admin, target) => {
    authStore.isAdmin = admin
    appStore.fetchPublicSettings.mockImplementation(async () => {
      appStore.cachedPublicSettings = { channel_monitor_enabled: true, channel_monitor_mode: mode }
      appStore.publicSettingsLoaded = true
    })
    const { navigation, next } = runGuard({}, '/monitor')
    await navigation
    expect(appStore.fetchPublicSettings).toHaveBeenCalledOnce()
    if (target) expect(next).toHaveBeenCalledWith(target)
    else expect(next).toHaveBeenCalledWith()
  })

  it('blocks a monitor route when settings are disabled or unavailable', async () => {
    appStore.fetchPublicSettings.mockResolvedValue(null)
    const { navigation, next } = runGuard({}, '/monitor')
    await navigation
    expect(next).toHaveBeenCalledWith('/dashboard')
  })

  it('refreshes an already cached mode before entering the monitor route', async () => {
    appStore.publicSettingsLoaded = true
    appStore.cachedPublicSettings = { channel_monitor_enabled: true, channel_monitor_mode: 'v3' }
    appStore.fetchPublicSettings.mockImplementation(async () => {
      appStore.cachedPublicSettings = { channel_monitor_enabled: true, channel_monitor_mode: 'v2' }
    })
    const { navigation, next } = runGuard({}, '/monitor')
    await navigation
    expect(appStore.fetchPublicSettings).toHaveBeenCalledWith(true)
    expect(next).toHaveBeenCalledWith()
  })

  it('waits for the first public-settings request before deciding payment access', async () => {
    const deferred = createDeferred<{ payment_enabled: boolean }>()
    appStore.fetchPublicSettings.mockImplementation(async () => {
      const settings = await deferred.promise
      appStore.cachedPublicSettings = settings
      appStore.publicSettingsLoaded = true
      return settings
    })

    const { navigation, next } = runGuard({ requiresPayment: true }, '/purchase')

    await vi.waitFor(() => expect(appStore.fetchPublicSettings).toHaveBeenCalledTimes(1))
    expect(next).not.toHaveBeenCalled()

    deferred.resolve({ payment_enabled: true })
    await navigation
    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith()
  })

  it.each([undefined, false, true])('requires explicit promo-code enablement (%s)', async (enabled) => {
    authStore.isAdmin = true
    appStore.fetchPublicSettings.mockImplementation(async () => {
      if (enabled === undefined) return null
      appStore.cachedPublicSettings = { promo_code_enabled: enabled }
      appStore.publicSettingsLoaded = true
    })
    const route = routerHarness.routes.find(route => route.path === '/admin/promo-codes')
    expect(route?.meta?.requiresAdmin).toBe(true)
    const { navigation, next } = runGuard(route?.meta ?? {}, '/admin/promo-codes')
    await navigation
    expect(appStore.fetchPublicSettings).toHaveBeenCalledOnce()
    if (enabled === true) expect(next).toHaveBeenCalledWith()
    else expect(next).toHaveBeenCalledWith('/admin/settings')
  })

  it.each([
    ['payment', { requiresPayment: true }, '/purchase'],
    ['risk control', { requiresRiskControl: true }, '/admin/risk-control'],
    ['ip access control', { requiresIpAccessControl: true }, '/admin/ip-access-control'],
    ['subscription', { requiresSubscription: true }, '/subscriptions'],
  ])('does not treat a failed %s settings load as explicitly disabled', async (_name, meta, path) => {
    authStore.isAdmin = meta.requiresRiskControl === true || meta.requiresIpAccessControl === true
    appStore.fetchPublicSettings.mockResolvedValue(null)

    const { navigation, next } = runGuard(meta, path)
    await navigation

    expect(appStore.publicSettingsLoaded).toBe(false)
    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith()
  })

  it.each([
    ['payment', { requiresPayment: true }, { payment_enabled: false }, '/dashboard'],
    [
      'risk control',
      { requiresRiskControl: true },
      { risk_control_enabled: false },
      '/admin/settings',
    ],
    [
      'ip access control',
      { requiresIpAccessControl: true },
      { global_ip_access_control_enabled: false },
      '/admin/settings',
    ],
    ['subscription', { requiresSubscription: true }, { subscription_enabled: false }, '/dashboard'],
  ])('redirects when loaded settings explicitly disable %s', async (_name, meta, settings, target) => {
    authStore.isAdmin = meta.requiresRiskControl === true || meta.requiresIpAccessControl === true
    appStore.cachedPublicSettings = settings
    appStore.publicSettingsLoaded = true

    const { navigation, next } = runGuard(meta, '/feature')
    await navigation

    expect(appStore.fetchPublicSettings).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith(target)
  })

  it('does not redirect a user without an async-capable key away from the image task page', async () => {
    // The page itself reports per-mode availability from the backend, so a
    // batch-only user must still reach it.
    const { navigation, next } = runGuard({}, '/image-tasks')
    await navigation

    expect(asyncImageAccess.refreshAsyncImageAccess).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledWith()
  })

  it('keeps setup reachable when its status fails and redirects once setup is complete', async () => {
    getSetupStatus.mockRejectedValueOnce(new Error('status unavailable'))
    const failed = runGuard({ requiresAuth: false }, '/setup')
    await failed.navigation
    expect(failed.next).toHaveBeenCalledWith()

    getSetupStatus.mockResolvedValueOnce({ needs_setup: false })
    const completed = runGuard({ requiresAuth: false }, '/setup')
    await completed.navigation
    expect(completed.next).toHaveBeenCalledWith('/dashboard')
  })

  it('preserves the intended destination for unauthenticated users and never checks admin compliance', async () => {
    authStore.isAuthenticated = false
    const { navigation, next } = runGuard({ requiresAdmin: true }, '/admin/users')
    await navigation
    expect(next).toHaveBeenCalledWith({ path: '/login', query: { redirect: '/admin/users' } })
    expect(appStore.fetchPublicSettings).not.toHaveBeenCalled()
  })

  it('fails closed only for an explicitly disabled public model plaza', async () => {
    authStore.isAuthenticated = false
    appStore.fetchPublicSettings.mockImplementation(async () => {
      appStore.cachedPublicSettings = { model_plaza_enabled: false, model_plaza_require_auth: true }
      appStore.publicSettingsLoaded = true
    })
    const disabled = runGuard({ requiresAuth: false }, '/model-plaza')
    await disabled.navigation
    expect(disabled.next).toHaveBeenCalledWith('/home')

    appStore.publicSettingsLoaded = false
    appStore.cachedPublicSettings = null
    appStore.fetchPublicSettings.mockImplementation(async () => {
      appStore.cachedPublicSettings = { model_plaza_enabled: true, model_plaza_require_auth: true }
      appStore.publicSettingsLoaded = true
    })
    const protectedPlaza = runGuard({ requiresAuth: false }, '/model-plaza')
    await protectedPlaza.navigation
    expect(protectedPlaza.next).toHaveBeenCalledWith({ path: '/login', query: { redirect: '/model-plaza' } })
  })
})

describe('subscription route guard (opt-out flag)', () => {
  beforeEach(() => {
    authStore.isAuthenticated = true
    authStore.isAdmin = false
    authStore.isSimpleMode = false
    appStore.publicSettingsLoaded = true
    appStore.fetchPublicSettings.mockReset()
  })

  it.each([
    ['missing key', {}],
    ['explicit true', { subscription_enabled: true }],
  ])('lets /subscriptions through when the flag is %s', async (_name, settings) => {
    appStore.cachedPublicSettings = settings

    const { navigation, next } = runGuard({ requiresSubscription: true }, '/subscriptions')
    await navigation

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith()
  })

  it('sends admins to the admin dashboard when subscriptions are disabled', async () => {
    authStore.isAdmin = true
    appStore.cachedPublicSettings = { subscription_enabled: false }

    const { navigation, next } = runGuard({ requiresSubscription: true }, '/subscriptions')
    await navigation

    expect(next).toHaveBeenCalledWith('/admin/dashboard')
  })
})

describe('backend mode route guard', () => {
  beforeEach(() => {
    authStore.isAuthenticated = false
    authStore.isAdmin = false
    authStore.isSimpleMode = false
    authStore.hasPendingAuthSession = false
    appStore.backendModeEnabled = true
    appStore.publicSettingsLoaded = true
    appStore.cachedPublicSettings = null
    appStore.fetchPublicSettings.mockReset()
    getSetupStatus.mockReset()
    getSetupStatus.mockResolvedValue({ needs_setup: true })
  })

  afterEach(() => {
    appStore.backendModeEnabled = false
    authStore.hasPendingAuthSession = false
  })

  it.each([
    ['/login'],
    ['/key-usage'],
    ['/key-usage/prefix/key'],
    ['/setup'],
    ['/payment/result'],
    ['/payment/airwallex'],
    ['/legal'],
    ['/legal/terms'],
    ['/auth/callback'],
    ['/auth/linuxdo/callback'],
    ['/auth/dingtalk/callback'],
    ['/auth/dingtalk/email-completion'],
    ['/auth/oidc/callback'],
    ['/auth/wechat/callback'],
    ['/auth/wechat/payment/callback'],
  ])('allows anonymous access to public path %s', async (path) => {
    const { navigation, next } = runGuard({ requiresAuth: false }, path)
    await navigation
    expect(next).toHaveBeenCalledWith()
  })

  it.each([
    ['/register', true, true],
    ['/email-verify', true, true],
    ['/register', false, false],
    ['/email-verify', false, false],
    ['/dashboard', false, false],
    ['/model-plaza', false, false],
  ])('applies pending-auth rules to %s with pending session %s', async (path, pending, allowed) => {
    authStore.hasPendingAuthSession = pending
    const { navigation, next } = runGuard({ requiresAuth: false }, path)
    await navigation
    if (allowed) expect(next).toHaveBeenCalledWith()
    else expect(next).toHaveBeenCalledWith('/login')
  })

  it('lets authenticated admins through protected routes and blocks non-admin users to login', async () => {
    authStore.isAuthenticated = true
    authStore.isAdmin = true
    const admin = runGuard({ requiresAuth: true }, '/admin/users')
    await admin.navigation
    expect(admin.next).toHaveBeenCalledWith()

    authStore.isAdmin = false
    const user = runGuard({ requiresAuth: true }, '/dashboard')
    await user.navigation
    expect(user.next).toHaveBeenCalledWith('/login')

    const allowedForUser = runGuard({ requiresAuth: true }, '/key-usage')
    await allowedForUser.navigation
    expect(allowedForUser.next).toHaveBeenCalledWith()
  })

  it('keeps non-admin users on login and lets public pages pass for authenticated non-admins', async () => {
    authStore.isAuthenticated = true
    authStore.isAdmin = false
    const login = runGuard({ requiresAuth: false }, '/login')
    await login.navigation
    expect(login.next).toHaveBeenCalledWith()

    const publicPage = runGuard({ requiresAuth: false }, '/key-usage')
    await publicPage.navigation
    expect(publicPage.next).toHaveBeenCalledWith()
  })
})
