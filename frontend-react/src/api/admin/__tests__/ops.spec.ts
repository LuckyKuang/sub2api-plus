import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
  buildGatewayUrl: vi.fn((path: string) => `http://localhost${path}`),
}))
vi.mock('@/api/client', () => ({ apiClient: client, buildGatewayUrl: client.buildGatewayUrl }))

import opsAPI, {
  OPS_WS_CLOSE_CODES,
  cleanupSystemLogs,
  createAlertRule,
  createAlertSilence,
  deleteAlertRule,
  getAccountAvailabilityStats,
  getAdvancedSettings,
  getAlertEvent,
  getAlertRuntimeSettings,
  getConcurrencyStats,
  getDashboardOverview,
  getDashboardSnapshotV2,
  getEmailNotificationConfig,
  getErrorDistribution,
  getErrorLogDetail,
  getErrorTrend,
  getLatencyHistogram,
  getOpenAITokenStats,
  getRealtimeTrafficSummary,
  getRequestErrorDetail,
  getRuntimeLogConfig,
  getSystemLogSinkHealth,
  getThroughputTrend,
  getUpstreamErrorDetail,
  getUserConcurrencyStats,
  listAlertEvents,
  listAlertRules,
  listErrorLogs,
  listRequestDetails,
  listRequestErrorUpstreamErrors,
  listRequestErrors,
  listSystemLogs,
  listUpstreamErrors,
  resetRuntimeLogConfig,
  subscribeQPS,
  updateAdvancedSettings,
  updateAlertEventStatus,
  updateAlertRule,
  updateAlertRuntimeSettings,
  updateEmailNotificationConfig,
  updateErrorResolved,
  updateRequestErrorResolved,
  updateRuntimeLogConfig,
  updateUpstreamErrorResolved,
} from '../ops'

const ok = (data: unknown) => Promise.resolve({ data })

class FakeWebSocket {
  static OPEN = 1
  static CONNECTING = 0
  static CLOSING = 2
  static CLOSED = 3
  static instances: FakeWebSocket[] = []
  url: string
  protocols: string[] | string | undefined
  readyState = FakeWebSocket.CONNECTING
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  closedByClient = false
  constructor(url: string, protocols?: string[] | string) {
    this.url = url
    this.protocols = protocols
    FakeWebSocket.instances.push(this)
  }
  close() {
    this.closedByClient = true
    this.readyState = FakeWebSocket.CLOSED
  }
  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }
  receive(data: unknown) {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) })
  }
  serverClose(code = 1011) {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code })
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  FakeWebSocket.instances = []
  client.buildGatewayUrl.mockImplementation((path: string) => `http://localhost${path}`)
  vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('ops API request contracts', () => {
  it('passes optional concurrency/availability/traffic filters and abort signals', async () => {
    const signal = new AbortController().signal
    client.get.mockImplementation(() => ok({}))
    await getConcurrencyStats('openai', 7, { signal })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/concurrency', { params: { platform: 'openai', group_id: 7 }, signal })
    await getConcurrencyStats('', 0)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/concurrency', { params: {}, signal: undefined })
    await getUserConcurrencyStats({ signal })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/user-concurrency', { signal })
    await getAccountAvailabilityStats('anthropic', -1, { signal })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/account-availability', { params: { platform: 'anthropic' }, signal })
    await getAccountAvailabilityStats(undefined, 3)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/account-availability', { params: { group_id: 3 }, signal: undefined })
    await getRealtimeTrafficSummary('5m', 'gemini', 9)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/realtime-traffic', { params: { window: '5m', platform: 'gemini', group_id: 9 } })
    await getRealtimeTrafficSummary('1h')
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/realtime-traffic', { params: { window: '1h' } })
  })

  it('routes every dashboard endpoint with params/signal and returns unwrapped data', async () => {
    const calls = [
      [getDashboardOverview, '/admin/ops/dashboard/overview'],
      [getDashboardSnapshotV2, '/admin/ops/dashboard/snapshot-v2'],
      [getThroughputTrend, '/admin/ops/dashboard/throughput-trend'],
      [getLatencyHistogram, '/admin/ops/dashboard/latency-histogram'],
      [getErrorTrend, '/admin/ops/dashboard/error-trend'],
      [getErrorDistribution, '/admin/ops/dashboard/error-distribution'],
      [getOpenAITokenStats, '/admin/ops/dashboard/openai-token-stats'],
    ] as const
    const signal = new AbortController().signal
    for (const [fn, url] of calls) {
      client.get.mockResolvedValueOnce({ data: { marker: url } })
      const params = { time_range: '1h' as const, platform: 'openai' }
      await expect(fn(params as never, { signal })).resolves.toEqual({ marker: url })
      expect(client.get).toHaveBeenLastCalledWith(url, { params, signal })
    }
  })

  it('covers legacy, split error endpoints and their resolve writes', async () => {
    client.get.mockResolvedValue({ data: { items: [] } })
    await listErrorLogs({ page: 2, view: 'all' })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/errors', { params: { page: 2, view: 'all' } })
    await getErrorLogDetail(11)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/errors/11')
    await updateErrorResolved(11, true)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/errors/11/resolve', { resolved: true })
    await listRequestErrors({ page: 1 })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/request-errors', { params: { page: 1 } })
    await listUpstreamErrors({ page: 1 })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/upstream-errors', { params: { page: 1 } })
    await getRequestErrorDetail(5)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/request-errors/5')
    await getUpstreamErrorDetail(6)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/upstream-errors/6')
    await updateRequestErrorResolved(5, false)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/request-errors/5/resolve', { resolved: false })
    await updateUpstreamErrorResolved(6, false)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/upstream-errors/6/resolve', { resolved: false })
    await listRequestErrorUpstreamErrors(5, { page: 3 }, { include_detail: true })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/request-errors/5/upstream-errors', { params: { page: 3, include_detail: '1' } })
    await listRequestErrorUpstreamErrors(5)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/request-errors/5/upstream-errors', { params: {} })
    await listRequestDetails({ page: 1 }, { signal: undefined })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/requests', { params: { page: 1 }, signal: undefined })
  })

  it('covers alert rules, events, silence, email and runtime settings CRUD', async () => {
    client.get.mockResolvedValue({ data: [] })
    client.post.mockResolvedValue({ data: { id: 1 } })
    client.put.mockResolvedValue({ data: { id: 1 } })
    await listAlertRules()
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/alert-rules')
    await createAlertRule({ id: 1 } as never)
    expect(client.post).toHaveBeenLastCalledWith('/admin/ops/alert-rules', { id: 1 })
    await updateAlertRule(1, { enabled: false })
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/alert-rules/1', { enabled: false })
    await deleteAlertRule(1)
    expect(client.delete).toHaveBeenLastCalledWith('/admin/ops/alert-rules/1')
    await listAlertEvents({ limit: 5 })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/alert-events', { params: { limit: 5 } })
    await listAlertEvents()
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/alert-events', { params: {} })
    await getAlertEvent(3)
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/alert-events/3')
    await updateAlertEventStatus(3, 'manual_resolved')
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/alert-events/3/status', { status: 'manual_resolved' })
    const silence = { rule_id: 1, platform: 'openai', until: '2030-01-01T00:00:00Z' }
    await createAlertSilence(silence)
    expect(client.post).toHaveBeenLastCalledWith('/admin/ops/alert-silences', silence)

    const config = { enabled: true } as never
    await getEmailNotificationConfig()
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/email-notification/config')
    await updateEmailNotificationConfig(config)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/email-notification/config', config)
    await getAlertRuntimeSettings()
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/runtime/alert')
    await updateAlertRuntimeSettings(config)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/runtime/alert', config)
    await getRuntimeLogConfig()
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/runtime/logging')
    await updateRuntimeLogConfig(config)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/runtime/logging', config)
    client.post.mockResolvedValueOnce({ data: { ok: true } })
    await expect(resetRuntimeLogConfig()).resolves.toEqual({ ok: true })
    expect(client.post).toHaveBeenLastCalledWith('/admin/ops/runtime/logging/reset')
  })

  it('covers system logs, advanced settings and metric thresholds', async () => {
    client.get.mockResolvedValue({ data: {} })
    await listSystemLogs({ page: 1, query: 'x' })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/system-logs', { params: { page: 1, query: 'x' } })
    client.post.mockResolvedValue({ data: { deleted: 4 } })
    await expect(cleanupSystemLogs({ before_days: 7 } as never)).resolves.toEqual({ deleted: 4 })
    expect(client.post).toHaveBeenLastCalledWith('/admin/ops/system-logs/cleanup', { before_days: 7 })
    await getSystemLogSinkHealth()
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/system-logs/health')
    const signal = new AbortController().signal
    await getAdvancedSettings({ signal })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/advanced-settings', { signal })
    await updateAdvancedSettings({ a: 1 } as never)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/advanced-settings', { a: 1 })
    client.get.mockResolvedValueOnce({ data: { warning_cpu: 80 } })
    await expect(opsAPI.getMetricThresholds()).resolves.toEqual({ warning_cpu: 80 })
    expect(client.get).toHaveBeenLastCalledWith('/admin/ops/settings/metric-thresholds')
    await opsAPI.updateMetricThresholds({ warning_cpu: 90 } as never)
    expect(client.put).toHaveBeenLastCalledWith('/admin/ops/settings/metric-thresholds', { warning_cpu: 90 })
    expect(opsAPI.listErrorLogs).toBe(listErrorLogs)
    expect(opsAPI.subscribeQPS).toBe(subscribeQPS)
  })
})

describe('subscribeQPS websocket lifecycle', () => {
  it('authenticates by protocol without a query token and delivers parsed messages', () => {
    localStorage.setItem('auth_token', 'jwt-token')
    const onMessage = vi.fn()
    const onOpen = vi.fn()
    const statuses: string[] = []
    const stop = subscribeQPS(onMessage, { onOpen, onStatusChange: status => statuses.push(status), staleTimeoutMs: 0 })
    const ws = FakeWebSocket.instances[0]!
    expect(ws.url).toBe('ws://localhost/api/v1/admin/ops/ws/qps')
    expect(ws.url).not.toContain('jwt-token')
    expect(ws.protocols).toEqual(['sub2api-admin', 'jwt.jwt-token'])
    ws.open()
    expect(onOpen).toHaveBeenCalledOnce()
    expect(statuses).toEqual(['connecting', 'connected'])
    ws.receive({ qps: 3 })
    expect(onMessage).toHaveBeenCalledWith({ qps: 3 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    ws.receive('{invalid')
    expect(warn).toHaveBeenCalled()
    expect(onMessage).toHaveBeenCalledTimes(1)
    stop()
    expect(statuses.at(-1)).toBe('closed')
    expect(ws.closedByClient).toBe(true)
  })

  it('uses wss for an https page and an explicit wsBaseUrl', () => {
    const original = window.location.protocol
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, protocol: 'https:' } })
    const stop = subscribeQPS(() => undefined, { token: 't', wsBaseUrl: 'ws.example.test' })
    expect(FakeWebSocket.instances[0]!.url).toBe('wss://ws.example.test/api/v1/admin/ops/ws/qps')
    expect(FakeWebSocket.instances[0]!.protocols).toEqual(['sub2api-admin', 'jwt.t'])
    stop()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, protocol: original } })
  })

  it('schedules bounded exponential reconnects and stops after max attempts', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const scheduled: Array<{ attempt: number; delayMs: number }> = []
    const statuses: string[] = []
    const stop = subscribeQPS(() => undefined, {
      maxReconnectAttempts: 2, reconnectBaseDelayMs: 100, reconnectMaxDelayMs: 150,
      onReconnectScheduled: info => scheduled.push(info), onStatusChange: status => statuses.push(status), staleTimeoutMs: 0,
    })
    const first = FakeWebSocket.instances[0]!
    first.open()
    first.serverClose(1011)
    expect(scheduled).toEqual([{ attempt: 1, delayMs: 100 }])
    vi.advanceTimersByTime(100)
    expect(FakeWebSocket.instances).toHaveLength(2)
    // Failed attempts never open, so the exponential delay is capped at 150ms.
    FakeWebSocket.instances[1]!.serverClose(1011)
    expect(scheduled[1]).toEqual({ attempt: 2, delayMs: 150 })
    vi.advanceTimersByTime(150)
    // The second reconnect attempt is consumed by connect() and refused by the cap.
    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(scheduled).toHaveLength(2)
    vi.advanceTimersByTime(10_000)
    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(statuses).toContain('reconnecting')
    stop()
  })

  it('honors fatal close codes and never reconnects', () => {
    vi.useFakeTimers()
    const onFatalClose = vi.fn()
    const statuses: string[] = []
    const stop = subscribeQPS(() => undefined, { onFatalClose, onStatusChange: status => statuses.push(status), staleTimeoutMs: 0 })
    const ws = FakeWebSocket.instances[0]!
    ws.open()
    ws.serverClose(OPS_WS_CLOSE_CODES.REALTIME_DISABLED)
    expect(onFatalClose).toHaveBeenCalledOnce()
    expect(statuses.at(-1)).toBe('closed')
    vi.advanceTimersByTime(60_000)
    expect(FakeWebSocket.instances).toHaveLength(1)
    stop()
  })

  it('waits offline for the browser online event and reports connection errors', () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const statuses: string[] = []
    const onError = vi.fn()
    const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const stop = subscribeQPS(() => undefined, { onError, onStatusChange: status => statuses.push(status), staleTimeoutMs: 0 })
    const first = FakeWebSocket.instances[0]!
    first.serverClose(1011)
    expect(statuses.at(-1)).toBe('offline')
    vi.advanceTimersByTime(5000)
    expect(FakeWebSocket.instances).toHaveLength(1)
    onLine.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    expect(FakeWebSocket.instances).toHaveLength(2)
    const second = FakeWebSocket.instances[1]!
    second.onerror?.(new Event('error'))
    expect(onError).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('offline'))
    expect(statuses.at(-1)).toBe('offline')
    stop()
  })

  it('closes a stale connection so the normal reconnect path runs', () => {
    vi.useFakeTimers()
    const stop = subscribeQPS(() => undefined, { staleTimeoutMs: 100, staleCheckIntervalMs: 50, reconnectBaseDelayMs: 10 })
    const ws = FakeWebSocket.instances[0]!
    ws.open()
    vi.advanceTimersByTime(150)
    expect(ws.closedByClient).toBe(true)
    // Calling close() on the fake does not invoke onclose, so simulate the browser event.
    ws.serverClose(1006)
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    stop()
  })

  it('does not schedule reconnects when disabled by maxReconnectAttempts=0', () => {
    vi.useFakeTimers()
    const stop = subscribeQPS(() => undefined, { maxReconnectAttempts: 0, staleTimeoutMs: 0 })
    const ws = FakeWebSocket.instances[0]!
    ws.open()
    ws.serverClose(1011)
    vi.advanceTimersByTime(60_000)
    expect(FakeWebSocket.instances).toHaveLength(1)
    stop()
  })
})
