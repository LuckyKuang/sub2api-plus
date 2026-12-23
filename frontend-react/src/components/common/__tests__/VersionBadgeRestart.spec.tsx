import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { VersionBadge } from '../VersionBadge'

const api = vi.hoisted(() => ({ checkUpdates: vi.fn(), performUpdate: vi.fn(), restartService: vi.fn(), getRollbackVersions: vi.fn(), rollback: vi.fn() }))
vi.mock('@/api/admin/system', () => ({ ...api, default: api }))
vi.mock('../FrontendSwitcher', () => ({ FrontendSwitcher: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const info = { current_version: '1.2.3', latest_version: '1.2.4', has_update: true, build_type: 'release', cached: false }
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }

describe('VersionBadge restart probe', () => {
  const reload = vi.fn()
  let originalLocation: Location
  let view: ReturnType<typeof render> | undefined

  beforeEach(async () => {
    vi.clearAllMocks()
    useAppStore.getState().clearVersionCache()
    api.checkUpdates.mockResolvedValue(info)
    api.performUpdate.mockResolvedValue({ need_restart: true })
    api.restartService.mockResolvedValue({ message: 'ok' })
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    originalLocation = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, origin: originalLocation.origin, reload } })
    useAuthStore.setState({ isAdmin: true })
    view = render(<VersionBadge />)
    await click(await screen.findByText('v1.2.3'))
    await click(screen.getByRole('button', { name: /version.updateNow/ }))
    expect(await screen.findByText('version.updateComplete')).toBeInTheDocument()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    view?.unmount()
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    vi.unstubAllGlobals()
  })

  async function restart() {
    await click(screen.getByRole('button', { name: /version.restartNow/ }))
    expect(api.restartService).toHaveBeenCalledOnce()
  }

  const healthy = () => ({ ok: true, json: async () => ({ status: 'ok' }) }) as Response
  const draining = () => ({ ok: false, json: async () => ({ status: 'draining' }) }) as Response

  it('polls the configured gateway until the service is ready', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => { throw new SyntaxError('SPA fallback') } })
      .mockResolvedValueOnce(draining())
      .mockResolvedValueOnce(healthy())
    vi.stubGlobal('fetch', fetchMock)
    await restart()
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(fetchMock).toHaveBeenCalledWith(`${window.location.origin}/health`, expect.objectContaining({ cache: 'no-store' }))
    expect(reload).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(reload).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads on a healthy configured gateway response', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(healthy())
    vi.stubGlobal('fetch', fetchMock)
    await restart()
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(fetchMock.mock.calls[0][0]).toBe(`${window.location.origin}/health`)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('aborts a stalled probe and retries', async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('timeout')))
      }))
      .mockResolvedValueOnce(healthy())
    vi.stubGlobal('fetch', fetchMock)
    await restart()
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('keeps the fallback reload bounded even if the service stays unhealthy', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(draining()))
    vi.stubGlobal('fetch', fetchMock)
    await restart()
    await act(async () => { await vi.advanceTimersByTimeAsync(17000) })
    expect(reload).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(reload).toHaveBeenCalledOnce()
  })

  it('stops pending probes when the badge is unmounted', async () => {
    const fetchMock = vi.fn().mockImplementation(() => new Promise(() => {}))
    vi.stubGlobal('fetch', fetchMock)
    await restart()
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(fetchMock).toHaveBeenCalledOnce()
    view!.unmount()
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal!.aborted).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(20000) })
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
  })
})
