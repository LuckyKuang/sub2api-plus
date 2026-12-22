import { beforeEach, describe, expect, it, vi } from 'vitest'

const { get, put } = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: { get, put } }))

import {
  getStatusConfig,
  getStatusSnapshot,
  updateStatusConfig,
  type StatusConfig,
} from '../channelMonitorV3'

const config: StatusConfig = {
  version: 3,
  minimum_samples: 5,
  warning_error_rate: 0.05,
  outage_error_rate: 0.9,
  warning_ttft_ms: 5000,
  abnormal_windows: 2,
  recovery_windows: 3,
  disabled_platforms: [],
}

describe('channel monitor v3 API', () => {
  beforeEach(() => {
    get.mockReset()
    put.mockReset()
  })

  // Success: exact ranges/config and response data. Failure: errors propagate once.
  // Boundary: no signal is equivalent to an omitted optional cancellation signal.
  // Cancellation: the caller signal is forwarded unchanged and abort rejection survives.
  // Side effects: snapshot/config reads never write; update sends the unchanged draft.
  it.each(['24h', '7d', '30d'] as const)('loads the %s snapshot with its cancellation signal', async range => {
    const data = { monitoring_enabled: true, computed_at: '2026-12-17T12:00:00Z', platforms: [], incidents: [] }
    const controller = new AbortController()
    get.mockResolvedValueOnce({ data })

    await expect(getStatusSnapshot(range, controller.signal)).resolves.toBe(data)
    expect(get).toHaveBeenCalledWith('/channel-monitor-v3/snapshot', {
      params: { range }, signal: controller.signal,
    })
  })

  it('supports a snapshot request without a cancellation signal', async () => {
    get.mockResolvedValueOnce({ data: { monitoring_enabled: false } })
    await getStatusSnapshot('24h')
    expect(get).toHaveBeenCalledWith('/channel-monitor-v3/snapshot', { params: { range: '24h' }, signal: undefined })
  })

  it('loads and saves configuration without cloning or dropping fields', async () => {
    get.mockResolvedValueOnce({ data: config })
    put.mockResolvedValueOnce({ data: { ...config, version: 4 } })

    await expect(getStatusConfig()).resolves.toBe(config)
    await expect(updateStatusConfig(config)).resolves.toEqual({ ...config, version: 4 })
    expect(get).toHaveBeenCalledWith('/admin/channel-monitor-v3/config')
    expect(put).toHaveBeenCalledWith('/admin/channel-monitor-v3/config', config)
    expect(put.mock.calls[0][1]).toBe(config)
  })

  it('propagates cancellation instead of returning an empty snapshot', async () => {
    const aborted = new DOMException('Aborted', 'AbortError')
    get.mockRejectedValueOnce(aborted)
    const controller = new AbortController()
    controller.abort()

    await expect(getStatusSnapshot('7d', controller.signal)).rejects.toBe(aborted)
    expect(get).toHaveBeenCalledTimes(1)
    expect(put).not.toHaveBeenCalled()
  })

  it.each([403, 503])('propagates snapshot HTTP %i without retrying or writing', async status => {
    const error = Object.assign(new Error('unavailable'), { status })
    get.mockRejectedValueOnce(error)
    await expect(getStatusSnapshot('30d')).rejects.toBe(error)
    expect(get).toHaveBeenCalledTimes(1)
    expect(put).not.toHaveBeenCalled()
  })

  it('preserves a configuration conflict and does not issue a follow-up write', async () => {
    const conflict = Object.assign(new Error('version conflict'), { status: 409 })
    put.mockRejectedValueOnce(conflict)
    await expect(updateStatusConfig(config)).rejects.toBe(conflict)
    expect(put).toHaveBeenCalledTimes(1)
    expect(get).not.toHaveBeenCalled()
  })
})
