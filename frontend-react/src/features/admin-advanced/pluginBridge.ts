export interface BridgeMessage { source?: unknown; bridge_token?: unknown; type?: unknown; request_id?: unknown; config?: unknown; height?: unknown; level?: unknown; message?: unknown }
export const BRIDGE_TIMEOUT_MS = 30_000
export const RESPONSE_TYPES = new Set(['config.load', 'config.save', 'config.test', 'plugin.status'])

/** Tracks response eligibility by request id and session/navigation generation. */
export function createPluginBridge(post: (message: Record<string, unknown>) => void, schedule = setTimeout) {
  const pending = new Map<string, ReturnType<typeof setTimeout>>()
  return {
    pending,
    invalidate() { for (const timer of pending.values()) clearTimeout(timer); pending.clear() },
    register(id: string) {
      const timer = schedule(() => pending.delete(id), BRIDGE_TIMEOUT_MS)
      pending.set(id, timer)
    },
    respond(request: BridgeMessage, payload: Record<string, unknown>, token: string) {
      const id = typeof request.request_id === 'string' ? request.request_id.trim() : ''
      const timer = pending.get(id)
      if (!id || timer === undefined) return false
      clearTimeout(timer); pending.delete(id)
      post({ source: 'sub2api-plugin-host', bridge_token: token, type: `${String(request.type)}.result`, request_id: id, ...payload })
      return true
    },
  }
}
