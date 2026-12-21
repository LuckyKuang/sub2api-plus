import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { get, put, post, del, buildGatewayUrl } = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  del: vi.fn(),
  buildGatewayUrl: vi.fn((path: string) => `http://gateway.test${path}`),
}))

vi.mock('../client', () => ({
  apiClient: { get, put, post, delete: del },
  buildGatewayUrl,
}))

import { OPS_WS_CLOSE_CODES, subscribeQPS } from '@/api/admin/ops'

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []
  url: string
  protocols: string | string[] | undefined
  readyState = FakeWebSocket.CONNECTING
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  closeCalls = 0

  constructor(url: string, protocols?: string | string[]) {
    this.url = url
    this.protocols = protocols
    FakeWebSocket.instances.push(this)
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  close() {
    this.closeCalls++
    this.readyState = FakeWebSocket.CLOSED
  }

  receive(data: string) {
    this.onmessage?.({ data })
  }
}

function latestWS() {
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
  if (!ws) throw new Error('WebSocket was not created')
  return ws
}

describe('subscribeQPS realtime websocket lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    FakeWebSocket.instances = []
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.spyOn(Math, 'random').mockReturnValue(0)
    localStorage.removeItem('auth_token')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.removeItem('auth_token')
  })

  it('connects through the gateway, passes the token as a subprotocol, and forwards messages and status events', () => {
    const onMessage = vi.fn()
    const onOpen = vi.fn()
    const onError = vi.fn()
    const onClose = vi.fn()
    const onStatusChange = vi.fn()

    const unsubscribe = subscribeQPS(onMessage, {
      token: ' secret-token ',
      onOpen,
      onError,
      onClose,
      onStatusChange,
    })

    expect(FakeWebSocket.instances).toHaveLength(1)
    const ws = latestWS()
    expect(ws.url).toBe('ws://gateway.test/api/v1/admin/ops/ws/qps')
    expect(ws.protocols).toEqual(['sub2api-admin', 'jwt.secret-token'])
    expect(ws.url).not.toContain('secret-token')
    expect(onStatusChange).toHaveBeenLastCalledWith('connecting')

    ws.open()
    expect(onStatusChange).toHaveBeenLastCalledWith('connected')
    expect(onOpen).toHaveBeenCalledOnce()

    ws.receive(JSON.stringify({ qps: 3 }))
    expect(onMessage).toHaveBeenCalledWith({ qps: 3 })

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    ws.receive('not-json')
    expect(warn).toHaveBeenCalledWith('[OpsWS] Failed to parse message:', expect.any(SyntaxError))
    expect(onMessage).toHaveBeenCalledTimes(1)

    const error = new Event('error')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    ws.onerror?.(error)
    expect(onError).toHaveBeenCalledWith(error)
    expect(consoleError).toHaveBeenCalledWith('[OpsWS] Connection error:', error)

    ws.onclose?.({ code: 1006 })
    expect(onClose).toHaveBeenCalledWith({ code: 1006 })
    expect(onStatusChange).toHaveBeenLastCalledWith('connected')
    vi.advanceTimersByTime(1000)
    expect(onStatusChange).toHaveBeenLastCalledWith('reconnecting')

    unsubscribe()
    expect(onStatusChange).toHaveBeenLastCalledWith('closed')
  })

  it('uses localStorage token when no explicit token is given and omits the subprotocol when absent', () => {
    localStorage.setItem('auth_token', 'stored-token')
    const first = subscribeQPS(vi.fn())
    expect(latestWS().protocols).toEqual(['sub2api-admin', 'jwt.stored-token'])
    first()

    localStorage.removeItem('auth_token')
    const second = subscribeQPS(vi.fn())
    expect(latestWS().protocols).toEqual(['sub2api-admin'])
    second()
  })

  it.each([
    ['http:', 'ws://ws.example.test/api/v1/admin/ops/ws/qps'],
    ['https:', 'wss://ws.example.test/api/v1/admin/ops/ws/qps'],
  ])('uses the configured websocket base url for %s', (protocol, expected) => {
    const fakeWindow = {
      location: { protocol },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }
    vi.stubGlobal('window', fakeWindow)
    const unsubscribe = subscribeQPS(vi.fn(), { wsBaseUrl: 'ws.example.test' })
    expect(latestWS().url).toBe(expected)
    unsubscribe()
    expect(fakeWindow.removeEventListener).toHaveBeenCalledWith('online', expect.any(Function))
    expect(fakeWindow.removeEventListener).toHaveBeenCalledWith('offline', expect.any(Function))
  })

  it('reconnects with capped exponential backoff and resets attempts after opening', () => {
    const onReconnectScheduled = vi.fn()
    const onStatusChange = vi.fn()
    const unsubscribe = subscribeQPS(vi.fn(), {
      onReconnectScheduled,
      onStatusChange,
      reconnectBaseDelayMs: 100,
      reconnectMaxDelayMs: 250,
    })
    const first = latestWS()
    first.open()
    first.onclose?.({ code: 1006 })
    expect(onReconnectScheduled).toHaveBeenLastCalledWith({ attempt: 1, delayMs: 100 })

    vi.advanceTimersByTime(99)
    expect(FakeWebSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(FakeWebSocket.instances).toHaveLength(2)
    const second = latestWS()
    expect(onStatusChange).toHaveBeenLastCalledWith('reconnecting')

    second.onclose?.({ code: 1006 })
    expect(onReconnectScheduled).toHaveBeenLastCalledWith({ attempt: 2, delayMs: 200 })
    vi.advanceTimersByTime(200)
    expect(FakeWebSocket.instances).toHaveLength(3)
    const third = latestWS()
    third.open()
    expect(onStatusChange).toHaveBeenLastCalledWith('connected')

    third.onclose?.({ code: 1006 })
    expect(onReconnectScheduled).toHaveBeenLastCalledWith({ attempt: 1, delayMs: 100 })
    unsubscribe()
  })

  it('stops reconnecting when the configured attempt limit is reached', () => {
    const onReconnectScheduled = vi.fn()
    const unsubscribe = subscribeQPS(vi.fn(), { maxReconnectAttempts: 0, onReconnectScheduled })
    const ws = latestWS()
    ws.open()
    ws.onclose?.({ code: 1006 })
    vi.advanceTimersByTime(5000)
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(onReconnectScheduled).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('honors the realtime-disabled close code without scheduling a reconnect', () => {
    const onFatalClose = vi.fn()
    const onStatusChange = vi.fn()
    const onReconnectScheduled = vi.fn()
    const unsubscribe = subscribeQPS(vi.fn(), { onFatalClose, onStatusChange, onReconnectScheduled })
    const ws = latestWS()
    ws.open()
    ws.onclose?.({ code: OPS_WS_CLOSE_CODES.REALTIME_DISABLED })
    expect(onFatalClose).toHaveBeenCalledWith({ code: OPS_WS_CLOSE_CODES.REALTIME_DISABLED })
    expect(onStatusChange).toHaveBeenLastCalledWith('closed')
    vi.advanceTimersByTime(5000)
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(onReconnectScheduled).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('waits for online status instead of reconnecting while the browser is offline', () => {
    const onStatusChange = vi.fn()
    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const unsubscribe = subscribeQPS(vi.fn(), { onStatusChange })
    const ws = latestWS()
    ws.open()
    ws.onclose?.({ code: 1006 })
    expect(onStatusChange).toHaveBeenLastCalledWith('offline')
    vi.advanceTimersByTime(5000)
    expect(FakeWebSocket.instances).toHaveLength(1)

    onlineSpy.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    expect(FakeWebSocket.instances).toHaveLength(2)
    latestWS().open()
    window.dispatchEvent(new Event('offline'))
    expect(onStatusChange).toHaveBeenLastCalledWith('offline')
    unsubscribe()
  })

  it('closes stale open connections and skips stale checks while connecting or disabled', () => {
    const unsubscribe = subscribeQPS(vi.fn(), {
      staleTimeoutMs: 100,
      staleCheckIntervalMs: 50,
    })
    const ws = latestWS()
    // Still connecting: stale timer must not close it.
    vi.advanceTimersByTime(500)
    expect(ws.closeCalls).toBe(0)

    ws.open()
    vi.advanceTimersByTime(50)
    expect(ws.closeCalls).toBe(0)
    vi.advanceTimersByTime(101)
    expect(ws.closeCalls).toBe(1)
    unsubscribe()

    FakeWebSocket.instances = []
    const disabled = subscribeQPS(vi.fn(), { staleTimeoutMs: 0, staleCheckIntervalMs: 10 })
    const ws2 = latestWS()
    ws2.open()
    vi.advanceTimersByTime(1000)
    expect(ws2.closeCalls).toBe(0)
    disabled()
  })

  it('ignores online events while a socket is open or after unsubscribe', () => {
    const unsubscribe = subscribeQPS(vi.fn())
    const ws = latestWS()
    ws.open()
    window.dispatchEvent(new Event('online'))
    expect(FakeWebSocket.instances).toHaveLength(1)

    unsubscribe()
    expect(ws.closeCalls).toBe(1)
    window.dispatchEvent(new Event('online'))
    expect(FakeWebSocket.instances).toHaveLength(1)
  })
})
