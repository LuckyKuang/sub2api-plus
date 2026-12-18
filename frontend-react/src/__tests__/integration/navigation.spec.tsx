import { act, render, screen } from '@testing-library/react'
import { Suspense, useEffect } from 'react'
import { createMemoryRouter, Outlet as RouterOutlet, RouterProvider, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NavigationProgress } from '@/components/common/NavigationProgress'
import { ANTI_FLICKER_DELAY, endNavigation, resetNavigationLoading, startNavigation, useNavigationLoading } from '@/composables/useNavigationLoading'
import { prefetchRoute } from '@/app/prefetch'
import { useRoutePrefetch } from '@/composables/useRoutePrefetch'

vi.mock('@/app/prefetch', async importOriginal => {
  const actual = await importOriginal<typeof import('@/app/prefetch')>()
  return { ...actual, prefetchRoute: vi.fn(actual.prefetchRoute) }
})

const loads = vi.hoisted(() => ({ keys: 0 }))
vi.mock('@/features/user/KeysPage', () => {
  loads.keys += 1
  return { default: () => <div>Keys page</div> }
})
function Dashboard() { return <div>Dashboard page</div> }
function Usage() { return <div>Usage page</div> }
function Location() { return <output data-testid="location">{useLocation().pathname}</output> }
function Pending() {
  const loading = useNavigationLoading()
  return <><span data-testid="pending">{loading ? 'slow' : 'fast'}</span><NavigationProgress /></>
}
function RoutePending() {
  useEffect(() => { startNavigation(); return endNavigation }, [])
  return <Pending />
}
function Layout() {
  useRoutePrefetch()
  return <><NavigationProgress /><Location /><Suspense fallback={<RoutePending />}><RouterOutlet /></Suspense></>
}
async function app(router: ReturnType<typeof createMemoryRouter>) {
  const view = render(<RouterProvider router={router} />)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  return view
}

async function brokenLoader() {
  const error = new Error('Loading chunk failed')
  error.name = 'ChunkLoadError'
  throw error
}

beforeEach(() => { resetNavigationLoading() })
afterEach(() => { resetNavigationLoading(); vi.useRealTimers() })

// Exercise React Router with the actual pending/progress controller. Assertions
// observe rendered destinations, loading visibility and lazy-loader behavior,
// rather than Vue-specific hook call counts.
describe('React navigation loading and prefetch integration', () => {
  it('shows progress only after the anti-flicker delay and hides it when navigation settles', async () => {
    const router = createMemoryRouter([{ path: '/', element: <Pending /> }, { path: '/dashboard', element: <Dashboard /> }], { initialEntries: ['/'] })
    await app(router)
    vi.useFakeTimers()
    expect(screen.getByLabelText('Loading')).not.toBeVisible()
    act(() => startNavigation())
    await act(async () => { await vi.advanceTimersByTimeAsync(ANTI_FLICKER_DELAY - 1) })
    expect(screen.getByLabelText('Loading')).not.toBeVisible()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByLabelText('Loading')).toBeVisible()
    act(() => endNavigation())
    expect(screen.getByLabelText('Loading')).not.toBeVisible()
  })

  it('resets progress after cancelled navigation and never exposes the cancelled destination', async () => {
    const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [
      { path: 'dashboard', element: <Dashboard /> }, { path: 'keys', element: () => { throw new Error('cancelled') } },
    ] }], { initialEntries: ['/dashboard'] })
    await app(router)
    vi.useFakeTimers()
    expect(router.state.location.pathname).toBe('/dashboard')
    act(() => startNavigation())
    await act(async () => { await vi.advanceTimersByTimeAsync(ANTI_FLICKER_DELAY) })
    expect(screen.getByLabelText('Loading')).toBeVisible()
    act(() => endNavigation())
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(screen.queryByText('cancelled')).toBeNull()
    expect(screen.getByLabelText('Loading')).not.toBeVisible()
  })

  it('renders the final destination after rapid successive navigations', async () => {
    const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [
      { path: 'dashboard', element: <Dashboard /> }, { path: 'keys', element: <div>Keys</div> }, { path: 'usage', element: <Usage /> },
    ] }], { initialEntries: ['/dashboard'] })
    await app(router)
    await act(async () => { await router.navigate('/keys') })
    await act(async () => { await router.navigate('/usage') })
    await act(async () => { await router.navigate('/dashboard') })
    expect(router.state.location.pathname).toBe('/dashboard')
  })

  it('does not render delayed lazy content until its loader resolves', async () => {
    let finish!: () => void
    const gate = new Promise<void>(resolve => { finish = resolve })
    function Delayed() {
      const ready = useNavigationLoading()
      return <div>{ready ? 'loading destination' : 'destination'}</div>
    }
    const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [
      { path: 'delayed', lazy: async () => { await gate; return { Component: Delayed } } },
    ] }], { initialEntries: ['/'] })
    await app(router)
    vi.useFakeTimers()
    await act(async () => { void router.navigate('/delayed'); await Promise.resolve() })
    expect(screen.queryByText('destination')).toBeNull()
    await act(async () => { finish() })
    expect(screen.getByText('destination')).toBeVisible()
  })

  it('surfaces lazy chunk failures without rendering the failed destination', async () => {
    const routes = [
      { path: '/', element: <Layout />, children: [{ path: 'broken', lazy: brokenLoader }] },
    ]
    const router = createMemoryRouter(routes, { initialEntries: ['/'] })
    await app(router)
    await act(async () => { await router.navigate('/broken').catch(error => { expect(error).toMatchObject({ name: 'ChunkLoadError', message: 'Loading chunk failed' }) }) })
    expect(router.state.location.pathname).toBe('/broken')
    expect(screen.getByRole('heading', { name: 'Unexpected Application Error!' })).toBeVisible()
    expect(screen.getByText('Loading chunk failed')).toBeVisible()
  })

  it('prefetches the completed route once and ignores unknown routes', async () => {
    prefetchRoute('/keys')
    prefetchRoute('/keys')
    prefetchRoute('/not-a-route')
    await act(async () => { await Promise.resolve() })
    expect(loads.keys).toBe(1)
  })

  it('invokes route prefetch after navigation completes', async () => {
    vi.mocked(prefetchRoute).mockClear()
    const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [
      { path: 'dashboard', element: <Dashboard /> }, { path: 'keys', element: <div>Keys</div> },
    ] }], { initialEntries: ['/dashboard'] })
    await app(router)
    vi.mocked(prefetchRoute).mockClear()
    await act(async () => { await router.navigate('/keys') })
    expect(screen.getByTestId('location')).toHaveTextContent('/keys')
    expect(prefetchRoute).toHaveBeenCalledWith('/dashboard')
    expect(prefetchRoute).toHaveBeenCalledWith('/usage')
    expect(prefetchRoute).not.toHaveBeenCalledWith('/keys')
  })

  it('cancels the previous idle prefetch when navigation changes', async () => {
    const cancel = vi.fn(); const idle = vi.fn(() => 42)
    vi.stubGlobal('requestIdleCallback', idle); vi.stubGlobal('cancelIdleCallback', cancel)
    const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [
      { path: 'dashboard', element: <Dashboard /> }, { path: 'keys', element: <div>Keys</div> },
    ] }], { initialEntries: ['/dashboard'] })
    const view = await app(router)
    expect(idle).toHaveBeenCalledTimes(1)
    await act(async () => { await router.navigate('/keys') })
    expect(cancel).toHaveBeenCalledWith(42)
    expect(idle).toHaveBeenCalledTimes(2)
    view.unmount(); vi.unstubAllGlobals()
  })
})
