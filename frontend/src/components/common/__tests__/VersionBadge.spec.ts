import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'

import VersionBadge from '../VersionBadge.vue'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { useAppStore, useAuthStore } from '@/stores'

const {
  checkUpdates,
  performUpdate,
  restartService,
  getRollbackVersions,
  rollback,
} = vi.hoisted(() => ({
  checkUpdates: vi.fn(),
  performUpdate: vi.fn(),
  restartService: vi.fn(),
  getRollbackVersions: vi.fn(),
  rollback: vi.fn(),
}))

vi.mock('@/api/admin/system', () => ({
  checkUpdates,
  performUpdate,
  restartService,
  getRollbackVersions,
  rollback,
  default: {
    checkUpdates,
    performUpdate,
    restartService,
    getRollbackVersions,
    rollback,
  },
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

const IconStub = defineComponent({
  props: { name: { type: String, default: '' } },
  template: '<span class="icon" />',
})

const componentPath = resolve(dirname(fileURLToPath(import.meta.url)), '../VersionBadge.vue')
const componentSource = readFileSync(componentPath, 'utf8')

function mountBadge() {
  return mount(VersionBadge, {
    global: {
      plugins: [createPinia()],
      stubs: { Icon: IconStub, FrontendSwitcher: true, transition: true },
    },
  })
}

describe('VersionBadge dropdown width', () => {
  it('keeps the 20rem preferred width for long custom version strings', () => {
    expect(componentSource).toContain('mt-2 w-80')
    expect(componentSource).toContain('version-dropdown glass-surface')
    expect(componentSource).not.toContain("'w-64'")
  })

  it('does not render a static version for non-admins', () => {
    expect(componentSource).not.toContain('Non-admin: Simple static version text')
    expect(componentSource).not.toContain('v-else-if="version"')
    expect(componentSource).toContain('v-if="isAdmin"')
  })
})

describe('VersionBadge admin-only rendering', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.resetAllMocks()
    checkUpdates.mockResolvedValue({
      current_version: '0.1.177',
      latest_version: '0.1.177',
      has_update: false,
      build_type: 'release',
      cached: false,
    })
  })

  it('renders nothing and does not fetch updates for a regular user', async () => {
    const wrapper = mountBadge()
    const authStore = useAuthStore()
    const appStore = useAppStore()
    authStore.user = {
      id: 1,
      username: 'user',
      email: 'user@example.com',
      role: 'user',
      balance: 0,
      concurrency: 1,
      status: 'active',
      allowed_groups: null,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    } as never
    appStore.siteVersion = '9.9.9'
    await nextTick()
    await flushPromises()

    expect(wrapper.text()).not.toContain('v9.9.9')
    expect(wrapper.find('button').exists()).toBe(false)
    expect(checkUpdates).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('fetches and shows the admin version badge only after the user is an admin', async () => {
    const wrapper = mountBadge()
    const authStore = useAuthStore()
    await nextTick()
    expect(wrapper.find('button').exists()).toBe(false)

    authStore.user = {
      id: 2,
      username: 'admin',
      email: 'admin@example.com',
      role: 'admin',
      balance: 0,
      concurrency: 1,
      status: 'active',
      allowed_groups: null,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    } as never
    await flushPromises()

    expect(checkUpdates).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('v0.1.177')
    expect(wrapper.find('button').exists()).toBe(true)
    wrapper.unmount()
  })

  it('removes the badge and clears cached version state when the user loses admin', async () => {
    const wrapper = mountBadge()
    const authStore = useAuthStore()
    const appStore = useAppStore()
    authStore.user = {
      id: 2,
      username: 'admin',
      email: 'admin@example.com',
      role: 'admin',
      balance: 0,
      concurrency: 1,
      status: 'active',
      allowed_groups: null,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    } as never
    await flushPromises()
    expect(wrapper.find('button').exists()).toBe(true)
    expect(appStore.currentVersion).toBe('0.1.177')

    authStore.user = {
      id: 2,
      username: 'admin',
      email: 'admin@example.com',
      role: 'user',
      balance: 0,
      concurrency: 1,
      status: 'active',
      allowed_groups: null,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    } as never
    await nextTick()

    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('v0.1.177')
    expect(appStore.currentVersion).toBe('')
    expect(appStore.versionLoaded).toBe(false)
    wrapper.unmount()
  })

  it('does not call update or restart APIs after losing admin', async () => {
    const wrapper = mountBadge()
    const authStore = useAuthStore()
    authStore.user = {
      id: 2,
      username: 'admin',
      email: 'admin@example.com',
      role: 'admin',
      balance: 0,
      concurrency: 1,
      status: 'active',
      allowed_groups: null,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    } as never
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      handleUpdate: () => Promise<void>
      handleRestart: () => Promise<void>
    }
    authStore.user = {
      id: 2,
      username: 'admin',
      email: 'admin@example.com',
      role: 'user',
      balance: 0,
      concurrency: 1,
      status: 'active',
      allowed_groups: null,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    } as never
    await nextTick()

    await vm.handleUpdate()
    await vm.handleRestart()

    expect(performUpdate).not.toHaveBeenCalled()
    expect(restartService).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('keeps an update error visible and invalidates the cache only after a successful retry', async () => {
    const wrapper = mountBadge()
    const authStore = useAuthStore()
    const appStore = useAppStore()
    authStore.user = { id: 2, role: 'admin' } as never
    await flushPromises()
    await wrapper.get('button').trigger('click')
    const invalidate = vi.spyOn(appStore, 'invalidateVersionCheck')
    performUpdate.mockRejectedValueOnce({ response: { data: { message: 'update rejected' } } })
    const vm = wrapper.vm as unknown as { handleUpdate: () => Promise<void> }
    await vm.handleUpdate()
    expect(wrapper.text()).toContain('update rejected')
    expect(invalidate).not.toHaveBeenCalled()

    let resolveUpdate!: (value: { need_restart: boolean }) => void
    performUpdate.mockReturnValueOnce(new Promise(resolve => { resolveUpdate = resolve }))
    const retry = vm.handleUpdate()
    await vm.handleUpdate()
    expect(performUpdate).toHaveBeenCalledTimes(2)
    resolveUpdate({ need_restart: true })
    await retry
    await nextTick()
    expect(wrapper.text()).not.toContain('update rejected')
    expect(wrapper.text()).toContain('version.updateComplete')
    expect(wrapper.text()).toContain('version.restartNow')
    expect(invalidate).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('preserves rollback selection after failure and prevents duplicate rollback requests', async () => {
    const wrapper = mountBadge()
    const authStore = useAuthStore()
    const appStore = useAppStore()
    authStore.user = { id: 2, role: 'admin' } as never
    appStore.buildType = 'release'
    await flushPromises()
    getRollbackVersions.mockResolvedValue({ versions: [{ version: '0.1.176', published_at: 'invalid' }] })
    const vm = wrapper.vm as unknown as { handleRollback: () => Promise<void> }
    await wrapper.get('button').trigger('click')
    const rollbackToggle = wrapper.findAll('button').find(button => button.text().includes('version.rollback'))!
    await rollbackToggle.trigger('click')
    await flushPromises()
    const version = wrapper.findAll('button').find(button => button.text().includes('v0.1.176'))!
    await version.trigger('click')
    rollback.mockRejectedValueOnce({ message: 'rollback rejected' })
    await vm.handleRollback()
    expect(wrapper.text()).toContain('rollback rejected')
    expect(wrapper.text()).toContain('version.rollbackConfirm')

    let resolveRollback!: (value: { need_restart: boolean }) => void
    rollback.mockReturnValueOnce(new Promise(resolve => { resolveRollback = resolve }))
    const invalidate = vi.spyOn(appStore, 'invalidateVersionCheck')
    const request = vm.handleRollback()
    await vm.handleRollback()
    expect(rollback).toHaveBeenCalledTimes(2)
    expect(rollback).toHaveBeenLastCalledWith('0.1.176')
    resolveRollback({ need_restart: true })
    await request
    await nextTick()
    expect(wrapper.text()).toContain('version.rollbackComplete')
    expect(wrapper.text()).not.toContain('rollback rejected')
    expect(invalidate).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})

describe('VersionBadge states and lifecycle branches', () => {
  const adminUser = {
    id: 2,
    username: 'admin',
    email: 'admin@example.com',
    role: 'admin',
    balance: 0,
    concurrency: 1,
    status: 'active',
    allowed_groups: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.resetAllMocks()
    vi.useRealTimers()
    checkUpdates.mockResolvedValue({
      current_version: '0.1.177',
      latest_version: '0.1.177',
      has_update: false,
      build_type: 'release',
      cached: false,
    })
    performUpdate.mockResolvedValue({ need_restart: true })
    restartService.mockResolvedValue({ message: 'ok' })
    getRollbackVersions.mockResolvedValue({ versions: [] })
    rollback.mockResolvedValue({ need_restart: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function mountAdmin() {
    const wrapper = mountBadge()
    useAuthStore().user = adminUser as never
    await flushPromises()
    return wrapper
  }

  it('opens the dropdown, renders loading, refreshes and closes on outside clicks', async () => {
    const wrapper = await mountAdmin()
    const appStore = useAppStore()
    appStore.versionLoading = true
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('.version-dropdown').exists()).toBe(true)
    expect(wrapper.find('.version-dropdown').text()).not.toContain('version.upToDate')

    appStore.versionLoading = false
    await nextTick()
    expect(wrapper.find('.version-dropdown').text()).toContain('version.upToDate')
    expect(wrapper.text()).toContain('version.upToDate')

    await wrapper.get('button[title="version.refresh"]').trigger('click')
    await flushPromises()
    expect(checkUpdates).toHaveBeenLastCalledWith(true)

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.find('.version-dropdown').exists()).toBe(false)

    await wrapper.get('button').trigger('click')
    await nextTick()
    wrapper.get('.version-dropdown').element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.find('.version-dropdown').exists()).toBe(true)
  })

  it('renders update-available source build with and without release links', async () => {
    const wrapper = await mountAdmin()
    const appStore = useAppStore()
    appStore.currentVersion = '1.0.0'
    appStore.latestVersion = '1.1.0'
    appStore.hasUpdate = true
    appStore.buildType = 'source'
    appStore.releaseInfo = null
    await wrapper.get('button').trigger('click')
    expect(wrapper.text()).toContain('version.sourceModeHint')
    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false)

    appStore.releaseInfo = {
      name: 'r',
      body: '',
      published_at: '',
      html_url: 'https://example.com/release',
    }
    await nextTick()
    expect(wrapper.find('a[href="https://example.com/release"]').exists()).toBe(true)

    appStore.releaseInfo = { ...appStore.releaseInfo, html_url: '#' }
    await nextTick()
    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false)
  })

  it('renders release build update actions, default error messages and restart countdown', async () => {
    const wrapper = await mountAdmin()
    const appStore = useAppStore()
    appStore.currentVersion = '1.0.0'
    appStore.latestVersion = '1.1.0'
    appStore.hasUpdate = true
    appStore.buildType = 'release'
    appStore.releaseInfo = { name: 'r', body: '', published_at: '', html_url: 'https://example.com/release' }
    await wrapper.get('button').trigger('click')

    const reload = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload },
    })
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)

    const vm = wrapper.vm as unknown as {
      handleUpdate: () => Promise<void>
      handleRestart: () => Promise<void>
      checkServiceAndReload: () => Promise<void>
    }

    performUpdate.mockRejectedValueOnce({ message: 'plain failure' })
    await vm.handleUpdate()
    expect(wrapper.text()).toContain('plain failure')
    expect(wrapper.text()).toContain('version.retry')

    performUpdate.mockRejectedValueOnce({})
    await vm.handleUpdate()
    expect(wrapper.text()).toContain('version.updateFailed')

    performUpdate.mockResolvedValueOnce({ need_restart: false })
    await vm.handleUpdate()
    await nextTick()
    expect(wrapper.text()).not.toContain('version.retry')

    performUpdate.mockResolvedValueOnce({ need_restart: true })
    await vm.handleUpdate()
    await nextTick()
    expect(wrapper.text()).toContain('version.updateComplete')

    vi.useFakeTimers()
    restartService.mockResolvedValue({ message: 'ok' })
    const restarting = vm.handleRestart()
    expect(restartService).toHaveBeenCalled()
    await restarting
    expect(wrapper.text()).toContain('version.restarting')
    await vi.advanceTimersByTimeAsync(7000)
    expect(wrapper.text()).toContain('(1s)')
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchMock).toHaveBeenCalledWith('/health', { method: 'GET', cache: 'no-cache' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(reload).toHaveBeenCalled()
    wrapper.unmount()

    fetchMock.mockReset()
    fetchMock.mockRejectedValue(new Error('offline'))
    const wrapper2 = await mountAdmin()
    const vm2 = wrapper2.vm as unknown as { handleRestart: () => Promise<void> }
    await vm2.handleRestart()
    await vi.advanceTimersByTimeAsync(8000)
    expect(fetchMock).toHaveBeenCalled()
    wrapper2.unmount()
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
  })

  it('handles retry waits inside checkServiceAndReload', async () => {
    const wrapper = await mountAdmin()
    const reload = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload },
    })
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers()

    const vm = wrapper.vm as unknown as { checkServiceAndReload: () => Promise<void> }
    const task = vm.checkServiceAndReload()
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(1000)
    await task
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(reload).toHaveBeenCalledTimes(1)
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    wrapper.unmount()
  })

  it('renders source-build rollback hint and toggles the panel', async () => {
    const wrapper = await mountAdmin()
    const appStore = useAppStore()
    appStore.buildType = 'source'
    appStore.releaseInfo = null
    await wrapper.get('button').trigger('click')
    const rollbackToggle = wrapper.findAll('button').find((button) => button.text().includes('version.rollback'))!
    await rollbackToggle.trigger('click')
    expect(wrapper.text()).toContain('version.rollbackSourceHint')
    expect(getRollbackVersions).not.toHaveBeenCalled()
    await wrapper.findAll('button').find((button) => button.text().includes('version.rollback'))!.trigger('click')
    await nextTick()
    expect(wrapper.text()).not.toContain('version.rollbackSourceHint')
    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false)
  })

  it('loads rollback versions, handles errors, selection and manual command tabs', async () => {
    expectConsoleDiagnostic('warn', "Not found 'common.copiedToClipboard' key", { match: 'prefix' })
    const wrapper = await mountAdmin()
    const appStore = useAppStore()
    appStore.buildType = 'release'
    appStore.releaseInfo = { name: 'r', body: '', published_at: '', html_url: 'https://example.com/r' }
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
      userAgent: 'test',
    })
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    await wrapper.get('button').trigger('click')

    getRollbackVersions.mockRejectedValueOnce({ response: { data: { message: 'load detail' } } })
    const toggle = wrapper.findAll('button').find((button) => button.text().includes('version.rollback'))!
    await toggle.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('load detail')

    const retry = wrapper.findAll('button').find((button) => button.text() === 'version.retry')!
    getRollbackVersions.mockRejectedValueOnce({ message: 'load message' })
    await retry.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('load message')

    getRollbackVersions.mockRejectedValueOnce({})
    await wrapper.findAll('button').find((button) => button.text() === 'version.retry')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('version.loadVersionsFailed')

    getRollbackVersions.mockResolvedValueOnce({
      versions: [
        { version: '0.1.176', published_at: '2026-01-01T00:00:00Z', html_url: '' },
        { version: '0.1.175', published_at: '', html_url: '' },
      ],
    })
    await wrapper.findAll('button').find((button) => button.text() === 'version.retry')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('v0.1.176')
    expect(wrapper.text()).toContain('version.rollbackSelectVersion')

    const versionButton = wrapper.findAll('button').find((button) => button.text().includes('v0.1.176'))!
    await versionButton.trigger('click')
    expect(wrapper.text()).toContain('version.manualRollbackCommand')
    expect(wrapper.text()).toContain('version.deployScript')

    const dockerTab = wrapper.findAll('button').find((button) => button.text() === 'version.deployDocker')!
    await dockerTab.trigger('click')
    expect(wrapper.text()).toContain('ghcr.io/luckykuang/sub2api-plus:v0.1.176')

    await wrapper.findAll('button').find((button) => button.text().includes('version.copyCommand'))!.trigger('click')
    await flushPromises()
    await versionButton.trigger('click')
    expect(wrapper.text()).not.toContain('version.manualRollbackCommand')
    wrapper.unmount()
  })

  it('renders empty rollback versions and guards non-admin calls', async () => {
    const wrapper = await mountAdmin()
    const appStore = useAppStore()
    appStore.buildType = 'release'
    getRollbackVersions.mockResolvedValueOnce({})
    await wrapper.get('button').trigger('click')
    await wrapper.findAll('button').find((button) => button.text().includes('version.rollback'))!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('version.noRollbackVersions')

    const authStore = useAuthStore()
    authStore.user = { id: 2, role: 'user' } as never
    await nextTick()
    const vm = wrapper.vm as unknown as {
      toggleDropdown: () => void
      refreshVersion: (force?: boolean) => Promise<void>
      toggleRollbackPanel: () => Promise<void>
      loadRollbackVersions: () => Promise<void>
      selectRollbackVersion: (version: string) => void
      handleRollback: () => Promise<void>
      handleRestart: () => Promise<void>
      handleUpdate: () => Promise<void>
      handleClickOutside: (event: MouseEvent) => void
    }
    vm.toggleDropdown()
    await vm.refreshVersion()
    await vm.toggleRollbackPanel()
    await vm.loadRollbackVersions()
    vm.selectRollbackVersion('1.0.0')
    await vm.handleRollback()
    await vm.handleRestart()
    await vm.handleUpdate()
    expect(rollback).not.toHaveBeenCalled()
    expect(restartService).not.toHaveBeenCalled()
    expect(performUpdate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('handles rollback failure default message and formatPublishedAt boundaries', async () => {
    const wrapper = await mountAdmin()
    const appStore = useAppStore()
    appStore.buildType = 'release'
    appStore.hasUpdate = false
    getRollbackVersions.mockResolvedValueOnce({
      versions: [
        { version: '0.1.176', published_at: '2026-01-01T00:00:00Z', html_url: '' },
        { version: '0.1.175', published_at: 'not-a-date', html_url: '' },
      ],
    })
    await wrapper.get('button').trigger('click')
    await wrapper.findAll('button').find((button) => button.text().includes('version.rollback'))!.trigger('click')
    await flushPromises()
    const versionButton = wrapper.findAll('button').find((button) => button.text().includes('v0.1.176'))!
    await versionButton.trigger('click')
    const vm = wrapper.vm as unknown as { handleRollback: () => Promise<void> }
    rollback.mockRejectedValueOnce({})
    await vm.handleRollback()
    expect(wrapper.text()).toContain('version.rollbackFailed')
    wrapper.unmount()
  })
})
