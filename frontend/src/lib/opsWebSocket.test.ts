import { afterEach, describe, expect, it, vi } from 'vitest'
import { isStale, OpsWebSocket, reconnectDelay } from './opsWebSocket'

describe('Ops WebSocket lifecycle', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  it('uses bounded exponential backoff with deterministic jitter', () => {
    expect(reconnectDelay(0, { minDelay: 100, maxDelay: 1000, jitter: 0, random: () => .5 })).toBe(100)
    expect(reconnectDelay(3, { minDelay: 100, maxDelay: 1000, jitter: 0, random: () => .5 })).toBe(800)
    expect(reconnectDelay(10, { minDelay: 100, maxDelay: 1000, jitter: 0, random: () => .5 })).toBe(1000)
  })
  it('treats missing and old heartbeats as stale but accepts recent frames', () => {
    expect(isStale(0, 100_000)).toBe(true)
    expect(isStale(50_000, 100_000)).toBe(true)
    expect(isStale(90_000, 100_000)).toBe(false)
  })
  it('closes the socket and never reconnects after explicit cleanup', () => {
    vi.useFakeTimers()
    const close = vi.fn()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    class Socket { onopen: null | (() => void) = null; onmessage: null | ((event: { data: string }) => void) = null; onerror: null | (() => void) = null; onclose: null | (() => void) = null; close = close }
    vi.stubGlobal('WebSocket', Socket)
    const state = vi.fn()
    const client = new OpsWebSocket(() => 'ws://test', vi.fn(), state)
    client.connect(); client.close(); vi.advanceTimersByTime(60_000)
    expect(close).toHaveBeenCalledTimes(1)
    expect(state).toHaveBeenLastCalledWith('closed')
  })
})
