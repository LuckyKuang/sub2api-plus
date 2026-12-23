import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { restartService } = vi.hoisted(() => ({ restartService: vi.fn() }))
vi.mock('@/api/admin/system', () => ({
  restartService,
  performUpdate: vi.fn().mockResolvedValue({ need_restart: true })
}))
vi.mock('@/stores', () => ({
  useAuthStore: () => ({ isAdmin: true }),
  useAppStore: () => ({
    currentVersion: '0.2.30', latestVersion: '0.2.31', hasUpdate: true, buildType: 'release',
    fetchVersion: vi.fn(), clearVersionCache: vi.fn(), invalidateVersionCheck: vi.fn()
  })
}))
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})
vi.mock('@/composables/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: vi.fn() }) }))

enableAutoUnmount(afterEach)

describe('VersionBadge restart', () => {
  const fetchHealth = vi.fn()
  const reload = vi.fn()

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.stubEnv('VITE_API_BASE_URL', 'https://backend.example/api/v1/')
    vi.stubGlobal('fetch', fetchHealth.mockReset())
    restartService.mockReset()
    reload.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  async function restart() {
    restartService.mockResolvedValue({})
    const { default: VersionBadge } = await import('../VersionBadge.vue')
    const wrapper = mount(VersionBadge, {
      global: {
        stubs: {
          Icon: { props: ['name'], template: '<span />' },
          transition: false
        }
      }
    })
    await wrapper.get('button').trigger('click')
    const click = async (label: string) => {
      const button = wrapper.findAll('button').find((b) => b.text().includes(label))
      expect(button).toBeDefined()
      await button!.trigger('click')
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
    }
    await click('version.updateNow')
    vi.stubGlobal('window', Object.create(window, {
      location: { value: { origin: window.location.origin, reload } }
    }))
    await click('version.restartNow')
    expect(restartService).toHaveBeenCalledOnce()
    return wrapper
  }

  function healthy() {
    return new Response('{"status":"ok"}')
  }

  it('polls the configured gateway until the service is ready', async () => {
    fetchHealth.mockResolvedValueOnce(new Response('<html>SPA</html>'))
      .mockResolvedValueOnce(new Response('{"status":"draining"}', { status: 503 }))
      .mockResolvedValueOnce(healthy())
    await restart()
    await vi.advanceTimersByTimeAsync(8000)
    expect(fetchHealth).toHaveBeenCalledWith('https://backend.example/health', expect.objectContaining({ cache: 'no-store' }))
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads on a healthy configured gateway response', async () => {
    fetchHealth.mockResolvedValueOnce(healthy())
    await restart()
    await vi.advanceTimersByTimeAsync(8000)
    expect(fetchHealth.mock.calls[0][0]).toBe('https://backend.example/health')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('aborts a stalled probe and retries', async () => {
    fetchHealth.mockImplementationOnce((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('timeout')))
      })
    ).mockResolvedValueOnce(healthy())
    await restart()
    await vi.advanceTimersByTimeAsync(8000)
    expect(fetchHealth).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(4000)
    expect(fetchHealth).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('keeps the fallback reload bounded even if the service stays unhealthy', async () => {
    fetchHealth.mockImplementation(() => new Response('{"status":"starting"}', { status: 503 }))
    await restart()
    await vi.advanceTimersByTimeAsync(17000)
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('stops pending probes when the badge is unmounted', async () => {
    fetchHealth.mockImplementation(() => new Promise(() => {}))
    const wrapper = await restart()
    await vi.advanceTimersByTimeAsync(8000)
    expect(fetchHealth).toHaveBeenCalledOnce()
    wrapper.unmount()
    expect(fetchHealth.mock.calls[0][1].signal.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(20000)
    expect(fetchHealth).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
  })
})
