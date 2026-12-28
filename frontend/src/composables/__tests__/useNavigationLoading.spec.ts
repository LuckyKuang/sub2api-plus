import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTI_FLICKER_DELAY,
  endNavigation,
  getNavigationDuration,
  resetNavigationLoading,
  startNavigation,
  useNavigationLoading,
} from '../useNavigationLoading'

beforeEach(() => { vi.useFakeTimers(); resetNavigationLoading() })
afterEach(() => { resetNavigationLoading(); vi.useRealTimers() })

describe('useNavigationLoading', () => {
  it('returns the elapsed navigation duration while navigating', () => {
    expect(getNavigationDuration()).toBeNull()
    startNavigation()
    vi.advanceTimersByTime(500)
    expect(getNavigationDuration()).toBe(500)
  })

  it('returns null for the navigation duration after navigation ends', () => {
    startNavigation()
    vi.advanceTimersByTime(500)
    endNavigation()
    expect(getNavigationDuration()).toBeNull()
  })

  it('resets a visible loading state without leaving a pending timer', () => {
    const { result } = renderHook(() => useNavigationLoading())
    act(() => startNavigation())
    act(() => { vi.advanceTimersByTime(ANTI_FLICKER_DELAY) })
    expect(result.current).toBe(true)
    act(() => resetNavigationLoading())
    expect(result.current).toBe(false)
    act(() => { vi.advanceTimersByTime(ANTI_FLICKER_DELAY) })
    expect(result.current).toBe(false)
  })

  it('pins the anti-flicker delay at 100ms', () => {
    expect(ANTI_FLICKER_DELAY).toBe(100)
  })
})
