import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { setActivePinia, createPinia } from 'pinia'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { getPublicSettings } from '@/api/auth'
import { checkUpdates } from '@/api/admin/system'
import type { CatalogLayout, PublicSettings } from '@/types'
import { defaultConsoleAppearance } from '@/types/appearance'

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, resolve, reject }
}

function createPublicSettings(overrides: Partial<PublicSettings> = {}): PublicSettings {
  return {
    registration_enabled: false,
    email_verify_enabled: false,
    force_email_on_third_party_signup: false,
    registration_email_suffix_whitelist: [],
    promo_code_enabled: true,
    password_reset_enabled: false,
    invitation_code_enabled: false,
    turnstile_enabled: false,
    turnstile_site_key: '',
    site_name: 'Test Site',
    site_logo: '',
    site_subtitle: '',
    api_base_url: '',
    contact_info: '',
    doc_url: '',
    home_content: '',
    compact_home_enabled: false,
    hide_ccs_import_button: false,
    payment_enabled: false,
    risk_control_enabled: false,
    global_ip_access_control_enabled: false,
    table_default_page_size: 20,
    table_page_size_options: [10, 20, 50, 100],
    custom_menu_items: [],
    custom_endpoints: [],
    linuxdo_oauth_enabled: false,
    wechat_oauth_enabled: false,
    oidc_oauth_enabled: false,
    oidc_oauth_provider_name: 'OIDC',
    github_oauth_enabled: false,
    google_oauth_enabled: false,
    backend_mode_enabled: false,
    version: '1.0.0',
    balance_low_notify_enabled: false,
    account_quota_notify_enabled: false,
    balance_low_notify_threshold: 0,
    channel_monitor_enabled: true,
    channel_monitor_default_interval_seconds: 60,
    available_channels_enabled: false,
    subscription_enabled: true,
    payment_balance_disabled: false,
    model_plaza_enabled: false,
    model_plaza_require_auth: false,
    plugin_management_enabled: false,
    service_quota_enabled: false,
    affiliate_enabled: false,
    ...overrides,
  }
}

// Mock API 模块
vi.mock('@/api/admin/system', () => {
  const checkUpdates = vi.fn()
  return {
    checkUpdates,
    default: { checkUpdates },
  }
})

vi.mock('@/api/auth', () => ({
  getPublicSettings: vi.fn(),
}))

describe('useAppStore', () => {
  it.each([
    [undefined, 'card'], ['card', 'card'], ['list', 'list'], ['both', 'both'], ['invalid', 'card'],
  ])('resolves both layout settings from first paint (%s)', (stored, expected) => {
    const layout = stored as CatalogLayout | undefined
    window.__APP_CONFIG__ = createPublicSettings({ available_channels_layout: layout, model_plaza_layout: layout })
    const store = useAppStore()
    expect(store.availableChannelsLayout).toBe('card')
    expect(store.modelPlazaLayout).toBe('card')
    expect(store.initFromInjectedConfig()).toBe(true)
    expect(store.availableChannelsLayout).toBe(expected)
    expect(store.modelPlazaLayout).toBe(expected)
  })

  it('resets a channel layout choice when its policy changes but keeps the pages independent', async () => {
    const store = useAppStore()
    store.cachedPublicSettings = createPublicSettings({ available_channels_layout: 'both', model_plaza_layout: 'card' })
    store.availableChannelsView = 'list'
    vi.mocked(getPublicSettings).mockResolvedValueOnce(createPublicSettings({
      available_channels_layout: 'both', model_plaza_layout: 'list'
    }))
    await store.fetchPublicSettings(true)
    expect(store.modelPlazaLayout).toBe('list')
    expect(store.availableChannelsView).toBe('list')
    vi.mocked(getPublicSettings).mockResolvedValueOnce(createPublicSettings({
      available_channels_layout: 'card', model_plaza_layout: 'both'
    }))
    await store.fetchPublicSettings(true)
    expect(store.availableChannelsLayout).toBe('card')
    expect(store.modelPlazaLayout).toBe('both')
    expect(store.availableChannelsView).toBe('card')
  })

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
    localStorage.clear()
    vi.mocked(getPublicSettings).mockReset()
    // 清除 window.__APP_CONFIG__
    delete (window as any).__APP_CONFIG__
  })

  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
  })

  // --- Toast 消息管理 ---

  // docs/UI_INTERACTION.md: saving appearance updates this administrator
  // immediately, including when an older public-settings request is pending.
  it('applies saved appearance immediately and preserves it against an older request', async () => {
    const store = useAppStore()
    const deferred = createDeferred<PublicSettings>()
    vi.mocked(getPublicSettings).mockReturnValueOnce(deferred.promise)
    const pending = store.fetchPublicSettings()
    const saved = { ...defaultConsoleAppearance(), card_transparency: 45 }
    store.applyConsoleAppearance(saved)
    expect(store.consoleAppearance).toEqual(saved)
    deferred.resolve(createPublicSettings({ console_appearance: defaultConsoleAppearance() }))
    await expect(pending).resolves.toBeNull()
    expect(store.consoleAppearance).toEqual(saved)
  })

  it('keeps saved appearance aligned in cached public settings and injected configuration', async () => {
    const store = useAppStore()
    vi.mocked(getPublicSettings).mockResolvedValueOnce(createPublicSettings())
    await store.fetchPublicSettings()
    const saved = { ...defaultConsoleAppearance(), card_transparency: 60 }
    store.applyConsoleAppearance(saved)
    expect(store.cachedPublicSettings?.console_appearance).toEqual(saved)
    expect(window.__APP_CONFIG__?.console_appearance).toEqual(saved)
  })

  describe('Toast 消息管理', () => {
    it('showSuccess 创建 success 类型 toast', () => {
      const store = useAppStore()
      const id = store.showSuccess('操作成功')

      expect(id).toMatch(/^toast-/)
      expect(store.toasts).toHaveLength(1)
      expect(store.toasts[0].type).toBe('success')
      expect(store.toasts[0].message).toBe('操作成功')
    })

    it('showError 创建 error 类型 toast', () => {
      const store = useAppStore()
      store.showError('出错了')

      expect(store.toasts).toHaveLength(1)
      expect(store.toasts[0].type).toBe('error')
      expect(store.toasts[0].message).toBe('出错了')
    })

    it('showWarning 创建 warning 类型 toast', () => {
      const store = useAppStore()
      store.showWarning('警告信息')

      expect(store.toasts).toHaveLength(1)
      expect(store.toasts[0].type).toBe('warning')
    })

    it('showInfo 创建 info 类型 toast', () => {
      const store = useAppStore()
      store.showInfo('提示信息')

      expect(store.toasts).toHaveLength(1)
      expect(store.toasts[0].type).toBe('info')
    })

    it('toast 在指定 duration 后自动消失', () => {
      const store = useAppStore()
      store.showSuccess('临时消息', 3000)

      expect(store.toasts).toHaveLength(1)

      vi.advanceTimersByTime(3000)

      expect(store.toasts).toHaveLength(0)
    })

    it('hideToast 移除指定 toast', () => {
      const store = useAppStore()
      const id = store.showSuccess('消息1')
      store.showError('消息2')

      expect(store.toasts).toHaveLength(2)

      store.hideToast(id)

      expect(store.toasts).toHaveLength(1)
      expect(store.toasts[0].type).toBe('error')
    })

    it('clearAllToasts 清除所有 toast', () => {
      const store = useAppStore()
      store.showSuccess('消息1')
      store.showError('消息2')
      store.showWarning('消息3')

      expect(store.toasts).toHaveLength(3)

      store.clearAllToasts()

      expect(store.toasts).toHaveLength(0)
    })

    it('hasActiveToasts 正确反映 toast 状态', () => {
      const store = useAppStore()
      expect(store.hasActiveToasts).toBe(false)

      store.showSuccess('消息')
      expect(store.hasActiveToasts).toBe(true)

      store.clearAllToasts()
      expect(store.hasActiveToasts).toBe(false)
    })

    it('多个 toast 的 ID 唯一', () => {
      const store = useAppStore()
      const id1 = store.showSuccess('消息1')
      const id2 = store.showSuccess('消息2')
      const id3 = store.showSuccess('消息3')

      expect(id1).not.toBe(id2)
      expect(id2).not.toBe(id3)
    })
  })

  // --- 侧边栏 ---

  describe('侧边栏管理', () => {
    it('toggleSidebar 切换折叠状态', () => {
      const store = useAppStore()
      expect(store.sidebarCollapsed).toBe(false)

      store.toggleSidebar()
      expect(store.sidebarCollapsed).toBe(true)

      store.toggleSidebar()
      expect(store.sidebarCollapsed).toBe(false)
    })

    it('setSidebarCollapsed 直接设置状态', () => {
      const store = useAppStore()

      store.setSidebarCollapsed(true)
      expect(store.sidebarCollapsed).toBe(true)

      store.setSidebarCollapsed(false)
      expect(store.sidebarCollapsed).toBe(false)
    })

    it('sidebarScrollTop 默认为 0 且可读写', () => {
      const store = useAppStore()
      expect(store.sidebarScrollTop).toBe(0)

      store.sidebarScrollTop = 256
      expect(store.sidebarScrollTop).toBe(256)

      store.sidebarScrollTop = 0
      expect(store.sidebarScrollTop).toBe(0)
    })

    it('toggleMobileSidebar 切换移动端状态', () => {
      const store = useAppStore()
      expect(store.mobileOpen).toBe(false)

      store.toggleMobileSidebar()
      expect(store.mobileOpen).toBe(true)

      store.toggleMobileSidebar()
      expect(store.mobileOpen).toBe(false)
    })
  })

  // --- Loading 状态 ---

  describe('Loading 状态管理', () => {
    it('setLoading 管理引用计数', () => {
      const store = useAppStore()
      expect(store.loading).toBe(false)

      store.setLoading(true)
      expect(store.loading).toBe(true)

      store.setLoading(true) // 两次 true
      expect(store.loading).toBe(true)

      store.setLoading(false) // 第一次 false，计数还是 1
      expect(store.loading).toBe(true)

      store.setLoading(false) // 第二次 false，计数为 0
      expect(store.loading).toBe(false)
    })

    it('setLoading(false) 不会使计数为负', () => {
      const store = useAppStore()

      store.setLoading(false)
      store.setLoading(false)
      expect(store.loading).toBe(false)

      store.setLoading(true)
      expect(store.loading).toBe(true)

      store.setLoading(false)
      expect(store.loading).toBe(false)
    })

    it('withLoading 自动管理 loading 状态', async () => {
      const store = useAppStore()

      const result = await store.withLoading(async () => {
        expect(store.loading).toBe(true)
        return 'done'
      })

      expect(result).toBe('done')
      expect(store.loading).toBe(false)
    })

    it('withLoading 错误时也恢复 loading 状态', async () => {
      const store = useAppStore()

      await expect(
        store.withLoading(async () => {
          throw new Error('操作失败')
        })
      ).rejects.toThrow('操作失败')

      expect(store.loading).toBe(false)
    })

    it('withLoadingAndError 错误时显示 toast 并返回 null', async () => {
      const store = useAppStore()

      const result = await store.withLoadingAndError(async () => {
        throw new Error('网络错误')
      })

      expect(result).toBeNull()
      expect(store.loading).toBe(false)
      expect(store.toasts).toHaveLength(1)
      expect(store.toasts[0].type).toBe('error')
    })
  })

  // --- reset ---

  describe('reset', () => {
    it('重置所有 UI 状态', () => {
      const store = useAppStore()

      store.setSidebarCollapsed(true)
      store.setLoading(true)
      store.showSuccess('消息')

      store.reset()

      expect(store.sidebarCollapsed).toBe(false)
      expect(store.loading).toBe(false)
      expect(store.toasts).toHaveLength(0)
    })
  })

  // --- 公开设置 ---

  describe('公开设置加载', () => {
    it('并发调用复用并等待同一个请求，包括 force 调用', async () => {
      const deferred = createDeferred<PublicSettings>()
      vi.mocked(getPublicSettings).mockReturnValue(deferred.promise)
      const settings = createPublicSettings({ payment_enabled: true })
      const store = useAppStore()

      const first = store.fetchPublicSettings()
      const second = store.fetchPublicSettings()
      const forced = store.fetchPublicSettings(true)

      expect(getPublicSettings).toHaveBeenCalledTimes(1)

      const settled = vi.fn()
      void first.then(settled)
      void second.then(settled)
      void forced.then(settled)
      await Promise.resolve()
      expect(settled).not.toHaveBeenCalled()

      deferred.resolve(settings)
      await expect(Promise.all([first, second, forced])).resolves.toEqual([
        settings,
        settings,
        settings,
      ])
      expect(store.publicSettingsLoaded).toBe(true)
      expect(store.cachedPublicSettings?.payment_enabled).toBe(true)
    })

    it.each(['before', 'after'])('invalidates a pre-save response resolving %s the new monitor mode', async (order) => {
      const old = createDeferred<PublicSettings>()
      const fresh = createDeferred<PublicSettings>()
      vi.mocked(getPublicSettings).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
      const store = useAppStore()
      const oldRequest = store.fetchPublicSettings()
      store.clearPublicSettingsCache()
      expect(window.__APP_CONFIG__).toBeUndefined()
      const freshRequest = store.fetchPublicSettings(true)
      expect(getPublicSettings).toHaveBeenCalledTimes(2)
      const staleSettings = createPublicSettings({ channel_monitor_mode: 'v1' })
      const savedSettings = createPublicSettings({ channel_monitor_mode: 'v3' })
      if (order === 'before') {
        old.resolve(staleSettings)
        await expect(oldRequest).resolves.toBeNull()
        expect(store.cachedPublicSettings).toBeNull()
        const concurrentRefresh = store.fetchPublicSettings(true)
        expect(getPublicSettings).toHaveBeenCalledTimes(2)
        fresh.resolve(savedSettings)
        await expect(concurrentRefresh).resolves.toEqual(savedSettings)
      }
      fresh.resolve(savedSettings)
      await expect(freshRequest).resolves.toEqual(savedSettings)
      if (order === 'after') {
        old.resolve(staleSettings)
        await expect(oldRequest).resolves.toBeNull()
      }
      expect(store.cachedPublicSettings?.channel_monitor_mode).toBe('v3')
      expect(window.__APP_CONFIG__?.channel_monitor_mode).toBe('v3')
      expect(store.publicSettingsLoaded).toBe(true)
    })

    it('force 在无活动请求时绕过缓存，刷新期间的普通调用等待刷新结果', async () => {
      const initial = createPublicSettings({ site_name: 'Initial Site' })
      vi.mocked(getPublicSettings).mockResolvedValueOnce(initial)
      const store = useAppStore()
      await store.fetchPublicSettings()

      const deferred = createDeferred<PublicSettings>()
      const updated = createPublicSettings({ site_name: 'Updated Site' })
      vi.mocked(getPublicSettings).mockReturnValueOnce(deferred.promise)

      const refresh = store.fetchPublicSettings(true)
      const duringRefresh = store.fetchPublicSettings()

      expect(getPublicSettings).toHaveBeenCalledTimes(2)

      deferred.resolve(updated)
      await expect(Promise.all([refresh, duringRefresh])).resolves.toEqual([updated, updated])
      expect(store.siteName).toBe('Updated Site')

      await expect(store.fetchPublicSettings()).resolves.toEqual(updated)
      expect(getPublicSettings).toHaveBeenCalledTimes(2)
    })

    it('并发请求失败时所有调用得到 null，且不会标记设置已加载', async () => {
      const deferred = createDeferred<PublicSettings>()
      vi.mocked(getPublicSettings).mockReturnValue(deferred.promise)
      expectConsoleDiagnostic('error', 'Failed to fetch public settings:')
      const store = useAppStore()

      const first = store.fetchPublicSettings()
      const second = store.fetchPublicSettings()
      deferred.reject(new Error('network unavailable'))

      await expect(Promise.all([first, second])).resolves.toEqual([null, null])
      expect(getPublicSettings).toHaveBeenCalledTimes(1)
      expect(store.publicSettingsLoaded).toBe(false)
      expect(store.cachedPublicSettings).toBeNull()
    })

    it('从 window.__APP_CONFIG__ 初始化', () => {
      const windowAny = window as any
      windowAny.__APP_CONFIG__ = {
        site_name: 'TestSite',
        site_logo: '/logo.png',
        version: '1.0.0',
        contact_info: 'test@test.com',
        api_base_url: 'https://api.test.com',
        doc_url: 'https://docs.test.com',
      }

      const store = useAppStore()
      const result = store.initFromInjectedConfig()

      expect(result).toBe(true)
      expect(store.siteName).toBe('TestSite')
      expect(store.siteLogo).toBe('/logo.png')
      expect(store.siteVersion).toBe('1.0.0')
      expect(store.publicSettingsLoaded).toBe(true)
    })

    it('无注入配置时返回 false', () => {
      const store = useAppStore()
      const result = store.initFromInjectedConfig()

      expect(result).toBe(false)
      expect(store.publicSettingsLoaded).toBe(false)
    })

    it('clearPublicSettingsCache 清除缓存', () => {
      const windowAny = window as any
      windowAny.__APP_CONFIG__ = { site_name: 'Test' }
      const store = useAppStore()
      store.initFromInjectedConfig()

      expect(store.publicSettingsLoaded).toBe(true)

      store.clearPublicSettingsCache()

      expect(store.publicSettingsLoaded).toBe(false)
      expect(store.cachedPublicSettings).toBeNull()
    })

    it('fetchPublicSettings(force) 会同步更新运行时注入配置', async () => {
      vi.mocked(getPublicSettings).mockResolvedValue({
        registration_enabled: false,
        email_verify_enabled: false,
        registration_email_suffix_whitelist: [],
        promo_code_enabled: true,
        password_reset_enabled: false,
        invitation_code_enabled: false,
        turnstile_enabled: false,
        turnstile_site_key: '',
        site_name: 'Updated Site',
        site_logo: '',
        site_subtitle: '',
        api_base_url: '',
        contact_info: '',
        doc_url: '',
        home_content: '',
        compact_home_enabled: false,
        hide_ccs_import_button: false,
        purchase_subscription_enabled: false,
        purchase_subscription_url: '',
        table_default_page_size: 1000,
        table_page_size_options: [20, 100, 1000],
        custom_menu_items: [],
        custom_endpoints: [],
        linuxdo_oauth_enabled: false,
        backend_mode_enabled: false,
        version: '1.0.0'
      })

      const store = useAppStore()
      await store.fetchPublicSettings(true)

      expect((window as any).__APP_CONFIG__.table_default_page_size).toBe(1000)
      expect((window as any).__APP_CONFIG__.table_page_size_options).toEqual([20, 100, 1000])
      expect(localStorage.getItem('table-page-size')).toBeNull()
      expect(localStorage.getItem('table-page-size-source')).toBeNull()
    })
  })

  describe('版本信息', () => {
    it('非管理员调用 fetchVersion 不会请求更新接口', async () => {
      vi.mocked(checkUpdates).mockReset()
      const store = useAppStore()
      const result = await store.fetchVersion()

      expect(result).toBeNull()
      expect(checkUpdates).not.toHaveBeenCalled()
    })

    it('管理员可以拉取版本，登出后清空缓存', async () => {
      vi.mocked(checkUpdates).mockResolvedValue({
        current_version: '0.1.177',
        latest_version: '0.1.178',
        has_update: true,
        build_type: 'release',
        cached: false,
      })
      const authStore = useAuthStore()
      authStore.user = { role: 'admin' } as never
      const store = useAppStore()

      const result = await store.fetchVersion()
      expect(result?.current_version).toBe('0.1.177')
      expect(store.currentVersion).toBe('0.1.177')
      expect(checkUpdates).toHaveBeenCalledTimes(1)

      authStore.user = { role: 'user' } as never
      await Promise.resolve()

      expect(store.currentVersion).toBe('')
      expect(store.hasUpdate).toBe(false)
      expect(store.versionLoaded).toBe(false)
    })

    it('登出后丢弃尚未返回的版本请求', async () => {
      const deferred = createDeferred<{
        current_version: string
        latest_version: string
        has_update: boolean
        build_type: string
        cached: boolean
      }>()
      vi.mocked(checkUpdates).mockReturnValue(deferred.promise)
      const authStore = useAuthStore()
      authStore.user = { role: 'admin' } as never
      const store = useAppStore()

      const pending = store.fetchVersion()
      await Promise.resolve()
      authStore.user = { role: 'user' } as never
      deferred.resolve({
        current_version: '0.1.177',
        latest_version: '0.1.178',
        has_update: true,
        build_type: 'release',
        cached: false,
      })

      await expect(pending).resolves.toBeNull()
      expect(store.currentVersion).toBe('')
      expect(store.versionLoaded).toBe(false)
      expect(store.hasUpdate).toBe(false)
    })

    it('invalidateVersionCheck 保留当前版本并作废检查结果', async () => {
      vi.mocked(checkUpdates).mockResolvedValue({
        current_version: '0.1.177',
        latest_version: '0.1.178',
        has_update: true,
        build_type: 'release',
        cached: false,
      })
      const authStore = useAuthStore()
      authStore.user = { role: 'admin' } as never
      const store = useAppStore()
      await store.fetchVersion()

      store.invalidateVersionCheck()

      expect(store.currentVersion).toBe('0.1.177')
      expect(store.latestVersion).toBe('0.1.178')
      expect(store.hasUpdate).toBe(false)
      expect(store.versionLoaded).toBe(false)
    })
  })
})
