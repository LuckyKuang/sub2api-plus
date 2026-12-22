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

import * as ops from '@/api/admin/ops'
import opsAPI, { OPS_WS_CLOSE_CODES, subscribeQPS, type OpsQueryMode } from '@/api/admin/ops'

const signal = new AbortController().signal

function resolved(data: unknown) {
  return { data }
}

describe('admin ops API endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    buildGatewayUrl.mockImplementation((path: string) => `http://gateway.test${path}`)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('builds concurrency and availability query parameters only for truthy platform and positive numeric group ids', async () => {
    get.mockResolvedValue(resolved({ enabled: true, platform: {}, group: {}, account: {} }))

    const concurrency = await ops.getConcurrencyStats('openai', 12)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/concurrency', { params: { platform: 'openai', group_id: 12 } })
    expect(concurrency).toEqual({ enabled: true, platform: {}, group: {}, account: {} })

    await ops.getConcurrencyStats('', 0)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/concurrency', { params: {} })

    await ops.getConcurrencyStats(undefined, -1)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/concurrency', { params: {} })

    await ops.getUserConcurrencyStats()
    expect(get).toHaveBeenLastCalledWith('/admin/ops/user-concurrency')

    await ops.getAccountAvailabilityStats('anthropic', 7)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/account-availability', { params: { platform: 'anthropic', group_id: 7 } })

    await ops.getAccountAvailabilityStats(undefined, 0)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/account-availability', { params: {} })
  })

  it('includes the realtime traffic window and optional filters', async () => {
    get.mockResolvedValue(resolved({ enabled: true, summary: null }))

    await ops.getRealtimeTrafficSummary('5m', 'openai', 9)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/realtime-traffic', {
      params: { window: '5m', platform: 'openai', group_id: 9 },
    })

    await ops.getRealtimeTrafficSummary('1h')
    expect(get).toHaveBeenLastCalledWith('/admin/ops/realtime-traffic', { params: { window: '1h' } })

    await ops.getRealtimeTrafficSummary('1h', '', 0)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/realtime-traffic', { params: { window: '1h' } })
  })

  it.each([
    ['getDashboardOverview', '/admin/ops/dashboard/overview'],
    ['getDashboardSnapshotV2', '/admin/ops/dashboard/snapshot-v2'],
    ['getThroughputTrend', '/admin/ops/dashboard/throughput-trend'],
    ['getLatencyHistogram', '/admin/ops/dashboard/latency-histogram'],
    ['getErrorTrend', '/admin/ops/dashboard/error-trend'],
    ['getErrorDistribution', '/admin/ops/dashboard/error-distribution'],
  ] as const)('%s forwards dashboard query and abort signal', async (name, path) => {
    const response = { ok: true }
    get.mockResolvedValue(resolved(response))
    const params = {
      time_range: '24h' as const,
      start_time: '2026-01-01T00:00:00Z',
      end_time: '2026-01-02T00:00:00Z',
      platform: 'openai',
      group_id: 3,
      mode: 'preagg' as OpsQueryMode,
    }

    await expect(ops[name](params, { signal })).resolves.toBe(response)
    expect(get).toHaveBeenLastCalledWith(path, { params, signal })

    await ops[name](params)
    expect(get).toHaveBeenLastCalledWith(path, { params, signal: undefined })
  })

  it('requests OpenAI token stats with its own query and signal', async () => {
    const response = { items: [], start_time: '', end_time: '', time_range: '1h' }
    get.mockResolvedValue(resolved(response))
    const params = { time_range: '1h' as const, platform: 'openai', group_id: 2 }

    await expect(ops.getOpenAITokenStats(params, { signal })).resolves.toBe(response)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/dashboard/openai-token-stats', { params, signal })
  })

  it('calls the unified and split error log endpoints with the documented paths and payloads', async () => {
    const errorPage = { items: [], total: 0, page: 1, page_size: 20, pages: 1 }
    get.mockResolvedValueOnce(resolved(errorPage))
    await expect(ops.listErrorLogs({ page: 2, view: 'all' })).resolves.toBe(errorPage)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/errors', { params: { page: 2, view: 'all' } })

    get.mockResolvedValueOnce(resolved({ id: 4 }))
    await expect(ops.getErrorLogDetail(4)).resolves.toEqual({ id: 4 })
    expect(get).toHaveBeenLastCalledWith('/admin/ops/errors/4')

    put.mockResolvedValueOnce(resolved(undefined))
    await expect(ops.updateErrorResolved(4, true)).resolves.toBeUndefined()
    expect(put).toHaveBeenLastCalledWith('/admin/ops/errors/4/resolve', { resolved: true })

    get.mockResolvedValueOnce(resolved(errorPage))
    await expect(ops.listRequestErrors({ q: 'timeout' })).resolves.toBe(errorPage)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/request-errors', { params: { q: 'timeout' } })

    get.mockResolvedValueOnce(resolved(errorPage))
    await expect(ops.listUpstreamErrors({ status_codes: '502' })).resolves.toBe(errorPage)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/upstream-errors', { params: { status_codes: '502' } })

    get.mockResolvedValueOnce(resolved({ id: 8 }))
    await expect(ops.getRequestErrorDetail(8)).resolves.toEqual({ id: 8 })
    expect(get).toHaveBeenLastCalledWith('/admin/ops/request-errors/8')

    get.mockResolvedValueOnce(resolved({ id: 9 }))
    await expect(ops.getUpstreamErrorDetail(9)).resolves.toEqual({ id: 9 })
    expect(get).toHaveBeenLastCalledWith('/admin/ops/upstream-errors/9')

    put.mockResolvedValueOnce(resolved(undefined))
    await ops.updateRequestErrorResolved(8, false)
    expect(put).toHaveBeenLastCalledWith('/admin/ops/request-errors/8/resolve', { resolved: false })

    put.mockResolvedValueOnce(resolved(undefined))
    await ops.updateUpstreamErrorResolved(9, true)
    expect(put).toHaveBeenLastCalledWith('/admin/ops/upstream-errors/9/resolve', { resolved: true })
  })

  it('requests upstream errors for a request and only sets include_detail when requested', async () => {
    const page = { items: [], total: 0, page: 1, page_size: 20, pages: 1 }
    get.mockResolvedValue(resolved(page))

    await ops.listRequestErrorUpstreamErrors(5)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/request-errors/5/upstream-errors', { params: {} })

    await ops.listRequestErrorUpstreamErrors(5, { page: 2 }, { include_detail: false })
    expect(get).toHaveBeenLastCalledWith('/admin/ops/request-errors/5/upstream-errors', { params: { page: 2 } })

    await ops.listRequestErrorUpstreamErrors(5, { page: 2 }, { include_detail: true })
    expect(get).toHaveBeenLastCalledWith('/admin/ops/request-errors/5/upstream-errors', {
      params: { page: 2, include_detail: '1' },
    })
  })

  it('covers request details, alert rule, event, silence, notification, runtime, system log, and advanced settings APIs', async () => {
    const value = { ok: true }
    const params = { page: 1, page_size: 10, kind: 'error' as const }

    get.mockResolvedValue(resolved(value))
    await expect(ops.listRequestDetails(params)).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/requests', { params })

    await expect(ops.listAlertRules()).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/alert-rules')

    post.mockResolvedValue(resolved(value))
    const rule = { name: 'rule' } as ops.AlertRule
    await expect(ops.createAlertRule(rule)).resolves.toBe(value)
    expect(post).toHaveBeenLastCalledWith('/admin/ops/alert-rules', rule)

    put.mockResolvedValue(resolved(value))
    await expect(ops.updateAlertRule(3, { enabled: false })).resolves.toBe(value)
    expect(put).toHaveBeenLastCalledWith('/admin/ops/alert-rules/3', { enabled: false })

    del.mockResolvedValue(resolved(undefined))
    await expect(ops.deleteAlertRule(3)).resolves.toBeUndefined()
    expect(del).toHaveBeenLastCalledWith('/admin/ops/alert-rules/3')

    get.mockResolvedValue(resolved(value))
    await expect(ops.listAlertEvents()).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/alert-events', { params: {} })
    await expect(ops.listAlertEvents({ status: 'firing', limit: 5 })).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/alert-events', { params: { status: 'firing', limit: 5 } })

    get.mockResolvedValue(resolved(value))
    await expect(ops.getAlertEvent(6)).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/alert-events/6')

    put.mockResolvedValue(resolved(undefined))
    await ops.updateAlertEventStatus(6, 'manual_resolved')
    expect(put).toHaveBeenLastCalledWith('/admin/ops/alert-events/6/status', { status: 'manual_resolved' })

    post.mockResolvedValue(resolved(undefined))
    const silence = { rule_id: 1, platform: 'openai', until: '2026-01-01T00:00:00Z' }
    await ops.createAlertSilence(silence)
    expect(post).toHaveBeenLastCalledWith('/admin/ops/alert-silences', silence)

    get.mockResolvedValue(resolved(value))
    await expect(ops.getEmailNotificationConfig()).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/email-notification/config')

    put.mockResolvedValue(resolved(value))
    const emailConfig = { enabled: true } as ops.EmailNotificationConfig
    await expect(ops.updateEmailNotificationConfig(emailConfig)).resolves.toBe(value)
    expect(put).toHaveBeenLastCalledWith('/admin/ops/email-notification/config', emailConfig)

    get.mockResolvedValue(resolved(value))
    await expect(ops.getAlertRuntimeSettings()).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/runtime/alert')

    put.mockResolvedValue(resolved(value))
    const alertRuntime = { enabled: true } as ops.OpsAlertRuntimeSettings
    await expect(ops.updateAlertRuntimeSettings(alertRuntime)).resolves.toBe(value)
    expect(put).toHaveBeenLastCalledWith('/admin/ops/runtime/alert', alertRuntime)

    get.mockResolvedValue(resolved(value))
    await expect(ops.getRuntimeLogConfig()).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/runtime/logging')

    put.mockResolvedValue(resolved(value))
    const logConfig = { level: 'error' } as ops.OpsRuntimeLogConfig
    await expect(ops.updateRuntimeLogConfig(logConfig)).resolves.toBe(value)
    expect(put).toHaveBeenLastCalledWith('/admin/ops/runtime/logging', logConfig)

    post.mockResolvedValue(resolved(value))
    await expect(ops.resetRuntimeLogConfig()).resolves.toBe(value)
    expect(post).toHaveBeenLastCalledWith('/admin/ops/runtime/logging/reset')

    get.mockResolvedValue(resolved(value))
    await expect(ops.listSystemLogs({ page: 1 })).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/system-logs', { params: { page: 1 } })

    post.mockResolvedValue(resolved({ deleted: 3 }))
    const cleanup = { time_range: '30d' as const }
    await expect(ops.cleanupSystemLogs(cleanup)).resolves.toEqual({ deleted: 3 })
    expect(post).toHaveBeenLastCalledWith('/admin/ops/system-logs/cleanup', cleanup)

    get.mockResolvedValue(resolved(value))
    await expect(ops.getSystemLogSinkHealth()).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/system-logs/health')

    get.mockResolvedValue(resolved(value))
    await expect(ops.getAdvancedSettings()).resolves.toBe(value)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/advanced-settings')

    put.mockResolvedValue(resolved(value))
    const advanced = { enabled: true } as ops.OpsAdvancedSettings
    await expect(ops.updateAdvancedSettings(advanced)).resolves.toBe(value)
    expect(put).toHaveBeenLastCalledWith('/admin/ops/advanced-settings', advanced)
  })

  it('exposes metric threshold settings through the API object only', async () => {
    const thresholds = { max_error_rate: 0.1 } as ops.OpsMetricThresholds
    get.mockResolvedValue(resolved(thresholds))
    await expect(opsAPI.getMetricThresholds()).resolves.toBe(thresholds)
    expect(get).toHaveBeenLastCalledWith('/admin/ops/settings/metric-thresholds')

    put.mockResolvedValue(resolved(undefined))
    await expect(opsAPI.updateMetricThresholds(thresholds)).resolves.toBeUndefined()
    expect(put).toHaveBeenLastCalledWith('/admin/ops/settings/metric-thresholds', thresholds)
  })
})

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
