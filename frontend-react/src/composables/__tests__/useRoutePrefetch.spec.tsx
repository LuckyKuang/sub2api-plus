import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoutePrefetch } from '../useRoutePrefetch'
import { resetPrefetchState } from '@/app/prefetch'

const prefetchRoute = vi.hoisted(() => vi.fn())
vi.mock('@/app/prefetch', () => ({ prefetchRoute, resetPrefetchState: vi.fn() }))

function setup(path = '/admin/dashboard') {
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
  return renderHook(() => { const prefetch = useRoutePrefetch(); return { ...prefetch, location: useLocation(), navigate: useNavigate() } }, { wrapper })
}
const runIdle = () => act(() => { vi.advanceTimersByTime(2000) })

beforeEach(() => {
  vi.useFakeTimers(); prefetchRoute.mockReset()
  vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 50 }), 0))
  vi.stubGlobal('cancelIdleCallback', (handle: number) => clearTimeout(handle))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('useRoutePrefetch adjacency and lifecycle', () => {
  it('prefetches both administrator dashboard neighbors when idle', () => {
    setup('/admin/dashboard')
    expect(prefetchRoute).not.toHaveBeenCalled()
    runIdle()
    expect(prefetchRoute.mock.calls.map(([path]) => path)).toEqual(['/admin/accounts', '/admin/users'])
  })

  it('prefetches both user dashboard neighbors without administrator routes', () => {
    setup('/dashboard')
    runIdle()
    expect(prefetchRoute.mock.calls.map(([path]) => path)).toEqual(['/keys', '/usage'])
    expect(prefetchRoute.mock.calls.some(([path]) => String(path).startsWith('/admin'))).toBe(false)
  })

  it('does not prefetch unknown routes or treat similar user paths as administrators', () => {
    const view = setup('/administrator')
    runIdle()
    expect(prefetchRoute).not.toHaveBeenCalled()
    act(() => { view.result.current.navigate('/unknown-route') })
    runIdle()
    expect(prefetchRoute).not.toHaveBeenCalled()
  })

  it('cancels the pending idle task on unmount', () => {
    const view = setup('/admin/dashboard')
    view.unmount()
    runIdle()
    expect(prefetchRoute).not.toHaveBeenCalled()
  })

  it('cancels stale route work and schedules only the new route neighbors', () => {
    const view = setup('/admin/dashboard')
    act(() => { view.result.current.navigate('/dashboard') })
    runIdle()
    expect(prefetchRoute.mock.calls.map(([path]) => path)).toEqual(['/keys', '/usage'])
    expect(prefetchRoute).not.toHaveBeenCalledWith('/admin/accounts')
  })

  it('resets prefetch state through the owning service', () => {
    const view = setup('/admin/dashboard')
    runIdle()
    act(() => { view.result.current.resetPrefetchState() })
    expect(resetPrefetchState).toHaveBeenCalledTimes(1)
  })

  it('uses immediate execution when idle callbacks are unavailable', () => {
    vi.stubGlobal('requestIdleCallback', undefined)
    vi.stubGlobal('cancelIdleCallback', undefined)
    setup('/dashboard')
    expect(prefetchRoute.mock.calls.map(([path]) => path)).toEqual(['/keys', '/usage'])
  })

  it('executes the idle prefetch when the idle callback times out', () => {
    vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback, options?: IdleRequestOptions) => {
      const timeout = options?.timeout || 2000
      return setTimeout(() => callback({ didTimeout: true, timeRemaining: () => 0 }), timeout)
    })
    setup('/dashboard')
    expect(prefetchRoute).not.toHaveBeenCalled()
    runIdle()
    expect(prefetchRoute.mock.calls.map(([path]) => path)).toEqual(['/keys', '/usage'])
  })

  it('swallows failed route imports silently without breaking the page', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      prefetchRoute.mockImplementationOnce(() => Promise.reject(new Error('chunk failed')) as never)
      setup('/dashboard')
      await act(async () => { vi.advanceTimersByTime(2000); await Promise.resolve(); await Promise.resolve() })
      expect(prefetchRoute.mock.calls.map(([path]) => path)).toEqual(['/keys', '/usage'])
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('works without a router context and performs no prefetch', () => {
    const view = renderHook(() => useRoutePrefetch())
    runIdle()
    expect(prefetchRoute).not.toHaveBeenCalled()
    expect(view.result.current.resetPrefetchState).toBeTypeOf('function')
  })
})
