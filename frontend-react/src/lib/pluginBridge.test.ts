import { describe, expect, it, vi } from 'vitest'
import { createPluginBridge } from './pluginBridge'

describe('plugin iframe bridge', () => {
  it('returns handler data and cleans the pending timeout', async () => {
    vi.useFakeTimers()
    const send = vi.fn()
    const bridge = createPluginBridge(send, 100)
    await bridge.handle({ id: '1', type: 'read', payload: { id: 4 } }, payload => payload)
    expect(send).toHaveBeenCalledWith({ id: '1', ok: true, data: { id: 4 } })
    vi.advanceTimersByTime(200)
    expect(send).toHaveBeenCalledTimes(1)
    bridge.dispose(); vi.useRealTimers()
  })
  it('times out without leaking the pending request', async () => {
    vi.useFakeTimers()
    const send = vi.fn()
    const bridge = createPluginBridge(send, 100)
    void bridge.handle({ id: '2', type: 'read' }, () => new Promise(() => undefined))
    vi.advanceTimersByTime(100)
    expect(send).toHaveBeenCalledWith({ id: '2', ok: false, error: 'Plugin bridge request timed out' })
    bridge.dispose(); vi.useRealTimers()
  })
  it('does not deliver a late result after navigation invalidation', async () => {
    const send = vi.fn()
    const bridge = createPluginBridge(send)
    let finish: (value: string) => void = () => undefined
    const pending = bridge.handle({ id: '3', type: 'read' }, () => new Promise<string>(resolve => { finish = resolve }))
    bridge.invalidate(); finish('late')
    await pending
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
  })
})
