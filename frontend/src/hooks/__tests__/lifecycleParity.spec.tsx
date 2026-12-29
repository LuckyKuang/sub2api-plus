import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { retryAfterSeconds, useAutoRefresh } from '../useAutoRefresh'
import { useDocumentDarkMode } from '../useDocumentDarkMode'
import { useKeyedDebouncedSearch } from '../useKeyedDebouncedSearch'
import { useQuoteRefresh } from '../useQuoteRefresh'
import { useAnchoredDropdown as createAnchoredDropdown } from '@/lib/compatServices'
import { useSetup, ref } from '@/lib/compatRuntime'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { useAuthStore } from '@/stores/auth'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { useUserView } from '../useUserView'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
  localStorage.clear()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
afterEach(() => {
  document.documentElement.classList.remove('dark')
  setAdminSupportContext(null)
  vi.useRealTimers()
})
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0) }) }

// Approved usage-page lifecycle: only the interval persists; Off is temporary.
describe('automatic refresh interaction contract', () => {
  it('reenables a temporary pause on internal-tab reactivation', async () => {
    const onRefresh = vi.fn()
    const { result, rerender } = renderHook(({ active }) => useAutoRefresh({ storageKey: 'refresh-test', intervals: [2, 5], defaultInterval: 2, defaultEnabled: true, temporaryPause: true, active: () => active, onRefresh }), { initialProps: { active: true } })
    await flush()
    act(() => result.current.setEnabled(false))
    rerender({ active: false })
    rerender({ active: true })
    await flush()
    expect(result.current.enabled).toBe(true)
    expect(onRefresh).toHaveBeenCalledTimes(2)
  })

  it('ignores saved Off, persists only the interval, and reactivates on foreground return', async () => {
    localStorage.setItem('refresh-test', JSON.stringify({ enabled: false, interval_seconds: 5 }))
    const onRefresh = vi.fn()
    const { result } = renderHook(() => useAutoRefresh({ storageKey: 'refresh-test', intervals: [2, 5], defaultInterval: 2, defaultEnabled: true, temporaryPause: true, onRefresh }))
    await flush()
    expect(result.current.enabled).toBe(true)
    expect(result.current.intervalSeconds).toBe(5)
    act(() => result.current.setEnabled(false))
    await act(async () => { await result.current.refresh() })
    expect(onRefresh).toHaveBeenCalledTimes(2)
    expect(result.current.enabled).toBe(false)
    expect(result.current.countdown).toBe(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(onRefresh).toHaveBeenCalledTimes(2)
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(result.current.enabled).toBe(false)
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    fireEvent(document, new Event('visibilitychange'))
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    fireEvent(document, new Event('visibilitychange'))
    await flush()
    expect(result.current.enabled).toBe(true)
    expect(onRefresh).toHaveBeenCalledTimes(3)
    expect(JSON.parse(localStorage.getItem('refresh-test')!)).toEqual({ interval_seconds: 5 })
  })

  it('coalesces manual and automatic refresh while a request is pending', async () => {
    let finish!: () => void
    const onRefresh = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const { result } = renderHook(() => useAutoRefresh({ storageKey: 'refresh-test', intervals: [2, 5], defaultInterval: 2, defaultEnabled: true, onRefresh }))
    let first!: Promise<void>
    let second!: Promise<void>
    act(() => { first = result.current.refresh(); second = result.current.refresh() })
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(result.current.fetching).toBe(true)
    await act(async () => { finish(); await Promise.all([first, second]) })
    expect(result.current.fetching).toBe(false)
    expect(result.current.countdown).toBe(2)
  })

  it('pauses hidden tabs and synchronizes once when visible', async () => {
    const onRefresh = vi.fn()
    renderHook(() => useAutoRefresh({ storageKey: 'refresh-test', intervals: [2, 5], defaultInterval: 2, defaultEnabled: true, onRefresh }))
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(onRefresh).not.toHaveBeenCalled()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    fireEvent(document, new Event('visibilitychange'))
    await flush()
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('honors Retry-After even when refresh is pressed again', async () => {
    const onRefresh = vi.fn().mockRejectedValueOnce({ status: 429, retryAfter: '60' }).mockResolvedValue(undefined)
    const { result } = renderHook(() => useAutoRefresh({ storageKey: 'refresh-test', intervals: [2, 5], defaultInterval: 2, defaultEnabled: true, onRefresh }))
    await act(async () => { await result.current.refresh() })
    expect(result.current.error).toBeTruthy()
    expect(result.current.lastUpdated).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(59000); await result.current.refresh() })
    expect(onRefresh).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(onRefresh).toHaveBeenCalledTimes(2)
    expect(result.current.error).toBeNull()
  })

  it('does not poll offline and removes timers and listeners on unmount', async () => {
    const onRefresh = vi.fn()
    const { unmount } = renderHook(() => useAutoRefresh({ storageKey: 'refresh-test', intervals: [2, 5], defaultInterval: 2, defaultEnabled: true, onRefresh }))
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(onRefresh).not.toHaveBeenCalled()
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    fireEvent(document, new Event('visibilitychange'))
    fireEvent(window, new Event('online'))
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('parses HTTP-date deadlines without shortening them and rejects invalid values', () => {
    expect(retryAfterSeconds({ retryAfter: 'Thu, 01 Jan 2026 00:01:00 GMT' })).toBe(60)
    expect(retryAfterSeconds({ retryAfter: 'invalid' })).toBeNull()
    expect(retryAfterSeconds({})).toBeNull()
  })
})

describe('theme and keyed search consumers', () => {
  it('updates mounted chart consumers when the theme changes in either direction', async () => {
    function ChartLabel() { return <span>{useDocumentDarkMode() ? 'light chart labels' : 'dark chart labels'}</span> }
    render(<ChartLabel />)
    expect(screen.getByText('dark chart labels')).toBeInTheDocument()
    act(() => { document.documentElement.classList.add('dark') })
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('light chart labels')).toBeInTheDocument()
    act(() => { document.documentElement.classList.remove('dark') })
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('dark chart labels')).toBeInTheDocument()
  })

  it('debounces different keys independently and publishes their own results', async () => {
    const search = vi.fn().mockResolvedValue([])
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useKeyedDebouncedSearch({ delay: 100, search, onSuccess }))
    act(() => { result.current.trigger('a', 'foo'); result.current.trigger('b', 'bar') })
    expect(search).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(search).toHaveBeenCalledTimes(2)
    expect(search).toHaveBeenNthCalledWith(1, 'foo', expect.objectContaining({ key: 'a', signal: expect.any(AbortSignal) }))
    expect(search).toHaveBeenNthCalledWith(2, 'bar', expect.objectContaining({ key: 'b', signal: expect.any(AbortSignal) }))
    expect(onSuccess).toHaveBeenCalledTimes(2)
  })

  it('aborts same-key work and ignores late successes and failures', async () => {
    const resolves: Array<(value: string[]) => void> = []
    const rejects: Array<(error: Error) => void> = []
    const search = vi.fn().mockImplementationOnce(() => new Promise<string[]>((_resolve, reject) => rejects.push(reject)))
      .mockImplementationOnce(() => new Promise<string[]>(resolve => resolves.push(resolve)))
      .mockImplementationOnce(() => new Promise<string[]>((_resolve, reject) => rejects.push(reject)))
    const onSuccess = vi.fn()
    const onError = vi.fn()
    const { result } = renderHook(() => useKeyedDebouncedSearch({ delay: 50, search, onSuccess, onError }))
    act(() => result.current.trigger('rule-1', 'first'))
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    const firstSignal = search.mock.calls[0]![1].signal as AbortSignal
    act(() => result.current.trigger('rule-1', 'second'))
    expect(firstSignal.aborted).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    await act(async () => { resolves[0]!(['second']); await Promise.resolve() })
    expect(onSuccess).toHaveBeenCalledExactlyOnceWith('rule-1', ['second'])
    await act(async () => { rejects[0]!(new Error('stale')); await Promise.resolve() })
    expect(onError).not.toHaveBeenCalled()
    act(() => result.current.trigger('rule-1', 'third'))
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    act(() => result.current.clearKey('rule-1'))
    await act(async () => { rejects[1]!(new Error('cancelled')); await Promise.resolve() })
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
  })

  it('cancels a pending debounce without searching', async () => {
    const search = vi.fn()
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useKeyedDebouncedSearch({ delay: 100, search, onSuccess }))
    act(() => { result.current.trigger('a', 'foo'); result.current.clearKey('a'); vi.advanceTimersByTime(100) })
    expect(search).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
  })
})

describe('quote refresh and anchored dropdown lifecycle', () => {
  it('refreshes on focus and visible minutes without overlap, then removes listeners', async () => {
    let finish!: () => void
    const refresh = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve })).mockResolvedValue(undefined)
    const { unmount } = renderHook(() => useQuoteRefresh(refresh))
    fireEvent(window, new Event('focus'))
    fireEvent(window, new Event('focus'))
    await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
    expect(refresh).toHaveBeenCalledTimes(1)
    await act(async () => { finish(); await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
    expect(refresh).toHaveBeenCalledTimes(2)
    unmount()
    fireEvent(window, new Event('focus'))
    fireEvent(document, new Event('visibilitychange'))
    await act(async () => { await vi.advanceTimersByTimeAsync(120000) })
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('waits while hidden and retries a failed refresh when visible', async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    const refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    renderHook(() => useQuoteRefresh(refresh))
    fireEvent(window, new Event('focus'))
    await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
    expect(refresh).not.toHaveBeenCalled()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    fireEvent(document, new Event('visibilitychange'))
    await flush()
    expect(refresh).toHaveBeenCalledTimes(1)
    fireEvent(window, new Event('focus'))
    await flush()
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('opens upward, follows scrolling, clamps right edge, and only measures active menus', async () => {
    const width = window.innerWidth
    const height = window.innerHeight
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
    let rect = new DOMRect(100, 700, 150, 34)
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rect)
    const remove = vi.spyOn(window, 'removeEventListener')
    function Harness({ active }: { active: boolean }) {
      const anchor = ref<HTMLElement | null>(null)
      const style = useSetup((props: { active: boolean }) => ({ anchor, style: createAnchoredDropdown(anchor, () => props.active) }), { active })
      return <><button ref={element => { style.anchor.value = element }}>Trigger</button><div data-testid="menu" style={style.style.value} /></>
    }
    const { rerender, unmount } = render(<Harness active={false} />)
    fireEvent(window, new Event('scroll'))
    expect(measure).not.toHaveBeenCalled()
    rerender(<Harness active />)
    await flush()
    await flush()
    const menu = screen.getByTestId('menu')
    expect(measure).toHaveBeenCalledTimes(1)
    expect(menu).toHaveStyle({ position: 'fixed', bottom: '74px', maxHeight: '240px' })
    rect = new DOMRect(980, 300, 150, 34)
    fireEvent(window, new Event('scroll'))
    await flush()
    expect(menu).toHaveStyle({ left: '772px', width: '240px', top: '340px' })
    expect(menu.style.bottom).toBe('')
    unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(remove).toHaveBeenCalledWith('resize', expect.any(Function))
    expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function), true)
    fireEvent(window, new Event('scroll'))
    expect(measure).toHaveBeenCalledTimes(2)
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
  })
})

describe('presentation identity', () => {
  it('uses target balances and role without replacing the administrator session', () => {
    const actor = { ...useAuthStore.getState(), user: { id: 1, role: 'admin', balance: 99 } as never, isAdmin: true, isAuthenticated: true, token: 'real-admin-session' }
    const target = { id: 42, role: 'user', balance: 12 } as never
    useAuthStore.setState(actor)
    useAdminSupportViewStore.setState({ target })
    setAdminSupportContext({ actorId: 1, userId: 42 })
    const { result, rerender } = renderHook(() => useUserView())
    expect(result.current.user).toBe(target)
    act(() => { setAdminSupportContext({ actorId: 1, userId: 43 }); rerender() })
    expect(result.current.user).toBeNull()
    expect(useAuthStore.getState().user).toBe(actor.user)
    expect(useAuthStore.getState().token).toBe('real-admin-session')
    act(() => { setAdminSupportContext(null); rerender() })
    expect(result.current.user).toBe(actor.user)
    expect(useAuthStore.getState().token).toBe('real-admin-session')
  })
})
