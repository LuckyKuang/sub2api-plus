export interface BridgeRequest { id: string; type: string; payload?: unknown }
export interface BridgeResponse { id: string; ok: boolean; data?: unknown; error?: string }

export function createPluginBridge(send: (message: BridgeResponse) => void, timeoutMs = 5000) {
  const pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>()
  let generation = 0
  return {
    invalidate(): void { generation++; for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('Plugin navigation invalidated bridge request')) } pending.clear() },
    dispose(): void { this.invalidate() },
    async handle(request: BridgeRequest, handler: (payload: unknown) => unknown | Promise<unknown>): Promise<void> {
      const scope = generation
      const timer = setTimeout(() => { pending.delete(request.id); send({ id: request.id, ok: false, error: 'Plugin bridge request timed out' }) }, timeoutMs)
      pending.set(request.id, { resolve: value => send({ id: request.id, ok: true, data: value }), reject: error => send({ id: request.id, ok: false, error: error.message }), timer })
      try { const data = await handler(request.payload); if (scope !== generation) return; pending.get(request.id)?.resolve(data) }
      catch (error) { if (scope !== generation) return; pending.get(request.id)?.reject(error instanceof Error ? error : new Error(String(error))) }
      finally { const item = pending.get(request.id); if (item) { clearTimeout(item.timer); pending.delete(request.id) } }
    },
  }
}
